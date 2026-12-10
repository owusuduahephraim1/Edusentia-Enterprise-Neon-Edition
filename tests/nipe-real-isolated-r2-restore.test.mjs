import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID,createHash} from "node:crypto";
import {
 restoreActualNipeProtectedR2,verifyNipePrivateRecoveryBucket
} from "../scripts/nipe-real-isolated-r2-restore.mjs";

const tenant="11111111-2222-4333-8444-555555555555";
const prefix="tenants/"+tenant+"/";
const keys=[prefix+"student-photos/student1.jpg",prefix+"principal-signatures/principal1.png"];
const data=new Map(keys.map((key,i)=>[key,Buffer.from("synthetic-only-protected-fixture-"+i)]));
const base=()=>({
 NIS_RECOVERY_TENANT_ID:tenant,
 NIS_RECOVERY_SOURCE_TENANT_CODE:"NIS-000001",
 NIS_RECOVERY_RUN_ID:randomUUID(),
 NIS_REAL_R2_RESTORE_APPROVAL:"RESTORE-NIPE-R2-TO-ISOLATED-PRIVATE-BUCKET-ONLY",
 NIS_R2_RECOVERY_BUCKET_PRIVATE_VERIFIED:"true"
});
function storage(env,opts={}){
 const staged=new Map(),writes=[];
 return {
  source:{
   bucketName:"edusentia-enterprise-neon",
   async headBucket(){return true;},
   async prefixHasObjects(){return false;},
   async head(key){if(!data.has(key))return null;return {
     size:data.get(key).length,etag:createHash("sha256").update(data.get(key)).digest("hex")
   };},
   async get(key){return data.get(key);},
   async put(){throw Error("SOURCE WRITE MUST NEVER EXECUTE");}
  },
  target:{
   bucketName:"edusentia-nipe-real-recovery-20261208",
   async headBucket(){return true;},
   async prefixHasObjects(){return !!opts.nonempty;},
   async head(key){if(!staged.has(key))return null;return {size:staged.get(key).length};},
   async get(key){const b=staged.get(key);return opts.corrupt?Buffer.from("tampered"):b;},
   async put(key,body){writes.push(key);staged.set(key,Buffer.from(body));}
  },
  writes,staged
 };
}
test("actual recovered inventory restores and checksum-verifies two synthetic R2 files",async()=>{
 const env=base(),a=storage(env);
 const result=await restoreActualNipeProtectedR2({
  env,expectedKeys:keys,source:a.source,target:a.target
 });
 assert.equal(result.restoredFiles,2);
 assert.equal(result.expectedFiles,2);
 assert.equal(result.sourceBucketUntouched,true);
 assert.equal(result.fullSchoolRecoveryCertified,false);
 assert.equal(a.writes.length,2);
 assert.deepEqual(a.writes.sort(),[...keys].sort(),"restored database file references must resolve unchanged in the separate private R2 bucket");
});
test("all destination objects must be absent before any staging",async()=>{
 const env=base(),a=storage(env,{nonempty:true});
 await assert.rejects(()=>restoreActualNipeProtectedR2({
  env,expectedKeys:keys,source:a.source,target:a.target
 }),/NIS_R2_RECOVERY_PREFIX_NOT_EMPTY/);
 assert.equal(a.writes.length,0);
});
test("missing source file fails before any isolated writes",async()=>{
 const env=base(),a=storage(env);
 await assert.rejects(()=>restoreActualNipeProtectedR2({
  env,expectedKeys:[...keys,prefix+"staff-photos/missing.png"],
  source:a.source,target:a.target
 }),/NIS_R2_SOURCE_OBJECT_MISSING_OR_OVERSIZED/);
 assert.equal(a.writes.length,0);
});
test("fail closed when recovery file readback does not match source",async()=>{
 const env=base(),a=storage(env,{corrupt:true});
 await assert.rejects(()=>restoreActualNipeProtectedR2({
  env,expectedKeys:keys,source:a.source,target:a.target
 }),/NIS_R2_RECOVERY_READBACK_CHECKSUM_FAILED/);
});
test("tenant escapes and unsupported buckets cannot cause R2 writes",async()=>{
 const env=base(),a=storage(env);
 for(const invalid of [
  "tenants/99999999-2222-4333-8444-555555555555/student-photos/x.jpg",
  prefix+"system-backups/secret.zip",
  prefix+"principal-signatures/../../other-school.jpg",
  prefix+"student-photos/a\nb.jpg"
 ]){
  await assert.rejects(()=>restoreActualNipeProtectedR2({
   env,expectedKeys:[invalid],source:a.source,target:a.target
  }),/NIS_R2_RECOVERY_(KEY|CATEGORY)_SCOPE_REFUSED/);
 }
 assert.equal(a.writes.length,0);
});
test("cannot stage without explicit isolated owner and server privacy proof",async()=>{
 const env=base(),a=storage(env);
 env.NIS_R2_RECOVERY_BUCKET_PRIVATE_VERIFIED="false";
 await assert.rejects(()=>restoreActualNipeProtectedR2({
  env,expectedKeys:keys,source:a.source,target:a.target
 }),/NIS_R2_RECOVERY_AUTHORIZATION_OR_IDENTITY_REFUSED/);
 assert.equal(a.writes.length,0);
});
test("Cloudflare provider must independently attest both bucket identities and private domains",async()=>{
 const env={NIS_CLOUDFLARE_ACCOUNT_ID:"a".repeat(32),NIS_CLOUDFLARE_API_TOKEN:"x".repeat(30)};
 const baseUrl="https://api.cloudflare.com/client/v4/accounts/"+env.NIS_CLOUDFLARE_ACCOUNT_ID+"/r2/buckets/";
 const fake=async url=>{
  const path=url.slice(baseUrl.length);
  const value=path.endsWith("/domains/managed")?{enabled:false}:
   path.endsWith("/domains/custom")?{domains:[]}: {name:path};
  return {status:200,async json(){return {success:true,result:value};}};
 };
 assert.equal((await verifyNipePrivateRecoveryBucket({env,fetcher:fake})).private,true);
 await assert.rejects(()=>verifyNipePrivateRecoveryBucket({
  env,fetcher:async url=>{
   const x=await fake(url),v=await x.json();
   if(url.endsWith("/domains/managed"))v.result.enabled=true;
   return {status:200,async json(){return v;}};
  }
 }),/NIS_R2_RECOVERY_BUCKET_NOT_PRIVATE/);
});
