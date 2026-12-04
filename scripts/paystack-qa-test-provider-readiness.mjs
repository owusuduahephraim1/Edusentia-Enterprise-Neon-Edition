// Preflight only. Never creates Paystack transactions, changes Neon, or deploys
// a Worker. No credential or provider-response-body is ever logged.
import {fileURLToPath} from "node:url";
import {readFileSync} from "node:fs";

// Paystack supports two webhook signature modes. The deprecated, documented
// X-Paystack-Signature uses the existing sk_test_ key for raw-body HMAC-SHA512.
// The newer Paystack-Signature uses a separate whsec_ key. In QA, a missing
// whsec_ must never be treated as a webhook authorization, nor block a
// read-only authenticated API-key check. Real signed delivery is a later gate.
export function validateQaTestProviderSecrets(secret,signingSecret,config){
  const key=String(secret||"");
  const sign=String(signingSecret||"");
  if(!/^sk_test_[A-Za-z0-9_-]{8,}$/.test(key))
    throw Error("Protected PAYSTACK_QA_TEST_SECRET_KEY is not a complete Paystack TEST secret (expected sk_test_...). Confirm Test Mode and replace the GitHub environment secret, not a public key.");
  if(!config?.env?.staging||
    config.env.staging.vars?.PAYSTACK_MODE!=="disabled"||
    config.env.staging.vars?.BILLING_CHECKOUT_ENABLED!=="false"||
    config.env.staging.vars?.PAYSTACK_LIVE_APPROVED!=="false"||
    config.env.staging.vars?.SCHOOL_ACCESS_GATE_ENABLED!=="true"||
    config.vars?.SCHOOL_ACCESS_GATE_ENABLED!=="false"||
    config.vars?.BILLING_CHECKOUT_ENABLED!=="false"||
    config.vars?.PAYSTACK_MODE!=="disabled")
    throw Error("QA provider verification must not enable staging or production checkout");
  return {
    testKeyFormatValid:true,
    legacySignatureEligible:true,
    webhookSigningSecretFormatValid:/^whsec_[A-Za-z0-9_-]{8,}$/.test(sign) && sign!==key
  };
}
export async function verifyQaTestProvider({
  secret,signingSecret,fetchFn=fetch,config
}){
  const credentials=validateQaTestProviderSecrets(secret,signingSecret,config);
  // No transaction initializes or webhook signing operations occur in this
  // preflight. The GET response body is used only for schema validation.
  const response=await fetchFn("https://api.paystack.co/transaction?perPage=1",{
    method:"GET",redirect:"error",
    headers:{Authorization:"Bearer "+secret,Accept:"application/json"},
    signal:AbortSignal.timeout(20000)
  });
  if(!response.ok)throw Error("Paystack sandbox read-only API authentication failed");
  const payload=await response.json().catch(()=>null);
  if(payload?.status!==true||!Array.isArray(payload?.data))
    throw Error("Paystack sandbox returned an unexpected read-only transaction list");
  return {
    ok:true,mode:"test",checkoutEnabled:false,providerQuery:"read-only",
    legacySignatureEligible:credentials.legacySignatureEligible,
    webhookSigningSecretFormatValid:credentials.webhookSigningSecretFormatValid
  };
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  const result=await verifyQaTestProvider({
    secret:process.env.PAYSTACK_QA_TEST_SECRET_KEY,
    signingSecret:process.env.PAYSTACK_QA_TEST_WEBHOOK_SECRET,
    config:JSON.parse(readFileSync("worker/wrangler.jsonc","utf8"))
  });
  console.log("PASS: Paystack TEST API key authenticated using a read-only GET; checkout and production unchanged.");
  console.log("ELIGIBLE: legacy X-Paystack-Signature method can use the verified sk_test_ key; an actual signed webhook has NOT been received or verified.");
  if(result.webhookSigningSecretFormatValid){
    console.log("AVAILABLE: separate whsec_ TEST signing secret passes local format validation only.");
  }else{
    console.log("UNAVAILABLE: new Paystack-Signature whsec_ method is not configured. Legacy verification remains supported; actual webhook delivery, checkout and licence activation remain unverified.");
  }
  if(process.env.GITHUB_STEP_SUMMARY){
    const {appendFileSync}=await import("node:fs");
    const status=result.webhookSigningSecretFormatValid?
      "Modern whsec_ format is available (not verified through delivery).":
      "Modern whsec_ is unavailable; use documented legacy X-Paystack-Signature HMAC-SHA512 with sk_test_ for later signed-delivery QA.";
    appendFileSync(process.env.GITHUB_STEP_SUMMARY,
      "### Paystack QA provider credential preflight\n\nRead-only TEST API authentication passed. "+
      "Legacy signature mechanism eligible, actual signed delivery NOT tested. "+status+
      " No payment transaction, checkout or Worker deployment occurred.\n");
  }
}
