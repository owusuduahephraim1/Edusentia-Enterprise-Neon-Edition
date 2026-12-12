// READ-ONLY owner preflight; never mutate Cloudflare, Neon or credentials.
// Server responses may contain secrets: NEVER stringify them, return them,
// print API exceptions, or persist raw content in CI artifacts.
import fs from "node:fs";
import {assertServingDeployment} from "./nis-sba-serving-deployment.mjs";
import {validateServingPaymentBindings} from "./nis-sba-payment-state-policy.mjs";

export const WORKER="edusentia-enterprise-neon-api";
export const PINNED_SERVING_VERSION="dc010de6-4c78-4624-9d10-7dc84e69f5d3";
const REQUIRED_SECRETS=["DATABASE_URL","PROVISIONER_DATABASE_URL",
  "SESSION_PEPPER","TURNSTILE_SECRET","RESEND_API_KEY","EMAIL_FROM"];

function fail(label){throw Error("Applicant activation readiness: "+label);}
export function inspectBindings(bindings,secretNames,now=Date.now()){
  if(!Array.isArray(bindings)||!Array.isArray(secretNames))fail("binding evidence missing");
  const seen=new Map();
  for(const binding of bindings){
    if(!binding?.name||!binding?.type||seen.has(binding.name))fail("ambiguous Worker bindings");
    seen.set(binding.name,binding);
  }
  const names=new Map();
  for(const secret of secretNames){
    if(!secret?.name||!secret?.type||names.has(secret.name))fail("ambiguous Worker secret descriptors");
    names.set(secret.name,secret.type);
  }
  for(const name of REQUIRED_SECRETS){
    // Cloudflare version metadata may omit secret descriptors. Independent
    // script secret inventory (names/types only) is the authoritative proof.
    const inventoryType=names.get(name),versionType=seen.get(name)?.type;
    if(inventoryType!=="secret_text"||
       (versionType!==undefined&&versionType!==inventoryType))
      fail("required protected secret binding absent or mismatched: "+name);
  }
  const plain=name=>{
    const item=seen.get(name);
    if(item&&!["plain_text"].includes(item.type))fail("invalid flag type: "+name);
    return item?.text??null;
  };
  if(plain("SCHOOL_APPLICANT_LOGIN_ENABLED")==="true")
    fail("applicant login already enabled; different live baseline requires fresh review");
  if(![null,"false"].includes(plain("SCHOOL_APPLICANT_LOGIN_ENABLED")))
    fail("applicant flag has unreviewed value");
  if(plain("SCHOOL_ACCESS_GATE_ENABLED")!=="false")
    fail("paid school access guard has changed; Nipe parity must be reverified");
  if(plain("APPLICANT_SETUP_URL")!=="https://app.edusentia.com/applicant-setup.html")
    fail("applicant email URL is not the trusted canonical HTTPS path");
  const allowed=[plain("APP_ORIGIN"),...(plain("ADDITIONAL_APP_ORIGINS")||"").split(",")].filter(Boolean);
  if(!allowed.some(x=>{try{return new URL(x).origin==="https://app.edusentia.com";}catch{return false;}}))
    fail("verified application domain not in allowed origins");
  const obj=seen.get("OBJECTS");
  if(obj?.type!=="r2_bucket"||obj?.bucket_name!=="edusentia-enterprise-neon")
    fail("production storage binding identity mismatch");
  // Reuse the SAME reviewed payment-state validator as the successful
  // universal SBA production release. At that release, the Worker preserved
  // a LIVE Nipe-only GHS2 pilot whose checkout flag remains true, but whose
  // authorization window had expired. Forcing checkout=false here would
  // falsely reject the serving Worker or tempt an unsafe binding change.
  // This validates the expiration, precise Nipe-only scope, payment signing,
  // independent payment secret inventory and private R2 identity.
  const payment=validateServingPaymentBindings(bindings,now,secretNames);
  return Object.freeze({
    applicantLoginDisabled:true,schoolAccessGateDisabled:true,
    verifiedSenderPair:true,canonicalApplicantSetup:true,
    storageIdentityVerified:true,
    paymentState:payment.state,
    paymentPilotExpiredOrDisabled:true,
    noNewPaymentAuthorization:true
  });
}
// The post-migration Worker is deliberately stricter than historical
// payment configurations. An expired live pilot is not this release.
export function inspectReleaseBaseline(bindings,secretNames){
  const checked=inspectBindings(bindings,secretNames);
  const byName=new Map(bindings.map(b=>[b.name,b]));
  for(const [name,expected] of Object.entries({
    BILLING_CHECKOUT_ENABLED:"false",PAYSTACK_MODE:"disabled",
    PAYSTACK_WEBHOOK_SIGNING_MODE:"disabled",PAYSTACK_LIVE_APPROVED:"false",
    PAYSTACK_LIVE_PILOT_SCOPE:"disabled",PAYSTACK_LIVE_PILOT_EXPIRES_AT:""
  })){
    const binding=byName.get(name);
    if(binding?.type!=="plain_text"||binding.text!==expected)fail("payment baseline drift");
  }
  for(const name of ["PAYSTACK_COMMERCIAL_RELEASE","PAYSTACK_COMMERCIAL_TENANT",
    "PAYSTACK_COMMERCIAL_PILOT_ACCEPTED","TURNSTILE_TEST_MODE","APPLICANT_QA_REGISTRATION_SECRET"]){
    if(byName.has(name)||secretNames.some(s=>s.name===name))fail("unexpected rollout or QA binding");
  }
  return checked;
}
export function assertContext(env){
  if(env.GITHUB_REPOSITORY!=="owusuduahephraim1/Edusentia-Enterprise-Neon-Edition"||
     env.GITHUB_REF!=="refs/heads/main"||
     env.GITHUB_ACTOR!=="owusuduahephraim1"||
     env.GITHUB_EVENT_NAME!=="workflow_dispatch"||
     env.APPLICANT_RELEASE_READ_ONLY!=="READ_ONLY_APPLICANT_PREFLIGHT"||
     !/^[0-9a-f]{32}$/i.test(String(env.CLOUDFLARE_ACCOUNT_ID||""))||
     String(env.CLOUDFLARE_API_TOKEN||"").length<20||
     !env.RUNNER_TEMP)fail("owner-only main branch authorization missing");
}
async function cloudflareGet(env,path){
  const url="https://api.cloudflare.com/client/v4/accounts/"+env.CLOUDFLARE_ACCOUNT_ID+path;
  const response=await fetch(url,{method:"GET",redirect:"error",
    headers:{Authorization:"Bearer "+env.CLOUDFLARE_API_TOKEN},
    signal:AbortSignal.timeout(15000)});
  if(!response.ok)fail("Cloudflare read-only GET refused");
  const body=await response.json();
  if(body?.success!==true||!body.result)fail("Cloudflare read-only evidence unavailable");
  return body.result;
}
export async function run(env=process.env){
  assertContext(env);
  const file=env.RUNNER_TEMP+"/applicant-serving-deployments.json";
  const serving=JSON.parse(fs.readFileSync(file,"utf8"));
  assertServingDeployment(serving,PINNED_SERVING_VERSION);
  const v=await cloudflareGet(env,"/workers/workers/"+WORKER+"/versions/"+PINNED_SERVING_VERSION);
  if(v.id!==PINNED_SERVING_VERSION)fail("Cloudflare version identity mismatch");
  const secrets=await cloudflareGet(env,"/workers/scripts/"+WORKER+"/secrets");
  const checked=inspectReleaseBaseline(v.bindings,secrets);
  // Never write v/secrets/bindings to logs or any file. No secret values printed.
  const safe={servingWorker:WORKER,version:PINNED_SERVING_VERSION,...checked,
    noProductionMutation:true,noEmailSent:true,noCredentialsExposed:true};
  console.log(JSON.stringify(safe));
  return safe;
}
if(process.argv[1]&&import.meta.url===new URL("file://"+process.argv[1]).href){
  run().catch(()=>{console.error("Protected applicant readiness audit failed. No Cloudflare, Neon or account changes were made.");process.exitCode=1;});
}
