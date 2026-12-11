import test from "node:test";
import assert from "node:assert/strict";
import {
  WEBHOOK,classifyLiveEventsList,auditPaystackLiveWebhookEvents
} from "../scripts/nipe-paystack-live-webhook-events-readonly.mjs";

const secret="sk_live_synthetic_readonly_no_charge_012345678";
const eventId="665f1c2a9d1e4b0012a3c4d5";
function fake({status=200,list=[],next=null,details={}}={}){
 const calls=[];
 const fetcher=async(url,opts)=>{
   assert.equal(opts.method,"GET");
   assert.equal(opts.redirect,"error");
   assert.equal(opts.headers.Authorization,"Bearer "+secret);
   assert.ok(url.startsWith("https://api.paystack.co/integration/webhooks/events"));
   assert.ok(opts.signal);
   calls.push(url);
   if(status!==200)return {status,ok:false};
   if(url.endsWith("?limit=20"))return {status:200,ok:true,json:async()=>({
     status:true,data:list,meta:{next,previous:null,perPage:20}})};
   const id=url.split("/").at(-1);
   return {status:200,ok:true,json:async()=>({status:true,data:details[id]})};
 };
 return {fetcher,calls};
}
const livePing=(id=eventId)=>({
 _id:id,domain:"live",category:"transactions",event_name:"ping",
 webhook_url_code:null,status:"Delivered",response_code:200,trial_count:1
});
const detail=(extra={})=>({
 ...livePing(),webhook_url:WEBHOOK,
 event_payload:{event:"ping",data:{private_customer:"MUST_NOT_LOG"}},
 merchant_response_body:{private:"MUST_NOT_LOG"},
 ...extra
});
test("empty provider history is a truthful no-events result, not a signed delivery",async()=>{
 const h=fake(),r=await auditPaystackLiveWebhookEvents({secret,fetcher:h.fetcher});
 assert.equal(r.result,"no_live_events_listed");
 assert.equal(r.authenticDeliveryCertified,false);
 assert.equal(r.signatureVerifiedByWorker,false);
 assert.equal(r.paymentInitialized,false);
 assert.equal(h.calls.length,1);
});
test("provider Delivered ping for exact legacy URL counts as candidate, not cryptographic proof",async()=>{
 const h=fake({list:[livePing()],details:{[eventId]:detail()}});
 const r=await auditPaystackLiveWebhookEvents({secret,fetcher:h.fetcher});
 assert.equal(r.matchingLegacyPingCount,1);
 assert.equal(r.matchingManagedPingCount,0);
 assert.equal(r.authenticDeliveryCertified,false);
 assert.equal(r.signatureVerifiedByWorker,false);
 assert.equal(h.calls.length,2);
 assert.ok(h.calls.every(x=>!x.includes("resend")));
 assert.doesNotMatch(JSON.stringify(r),/private_customer|MUST_NOT_LOG|sk_live_/);
});
test("matched registered endpoint also requires independently checked Worker log",async()=>{
 const h=fake({list:[livePing()],details:{
  [eventId]:detail({webhook_url_code:"WHK_1a2b3c4d"})
 }});
 const r=await auditPaystackLiveWebhookEvents({secret,fetcher:h.fetcher});
 assert.equal(r.matchingManagedPingCount,1);
 assert.equal(r.authenticDeliveryCertified,false);
});
test("wrong URL, non-2xx code and ambiguous target cannot pass",async()=>{
 for(const changed of [
  {webhook_url:"https://other.example.com/hooks"},
  {response_code:503},
  {response_code:null}
 ]){
  const h=fake({list:[livePing()],details:{[eventId]:detail(changed)}});
  const r=await auditPaystackLiveWebhookEvents({secret,fetcher:h.fetcher});
  assert.equal(r.matchingLegacyPingCount,0);
  assert.equal(r.otherOrFailedPingCount,1);
 }
 const h=fake({list:[livePing()],details:{[eventId]:detail({webhook_url_code:23})}});
 await assert.rejects(
  auditPaystackLiveWebhookEvents({secret,fetcher:h.fetcher}),
  /PING_TARGET_IDENTITY_INVALID/);
});
test("never fetches payment event details or resends a payment",async()=>{
 const h=fake({list:[
  {...livePing(),event_name:"charge.success",status:"Delivered"},
  {...livePing("665f1c2a9d1e4b0012a3c4d6"),event_name:"transfer.success",status:"Failed"}
 ]});
 const r=await auditPaystackLiveWebhookEvents({secret,fetcher:h.fetcher});
 assert.equal(r.matchingLegacyPingCount,0);
 assert.equal(h.calls.length,1);
 assert.equal(r.paymentInitialized,false);
});
test("when another event page exists, never declares absence of all Live events",async()=>{
 const h=fake({list:[],next:"opaque_cursor"});
 const r=await auditPaystackLiveWebhookEvents({secret,fetcher:h.fetcher});
 assert.equal(r.pageComplete,false);
 assert.equal(r.result,"events_listed");
});
test("pilot 403 is reported as unavailable, never empty",async()=>{
 const h=fake({status:403});
 const r=await auditPaystackLiveWebhookEvents({secret,fetcher:h.fetcher});
 assert.equal(r.result,"unavailable");
 assert.equal(r.authenticDeliveryCertified,false);
});
test("invalid credentials, event IDs, payload and mismatched details reject",async()=>{
 await assert.rejects(auditPaystackLiveWebhookEvents({
  secret:"sk_test_should_not_be_allowed",fetcher:fake().fetcher
 }),/PROTECTED_LIVE_KEY_NOT_AVAILABLE/);
 assert.throws(()=>classifyLiveEventsList({data:[],meta:{next:42}}),/INVALID_EVENT_CURSOR/);
 assert.throws(()=>classifyLiveEventsList({data:[{...livePing(),_id:"not_an_id"}],meta:{next:null}}),/INVALID_LIVE_EVENT_ITEM/);
 assert.throws(()=>classifyLiveEventsList({data:[],meta:null}),/INVALID_LIST_SHAPE/);
 const h=fake({list:[livePing()],details:{[eventId]:detail({domain:"test"})}});
 await assert.rejects(auditPaystackLiveWebhookEvents({
  secret,fetcher:h.fetcher
 }),/DELIVERED_PING_DETAIL_MISMATCH/);
});
test("network and HTTP errors are fail-closed without exposing keys",async()=>{
 const calls=[];
 const rejecter=async(url,opts)=>{calls.push({url,method:opts.method});throw Error("sk_live_secret_must_not_leak");};
 await assert.rejects(auditPaystackLiveWebhookEvents({
  secret,fetcher:rejecter
 }),/PROVIDER_GET_FAILED/);
 assert.equal(calls.length,1);
 const h=fake({status:429});
 await assert.rejects(auditPaystackLiveWebhookEvents({
  secret,fetcher:h.fetcher
 }),/PROVIDER_GET_HTTP_429/);
});
