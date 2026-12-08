import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {stageSyntheticObjects,RecoveryObjectRefusal} from "../scripts/nipe-recovery-only-object-stage.mjs";

const digest=x=>createHash("sha256").update(x).digest("hex");
const fixture=()=>{
 const files=[
  {source_bucket:"student-photos",source_path:"test/photo A.png",
   content_type:"image/png",bytes:Buffer.from("SYNTHETIC STUDENT IMAGE")},
  {source_bucket:"certificate-pdfs",source_path:"test/certificate.pdf",
   content_type:"application/pdf",bytes:Buffer.from("SYNTHETIC CERTIFICATE")}
 ];
 return files.map(({bytes,...f})=>({...f,original_size:bytes.length,
  checksum:digest(bytes),syntheticBytes:bytes}));
};
function fakeBucket({readbackCorrupt=false}={}){
 const store=new Map(),calls=[];
 return {
  bucketName:"nipe-recovery-only-20261208",
  calls,store,
  async head(key){calls.push(["head",key]);return store.has(key)?{size:store.get(key).length}:null;},
  async put(key,data){calls.push(["put",key]);store.set(key,Buffer.from(data));},
  async get(key){calls.push(["get",key]);const v=store.get(key);if(!v)return null;
   const bytes=Buffer.from(v);
   if(readbackCorrupt)bytes[0]^=1;
   return {arrayBuffer:async()=>Uint8Array.from(bytes).buffer};
  }
 };
}
const opts=(bucket,objects=fixture())=>({
 mode:"SYNTHETIC_TEST_ONLY",bucket,
 runId:"a1b2c3d4-0000-0000-0000-000000000001",
 objects,
 loadPlainObject:async item=>item.syntheticBytes
});
test("recovery-only writer stages and independently re-reads each synthetic object",async()=>{
 const bucket=fakeBucket(),report=await stageSyntheticObjects(opts(bucket));
 assert.equal(report.status,"SYNTHETIC_RECOVERY_R2_READBACK_VERIFIED");
 assert.equal(report.objectsStaged,2);
 assert.equal(report.productionBackupRestored,false);
 assert.equal(report.realRestorationCertified,false);
 assert.equal(report.liveBucketTouched,false);
 assert.equal(bucket.store.size,2);
 assert.ok(bucket.calls.every(([,path])=>path.startsWith("isolated-recovery/")));
 assert.equal(bucket.calls.filter(([op])=>op==="put").length,2);
 assert.equal(bucket.calls.filter(([op])=>op==="get").length,2);
 assert.equal(bucket.calls.some(([op])=>op==="delete"),false);
});
test("non-synthetic production mode and non-recovery storage cannot write any object",async()=>{
 for(const change of [
  x=>{x.mode="PRODUCTION";},
  x=>{x.bucket.bucketName="live-nis-objects";},
  x=>{x.bucket.head=null;}
 ]){
  const bucket=fakeBucket(),input=opts(bucket);
  change(input);
  await assert.rejects(()=>stageSyntheticObjects(input),RecoveryObjectRefusal);
  assert.equal(bucket.calls.length,0);
 }
});
test("preexisting object cannot be overwritten",async()=>{
 const bucket=fakeBucket(),input=opts(bucket,[fixture()[0]]);
 const key=input.runId;
 bucket.store.set("isolated-recovery/"+key+"/student-photos/test/photo%20A.png",Buffer.from("old"));
 await assert.rejects(()=>stageSyntheticObjects(input),/RECOVERY_OBJECT_ALREADY_EXISTS/);
 assert.equal(bucket.calls.some(([op])=>op==="put"),false);
});
test("tampered input, wrong bucket and path traversal fail closed",async()=>{
 for(const mutate of [
  objs=>{objs[0].source_path="../hidden";},
  objs=>{objs[0].source_bucket="system-backups";},
  objs=>{objs[0].checksum="0".repeat(64);},
  objs=>{objs[0].original_size++;},
  objs=>{objs.push({...objs[0]});}
 ]){
  const bucket=fakeBucket(),objects=fixture();mutate(objects);
  await assert.rejects(()=>stageSyntheticObjects(opts(bucket,objects)),RecoveryObjectRefusal);
  assert.equal(bucket.store.size,0);
 }
});
test("aggregate object size over 512 MiB is refused before any R2 write",async()=>{
 const bucket=fakeBucket(),objects=fixture();
 objects[0].original_size=536870912;
 await assert.rejects(()=>stageSyntheticObjects(opts(bucket,objects)),
   /RECOVERY_OBJECT_TOTAL_BYTES_EXCEEDED/);
 assert.equal(bucket.calls.length,0);
});
test("checksum mismatch after upload refuses completion",async()=>{
 const b=fakeBucket({readbackCorrupt:true});
 await assert.rejects(()=>stageSyntheticObjects(opts(b,[fixture()[0]])),
  /RECOVERY_OBJECT_READBACK_CHECKSUM_FAILED/);
 assert.equal(b.calls.filter(([op])=>op==="get").length,1);
});
test("writer never includes credentials, live R2 bindings or deletes",()=>{
 const s=readFileSync("scripts/nipe-recovery-only-object-stage.mjs","utf8");
 assert.doesNotMatch(s,/process\.env|env\.OBJECTS|wrangler|cloudflare\.com|https?:\/\/|\.delete\(/);
 assert.match(s,/PRODUCTION_OBJECT_WRITES_DISABLED/);
});
