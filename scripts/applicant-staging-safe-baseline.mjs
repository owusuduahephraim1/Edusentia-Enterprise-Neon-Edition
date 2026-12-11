// Isolated staging-only recovery to a previously certified Cloudflare Worker
// version. Never inspect secret values, touch production or write any Neon data.
import fs from "node:fs";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {assertOwnerScope,assertQaConnections} from "./applicant-staging-owner-readiness.mjs";
import {inspectStagingVersion} from "./launch-applicant-staging-readonly-audit.mjs";
import {currentDeploymentSnapshot} from "./audit-resend-undeployed-worker-version.mjs";
import {normalizeQaVersionBindings,WORKER_NAME,ORIGIN,makeFiles} from "./applicant-staging-real-email.mjs";

const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const BACKUP_FILE="applicant-staging-safe-baseline.json";
function refuse(code){throw Error(code);}
function stamp(env){return env.RUNNER_TEMP+"/"+BACKUP_FILE;}

export function assertScope(env){
  assertOwnerScope({...env,APPLICANT_QA_ACTION:"READ_ONLY_APPLICANT_STAGING"});
  assertQaConnections(env);
  if(env.REAL_APPLICANT_QA_ACTION!=="SEND_ONE_QA_VERIFICATION"||
     env.GITHUB_REF_NAME!=="main"||env.GITHUB_HEAD_REF||!env.RUNNER_TEMP||
     !/^[0-9]+$/.test(String(env.GITHUB_RUN_ID||"")))
    refuse("QA_BASELINE_OWNER_SCOPE_REQUIRED");
  return true;
}
export function inspectSafeBaseline(version,id){
  inspectStagingVersion(version,id);
  const bindings=normalizeQaVersionBindings(version.resources?.bindings);
  const byName=new Map(bindings.map(x=>[x.name,x]));
  if(byName.size!==bindings.length)refuse("QA_BASELINE_DUPLICATE_BINDINGS");
  if(byName.get("OBJECTS")?.type!=="r2_bucket"||
     byName.get("OBJECTS")?.bucket_name!=="edusentia-teacher-library-staging")
    refuse("QA_BASELINE_STORAGE_MISMATCH");
  if(byName.get("TURNSTILE_TEST_MODE")?.text!=="true"||
     byName.get("APP_ORIGIN")?.text!==ORIGIN||
     ![undefined,"false"].includes(byName.get("SCHOOL_APPLICANT_LOGIN_ENABLED")?.text))
    refuse("QA_BASELINE_NOT_ISOLATED");
  return true;
}
export function inspectFreshSafeBaseline(version,id){
  inspectSafeBaseline(version,id);
  const byName=new Map(normalizeQaVersionBindings(version.resources?.bindings)
    .map(x=>[x.name,x]));
  if(byName.get("SCHOOL_APPLICANT_LOGIN_ENABLED")?.text!=="false"||
     byName.get("APPLICANT_QA_OWNER_INBOX")?.text!=="info@edusentia.com"||
     byName.get("APPLICANT_QA_REGISTRATION_SECRET")?.type!=="secret_text"||
     byName.get("SESSION_PEPPER")?.type!=="secret_text"||
     byName.get("PAYSTACK_WEBHOOK_SIGNING_MODE")?.text!=="disabled"||
     byName.get("PAYSTACK_WEBHOOK_DIAGNOSTIC_ENABLED")?.text!=="false")
    refuse("QA_BASELINE_FRESH_BINDINGS_UNSAFE");
  return true;
}
export function historicalVersionIds(payload){
  if(payload?.success!==true)refuse("QA_BASELINE_HISTORY_UNAVAILABLE");
  const deployments=Array.isArray(payload.result)?payload.result:
    Array.isArray(payload.result?.deployments)?payload.result.deployments:null;
  if(!Array.isArray(deployments)||!deployments.length||deployments.length>100)
    refuse("QA_BASELINE_HISTORY_UNAVAILABLE");
  const ranked=deployments.map(x=>({item:x,created:Date.parse(x?.created_on||"")}));
  if(ranked.some(x=>!Number.isFinite(x.created)))
    refuse("QA_BASELINE_HISTORY_UNSORTABLE");
  ranked.sort((a,b)=>b.created-a.created);
  if(ranked.length>1&&ranked[0].created===ranked[1].created)
    refuse("QA_BASELINE_HISTORY_UNSORTABLE");
  const ids=[],seen=new Set();
  for(const {item} of ranked){
    if(item?.versions?.length!==1)continue;
    const entry=item.versions[0],id=String(entry?.version_id||"");
    if(Number(entry?.percentage)!==100||!UUID.test(id)||seen.has(id))continue;
    seen.add(id);ids.push(id);
  }
  if(!ids.length)refuse("QA_BASELINE_HISTORY_EMPTY");
  return ids;
}
async function cloudflareGet(env,path,fetcher=fetch){
  let resp;
  try{
    resp=await fetcher("https://api.cloudflare.com/client/v4/accounts/"+
      env.CLOUDFLARE_ACCOUNT_ID+"/workers/scripts/"+WORKER_NAME+path,{
        method:"GET",redirect:"error",headers:{
          Authorization:"Bearer "+env.CLOUDFLARE_API_TOKEN
        },signal:AbortSignal.timeout(18000)
      });
  }catch{refuse("QA_BASELINE_METADATA_UNREACHABLE");}
  if(!resp.ok)refuse("QA_BASELINE_PROVIDER_HTTP_"+resp.status);
  const json=await resp.json().catch(()=>null);
  if(json?.success!==true)refuse("QA_BASELINE_PROVIDER_RESPONSE_INVALID");
  return json;
}
async function serving(env,fetcher){
  const raw=await cloudflareGet(env,"/deployments",fetcher);
  let snapshot;
  try{snapshot=currentDeploymentSnapshot(raw);}catch{
    refuse("QA_BASELINE_SERVING_UNVERIFIABLE");
  }
  if(snapshot.versions.length!==1||
     snapshot.versions[0].percentage!==100)
    refuse("QA_BASELINE_MULTIVERSION_TRAFFIC");
  return {raw,snapshot,id:snapshot.versions[0].version_id};
}
async function safeById(env,id,fetcher,{fresh=false}={}){
  const version=await cloudflareGet(env,"/versions/"+encodeURIComponent(id),fetcher);
  try{
    (fresh?inspectFreshSafeBaseline:inspectSafeBaseline)(version.result,id);
    return true;
  }catch{return false;}
}
export async function findBaseline(env=process.env,fetcher=fetch){
  assertScope(env);
  const initial=await serving(env,fetcher);
  const ids=historicalVersionIds(initial.raw);
  if(ids[0]!==initial.id)refuse("QA_BASELINE_HISTORY_INCONSISTENT");
  for(const id of ids){
    if(await safeById(env,id,fetcher)){
      return Object.freeze({id,servingId:initial.id,restoreNeeded:id!==initial.id});
    }
  }
  refuse("QA_BASELINE_SAFE_VERSION_MISSING");
}
// Always publish a NEW safe staging version with current environment-protected
// secrets. Historical reactivation can be blocked by secret rotations; forcing
// it would reintroduce obsolete secret bindings. The reviewed source and
// explicit staging config are reattested after publication instead.
export function publishFreshSafeBaseline(env){
  assertScope(env);
  const files=makeFiles(env,{applicantLoginEnabled:false});
  const result=spawnSync("npx",[
    "wrangler","deploy","--env","staging",
    "--config",".wrangler.applicant-qa.jsonc",
    "--secrets-file",files.secrets,"--keep-vars",
    "--experimental-provision=false","--experimental-auto-create=false"
  ],{cwd:"worker",timeout:90000,env,stdio:["ignore","pipe","pipe"],
    encoding:"utf8",maxBuffer:2*1024*1024});
  // Never echo Wrangler output: it may contain sensitive binding details.
  if(result.status!==0||result.error)
    refuse("QA_BASELINE_FRESH_STAGING_DEPLOY_FAILED");
  return true;
}
export async function ensureBaseline(env=process.env,actions={}){
  assertScope(env);
  const fetcher=actions.fetcher||fetch;
  // Require a previously certified QA-only historical baseline, but do not
  // reactivate its old credential version. Rebuild from approved current code.
  const baseline=await findBaseline(env,fetcher);
  if(baseline.restoreNeeded)
    (actions.publish||publishFreshSafeBaseline)(env);
  const check=await serving(env,fetcher);
  if((!baseline.restoreNeeded&&check.id!==baseline.id)||
     !(await safeById(env,check.id,fetcher,
       {fresh:baseline.restoreNeeded})))
    refuse("QA_BASELINE_RESTORATION_UNVERIFIED");
  fs.writeFileSync(stamp(env),JSON.stringify({
    verifiedBaselineId:check.id,
    historicalCertifiedId:baseline.id,
    gitRunId:String(env.GITHUB_RUN_ID),
    repo:env.GITHUB_REPOSITORY,worker:WORKER_NAME
  }),{mode:0o600});
  console.log("Protected staging Worker baseline certified; current secrets, QA-only storage, and disabled applicant flag verified.");
  return {ok:true,stagingOnly:true,baselineVersionStored:true,
    restored:baseline.restoreNeeded};
}
export async function restoreBaseline(env=process.env,actions={}){
  assertScope(env);
  let record;
  try{record=JSON.parse(fs.readFileSync(stamp(env),"utf8"));}
  catch{refuse("QA_BASELINE_RECORD_MISSING");}
  if(record?.repo!==env.GITHUB_REPOSITORY||
     record?.gitRunId!==String(env.GITHUB_RUN_ID)||
     record?.worker!==WORKER_NAME||
     !UUID.test(String(record?.verifiedBaselineId||""))||
     !UUID.test(String(record?.historicalCertifiedId||"")))
    refuse("QA_BASELINE_RECORD_INVALID");
  const fetcher=actions.fetcher||fetch;
  if(!await safeById(env,record.verifiedBaselineId,fetcher))
    refuse("QA_BASELINE_NO_LONGER_VERIFIED");
  // Always rebuild with the current protected key, never select a potentially
  // superseded historical secret version, and never use provider force flags.
  (actions.publish||publishFreshSafeBaseline)(env);
  const current=await serving(env,fetcher);
  if(!(await safeById(env,current.id,fetcher,{fresh:true})))
    refuse("QA_BASELINE_RESTORE_NOT_ATTESTED");
  console.log("Fresh restricted staging Worker baseline restored and attested. Production unchanged.");
  return true;
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  const mode=process.argv[2];
  (mode==="ensure"?ensureBaseline():mode==="restore"?restoreBaseline():
    Promise.reject(Error("QA_BASELINE_INVALID_OPERATION")))
    .catch(e=>{
      const msg=String(e?.message||"");
      console.error(/^QA_BASELINE_[A-Z0-9_]+$/.test(msg)?msg:"QA_BASELINE_OPERATION_FAILED");
      process.exitCode=1;
    });
}
