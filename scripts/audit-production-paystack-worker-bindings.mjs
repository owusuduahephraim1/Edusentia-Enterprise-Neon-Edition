// Read-only Cloudflare audit of the *currently serving* Worker version.
// IMPORTANT: /workers/scripts/<name>/settings can describe the most recently
// uploaded inactive version and must NOT be treated as the active 100% Worker.
// Read deployments -> 100% version -> version-bound bindings and secret names;
// recheck deployment identity to detect concurrent promotion. No PUT/POST,
// Paystack calls, secret values, customer data, or production writes.
import {fileURLToPath} from "node:url";
import {attestMetadata} from "./frihands-gh2-live-serving-baseline.mjs";
const BASE="https://api.cloudflare.com/client/v4";
const WORKER="edusentia-enterprise-neon-api";
const PINNED_PAYMENT_OFF_VERSION="80d5bb58-0f65-4818-8832-0a0c962b24ca";
const UUID=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
function fail(msg){throw Error("SERVING_PAYMENT_OFF_AUDIT_"+msg);}
function serving(history){
 const a=Array.isArray(history)?history:history?.deployments;
 if(!Array.isArray(a)||a.length===0)fail("DEPLOYMENTS_MISSING");
 const timestamps=a.map(v=>Date.parse(v?.created_on));
 if(timestamps.some(n=>!Number.isFinite(n)))fail("DEPLOYMENT_TIME_UNTRUSTED");
 const mostRecent=Math.max(...timestamps);
 const latest=a.filter((_,i)=>timestamps[i]===mostRecent);
 if(latest.length!==1||!UUID.test(String(latest[0]?.id||"")))
   fail("LATEST_DEPLOYMENT_AMBIGUOUS");
 const versions=latest[0]?.versions;
 if(!Array.isArray(versions)||versions.length!==1||
    !UUID.test(String(versions[0]?.version_id||""))||
    Number(versions[0]?.percentage)!==100)
   fail("NOT_EXACTLY_ONE_HUNDRED_PERCENT_SERVING");
 return {versionId:versions[0].version_id,deploymentId:latest[0].id};
}
export async function auditDeployedPaystackBindings({
  token,accountId,fetcher=fetch,
  expectedVersion=PINNED_PAYMENT_OFF_VERSION
}={}){
 if(!/^[a-f\d]{32}$/i.test(String(accountId||"")))
   fail("ACCOUNT_IDENTIFIER_INVALID");
 if(typeof token!=="string"||token.length<20)fail("API_TOKEN_MISSING");
 if(!UUID.test(String(expectedVersion||"")))fail("PINNED_VERSION_INVALID");
 const get=async path=>{
   let res;
   try{res=await fetcher(BASE+"/accounts/"+accountId+path,{
     method:"GET",redirect:"error",signal:AbortSignal.timeout(15000),
     headers:{Authorization:"Bearer "+token,Accept:"application/json"}
   });}catch{fail("CLOUDFLARE_GET_UNAVAILABLE");}
   if(res?.status!==200||res?.ok!==true)
     fail("CLOUDFLARE_GET_HTTP_"+String(res?.status??"unknown"));
   const payload=await res.json().catch(()=>null);
   if(payload?.success!==true||payload.result==null)
     fail("CLOUDFLARE_PAYLOAD_INVALID");
   return payload.result;
 };
 const deploymentPath="/workers/scripts/"+WORKER+"/deployments";
 const first=await get(deploymentPath);
 const current=serving(first);
 if(current.versionId!==expectedVersion)
   fail("SERVING_VERSION_DIFFERS_FROM_PINNED_PAYMENT_OFF_BASELINE");
 const [version,secrets]=await Promise.all([
   get("/workers/workers/"+WORKER+"/versions/"+current.versionId),
   get("/workers/scripts/"+WORKER+"/secrets")
 ]);
 if(version?.id!==current.versionId)
   fail("VERSION_CONTENT_IDENTITY_MISMATCH");
 // Reuse the previously certified FEC baseline guards, including R2, Turnstile,
 // applicant access restrictions and protected secret inventory.
 const attested=attestMetadata(first,version,secrets);
 if(attested.versionId!==current.versionId||!attested.paymentDisabled)
   fail("VERSION_PAYMENT_OFF_ATTESTATION_FAILED");
 // Old baseline attestation accepts absent diagnostics; explicitly reject
 // an orphan expiry even if the diagnostic switch is absent/false.
 const byName=new Map(version.bindings.map(b=>[b.name,b]));
 const diagnostic=byName.get("PAYSTACK_WEBHOOK_DIAGNOSTIC_ENABLED");
 if(diagnostic&&(diagnostic.type!=="plain_text"||diagnostic.text!=="false"))
   fail("ACTIVE_DIAGNOSTIC_UNSAFE");
 const expiry=byName.get("PAYSTACK_WEBHOOK_DIAGNOSTIC_EXPIRES_AT");
 if(expiry&&(expiry.type!=="plain_text"||expiry.text!==""))
   fail("STALE_DIAGNOSTIC_EXPIRY_UNSAFE");
 if(byName.has("PAYSTACK_COMMERCIAL_PRICE_SHA256"))
   fail("UNEXPECTED_PUBLIC_COMMERCE_PRICE_PIN_ON_PAYMENT_OFF_BASELINE");
 const second=serving(await get(deploymentPath));
 if(second.versionId!==current.versionId||second.deploymentId!==current.deploymentId)
   fail("DEPLOYMENT_MOVED_DURING_READ");
 const bindingNames=new Set(version.bindings.map(x=>x?.name));
 return Object.freeze({
   worker:WORKER,versionId:current.versionId,deploymentId:current.deploymentId,
   productionMode:"disabled",allPaymentSwitchesDisabled:true,
   merchantSecretBindingPresent:bindingNames.has("PAYSTACK_SECRET_KEY"),
   webhookSigningSecretBindingPresent:bindingNames.has("PAYSTACK_WEBHOOK_SECRET"),
   liveMerchantKeyModeVerified:false,webhookDestinationVerified:false,
   checkoutActivationApproved:false,pinnedServingVersionVerified:true,
   servingTrafficPercentage:100,readOnly:true
 });
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
 try{
   const report=await auditDeployedPaystackBindings({
     token:process.env.CLOUDFLARE_API_TOKEN,
     accountId:process.env.CLOUDFLARE_ACCOUNT_ID
   });
   console.log("SERVING_WORKER_PAYMENT_OFF_BASELINE_VERIFIED");
   console.log("100% serving version: "+report.versionId);
   console.log("Billing and diagnostic flags disabled; protected secret inventory verified.");
   console.log("Provider webhook delivery, bank settlement and live key values not certified here.");
   console.log("No Cloudflare, Neon, Paystack or GitHub secret writes.");
 }catch(e){
   console.error("::error::"+String(e?.message||"SERVING_PAYMENT_OFF_UNVERIFIED").slice(0,160));
   process.exitCode=1;
 }
}
