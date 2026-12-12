// Code-only protected staging Worker release. Never creates applicants,
// emails, tenants, billing events or database writes.
import fs from "node:fs";
import {randomBytes} from "node:crypto";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {assertOwnerScope,assertQaConnections,QA_BRANCH} from "./applicant-staging-owner-readiness.mjs";
import {prepareConfig,readQaSql,WORKER_NAME,normalizeQaVersionBindings,verifyBindings} from "./applicant-staging-real-email.mjs";
import {inspectFreshSafeBaseline} from "./applicant-staging-safe-baseline.mjs";
import {currentDeploymentSnapshot} from "./audit-resend-undeployed-worker-version.mjs";

export const HOTFIX_ACTION="DEPLOY_STAGING_APPLICANT_LOGIN_FIX";
const CFG="worker/.wrangler.applicant-login-hotfix.jsonc";
const REC="applicant-login-hotfix-before.json";
const SECRETS="applicant-login-hotfix-secrets.json";
const DEPLOY_RECORD="applicant-login-hotfix-deployed.json";
const ROLLBACK_RECORD="applicant-login-hotfix-rollback.json";
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
function refuse(code){throw Error(code);}
const tempFile=(env,file)=>env.RUNNER_TEMP+"/"+file;
export function assertHotfixScope(env){
  assertOwnerScope({...env,APPLICANT_QA_ACTION:"READ_ONLY_APPLICANT_STAGING"});
  assertQaConnections(env);
  if(env.APPLICANT_LOGIN_FIX_ACTION!==HOTFIX_ACTION||
    env.GITHUB_REF_NAME!=="main"||env.GITHUB_HEAD_REF||
    !env.RUNNER_TEMP||!/^\d+$/.test(String(env.GITHUB_RUN_ID||""))||
    !/^[0-9a-f]{40}$/.test(String(env.GITHUB_SHA||"")))
    refuse("QA_LOGIN_RELEASE_SCOPE_DENIED");
  return true;
}
export const READY_SQL=[
  "select case when current_database()='edusentia'",
  "and current_user='edusentia_qa_auditor'",
  "and current_setting('neon.branch_id',true)='"+QA_BRANCH+"'",
  "and (select count(*) from platform.school_registrations)=1",
  "and (select count(*) from platform.registration_applicant_accounts)=1",
  "and (select count(*) from platform.tenant_control where tenant_code !~ '^QA_')=0",
  "and (select count(*) from platform.registration_applicant_accounts",
  "where verified_at is not null and password_hash is not null",
  "and password_salt is not null and verification_token_hash is null)=1",
  "and exists(select 1 from platform.registration_applicant_accounts a",
  "join platform.school_registrations r on r.id=a.registration_id",
  "left join platform.tenant_control tc on tc.registration_id=r.id",
  "where a.verified_at is not null",
  "and (to_jsonb(tc)->>'public_school_code') is null)",
  "then 'READY' else 'BLOCKED' end"
].join(" ");

