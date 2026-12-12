// No-charge, owner-protected Live Paystack evidence for the existing FEC26 purchase.
// All provider requests are GET. Never print transaction IDs, payer details,
// account numbers, secrets, event bodies, or merchant responses.
import {fileURLToPath} from "node:url";
import {ownerConnection,runPsql} from "./global-paid-license-invariant-gate.mjs";
import {PRODUCTION_SQL,verifyProductionResult} from "./public-ghs-commercial-readiness.mjs";
import {scheduleFromOwnerInputs} from "./public-ghs-price-schedule.mjs";
import {auditDeployedPaystackBindings} from "./audit-production-paystack-worker-bindings.mjs";
const PREFIX="PUBLIC_GHS_EVIDENCE_";
const FEC="58778ba5-2de6-4c03-83ac-53eff96e2f8a";
const WEBHOOK="https://api.edusentia.com/api/billing/paystack/webhook";
const REF=/^EDS-[a-f0-9-]{36}$/i;
const INT=/^[1-9][0-9]{0,19}$/;
const LIVE=/^sk_live_[A-Za-z0-9_-]{8,}$/;
const AUTHORIZE="AUTHORIZE_PUBLIC_GHS_NO_CHARGE_PROVIDER_EVIDENCE";
function stop(value){throw Error(PREFIX+value);}
export const TX_SQL=[
 "select jsonb_build_object(",
 "'reference',o.reference,'providerId',o.provider_transaction_id,",
 "'amount',o.amount_minor,'currency',o.currency,'status',o.status,",
 "'verified',o.verified_at is not null,'tenantCount',",
 "(select count(*) from platform.billing_orders where tenant_id='"+FEC+"'::uuid)",
 ")::text from platform.billing_orders o where o.tenant_id='"+FEC+"'::uuid",
 "order by o.created_at desc limit 1"
].join(" ");
export function validateScope(env){
 if(env.GITHUB_REPOSITORY!=="owusuduahephraim1/Edusentia-Enterprise-Neon-Edition"||
    env.GITHUB_ACTOR!=="owusuduahephraim1"||
    env.GITHUB_TRIGGERING_ACTOR!==env.GITHUB_ACTOR||
    env.GITHUB_REF!=="refs/heads/main"||
    !(env.GITHUB_EVENT_NAME==="workflow_dispatch"&&
      [AUTHORIZE,"AUTHORIZE_PERMANENT_PUBLIC_GHS_LIVE_RELEASE"].includes(env.PUBLIC_GHS_ACTION))&&
    !(env.GITHUB_EVENT_NAME==="push"&&env.PUBLIC_GHS_ACTION===AUTHORIZE))
   stop("OWNER_MAIN_PROTECTION_REQUIRED");
 if(!LIVE.test(String(env.PAYSTACK_LIVE_PILOT_SECRET_KEY||"")))
   stop("LIVE_PROVIDER_CREDENTIAL_REQUIRED");
 if(!/^whsec_[A-Za-z0-9_-]{8,}$/.test(String(env.PAYSTACK_LIVE_PILOT_WEBHOOK_SECRET||"")))
   stop("WEBHOOK_SECRET_REQUIRED");
 return true;
}
export function validateOrder(order){
 if(!order||!REF.test(String(order.reference||""))||
    !INT.test(String(order.providerId||""))||
    order.amount!==200||order.currency!=="GHS"||
    order.status!=="active"||order.verified!==true||
    Number(order.tenantCount)!==1)stop("FEC_VERIFIED_ORDER_CHANGED");
 return order;
}
export function confirmTransaction(order,record){
 if(record?.domain!=="live"||record?.status!=="success"||
    String(record.reference)!==order.reference||
    String(record.id)!==String(order.providerId)||
    Number(record.amount)!==200||
    String(record.currency).toUpperCase()!=="GHS")
   stop("PROVIDER_PAYMENT_DOES_NOT_MATCH_FEC_ORDER");
 return true;
}
export function confirmWebhook(order,event){
 if(event?.domain!=="live"||event?.event_name!=="charge.success"||
    String(event.category_row_id)!==String(order.providerId)||
    event.status!=="Delivered"||
    !(Number(event.response_code)>=200&&Number(event.response_code)<300)||
    event.webhook_url!==WEBHOOK||
    event.event_payload?.event!=="charge.success"||
    String(event.event_payload?.data?.reference)!==String(order.reference))
   stop("LIVE_PROVIDER_WEBHOOK_DELIVERY_UNVERIFIED");
 return true;
}
function permittedPath(path){
 return /^\/transaction\/verify\/EDS-[a-f0-9-]{36}$/i.test(path)||
   /^\/integration\/webhooks\/events\/lookup\?reference=[1-9][0-9]{0,19}$/.test(path)||
   /^\/integration\/webhooks\/events\/[a-f0-9]{20,40}$/i.test(path)||
   /^\/settlement\?perPage=50&from=2026-12-11T00%3A00%3A00.000Z$/.test(path)||
   /^\/settlement\/[1-9][0-9]{0,19}\/transactions\?perPage=100&page=[1-4]$/.test(path);
}
export async function paystackGet(path,secret,fetcher=fetch){
 if(!permittedPath(path)||!LIVE.test(String(secret||"")))stop("GET_SCOPE_DENIED");
 let response;
 try{
   response=await fetcher("https://api.paystack.co"+path,{
     method:"GET",redirect:"error",signal:AbortSignal.timeout(15000),
     headers:{authorization:"Bearer "+secret,accept:"application/json",
      "user-agent":"Edusentia-Protected-Live-ReadOnly-Evidence"}
   });
 }catch{stop("PROVIDER_READ_UNAVAILABLE");}
 if(response?.status!==200)stop("PROVIDER_READ_HTTP_"+String(response?.status||"unknown"));
 const body=await response.json().catch(()=>null);
 if(body?.status!==true)stop("PROVIDER_READ_INVALID");
 return body;
}
export async function checkProviderEvidence(order,secret,get=paystackGet){
 validateOrder(order);
 const verify=await get("/transaction/verify/"+order.reference,secret);
 confirmTransaction(order,verify.data);
 const lookup=await get("/integration/webhooks/events/lookup?reference="+order.providerId,secret);
 const eventId=String(lookup.data?._id||"");
 if(!/^[a-f0-9]{20,40}$/i.test(eventId))stop("WEBHOOK_EVENT_LOOKUP_MISSING");
 const detail=await get("/integration/webhooks/events/"+eventId,secret);
 confirmWebhook(order,detail.data);
 const settlements=await get("/settlement?perPage=50&from=2026-12-11T00%3A00%3A00.000Z",secret);
 if(!Array.isArray(settlements.data)||settlements.meta?.pageCount>1)
   stop("SETTLEMENT_INVENTORY_INCOMPLETE");
 let outcome="pending";
 let seen=0;
 for(const s of settlements.data){
   if(!INT.test(String(s?.id||""))||s?.domain!=="live"||s?.currency!=="GHS")
     continue;
   let page=1;
   do{
     const txs=await get("/settlement/"+s.id+"/transactions?perPage=100&page="+page,secret);
     if(!Array.isArray(txs.data))stop("SETTLEMENT_TRANSACTIONS_INVALID");
     for(const t of txs.data){
       if(String(t.reference)===order.reference){
         if(String(t.id)!==String(order.providerId)||Number(t.amount)!==200||
           t.currency!=="GHS"||t.status!=="success")stop("SETTLEMENT_TRANSACTION_MISMATCH");
         seen++;
         outcome=s.status==="success"?"provider_settled":"provider_pending";
       }
     }
     if(seen>1)stop("DUPLICATE_SETTLEMENT_MATCH");
     if(Number(txs.meta?.pageCount||1)>4)stop("SETTLEMENT_TRANSACTIONS_PAGE_CAP");
     const last=Number(txs.meta?.pageCount||1);
     if(!Number.isSafeInteger(last)||last<1)stop("SETTLEMENT_PAGE_METADATA_INVALID");
     if(page>=last)break;
     page++;
   }while(page<=4);
   // Payment can be awaiting payout within Paystack: absence is explicitly
   // recorded as pending. Do not infer settlement from the paid receipt.
 }
 return {payment:true,webhookDelivered:true,settlement:outcome,
   bankDepositIndependentlyVerified:false};
}
export async function runOwnerReadOnly(env=process.env,{query=runPsql,get=paystackGet,
  workerAudit=auditDeployedPaystackBindings}={}){
 validateScope(env);
 const connection=ownerConnection({...env,OWNER_DATABASE_URL:env.OWNER_DATABASE_URL});
 const sqlEnv={...connection,PGOPTIONS:"-c default_transaction_read_only=on"};
 let control,order;
 try{
   control=JSON.parse(query(["-c",PRODUCTION_SQL],sqlEnv));
   order=JSON.parse(query(["-c",TX_SQL],sqlEnv));
 }catch{stop("PRODUCTION_MASTER_READ_FAILED");}
 const prices=scheduleFromOwnerInputs(env);
 const digest=verifyProductionResult(control,prices);
 validateOrder(order);
 const audit=await workerAudit({token:env.CLOUDFLARE_API_TOKEN,
  accountId:env.CLOUDFLARE_ACCOUNT_ID});
 if(!audit.allPaymentSwitchesDisabled||audit.productionMode!=="disabled")
   stop("PAYMENT_OFF_BASELINE_NOT_VERIFIED");
 const provider=await checkProviderEvidence(order,env.PAYSTACK_LIVE_PILOT_SECRET_KEY,get);
 if(env.PUBLIC_GHS_ACTION==="AUTHORIZE_PERMANENT_PUBLIC_GHS_LIVE_RELEASE"&&
    provider.settlement!=="provider_settled")
   stop("PROVIDER_PAYOUT_UNRECONCILED");
 return {ok:true,digest,provider};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
 try{
  const r=await runOwnerReadOnly();
  console.log("PUBLIC_GHS_PROVIDER_EVIDENCE_VERIFIED");
  console.log("Six owner-approved prices SHA256: "+r.digest);
  console.log("One existing FEC live payment and Paystack-origin charge.success 2xx delivery: PASS");
  console.log("Provider settlement status: "+r.provider.settlement);
  console.log("Bank statement not independently verified by Paystack APIs.");
  console.log("No transaction initialized; no Paystack POST; no Neon/Cloudflare write.");
  if(process.env.GITHUB_STEP_SUMMARY){
   const {appendFileSync}=await import("node:fs");
   appendFileSync(process.env.GITHUB_STEP_SUMMARY,
    "### Live commercial evidence, GET ONLY\n"+
    "- FEC26 payment/reference/provider ID and live domain: **PASS**\n"+
    "- Genuine provider-origin charge.success to exact production Worker, 2xx: **PASS**\n"+
    "- Provider settlement status: **"+r.provider.settlement+"**\n"+
    "- Bank deposit independently attested: **NO** (requires bank evidence)\n"+
    "- Approved six tariff digest: \`"+r.digest+"\`\n"+
    "- No charge, live configuration change, tenant or billing ledger write.\n");
  }
 }catch(e){console.error("::error::"+String(e?.message||"READ_FAILED").slice(0,130));process.exitCode=1;}
}