import test from "node:test";
import assert from "node:assert/strict";
import {EventEmitter} from "node:events";
import {Writable} from "node:stream";
import {
 verifyIsolatedTarget,performIsolatedDatabaseRestore
} from "../scripts/nipe-real-isolated-db-restore.mjs";

const TARGET="edusentia_nis_real_recovery_20261208";
const LOGIN="nipe_isolated_restore_20261208";
const TEST_PASSWORD="synthetic-only-not-a-real-pass";
const TARGET_URL="postgresql://"+LOGIN+":"+TEST_PASSWORD+
 "@ep-soft-snow-b5pdbtl4.c-7.us-east-2.aws.neon.tech/"+TARGET+"?sslmode=require";
const SHA="a1".repeat(32);
const BASE={
 NIS_ISOLATED_DATABASE_URL:TARGET_URL,
 NIS_RECOVERY_TARGET_PROJECT_ID:"calm-grass-25059501",
 NIS_RECOVERY_TARGET_BRANCH_ID:"br-morning-block-b5d9nn4y",
 NIS_RECOVERY_TARGET_PROTECTED:"true",
 NIS_REAL_DB_RESTORE_APPROVAL:"RESTORE-NIPE-FULL-PG-TO-ISOLATED-DB-ONLY",
 NIS_RECOVERY_INVALIDATE_SESSIONS:"YES_ISOLATED_ONLY",
 NIS_RECOVERY_INPUT_FILE:"/tmp/synthetic-recovery.nipg",
 NIS_FULL_PG_KEY_HEX:"fe".repeat(32),
 NIS_EXPECTED_ENCRYPTED_SHA256:SHA
};
function fakeWorkflow({preflight=TARGET+"|"+LOGIN+"|0",postflight="289|0|0",
 restoreCode=0,authSha=SHA,auth=true}={}){
 const sql=[],calls=[];
 const runSql=async(exe,args,env)=>{
  calls.push(exe);
  assert.equal(exe,"psql");
  assert.equal(env.PGUSER,LOGIN);
  assert.equal(env.PGDATABASE,TARGET);
  assert.equal(env.PGPASSWORD,TEST_PASSWORD);
  const query=args.at(-1);
  sql.push(query);
  if(query.startsWith("SELECT current_database()"))return preflight;
  if(query.includes("DELETE FROM authn.sessions"))return "";
  if(query.includes("FROM authn.sessions)::text"))return postflight;
  throw Error("UNKNOWN_SYNTHETIC_SQL");
 };
 const spawnProcess=(exe,args,opts)=>{
  calls.push(exe);
  assert.equal(exe,"pg_restore");
  assert.ok(args.includes("--single-transaction"));
  assert.ok(args.includes("--exit-on-error"));
  assert.ok(args.includes("--no-password"));
  assert.equal(opts.env.PGUSER,LOGIN);
  assert.equal(args.join(" ").includes(TEST_PASSWORD),false);
  const child=new EventEmitter();
  child.killed=false;
  child.kill=()=>{child.killed=true;return true;};
  child.stderr={resume:()=>{}};
  child.stdin=new Writable({write(_chunk,_encoding,cb){cb();}});
  child.stdin.on("finish",()=>setImmediate(()=>child.emit("close",restoreCode)));
  return child;
 };
 const authenticate=async()=>({
  authenticated:auth,
  artifactSha256:authSha,format:"NIPG01",
  plaintextSha256:"09".repeat(32)
 });
 const unseal=async({writable})=>{
  writable.end(Buffer.from("SYNTHETIC_PG_RESTORE_BYTES"));
  return {authenticatedTwice:true};
 };
 const inspectArchive=async()=>{
  calls.push("inspectArchive");
  return {status:"NIS_FULL_PG_ARCHIVE_CATALOG_MATCHED_READ_ONLY",
    verifiedTables:289,noDatabaseConnected:true};
 };
 return {runSql,spawnProcess,authenticate,unseal,inspectArchive,sql,calls};
}
test("target is strictly the protected recovery database, not live Nipe",()=>{
 const x=verifyIsolatedTarget({
  url:TARGET_URL,projectId:BASE.NIS_RECOVERY_TARGET_PROJECT_ID,
  branchId:BASE.NIS_RECOVERY_TARGET_BRANCH_ID,
  protectedBranch:true,ownerApproval:BASE.NIS_REAL_DB_RESTORE_APPROVAL
 });
 assert.equal(x.database,TARGET);
 assert.equal(x.env.PGUSER,LOGIN);
 for(const bad of [
  {url:TARGET_URL.replace("ep-soft-snow","ep-green-night")},
  {url:TARGET_URL.replace(TARGET,"edusentia_nis_000001")},
  {url:TARGET_URL.replace(LOGIN,"edusentia_owner")},
  {url:TARGET_URL.replace("sslmode=require","sslmode=disable")},
  {url:TARGET_URL.replace("ep-soft-snow","ep-soft-snow-pooler")},
  {branchId:"br-billowing-sun-b5jctvmk"},
  {projectId:"damp-bird-25634962"},
  {protectedBranch:false},
  {ownerApproval:"not-approved"}
 ]){
  assert.throws(()=>verifyIsolatedTarget({
   url:TARGET_URL,projectId:BASE.NIS_RECOVERY_TARGET_PROJECT_ID,
   branchId:BASE.NIS_RECOVERY_TARGET_BRANCH_ID,protectedBranch:true,
   ownerApproval:BASE.NIS_REAL_DB_RESTORE_APPROVAL,...bad
  }));
 }
});
test("verified isolated NIPG import sanitizes sessions, then clearly reports DB-only success",async()=>{
 const f=fakeWorkflow();
 const r=await performIsolatedDatabaseRestore({
  env:BASE,...f
 });
 assert.equal(r.status,"NIS_ISOLATED_DATABASE_ONLY_RESTORED_R2_AND_APP_PENDING");
 assert.equal(r.actualSchoolDatabaseRestored,true);
 assert.equal(r.restoredLiveAuthSessions,0);
 assert.equal(r.restoredLiveLoginChallenges,0);
 assert.equal(r.protectedR2FilesRestored,false);
 assert.equal(r.realFullSchoolRestoreCertified,false);
 assert.deepEqual(f.calls,["psql","inspectArchive","pg_restore","psql","psql"]);
 assert.ok(f.sql.some(q=>q.includes("DELETE FROM authn.sessions")));
 assert.ok(f.sql.some(q=>q.includes("DELETE FROM authn.login_challenges")));
 assert.equal(JSON.stringify(r).includes(TEST_PASSWORD),false);
});
test("nonempty recovery target fails before decrypting or writing anything",async()=>{
 const f=fakeWorkflow({preflight:TARGET+"|"+LOGIN+"|11"});
 await assert.rejects(()=>performIsolatedDatabaseRestore({env:BASE,...f}),
  /NIS_RECOVERY_DESTINATION_NOT_EMPTY_OR_WRONG_LOGIN/);
 assert.deepEqual(f.calls,["psql"]);
});
test("offline wrong-school or incomplete archive catalog refuses before any database mutation",async()=>{
 const f=fakeWorkflow();
 f.inspectArchive=async()=>{
  f.calls.push("inspectArchive");
  return {status:"NIS_FULL_PG_ARCHIVE_CATALOG_MATCHED_READ_ONLY",
   verifiedTables:273,noDatabaseConnected:true};
 };
 await assert.rejects(()=>performIsolatedDatabaseRestore({env:BASE,...f}),
  /NIS_FULL_ARCHIVE_CATALOG_PREFLIGHT_REFUSED/);
 assert.deepEqual(f.calls,["psql","inspectArchive"]);
 assert.ok(!f.calls.includes("pg_restore"));
});
test("wrong full archive SHA-256 refuses before invoking pg_restore",async()=>{
 const f=fakeWorkflow({authSha:"ab".repeat(32)});
 await assert.rejects(()=>performIsolatedDatabaseRestore({env:BASE,...f}),
  /NIS_FULL_ARCHIVE_SHA256_IDENTITY_MISMATCH/);
 assert.deepEqual(f.calls,["psql"]);
});
test("failing pg_restore never reports full-school recovery success",async()=>{
 const f=fakeWorkflow({restoreCode:1});
 await assert.rejects(()=>performIsolatedDatabaseRestore({env:BASE,...f}),
  /NIS_ISOLATED_RESTORE_OR_AUTHENTICATION_FAILED/);
 assert.equal(f.calls.filter(x=>x==="psql").length,1);
});
test("postflight any auth session or missing table is refusal",async()=>{
 for(const post of ["289|2|0","289|0|1","273|0|0"]){
  const f=fakeWorkflow({postflight:post});
  await assert.rejects(()=>performIsolatedDatabaseRestore({env:BASE,...f}),
   /NIS_ISOLATED_DATABASE_POSTFLIGHT_INCOMPLETE/);
 }
});
test("side-effect authorization and secret validation refuse before any SQL",async()=>{
 for(const updates of [
  {NIS_RECOVERY_INVALIDATE_SESSIONS:""},
  {NIS_REAL_DB_RESTORE_APPROVAL:""},
  {NIS_RECOVERY_TARGET_PROTECTED:"false"},
  {NIS_FULL_PG_KEY_HEX:"bad"},
  {NIS_EXPECTED_ENCRYPTED_SHA256:"0"},
  {NIS_ISOLATED_DATABASE_URL:TARGET_URL.replace(TARGET,"edusentia_nis_000001")}
 ]){
  const f=fakeWorkflow();
  await assert.rejects(()=>performIsolatedDatabaseRestore({env:{...BASE,...updates},...f}));
  assert.equal(f.calls.length,0);
 }
});
