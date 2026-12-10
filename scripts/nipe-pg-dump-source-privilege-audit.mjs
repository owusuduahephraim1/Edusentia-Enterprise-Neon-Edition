/**
 * Nipe full PostgreSQL source capability gate. Catalog-only SELECT.
 * A read_only SELECT grant alone cannot produce a full pg_dump with forced
 * RLS: pg_dump disables row_security, requiring an approved BYPASSRLS
 * source login. Never use the write-capable edusentia_runtime login.
 *
 * Even a successful audit is NOT proof of an archive or real restore.
 */
import {spawn} from "node:child_process";
export const EXPECTED=Object.freeze({
 branch:"br-billowing-sun-b5jctvmk",
 database:"edusentia_nis_000001",
 login:"nipe_backup_readonly",
 tables:289,forcedRls:152,sequences:32
});
export const CATALOG_SQL=[
 "WITH tables AS MATERIALIZED (SELECT c.oid,c.relforcerowsecurity FROM pg_class c",
 "JOIN pg_namespace n ON n.oid=c.relnamespace",
 "WHERE c.relkind IN ('r','p') AND n.nspname NOT LIKE 'pg_%'",
 "AND n.nspname NOT IN ('information_schema','pg_catalog')),",
 "seqs AS MATERIALIZED (SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace",
 "WHERE c.relkind='S' AND n.nspname NOT LIKE 'pg_%'",
 "AND n.nspname NOT IN ('information_schema','pg_catalog')),",
 "app_schemas AS MATERIALIZED (SELECT n.oid FROM pg_namespace n",
 "WHERE n.nspname NOT LIKE 'pg_%' AND n.nspname NOT IN ('information_schema','pg_catalog')),",
 "definers AS MATERIALIZED (SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace",
 "WHERE p.prosecdef AND n.nspname NOT LIKE 'pg_%'",
 "AND n.nspname NOT IN ('information_schema','pg_catalog'))",
 "SELECT json_build_object(",
 "'branch',current_setting('neon.branch_id',true),",
 "'database',current_database(),",
 "'sessionUser',session_user,'login',current_user,",
 "'branchContext',(SELECT context FROM pg_settings WHERE name='neon.branch_id'),",
 "'branchOrigin',(SELECT source FROM pg_settings WHERE name='neon.branch_id'),",
 "'canLogin',r.rolcanlogin,'superuser',r.rolsuper,'bypassRls',r.rolbypassrls,",
 "'canCreateRole',r.rolcreaterole,'canCreateDatabase',r.rolcreatedb,",
 "'canReplicate',r.rolreplication,",
 "'membershipCount',(SELECT count(*)::int FROM pg_auth_members WHERE member=r.oid),",
 "'physicalTables',(SELECT count(*)::int FROM tables),",
 "'forcedRls',(SELECT count(*)::int FROM tables WHERE relforcerowsecurity),",
 "'selectTables',(SELECT count(*)::int FROM tables t WHERE has_table_privilege(current_user,t.oid,'SELECT')),",
 "'writeTables',(SELECT count(*)::int FROM tables t WHERE",
 "has_table_privilege(current_user,t.oid,'INSERT') OR",
 "has_table_privilege(current_user,t.oid,'UPDATE') OR",
 "has_table_privilege(current_user,t.oid,'DELETE') OR",
 "has_table_privilege(current_user,t.oid,'TRUNCATE') OR",
 "has_table_privilege(current_user,t.oid,'TRIGGER')),",
 "'sequenceCount',(SELECT count(*)::int FROM seqs),",
 "'selectSequences',(SELECT count(*)::int FROM seqs s WHERE has_sequence_privilege(current_user,s.oid,'SELECT')),",
 "'writeSequences',(SELECT count(*)::int FROM seqs s WHERE",
 "has_sequence_privilege(current_user,s.oid,'USAGE') OR",
 "has_sequence_privilege(current_user,s.oid,'UPDATE')),",
 "'schemaCreate',(SELECT count(*)::int FROM app_schemas s WHERE has_schema_privilege(current_user,s.oid,'CREATE')),",
 "'databaseCreate',has_database_privilege(current_user,current_database(),'CREATE'),",
 "'callableSecurityDefiner',(SELECT count(*)::int FROM definers p",
 "WHERE has_function_privilege(current_user,p.oid,'EXECUTE')),",
 "'otherDatabaseConnect',(SELECT count(*)::int FROM pg_database d WHERE",
 "d.datallowconn AND d.datname<>current_database()",
 "AND has_database_privilege(current_user,d.oid,'CONNECT'))",
 ")::text FROM pg_roles r WHERE r.rolname=current_user"
].join(" ");
export class NipeSourcePrivilegeRefusal extends Error{
 constructor(code){super(code);this.name="NipeSourcePrivilegeRefusal";this.code=code;}
}
const refuse=code=>{throw new NipeSourcePrivilegeRefusal(code);};
const count=x=>Number.isInteger(x)&&x>=0;
export function auditNipeFullPgSource(evidence){
 let x;
 try{x=typeof evidence==="string"?JSON.parse(evidence):evidence;}
 catch{refuse("NIS_FULL_PG_SOURCE_CATALOG_INVALID");}
 if(!x||typeof x!=="object"||Array.isArray(x))
  refuse("NIS_FULL_PG_SOURCE_CATALOG_INVALID");
 const blockers=[];
 const check=(ok,code)=>{if(!ok)blockers.push(code);};
 check(x.branch===EXPECTED.branch&&x.database===EXPECTED.database,
  "WRONG_PRODUCTION_SOURCE_BRANCH_OR_DATABASE");
 check(x.login===EXPECTED.login&&x.sessionUser===EXPECTED.login,
  "DEDICATED_BACKUP_LOGIN_NOT_IN_USE");
 check(x.branchContext==="postmaster"&&x.branchOrigin==="configuration file",
  "NEON_POSTMASTER_ORIGIN_UNVERIFIED");
 check(x.canLogin===true,"BACKUP_ROLE_NOLOGIN");
 check(x.superuser===false&&x.canCreateRole===false&&
       x.canCreateDatabase===false&&x.canReplicate===false,
  "POWERFUL_POSTGRES_ROLE_NOT_PERMITTED");
 // pg_dump defaults to row_security=off. An ordinary SELECT login
 // cannot dump all 152 forced-RLS tables without BYPASSRLS.
 check(x.bypassRls===true,"FULL_DUMP_FORCE_RLS_NOT_BYPASSED");
 check(count(x.membershipCount)&&x.membershipCount===0,
  "INHERITED_ROLE_PRIVILEGES_NOT_RESTRICTED");
 check(x.physicalTables===EXPECTED.tables&&
       x.forcedRls===EXPECTED.forcedRls&&x.selectTables===EXPECTED.tables,
  "FULL_289_TABLE_SCOPE_NOT_AVAILABLE");
 check(count(x.writeTables)&&x.writeTables===0&&
       count(x.schemaCreate)&&x.schemaCreate===0&&x.databaseCreate===false,
  "DIRECT_WRITE_OR_DDL_ACCESS_PRESENT");
 check(x.sequenceCount===EXPECTED.sequences&&
       x.selectSequences===EXPECTED.sequences,
  "FULL_POSTGRES_SEQUENCES_NOT_READABLE");
 check(count(x.writeSequences)&&x.writeSequences===0,
  "SEQUENCE_WRITE_ACCESS_PRESENT");
 // PUBLIC EXECUTE on a SECURITY DEFINER routine can cause indirect
 // writes. No blanket GRANT/REVOKE changes here; reject until audited.
 check(count(x.callableSecurityDefiner)&&x.callableSecurityDefiner===0,
  "SECURITY_DEFINER_FUNCTION_EXECUTION_NOT_RESTRICTED");
 check(count(x.otherDatabaseConnect)&&x.otherDatabaseConnect===0,
  "OTHER_DATABASE_CONNECTION_SCOPE_NOT_ISOLATED");
 return Object.freeze({
  qualifiedForIsolatedPgDumpAttempt:blockers.length===0,
  blockers,
  sourceDataRead:false,exportExecuted:false,fullArchiveVerified:false,
  protectedNeonBranchVerified:false,isolatedDatabaseRestored:false,
  protectedR2Restored:false,productionReleasePermitted:false
 });
}
export function queryFullPgSourceCatalog({pgEnv,spawnProcess=spawn}={}){
 if(!pgEnv?.PGHOST||!pgEnv.PGDATABASE||!pgEnv.PGUSER||!pgEnv.PGPASSWORD)
  refuse("NIS_FULL_PG_SOURCE_CONNECTION_UNVALIDATED");
 const childEnv={
  PATH:process.env.PATH,Path:process.env.Path,
  SystemRoot:process.env.SystemRoot,
  HOME:process.env.HOME,USERPROFILE:process.env.USERPROFILE,
  ...pgEnv,PGCONNECT_TIMEOUT:"8",PGAPPNAME:"nipe-privileged-source-catalog-check",
  PGOPTIONS:"-c default_transaction_read_only=on -c statement_timeout=15000 -c lock_timeout=1000"
 };
 return new Promise((resolve,reject)=>{
  let child,output="",done=false;
  const finish=(code,value)=>{
   if(done)return;done=true;
   if(code)reject(new NipeSourcePrivilegeRefusal(code));
   else resolve(value);
  };
  try{
   child=spawnProcess("psql",["-X","-qAt","--no-password","-v","ON_ERROR_STOP=1",
     "-c",CATALOG_SQL],{env:childEnv,stdio:["ignore","pipe","pipe"],windowsHide:true});
  }catch{finish("NIS_FULL_PG_SOURCE_CATALOG_CLIENT_UNAVAILABLE");return;}
  child.stdout?.on("data",b=>{
   output+=b.toString("utf8");
   if(output.length>4096){child.kill();finish("NIS_FULL_PG_SOURCE_CATALOG_OVERSIZED");}
  });
  child.stderr?.resume();
  child.once("error",()=>finish("NIS_FULL_PG_SOURCE_CATALOG_CLIENT_UNAVAILABLE"));
  child.once("close",code=>code===0?finish(null,output.trim()):
    finish("NIS_FULL_PG_SOURCE_CATALOG_QUERY_FAILED"));
 });
}
export async function verifyNipeFullPgSourcePrivileges({
 pgEnv,query=queryFullPgSourceCatalog
}={}){
 const report=auditNipeFullPgSource(await query({pgEnv}));
 if(!report.qualifiedForIsolatedPgDumpAttempt)
  refuse("NIS_FULL_PG_SOURCE_PRIVILEGE_GATE_BLOCKED:"+report.blockers.join(","));
 return Object.freeze({...report,sourceCatalogAudited:true});
}
