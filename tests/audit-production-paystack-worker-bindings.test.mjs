import test from "node:test";
import assert from "node:assert/strict";
import {auditDeployedPaystackBindings as audit} from "../scripts/audit-production-paystack-worker-bindings.mjs";
const accountId="a".repeat(32),token="synthetic-cloudflare-api-token-no-real-key";
const baseline=[
 {name:"BILLING_CHECKOUT_ENABLED",type:"plain_text",text:"false"},
 {name:"PAYSTACK_MODE",type:"plain_text",text:"disabled"},
 {name:"PAYSTACK_LIVE_APPROVED",type:"plain_text",text:"false"},
 {name:"PAYSTACK_WEBHOOK_SIGNING_MODE",type:"plain_text",text:"disabled"},
 {name:"PAYSTACK_SECRET_KEY",type:"secret_text"},
 {name:"OBJECTS",type:"r2_bucket",bucket_name:"edusentia-enterprise-neon"}
];
const mock=(bindings=baseline,status=200)=>{
 const calls=[];return {
  calls,
  fetcher:async(url,options)=>{
   calls.push({url,options});
   return {ok:status===200,status,json:async()=>({success:true,result:{bindings}})}
  }
 };
};
test("Only GET deployed Worker metadata, never read secret values",async()=>{
 const m=mock(),r=await audit({accountId,token,fetcher:m.fetcher});
 assert.equal(r.allPaymentSwitchesDisabled,true);
 assert.equal(r.merchantSecretBindingPresent,true);
 assert.equal(r.webhookSigningSecretBindingPresent,false);
 assert.equal(r.liveMerchantKeyModeVerified,false);
 assert.equal(r.checkoutActivationApproved,false);
 assert.equal(m.calls.length,1);
 assert.equal(m.calls[0].options.method,"GET");
 assert(m.calls[0].url.endsWith("/accounts/"+accountId+"/workers/scripts/edusentia-enterprise-neon-api/settings"));
 assert(!JSON.stringify(r).includes(token));
});
test("No merchant secret binding remains a blocked finding, not invented live readiness",async()=>{
 const m=mock(baseline.filter(x=>x.name!=="PAYSTACK_SECRET_KEY"));
 const r=await audit({accountId,token,fetcher:m.fetcher});
 assert.equal(r.merchantSecretBindingPresent,false);
});
test("Actual collection switches must be OFF, or audit fails closed",async()=>{
 for(const name of ["BILLING_CHECKOUT_ENABLED","PAYSTACK_MODE","PAYSTACK_LIVE_APPROVED","PAYSTACK_WEBHOOK_SIGNING_MODE"]){
  const m=mock(baseline.map(x=>x.name===name?{...x,text:"true"}:x));
  await assert.rejects(audit({accountId,token,fetcher:m.fetcher}),/not fully disabled/);
 }
});
test("Invalid identity, denial and duplicates never pass",async()=>{
 const m=mock();
 await assert.rejects(audit({accountId:"not-an-id",token,fetcher:m.fetcher}),/account identifier/);
 await assert.rejects(audit({accountId,token:"",fetcher:m.fetcher}),/token missing/);
 assert.equal(m.calls.length,0);
 const denied=mock(baseline,403);
 await assert.rejects(audit({accountId,token,fetcher:denied.fetcher}),/HTTP 403/);
 const dup=mock([...baseline,baseline[0]]);
 await assert.rejects(audit({accountId,token,fetcher:dup.fetcher}),/duplicated/);
});

test("Active diagnostic flag or nonempty expiry is rejected on serving Worker",async()=>{
 for(const binding of [
  {name:"PAYSTACK_WEBHOOK_DIAGNOSTIC_ENABLED",type:"plain_text",text:"true"},
  {name:"PAYSTACK_WEBHOOK_DIAGNOSTIC_ENABLED",type:"secret_text"},
  {name:"PAYSTACK_WEBHOOK_DIAGNOSTIC_EXPIRES_AT",type:"plain_text",text:"2026-12-11T01:00:00Z"}
 ]){
  const m=mock([...baseline,binding]);
  await assert.rejects(audit({accountId,token,fetcher:m.fetcher}),/diagnostic/i);
 }
 const h=mock([...baseline,
  {name:"PAYSTACK_WEBHOOK_DIAGNOSTIC_ENABLED",type:"plain_text",text:"false"},
  {name:"PAYSTACK_WEBHOOK_DIAGNOSTIC_EXPIRES_AT",type:"plain_text",text:""}]);
 assert.equal((await audit({accountId,token,fetcher:h.fetcher})).allPaymentSwitchesDisabled,true);
});
