// Isolated staging-only recovery to a previously certified Cloudflare Worker
// version. Never inspect secret values, touch production or write any Neon data.
import fs from "node:fs";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {assertOwnerScope,assertQaConnections} from "./applicant-staging-owner-readiness.mjs";
import {inspectStagingVersion} from "./launch-applicant-staging-readonly-audit.mjs";
import {currentDeploymentSnapshot} from "./audit-resend-undeployed-worker-version.mjs";
import {normalizeQaVersionBindings,WORKER_NAME,ORIGIN} from "./applicant-staging-real-email.mjs";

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
async function safeById(env,id,fetcher){
  const version=await cloudflareGet(env,"/versions/"+encodeURIComponent(id),fetcher);
  try{inspectSafeBaseline(version.result,id);return true;}catch{return false;}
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
function deployBaseline(env,id){
  if(!UUID.test(String(id||"")))refuse("QA_BASELINE_VERSION_INVALID");
  // Explicit name, no production environment or arbitrary URL. Silence
  // output so provider metadata/secret descriptors cannot leak into logs.
  const result=spawnSync("npx",[
    "wrangler","versions","deploy",id+"@100%",
    "--name",WORKER_NAME,"--yes",
    "--message","Owner-protected staging-only verified baseline recovery"
  ],{cwd:"worker",timeout:90000,env,stdio:["ignore","pipe","pipe"],encoding:"utf8"});
  if(result.status!==0||result.error)
    refuse("QA_BASELINE_STAGING_RESTORE_FAILED");
}
export async function ensureBaseline(env=process.env,actions={}){
  assertScope(env);
  const fetcher=actions.fetcher||fetch;
  const baseline=await findBaseline(env,fetcher);
  fs.writeFileSync(stamp(env),JSON.stringify({
    verifiedBaselineId:baseline.id,
    gitRunId:String(env.GITHUB_RUN_ID),
    repo:env.GITHUB_REPOSITORY,
    worker:WORKER_NAME
  }),{mode:0o600});
  if(baseline.restoreNeeded){
    (actions.deploy||deployBaseline)(env,baseline.id);
  }
  const check=await serving(env,fetcher);
  if(check.id!==baseline.id||!(await safeById(env,check.id,fetcher)))
    refuse("QA_BASELINE_RESTORATION_UNVERIFIED");
  console.log("Protected staging Worker baseline certified; secrets, sender, QA-only storage and disabled applicant flag checked.");
  return {ok:true,stagingOnly:true,baselineVersionStored:true,restored:baseline.restoreNeeded};
}
export async function restoreBaseline(env=process.env,actions={}){
  assertScope(env);
  let record;
  try{record=JSON.parse(fs.readFileSync(stamp(env),"utf8"));}
  catch{refuse("QA_BASELINE_RECORD_MISSING");}
  if(record?.repo!==env.GITHUB_REPOSITORY||
     record?.gitRunId!==String(env.GITHUB_RUN_ID)||
     record?.worker!==WORKER_NAME||
     !UUID.test(String(record?.verifiedBaselineId||"")))
    refuse("QA_BASELINE_RECORD_INVALID");
  const fetcher=actions.fetcher||fetch;
  if(!await safeById(env,record.verifiedBaselineId,fetcher))
    refuse("QA_BASELINE_NO_LONGER_VERIFIED");
  (actions.deploy||deployBaseline)(env,record.verifiedBaselineId);
  const current=await serving(env,fetcher);
  if(current.id!==record.verifiedBaselineId||
     !(await safeById(env,current.id,fetcher)))
    refuse("QA_BASELINE_RESTORE_NOT_ATTESTED");
  console.log("Previously verified staging-only Worker baseline restored. No production changes.");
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
