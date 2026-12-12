// Explicit owner-protected QA master 0025n gate. No production connection,
// school provisioning, applicant email, password, billing or tenant change.
// Only direct edusentia_owner on the known independent synthetic Neon QA branch.
import fs from "node:fs";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {verifyQaOwnerUrl,QA_BRANCH,QA_PROJECT,QA_HOST} from "./qa-tenant-template-preflight.mjs";

export const PREFLIGHT="CHECK_QA_PUBLIC_CODE_READINESS";
export const INSTALL="INSTALL_QA_PUBLIC_CODES";
export const APPROVAL="I_APPROVE_QA_ONLY_PUBLIC_CODE_MIGRATION";
export const REHEARSE="REHEARSE_QA_APPROVAL_ROLLBACK";
export const REHEARSE_APPROVAL="I_APPROVE_QA_ONLY_TRANSACTION_ROLLBACK";
const REPO="owusuduahephraim1/Edusentia-Enterprise-Neon-Edition";
const FILE="database/migrations/0025n_automatic_public_school_codes.sql";
const UUID_RUN=/^[0-9]+$/;
export function fail(code){throw Error(code);}
export function assertScope(env,{install=false,rehearse=false}={}){
  if(install&&rehearse)fail("QA_PUBLIC_CODE_ACTION_CONFLICT");
  if(env.GITHUB_REPOSITORY!==REPO||env.GITHUB_REF!=="refs/heads/main"||
    env.GITHUB_REF_NAME!=="main"||env.GITHUB_HEAD_REF||
    env.GITHUB_EVENT_NAME!=="workflow_dispatch"||
    env.GITHUB_ACTOR!=="owusuduahephraim1"||
    !UUID_RUN.test(String(env.GITHUB_RUN_ID||""))||
    env.EDUSENTIA_QA_PROJECT!==QA_PROJECT||
    env.EDUSENTIA_QA_BRANCH!==QA_BRANCH||
    env.EDUSENTIA_QA_HOST!==QA_HOST||
    env.APPLICANT_QA_SCHEMA_ACTION!==(install?INSTALL:rehearse?REHEARSE:PREFLIGHT)||
    (install&&env.APPLICANT_QA_SCHEMA_APPROVAL!==APPROVAL)||
    (rehearse&&env.APPLICANT_QA_SCHEMA_APPROVAL!==REHEARSE_APPROVAL))
    fail("QA_PUBLIC_CODE_OWNER_SCOPE_DENIED");
  // GitHub resolves an undefined environment secret to an empty string.
  // Emit only a safe machine-readable failure code, never the connection URL.
  if(!String(env.QA_TENANT_TEMPLATE_OWNER_URL||"").trim())
    fail("QA_PUBLIC_CODE_QA_OWNER_SECRET_MISSING");
  try{
    return verifyQaOwnerUrl(env.QA_TENANT_TEMPLATE_OWNER_URL);
  }catch{
    // The value might identify the wrong project, branch, owner or pooled
    // endpoint. Refuse without revealing host credentials in Actions logs.
    fail("QA_PUBLIC_CODE_QA_OWNER_SECRET_INVALID");
  }
}

