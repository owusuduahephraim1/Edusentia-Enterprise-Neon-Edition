// Synthetic only. A runtime network attempt would be an error.
import test from "node:test";
import assert from "node:assert/strict";
import {checkProviderEvidence,confirmWebhook,confirmTransaction,
  validateOrder,paystackGet,validateScope,authorizeVerifiedPaymentBeforePayout} from "../scripts/public-ghs-provider-evidence.mjs";
const order={
 reference:"EDS-11111111-2222-4333-8444-555555555555",
 providerId:"1234567890",amount:200,currency:"GHS",status:"active",
 verified:true,tenantCount:1
};
const live={
 domain:"live",status:"success",reference:order.reference,
 id:1234567890,amount:200,currency:"GHS"
};
const event={
 _id:"665f1c2a9d1e4b0012a3c4d5",domain:"live",event_name:"charge.success",
 category_row_id:1234567890,status:"Delivered",response_code:200,
 webhook_url:"https://api.edusentia.com/api/billing/paystack/webhook",
 event_payload:{event:"charge.success",data:{reference:order.reference}}
};
const SETTLEMENT="/settlement?perPage=50&from=2026-12-11T00%3A00%3A00.000Z";
function fakeGet(status="success",webhook=event){
 const calls=[];
 const get=async(path,secret)=>{
  assert.equal(secret,"sk_live_synthetic");
  calls.push(path);
  if(path==="/transaction/verify/"+order.reference)return {data:live,status:true};
  if(path==="/integration/webhooks/events/lookup?reference="+order.providerId)
   return {status:true,data:{_id:event._id}};
  if(path==="/integration/webhooks/events/"+event._id)
   return {status:true,data:webhook};
  if(path===SETTLEMENT)return {status:true,data:[{
    id:777,domain:"live",currency:"GHS",status
   }],meta:{pageCount:1}};
  if(path==="/settlement/777/transactions?perPage=100&page=1")
   return {status:true,data:[{reference:order.reference,id:1234567890,
    amount:200,currency:"GHS",status:"success"}],meta:{pageCount:1}};
  throw Error("Synthetic request outside safe GET allowlist: "+path);
 };
 return {get,calls};
}
test("Match the exact immutable FEC paid order",()=>{
 assert.equal(validateOrder(order).providerId,order.providerId);
 for(const patch of [{amount:201},{status:"refunded"},{tenantCount:2},
   {verified:false},{providerId:"INVALID"}])
   assert.throws(()=>validateOrder({...order,...patch}),/FEC_VERIFIED_ORDER_CHANGED/);
});
test("Verify Paystack Live transaction against FEC amount, reference and ID",()=>{
 assert.equal(confirmTransaction(order,live),true);
 for(const patch of [{domain:"test"},{status:"refunded"},{amount:201},
  {currency:"USD"},{id:1234567889},{reference:"OTHER"}])
  assert.throws(()=>confirmTransaction(order,{...live,...patch}),/PROVIDER_PAYMENT_DOES_NOT_MATCH/);
});
test("Require genuine provider event delivered to correct production Worker",()=>{
 assert.equal(confirmWebhook(order,event),true);
 for(const patch of [{domain:"test"},{event_name:"ping"},{status:"Failed"},
  {response_code:401},{webhook_url:"https://attacker.test/hook"},
  {event_payload:{event:"charge.success",data:{reference:"ANOTHER"}}},
  {category_row_id:1234567889}])
  assert.throws(()=>confirmWebhook(order,{...event,...patch}),/WEBHOOK_DELIVERY_UNVERIFIED/);
});
test("GET-only audit confirms delivered webhook and successful provider settlement",async()=>{
 const {get,calls}=fakeGet();
 const result=await checkProviderEvidence(order,"sk_live_synthetic",get);
 assert.deepEqual(result,{payment:true,webhookDelivered:true,
  settlement:"provider_settled",bankDepositIndependentlyVerified:false});
 assert.equal(calls.length,5);
 assert.ok(calls.every(x=>x.startsWith("/")));
});
test("Pending merchant payout does not masquerade as completed settlement",async()=>{
 const {get}=fakeGet("pending");
 const result=await checkProviderEvidence(order,"sk_live_synthetic",get);
 assert.equal(result.settlement,"provider_pending");
 assert.equal(result.bankDepositIndependentlyVerified,false);
});
test("Ghana bank payout minimum does not convert a verified GHS2 payment into a failure",async()=>{
 const ready={PUBLIC_GHS_ACTION:"AUTHORIZE_PERMANENT_PUBLIC_GHS_LIVE_RELEASE",
  PUBLIC_GHS_PAYOUT_ACKNOWLEDGED:"true"};
 for(const status of ["provider_pending","not_yet_batched"]){
  const accepted=authorizeVerifiedPaymentBeforePayout(ready,{
   payment:true,webhookDelivered:true,settlement:status});
  assert.equal(accepted.ok,true);
  assert.equal(accepted.financeRelease,true);
  assert.equal(accepted.unreconciledMerchantPayout,true);
  assert.equal(accepted.bankDepositCertified,false);
 }
 for(const patch of [
  {PUBLIC_GHS_PAYOUT_ACKNOWLEDGED:"false"},
  {PUBLIC_GHS_PAYOUT_ACKNOWLEDGED:undefined}
 ])assert.throws(()=>authorizeVerifiedPaymentBeforePayout({...ready,...patch},{
  payment:true,webhookDelivered:true,settlement:"provider_pending"
 }),/EXPLICIT_PENDING_PAYOUT_ACKNOWLEDGMENT_REQUIRED/);
 for(const patch of [
  {payment:false},{webhookDelivered:false},
  {settlement:"provider_failed"},{settlement:"unverified"},
  {settlement:undefined}
 ])assert.throws(()=>authorizeVerifiedPaymentBeforePayout(ready,{
  payment:true,webhookDelivered:true,settlement:"provider_pending",...patch
 }),/PUBLIC_GHS_EVIDENCE_/);
 const paid=authorizeVerifiedPaymentBeforePayout(ready,{
  payment:true,webhookDelivered:true,settlement:"provider_settled"});
 assert.equal(paid.unreconciledMerchantPayout,false);
});
test("A failed payout is reported honestly and cannot authorize a production release",async()=>{
 const {get}=fakeGet("failed");
 const result=await checkProviderEvidence(order,"sk_live_synthetic",get);
 assert.equal(result.settlement,"provider_failed");
 assert.throws(()=>authorizeVerifiedPaymentBeforePayout({
  PUBLIC_GHS_ACTION:"AUTHORIZE_PERMANENT_PUBLIC_GHS_LIVE_RELEASE",
  PUBLIC_GHS_PAYOUT_ACKNOWLEDGED:"true"
 },result),/PROVIDER_PAYOUT_FAILURE_OR_UNKNOWN_STATUS/);
});
test("Missing or failed Paystack-origin webhook fails the entire readiness gate",async()=>{
 const {get}=fakeGet("success",{...event,status:"Failed",response_code:500});
 await assert.rejects(checkProviderEvidence(order,"sk_live_synthetic",get),
   /WEBHOOK_DELIVERY_UNVERIFIED/);
});
test("Provider HTTP access only permits bounded GETs with protected live key",async()=>{
 const fetcher=async(url,options)=>{
  assert.equal(options.method,"GET");assert.equal(options.redirect,"error");
  assert.equal(new URL(url).hostname,"api.paystack.co");
  return {status:200,json:async()=>({status:true,data:[]})};
 };
 assert.equal((await paystackGet(SETTLEMENT,"sk_live_synthetic",fetcher)).status,true);
 for(const invalid of ["/transaction/initialize","/refund",
  "/integration/webhooks/events/resend-matching",
  "/settlement/3/transactions?perPage=100&page=6"])
  await assert.rejects(paystackGet(invalid,"sk_live_synthetic",fetcher),/GET_SCOPE_DENIED/);
});
test("Protected provider evidence refuses unapproved actor and non-main release",()=>{
 const good={GITHUB_REPOSITORY:"owusuduahephraim1/Edusentia-Enterprise-Neon-Edition",
  GITHUB_ACTOR:"owusuduahephraim1",GITHUB_TRIGGERING_ACTOR:"owusuduahephraim1",
  GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/main",
  PUBLIC_GHS_ACTION:"AUTHORIZE_PUBLIC_GHS_NO_CHARGE_PROVIDER_EVIDENCE",
  PAYSTACK_LIVE_PILOT_SECRET_KEY:"sk_live_synthetic",
  PAYSTACK_LIVE_PILOT_WEBHOOK_SECRET:"whsec_synthetic"};
 assert.equal(validateScope(good),true);
 assert.equal(validateScope({...good,GITHUB_EVENT_NAME:"push"}),true);
 assert.throws(()=>validateScope({...good,GITHUB_EVENT_NAME:"push",PUBLIC_GHS_ACTION:"AUTHORIZE_PERMANENT_PUBLIC_GHS_LIVE_RELEASE"}),/PUBLIC_GHS_EVIDENCE_/);
 for(const patch of [{GITHUB_REF:"refs/heads/other"},
  {GITHUB_ACTOR:"another"},{GITHUB_EVENT_NAME:"pull_request"},
  {PAYSTACK_LIVE_PILOT_SECRET_KEY:"sk_test_mock"}])
  assert.throws(()=>validateScope({...good,...patch}),/PUBLIC_GHS_EVIDENCE_/);
});
