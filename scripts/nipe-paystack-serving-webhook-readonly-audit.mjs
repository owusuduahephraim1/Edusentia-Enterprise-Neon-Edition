/**
 * Read-only Paystack SERVING webhook route/Worker attestation.
 * Cloudflare API GET 100%-serving version metadata, then anonymous GET to the
 * exact production webhook path. No POST, no Paystack API and no DB reads.
 */
import {fileURLToPath} from "node:url";
import {appendFileSync} from "node:fs";
import {auditDeployedPaystackBindings} from "./audit-production-paystack-worker-bindings.mjs";
export const LIVE_ROUTE="https://api.edusentia.com/api/billing/paystack/webhook";
// Original payment-disabled Worker restored by the completed Frihands closure.
export const FROZEN_VERSION="80d5bb58-0f65-4818-8832-0a0c962b24ca";
export async function auditServingWebhook({
 accountId,token,fetcher=fetch,
 bindingAudit=auditDeployedPaystackBindings
}={}){
 const args={accountId,token,fetcher};
 // Read-only Cloudflare binding metadata; secret values never returned.
 const bindings=await bindingAudit(args);
 if(bindings?.allPaymentSwitchesDisabled!==true)
  throw Error("NIPE_WEBHOOK_AUDIT_PAYMENTS_NOT_DISABLED");
 if(bindings.webhookSigningSecretBindingPresent!==true)
  throw Error("NIPE_WEBHOOK_AUDIT_WHSEC_BINDING_MISSING");
 // The shared metadata audit already compares deployment timestamps, requires
 // exact 100% traffic, pins the restored payment-OFF version, checks every
 // payment/secret/R2 binding and re-reads deployment identity for drift.
 if(bindings.versionId!==FROZEN_VERSION||
    bindings.pinnedServingVersionVerified!==true||
    bindings.servingTrafficPercentage!==100||bindings.readOnly!==true)
   throw Error("NIPE_WEBHOOK_AUDIT_SERVING_VERSION_CHANGED");
 // GET cannot carry a charge, signature or webhook JSON event.
 // Require the handler's exact method refusal, not a generic 404/403.
 let res;
 try{res=await fetcher(LIVE_ROUTE,{method:"GET",
   headers:{Accept:"application/json"},redirect:"error",
   signal:AbortSignal.timeout(12000)
 });}catch{throw Error("NIPE_WEBHOOK_AUDIT_PUBLIC_GET_UNREACHABLE");}
 if(res?.status!==405)
  throw Error("NIPE_WEBHOOK_AUDIT_UNEXPECTED_ROUTE_HTTP_"+String(res?.status??"unknown"));
 let obj;
 try{obj=await res.json();}catch{
  throw Error("NIPE_WEBHOOK_AUDIT_METHOD_RESPONSE_NOT_JSON");
 }
 if(obj?.error?.code!=="method_not_allowed")
  throw Error("NIPE_WEBHOOK_AUDIT_ROUTE_NOT_CERTIFIED");
 return Object.freeze({
  worker:bindings.worker,route:LIVE_ROUTE,
  activeVersionId:bindings.versionId,
  servingTrafficPercent:100,
  activeDiagnosticDisabled:true,checkoutDisabled:true,
  livePaymentsDisabled:true,
  webhookSecretBindingPresent:true,
  liveKeyModeVerified:false,
  legacyDashboardUrlIndependentFromThisProbe:true,
  realPaystackSignedDeliveryVerified:false,
  webhookVersionWithSignedPingDeployed:false,
  noCharge:true,noPayloadSent:true,noPostRequests:true,
  noDatabaseRead:true,noWorkerWrite:true
 });
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
 try{
  const x=await auditServingWebhook({
    accountId:process.env.CLOUDFLARE_ACCOUNT_ID,
    token:process.env.CLOUDFLARE_API_TOKEN
  });
  console.log("PASS: Live serving webhook URL answered GET with 405 method_not_allowed.");
  console.log("Serving Worker version: "+x.activeVersionId+" (100% traffic).");
  console.log("Collection and diagnostic controls: OFF; signing-secret binding present.");
  console.log("Provider-origin signed delivery: NOT VERIFIED. No POST/charge/deployment.");
  if(process.env.GITHUB_STEP_SUMMARY)
   appendFileSync(process.env.GITHUB_STEP_SUMMARY,
    "### Nipe Paystack live webhook: serving route only (NO CHARGE)\n"+
    "- Public GET returned HTTP 405 with exact method_not_allowed: **PASS**.\n"+
    "- 100% serving Worker frozen version: \`"+x.activeVersionId+"\`.\n"+
    "- Checkout, Paystack collection and diagnostic: **OFF**.\n"+
    "- Paystack secret binding name present; value/equality not readable.\n"+
    "- Actual signed Paystack event: **NOT VERIFIED**. No POST or payment made.\n");
 }catch(e){
  console.error("::error::Nipe serving webhook read-only attestation refused: "+
   String(e?.message||"UNVERIFIED").slice(0,120));
  process.exitCode=1;
 }
}
