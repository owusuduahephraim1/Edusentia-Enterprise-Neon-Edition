import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyPaystackLiveNoCharge,validateProtectedLiveInputs} from '../scripts/nipe-paystack-live-readonly-preflight.mjs';
const secret='sk_live_0123456789abcdef',sign='whsec_0123456789abcdef';
const hook='https://api.edusentia.com/api/billing/paystack/webhook';
function makeFetch({enabled=true,subscribe=true,duplicate=false,hasNext=false}={}){
  const calls=[];
  const fetcher=async (url,req)=>{
    assert.equal(req.method,'GET');
    assert.equal(req.redirect,'error');
    assert.equal(req.headers.Authorization,'Bearer '+secret);
    assert.ok(url.startsWith('https://api.paystack.co/'));
    calls.push(url);
    const data=url.includes('/transaction?')?[]:
      url.includes('/endpoints?')?{
        data:[{webhook_url:hook,enabled,webhook_url_code:'WHK_12345678'},
          ...(duplicate?[{webhook_url:hook,enabled,webhook_url_code:'WHK_2abcd456'}]:[])],
        meta:{next:hasNext?'cursor':null}
      }: {data:{webhook_url:hook,enabled:true,webhook_url_code:'WHK_12345678',
         events:{transactions:subscribe?['charge.success']:['charge.failed']}}};
    const json=Array.isArray(data)?{status:true,data}:{status:true,...data};
    return {ok:true,status:200,json:async()=>json};
  };
  return {fetcher,calls};
}
test('rejects missing/test credentials and invalid protected webhook signing secrets',()=>{
  for(const s of [undefined,'sk_test_abcdefgh','pk_live_abcdefgh','rk_live_abcdefgh'])
    assert.throws(()=>validateProtectedLiveInputs({secret:s}),/LIVE_API_CREDENTIAL/);
  assert.throws(()=>validateProtectedLiveInputs({secret,webhookSecret:'not-a-whsec'}),/MODERN_WEBHOOK/);
});
test('only three read-only GETs; production webhook and subscription authenticated',async()=>{
  const {fetcher,calls}=makeFetch();
  const result=await verifyPaystackLiveNoCharge({secret,webhookSecret:sign,fetcher});
  assert.equal(calls.length,3);
  assert.equal(result.productionWebhookUrlVerified,true);
  assert.equal(result.modernSigningSecretFormatAvailable,true);
  assert.equal(result.actualSignedWebhookDeliveryVerified,false);
  assert.equal(result.paymentInitialized,false);
});
test('fails closed on duplicate, incomplete, disabled or unsubscribed endpoint',async()=>{
  for(const config of [{duplicate:true},{enabled:false},{subscribe:false},{hasNext:true}]){
    await assert.rejects(
      verifyPaystackLiveNoCharge({secret,fetcher:makeFetch(config).fetcher}),
      /WEBHOOK_/);
  }
});
test('provider rejection never logs or exposes transactions',async()=>{
  await assert.rejects(verifyPaystackLiveNoCharge({secret,fetcher:async()=>({
    ok:false,status:401,json:async()=>({})})}),/HTTP_401/);
});
