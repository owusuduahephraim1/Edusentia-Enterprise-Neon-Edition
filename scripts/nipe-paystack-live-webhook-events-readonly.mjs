/**
 * Nipe Live Paystack webhook delivery evidence: GET ONLY, NO CHARGE.
 * Uses the official 2026 Webhook Events API. Never logs individual events,
 * customer details, references, signature values or provider response bodies.
 * A provider's delivery record alone does NOT prove the serving Cloudflare
 * Worker validated the correct Paystack-Signature with a matching secret.
 *
 * Official GET endpoints:
 *   /integration/webhooks/events?limit=20
 *   /integration/webhooks/events/{event_id}
 */
import {fileURLToPath} from "node:url";
import {appendFileSync} from "node:fs";

export const WEBHOOK="https://api.edusentia.com/api/billing/paystack/webhook";
const BASE="https://api.paystack.co";
const LIST="/integration/webhooks/events?limit=20";
const LIVE_KEY=/^sk_live_[A-Za-z0-9_-]{8,}$/;
const ID=/^[a-f0-9]{24}$/i;
function fail(code){throw Error("NIPE_PAYSTACK_EVENT_AUDIT_REFUSED:"+code);}
async function getJson({path,secret,fetcher}){
  if(path!==LIST&&!/^\/integration\/webhooks\/events\/[a-f0-9]{24}$/i.test(path))
    fail("UNAPPROVED_PROVIDER_GET_PATH");
  let response;
  try{
    response=await fetcher(BASE+path,{
      method:"GET",redirect:"error",
      headers:{Authorization:"Bearer "+secret,Accept:"application/json"},
      signal:AbortSignal.timeout(12000)
    });
  }catch{fail("PROVIDER_GET_FAILED");}
  if(response?.status===403)return {unavailable:true};
  if(response?.status!==200||response?.ok!==true)
    fail("PROVIDER_GET_HTTP_"+String(response?.status??"unknown"));
  let payload;
  try{payload=await response.json();}catch{fail("INVALID_JSON");}
  if(payload?.status!==true)fail("PROVIDER_RESPONSE_NOT_SUCCESS");
  return payload;
}
export function classifyLiveEventsList(payload){
  if(!payload||!Array.isArray(payload.data)||!payload.meta||
     typeof payload.meta!=="object")
    fail("INVALID_LIST_SHAPE");
  if(payload.data.length>20)fail("UNBOUNDED_EVENT_INVENTORY");
  const live=payload.data.filter(x=>x&&x.domain==="live");
  if(live.some(x=>!ID.test(String(x._id??""))||
     typeof x.event_name!=="string" ||
     !["Delivered","Pending","Failed"].includes(x.status)||
     !(x.webhook_url_code===null||typeof x.webhook_url_code==="string")))
    fail("INVALID_LIVE_EVENT_ITEM");
  const candidateIds=live.filter(x=>x.event_name==="ping"&&
     x.status==="Delivered").map(x=>x._id);
  const next=payload.meta.next;
  if(next!==null&&next!==undefined&&typeof next!=="string")
    fail("INVALID_EVENT_CURSOR");
  return Object.freeze({
    listed:payload.data.length,
    liveListed:live.length,
    hasMore:typeof next==="string"&&next.length>0,
    deliveredPingIds:candidateIds.slice(0,5),
    candidateOverflow:candidateIds.length>5
  });
}
export async function auditPaystackLiveWebhookEvents({
  secret,fetcher=fetch
}={}){
  if(!LIVE_KEY.test(String(secret??"")))
    fail("PROTECTED_LIVE_KEY_NOT_AVAILABLE");
  const response=await getJson({path:LIST,secret,fetcher});
  if(response.unavailable)return Object.freeze({
    result:"unavailable",getOnly:true,paymentInitialized:false,
    authenticDeliveryCertified:false,signatureVerifiedByWorker:false
  });
  const summary=classifyLiveEventsList(response);
  let matchingLegacyPingCount=0,matchingManagedPingCount=0,
      wrongTargetCount=0;
  for(const id of summary.deliveredPingIds){
    const detail=await getJson({
      path:"/integration/webhooks/events/"+id,secret,fetcher
    });
    if(detail.unavailable)fail("EVENT_DETAILS_NOT_AUTHORIZED");
    const event=detail.data;
    if(!event||event._id!==id||event.domain!=="live"||
       event.event_name!=="ping"||event.status!=="Delivered")
      fail("DELIVERED_PING_DETAIL_MISMATCH");
    const validCode=Number.isInteger(event.response_code)&&
      event.response_code>=200&&event.response_code<300;
    if(event.webhook_url!==WEBHOOK||!validCode){
      wrongTargetCount++;
    }else if(event.webhook_url_code===null){
      matchingLegacyPingCount++;
    }else if(typeof event.webhook_url_code==="string"&&
             /^WHK_[A-Za-z0-9_-]+$/i.test(event.webhook_url_code)){
      matchingManagedPingCount++;
    }else fail("PING_TARGET_IDENTITY_INVALID");
  }
  // Do not claim a complete absence if a pagination cursor exists.
  return Object.freeze({
    result:summary.liveListed===0&&!summary.hasMore?"no_live_events_listed":
      "events_listed",
    pageComplete:!summary.hasMore,
    examinedLiveEvents:summary.liveListed,
    matchingLegacyPingCount,
    matchingManagedPingCount,
    otherOrFailedPingCount:wrongTargetCount,
    candidateOverflow:summary.candidateOverflow,
    deliveryClaimRequiresServingWorkerLog:true,
    authenticDeliveryCertified:false,
    signatureVerifiedByWorker:false,
    checkoutEnabled:false,paymentInitialized:false,
    providerRequestsWereGetOnly:true
  });
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
 try{
  const r=await auditPaystackLiveWebhookEvents({
    secret:process.env.PAYSTACK_LIVE_PILOT_SECRET_KEY
  });
  console.log("Paystack Live webhook Event API: "+r.result);
  if(r.result!=="unavailable"){
    console.log("Live events on inspected page: "+r.examinedLiveEvents+
      (r.pageComplete?" (final page)":" (additional pages exist)"));
    console.log("Delivered ping candidates with correct URL and 2xx: legacy="+
      r.matchingLegacyPingCount+", managed="+r.matchingManagedPingCount);
  }
  console.log("Actual serving Worker signature verification: NOT CERTIFIED.");
  console.log("No payment, webhook resend, POST, Worker deployment or secret disclosure.");
  if(process.env.GITHUB_STEP_SUMMARY)
   appendFileSync(process.env.GITHUB_STEP_SUMMARY,
    "### Nipe Paystack Live webhook Events API: GET only\n"+
    "- Event history: **"+r.result+"**.\n"+
    "- Provider reporting a delivered ping to this exact URL: **"+
      ((r.matchingLegacyPingCount||0)+(r.matchingManagedPingCount||0))+" candidates**.\n"+
    "- Genuine Worker signature verification: **NOT CERTIFIED**.\n"+
    "- No POST/resend/checkout/payment/Cloudflare/Neon writes.\n");
 }catch(e){
   console.error(String(e.message||"NIPE_PAYSTACK_EVENT_AUDIT_REFUSED").slice(0,150));
   process.exitCode=1;
 }
}
