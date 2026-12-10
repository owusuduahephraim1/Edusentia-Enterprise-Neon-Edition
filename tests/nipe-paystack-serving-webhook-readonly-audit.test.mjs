import test from "node:test";
import assert from "node:assert/strict";
import {auditServingWebhook,LIVE_ROUTE,FROZEN_VERSION} from "../scripts/nipe-paystack-serving-webhook-readonly-audit.mjs";
const token="synthetic-no-real-secret-token",accountId="a".repeat(32);
function harness({
 methodCode=405,errorCode="method_not_allowed",
 activeVersionId=FROZEN_VERSION,checkoutDisabled=true,
 whsecBinding=true,traffic=100,broken=false
}={}){
 const calls=[];
 const bindingAudit=async ({token:passed})=>{
  assert.equal(passed,token);
  return {allPaymentSwitchesDisabled:checkoutDisabled,
   webhookSigningSecretBindingPresent:whsecBinding,worker:"edusentia-enterprise-neon-api"};
 };
 const deploymentAudit=async({accountId:passed})=>{
  assert.equal(passed,accountId);
  return {activeVersionId,activeTrafficPercentage:traffic,stagedVersionNotDeployed:true};
 };
 const fetcher=async(url,opts)=>{
  calls.push({url,opts});
  if(broken)throw Error("synthetic network error with secret should not leak");
  return {status:methodCode,json:async()=>({error:{code:errorCode}})};
 };
 return {calls,bindingAudit,deploymentAudit,fetcher};
}
async function run(h){
 return auditServingWebhook({token,accountId,...h});
}
test("attests exact 405 webhook GET and 100-percent frozen Worker with disabled checkout",async()=>{
 const h=harness(),x=await run(h);
 assert.equal(x.activeVersionId,FROZEN_VERSION);
 assert.equal(x.webhookSecretBindingPresent,true);
 assert.equal(x.realPaystackSignedDeliveryVerified,false);
 assert.equal(x.webhookVersionWithSignedPingDeployed,false);
 assert.equal(x.noDatabaseRead,true);
 assert.equal(h.calls.length,1);
 assert.equal(h.calls[0].url,LIVE_ROUTE);
 assert.equal(h.calls[0].opts.method,"GET");
 assert.equal(h.calls[0].opts.redirect,"error");
 assert.equal(h.calls[0].opts.headers.Accept,"application/json");
 assert.equal(JSON.stringify(x).includes(token),false);
});
test("rejects moved traffic, unknown version, enabled payment controls, or absent binding BEFORE route call",async()=>{
 for(const options of [{activeVersionId:"123"},{traffic:99},
  {checkoutDisabled:false},{whsecBinding:false}]){
  const h=harness(options);
  await assert.rejects(run(h),/NIPE_WEBHOOK_AUDIT_/);
  assert.equal(h.calls.length,0);
 }
});
test("only exact webhook handler 405 + error-code passes",async()=>{
 for(const options of [{methodCode:200},{methodCode:301},{methodCode:403},
  {methodCode:404},{methodCode:503},{errorCode:"not_found"}]){
   const h=harness(options);
   await assert.rejects(run(h),/NIPE_WEBHOOK_AUDIT_/);
   assert.equal(h.calls.length,1);
 }
});
test("network errors reveal no secret and never retry with POST",async()=>{
 const h=harness({broken:true});
 await assert.rejects(run(h),/NIPE_WEBHOOK_AUDIT_PUBLIC_GET_UNREACHABLE/);
 assert.equal(h.calls.length,1);
 assert.equal(h.calls[0].opts.method,"GET");
});
