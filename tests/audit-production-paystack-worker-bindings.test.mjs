import test from "node:test";
import assert from "node:assert/strict";
import {auditDeployedPaystackBindings as audit} from "../scripts/audit-production-paystack-worker-bindings.mjs";
const accountId="a".repeat(32),token="synthetic-cloudflare-api-token-no-real-key";
const worker="edusentia-enterprise-neon-api";
const pinned="80d5bb58-0f65-4818-8832-0a0c962b24ca";
const other="11111111-2222-4333-8444-555555555555";
const deployment="00000000-1111-4222-8333-444444444444";
const secrets=["DATABASE_URL","PROVISIONER_DATABASE_URL","SESSION_PEPPER",
 "RESEND_API_KEY","EMAIL_FROM","TURNSTILE_SECRET","PAYSTACK_SECRET_KEY",
 "PAYSTACK_WEBHOOK_SECRET"].map(name=>({name,type:"secret_text"}));
const plain={
 BILLING_CHECKOUT_ENABLED:"false",PAYSTACK_MODE:"disabled",
 PAYSTACK_LIVE_APPROVED:"false",PAYSTACK_LIVE_PILOT_SCOPE:"disabled",
 PAYSTACK_LIVE_PILOT_EXPIRES_AT:"",PAYSTACK_WEBHOOK_SIGNING_MODE:"disabled",
 SCHOOL_APPLICANT_LOGIN_ENABLED:"true",SCHOOL_ACCESS_GATE_ENABLED:"true",
 APPLICANT_SETUP_URL:"https://app.edusentia.com/applicant-setup.html",
 APP_ORIGIN:"https://app.edusentia.com",ADDITIONAL_APP_ORIGINS:""
};
const bindings=[
 ...Object.entries(plain).map(([name,text])=>({name,type:"plain_text",text})),
 ...secrets,{name:"OBJECTS",type:"r2_bucket",bucket_name:"edusentia-enterprise-neon"}
];
const deployments={deployments:[
 {id:deployment,created_on:"2026-12-12T21:09:00Z",
  versions:[{version_id:pinned,percentage:100}]},
 {id:"00000000-1111-4222-8333-555555555555",
  created_on:"2026-12-12T20:48:00Z",
  versions:[{version_id:other,percentage:100}]}
]};
function mock({
 active=deployments,activeAfter=active,version={id:pinned,bindings},
 secretList=secrets,
 inactiveSettings={bindings:[{name:"BILLING_CHECKOUT_ENABLED",type:"plain_text",text:"true"}]},
 status=200
}={}){
 const calls=[];
 let deploymentsCalled=0;
 return {
  calls,fetcher:async(url,options)=>{
   const path=new URL(url).pathname;
   calls.push({path,method:options.method,redirect:options.redirect});
   const isDeployments=path.endsWith("/deployments");
   let result=null;
   if(isDeployments)result=++deploymentsCalled===1?active:activeAfter;
   else if(path.endsWith("/versions/"+pinned))result=version;
   else if(path.endsWith("/secrets"))result=secretList;
   else if(path.endsWith("/settings"))result=inactiveSettings;
   else throw Error("UNEXPECTED_SYNTHETIC_ENDPOINT");
   return {ok:status===200,status,json:async()=>({success:true,result})};
  }
 };
}
test("Uses 100% serving deployment version, never inactive script /settings",async()=>{
 const m=mock();
 const r=await audit({accountId,token,fetcher:m.fetcher});
 assert.equal(r.allPaymentSwitchesDisabled,true);
 assert.equal(r.pinnedServingVersionVerified,true);
 assert.equal(r.versionId,pinned);
 assert.equal(r.servingTrafficPercentage,100);
 assert.equal(r.merchantSecretBindingPresent,true);
 assert.equal(r.webhookSigningSecretBindingPresent,true);
 assert.equal(r.liveMerchantKeyModeVerified,false);
 assert.equal(r.checkoutActivationApproved,false);
 assert.equal(r.readOnly,true);
 assert.equal(m.calls.length,4);
 assert(m.calls.every(x=>x.method==="GET"&&x.redirect==="error"));
 assert(m.calls.some(x=>x.path.endsWith("/versions/"+pinned)));
 assert(m.calls.every(x=>!x.path.endsWith("/settings")));
 assert(!JSON.stringify(r).includes(token));
});
test("Actual serving version payment controls may never be enabled",async()=>{
 for(const key of ["BILLING_CHECKOUT_ENABLED","PAYSTACK_MODE",
  "PAYSTACK_LIVE_APPROVED","PAYSTACK_WEBHOOK_SIGNING_MODE"]){
  const x=mock({version:{id:pinned,bindings:bindings.map(b=>
    b.name===key?{...b,text:"true"}:b)}});
  await assert.rejects(audit({accountId,token,fetcher:x.fetcher}),/UNEXPECTED_LIVE_BINDING/);
 }
});
test("Pinned serving version rejects an unexpected promoted payment Worker",async()=>{
 const active={deployments:[{id:deployment,created_on:"2026-12-12T21:09:00Z",
  versions:[{version_id:other,percentage:100}]}]};
 const x=mock({active});
 await assert.rejects(audit({accountId,token,fetcher:x.fetcher}),
  /SERVING_VERSION_DIFFERS_FROM_PINNED_PAYMENT_OFF_BASELINE/);
 assert.equal(x.calls.length,1);
});
test("Split deployment, missing records and ambiguous newest timestamps fail closed",async()=>{
 const bads=[
 {deployments:[]},
 {deployments:[{id:deployment,created_on:"2026-12-12T21:09:00Z",
  versions:[{version_id:pinned,percentage:50},{version_id:other,percentage:50}]}]},
 {deployments:[{id:deployment,created_on:"2026-12-12T21:09:00Z",
  versions:[{version_id:pinned,percentage:99}]}]},
 {deployments:[...deployments.deployments,
  {id:"22222222-1111-4222-8333-444444444444",
   created_on:"2026-12-12T21:09:00Z",versions:[{version_id:other,percentage:100}]}]}
 ];
 for(const active of bads)
  await assert.rejects(audit({accountId,token,fetcher:mock({active}).fetcher}));
});
test("Source verification and complete secret inventory are mandatory",async()=>{
 await assert.rejects(audit({accountId,token,
  fetcher:mock({version:{id:other,bindings}}).fetcher}),/VERSION_CONTENT_IDENTITY_MISMATCH/);
 await assert.rejects(audit({accountId,token,
  fetcher:mock({secretList:secrets.filter(s=>s.name!=="TURNSTILE_SECRET")}).fetcher}),
  /PROTECTED_BINDING_MISSING_TURNSTILE_SECRET/);
 await assert.rejects(audit({accountId,token,
  fetcher:mock({version:{id:pinned,bindings:[...bindings,bindings[0]]}}).fetcher}),
  /AMBIGUOUS_VERSION_BINDINGS/);
});
test("Concurrent promotion to another version or same-version redeployment is rejected",async()=>{
 for(const activeAfter of [
  {deployments:[{id:deployment,created_on:"2026-12-12T21:09:00Z",
    versions:[{version_id:other,percentage:100}]}]},
  {deployments:[{id:"22222222-1111-4222-8333-444444444444",
    created_on:"2026-12-12T21:11:00Z",versions:[{version_id:pinned,percentage:100}]}]}
 ])await assert.rejects(audit({accountId,token,
  fetcher:mock({activeAfter}).fetcher}),/DEPLOYMENT_MOVED_DURING_READ/);
});
test("Access errors, invalid tokens and wrong account never pass",async()=>{
 const m=mock();
 await assert.rejects(audit({accountId:"invalid",token,fetcher:m.fetcher}),/ACCOUNT_IDENTIFIER_INVALID/);
 await assert.rejects(audit({accountId,token:"",fetcher:m.fetcher}),/API_TOKEN_MISSING/);
 assert.equal(m.calls.length,0);
 await assert.rejects(audit({accountId,token,fetcher:mock({status:403}).fetcher}),
  /CLOUDFLARE_GET_HTTP_403/);
});
test("Live diagnostic flags and QA controls cannot be mistaken for safe baseline",async()=>{
 const modified=[
  {name:"PAYSTACK_WEBHOOK_DIAGNOSTIC_ENABLED",type:"plain_text",text:"true"},
  {name:"PAYSTACK_WEBHOOK_DIAGNOSTIC_EXPIRES_AT",type:"plain_text",
   text:"2026-12-12T21:00:00Z"},
  {name:"TURNSTILE_TEST_MODE",type:"plain_text",text:"true"}
 ];
 for(const b of modified)
  await assert.rejects(audit({accountId,token,
    fetcher:mock({version:{id:pinned,bindings:[...bindings,b]}}).fetcher}));
});
