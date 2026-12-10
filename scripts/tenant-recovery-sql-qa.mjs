/** Read-only continuity checks on an actual isolated tenant PostgreSQL restore. */
import {spawn} from "node:child_process";
import {verifyTenantPostgresTargets} from "./tenant-full-pg-isolated-executor.mjs";
export class IsolatedTenantSqlQaRefusal extends Error{
 constructor(code){super(code);this.name="IsolatedTenantSqlQaRefusal";this.code=code;}
}
const refuse=code=>{throw new IsolatedTenantSqlQaRefusal(code);};
const TABLES=Object.freeze([
 "public.school_settings","public.students","authn.users",
 "authn.sessions","authn.login_challenges","finance.payments",
 "finance.invoices","audit.events","audit.security_events",
 "academics.student_reports","documents.report_publications",
 "storage.object_metadata"
]);
async function localQuery(sql,target,spawnProcess=spawn){
 const proc=spawnProcess("psql",
  ["-X","-A","-t","--no-password","-v","ON_ERROR_STOP=1","-c",sql],{
   env:{PATH:process.env.PATH,HOME:process.env.HOME,PGHOST:target.PGHOST,
    PGPORT:target.PGPORT,PGUSER:target.PGUSER,
    PGDATABASE:target.PGDATABASE,PGSSLMODE:"disable"},
   stdio:["ignore","pipe","pipe"],windowsHide:true
  });
 let out="",tooLarge=false;
 proc.stdout.on("data",x=>{
  out+=x.toString("utf8");
  if(out.length>4096){tooLarge=true;proc.kill();}
 });
 proc.stderr?.resume();
 const code=await new Promise((ok,bad)=>{
  proc.once("error",()=>bad(new IsolatedTenantSqlQaRefusal("RECOVERY_QA_LOCAL_POSTGRES_UNAVAILABLE")));
  proc.once("close",ok);
 });
 if(code!==0||tooLarge)refuse("RECOVERY_QA_READ_ONLY_QUERY_FAILED");
 return out.trim();
}
export async function inspectRecoveredTenantSql({
 env=process.env,registered,requested,restored,query
}={}){
 const scope=verifyTenantPostgresTargets({env,registered,requested});
 if(restored?.status!=="ISOLATED_TENANT_POSTGRES_REAL_RESTORE_VALIDATED"||
    restored.tenant?.tenantId!==scope.tenant.tenantId||
    restored.recoveryDatabase!==scope.target.PGDATABASE)
  refuse("RECOVERY_QA_PHYSICAL_POSTGRES_PROOF_REQUIRED");
 const read=query||((sql)=>localQuery(sql,scope.target));
 const escapedCode=scope.tenant.tenantCode;
 const checks=[
  ["school","SELECT COUNT(*)::int FROM public.school_settings WHERE tenant_code='"+escapedCode+"'"],
  ["auth","SELECT (SELECT count(*) FROM authn.sessions)::text||'|'||(SELECT count(*) FROM authn.login_challenges)::text"],
  ["tenant_scope","SELECT COUNT(*)::int FROM storage.object_metadata WHERE status='active' AND tenant_id<>'"+scope.tenant.tenantId+"'::uuid"],
  ["objects","SELECT COUNT(*)::int FROM storage.object_metadata WHERE status='active' AND tenant_id='"+scope.tenant.tenantId+"'::uuid"],
  ["tables","SELECT COUNT(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind IN ('r','p') AND (n.nspname||'.'||c.relname)=ANY(ARRAY["+TABLES.map(x=>"'"+x+"'").join(",")+"])"]
 ];
 const observations={};
 for(const [name,sql] of checks)observations[name]=await read(sql);
 if(observations.school!=="1"||observations.auth!=="0|0"||
    observations.tenant_scope!=="0"||
    observations.objects!==String(restored.protectedObjectKeys.length)||
    observations.tables!==String(TABLES.length))
  refuse("RECOVERY_QA_CONTINUITY_OR_TENANT_ISOLATION_MISMATCH");
 // These are SQL-level checks only. Real school user journeys, payment/webhook
 // disablement, and HTTP auth/report generation still require isolated-app QA.
 return {status:"ISOLATED_TENANT_SQL_CONTINUITY_VERIFIED",
  checkedTables:TABLES.length,
  verifiedObjectInventoryCount:restored.protectedObjectKeys.length,
  schoolTenantMatched:true,restoredSessionsInvalidated:true,
  foreignTenantMetadataRows:0,financeAuditSchemaPresent:true,
  schoolApplicationUserJourneysVerified:false,
  fullSchoolRecoveryCertified:false};
}
