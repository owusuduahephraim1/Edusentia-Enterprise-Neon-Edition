// Fail-closed, read-only release gate. Requires a verified, current encrypted
// school backup and its successful in-memory recovery test for every active tenant.
// Never inspects school records or prints database URLs, passwords, or object keys.
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {validateProductionConnection} from "./verify-teacher-production-readiness.mjs";

export const BACKUP_CHECK_SQL = [
  "SELECT CASE WHEN EXISTS (",
  " SELECT 1 FROM public.backup_exports b",
  " WHERE b.backup_type='full' AND b.status='completed'",
  " AND b.verification_status='passed' AND b.encrypted IS TRUE",
  " AND b.completed_at > now() - interval '72 hours'",
  " AND b.expires_at > now() AND b.verification_checked_at IS NOT NULL",
  " AND coalesce(b.storage_bytes,0)>0",
  " AND nullif(b.manifest_path,'') IS NOT NULL",
  " AND nullif(b.database_path,'') IS NOT NULL",
  " AND EXISTS (",
  "   SELECT 1 FROM public.recovery_test_runs r",
  "   WHERE r.backup_export_id=b.id AND r.status='passed'",
  "   AND coalesce(r.checked_tables,0)>0",
  "   AND r.completed_at>=b.completed_at",
  " )",
  ") THEN 1 ELSE 0 END"
].join(" ");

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
    if(run(target,BACKUP_CHECK_SQL)!=="1")
      throw Error("Recent, verified, encrypted backup and passed recovery test absent for school "+
        tenantCode+". Production migration blocked.");
  }
  return {checked:seen.size,approved:true};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  const result=verifyBackupReadiness({
    bootstrapUrl:process.env.NEON_PRODUCTION_MASTER_URL||process.env.BOOTSTRAP_DATABASE_URL
  });
  console.log("Production backup/recovery preflight passed for "+result.checked+" schools");
}