// A Worker deploy is not certified by upload success alone. Cloudflare's
// /deployments metadata may lag behind Wrangler's just-printed version ID.
// Trust only the exact ID produced by THIS protected job after it appears as
// the single 100% serving version, with safe bindings checked on both sides.
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function cfGet(env,path,fetcher=fetch){
  let resp;
  try{
    resp=await fetcher("https://api.cloudflare.com/client/v4/accounts/"+
      env.CLOUDFLARE_ACCOUNT_ID+"/workers/scripts/"+WORKER_NAME+path,{
        method:"GET",redirect:"error",
        headers:{Authorization:"Bearer "+env.CLOUDFLARE_API_TOKEN},
        signal:AbortSignal.timeout(15000)});
  }catch{refuse("QA_LOGIN_CLOUDFLARE_UNREACHABLE");}
  if(!resp.ok)refuse("QA_LOGIN_CLOUDFLARE_HTTP_"+resp.status);
  const data=await resp.json().catch(()=>null);
  if(data?.success!==true)refuse("QA_LOGIN_CLOUDFLARE_RESPONSE_INVALID");
  return data;
}
function singleServingSnapshot(payload){
  let snap;
  try{snap=currentDeploymentSnapshot(payload);}
  catch{refuse("QA_LOGIN_DEPLOYMENTS_UNVERIFIABLE");}
  if(snap.versions.length!==1||snap.versions[0].percentage!==100)
    refuse("QA_LOGIN_DEPLOYMENTS_NOT_SINGLE_VERSION");
  return snap;
}
// Accept either the protected applicant-enabled version or the safe disabled
// baseline left by a previous partial rollback. Never accept an unknown mode.
export async function attestServingStagingState(env,{fetcher=fetch}={}){
  const before=singleServingSnapshot(await cfGet(env,"/deployments",fetcher));
  const id=before.versions[0].version_id;
  const version=(await cfGet(env,"/versions/"+encodeURIComponent(id),fetcher)).result;
  if(version?.id!==id)refuse("QA_LOGIN_STAGING_VERSION_ID_MISMATCH");
  const bindings=normalizeQaVersionBindings(version.resources?.bindings);
  const flag=bindings.find(x=>x.name==="SCHOOL_APPLICANT_LOGIN_ENABLED");
  let mode;
  if(flag?.type==="plain_text"&&flag.text==="true"){
    verifyBindings(bindings);
    mode="enabled";
  }else if(flag?.type==="plain_text"&&flag.text==="false"){
    inspectFreshSafeBaseline(version,id);
    mode="disabled";
  }else{
    refuse("QA_LOGIN_STAGING_FLAG_UNSAFE");
  }
  const after=singleServingSnapshot(await cfGet(env,"/deployments",fetcher));
  if(JSON.stringify(before)!==JSON.stringify(after))
    refuse("QA_LOGIN_DEPLOYMENT_MOVED_DURING_AUDIT");
  return {ok:true,versionId:id,mode,oneServingVersion:true,
    qaSecretAndSenderPresent:true,stagingOnly:true};
}
const retryableMetadataCodes=new Set([
  "QA_LOGIN_CLOUDFLARE_HTTP_404",
  "QA_LOGIN_CLOUDFLARE_UNREACHABLE",
  "QA_LOGIN_DEPLOYMENT_MOVED_DURING_AUDIT"
]);
export async function pollExactStagingVersion(env,expectedId,expectedMode,dependencies={}){
  if(!UUID.test(String(expectedId||""))||
     !["enabled","disabled"].includes(expectedMode))
    refuse("QA_LOGIN_EXPECTED_VERSION_INVALID");
  const inspect=dependencies.attest||attestServingStagingState;
  const sleep=dependencies.sleep||wait;
  const attempts=dependencies.attempts??30;
  if(!Number.isInteger(attempts)||attempts<1||attempts>45)
    refuse("QA_LOGIN_POLL_SETTINGS_INVALID");
  for(let i=0;i<attempts;i++){
    let state=null;
    try{state=await inspect(env);}
    catch(e){
      if(!retryableMetadataCodes.has(String(e?.message||"")))throw e;
    }
    if(state?.versionId===expectedId){
      if(state.mode!==expectedMode||!state.qaSecretAndSenderPresent||
        state.stagingOnly!==true||state.oneServingVersion!==true)
        refuse("QA_LOGIN_EXPECTED_VERSION_BINDINGS_UNSAFE");
      return state;
    }
    if(i<attempts-1)await sleep(3000);
  }
  refuse("QA_LOGIN_EXPECTED_VERSION_NOT_SERVING");
}
export function wranglerDeployedVersion(result){
  if(result?.status!==0||result?.error)refuse("QA_LOGIN_STAGING_DEPLOY_FAILED");
  const output=String(result.stdout||"")+"\n"+String(result.stderr||"");
  const ids=[...output.matchAll(/Current Version ID:\s*([0-9a-f-]{36})(?=\s|$)/gi)];
  if(ids.length!==1||!UUID.test(ids[0][1]))
    refuse("QA_LOGIN_WRANGLER_VERSION_UNAVAILABLE");
  return ids[0][1];
}
export function deployStagingVersion(env=process.env,{enabled=true,runner=spawnSync}={}){
  assertHotfixScope(env);
  const argv=["wrangler","deploy","--env","staging","--config",
    ".wrangler.applicant-login-hotfix.jsonc",
    "--secrets-file",tempFile(env,SECRETS),"--keep-vars",
    "--experimental-provision=false","--experimental-auto-create=false"];
  const result=runner("npx",argv,{cwd:"worker",env,
    timeout:90000,encoding:"utf8",
    stdio:["ignore","pipe","pipe"],maxBuffer:2*1024*1024});
  // Wrangler may print secret binding metadata; record ONLY the UUID, never
  // log or store raw stdout/stderr in a GitHub artifact or step summary.
  const versionId=wranglerDeployedVersion(result);
  fs.writeFileSync(tempFile(env,enabled?DEPLOY_RECORD:ROLLBACK_RECORD),
    JSON.stringify({repo:env.GITHUB_REPOSITORY,run:String(env.GITHUB_RUN_ID),
      worker:WORKER_NAME,versionId,mode:enabled?"enabled":"disabled"}),{mode:0o600});
  console.log("Staging-only Worker upload completed; exact Wrangler version ID captured securely.");
  return versionId;
}
function readDeployedRecord(env,file,mode){
  let record;
  try{record=JSON.parse(fs.readFileSync(tempFile(env,file),"utf8"));}
  catch{refuse("QA_LOGIN_DEPLOY_RECORD_MISSING");}
  if(record?.repo!==env.GITHUB_REPOSITORY||
     record?.run!==String(env.GITHUB_RUN_ID)||
     record?.worker!==WORKER_NAME||
     record?.mode!==mode||!UUID.test(String(record?.versionId||"")))
    refuse("QA_LOGIN_DEPLOY_RECORD_INVALID");
  return record;
}
export async function preflight(env=process.env,dependencies={}){
  assertHotfixScope(env);
  const serving=await (dependencies.attest||attestServingStagingState)(env);
  if(!serving?.qaSecretAndSenderPresent||!UUID.test(String(serving.versionId||"")))
    refuse("QA_LOGIN_RELEASE_WORKER_NOT_ATTESTED");
  if((dependencies.query||readQaSql)(READY_SQL,env)!=="READY")
    refuse("QA_LOGIN_RELEASE_APPLICANT_NOT_VERIFIED");
  fs.writeFileSync(tempFile(env,REC),JSON.stringify({
    repo:env.GITHUB_REPOSITORY,run:String(env.GITHUB_RUN_ID),
    servingVersionId:serving.versionId,servingMode:serving.mode,worker:WORKER_NAME
  }),{mode:0o600});
  console.log("Isolated QA branch, single verified applicant and serving protected staging Worker attested.");
  return true;
}
export function prepare(env=process.env,{enabled=true}={}){
  assertHotfixScope(env);
  if(typeof enabled!=="boolean")refuse("QA_LOGIN_RELEASE_INVALID_CONFIG");
  const key=String(env.TEACHER_STAGING_RESEND_API_KEY||"");
  if(!/^re_[A-Za-z0-9_-]{16,}$/.test(key)||
     String(env.TEACHER_STAGING_SESSION_PEPPER||"").length<32)
    refuse("QA_LOGIN_RELEASE_PROTECTED_SECRET_MISSING");
  const original=JSON.parse(fs.readFileSync("worker/wrangler.jsonc","utf8"));
  const safe=prepareConfig(original);
  if(!enabled)safe.env.staging.vars.SCHOOL_APPLICANT_LOGIN_ENABLED="false";
  fs.writeFileSync(CFG,JSON.stringify(safe,null,2)+"\n",{mode:0o600});
  const secrets={
    DATABASE_URL:env.TEACHER_STAGING_WORKER_NEON_URL,
    SESSION_PEPPER:env.TEACHER_STAGING_SESSION_PEPPER,
    RESEND_API_KEY:key,
    TURNSTILE_SECRET:"1x0000000000000000000000000000000AA",
    APPLICANT_QA_REGISTRATION_SECRET:randomBytes(32).toString("hex")
  };
  fs.writeFileSync(tempFile(env,SECRETS),JSON.stringify(secrets),{mode:0o600});
  return true;
}
export async function verify(env=process.env,dependencies={}){
  assertHotfixScope(env);
  const before=JSON.parse(fs.readFileSync(tempFile(env,REC),"utf8"));
  if(before.repo!==env.GITHUB_REPOSITORY||
     before.run!==String(env.GITHUB_RUN_ID)||
     before.worker!==WORKER_NAME||!UUID.test(before.servingVersionId)||
     !["enabled","disabled"].includes(before.servingMode))
    refuse("QA_LOGIN_RELEASE_RECORD_INVALID");
  const uploaded=readDeployedRecord(env,DEPLOY_RECORD,"enabled");
  if(uploaded.versionId===before.servingVersionId)
    refuse("QA_LOGIN_RELEASE_VERSION_UNCHANGED");
  // Retry only stale/temporarily unavailable Cloudflare metadata. All actual
  // binding mismatches, split deployments and untrusted versions fail closed.
  await (dependencies.poll||pollExactStagingVersion)(
    env,uploaded.versionId,"enabled");
  if((dependencies.query||readQaSql)(READY_SQL,env)!=="READY")
    refuse("QA_LOGIN_RELEASE_APPLICANT_CHANGED");
  const health=await (dependencies.fetcher||fetch)(
    "https://edusentia-enterprise-neon-api-staging.edusentia-enterprise-neon.workers.dev/api/health",
    {method:"GET",redirect:"error",signal:AbortSignal.timeout(12000)}
  ).catch(()=>null);
  if(health?.status!==200)refuse("QA_LOGIN_RELEASE_HEALTH_FAILED");
  const body=await health.json().catch(()=>null);
  if(body?.database!==true||body?.storage!==true)
    refuse("QA_LOGIN_RELEASE_HEALTH_FAILED");
  console.log("Exact newly deployed staging Worker verified after metadata propagation; existing QA applicant and API healthy. No email or payment sent.");
  return true;
}
export async function rollback(env=process.env,dependencies={}){
  assertHotfixScope(env);
  prepare(env,{enabled:false});
  const versionId=await (dependencies.deploy||deployStagingVersion)(env,{enabled:false});
  if(!UUID.test(String(versionId||"")))
    refuse("QA_LOGIN_ROLLBACK_VERSION_NOT_CAPTURED");
  const recorded=readDeployedRecord(env,ROLLBACK_RECORD,"disabled");
  if(recorded.versionId!==versionId)
    refuse("QA_LOGIN_ROLLBACK_VERSION_MISMATCH");
  await (dependencies.poll||pollExactStagingVersion)(env,versionId,"disabled");
  console.log("Locked-down staging baseline verified on exact newly deployed version. Applicant login disabled; production unchanged.");
  return true;
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  const stage=process.argv[2];
  (async()=>{
    if(stage==="preflight")await preflight();
    else if(stage==="prepare"){prepare();console.log("Protected staging-only release files prepared.");}
    else if(stage==="deploy")deployStagingVersion();
    else if(stage==="verify")await verify();
    else if(stage==="rollback")await rollback();
    else refuse("QA_LOGIN_RELEASE_INVALID_ACTION");
  })().catch(e=>{
    const code=String(e?.message||"");
    console.error(/^QA_LOGIN_[A-Z0-9_]+$/.test(code)?code:"QA_LOGIN_RELEASE_FAILED");
    process.exitCode=1;
  });
}
