import test from "node:test";
import assert from "node:assert/strict";
import {Readable} from "node:stream";
import {EventEmitter} from "node:events";
import {mkdtemp,readFile,readdir,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {
 validateProductionSource,validateOutput,
 exportNipeFullSnapshot,verifyNipeFullSnapshot
} from "../scripts/nipe-real-production-snapshot.mjs";

const KEY="7f".repeat(32);
const URL="postgresql://nipe_backup_readonly:synthetic-not-real-password-12345@"+
 "ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech/edusentia_nis_000001?sslmode=require";
const BASE={
 NIS_PRODUCTION_SOURCE_URL:URL,
 NIS_PRODUCTION_SOURCE_BRANCH_ID:"br-billowing-sun-b5jctvmk",
 NIS_READ_ONLY_SNAPSHOT_APPROVAL:"NIPE-FULL-SNAPSHOT-READ-ONLY",
 NIS_FULL_PG_KEY_HEX:KEY
};
function fakePg({exitCode=0}={}){
 let seen;
 const spawnProcess=(binary,args,options)=>{
  seen={binary,args,options};
  const child=new EventEmitter();
  child.stdout=Readable.from([Buffer.from("SYNTHETIC_PG_DUMP_STREAM_ONLY")]);
  child.stderr=Readable.from([]);
  child.killed=false;
  child.kill=()=>{child.killed=true;return true;};
  setImmediate(()=>child.emit("close",exitCode));
  return child;
 };
 return {spawnProcess,seen:()=>seen};
}
test("real source connection guard rejects pooled host, wrong tenant, role and source branch",()=>{
 const valid=validateProductionSource({
  url:URL,branchId:BASE.NIS_PRODUCTION_SOURCE_BRANCH_ID,
  approval:BASE.NIS_READ_ONLY_SNAPSHOT_APPROVAL
 });
 assert.equal(valid.childEnv.PGUSER,"nipe_backup_readonly");
 assert.equal(valid.childEnv.PGDATABASE,"edusentia_nis_000001");
 assert.equal(valid.childEnv.PGSSLMODE,"require");
 for(const item of [
  {url:URL.replace("ep-green-night","ep-green-night-pooler")},
  {url:URL.replace("edusentia_nis_000001","edusentia_qa_000001")},
  {url:URL.replace("nipe_backup_readonly","edusentia_owner")},
  {url:URL.replace("nipe_backup_readonly","edusentia_runtime")},
  {url:URL.replace("sslmode=require","sslmode=disable")},
  {url:URL.replace("sslmode=require","sslmode=require&application_name=unapproved")},
  {branchId:"br-withered-mode-bezu6i5q"},
  {approval:"not-approved"}
 ]){
  assert.throws(()=>validateProductionSource({
   url:URL,branchId:BASE.NIS_PRODUCTION_SOURCE_BRANCH_ID,
   approval:BASE.NIS_READ_ONLY_SNAPSHOT_APPROVAL,...item
  }));
 }
});
test("encrypted files cannot be written into the Git checkout or relative paths",()=>{
 assert.throws(()=>validateOutput({file:"backup.nipg"}),/OUTPUT_PATH_INVALID/);
 assert.throws(()=>validateOutput({
  file:resolve("scripts/secret-backup.nipg"),repo:process.cwd()
 }),/OUTPUT_INSIDE_REPOSITORY/);
});
test("a zero-exit synthetic pg_dump publishes encrypted archive only, then authenticates it",async t=>{
 const folder=await mkdtemp(join(tmpdir(),"nipe-prod-snapshot-test-"));
 t.after(async()=>rm(folder,{recursive:true,force:true}));
 const output=join(folder,"synthetic.nipg");
 const pg=fakePg();
 const result=await exportNipeFullSnapshot({
  env:{...BASE,NIS_RECOVERY_OUTPUT_FILE:output},
  spawnProcess:pg.spawnProcess,
  verifySource:async()=>({qualifiedForIsolatedPgDumpAttempt:true,sourceCatalogAudited:true})
 });
 assert.equal(result.archiveFormat,"NIPG01");
 assert.equal(result.encryptedArtifactVerified,true);
 assert.equal(result.containsR2Files,false);
 assert.equal(result.fullSchoolRecoveryCertified,false);
 const observed=pg.seen();
 assert.equal(observed.binary,"pg_dump");
 assert.equal(observed.options.env.PGUSER,"nipe_backup_readonly");
 assert.equal(observed.options.env.PGDATABASE,"edusentia_nis_000001");
 assert.equal(observed.options.env.PGPASSWORD,"synthetic-not-real-password-12345");
 assert.equal(observed.args.join(" ").includes("synthetic-not-real-password"),false);
 assert.ok(observed.args.includes("--serializable-deferrable"));
 assert.ok(observed.args.includes("--no-password"));
 const stored=await readFile(output);
 assert.equal(stored.toString("ascii",0,6),"NIPG01");
 assert.equal(stored.includes(Buffer.from("SYNTHETIC_PG_DUMP_STREAM_ONLY")),false);
 const json=JSON.parse(await readFile(output+".metadata.json","utf8"));
 assert.equal(json.physicalRestorationPerformed,false);
 assert.equal(json.confirmedR2Consistency,false);
 assert.equal(json.productionOriginIndependentlyAttested,false);
 assert.equal(JSON.stringify(json).includes("synthetic-not-real-password"),false);
 const verified=await verifyNipeFullSnapshot({env:{
  NIS_RECOVERY_OUTPUT_FILE:output,NIS_FULL_PG_KEY_HEX:KEY
 }});
 assert.equal(verified.status,"NIS_FULL_DATABASE_ARCHIVE_AUTHENTICATED_ONLY");
 assert.equal(verified.restoredDatabase,false);
 await assert.rejects(()=>exportNipeFullSnapshot({
  env:{...BASE,NIS_RECOVERY_OUTPUT_FILE:output},
  spawnProcess:()=>{throw Error("SHOULD_NOT_RUN");}
 }),/NIS_ENCRYPTED_OUTPUT_ALREADY_EXISTS/);
});
test("nonzero pg_dump fails without publishing incomplete encrypted data",async t=>{
 const folder=await mkdtemp(join(tmpdir(),"nipe-prod-snapshot-failure-"));
 t.after(async()=>rm(folder,{recursive:true,force:true}));
 const output=join(folder,"failed.nipg");
 await assert.rejects(()=>exportNipeFullSnapshot({
  env:{...BASE,NIS_RECOVERY_OUTPUT_FILE:output},
  spawnProcess:fakePg({exitCode:1}).spawnProcess,
  verifySource:async()=>({qualifiedForIsolatedPgDumpAttempt:true,sourceCatalogAudited:true})
 }),/NIS_ENCRYPTED_FULL_SNAPSHOT_FAILED/);
 assert.deepEqual(await readdir(folder),[]);
});
test("missing owner authorization and key cannot run any postgres command",async()=>{
 for(const changes of [
  {NIS_READ_ONLY_SNAPSHOT_APPROVAL:""},
  {NIS_PRODUCTION_SOURCE_BRANCH_ID:"wrong-branch"},
  {NIS_FULL_PG_KEY_HEX:"too-short"}
 ]){
  await assert.rejects(()=>exportNipeFullSnapshot({
   env:{...BASE,NIS_RECOVERY_OUTPUT_FILE:"/tmp/unused.nipg",...changes},
   spawnProcess:()=>{throw Error("SPAWN_SHOULD_NOT_BE_CALLED");}
  }));
 }
});

test("standalone production export refuses insufficient source RLS privileges before pg_dump",async t=>{
 const folder=await mkdtemp(join(tmpdir(),"nipe-no-source-bypass-"));
 t.after(async()=>rm(folder,{recursive:true,force:true}));
 let pgCalled=false;
 await assert.rejects(()=>exportNipeFullSnapshot({
  env:{...BASE,NIS_RECOVERY_OUTPUT_FILE:join(folder,"blocked.nipg")},
  verifySource:async()=>({qualifiedForIsolatedPgDumpAttempt:false,sourceCatalogAudited:true}),
  spawnProcess:()=>{pgCalled=true;throw Error("SHOULD_NEVER_SPAWN_PG_DUMP");}
 }),/NIS_FULL_PG_SOURCE_PRIVILEGE_PREFLIGHT_REFUSED/);
 assert.equal(pgCalled,false);
 assert.deepEqual(await readdir(folder),[]);
});
