// Read-only verification of the exact synthetic staging tenant's backup SQL.
// No migrations, credentials, user records, production access or deployment.
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";

export const CERTIFIED_STAGING_HOST="ep-dark-band-bebb71rp.c-9.us-east-2.aws.neon.tech";
export const STAGING_MASTER="edusentia",STAGING_TENANT="edusentia_qa_000001";
export const CHECK_NAMES=[
  "correct_synthetic_tenant_database",
  "resumable_job_migration_0092",
  "audited_interruption_migration_0095",
  "claim_function",
  "MFA_reconciliation_function",
  "append_only_reconciliation_evidence",
  "reconciliation_row_level_security",
  "worker_runtime_reconciliation_execute",
  "append_only_evidence_trigger_enabled",
  "worker_direct_audit_table_access_denied"
];
export const STAGING_SCHEMA_SQL=`select
  (current_database()='edusentia_qa_000001') as correct_database,
  exists(select 1 from app.schema_migrations where version='0092_backup_async_verify_jobs') as migration_0092,
  exists(select 1 from app.schema_migrations where version='0095_backup_recovery_interruption_audit') as migration_0095,
  (to_regprocedure('public.backup_async_claim()') is not null) as can_claim,
  (to_regprocedure('public.backup_recovery_reconcile_one(uuid,uuid,timestamp with time zone,text)') is not null) as can_reconcile,
  (to_regclass('public.backup_recovery_reconciliation_events') is not null) as audit_evidence,
  exists(select 1 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relname='backup_recovery_reconciliation_events'
      and c.relrowsecurity) as reconciliation_rls,
  exists(select 1 from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public'
      and p.oid=to_regprocedure('public.backup_recovery_reconcile_one(uuid,uuid,timestamp with time zone,text)')
      and has_function_privilege('edusentia_worker_runtime',p.oid,'EXECUTE'))
     as worker_execute,
  exists(select 1 from pg_catalog.pg_trigger t
    join pg_catalog.pg_proc p on p.oid=t.tgfoid
    where t.tgrelid=to_regclass('public.backup_recovery_reconciliation_events')
      and t.tgname='trg_backup_recovery_reconciliation_immutable'
      and t.tgenabled='O'
      and p.proname='backup_recovery_reconciliation_immutable')
    as evidence_append_only,
  case when to_regclass('public.backup_recovery_reconciliation_events') is null then false
    else not has_table_privilege('edusentia_worker_runtime',
      'public.backup_recovery_reconciliation_events','SELECT,INSERT,UPDATE,DELETE')
    end as worker_table_access_denied;`;

function queryReadOnly(url,sql){
  try{
    return execFileSync("psql",[url,"-X","-q","-A","-t","-F","|","-v","ON_ERROR_STOP=1","-c",sql],{
      encoding:"utf8",timeout:30000,stdio:["ignore","pipe","pipe"],
      env:{...process.env,PGOPTIONS:"-c default_transaction_read_only=on"}
    }).trim();
  }catch{throw Error("Read-only staging schema query failed; QA verification is blocked");}
}
export function attestStagingBackupSchema({adminUrl,run=queryReadOnly}){
  assert.ok(typeof adminUrl==="string"&&adminUrl,"Protected staging auditor URL required");
  const u=new URL(adminUrl);
  assert.equal(u.protocol,"postgresql:","Staging auditor connection must use PostgreSQL");
  assert.equal(u.hostname,CERTIFIED_STAGING_HOST,"Staging auditor host is not the certified isolated QA host");
  assert.equal(u.username,"edusentia_qa_auditor","Staging requires its restricted QA auditor");
  assert.equal(u.pathname,"/"+STAGING_MASTER,"Expected isolated QA master database");
  assert.equal(u.searchParams.get("sslmode"),"require","Neon TLS is mandatory for QA");
  assert.ok(u.password&&u.password.length>10,"Protected staging auditor secret is not configured");
  const target=new URL(u);
  target.pathname="/"+STAGING_TENANT;
  const result=run(target.toString(),STAGING_SCHEMA_SQL);
  const flags=String(result).trim().split("|");
  assert.equal(flags.length,CHECK_NAMES.length,"Incomplete staging SQL attestation response");
  assert.ok(flags.every(x=>x==="t"||x==="f"),"Invalid staging SQL attestation response");
  const missing=CHECK_NAMES.filter((_,i)=>flags[i]!=="t");
  if(missing.length)throw Error("Synthetic staging backup migrations/ACLs are incomplete: "+missing.join(", "));
  return {status:"SYNTHETIC_STAGING_BACKUP_SCHEMA_CERTIFIED",checks:CHECK_NAMES.length,
    database:STAGING_TENANT,source:"read_only",production_changed:false};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  assert.equal(process.env.BACKUP_RECOVERY_QA_ENABLED,"true",
    "Explicit synthetic recovery QA approval required");
  console.log(JSON.stringify(attestStagingBackupSchema({
    adminUrl:process.env.TEACHER_STAGING_ADMIN_NEON_URL
  })));
}
