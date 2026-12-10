// READ ONLY: inspect deployed Cloudflare Worker metadata, never secret values.
// This does not prove that a secret_text is sk_live_ or that the Paystack
// merchant has configured the correct webhook destination.
import {fileURLToPath} from "node:url";
const BASE="https://api.cloudflare.com/client/v4";
const WORKER="edusentia-enterprise-neon-api";
const expected={
  BILLING_CHECKOUT_ENABLED:"false",
  PAYSTACK_MODE:"disabled",
  PAYSTACK_LIVE_APPROVED:"false",
  PAYSTACK_WEBHOOK_SIGNING_MODE:"disabled"
};
const fail=msg=>{throw Error(msg)};
export async function auditDeployedPaystackBindings({token,accountId,fetcher=fetch}={}){
  if(!/^[a-f\d]{32}$/i.test(String(accountId||"")))fail("Cloudflare account identifier missing or invalid");
  if(typeof token!=="string"||token.length<20)fail("Cloudflare read-only token missing");
  let response;
  try{
    response=await fetcher(BASE+"/accounts/"+accountId+"/workers/scripts/"+WORKER+"/settings",{
      method:"GET",redirect:"error",signal:AbortSignal.timeout(15000),
      headers:{Authorization:"Bearer "+token,Accept:"application/json"}
    });
  }catch{fail("Worker settings read failed (details suppressed)")}
  if(!response?.ok)fail("Worker settings read returned HTTP "+String(response?.status||"unknown"));
  let obj;
  try{obj=await response.json()}catch{fail("Invalid Cloudflare metadata JSON")}
  if(obj?.success!==true||!Array.isArray(obj?.result?.bindings))
    fail("Cloudflare did not return trusted Worker binding metadata");
  const bindings=obj.result.bindings;
  const byName=new Map();
  for(const b of bindings){
    if(typeof b?.name!=="string"||byName.has(b.name))
      fail("Unexpected duplicated/invalid Worker binding metadata");
    byName.set(b.name,b);
  }
  for(const [name,value] of Object.entries(expected)){
    const b=byName.get(name);
    if(b?.type!=="plain_text"||b.text!==value)
      fail("Production payment collection controls are not fully disabled: "+name);
  }
  // Diagnostic is not permitted to remain enabled by accident.
  // The original deployed Worker predates this variable, so "absent" is OFF.
  const diagnostic=byName.get("PAYSTACK_WEBHOOK_DIAGNOSTIC_ENABLED");
  if(diagnostic&&(diagnostic.type!=="plain_text"||diagnostic.text!=="false"))
    fail("Unexpected active production diagnostic mode");
  const diagExpiry=byName.get("PAYSTACK_WEBHOOK_DIAGNOSTIC_EXPIRES_AT");
  if(diagExpiry&&(diagExpiry.type!=="plain_text"||diagExpiry.text!==""))
    fail("Unexpected production diagnostic expiry");
  const secret=name=>byName.get(name)?.type==="secret_text";
  const report=Object.freeze({
    productionMode:"disabled",
    allPaymentSwitchesDisabled:true,
    merchantSecretBindingPresent:secret("PAYSTACK_SECRET_KEY"),
    webhookSigningSecretBindingPresent:secret("PAYSTACK_WEBHOOK_SECRET"),
    liveMerchantKeyModeVerified:false,
    webhookDestinationVerified:false,
    checkoutActivationApproved:false,
    worker:WORKER
  });
  return report;
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  try{
    const report=await auditDeployedPaystackBindings({
      token:process.env.CLOUDFLARE_API_TOKEN,
      accountId:process.env.CLOUDFLARE_ACCOUNT_ID
    });
    // Presence/status only, never a key, webhook payload, reference or payer.
    console.log("Cloudflare production Paystack metadata (read only):");
    console.log("Payment switches: DISABLED (verified deployed Worker)");
    console.log("Paystack merchant secret_text binding: "+(report.merchantSecretBindingPresent?"present":"missing"));
    console.log("Separate webhook signing secret_text binding: "+(report.webhookSigningSecretBindingPresent?"present":"missing"));
    console.log("Live key type, webhook destination and merchant settlement: NOT VERIFIED");
    if(process.env.GITHUB_STEP_SUMMARY){
      const {appendFileSync}=await import("node:fs");
      appendFileSync(process.env.GITHUB_STEP_SUMMARY,
        "### Deployed Paystack Worker: read-only metadata audit\n"+
        "- Production collection switches: **disabled**\n"+
        "- Paystack merchant secret binding: **"+(report.merchantSecretBindingPresent?"present":"missing")+"** (value/mode not readable)\n"+
        "- Dedicated webhook signing binding: **"+(report.webhookSigningSecretBindingPresent?"present":"missing")+"**\n"+
        "- Live credential mode, verified webhook delivery and live checkout authorization: **not certified**\n"+
        "- No Cloudflare, Neon, Paystack or GitHub secrets modified; no charge initialized.\n");
    }
  }catch(e){
    console.error("::error::Read-only Paystack Worker readiness: "+String(e?.message||"blocked"));
    process.exitCode=1;
  }
}
