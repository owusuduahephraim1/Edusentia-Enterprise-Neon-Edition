// Owner-protected applicant staging preflight. Only Cloudflare GETs and read-only SQL.
// Never output connection URLs, Cloudflare responses, secret values or applicant data.
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {auditStagingReadOnly} from "./launch-applicant-staging-readonly-audit.mjs";

export const QA_HOST="ep-dark-band-bebb71rp.c-9.us-east-2.aws.neon.tech";
export const QA_BRANCH="br-cool-sun-be6i7z3v";
const REPO="owusuduahephraim1/Edusentia-Enterprise-Neon-Edition";
const ACTION="READ_ONLY_APPLICANT_STAGING";

function refuse(){throw new Error("APPLICANT_STAGING_READ_ONLY_PREFLIGHT_REFUSED");}
export function assertOwnerScope(env){
  if(env.GITHUB_REPOSITORY!==REPO||
    env.GITHUB_REF!=="refs/heads/main"||
    env.GITHUB_ACTOR!=="owusuduahephraim1"||
    env.GITHUB_EVENT_NAME!=="workflow_dispatch"||
    env.APPLICANT_QA_ACTION!==ACTION||
    !/^[0-9a-f]{32}$/i.test(String(env.CLOUDFLARE_ACCOUNT_ID||""))||
    String(env.CLOUDFLARE_API_TOKEN||"").length<20)refuse();
  return true;
}
function parseUrl(raw,role){
  let url;
  try{url=new URL(raw);}catch{refuse();}
  if(!["postgres:","postgresql:"].includes(url.protocol)||
     url.hostname!==QA_HOST||
     url.pathname!=="/edusentia"||
     decodeURIComponent(url.username)!==role||
     !url.password||
     !["require","verify-full"].includes(url.searchParams.get("sslmode")||"")||
     url.hash)refuse();
  return url;
}
export function assertQaConnections(env){
  if(env.TEACHER_STAGING_EXPECTED_HOST!==QA_HOST)refuse();
  const worker=parseUrl(env.TEACHER_STAGING_WORKER_NEON_URL,"edusentia_worker_login");
  const auditor=parseUrl(env.TEACHER_STAGING_ADMIN_NEON_URL,"edusentia_qa_auditor");
  if(worker.toString()===auditor.toString())refuse();
  return {auditor,qaHost:QA_HOST,qaBranch:QA_BRANCH};
}
export const QA_READ_ONLY_SQL=[
  "select case when",
  "current_database()='edusentia'",
  "and current_user='edusentia_qa_auditor'",
  "and current_setting('neon.branch_id',true)='"+QA_BRANCH+"'",
  "and (select count(*) from app.schema_migrations",
  "where version in ('0025h_registration_contact_email','0025j_registration_applicant_identity'))=2",
  "and (select count(*) from platform.school_registrations)=0",
  "and (select count(*) from platform.registration_applicant_accounts)=0",
  "and (select count(*) from platform.tenant_control where tenant_code !~ '^QA_')=0",
  "and (select count(*) from platform.tenant_control where tenant_code='NIS-000001')=0",
  "then 'READY' else 'BLOCKED' end"
].join(" ");
export function assertSafeDatabaseResult(result){
  if(String(result||"").trim()!=="READY")refuse();
  return true;
}
function readQaDatabase(auditor){
  // PG credentials remain in child environment, not the process command-line.
  const pgenv={
    ...process.env,PGHOST:auditor.hostname,PGPORT:auditor.port||"5432",
    PGUSER:decodeURIComponent(auditor.username),
    PGPASSWORD:decodeURIComponent(auditor.password),
    PGDATABASE:"edusentia",
    PGSSLMODE:auditor.searchParams.get("sslmode"),
    PGOPTIONS:"-c default_transaction_read_only=on -c statement_timeout=10000"
  };
  const result=spawnSync("psql",["-XAt","-v","ON_ERROR_STOP=1","-c",QA_READ_ONLY_SQL],{
    env:pgenv,encoding:"utf8",timeout:25000,stdio:["ignore","pipe","pipe"]
  });
  if(result.error||result.status!==0)refuse();
  return result.stdout;
}
export async function run(env=process.env,dependencies={}){
  assertOwnerScope(env);
  const cfg=assertQaConnections(env);
  const auditor=dependencies.auditStaging||auditStagingReadOnly;
  const cloud=await auditor({env:{...env,EDUSENTIA_LAUNCH_QA_ACTION:"AUDIT_BOTH_READ_ONLY"}});
  if(cloud?.outcome!=="STAGING_BINDING_AUDIT_PASSED"||
     cloud?.applicantActivationDisabled!==true||
     cloud?.productionPaymentDisabled!==true||
     cloud?.madeProviderWrites!==false)refuse();
  const read=dependencies.readDatabase||readQaDatabase;
  assertSafeDatabaseResult(read(cfg.auditor));
  const evidence={
    ok:true,scope:"applicant-staging-read-only",branch:QA_BRANCH,
    syntheticQaMasterVerified:true,applicantMigrationsInstalled:true,
    currentStagingBindingsVerified:true,applicantActivationDisabled:true,
    realEmailTestPerformed:false,productionActivationAuthorized:false,
    secretsOrSchoolRecordsExposed:false,cloudflareOrNeonWrites:false
  };
  if(!dependencies.silent)process.stdout.write(JSON.stringify(evidence)+"\n");
  return evidence;
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  run().catch(()=>{console.error("Applicant staging readiness blocked. No email, deployment, applicant or billing change.");process.exitCode=1;});
}
