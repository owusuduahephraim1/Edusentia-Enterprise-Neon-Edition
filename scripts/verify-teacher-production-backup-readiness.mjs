// Fail-closed, read-only release gate. Requires a verified, current encrypted
// school backup and its successful in-memory recovery test for every school
// with operational data. The single pre-registered WWM onboarding-only tenant
// may be excepted ONLY after a whole-public-schema read-only baseline scan.
// Never inspects school records or prints database URLs, passwords, or object keys.
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {validateProductionConnection} from "./verify-teacher-production-readiness.mjs";

export const BACKUP_CHECK_SQL = [
  "SELECT CASE WHEN EXISTS (",
  " SELECT 1 FROM public.backup_exports b",
  " WHERE b.id=(",
  "   SELECT recent.id FROM public.backup_exports recent",
  "   WHERE recent.backup_type='full' AND recent.status='completed'",
  "   ORDER BY recent.completed_at DESC NULLS LAST, recent.created_at DESC, recent.id DESC",
  "   LIMIT 1",
  " )",
  " AND b.backup_type='full' AND b.status='completed'",
  " AND b.verification_status='passed' AND b.encrypted IS TRUE",
  " AND b.completed_at > now() - interval '72 hours'",
  " AND b.expires_at > now() AND b.verification_checked_at IS NOT NULL",
  " AND b.verification_checked_at>=b.completed_at",
  " AND coalesce(b.storage_bytes,0)>0",
  " AND b.checksum ~ '^[a-f0-9]{64}$'",
  " AND nullif(b.manifest_path,'') IS NOT NULL",
  " AND nullif(b.database_path,'') IS NOT NULL",
  // This is a minimum DB-side receipt requirement, not independent proof that
  // the remote object exists: that requires a separate provider readback gate.
  " AND b.offsite_copied_at IS NOT NULL",
  " AND b.offsite_copied_at>=b.completed_at",
  " AND b.offsite_copied_at<=now()",
  " AND nullif(btrim(coalesce(b.offsite_copy_note,'')),'') IS NOT NULL",
  " AND EXISTS (",
  "   SELECT 1 FROM public.recovery_test_runs r",
  "   WHERE r.backup_export_id=b.id AND r.status='passed'",
  "   AND coalesce(r.checked_tables,0)>0",
  "   AND coalesce(r.checked_storage_objects,0)>0",
  "   AND coalesce(r.checked_storage_bytes,0)>=b.storage_bytes",
  "   AND coalesce(r.checked_storage_objects,0)>=",
  "     (SELECT coalesce(sum(item.value::int),0) FROM jsonb_each_text(",
  "       coalesce(b.storage_object_counts,'{}'::jsonb)) item)",
  "   AND r.completed_at>=b.completed_at",
  " )",
  // Open/stranded recovery tests cannot be silently treated as success.
  " AND NOT EXISTS (",
  "   SELECT 1 FROM public.recovery_test_runs pending",
  "   WHERE pending.backup_export_id=b.id",
  "   AND pending.status IN ('pending','processing')",
  " )",
  ") THEN 1 ELSE 0 END"
].join(" ");

