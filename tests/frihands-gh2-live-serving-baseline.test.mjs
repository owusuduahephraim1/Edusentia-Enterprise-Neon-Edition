import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {attestMetadata,ownerReadOnlyScope,runReadOnly} from "../scripts/frihands-gh2-live-serving-baseline.mjs";
import {HASH as APPROVED_PRICE_SHA} from "../scripts/public-ghs-candidate-metadata.mjs";

const ID="aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const DEP="11111111-2222-4333-8444-555555555555";
const env={
 GITHUB_REPOSITORY:"owusuduahephraim1/Edusentia-Enterprise-Neon-Edition",
 GITHUB_ACTOR:"owusuduahephraim1",
 GITHUB_TRIGGERING_ACTOR:"owusuduahephraim1",
 GITHUB_REF:"refs/heads/main",
 GITHUB_EVENT_NAME:"workflow_dispatch",
 FEC_ROLLBACK_AUDIT_ACTION:"ATTEST_FEC_GH2_SERVING_ROLLBACK_READONLY",
 CLOUDFLARE_ACCOUNT_ID:"a".repeat(32),
 CLOUDFLARE_API_TOKEN:"synthetic-do-not-use-long-test-token"
};
const deploy={deployments:[
 {id:DEP,created_on:"2026-12-12T18:00:00Z",
  versions:[{version_id:ID,percentage:100}]},
 {id:"99999999-8888-4777-8666-555555555555",created_on:"2026-12-12T17:00:00Z",
  versions:[{version_id:"55555555-6666-4777-8888-999999999999",percentage:100}]}
]};
const plain={
 BILLING_CHECKOUT_ENABLED:"false",PAYSTACK_MODE:"disabled",
 PAYSTACK_LIVE_APPROVED:"false",PAYSTACK_LIVE_PILOT_SCOPE:"disabled",
 PAYSTACK_LIVE_PILOT_EXPIRES_AT:"",
 PAYSTACK_WEBHOOK_SIGNING_MODE:"disabled",
 SCHOOL_APPLICANT_LOGIN_ENABLED:"true",SCHOOL_ACCESS_GATE_ENABLED:"true",
 APPLICANT_SETUP_URL:"https://app.edusentia.com/applicant-setup.html",
 APP_ORIGIN:"https://owusuduahephraim1.github.io",
 ADDITIONAL_APP_ORIGINS:"https://app.edusentia.com"
};
const version={id:ID,bindings:[
 ...Object.entries(plain).map(([name,text])=>({name,type:"plain_text",text})),
 {name:"OBJECTS",type:"r2_bucket",bucket_name:"edusentia-enterprise-neon"},
 ...["DATABASE_URL","PROVISIONER_DATABASE_URL","SESSION_PEPPER","RESEND_API_KEY",
    "EMAIL_FROM","TURNSTILE_SECRET","PAYSTACK_SECRET_KEY","PAYSTACK_WEBHOOK_SECRET"]
      .map(name=>({name,type:"secret_text"}))
]};
const approvedLiveFlags={
 BILLING_CHECKOUT_ENABLED:"true",PAYSTACK_MODE:"live",
 PAYSTACK_LIVE_APPROVED:"true",PAYSTACK_WEBHOOK_SIGNING_MODE:"modern",
 PAYSTACK_COMMERCIAL_RELEASE:"public-ghs-v1",
 PAYSTACK_COMMERCIAL_PILOT_ACCEPTED:"true",
 PAYSTACK_COMMERCIAL_PRICE_SHA256:APPROVED_PRICE_SHA,
 PAYSTACK_WEBHOOK_DIAGNOSTIC_ENABLED:"false",
 PAYSTACK_WEBHOOK_DIAGNOSTIC_EXPIRES_AT:""
};
const liveVersion={...version,bindings:[
 ...version.bindings.filter(b=>!Object.keys(approvedLiveFlags).includes(b.name)),
 ...Object.entries(approvedLiveFlags).map(([name,text])=>({name,type:"plain_text",text}))
]};
const secrets=[
 "DATABASE_URL","PROVISIONER_DATABASE_URL","SESSION_PEPPER","RESEND_API_KEY",
 "EMAIL_FROM","TURNSTILE_SECRET","PAYSTACK_SECRET_KEY","PAYSTACK_WEBHOOK_SECRET"
].map(name=>({name,type:"secret_text"}));
function fakeFetch(log,opts={}){
 return async (url,init)=>{
  log.push({url,method:init.method});
  const response=(result,status=200)=>new Response(JSON.stringify(result),
    {status,headers:{"content-type":"application/json"}});
  if(url.endsWith("/deployments")){
    const callNumber=log.filter(x=>x.url.endsWith("/deployments")).length;
    return response({success:true,result:callNumber>1&&opts.moved?opts.moved:(opts.deploy||deploy)});
  }
  if(url.includes("/versions/"))return response({success:true,result:opts.version||version});
  if(url.endsWith("/secrets"))return response({success:true,result:opts.secrets||secrets});
  if(url.endsWith("/api/billing/paystack/webhook"))
    return response({error:{code:"method_not_allowed"}},405);
  throw Error("Unexpected GET url");
 };
}
test("owner-only main branch, exact read-only action, protected Cloudflare credentials required",()=>{
 assert.equal(ownerReadOnlyScope(env),true);
 for(const patch of [
  {GITHUB_REPOSITORY:"other/repo"},{GITHUB_ACTOR:"other"},
  {GITHUB_TRIGGERING_ACTOR:"other"},{GITHUB_REF:"refs/heads/other"},
  {GITHUB_EVENT_NAME:"pull_request"},{FEC_ROLLBACK_AUDIT_ACTION:"RELEASE_LIVE_CHECKOUT"},
  {CLOUDFLARE_API_TOKEN:""},{CLOUDFLARE_ACCOUNT_ID:"wrong"}
 ])assert.throws(()=>ownerReadOnlyScope({...env,...patch}));
});
test("exact active 100% version, payment OFF and applicant access gate attested",()=>{
 const x=attestMetadata(deploy,version,secrets);
 assert.equal(x.versionId,ID);
 assert.equal(x.deploymentId,DEP);
 assert.equal(x.percentage,100);
 assert.equal(x.paymentDisabled,true);
 assert.equal(x.profile,"payment-disabled");
 assert.equal(x.observedLiveCheckout,false);
 assert.equal(x.applicantLoginEnabled,true);
 assert.equal(x.schoolAccessGateEnabled,true);
 assert.equal(x.protectedSecretsPresent,true);
 assert.equal(x.providerOriginSignedDeliveryVerified,false);
 assert.equal(x.sourceBundleParityVerified,false);
});
test("owner-pinned public GHS live Worker is a valid READ-ONLY metadata profile, not an approval to redeploy",()=>{
 const x=attestMetadata(deploy,liveVersion,secrets);
 assert.equal(x.profile,"public-live");
 assert.equal(x.paymentDisabled,false);
 assert.equal(x.observedLiveCheckout,true);
 assert.equal(x.approvedPriceBindingPinned,true);
 assert.equal(x.sourceBundleParityVerified,false);
 assert.equal(x.liveSourceVersionAuthorized,false);
 assert.equal(x.productionReleaseApproved,false);
 assert.equal(x.protectedSecretsPresent,true);
});
test("mixed, unauthorized and weaker public-live flags are rejected fail-closed",()=>{
 for(const [name,text] of [
   ["PAYSTACK_COMMERCIAL_PRICE_SHA256","f".repeat(64)],
   ["PAYSTACK_COMMERCIAL_RELEASE","unapproved-v2"],
   ["PAYSTACK_MODE","test"],
   ["PAYSTACK_WEBHOOK_SIGNING_MODE","disabled"],
   ["PAYSTACK_WEBHOOK_DIAGNOSTIC_ENABLED","true"],
   ["PAYSTACK_WEBHOOK_DIAGNOSTIC_EXPIRES_AT","2030-01-01"],
   ["SCHOOL_ACCESS_GATE_ENABLED","false"]
 ]){
   const altered={...liveVersion,bindings:liveVersion.bindings.map(b=>
     b.name===name?{...b,text}:b)};
   assert.throws(()=>attestMetadata(deploy,altered,secrets),
     /FEC_SERVING_READONLY_/);
 }
 const missing={...liveVersion,bindings:liveVersion.bindings.filter(b=>b.name!=="PAYSTACK_COMMERCIAL_PRICE_SHA256")};
 assert.throws(()=>attestMetadata(deploy,missing,secrets));
 const unexpected={...liveVersion,bindings:[
   ...liveVersion.bindings,{name:"PAYSTACK_COMMERCIAL_TENANT",type:"plain_text",text:"FEC-000004"}
 ]};
 assert.throws(()=>attestMetadata(deploy,unexpected,secrets));
});
test("do not accept missing/double version or split traffic as a rollback baseline",()=>{
 for(const bad of [
  {deployments:[]},
  {deployments:[{...deploy.deployments[0],versions:[
    {version_id:ID,percentage:60},{version_id:"cccccccc-dddd-4eee-8fff-111111111111",percentage:40}]}]},
  {deployments:[{...deploy.deployments[0],versions:[{version_id:ID,percentage:99}]}]},
  {deployments:[{...deploy.deployments[0],created_on:"bad"}]},
  {deployments:[deploy.deployments[0],{...deploy.deployments[0]}]}
 ])assert.throws(()=>attestMetadata(bad,version,secrets));
});
test("any altered payment, applicant, R2 or missing secret binding fails closed",()=>{
 for(const [name,text] of [
  ["BILLING_CHECKOUT_ENABLED","true"],["PAYSTACK_MODE","live"],
  ["PAYSTACK_LIVE_APPROVED","true"],["SCHOOL_APPLICANT_LOGIN_ENABLED","false"],
  ["SCHOOL_ACCESS_GATE_ENABLED","false"],["PAYSTACK_WEBHOOK_SIGNING_MODE","modern"]
 ]){
  const altered={...version,bindings:version.bindings.map(b=>b.name===name?{...b,text}:b)};
  assert.throws(()=>attestMetadata(deploy,altered,secrets),name);
 }
 assert.throws(()=>attestMetadata(deploy,{...version,bindings:version.bindings.map(b=>b.name==="OBJECTS"?{...b,bucket_name:"wrong"}:b)},secrets));
 assert.throws(()=>attestMetadata(deploy,version,secrets.filter(s=>s.name!=="PAYSTACK_SECRET_KEY")));
 assert.throws(()=>attestMetadata(deploy,{...version,bindings:[
   ...version.bindings,{name:"PAYSTACK_COMMERCIAL_RELEASE",type:"plain_text",text:"public-ghs-v1"}
 ]},secrets));
});
test("full read-only audit uses only GET and refuses calling Paystack payment endpoints",async()=>{
 const log=[];
 const done=await runReadOnly(env,{fetcher:fakeFetch(log)});
 assert.equal(done.versionId,ID);
 assert.equal(done.noMutations,true);
 assert.equal(done.noProviderPayment,true);
 assert.equal(done.webhookGet405,true);
 assert.equal(log.length,5);
 assert.ok(log.every(x=>x.method==="GET"));
 assert.ok(log.every(x=>x.url.startsWith("https://api.cloudflare.com/client/v4/")||
   x.url==="https://api.edusentia.com/api/billing/paystack/webhook"));
 assert.ok(!log.some(x=>x.url.includes("api.paystack.co")));
});
test("live checkout profile is read-only end to end including 2 deployment GETs",async()=>{
 const log=[];
 const output=await runReadOnly(env,{fetcher:fakeFetch(log,{version:liveVersion})});
 assert.equal(output.profile,"public-live");
 assert.equal(output.noMutations,true);
 assert.equal(output.sourceBundleParityVerified,false);
 assert.equal(output.noProviderPayment,true);
 assert.equal(log.length,5);
 assert(log.every(x=>x.method==="GET"));
 const moved={deployments:[{
   ...deploy.deployments[0],id:"22222222-3333-4444-8555-666666666666",
   created_on:"2026-12-12T19:00:00Z"
 }]};
 await assert.rejects(
   runReadOnly(env,{fetcher:fakeFetch([],{version:liveVersion,moved})}),
   /SERVING_DEPLOYMENT_CHANGED_DURING_READ/
 );
});
test("read-only workflow never uploads/deploys, charges or performs a write",()=>{
 const w=fs.readFileSync(".github/workflows/frihands-gh2-live-serving-baseline.yml","utf8");
 assert.match(w,/ATTEST_FEC_GH2_SERVING_ROLLBACK_READONLY/);
 assert.match(w,/environment:\s*\n\s+name: paystack-live-verification/);
 assert.match(w,/frihands-gh2-live-serving-baseline.mjs/);
 assert.doesNotMatch(w,/versions upload|versions deploy|wrangler deploy|transaction\/initialize|curl -X POST|PAYSTACK_MODE=live|PAYSTACK_LIVE_APPROVED=true|--method POST/);
});