export const INVENTORY_SQL=[
 "select jsonb_build_object(",
 " 'db',current_database(), 'role',current_user,",
 " 'branch',current_setting('neon.branch_id',true),",
 " 'template_owner',(select pg_get_userbyid(datdba) from pg_database where datname='edusentia_tenant_template'),",
 " 'template_locked',(select not datallowconn from pg_database where datname='edusentia_tenant_template'),",
 " 'verified_pilot',(select count(*) from platform.registration_applicant_accounts a",
 "     join platform.school_registrations r on r.id=a.registration_id",
 "     where r.school_name='QA Applicant Verified Email Pilot'",
 "       and r.status='pending' and lower(r.contact_email)='info@edusentia.com'",
 "       and a.verified_at is not null and a.password_hash is not null",
 "       and a.password_salt is not null and a.verification_token_hash is null),",
 " 'registrations',(select count(*) from platform.school_registrations),",
 " 'applicants',(select count(*) from platform.registration_applicant_accounts),",
 " 'foreign_tenants',(select count(*) from platform.tenant_control where tenant_code !~ '^QA_'),",
 " 'qa_tenants',(select count(*) from platform.tenant_control),",
 " 'mfa_superadmins',(select count(*) from platform.admins where active and role='platform_super_admin' and mfa_required),",
 " 'starter_plans',(select count(*) from platform.license_plans where active and code='starter'),",
 " 'migration',(select count(*) from app.schema_migrations where version='0025n_automatic_public_school_codes'),",
 " 'column_exists',exists(select 1 from information_schema.columns",
 "    where table_schema='platform' and table_name='tenant_control' and column_name='public_school_code'),",
 " 'reservations_exist',to_regclass('platform.school_public_code_reservations') is not null,",
 " 'triggers',(select count(*) from pg_trigger where tgrelid='platform.tenant_control'::regclass",
 "    and tgname in ('tenant_public_code_insert','tenant_public_code_update_protection') and not tgisinternal),",
 " 'immutable_reservations',(select count(*) from pg_trigger",
 "    where tgrelid=to_regclass('platform.school_public_code_reservations')",
 "      and tgname='school_public_code_immutable' and not tgisinternal),",
 " 'registration_digest',(select md5(coalesce(string_agg(",
 "      id::text || '|' || status || '|' || coalesce(tenant_id::text,''),'#' order by id::text),'none'))",
 "      from platform.school_registrations),",
 " 'applicant_digest',(select md5(coalesce(string_agg(",
 "      registration_id::text || '|' || coalesce(verified_at::text,'')",
 "      || '|' || coalesce(credential_transferred_at::text,''),'#' order by registration_id::text),'none'))",
 "      from platform.registration_applicant_accounts),",
 " 'tenant_digest',(select md5(coalesce(string_agg(",
 "      tenant_id::text || '|' || tenant_code || '|' || status || '|'",
 "      || coalesce(database_name,'') || '|' || coalesce(to_jsonb(tc)->>'public_school_code',''),",
 "      '#' order by tenant_id::text),'none')) from platform.tenant_control tc)",
 ")::text;"
].join("\n");

