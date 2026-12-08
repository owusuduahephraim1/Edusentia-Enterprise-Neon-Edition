import test from "node:test";
import assert from "node:assert/strict";
import {provisionNipeRecoveryBucket,R2RecoveryBucketRefusal}
 from "../scripts/nipe-cloudflare-recovery-bucket.mjs";
const LIVE="edusentia-enterprise-neon",RECOVERY="edusentia-nipe-real-recovery-20261208";
const BASE={
 CLOUDFLARE_ACCOUNT_ID:"b".repeat(32),
 CLOUDFLARE_API_TOKEN:"SYNTHETIC_TEST_CLOUDFLARE_TOKEN_ONLY",
 NIS_R2_BUCKET_SETUP_APPROVAL:"CREATE-PRIVATE-NIPE-RECOVERY-BUCKET-ONLY"
};
function fakeCloudflare({exists=false,badAccount=false,badExistingIdentity=false,publicDev=false,customDomain=false,failCreate=false}={}){
 const calls=[];
 const fetcher=async(url,request)=>{
  const path=new URL(url).pathname;
  const method=request.method;
  calls.push({method,path,body:request.body?JSON.parse(request.body):null,
   auth:request.headers.Authorization});
  const reply=(status,result)=>({
   status,json:async()=>result
  });
  const success=result=>({success:true,result});
  if(method==="GET"&&path.endsWith("/"+LIVE))
   return reply(200,success({name:badAccount?"incorrect-bucket":LIVE}));
  if(method==="GET"&&path.endsWith("/"+RECOVERY+"/domains/managed"))
   return reply(200,success({enabled:publicDev}));
  if(method==="GET"&&path.endsWith("/"+RECOVERY+"/domains/custom"))
   return reply(200,success({domains:customDomain?[{domain:"public.example.com"}]:[]}));
  if(method==="GET"&&path.endsWith("/"+RECOVERY))
   return reply(200,success({name:RECOVERY}));
  if(method==="GET"&&path.endsWith("/r2/buckets"))
   return reply(200,success({buckets:[]}));
  if(method==="POST"&&path.endsWith("/r2/buckets"))
   return reply(failCreate?403:200,failCreate?{success:false}:
    success({name:RECOVERY}));
  return reply(404,{success:false,errors:[{code:10000}]});
 };
 // The second GET must be missing until POST creates the bucket.
 let created=false;
 const wrapped=async(url,request)=>{
  const x=new URL(url);
  if(request.method==="POST"&&x.pathname.endsWith("/r2/buckets")){
   const r=await fetcher(url,request);
   if(r.status===200)created=true;
   return r;
  }
  if(request.method==="GET"&&x.pathname.endsWith("/"+RECOVERY)&&
    !x.pathname.includes("/domains/")){
   if(!created)return {
    status:exists?200:404,json:async()=>exists?
     {success:true,result:{name:badExistingIdentity?"unexpected-existing-bucket":RECOVERY}}:{success:false,errors:[]}
   };
  }
  return fetcher(url,request);
 };
 return {calls,fetcher:wrapped};
}
test("owner-approved action only creates distinct private recovery bucket in verified account",async()=>{
 const mocked=fakeCloudflare();
 const result=await provisionNipeRecoveryBucket({env:BASE,fetcher:mocked.fetcher});
 assert.equal(result.status,"NIS_PRIVATE_RECOVERY_R2_BUCKET_CREATED");
 assert.equal(result.bucketName,RECOVERY);
 assert.equal(result.existingAccountVerified,true);
 assert.equal(result.publicR2DevDisabled,true);
 assert.equal(result.customDomainsAbsent,true);
 assert.equal(result.objectWritePermissionScoped,false);
 assert.equal(result.fullSchoolRestorationCertified,false);
 assert.deepEqual(mocked.calls.filter(x=>x.method==="POST").map(x=>x.body),
  [{name:RECOVERY}]);
 assert.ok(mocked.calls.every(x=>!["PUT","PATCH","DELETE"].includes(x.method)));
 assert.equal(mocked.calls.some(x=>x.method==="POST"&&x.path.includes("/"+LIVE)),false);
});
test("existing verified private recovery bucket succeeds without any mutation",async()=>{
 const mock=fakeCloudflare({exists:true});
 const result=await provisionNipeRecoveryBucket({
  env:BASE,fetcher:mock.fetcher
 });
 assert.equal(result.status,"NIS_PRIVATE_RECOVERY_R2_BUCKET_EXISTING_VERIFIED");
 assert.equal(result.createdThisRun,false);
 assert.equal(result.existingAccountVerified,true);
 assert.equal(result.bucketName,RECOVERY);
 assert.equal(result.publicR2DevDisabled,true);
 assert.equal(result.customDomainsAbsent,true);
 assert.equal(result.fullSchoolRestorationCertified,false);
 assert.equal(mock.calls.filter(x=>x.method!=="GET").length,0);
 assert.equal(mock.calls.filter(x=>x.method==="POST").length,0);
});
test("wrong account or unexpected existing bucket identity is refused without writes",async()=>{
 for(const state of [{badAccount:true},{exists:true,badExistingIdentity:true}]){
  const mock=fakeCloudflare(state);
  await assert.rejects(()=>provisionNipeRecoveryBucket({
   env:BASE,fetcher:mock.fetcher
  }),R2RecoveryBucketRefusal);
  assert.equal(mock.calls.filter(x=>x.method==="POST").length,0);
 }
});
test("public exposure or custom domains block verified recovery-bucket acceptance",async()=>{
 for(const state of [{publicDev:true},{customDomain:true},
  {exists:true,publicDev:true},{exists:true,customDomain:true}]){
  const mock=fakeCloudflare(state);
  await assert.rejects(()=>provisionNipeRecoveryBucket({
   env:BASE,fetcher:mock.fetcher
  }),R2RecoveryBucketRefusal);
  assert.equal(mock.calls.filter(x=>x.method==="DELETE").length,0);
 }
});
test("creation failure is not reported as a usable bucket",async()=>{
 const mock=fakeCloudflare({failCreate:true});
 await assert.rejects(()=>provisionNipeRecoveryBucket({
  env:BASE,fetcher:mock.fetcher
 }),/NIS_R2_RECOVERY_BUCKET_CREATION_FAILED/);
});
test("missing token or owner approval performs no Cloudflare request",async()=>{
 for(const change of [{CLOUDFLARE_API_TOKEN:""},
  {NIS_R2_BUCKET_SETUP_APPROVAL:""},
  {CLOUDFLARE_ACCOUNT_ID:"wrong"}]){
  const mock=fakeCloudflare();
  await assert.rejects(()=>provisionNipeRecoveryBucket({
   env:{...BASE,...change},fetcher:mock.fetcher
  }),R2RecoveryBucketRefusal);
  assert.equal(mock.calls.length,0);
 }
});
