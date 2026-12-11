// Code-only protected staging Worker release. Never creates applicants,
// emails, tenants, billing events or database writes.
import fs from "node:fs";
import {randomBytes} from "node:crypto";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {assertOwnerScope,assertQaConnections,QA_BRANCH} from "./applicant-staging-owner-readiness.mjs";
import {attestServingApplicantWorker,prepareConfig,readQaSql,WORKER_NAME} from "./applicant-staging-real-email.mjs";
import {inspectFreshSafeBaseline} from "./applicant-staging-safe-baseline.mjs";
import {currentDeploymentSnapshot} from "./audit-resend-undeployed-worker-version.mjs";

export const HOTFIX_ACTION="DEPLOY_STAGING_APPLICANT_LOGIN_FIX";
const CFG="worker/.wrangler.applicant-login-hotfix.jsonc";
const REC="applicant-login-hotfix-before.json";
const SECRETS="applicant-login-hotfix-secrets.json";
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
export async function preflight(env=process.env,dependencies={}){
  assertHotfixScope(env);
  const serving=await (dependencies.attest||attestServingApplicantWorker)(env);
  if(!serving?.qaSecretAndSenderPresent||!UUID.test(String(serving.versionId||"")))
    refuse("QA_LOGIN_RELEASE_WORKER_NOT_ATTESTED");
  if((dependencies.query||readQaSql)(READY_SQL,env)!=="READY")
    refuse("QA_LOGIN_RELEASE_APPLICANT_NOT_VERIFIED");
  fs.writeFileSync(tempFile(env,REC),JSON.stringify({
    repo:env.GITHUB_REPOSITORY,run:String(env.GITHUB_RUN_ID),
    servingVersionId:serving.versionId,worker:WORKER_NAME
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
     before.worker!==WORKER_NAME||!UUID.test(before.servingVersionId))
    refuse("QA_LOGIN_RELEASE_RECORD_INVALID");
  const attestation=await (dependencies.attest||attestServingApplicantWorker)(env);
  if(attestation.versionId===before.servingVersionId||
     !attestation.qaSecretAndSenderPresent)
    refuse("QA_LOGIN_RELEASE_VERSION_UNCHANGED");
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
  console.log("New serving staging Worker, verified QA applicant, database and storage passed. No email or payment sent.");
  return true;
}
async function checkLockedDown(env){
  const base="https://api.cloudflare.com/client/v4/accounts/"+env.CLOUDFLARE_ACCOUNT_ID+
    "/workers/scripts/"+WORKER_NAME;
  const read=async path=>{
    const resp=await fetch(base+path,{method:"GET",redirect:"error",
      headers:{Authorization:"Bearer "+env.CLOUDFLARE_API_TOKEN},
      signal:AbortSignal.timeout(12000)}).catch(()=>null);
    if(!resp?.ok)refuse("QA_LOGIN_ROLLBACK_AUDIT_UNAVAILABLE");
    const json=await resp.json().catch(()=>null);
    if(json?.success!==true)refuse("QA_LOGIN_ROLLBACK_AUDIT_UNAVAILABLE");
    return json;
  };
  const snap=currentDeploymentSnapshot(await read("/deployments"));
  if(snap.versions.length!==1||Number(snap.versions[0].percentage)!==100)
    refuse("QA_LOGIN_ROLLBACK_NOT_SINGLE_VERSION");
  const id=snap.versions[0].version_id;
  inspectFreshSafeBaseline((await read("/versions/"+encodeURIComponent(id))).result,id);
}
export async function rollback(env=process.env,dependencies={}){
  assertHotfixScope(env);
  prepare(env,{enabled:false});
  const command=dependencies.deploy||((e)=>spawnSync("npx",[
    "wrangler","deploy","--env","staging","--config",
    ".wrangler.applicant-login-hotfix.jsonc",
    "--secrets-file",tempFile(e,SECRETS),"--keep-vars",
    "--experimental-provision=false","--experimental-auto-create=false"
  ],{cwd:"worker",env:e,timeout:90000,encoding:"utf8",
    stdio:["ignore","pipe","pipe"],maxBuffer:2*1024*1024}));
  const result=command(env);
  if(result?.status!==0||result?.error)
    refuse("QA_LOGIN_ROLLBACK_DEPLOY_FAILED");
  await (dependencies.check||checkLockedDown)(env);
  console.log("Fail-closed staging Worker baseline restored with applicant login disabled. No production changes.");
  return true;
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  const stage=process.argv[2];
  (async()=>{
    if(stage==="preflight")await preflight();
    else if(stage==="prepare"){prepare();console.log("Protected staging-only release files prepared.");}
    else if(stage==="verify")await verify();
    else if(stage==="rollback")await rollback();
    else refuse("QA_LOGIN_RELEASE_INVALID_ACTION");
  })().catch(e=>{
    const code=String(e?.message||"");
    console.error(/^QA_LOGIN_[A-Z0-9_]+$/.test(code)?code:"QA_LOGIN_RELEASE_FAILED");
    process.exitCode=1;
  });
}
