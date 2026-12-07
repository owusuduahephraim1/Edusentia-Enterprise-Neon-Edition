// External QA runner ONLY. Accepts fully verified *synthetic* restore candidates.
// Publishes to a throwaway R2 QA candidate prefix, checks each returned digest,
// and deletes every attempt. NEVER points to an active tenant object namespace.
import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import {readFile,realpath,readdir,lstat,mkdtemp,rm} from "node:fs/promises";
import {createReadStream} from "node:fs";
import {execFileSync} from "node:child_process";
import {join,relative,resolve,sep} from "node:path";
import {tmpdir} from "node:os";

const BUCKET="edusentia-teacher-library-staging";
const BRANCH="fix/backup-verify-cpu-resumable-20261206";
const BUCKETS=new Set([
  "student-photos","staff-photos","school-branding","report-pdfs",
  "headteacher-signatures","report-card-templates","certificate-pdfs","certificate-templates"
]);
function safeName(value){
  const text=String(value||"");
  assert.ok(text && !text.startsWith("/") && !text.includes("\\") &&
    !text.includes("\0") && !text.split("/").some(x=>!x||x==="."||x==="..") &&
    text.length<=1024,"Unsafe QA R2 candidate path");
  return text;
}
function toRemote(prefix,key){
  assert.ok(prefix.endsWith("/"),"QA candidate prefix must be a directory");
  safeName(prefix.slice(0,-1));safeName(key);
  const bucket=key.split("/")[0];
  assert.ok(BUCKETS.has(bucket),"R2 candidate bucket is not allowlisted");
  return BUCKET+"/"+prefix+key;
}
function wrangler(args){
  return execFileSync("npx",["wrangler","r2","object",...args],{
    encoding:"utf8",stdio:["ignore","pipe","pipe"],timeout:120000,
    env:{...process.env,WRANGLER_SEND_METRICS:"false"}
  });
}
async function sha256(path){
  const h=createHash("sha256");
  for await(const chunk of createReadStream(path))h.update(chunk);
  return h.digest("hex");
}
async function verifySealedSourceArchive(path,evidence){
  if(!path)return null;
  const file=resolve(path),meta=await lstat(file);
  assert.ok(meta.isFile()&&!meta.isSymbolicLink(),"Only regular sealed QA ZIP is permitted");
  assert.ok(meta.size>0&&meta.size<=525000000,"Synthetic encrypted source ZIP size unsafe");
  assert.ok(Number.isSafeInteger(evidence.source_archive_bytes) &&
    evidence.source_archive_bytes>0 && evidence.source_archive_bytes<=525000000,
    "Missing valid authenticated source ZIP byte length");
  assert.equal(meta.size,evidence.source_archive_bytes,
    "Encrypted source ZIP length differs from authenticated candidate evidence");
  assert.equal(await sha256(file),evidence.source_archive_sha256,
    "Encrypted source ZIP does not match the authenticated candidate provenance");
  return {file,size:meta.size};
}
async function list(root,folder=root){
  const result=[];
  for(const entry of await readdir(folder,{withFileTypes:true})){
    // Local recovery metadata is validated separately, never uploaded to R2.
    if(folder===root && ["QA_DATABASE.json","QA_RECOVERY_EVIDENCE.json"].includes(entry.name))
      continue;
    const file=join(folder,entry.name),info=await lstat(file);
    assert.ok(!info.isSymbolicLink(),"Symbolic links cannot be staged");
    if(info.isDirectory())result.push(...await list(root,file));
    else{
      assert.ok(info.isFile(),"Only regular synthetic objects are allowed");
      const key=safeName(relative(root,file).split(sep).join("/"));
      assert.ok(BUCKETS.has(key.split("/")[0]),"Unexpected candidate file");
      result.push({file,key,size:info.size});
    }
  }
  return result;
}
async function verifyCandidate(root){
  assert.ok((await lstat(root)).isDirectory() && !(await lstat(root)).isSymbolicLink());
  const evidence=JSON.parse(await readFile(join(root,"QA_RECOVERY_EVIDENCE.json"),"utf8"));
  const database=JSON.parse(await readFile(join(root,"QA_DATABASE.json"),"utf8"));
  assert.equal(evidence.status,"ISOLATED_QA_CANDIDATE_VERIFIED");
  assert.match(evidence.qa_database_sha256,/^[a-f0-9]{64}$/);
  assert.match(evidence.source_archive_sha256,/^[a-f0-9]{64}$/,
    "Missing source encrypted ZIP SHA-256 provenance");
  assert.ok(Number.isSafeInteger(evidence.source_archive_bytes) &&
    evidence.source_archive_bytes>0 && evidence.source_archive_bytes<=525000000,
    "Missing authenticated source ZIP byte count");
  assert.match(evidence.qa_manifest_sha256,/^[a-f0-9]{64}$/);
  assert.equal(await sha256(join(root,"QA_DATABASE.json")),evidence.qa_database_sha256,
    "Recovered database changed after authenticated archive verification");
  assert.equal(evidence.synthetic_school_code,"SCH-000000");
  assert.equal(evidence.backed_up_tables_checked,64);
  assert.equal(evidence.audit_and_privacy_tables_preserved_in_qa_snapshot,10);
  assert.equal(evidence.database_imported,false);
  assert.equal(evidence.real_r2_uploaded,false);
  assert.equal(evidence.cutover_authorized,false);
  assert.equal(database.tables.students.length,0);
  assert.equal(database.tables.school_settings[0].tenant_code,"SCH-000000");
  assert.match(database.tables.school_settings[0].school_name,/^QA /);
  assert.ok(database.auth_users.every(u=>/^[^@]+@example\.(test|invalid)$/i.test(u.email)));
  const files=await list(root);
  assert.equal(files.length,evidence.objects);
  assert.equal(files.reduce((n,x)=>n+x.size,0),evidence.plaintext_bytes);
  // The recovered ZIP was AES-GCM authenticated before staging. Validate
  // each local candidate against the manifest-bound ledger before any R2 API call.
  // A local file modified to the same byte length must fail closed, not merely
  // be uploaded and then compared against its own modified digest.
  const inventory=evidence.object_integrity_inventory;
  assert.ok(Array.isArray(inventory),"Missing authenticated object integrity ledger");
  assert.equal(inventory.length,evidence.objects,"Object integrity ledger count mismatch");
  const expectedByKey=new Map();
  for(const item of inventory){
    assert.ok(item && typeof item==="object","Invalid object integrity item");
    assert.equal(safeName(item.key),item.key);
    assert.ok(BUCKETS.has(item.key.split("/")[0]),"Unexpected object ledger bucket");
    assert.ok(Number.isSafeInteger(item.bytes) && item.bytes>=0,"Invalid object ledger byte size");
    assert.match(item.sha256,/^[a-f0-9]{64}$/,"Invalid object ledger digest");
    assert.ok(!expectedByKey.has(item.key),"Duplicate object integrity ledger entry");
    expectedByKey.set(item.key,item);
  }
  for(const file of files){
    const item=expectedByKey.get(file.key);
    assert.ok(item,"Recovered object missing from authenticated ledger");
    assert.equal(file.size,item.bytes,"Recovered object size differs from authenticated ZIP");
    assert.equal(await sha256(file.file),item.sha256,
      "Recovered object digest differs from authenticated ZIP");
  }
  return {files,evidence,expectedByKey};
}
if(process.argv.includes("--self-test")){
  for(const bad of ["../escape","/absolute","objects\\file","", "bucket//file"]){
    assert.throws(()=>safeName(bad));
  }
  assert.equal(toRemote("qa/recovery-candidates/99-1/","student-photos/test.bin"),
    BUCKET+"/qa/recovery-candidates/99-1/student-photos/test.bin");
  assert.throws(()=>toRemote("qa/recovery-candidates/99-1/","system-backups/secret"));
  console.log(JSON.stringify({status:"QA_R2_CANDIDATE_PATH_GUARDS_PASSED",remote:false}));
}else if(process.argv[2]==="--inspect-candidate"){
  // Offline CI preflight only, with no Cloudflare credentials or network calls.
  const {files,evidence}=await verifyCandidate(resolve(process.argv[3]||""));
  const source=await verifySealedSourceArchive(process.argv[4]||"",evidence);
  console.log(JSON.stringify({status:"QA_CANDIDATE_MANIFEST_BOUND",objects:files.length,
    sealed_source_verified:Boolean(source),
    source_archive_sha256:evidence.source_archive_sha256,remote:false}));
}else{
  const run=String(process.env.GITHUB_RUN_ID||"");
  const attempt=String(process.env.GITHUB_RUN_ATTEMPT||"");
  assert.match(run,/^[0-9]{3,20}$/);
  assert.match(attempt,/^[0-9]{1,5}$/);
  const event=String(process.env.GITHUB_EVENT_NAME||"");
  assert.ok(event==="pull_request"||event==="workflow_dispatch",
    "QA R2 transport must be a reviewed PR or explicit manual workflow");
  assert.equal(event==="pull_request"?process.env.GITHUB_HEAD_REF:process.env.GITHUB_REF_NAME,BRANCH);
  assert.equal(process.env.BACKUP_RECOVERY_QA_ENABLED,"true");
  assert.ok(process.env.CLOUDFLARE_API_TOKEN?.length>=20);
  assert.ok(process.env.CLOUDFLARE_ACCOUNT_ID?.length>=16);
  const root=resolve(process.argv[2]||"");
  assert.ok(root.startsWith(resolve(process.env.RUNNER_TEMP||"/tmp")+sep),
    "Synthetic candidate must live within the GitHub runner temporary directory");
  const {files,evidence,expectedByKey}=await verifyCandidate(root);
  const sourceFlag=process.argv.indexOf("--source-archive");
  assert.ok(sourceFlag<0||(sourceFlag===3&&process.argv.length===5),
    "Sealed source ZIP must be a single explicit QA CLI argument");
  const source=sourceFlag<0?null:await verifySealedSourceArchive(process.argv[4],evidence);
  if(source)assert.ok(source.file.startsWith(resolve(process.env.RUNNER_TEMP||"/tmp")+sep),
    "Sealed ZIP must remain inside the protected runner temporary directory");
  const prefix="qa/recovery-candidates/"+run+"-"+attempt+"-"+randomUUID()+"/";
  const attempted=[],work=await mkdtemp(join(tmpdir(),"edusentia-r2-readback-"));
  let deleted=0,cleanupFailed=0,verified=0,sealedArchiveVerified=false;
  try{
    if(source){
      // The original ZIP carries all 64 tables, including private audit
      // evidence. It is encrypted and authenticated, never extracted in R2.
      const archiveKey=BUCKET+"/"+prefix+"sealed-source-archive.zip";
      attempted.push(archiveKey);
      wrangler(["put",archiveKey,"--file",source.file,
        "--content-type","application/octet-stream","--remote","--force"]);
      const archiveReadback=join(work,"sealed-source-readback.zip");
      wrangler(["get",archiveKey,"--file",archiveReadback,"--remote"]);
      assert.equal((await lstat(archiveReadback)).size,source.size,
        "R2 sealed archive byte length mismatched");
      assert.equal(await sha256(archiveReadback),evidence.source_archive_sha256,
        "R2 sealed archive SHA-256 mismatch; protected audit archive invalid");
      sealedArchiveVerified=true;
      await rm(archiveReadback,{force:true});
    }
    for(const {file,key,size} of files){
      const remote=toRemote(prefix,key);
      // Register *before* PUT so even a partially failed request is cleaned.
      attempted.push(remote);
      const digest=await sha256(file);
      assert.equal(digest,expectedByKey.get(key).sha256,
        "Recovered object changed after preflight; refusing remote upload");
      wrangler(["put",remote,"--file",file,"--content-type","application/octet-stream","--remote","--force"]);
      const downloaded=join(work,"readback.bin");
      await rm(downloaded,{force:true});
      wrangler(["get",remote,"--file",downloaded,"--remote"]);
      assert.equal((await lstat(downloaded)).size,size,"R2 size mismatched");
      assert.equal(await sha256(downloaded),digest,"R2 restored plaintext checksum mismatch");
      verified++;
    }
    assert.equal(verified,evidence.objects);
    console.log(JSON.stringify({status:"ISOLATED_QA_R2_CANDIDATES_VERIFIED",
      bucket:BUCKET,objects:verified,plaintext_bytes:evidence.plaintext_bytes,
      source_archive_sha256:evidence.source_archive_sha256,
      qa_database_sha256:evidence.qa_database_sha256,
      sealed_archive_verified:sealedArchiveVerified,
      database_imported:false,cutover_authorized:false,
      limitation:"Synthetic candidate R2 transport only, no live tenant namespace or Neon cutover."}));
  }finally{
    for(const remote of attempted){
      try{wrangler(["delete",remote,"--remote","--force"]);deleted++;}
      catch{cleanupFailed++;}
    }
    await rm(work,{recursive:true,force:true});
    console.log(JSON.stringify({status:cleanupFailed?"QA_CANDIDATE_CLEANUP_REQUIRED":"QA_CANDIDATE_CLEANUP_OK",
      bucket:BUCKET,prefix,objects_deleted:deleted,cleanup_failed:cleanupFailed,
      source_archive_sha256:evidence.source_archive_sha256}));
    if(cleanupFailed)process.exitCode=1;
  }
}
