import test from "node:test";
import assert from "node:assert/strict";
import {EventEmitter} from "node:events";
import {EXPECTED,CATALOG_SQL,auditNipeFullPgSource,queryFullPgSourceCatalog,
 verifyNipeFullPgSourcePrivileges}
 from "../scripts/nipe-pg-dump-source-privilege-audit.mjs";
const good=()=>({
 branch:EXPECTED.branch,database:EXPECTED.database,
 login:EXPECTED.login,sessionUser:EXPECTED.login,
 branchContext:"postmaster",branchOrigin:"configuration file",
 canLogin:true,superuser:false,bypassRls:true,
 canCreateRole:false,canCreateDatabase:false,canReplicate:false,membershipCount:0,
 physicalTables:289,forcedRls:152,selectTables:289,writeTables:0,
 sequenceCount:32,selectSequences:32,writeSequences:0,
 schemaCreate:0,databaseCreate:false,callableSecurityDefiner:0,otherDatabaseConnect:0
});
test("fully confined synthetic source is qualified only for a dump ATTEMPT",()=>{
 const r=auditNipeFullPgSource(good());
 assert.equal(r.qualifiedForIsolatedPgDumpAttempt,true);
 assert.equal(r.exportExecuted,false);
 assert.equal(r.isolatedDatabaseRestored,false);
});
test("rejects production application runtime with database writes even though it can bypass RLS",()=>{
 const r=auditNipeFullPgSource({...good(),login:"edusentia_runtime",
  sessionUser:"edusentia_runtime",writeTables:289,canCreateRole:true});
 assert.equal(r.qualifiedForIsolatedPgDumpAttempt,false);
 assert.ok(r.blockers.includes("DEDICATED_BACKUP_LOGIN_NOT_IN_USE"));
});
test("a no-bypass SELECT role cannot complete the 152 forced-RLS table pg_dump",()=>{
 const r=auditNipeFullPgSource({...good(),bypassRls:false});
 assert.ok(r.blockers.includes("FULL_DUMP_FORCE_RLS_NOT_BYPASSED"));
});
test("wrong branch, database, impersonated login or non-postmaster setting all fail",()=>{
 for(const x of [{branch:"br-dawn-cherry-b5uqgagc"},{database:"edusentia"},
  {sessionUser:"edusentia_runtime"},{branchContext:"user"},{branchOrigin:"session"}])
  assert.equal(auditNipeFullPgSource({...good(),...x}).qualifiedForIsolatedPgDumpAttempt,false);
});
test("partial tables, RLS inventory, or sequence coverage are not full recovery",()=>{
 for(const x of [{physicalTables:288},{forcedRls:151},{selectTables:288},
  {sequenceCount:31},{selectSequences:31}])
  assert.equal(auditNipeFullPgSource({...good(),...x}).qualifiedForIsolatedPgDumpAttempt,false);
});
test("direct/indirect writes, inherited roles, other DB access and no-login are refused",()=>{
 for(const x of [{writeTables:1},{schemaCreate:1},{databaseCreate:true},
  {writeSequences:1},{callableSecurityDefiner:1},{membershipCount:1},
  {otherDatabaseConnect:62},{canLogin:false},{superuser:true},{canCreateDatabase:true},
  {canReplicate:true}])
  assert.equal(auditNipeFullPgSource({...good(),...x}).qualifiedForIsolatedPgDumpAttempt,false);
});
test("catalog SQL has no school record reads or provider writes",()=>{
 assert.ok(CATALOG_SQL.startsWith("WITH tables AS MATERIALIZED"));
 assert.ok(!/FROM public\./i.test(CATALOG_SQL));
 assert.ok(!/\b(DELETE FROM|INSERT INTO|UPDATE public|ALTER ROLE|GRANT |REVOKE )\b/i.test(CATALOG_SQL));
});
test("psql catalog probe uses constant SQL, read-only connection and no exposed password",async()=>{
 const child=new EventEmitter(),out=new EventEmitter(),err=new EventEmitter();
 child.stdout=out;child.stderr=err;child.kill=()=>{};err.resume=()=>{};
 const result=await queryFullPgSourceCatalog({pgEnv:{
  PGHOST:"synthetic-host",PGUSER:EXPECTED.login,
  PGDATABASE:EXPECTED.database,PGPASSWORD:"synthetic-password"
 },spawnProcess:(exe,args,opt)=>{
  assert.equal(exe,"psql");assert.equal(args.at(-1),CATALOG_SQL);
  assert.ok(opt.env.PGOPTIONS.includes("default_transaction_read_only=on"));
  assert.ok(!args.join(" ").includes("synthetic-password"));
  queueMicrotask(()=>{out.emit("data",JSON.stringify(good()));child.emit("close",0);});
  return child;
 }});
 assert.equal(auditNipeFullPgSource(result).qualifiedForIsolatedPgDumpAttempt,true);
});
test("source privilege verification halts before archive export when catalog fails",async()=>{
 await assert.rejects(()=>verifyNipeFullPgSourcePrivileges({
  pgEnv:{},query:async()=>JSON.stringify({...good(),bypassRls:false})
 }),/NIS_FULL_PG_SOURCE_PRIVILEGE_GATE_BLOCKED/);
});
