// Nipe GH₵2 Paystack LIVE preflight: strict GET ONLY, no money movements.
// Legacy dashboard webhook URL can receive modern Paystack-Signature when a
// Live whsec_ signing secret exists. Dedicated multi-endpoint API is a pilot
// feature and is NOT required to use modern webhook signatures.
// Neither a configured dashboard URL nor a whsec_ format check can prove
// that an actual signed provider event reached the serving Cloudflare Worker.
import {fileURLToPath} from 'node:url';
import {appendFileSync} from 'node:fs';
const API='https://api.paystack.co';
const WEBHOOK='https://api.edusentia.com/api/billing/paystack/webhook';
const LIVE=/^sk_live_[A-Za-z0-9_-]{8,}$/;
const SIGN=/^whsec_[A-Za-z0-9_-]{8,}$/;
const CODE=/^WHK_[A-Za-z0-9_-]{4,128}$/i;
const okPaths=new Set([
 '/transaction?perPage=1',
 '/integration/webhooks/endpoints?limit=50'
]);
function refuse(code){throw Error('PAYSTACK_NO_CHARGE_PRECHECK_REFUSED: '+code);}
export function validateProtectedLiveInputs({secret,webhookSecret}={}){
 if(!LIVE.test(String(secret||'')))
   refuse('PROTECTED_LIVE_API_KEY_NOT_AVAILABLE');
 if(webhookSecret && (!SIGN.test(String(webhookSecret))||webhookSecret===secret))
   refuse('PROTECTED_SIGNING_SECRET_INVALID');
 return {liveApiKeyFormat:true,modernSigningSecretFormat:!!webhookSecret};
}
async function providerGet({path,secret,fetcher,allowPilot403=false}){
 if(!okPaths.has(path)&&!
   /^\/integration\/webhooks\/endpoints\/WHK_[A-Za-z0-9_-]{4,128}$/.test(path))
   refuse('UNAPPROVED_PROVIDER_API_PATH');
 let response;
 try{response=await fetcher(API+path,{
   method:'GET',redirect:'error',
   headers:{Authorization:'Bearer '+secret,Accept:'application/json'},
   signal:AbortSignal.timeout(15000)
 });}catch{refuse('PROVIDER_GET_CONNECTION_FAILED');}
 if(response?.status===403&&allowPilot403)return {pilotUnavailable:true};
 if(response?.status!==200||!response?.ok)
   refuse('PROVIDER_GET_HTTP_'+String(response?.status??'unknown'));
 let payload;
 try{payload=await response.json();}catch{refuse('PROVIDER_GET_RESPONSE_MALFORMED');}
 if(!payload||payload.status!==true)refuse('PROVIDER_GET_STATUS_UNEXPECTED');
 return payload;
}
export async function verifyPaystackLiveNoCharge({secret,webhookSecret,fetcher=fetch}={}){
 const keys=validateProtectedLiveInputs({secret,webhookSecret});
 // Authenticate one read-only Live provider endpoint. Never inspect individual
 // transactions, log customer records or request any payment initialization.
 const tx=await providerGet({path:'/transaction?perPage=1',secret,fetcher});
 if(!Array.isArray(tx.data))refuse('PROVIDER_LIVE_TRANSACTION_LIST_INVALID');
 // Endpoint management is PILOT ONLY: 403 and empty lists are permitted as
 // "unverified" diagnostics, never as authorization to charge a school.
 const list=await providerGet({
   path:'/integration/webhooks/endpoints?limit=50',secret,fetcher,
   allowPilot403:true
 });
 let modern='not_available_in_pilot';
 if(!list.pilotUnavailable){
   if(!Array.isArray(list.data))refuse('ENDPOINT_LIST_SHAPE_INVALID');
   if(list.meta?.next)refuse('ENDPOINT_LIST_INCOMPLETE');
   const matches=list.data.filter(e=>e&&e.webhook_url===WEBHOOK&&e.enabled===true);
   if(matches.length>1)refuse('DUPLICATE_ENABLED_PRODUCTION_ENDPOINTS');
   modern='not_registered';
   if(matches.length===1){
     const code=String(matches[0].webhook_url_code||'');
     if(!CODE.test(code))refuse('ENDPOINT_CODE_INVALID');
     const detail=await providerGet({
       path:'/integration/webhooks/endpoints/'+code,secret,fetcher
     });
     const e=detail.data;
     const group=e?.events;
     const events=Array.isArray(group)?group:
       group&&typeof group==='object'?
         Object.values(group).flatMap(v=>Array.isArray(v)?v:[]):[];
     if(!e||e.webhook_url!==WEBHOOK||e.enabled!==true||
        e.webhook_url_code!==code||!events.includes('charge.success'))
       refuse('ENDPOINT_CHARGE_SUCCESS_NOT_VERIFIED');
     modern='exact_enabled_endpoint_verified';
   }
 }
 return Object.freeze({
   liveApiAuthenticatedByGet:true,
   modernEndpointInventory:modern,
   legacyDashboardWebhookUrlIndependentlyVerified:false,
   // Paystack documentation permits legacy dashboard webhook URL to carry
   // modern signature. Only a delivered event and matching Worker can prove it.
   modernSignatureCanUseLegacyDashboardWebhook:true,
   modernSigningSecretFormatPresent:keys.modernSigningSecretFormat,
   servingWorkerSigningSecretMatchesMerchant:false,
   realPaystackSignedWebhookDeliveryVerified:false,
   merchantSettlementVerified:false,
   physicalSchoolRestoreCertified:false,
   liveCheckoutAuthorized:false,
   paymentInitialized:false
 });
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
 try{
   const result=await verifyPaystackLiveNoCharge({
     secret:process.env.PAYSTACK_LIVE_PILOT_SECRET_KEY,
     webhookSecret:process.env.PAYSTACK_LIVE_PILOT_WEBHOOK_SECRET
   });
   console.log('PASS: Live Paystack API credential authenticated using GET only.');
   console.log('MODERN ENDPOINT INVENTORY (pilot API only): '+result.modernEndpointInventory);
   console.log('Legacy dashboard webhook: NOT independently verified by this API check.');
   console.log(result.modernSigningSecretFormatPresent?
     'Modern whsec_ secret: format available, serving Worker identity NOT verified.':
     'Modern whsec_ secret: not verified.');
   console.log('NO-GO: genuine signed provider delivery, physical recovery, checkout and merchant settlement not approved.');
   if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,
     '### Nipe Live Paystack preflight, GET only\n'+
     '- Live API GET authentication: **PASS**.\n'+
     '- Separate pilot webhook endpoint inventory: **'+result.modernEndpointInventory+'**.\n'+
     '- A legacy dashboard webhook can receive modern signatures without a new endpoint (Paystack documented). Its current configuration: **NOT ATTESTED BY THIS SCRIPT**.\n'+
     '- Modern whsec_ format available: **'+(result.modernSigningSecretFormatPresent?'yes':'not verified')+'**.\n'+
     '- Deployed Worker key equivalence and actual Paystack signed delivery: **NOT VERIFIED**.\n'+
     '- Payment initialized: **NO**. Checkout enabled: **NO**. Production changes: **NONE**.\n');
 }catch(e){console.error(String(e?.message||'PAYSTACK_NO_CHARGE_PRECHECK_REFUSED: UNKNOWN').slice(0,160));process.exitCode=1;}
}
