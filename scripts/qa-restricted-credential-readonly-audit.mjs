/**
 * Owner-only, read-only evidence for QA provisioner and restricted renewal
 * credentials. Neither the credentials nor Cloudflare secret values can be
 * recovered from this workflow. It never deploys or provisions.
 */
import {pathToFileURL} from "node:url";
import {currentDeploymentSnapshot,normalizeBindings} from "./audit-resend-undeployed-worker-version.mjs";
import {inspectStagingVersion} from "./launch-applicant-staging-readonly-audit.mjs";

const QA=Object.freeze({
  repo:"owusuduahephraim1/Edusentia-Enterprise-Neon-Edition",
  worker:"edusentia-enterprise-neon-api-staging",
  host:"ep-dark-band-bebb71rp.c-9.us-east-2.aws.neon.tech",
  project:"damp-bird-25634962",
  branch:"br-cool-sun-be6i7z3v",
  db:"edusentia",
  provisioner:"edusentia_provisioner_login",
  renewal:"edusentia_worker_login",
  template:"edusentia_tenant_template"
});
export class QaCredentialRefusal extends Error{
  constructor(code){super(code);this.name="QaCredentialRefusal";this.code=code;}
}
const deny=code=>{throw new QaCredentialRefusal(code);};

export function assertScope(env={}){
  if(env.GITHUB_REPOSITORY!==QA.repo||
     env.GITHUB_ACTOR!=="owusuduahephraim1"||
     env.GITHUB_REF!=="refs/heads/main"||
     env.GITHUB_EVENT_NAME!=="workflow_dispatch"||
     env.EDUSENTIA_QA_CREDENTIAL_ACTION!=="ATTEST_ONLY_NO_WRITES"||
     !/^[a-f0-9]{32}$/i.test(String(env.CLOUDFLARE_ACCOUNT_ID||""))||
     String(env.CLOUDFLARE_API_TOKEN||"").length<20||
     env.TEACHER_STAGING_EXPECTED_HOST!==QA.host)
    deny("QA_CREDENTIALS_OWNER_MAIN_PROTECTION_REQUIRED");
}
export function validatePrivateQaUrl(value,expectedRole){
  if(typeof value!=="string"||!value.trim())deny("QA_CREDENTIAL_MISSING_"+expectedRole.toUpperCase());
  let u;
  try{u=new URL(value);}catch{deny("QA_CONNECTION_URL_INVALID");}
  if(!["postgresql:","postgres:"].includes(u.protocol)||
     u.hostname!==QA.host||
     decodeURIComponent(u.username)!==expectedRole||
     !u.password||u.pathname!=="/"+QA.db||
     (u.port&&u.port!=="5432")||u.hash||
     !["require","verify-full"].includes(u.searchParams.get("sslmode"))||
     u.hostname.includes("-pooler")||
     [...u.searchParams.keys()].some(x=>!["sslmode","channel_binding","application_name"].includes(x)))
    deny("QA_CREDENTIAL_HOST_ROLE_OR_DATABASE_MISMATCH");
  return true;
}
function assertIdentity(row,role){
  if(!row||row.project_id!==QA.project||row.branch_id!==QA.branch||
     row.database_name!==QA.db||row.role_name!==role)
    deny("QA_AUTHENTICATED_PROJECT_BRANCH_OR_ROLE_MISMATCH");
}
export function verifyProvisionerRow(row){
  assertIdentity(row,QA.provisioner);
  if(row.is_provisioner_restricted!==true||
     row.template_owner!=="edusentia_provisioner"||
     row.template_connections!==false||
     row.template_present!==true)
    deny("QA_PROVISIONER_ROLE_OR_LOCKED_TEMPLATE_NOT_READY");
  return {role:QA.provisioner,identityVerified:true,templateLocked:true,
    templateContentsCertified:false,createsDatabases:false};
}
export function verifyRenewalRow(row){
  assertIdentity(row,QA.renewal);
  if(row.role_restricted!==true||
     row.renewal_table_exists!==true||
     row.can_read!==true||row.no_direct_write!==true||
     Number(row.allowed_rpcs)!==4||
     Number(row.renewal_migrations)!==2)
    deny("QA_RENEWAL_ROLE_OR_ACL_NOT_READY");
  return {role:QA.renewal,identityVerified:true,
    approvedRpcs:4,renewalMigrations:2,noDirectTableWrites:true};
}
const PROVISIONER_SQL=[
 "select current_setting('neon.project_id',true) as project_id,",
 "current_setting('neon.branch_id',true) as branch_id,",
 "current_database() as database_name,current_user as role_name,",
 "(select rolcreatedb and not rolsuper and not rolcreaterole and not rolbypassrls from pg_roles where rolname=current_user) as is_provisioner_restricted,",
 "(select count(*)=1 from pg_database where datname='edusentia_tenant_template') as template_present,",
 "(select pg_get_userbyid(datdba) from pg_database where datname='edusentia_tenant_template') as template_owner,",
 "(select datallowconn from pg_database where datname='edusentia_tenant_template') as template_connections"
].join(" ");
const RENEWAL_SQL=[
 "select current_setting('neon.project_id',true) as project_id,",
 "current_setting('neon.branch_id',true) as branch_id,",
 "current_database() as database_name,current_user as role_name,",
 "(select not rolcreatedb and not rolsuper and not rolcreaterole and not rolbypassrls from pg_roles where rolname=current_user) as role_restricted,",
 "(to_regclass('platform.license_renewal_proposals') is not null) as renewal_table_exists,",
 "has_table_privilege(current_user,'platform.license_renewal_proposals','SELECT') as can_read,",
 "not has_table_privilege(current_user,'platform.license_renewal_proposals','INSERT,UPDATE,DELETE,TRUNCATE') as no_direct_write,",
 "(select count(*)::int from pg_proc p join pg_namespace n on n.oid=p.pronamespace",
 "where n.nspname='platform' and p.proname in(",
 "'save_license_renewal_proposal','approve_license_renewal_proposal',",
 "'cancel_license_renewal_proposal','issue_approved_license_renewal')",
 "and has_function_privilege(current_user,p.oid,'EXECUTE')) as allowed_rpcs,",
 "(select count(*)::int from app.schema_migrations",
 "where version in ('0025l_license_renewal_management','0025m_license_renewal_runtime_grants')) as renewal_migrations"
].join(" ");
export async function verifyQaConnection({connectionString,expectedRole,client}){
  validatePrivateQaUrl(connectionString,expectedRole);
  let rows;
  try{
    const sql=client||(await import("@neondatabase/serverless")).neon(connectionString);
    rows=await sql.query(expectedRole===QA.provisioner?PROVISIONER_SQL:RENEWAL_SQL,[]);
  }catch{deny("QA_RESTRICTED_DATABASE_CONNECTION_FAILED");}
  if(!Array.isArray(rows)||rows.length!==1)deny("QA_RESTRICTED_QUERY_UNEXPECTED_RESULT");
  return expectedRole===QA.provisioner?
    verifyProvisionerRow(rows[0]):verifyRenewalRow(rows[0]);
}
export function assessWorkerBindings(version){
  const list=normalizeBindings(version?.resources?.bindings);
  const map=new Map(list.map(x=>[x.name,x.type]));
  if(map.size!==list.length)deny("QA_STAGING_BINDINGS_DUPLICATE");
  for(const name of ["DATABASE_URL","RESEND_API_KEY","TURNSTILE_SECRET"]){
    if(map.get(name)!=="secret_text")deny("QA_STAGE_REQUIRED_SECRET_MISSING");
  }
  const provisionerPresent=map.get("PROVISIONER_DATABASE_URL")==="secret_text";
  const renewalPresent=map.get("LICENSE_RENEWAL_DATABASE_URL")==="secret_text";
  if(map.has("PROVISIONER_DATABASE_URL")&&!provisionerPresent||
     map.has("LICENSE_RENEWAL_DATABASE_URL")&&!renewalPresent)
    deny("QA_RESTRICTED_BINDING_NOT_ENCRYPTED");
  return {provisionerBindingPresent:provisionerPresent,
    renewalBindingPresent:renewalPresent,
    deployedProvisionerTargetAttested:false,deployedRenewalTargetAttested:false};
}
export async function checkServingBindings({env=process.env,fetcher=fetch}={}){
  assertScope(env);
  const root="https://api.cloudflare.com/client/v4/accounts/"+env.CLOUDFLARE_ACCOUNT_ID+
    "/workers/scripts/"+QA.worker;
  async function get(path){
    let response,body;
    try{
      response=await fetcher(root+path,{method:"GET",redirect:"error",
        signal:AbortSignal.timeout(20000),
        headers:{Authorization:"Bearer "+env.CLOUDFLARE_API_TOKEN}});
      if(!response.ok)deny("QA_CLOUDFLARE_READ_FAILED");
      body=await response.json();
    }catch(e){if(e instanceof QaCredentialRefusal)throw e;deny("QA_CLOUDFLARE_READ_FAILED");}
    if(body?.success!==true)deny("QA_CLOUDFLARE_RESPONSE_INVALID");
    return body;
  }
  const before=currentDeploymentSnapshot(await get("/deployments"));
  if(before.versions.length!==1||before.versions[0].percentage!==100)
    deny("QA_STAGING_DEPLOYMENT_NOT_STABLE");
  const versionId=before.versions[0].version_id;
  const version=await get("/versions/"+encodeURIComponent(versionId));
  try{
    inspectStagingVersion(version.result,versionId);
  }catch(error){
    // The original baseline validator intentionally rejects enabled login.
    // Require the complete protected intake contract for that state only.
    if(error.code!=="STAGING_APPLICANT_ACTIVATION_NOT_AUTHORIZED")
      deny("QA_STAGING_VERSION_REJECTED");
    const {normalizeQaVersionBindings,verifyBindings}=await import("./applicant-staging-real-email.mjs");
    try{verifyBindings(normalizeQaVersionBindings(version.result.resources.bindings));}
    catch{deny("QA_STAGING_PROTECTED_LOGIN_REJECTED");}
  }
  const evidence=assessWorkerBindings(version.result);
  const after=currentDeploymentSnapshot(await get("/deployments"));
  if(JSON.stringify(before)!==JSON.stringify(after))deny("QA_STAGING_DEPLOYMENT_CHANGED_DURING_AUDIT");
  return {servingVersionId:versionId,...evidence};
}
export async function audit({env=process.env,fetcher=fetch,clients={}}={}){
  assertScope(env);
  // Require explicit private urls: there is no fallback to QA owner or production.
  const provisioner=await verifyQaConnection({
    connectionString:env.TEACHER_STAGING_PROVISIONER_NEON_URL,
    expectedRole:QA.provisioner,client:clients.provisioner});
  const renewal=await verifyQaConnection({
    connectionString:env.LICENSE_RENEWAL_STAGING_NEON_URL,
    expectedRole:QA.renewal,client:clients.renewal});
  const serving=await checkServingBindings({env,fetcher});
  return {outcome:"QA_RESTRICTED_CREDENTIALS_SOURCE_VERIFIED_READ_ONLY",
    provisioner,renewal,serving,templateContentCertified:false,
    providerWrites:0,databaseWrites:0,productionWrites:0,
    applicantGo:false,commercialGo:false,
    note:"Cloudflare secret names/types cannot authenticate encrypted targets. A separate protected staging-only candidate install and exact-version proof is required."};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const cmd=process.argv[2]||"all";
  const operation=cmd==="bindings"?checkServingBindings():cmd==="all"?audit():Promise.reject(new QaCredentialRefusal("QA_AUDIT_COMMAND_UNRECOGNIZED"));
  operation.then(x=>process.stdout.write(JSON.stringify(x)+"\n"))
    .catch(e=>{process.stderr.write((e instanceof QaCredentialRefusal?e.code:"QA_RESTRICTED_ATTESTATION_FAILED")+"\n");process.exitCode=1;});
}
