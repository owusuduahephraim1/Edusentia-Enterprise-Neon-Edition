/**
 * One real Paystack merchant payment, READ-ONLY proof.
 * It NEVER creates a transaction, accepts checkout, processes a webhook,
 * modifies a school licence, or reads/writes the Neon production database.
 * The Paystack reference and secret remain GitHub protected environment secrets.
 */
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
const MINOR=100; // GHS 1.00, the revised exact owner-authorized amount.
const REF=/^[A-Za-z0-9][A-Za-z0-9_.=-]{5,99}$/;
export class PaystackPilotRefusal extends Error{
 constructor(code){super(code);this.name="PaystackPilotRefusal";this.code=code;}
}
const refuse=code=>{throw new PaystackPilotRefusal(code);};

export function validatePilotConfiguration(env={}){
 const key=env.PAYSTACK_LIVE_PILOT_SECRET_KEY;
 const reference=env.PAYSTACK_LIVE_PILOT_REFERENCE;
 if(env.PAYSTACK_LIVE_PILOT_OWNER_APPROVAL!=="VERIFY_ONE_EXISTING_GHS1_PAYMENT_READ_ONLY")
  refuse("PILOT_OWNER_APPROVAL_REQUIRED");
 if(typeof key!=="string"||!/^sk_live_[A-Za-z0-9_-]{12,}$/.test(key))
  refuse("PILOT_PROTECTED_LIVE_KEY_REQUIRED");
 // EDS- is reserved for the actual Edusentia school checkout ledger.
 // This merchant-only pilot must not masquerade as a licence payment.
 if(typeof reference!=="string"||!REF.test(reference)||/^EDS(?:QA)?-/i.test(reference))
  refuse("PILOT_EXTERNAL_MERCHANT_REFERENCE_REQUIRED");
 return {key,reference};
}

export function attestLiveGhs2Payment(payload,reference){
 if(!REF.test(reference)||/^EDS(?:QA)?-/i.test(reference))
  refuse("PILOT_REFERENCE_INVALID");
 if(payload?.status!==true||!payload?.data||typeof payload.data!=="object")
  refuse("PILOT_PROVIDER_VERIFICATION_UNSUCCESSFUL");
 const payment=payload.data;
 if(payment.reference!==reference)refuse("PILOT_REFERENCE_MISMATCH");
 if(payment.domain!=="live")refuse("PILOT_NOT_A_LIVE_PAYMENT");
 if(String(payment.currency).toUpperCase()!=="GHS"||
    !Number.isSafeInteger(payment.amount)||payment.amount!==MINOR)
  refuse("PILOT_AMOUNT_OR_CURRENCY_MISMATCH");
 if(payment.status!=="success")refuse("PILOT_PAYMENT_NOT_SUCCESSFUL");
 if(payment.plan!==undefined&&payment.plan!==null&&payment.plan!==false&&payment.plan!=="")
  refuse("PILOT_RECURRING_PLAN_NOT_AUTHORIZED");
 return Object.freeze({
   provider:"Paystack",mode:"live",currency:"GHS",amountMinor:MINOR,
   providerVerified:true,successfulPayment:true,source:"external_merchant_pilot",
   billingLedgerVerified:false,webhookVerified:false,
   schoolLicenceActivated:false,commercialReleaseApproved:false
 });
}

export async function auditLiveGhs2Payment({env=process.env,fetcher=fetch}={}){
 const {key,reference}=validatePilotConfiguration(env);
 let response;
 try{
  response=await fetcher("https://api.paystack.co/transaction/verify/"+
    encodeURIComponent(reference),{
      method:"GET",redirect:"error",signal:AbortSignal.timeout(20000),
      headers:{Authorization:"Bearer "+key,Accept:"application/json"}
    });
 }catch{
  refuse("PILOT_PROVIDER_READ_UNAVAILABLE");
 }
 if(response?.status!==200||response?.ok!==true)
  refuse("PILOT_PROVIDER_READ_REFUSED");
 let payload;
 try{payload=await response.json();}catch{refuse("PILOT_PROVIDER_RESPONSE_INVALID");}
 return attestLiveGhs2Payment(payload,reference);
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{
  const report=await auditLiveGhs2Payment();
  // No customer name, email, reference, transaction ID or payment instrument.
  process.stdout.write(JSON.stringify(report)+"\n");
 }catch(e){
  process.stderr.write((e instanceof PaystackPilotRefusal?e.code:
    "PILOT_AUDIT_FAILED")+"\n");
  process.exitCode=1;
 }
}
