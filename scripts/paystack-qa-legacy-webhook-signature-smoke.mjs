// Offline cryptographic acceptance of the real Worker signature checker.
// Uses a fabricated TEST key and payload, never merchant credentials, a
// Paystack network call, database, checkout, or licence state.
import {createHmac,webcrypto} from "node:crypto";
import {readFileSync} from "node:fs";
import {stripTypeScriptTypes} from "node:module";
import vm from "node:vm";

export async function checkLegacySignatureWithWorker(){
  const source=readFileSync("worker/src/subscription-billing.ts","utf8");
  const start=source.indexOf("async function verifyHmac(");
  const end=source.indexOf("export async function handleBillingWebhook(",start);
  if(start<0||end<=start)throw Error("Worker signature verifier source was not found");
  const section=stripTypeScriptTypes(source.slice(start,end),{mode:"transform"});
  const sandbox={
    crypto:webcrypto,Headers,TextEncoder,Uint8Array,Date,Number,String,Math,Boolean
  };
  const {signatureValid}=vm.runInNewContext(section+"\n({signatureValid})",sandbox);
  const key="sk_test_qa_synthetic_not_a_real_merchant_key";
  const event=JSON.stringify({event:"charge.success",
    data:{reference:"EDS-11111111-1111-4111-8111-111111111111"}});
  const sign=(body,secret=key)=>createHmac("sha512",secret).update(body).digest("hex");
  const env={PAYSTACK_WEBHOOK_SIGNING_MODE:"legacy",PAYSTACK_SECRET_KEY:key,PAYSTACK_WEBHOOK_SECRET:""};
  const valid=new Headers({"X-Paystack-Signature":sign(event)});
  const wrong=new Headers({"X-Paystack-Signature":sign(event,"sk_test_wrong_key")});
  const both=new Headers({
    "X-Paystack-Signature":sign(event),
    "Paystack-Signature":"t="+Math.floor(Date.now()/1000)+
      ",v1=whk_fakefixture:"+"0".repeat(128)
  });
  const wrongBoth=new Headers(both);
  wrongBoth.set("X-Paystack-Signature",sign(event,"sk_test_wrong_key"));
  const modernOnly=new Headers(both);modernOnly.delete("X-Paystack-Signature");
  const checks=[
    await signatureValid(env,event,valid)===true,
    await signatureValid(env,event+" ",valid)===false,
    await signatureValid(env,event,wrong)===false,
    await signatureValid(env,event,new Headers())===false,
    await signatureValid({...env,PAYSTACK_SECRET_KEY:""},event,valid)===false,
    await signatureValid(env,event,both)===true,
    await signatureValid(env,event,wrongBoth)===false,
    await signatureValid(env,event,modernOnly)===false
  ];
  if(checks.some(pass=>!pass))
    throw Error("Worker legacy webhook signature acceptance or fail-closed checks failed");
  if(!source.includes("await confirmPaidOrder(env,sql,reference)")||
     !source.includes("verification.reference!==reference")||
     !source.includes("verification.currency")||
     !source.includes("verification.amount"))
    throw Error("Signed webhook is missing downstream Paystack server-side payment checks");
  return {ok:true,tests:checks.length,providerCalled:false,
    checkoutEnabled:false,signedDeliveryVerified:false};
}
if(import.meta.url==="file://"+process.argv[1]){
  const result=await checkLegacySignatureWithWorker();
  console.log("PASS: "+result.tests+
    " Worker legacy HMAC-SHA512 raw-body checks using synthetic data; "+
    "no Paystack webhook received, no provider call, no payment or licence operation.");
}
