/**
 * Fail-closed source verification for an explicitly owner-dispatched STAGING-ONLY
 * DATABASE_URL rebinding. This script does not access Cloudflare or write Neon.
 * The protected workflow separately verifies serving Worker flags before/after.
 */
import fs from "node:fs";
import {fileURLToPath} from "node:url";

const EXPECTED=Object.freeze({
  repository:"owusuduahephraim1/Edusentia-Enterprise-Neon-Edition",
  actor:"owusuduahephraim1",
  host:"ep-dark-band-bebb71rp.c-9.us-east-2.aws.neon.tech",
  project:"damp-bird-25634962",
  branch:"br-cool-sun-be6i7z3v",
  database:"edusentia",
  role:"edusentia_worker_login",
  worker:"edusentia-enterprise-neon-api-staging",
  origin:"https://edusentia-library-staging.pages.dev",
  tenant:"QA_EDUSENTIA_BILLING"
});
export class QaStagingRefusal extends Error {
  constructor(code){super(code);this.name="QaStagingRefusal";this.code=code;}
}
const refuse=code=>{throw new QaStagingRefusal(code);};

export function assertStagingConfig(config){
  const e=config?.env?.staging, v=e?.vars||{};
  if(config?.name!=="edusentia-enterprise-neon-api"||
     e?.workers_dev!==true||v.APP_ORIGIN!==EXPECTED.origin||
     v.TURNSTILE_TEST_MODE!=="true"||
     v.SCHOOL_ACCESS_GATE_ENABLED!=="true"||
     v.BILLING_CHECKOUT_ENABLED!=="false"||
     v.PAYSTACK_MODE!=="disabled"||
     v.PAYSTACK_LIVE_APPROVED!=="false"||
     v.SCHOOL_APPLICANT_LOGIN_ENABLED==="true"||
     !Array.isArray(e.triggers?.crons)||e.triggers.crons.length!==0||
     e.r2_buckets?.find(x=>x.binding==="OBJECTS")?.bucket_name!=="edusentia-teacher-library-staging"||
     config.r2_buckets?.find(x=>x.binding==="OBJECTS")?.bucket_name==="edusentia-teacher-library-staging")
     refuse("STAGING_WORKER_CONFIG_NOT_ISOLATED");
  return true;
}
export function assertSourceScope(env={},config){
  if(env.GITHUB_REPOSITORY!==EXPECTED.repository||
     env.GITHUB_ACTOR!==EXPECTED.actor||
     env.GITHUB_REF!=="refs/heads/main"||
     env.GITHUB_EVENT_NAME!=="workflow_dispatch"||
     env.EDUSENTIA_QA_DB_ACTION!=="ATTEST_AND_REBIND_STAGING_ONLY")
    refuse("OWNER_MAIN_STAGING_OPT_IN_REQUIRED");
  if(!/^[0-9a-f]{32}$/i.test(String(env.CLOUDFLARE_ACCOUNT_ID||""))||
     String(env.CLOUDFLARE_API_TOKEN||"").length<20)
    refuse("CLOUDFLARE_STAGING_AUTH_NOT_CONFIGURED");
  assertStagingConfig(config);
  if(env.TEACHER_STAGING_EXPECTED_HOST!==EXPECTED.host)
    refuse("APPROVED_QA_HOST_MISMATCH");
  let u;
  try{u=new URL(String(env.TEACHER_STAGING_WORKER_NEON_URL||""));}
  catch{refuse("QA_WORKER_URL_MISSING");}
  if(!["postgres:","postgresql:"].includes(u.protocol)||
     u.hostname!==EXPECTED.host||u.username!==EXPECTED.role||
     u.pathname!=="/"+EXPECTED.database||!u.password||
     !["require","verify-full"].includes(u.searchParams.get("sslmode"))||
     u.hostname.includes("-pooler")||u.port&&u.port!=="5432"||
     u.hash)
    refuse("QA_URL_NOT_APPROVED_PROJECT_ROLE_OR_DB");
  return true;
}
export async function attestQaSource({env=process.env,config,client}={}){
  const cfg=config||JSON.parse(fs.readFileSync(new URL("../worker/wrangler.jsonc",import.meta.url),"utf8"));
  assertSourceScope(env,cfg);
  const database=client||(await import("@neondatabase/serverless")).neon(env.TEACHER_STAGING_WORKER_NEON_URL);
  // The query uses only fixed, non-sensitive constants. Never log the URL.
  let rows;
  try{
    rows=await database.query(
      "select current_setting('neon.project_id',true) as project_id,"+
      " current_setting('neon.branch_id',true) as branch_id,"+
      " current_database() as database_name,current_user as role_name,"+
      " (select count(*)::int from platform.tenant_control where tenant_code=$1) as qa_tenants,"+
      " (select count(*)::int from platform.tenant_control where tenant_code='NIS-000001') as nipe_tenants",
      [EXPECTED.tenant]
    );
  }catch{refuse("QA_SOURCE_QUERY_FAILED");}
  const x=rows?.[0];
  if(rows.length!==1||x.project_id!==EXPECTED.project||
     x.branch_id!==EXPECTED.branch||x.database_name!==EXPECTED.database||
     x.role_name!==EXPECTED.role||Number(x.qa_tenants)!==1||
     Number(x.nipe_tenants)!==0)
    refuse("QA_SOURCE_IDENTITY_OR_ISOLATION_MISMATCH");
  return Object.freeze({
    outcome:"QA_SOURCE_VERIFIED_FOR_STAGING_ONLY_REBIND",
    projectAndBranchVerified:true,
    restrictedWorkerLoginVerified:true,
    oneSyntheticTenant:true,
    productionSchoolAbsent:true,
    verifiedDeployedCloudflareSecret:false,
    databaseWrites:0,
    productionChanges:0
  });
}
if(process.argv[1]&&import.meta.url===new URL("file://"+process.argv[1]).href){
  attestQaSource().then(x=>process.stdout.write(JSON.stringify(x)+"\n"))
    .catch(e=>{process.stderr.write((e instanceof QaStagingRefusal?e.code:"QA_SOURCE_ATTESTATION_FAILED")+"\n");process.exitCode=1;});
}