// Explicit, short-lived exemption for the owner's newly onboarded WWM school.
// Checked on every deployment, never generalised to other tenants. Even one
// operational row in an otherwise empty school makes a full backup mandatory.
// WWM still has a bootstrap administrator and audit/settings records; this does
// NOT claim its database contains zero information.
export const WWM_ONBOARDING_TABLE_LIMITS=Object.freeze({
  profiles:1,
  school_settings:1,
  audit_log:14,
  assessment_schemes:1,
  assessment_components:2,
  grading_scales:6,
  finance_hold_policy:1
});
export const WWM_PUBLIC_TABLES_SQL=[
  // pg_class.relkind has PostgreSQL internal "char" type; PG17 will not
  // implicitly choose a text concatenation operator. Cast explicitly.
  "SELECT c.relname||'|'||c.relkind::text",
  "FROM pg_catalog.pg_class c",
  "JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace",
  "WHERE n.nspname='public' AND c.relkind IN ('r','p','m','f')",
  "ORDER BY c.relname"
].join(" ");
export function verifyWwmOnboardingOnly(target,run){
  const tables=run(target,WWM_PUBLIC_TABLES_SQL).split("\n").filter(Boolean).map(line=>line.split("|"));
  const names=tables.map(t=>t[0]);
  if(names.length<100||names.length>250||new Set(names).size!==names.length ||
     tables.some(([name,kind,...extra])=>extra.length||!/^[a-z][a-z0-9_]*$/.test(name)||
       !["r","p","m"].includes(kind)))
    throw Error("Onboarding schema inventory incomplete, unsafe or contains foreign tables");
  for(const required of Object.keys(WWM_ONBOARDING_TABLE_LIMITS)){
    if(!names.includes(required))throw Error("Missing mandatory onboarding baseline table");
  }
  // COUNT reads only aggregate counts; no student, teacher, login, backup or
  // audit record content is exposed to GitHub Actions.
  const countsSql=names.map(n=>
    "SELECT '"+n+"' AS table_name, COUNT(*) AS row_count FROM public."+n
  ).join(" UNION ALL ");
  const counts=run(target,countsSql).split("\n").filter(Boolean);
  if(counts.length!==names.length)throw Error("Onboarding scan did not cover every public table");
  const remaining=new Set(names);
  for(const line of counts){
    const parts=line.split("|");
    if(parts.length!==2||!remaining.delete(parts[0])||!/^\d+$/.test(parts[1]))
      throw Error("Invalid or duplicated onboarding count");
    const name=parts[0],actual=Number(parts[1]);
    const allowed=Object.prototype.hasOwnProperty.call(WWM_ONBOARDING_TABLE_LIMITS,name)
      ? WWM_ONBOARDING_TABLE_LIMITS[name]:0;
    if(!Number.isSafeInteger(actual)||actual>allowed){
      throw Error("WWM has school activity beyond registration baseline; verified full backup required");
    }
  }
  if(remaining.size)throw Error("Incomplete onboarding scan");
  return true;
}

function execReadOnly(url,sql){
  try{
    const output=execFileSync("psql",[url.toString(),"-XqAt","-v","ON_ERROR_STOP=1","-c",sql],{
      encoding:"utf8",timeout:60000,stdio:["ignore","pipe","pipe"]
    }).trim();
    return output;
  }catch{throw Error("Read-only production backup preflight query failed");}
}
const TENANT=/^edusentia_[a-z0-9_]{3,50}$/;
const CODE=/^[A-Z0-9][A-Z0-9_-]{2,31}$/;
export function verifyBackupReadiness({bootstrapUrl,run=execReadOnly}){
  const master=validateProductionConnection(bootstrapUrl);
  if(run(master,"SELECT (current_database()='edusentia' AND current_user='edusentia_runtime')::int")!=="1")
    throw Error("Production backup preflight master identity mismatch");
  const rows=run(master,
    "SELECT tenant_code||'|'||database_name FROM platform.tenant_control "+
    "WHERE database_state='isolated_ready' ORDER BY tenant_code").split("\n").filter(Boolean);
  if(!rows.length)throw Error("No active school databases available for backup verification");
  const seen=new Set();
  for(const row of rows){
    const parts=row.split("|");
    if(parts.length!==2||!CODE.test(parts[0])||!TENANT.test(parts[1])||
       parts[1]==="edusentia_tenant_template"||seen.has(parts[1]))
      throw Error("Invalid school database registry; refusing production release");
    const [tenantCode,database]=parts;
    seen.add(database);
    const target=new URL(master);target.pathname="/"+database;
    if(run(target,"SELECT (current_database()='"+database+"' AND current_user='edusentia_runtime')::int")!=="1")
      throw Error("Production backup preflight tenant identity mismatch");
    if(run(target,BACKUP_CHECK_SQL)==="1")continue;
    // Only this exact, owner-identified new school may use the empty-operational
    // baseline exception; another tenant may never bypass backup/recovery.
    if(tenantCode==="WWM-000003"&&database==="edusentia_wwm_000003"){
      try{verifyWwmOnboardingOnly(target,run);continue;}
      catch{throw Error("WWM onboarding-only exception failed; production migration blocked.");}
    }
    throw Error("Latest encrypted full backup verification, independent offsite receipt or completed recovery proof absent for school "+
      tenantCode+". Production migration blocked.");
  }
  return {checked:seen.size,approved:true};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  const result=verifyBackupReadiness({
    bootstrapUrl:process.env.NEON_PRODUCTION_MASTER_URL||process.env.BOOTSTRAP_DATABASE_URL
  });
  console.log("Production backup/recovery or explicitly bounded onboarding preflight passed for "+result.checked+" schools");
}