const digestKeys=["registration_digest","applicant_digest","tenant_digest"];
export function classifyInventory(v){
  if(!v||v.db!=="edusentia"||v.role!=="edusentia_owner"||v.branch!==QA_BRANCH||
    v.template_owner!=="edusentia_provisioner"||v.template_locked!==true||
    Number(v.verified_pilot)!==1||Number(v.registrations)!==1||
    Number(v.applicants)!==1||Number(v.foreign_tenants)!==0||
    Number(v.qa_tenants)!==1||Number(v.mfa_superadmins)<1||
    Number(v.starter_plans)!==1||digestKeys.some(k=>!/^[0-9a-f]{32}$/.test(String(v[k]||""))))
    fail("QA_PUBLIC_CODE_INVENTORY_REFUSED");
  const installed=Number(v.migration)===1&&v.column_exists===true&&
    v.reservations_exist===true&&Number(v.triggers)===2&&Number(v.immutable_reservations)===1;
  const missing=Number(v.migration)===0&&v.column_exists===false&&
    v.reservations_exist===false&&Number(v.triggers)===0&&Number(v.immutable_reservations)===0;
  if(!installed&&!missing)fail("QA_PUBLIC_CODE_PARTIAL_SCHEMA_REFUSED");
  return {state:installed?"QA_SCHEMA_INSTALLED":"QA_SCHEMA_INSTALL_REQUIRED",
    installRequired:missing,digests:Object.fromEntries(digestKeys.map(k=>[k,v[k]]))};
}
function postgresEnv(env,connection,{readOnly=true}={}){
  return {...env,PGHOST:connection.hostname,PGPORT:"5432",
    PGUSER:connection.username,PGPASSWORD:connection.password,PGDATABASE:connection.database,
    PGSSLMODE:connection.sslmode,
    PGOPTIONS:"-c statement_timeout=20000"+(readOnly?" -c default_transaction_read_only=on":""),
    PGAPPNAME:"edusentia-applicant-qa-public-code-"+(readOnly?"audit":"install")};
}
function runPsql(argv,pgEnv){
  const result=spawnSync("psql",argv,{
    env:pgEnv,encoding:"utf8",timeout:45000,maxBuffer:1024*1024,
    stdio:["ignore","pipe","pipe"]});
  // stderr and stdout on failure can contain SQL/source details: no printing.
  if(result.error||result.status!==0)fail("QA_PUBLIC_CODE_PSQL_FAILED");
  return result.stdout?.trim()||"";
}
export function readInventory(env,connection,exec=runPsql){
  const output=exec(["-XAt","-v","ON_ERROR_STOP=1","-c",INVENTORY_SQL],
    postgresEnv(env,connection,{readOnly:true}));
  try{return JSON.parse(output);}catch{fail("QA_PUBLIC_CODE_INVALID_INVENTORY");}
}
export function comparePreserved(before,after){
  for(const key of digestKeys)
    if(before[key]!==after[key])fail("QA_PUBLIC_CODE_EXISTING_RECORD_CHANGED");
  return true;
}
export function preflight(env=process.env,{inventory=readInventory}={}){
  const connection=assertScope(env);
  const state=classifyInventory(inventory(env,connection));
  const safe={ok:true,scope:"synthetic-qa-master-only",
    result:state.state,alreadyInstalled:!state.installRequired,
    productionUnchanged:true,applicantsUntouched:true,provisioningPerformed:false};
  console.log(JSON.stringify(safe));
  return safe;
}
export function install(env=process.env,{inventory=readInventory,exec=runPsql}={}){
  const connection=assertScope(env,{install:true});
  const baseline=inventory(env,connection),state=classifyInventory(baseline);
  if(state.installRequired){
    // Repository reviewed additive migration performs its own BEGIN/COMMIT.
    if(!fs.existsSync(FILE))fail("QA_PUBLIC_CODE_MIGRATION_SOURCE_MISSING");
    exec(["-X","-q","-v","ON_ERROR_STOP=1","-f",FILE],
      postgresEnv(env,connection,{readOnly:false}));
  }
  const after=inventory(env,connection),final=classifyInventory(after);
  if(final.installRequired)fail("QA_PUBLIC_CODE_SCHEMA_NOT_INSTALLED");
  comparePreserved(state.digests,final.digests);
  const out={ok:true,result:"QA_PUBLIC_CODES_READY",migrated:state.installRequired,
    oldApplicantsPreserved:true,oldTenantRecordsPreserved:true,
    productionUnchanged:true,newSchoolsProvisioned:false,
    realEmailSent:false,paystackChanged:false};
  console.log(JSON.stringify(out));
  return out;
}
export function rehearse(env=process.env,{inventory=readInventory,exec=runPsql}={}){
  const connection=assertScope(env,{rehearse:true});
  const before=inventory(env,connection),state=classifyInventory(before);
  if(state.installRequired)fail("QA_PUBLIC_CODE_MIGRATION_REQUIRED");
  const fixture="tests/fixtures/applicant-qa-approval-rollback.sql";
  if(!fs.existsSync(fixture))fail("QA_PUBLIC_CODE_REVIEW_SQL_MISSING");
  const text=fs.readFileSync(fixture,"utf8");
  // Positive and negative synthetic approval DB tests must run inside a
  // single explicit transaction that is rolled back, never committed.
  if(!/^begin;[\s\S]*rollback;\s*$/im.test(text.replace(/^--[^\n]*\n/gm,""))||
     /\bcommit\s*;/i.test(text))fail("QA_PUBLIC_CODE_REVIEW_NOT_ROLLBACK_ONLY");
  exec(["-X","-q","-v","ON_ERROR_STOP=1","-f",fixture],
    postgresEnv(env,connection,{readOnly:false}));
  const after=inventory(env,connection),final=classifyInventory(after);
  if(final.installRequired)fail("QA_PUBLIC_CODE_SCHEMA_NOT_INSTALLED");
  comparePreserved(state.digests,final.digests);
  const result={ok:true,result:"QA_REVIEW_DATABASE_ROLLBACK_PASSED",
    basicJhsApprovalRehearsed:true,shsApprovalRehearsed:true,
    denialRehearsed:true,zeroNewTenants:true,
    productionUnchanged:true,realApplicantUnchanged:true,
    mfaHttpAcceptanceNotClaimed:true,provisionerNotInvoked:true};
  console.log(JSON.stringify(result));
  return result;
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  try{
    const mode=process.argv[2];
    if(mode==="preflight")preflight();
    else if(mode==="install")install();
    else if(mode==="rehearse")rehearse();
    else fail("QA_PUBLIC_CODE_ACTION_UNKNOWN");
  }catch(e){const code=String(e?.message||"");
    console.error(/^QA_PUBLIC_CODE_[A-Z0-9_]+$/.test(code)?code:
      "QA_PUBLIC_CODE_GATE_REFUSED");
    process.exitCode=1;
  }
}
