// Owner-authorized *staging-only* R2 + local PostgreSQL CAS cutover test.
// Writes exactly two tiny synthetic objects to a unique QA prefix, reads
// both before/after SQL pointer switch and rollback, then removes them.
// Does NOT change live Worker routing, real tenant data or product namespaces.
import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import {mkdtemp,writeFile,readFile,rm} from "node:fs/promises";
import {execFileSync} from "node:child_process";
import {tmpdir} from "node:os";
import {join,sep,resolve} from "node:path";
import {fileURLToPath} from "node:url";

export const STAGING_BUCKET="edusentia-teacher-library-staging";
export const QA_BRANCH="fix/backup-verify-cpu-resumable-20261206";
export const LOCAL_POSTGRES="postgresql://postgres:synthetic-only-no-production@127.0.0.1:5432/postgres";
const SOURCE="edusentia_qa_000001";
const CANDIDATE="edusentia_backup_restore_atomic_qa";
const SCHOOL="QA_EDUSENTIA_BILLING";
export const SHA=x=>createHash("sha256").update(x).digest("hex");
export function qaRemoteKey(prefix){
  assert.match(prefix,/^qa\/recovery-candidates\/[a-zA-Z0-9_-]{6,120}\/$/);
  return STAGING_BUCKET+"/"+prefix+"school-branding/synthetic-cas-marker.bin";
}
export function assertQaRuntime(env=process.env){
  assert.equal(env.BACKUP_RECOVERY_QA_ENABLED,"true");
  assert.equal(env.BACKUP_VERIFY_STAGING_PR_ENABLED,"true");
  assert.equal(env.GITHUB_EVENT_NAME,"pull_request");
  assert.equal(env.GITHUB_HEAD_REF,QA_BRANCH);
  assert.match(env.GITHUB_RUN_ID||"",/^[0-9]{3,20}$/);
  assert.match(env.GITHUB_RUN_ATTEMPT||"",/^[0-9]{1,5}$/);
  assert.equal(env.TEST_DATABASE_URL,LOCAL_POSTGRES);
  assert.ok((env.CLOUDFLARE_API_TOKEN||"").length>=20);
  assert.match(env.CLOUDFLARE_ACCOUNT_ID||"",/^[a-f0-9]{32}$/i);
  assert.ok(env.RUNNER_TEMP&&resolve(env.RUNNER_TEMP).startsWith("/"),"GitHub runner temp required");
}
function run(command,args){
  return execFileSync(command,args,{encoding:"utf8",stdio:["ignore","pipe","pipe"],
    timeout:120000,env:{...process.env,WRANGLER_SEND_METRICS:"false"}}).trim();
}
function psql(query){
  const url=LOCAL_POSTGRES.replace(/\/postgres$/,"/edusentia");
  return run("psql",[url,"-XqAt","-v","ON_ERROR_STOP=1","-c",
    "SET ROLE edusentia_owner; "+query]).split("\n").filter(Boolean).at(-1)||"";
}
function wrangler(args){return run("npx",["wrangler","r2","object",...args]);}
function put(key,file){
  wrangler(["put",key,"--file",file,"--content-type","application/octet-stream","--remote","--force"]);
}
async function readback(key,file){
  await rm(file,{force:true});
  wrangler(["get",key,"--file",file,"--remote"]);
  return SHA(await readFile(file));
}
function requireFail(fn,label){
  let rejected=false;
  try{fn();}catch{rejected=true;}
  assert.ok(rejected,label);
}
async function execute(){
  assertQaRuntime();
  // A fresh, unguessable prefix is always required. No shared QA namespace.
  const label=process.env.GITHUB_RUN_ID+"-"+process.env.GITHUB_RUN_ATTEMPT+"-"+randomUUID();
  const oldPrefix="qa/recovery-candidates/"+label+"-old/";
  const newPrefix="qa/recovery-candidates/"+label+"-new/";
  const oldKey=qaRemoteKey(oldPrefix),newKey=qaRemoteKey(newPrefix);
  const oldBytes=Buffer.from("QA-OLD-SOURCE:"+label),newBytes=Buffer.from("QA-NEW-CANDIDATE:"+label);
  const oldSha=SHA(oldBytes),newSha=SHA(newBytes);
  const temp=await mkdtemp(join(tmpdir(),"edusentia-qa-r2-cas-"));
  const oldFile=join(temp,"old.bin"),newFile=join(temp,"new.bin"),readFilePath=join(temp,"readback.bin");
  const attempted=[];let cleanupFailed=0,deleted=0,success=false;
  try{
    await writeFile(oldFile,oldBytes);await writeFile(newFile,newBytes);
    assert.equal(psql("select current_database() || '|' || current_user"),
      "edusentia|edusentia_owner");
    const initial=psql("select generation::text || '|' || rollback_available::text "+
      "from platform.qa_recovery_shadow_pointer where tenant_code='"+SCHOOL+"'");
    assert.equal(initial,"2|false","Disposable schema smoke must already have completed CAS and rollback");
    // The pointer in this localhost database alone starts at our unguessable,
    // remote-QA old path rather than a shared global prefix.
    psql("update platform.qa_recovery_shadow_pointer set active_database='"+SOURCE+
      "',active_object_prefix='"+oldPrefix+"' where tenant_code='"+SCHOOL+"'");
    attempted.push(oldKey);put(oldKey,oldFile);
    attempted.push(newKey);put(newKey,newFile);
    assert.equal(await readback(oldKey,readFilePath),oldSha,"Old source R2 SHA mismatch");
    assert.equal(await readback(newKey,readFilePath),newSha,"New candidate R2 SHA mismatch");
    const insert="insert into platform.qa_recovery_shadow_evidence("+
      "tenant_code,candidate_database,candidate_object_prefix,manifest_sha256,"+
      "database_replay_verified,r2_objects_verified,restored_table_count,archived_table_count,"+
      "verified_object_count) values('"+SCHOOL+"','"+CANDIDATE+"','"+newPrefix+
      "','"+newSha+"',true,true,54,64,1) returning id";
    const id=psql(insert);
    assert.match(id,/^[0-9a-f-]{36}$/i,"Failed to register synthetic CAS evidence");
    const switched=JSON.parse(psql("select platform.qa_recovery_shadow_switch(2,'"+id+"'::uuid)"));
    assert.equal(switched.generation,3);
    assert.equal(switched.object_prefix,newPrefix);
    assert.equal(switched.live_routing_modified,false);
    const after=psql("select active_object_prefix from platform.qa_recovery_shadow_pointer");
    assert.equal(after,newPrefix,"SQL did not expose switched object prefix");
    assert.equal(await readback(newKey,readFilePath),newSha,"New object not available after CAS");
    assert.equal(await readback(oldKey,readFilePath),oldSha,"Original object overwritten by CAS");
    requireFail(()=>psql("select platform.qa_recovery_shadow_switch(2,'"+id+"'::uuid)"),
      "Stale generation 2 CAS switch was not refused");
    const rolled=JSON.parse(psql("select platform.qa_recovery_shadow_rollback(3)"));
    assert.equal(rolled.generation,4);
    assert.equal(rolled.object_prefix,oldPrefix);
    assert.equal(rolled.live_routing_modified,false);
    assert.equal(psql("select active_object_prefix from platform.qa_recovery_shadow_pointer"),oldPrefix);
    assert.equal(await readback(oldKey,readFilePath),oldSha,"Old object lost after rollback");
    assert.equal(await readback(newKey,readFilePath),newSha,"Candidate object lost before safe cleanup");
    requireFail(()=>psql("select platform.qa_recovery_shadow_rollback(4)"),
      "Repeat rollback unexpectedly accepted");
    assert.equal(Number(psql("select count(*) from platform.qa_recovery_shadow_events")),4,
      "Missing atomic CAS switch/rollback audit");
    success=true;
  }finally{
    // Register attempted keys *before PUT*, cleanup even after partial upload
    // or failed readback. Exact two-key deletion only, never prefix deletion.
    for(const key of attempted){
      try{wrangler(["delete",key,"--remote","--force"]);deleted++;}
      catch{cleanupFailed++;}
    }
    await rm(temp,{recursive:true,force:true});
  }
  assert.equal(cleanupFailed,0,"QA staging R2 cleanup failed; manual scope-specific cleanup required");
  assert.ok(success,"Shadow CAS and real staging R2 readback never completed");
  assert.equal(deleted,2,"Both synthetic QA R2 keys must be deleted");
  const result={status:"QA_R2_REAL_OBJECT_CAS_ROLLBACK_PASSED",
    synthetic_object_count:2,old_sha256:oldSha,new_sha256:newSha,
    old_source_unchanged:true,stale_cas_denied:true,rollback_success:true,
    audited_pointer_events:4,r2_objects_deleted:deleted,cleanup_failed:cleanupFailed,
    production_routing_changed:false,nipe_data_touched:false,
    production_cutover_certified:false,
    scope:"Staging R2 real PUT/GET/DELETE plus localhost PostgreSQL synthetic CAS only"};
  if(process.env.RUNNER_TEMP)
    await writeFile(join(process.env.RUNNER_TEMP,"qa-r2-shadow-cas-receipt.json"),
      JSON.stringify(result,null,2)+"\n");
  console.log(JSON.stringify(result));
}
const main=process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1];
if(main){
  if(process.argv.includes("--self-test")){
    assert.equal(qaRemoteKey("qa/recovery-candidates/qa-123456/"),
      STAGING_BUCKET+"/qa/recovery-candidates/qa-123456/school-branding/synthetic-cas-marker.bin");
    for(const s of ["/","qa/recovery-candidates/../","tenants/live/",
      "qa/recovery-candidates/qa-123456/../","qa/recovery-candidates/x/"])
      assert.throws(()=>qaRemoteKey(s));
    assert.throws(()=>assertQaRuntime({...process.env,
      BACKUP_RECOVERY_QA_ENABLED:"true",
      BACKUP_VERIFY_STAGING_PR_ENABLED:"true",
      GITHUB_EVENT_NAME:"pull_request",GITHUB_HEAD_REF:QA_BRANCH,
      TEST_DATABASE_URL:"postgresql://production@example.com/edusentia"}));
    console.log(JSON.stringify({status:"QA_R2_SHADOW_PATH_AND_ENV_GUARDS_PASSED",remote:false}));
  }else await execute();
}
