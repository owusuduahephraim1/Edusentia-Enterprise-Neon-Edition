import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyPaystackLiveNoCharge,validateProtectedLiveInputs} from '../scripts/nipe-paystack-live-readonly-preflight.mjs';
const secret='sk_live_0123456789abcde',whsec='whsec_9876543210abcdef';
const url='https://api.edusentia.com/api/billing/paystack/webhook';
function fakeProvider({pilot=false,list=[],next=null,detail=null,txStatus=200}={}){
 const calls=[];
 const fetcher=async(path,init)=>{
   assert.equal(init.method,'GET');assert.equal(init.redirect,'error');
   assert.equal(init.headers.Authorization,'Bearer '+secret);
   assert.ok(path.startsWith('https://api.paystack.co/'));
   calls.push(path);
   if(path.includes('/transaction?'))return {status:txStatus,ok:txStatus===200,
     json:async()=>({status:true,data:[{private_payer_info:'must never log'}]})};
   if(path.includes('/endpoints?'))return pilot?
     {status:403,ok:false}:
     {status:200,ok:true,json:async()=>({status:true,data:list,meta:{next}})};
   if(path.includes('/endpoints/'))return {status:200,ok:true,json:async()=>({
     status:true,data:detail})};
   throw Error('Unexpected provider call');
 };
 return {fetcher,calls};
}
test('credentials are Live-only and distinct; rejects sk_test and invalid whsec',()=>{
 for(const k of ['',undefined,'sk_test_0123456789ab','rk_live_0123456789ab'])
   assert.throws(()=>validateProtectedLiveInputs({secret:k}),/PROTECTED_LIVE_API_KEY/);
 assert.throws(()=>validateProtectedLiveInputs({secret,webhookSecret:'bad'}),/SIGNING_SECRET_INVALID/);
});
test('legacy-only empty modern endpoint list is not a merchant readiness false negative',async()=>{
 const {fetcher,calls}=fakeProvider();
 const res=await verifyPaystackLiveNoCharge({secret,webhookSecret:whsec,fetcher});
 assert.equal(calls.length,2);
 assert.equal(res.liveApiAuthenticatedByGet,true);
 assert.equal(res.modernEndpointInventory,'not_registered');
 assert.equal(res.modernSignatureCanUseLegacyDashboardWebhook,true);
 assert.equal(res.legacyDashboardWebhookUrlIndependentlyVerified,false);
 assert.equal(res.realPaystackSignedWebhookDeliveryVerified,false);
 assert.equal(res.liveCheckoutAuthorized,false);
 assert.equal(res.paymentInitialized,false);
});
test('pilot-API 403 is not the same as Live merchant authentication failure',async()=>{
 const {fetcher,calls}=fakeProvider({pilot:true});
 const result=await verifyPaystackLiveNoCharge({secret,webhookSecret:whsec,fetcher});
 assert.equal(calls.length,2);
 assert.equal(result.modernEndpointInventory,'not_available_in_pilot');
 assert.equal(result.realPaystackSignedWebhookDeliveryVerified,false);
});
test('verified modern endpoint uses third GET, but cannot certify real delivery',async()=>{
 const id='WHK_12345678';
 const {fetcher,calls}=fakeProvider({
   list:[{webhook_url:url,enabled:true,webhook_url_code:id}],
   detail:{webhook_url:url,enabled:true,webhook_url_code:id,
     events:{transactions:['charge.success','charge.failed']}}
 });
 const r=await verifyPaystackLiveNoCharge({secret,webhookSecret:whsec,fetcher});
 assert.equal(calls.length,3);
 assert.equal(r.modernEndpointInventory,'exact_enabled_endpoint_verified');
 assert.equal(r.realPaystackSignedWebhookDeliveryVerified,false);
});
test('rejects duplicate modern endpoints, incomplete list, and wrong event subscription',async()=>{
 const row={webhook_url:url,enabled:true,webhook_url_code:'WHK_12345678'};
 for(const options of [
   {list:[row,{...row,webhook_url_code:'WHK_abcdefgh'}]},
   {list:[],next:'cursor'},
   {list:[row],detail:{webhook_url:url,enabled:true,webhook_url_code:row.webhook_url_code,
     events:{transactions:['charge.failed']}}}
 ]){
   await assert.rejects(verifyPaystackLiveNoCharge({
     secret,webhookSecret:whsec,fetcher:fakeProvider(options).fetcher
   }),/PRECHECK_REFUSED:/);
 }
});
test('rejects incorrect or failed provider authentication without response leakage',async()=>{
 await assert.rejects(verifyPaystackLiveNoCharge({
   secret,fetcher:fakeProvider({txStatus:401}).fetcher
 }),/PROVIDER_GET_HTTP_401/);
});
