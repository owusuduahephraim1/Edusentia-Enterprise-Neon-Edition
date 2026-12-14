// SAFE READ-ONLY audit. Determine exactly what Cloudflare Worker is serving
// before preparing an owner-approved payment release. No POST, CLI deploy,
// database access, Paystack transaction, webhook probe POST, or secret values.
import {fileURLToPath} from "node:url";
import {appendFileSync} from "node:fs";
import {assertServingDeployment} from "./nis-sba-serving-deployment.mjs";
import {HASH as OWNER_APPROVED_GHS_PRICE_SHA} from "./public-ghs-candidate-metadata.mjs";
const API="https://api.cloudflare.com/client/v4";
const WORKER="edusentia-enterprise-neon-api";
const OWNER="owusuduahephraim1";
const REPO="owusuduahephraim1/Edusentia-Enterprise-Neon-Edition";
const ACTION="ATTEST_FEC_GH2_SERVING_ROLLBACK_READONLY";
const UUID=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
function deny(code){throw Error("FEC_SERVING_READONLY_"+code);}
export function ownerReadOnlyScope(env){
 if(env.GITHUB_REPOSITORY!==REPO||env.GITHUB_ACTOR!==OWNER||
    env.GITHUB_TRIGGERING_ACTOR!==env.GITHUB_ACTOR||
    env.GITHUB_REF!=="refs/heads/main"||
    env.GITHUB_EVENT_NAME!=="workflow_dispatch"||
    env.FEC_ROLLBACK_AUDIT_ACTION!==ACTION)deny("OWNER_MAIN_SCOPE_REQUIRED");
 if(!/^[a-f0-9]{32}$/i.test(String(env.CLOUDFLARE_ACCOUNT_ID||""))||
    String(env.CLOUDFLARE_API_TOKEN||"").length<20)
   deny("PROTECTED_CLOUDFLARE_READ_CREDENTIALS_MISSING");
 return true;
}
function latestServingDeployment(history){
 const deployments=Array.isArray(history)?history:history?.deployments;
 if(!Array.isArray(deployments)||!deployments.length)deny("NO_DEPLOYMENTS");
 const times=deployments.map(v=>Date.parse(v?.created_on));
 if(times.some(x=>!Number.isFinite(x)))deny("UNTRUSTED_DEPLOYMENT_TIMESTAMPS");
 const newest=Math.max(...times);
 const current=deployments.filter((x,i)=>times[i]===newest);
 if(current.length!==1||!UUID.test(String(current[0].id||"")))
   deny("AMBIGUOUS_ACTIVE_DEPLOYMENT");
 const versions=current[0].versions;
 if(!Array.isArray(versions)||versions.length!==1||
    !UUID.test(String(versions[0].version_id||""))||
    Number(versions[0].percentage)!==100)deny("SPLIT_OR_UNPINNED_TRAFFIC");
 assertServingDeployment(history,versions[0].version_id);
 return Object.freeze({versionId:versions[0].version_id,
   deploymentId:current[0].id,percentage:100});
}
export function attestMetadata(deployments,version,secrets){
 const current=latestServingDeployment(deployments);
 if(version?.id!==current.versionId||!Array.isArray(version?.bindings))
   deny("ACTIVE_VERSION_METADATA_MISMATCH");
 const byName=new Map();
 for(const x of version.bindings){
  if(!x?.name||!x?.type||byName.has(x.name))deny("AMBIGUOUS_VERSION_BINDINGS");
  byName.set(x.name,x);
 }
 const secretNames=new Set();
 if(!Array.isArray(secrets))deny("NO_PROTECTED_SECRET_INVENTORY");
 for(const x of secrets){
  if(typeof x?.name!=="string"||secretNames.has(x.name))deny("BAD_SECRET_INVENTORY");
  if(x.type!=="secret_text")deny("BAD_SECRET_TYPE");
  secretNames.add(x.name);
 }
 const plain=(name)=>{
   const binding=byName.get(name);
   return binding?.type==="plain_text"?binding.text:undefined;
 };
 // This audit was initially designed for the FEC payment-OFF pilot. The
 // permanently released public GHS Worker now has live checkout enabled:
 // recognise BOTH exact approved configurations, never a mixture of flags.
 // Verification of an observed live binding profile is NOT a code-release
 // authorization and does not substitute for DB/provider post-release checks.
 const checkout=plain("BILLING_CHECKOUT_ENABLED");
 const profile=checkout==="false"?"payment-disabled":
   checkout==="true"?"public-live":null;
 if(!profile)deny("UNRECOGNIZED_PAYMENT_PROFILE");
 const shared={
   SCHOOL_APPLICANT_LOGIN_ENABLED:"true",
   SCHOOL_ACCESS_GATE_ENABLED:"true",
   APPLICANT_SETUP_URL:"https://app.edusentia.com/applicant-setup.html",
   PAYSTACK_LIVE_PILOT_SCOPE:"disabled",
   PAYSTACK_LIVE_PILOT_EXPIRES_AT:""
 };
 const disabled={
   BILLING_CHECKOUT_ENABLED:"false",
   PAYSTACK_MODE:"disabled",
   PAYSTACK_LIVE_APPROVED:"false",
   PAYSTACK_WEBHOOK_SIGNING_MODE:"disabled"
 };
 const live={
   BILLING_CHECKOUT_ENABLED:"true",
   PAYSTACK_MODE:"live",
   PAYSTACK_LIVE_APPROVED:"true",
   PAYSTACK_WEBHOOK_SIGNING_MODE:"modern",
   PAYSTACK_COMMERCIAL_RELEASE:"public-ghs-v1",
   PAYSTACK_COMMERCIAL_PILOT_ACCEPTED:"true",
   PAYSTACK_COMMERCIAL_PRICE_SHA256:OWNER_APPROVED_GHS_PRICE_SHA,
   PAYSTACK_WEBHOOK_DIAGNOSTIC_ENABLED:"false",
   PAYSTACK_WEBHOOK_DIAGNOSTIC_EXPIRES_AT:""
 };
 for(const [name,value] of Object.entries({
   ...shared,...(profile==="public-live"?live:disabled)
 })){
   if(plain(name)!==value)deny("UNEXPECTED_LIVE_BINDING_"+name);
 }
 if(plain("PAYSTACK_WEBHOOK_DIAGNOSTIC_ENABLED")==="true"||
    (byName.has("PAYSTACK_WEBHOOK_DIAGNOSTIC_EXPIRES_AT")&&
     plain("PAYSTACK_WEBHOOK_DIAGNOSTIC_EXPIRES_AT")!==""))
   deny("UNEXPECTED_WEBHOOK_DIAGNOSTIC");
 const forbidden=[
   "PAYSTACK_COMMERCIAL_TENANT","TURNSTILE_TEST_MODE",
   "APPLICANT_QA_REGISTRATION_SECRET","PAYSTACK_QA_TEST_CHECKOUT_EXPIRES_AT",
   ...(profile==="payment-disabled"?[
     "PAYSTACK_COMMERCIAL_RELEASE","PAYSTACK_COMMERCIAL_PILOT_ACCEPTED",
     "PAYSTACK_COMMERCIAL_PRICE_SHA256"
   ]:[])
 ];
 for(const name of forbidden){
   if(byName.has(name)||secretNames.has(name))
     deny("UNEXPECTED_PRODUCTION_OVERRIDE_"+name);
 }
 for(const needed of ["DATABASE_URL","PROVISIONER_DATABASE_URL",
   "SESSION_PEPPER","RESEND_API_KEY","EMAIL_FROM","TURNSTILE_SECRET",
   "PAYSTACK_SECRET_KEY","PAYSTACK_WEBHOOK_SECRET"]){
   if(!secretNames.has(needed)||byName.get(needed)?.type!=="secret_text")
     deny("PROTECTED_BINDING_MISSING_"+needed);
 }
 const object=byName.get("OBJECTS");
 if(object?.type!=="r2_bucket"||object.bucket_name!=="edusentia-enterprise-neon")
   deny("R2_IDENTITY_DRIFT");
 const origins=[plain("APP_ORIGIN"),...(plain("ADDITIONAL_APP_ORIGINS")||"").split(",")].filter(Boolean);
 if(!origins.some(v=>{try{return new URL(v).origin==="https://app.edusentia.com";}catch{return false;}}))
   deny("APP_ORIGIN_MISMATCH");
 // All of these are public identities/statuses. NEVER output a binding object.
 return Object.freeze({...current,worker:WORKER,
   profile,applicantLoginEnabled:true,schoolAccessGateEnabled:true,
   paymentDisabled:profile==="payment-disabled",
   observedLiveCheckout:profile==="public-live",
   approvedPriceBindingPinned:profile==="public-live",
   r2Unchanged:true,protectedSecretsPresent:true,
   webhookDestinationVerified:false,
   providerOriginSignedDeliveryVerified:false,
   sourceBundleParityVerified:false,
   liveSourceVersionAuthorized:false,
   productionReleaseApproved:false});
}
export async function runReadOnly(env=process.env,{fetcher=fetch}={}){
 ownerReadOnlyScope(env);
 const get=async path=>{
   let r;
   try{r=await fetcher(API+"/accounts/"+env.CLOUDFLARE_ACCOUNT_ID+path,{
       method:"GET",redirect:"error",
       headers:{Authorization:"Bearer "+env.CLOUDFLARE_API_TOKEN,Accept:"application/json"},
       signal:AbortSignal.timeout(15000)
   });}catch{deny("CLOUDFLARE_READ_FAILED");}
   if(!r?.ok||r.status!==200)deny("CLOUDFLARE_READ_HTTP_FAILED");
   let o;try{o=await r.json();}catch{deny("CLOUDFLARE_READ_MALFORMED");}
   if(o?.success!==true||!o.result)deny("CLOUDFLARE_READ_UNVERIFIED");
   return o.result;
 };
 const deployments=await get("/workers/scripts/"+WORKER+"/deployments");
 const id=latestServingDeployment(deployments).versionId;
 const [version,secrets]=await Promise.all([
   get("/workers/workers/"+WORKER+"/versions/"+id),
   get("/workers/scripts/"+WORKER+"/secrets")
 ]);
 const result=attestMetadata(deployments,version,secrets);
 // Anonymous GET cannot issue a payment or represent a signed provider webhook.
 let resp;
 try{resp=await fetcher("https://api.edusentia.com/api/billing/paystack/webhook",{
   method:"GET",redirect:"error",signal:AbortSignal.timeout(12000),
   headers:{Accept:"application/json"}
 });}catch{deny("WEBHOOK_READONLY_ROUTE_UNREACHABLE");}
 if(resp?.status!==405)deny("WEBHOOK_GET_ROUTE_NOT_405");
 const value=await resp.json().catch(()=>null);
 if(value?.error?.code!=="method_not_allowed")deny("WEBHOOK_GET_METHOD_REFUSAL_UNEXPECTED");
 // Second GET prevents a concurrent traffic shift from yielding a misleading
 // attestation about a version no longer serving at 100 percent.
 const second=latestServingDeployment(await get("/workers/scripts/"+WORKER+"/deployments"));
 if(second.versionId!==result.versionId||second.deploymentId!==result.deploymentId)
   deny("SERVING_DEPLOYMENT_CHANGED_DURING_READ");
 return Object.freeze({...result,webhookGet405:true,
   noMutations:true,noProviderPayment:true,noNewRelease:true});
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
 try{
  const r=await runReadOnly();
  console.log("FEC_SERVING_WORKER_CURRENT_METADATA_ATTESTED_READONLY");
  console.log("Serving Worker version (100%): "+r.versionId);
  console.log("Deployment ID: "+r.deploymentId);
  console.log("Observed protected binding profile: "+r.profile);
  console.log(r.paymentDisabled?
    "Historical payment-disabled baseline observed.":
    "Public live GHS checkout flags and approved price-binding digest observed; checkout NOT changed.");
  console.log("Applicant access gate, R2 and secret descriptors match required names.");
  console.log("Webhook GET returned 405; actual signed delivery NOT verified.");
  console.log("Source bundle parity, original rollback, DB and merchant checks NOT attested; no release authorized.");
  if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,
    "### Edusentia currently serving Worker (READ ONLY; NO CHARGE)\n"+
    "- Worker: \`"+r.worker+"\`\n"+
    "- Active deployment: \`"+r.deploymentId+"\`\n"+
    "- **Observed 100% serving version:** \`"+r.versionId+"\`\n"+
    "- Applicant, live-price (when enabled), R2 and secret descriptors: **PASS**\n"+
    "- Observed binding profile: "+r.profile+" (NOT a release authorization)\\n"+
    "- Webhook GET denied as required: **PASS**\n"+
    "- Payment, email, traffic changes or Cloudflare writes: **NONE**\n"+
    "- Source bundle parity, production authorization and tested rollback: **NOT CERTIFIED**\n"+
    "- Signed provider-origin webhook delivery: **NOT CERTIFIED**\n");
 }catch(e){
  console.error("::error::"+String(e?.message||"FEC_SERVING_READONLY_UNVERIFIED").slice(0,165));
  process.exitCode=1;
 }
}
