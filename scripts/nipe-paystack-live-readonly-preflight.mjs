// Strictly NO-CHARGE Paystack LIVE integration preflight.
// Every provider operation is GET. Never log transactions, payers, key values,
// webhook signing secrets, webhook codes or complete provider response bodies.
import {fileURLToPath} from 'node:url';
import {appendFileSync} from 'node:fs';
const API='https://api.paystack.co';
const WEBHOOK='https://api.edusentia.com/api/billing/paystack/webhook';
const KEY=/^sk_live_[A-Za-z0-9_-]{8,}$/;
const SIGN=/^whsec_[A-Za-z0-9_-]{8,}$/;
const CODE=/^WHK_[A-Za-z0-9_-]{4,128}$/i;
function blocked(msg){throw Error('PAYSTACK_LIVE_NO_CHARGE_BLOCKED: '+msg);}
export function validateProtectedLiveInputs({secret,webhookSecret}={}){
  if(!KEY.test(String(secret||'')))blocked('LIVE_API_CREDENTIAL_NOT_AVAILABLE_IN_PROTECTED_ENV');
  if(webhookSecret&&(!SIGN.test(String(webhookSecret))||webhookSecret===secret))
    blocked('MODERN_WEBHOOK_SIGNING_SECRET_INVALID');
  return {liveSecretFormat:true,modernSigningSecretFormat:!!webhookSecret};
}
function checkUrl(path){
  if(!['/transaction?perPage=1','/integration/webhooks/endpoints?limit=50'].includes(path)
     && !/^\/integration\/webhooks\/endpoints\/WHK_[A-Za-z0-9_-]{4,128}$/.test(path))
    blocked('UNAPPROVED_PROVIDER_RESOURCE');
  return API+path;
}
async function providerGet({path,secret,fetcher}){
  let response;
  try{response=await fetcher(checkUrl(path),{
    method:'GET',redirect:'error',
    headers:{Authorization:'Bearer '+secret,Accept:'application/json'},
    signal:AbortSignal.timeout(20000)
  });}catch{blocked('LIVE_API_READ_NETWORK_OR_AUTH_FAILURE');}
  if(!response?.ok)blocked('LIVE_PROVIDER_REJECTED_READ_ONLY_GET_HTTP_'+String(response?.status||'unknown'));
  const json=await response.json().catch(()=>null);
  if(json?.status!==true)blocked('LIVE_PROVIDER_READ_RESPONSE_INVALID');
  return json;
}
export async function verifyPaystackLiveNoCharge({secret,webhookSecret,fetcher=fetch}={}){
  const keys=validateProtectedLiveInputs({secret,webhookSecret});
  const tx=await providerGet({path:'/transaction?perPage=1',secret,fetcher});
  if(!Array.isArray(tx.data))blocked('LIVE_TRANSACTION_LIST_SHAPE_INVALID');
  // Do not read, summarize, log or persist any customer transaction record.
  const endpoints=await providerGet({
    path:'/integration/webhooks/endpoints?limit=50',secret,fetcher
  });
  if(!Array.isArray(endpoints.data))blocked('WEBHOOK_ENDPOINT_LIST_SHAPE_INVALID');
  if(endpoints?.meta?.next)blocked('WEBHOOK_ENDPOINT_LIST_NOT_EXHAUSTIVE');
  const matches=endpoints.data.filter(e=>e&&e.webhook_url===WEBHOOK&&e.enabled===true);
  if(matches.length!==1)blocked('EXACT_ENABLED_PRODUCTION_WEBHOOK_NOT_UNIQUE');
  const webhookCode=String(matches[0].webhook_url_code||'');
  if(!CODE.test(webhookCode))blocked('WEBHOOK_ENDPOINT_CODE_FORMAT_INVALID');
  const detail=await providerGet({
    path:'/integration/webhooks/endpoints/'+webhookCode,secret,fetcher
  });
  const e=detail.data;
  const groups=e?.events;
  const events=Array.isArray(groups)?groups:
    groups&&typeof groups==='object'?Object.values(groups).flatMap(x=>Array.isArray(x)?x:[]):[];
  if(!e||e.webhook_url!==WEBHOOK||e.enabled!==true||
     e.webhook_url_code!==webhookCode||!events.includes('charge.success'))
    blocked('LIVE_WEBHOOK_CHARGE_SUCCESS_SUBSCRIPTION_NOT_VERIFIED');
  return Object.freeze({
    liveSecretApiAuthenticated:true,
    productionWebhookUrlVerified:true,
    chargeSuccessSubscriptionVerified:true,
    modernSigningSecretFormatAvailable:keys.modernSigningSecretFormat,
    installedWorkerSecretIdentityVerified:false,
    actualSignedWebhookDeliveryVerified:false,
    merchantSettlementVerified:false,
    checkoutActivated:false,
    paymentInitialized:false
  });
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  try{
    const result=await verifyPaystackLiveNoCharge({
      secret:process.env.PAYSTACK_LIVE_PILOT_SECRET_KEY,
      webhookSecret:process.env.PAYSTACK_LIVE_PILOT_WEBHOOK_SECRET
    });
    console.log('PASS: Protected LIVE sk_live_ credential authenticated using GET only.');
    console.log('PASS: One enabled exact production webhook URL with charge.success subscription.');
    console.log(result.modernSigningSecretFormatAvailable?
      'FORMAT ONLY: A modern whsec_ signing secret is available in this protected job.':
      'MISSING: Independent protected whsec_ signing-secret format not verified.');
    console.log('NO-GO: Worker secret identity, real signed webhook delivery, settlement and payment unverified.');
    if(process.env.GITHUB_STEP_SUMMARY)
      appendFileSync(process.env.GITHUB_STEP_SUMMARY,
        '### Paystack LIVE merchant GET-only preflight\n'+
        '- LIVE key mode and GET authentication: **PASS**.\n'+
        '- Exactly one enabled expected endpoint with charge.success subscription: **PASS**.\n'+
        '- Protected modern signing-secret format present: **'+(result.modernSigningSecretFormatAvailable?'yes (format only)':'not verified')+'**.\n'+
        '- Installed Worker key identity, real signed delivery, merchant settlement: **NOT VERIFIED**.\n'+
        '- No payment, POST, webhook ping, customer details, Neon write, Worker deployment or activation.\n');
  }catch(e){
    console.error(String(e?.message||'PAYSTACK_LIVE_NO_CHARGE_BLOCKED: UNKNOWN').slice(0,175));
    process.exitCode=1;
  }
}
