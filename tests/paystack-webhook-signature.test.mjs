import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {webcrypto,createHmac} from "node:crypto";
import {stripTypeScriptTypes} from "node:module";
const source=fs.readFileSync("worker/src/subscription-billing.ts","utf8");
const first=source.indexOf("async function verifyHmac("),last=source.indexOf("export async function handleBillingWebhook",first);
assert.ok(first>=0&&last>first,"Provider signature verification functions must exist");
const compiled=stripTypeScriptTypes(source.slice(first,last),{mode:"transform"});
const {signatureValid}=vm.runInNewContext(compiled+"\n({signatureValid})",{crypto:webcrypto,TextEncoder,Uint8Array,Date,Number,String,Boolean,RegExp,Headers,Math});
const body=JSON.stringify({event:"charge.success",data:{reference:"EDS-11111111-1111-4111-8111-111111111111"}});
const liveTimestamp=Math.floor(Date.now()/1000);
const whsec="whsec_qa_fake_key_never_use_in_production";
const sk="sk_test_fake_key_never_use_in_production";
function modern(payload=body,timestamp=liveTimestamp,secret=whsec){
 const digest=createHmac("sha512",secret).update(String(timestamp)+"."+payload).digest("hex");
 return new Headers({"Paystack-Signature":`t=${timestamp},v1=whk_test_qa: ${digest}`.replace(": ",":")});
}
test("valid synthetic modern signature is accepted for exact body",async()=>{
 assert.equal(await signatureValid({PAYSTACK_WEBHOOK_SIGNING_MODE:"modern",PAYSTACK_WEBHOOK_SECRET:whsec,PAYSTACK_SECRET_KEY:sk},body,modern()),true);
});
test("modified body, wrong signing key, stale timestamp and key ID are all rejected",async()=>{
 const env={PAYSTACK_WEBHOOK_SIGNING_MODE:"modern",PAYSTACK_WEBHOOK_SECRET:whsec,PAYSTACK_SECRET_KEY:sk};
 assert.equal(await signatureValid(env,body+" ",modern()),false);
 assert.equal(await signatureValid(env,body,modern(body,liveTimestamp,"whsec_wrong")),false);
 assert.equal(await signatureValid(env,body,modern(body,liveTimestamp-301)),false);
 const bad=modern();bad.set("Paystack-Signature",bad.get("Paystack-Signature").replace("whk_test_qa","invalid_id"));
 assert.equal(await signatureValid(env,body,bad),false);
});
test("invalid modern signature never falls back to a valid legacy signature",async()=>{
 const env={PAYSTACK_WEBHOOK_SIGNING_MODE:"modern",PAYSTACK_WEBHOOK_SECRET:whsec,PAYSTACK_SECRET_KEY:sk};
 const headers=modern(body,liveTimestamp,"whsec_wrong");
 headers.set("X-Paystack-Signature",createHmac("sha512",sk).update(body).digest("hex"));
 assert.equal(await signatureValid(env,body,headers),false);
});
test("Explicit legacy mode validates deprecated HMAC even when Paystack includes a modern header",async()=>{
 const env={PAYSTACK_WEBHOOK_SIGNING_MODE:"legacy",PAYSTACK_WEBHOOK_SECRET:"",PAYSTACK_SECRET_KEY:sk};
 const headers=new Headers({"X-Paystack-Signature":createHmac("sha512",sk).update(body).digest("hex")});
 headers.set("Paystack-Signature",modern().get("Paystack-Signature"));
 assert.equal(await signatureValid(env,body,headers),true);
 headers.set("X-Paystack-Signature","00".repeat(64));
 assert.equal(await signatureValid(env,body,headers),false);
});
test("webhook processing must reverify reference, amount and GHS currency server-side",()=>{
 const source=fs.readFileSync("worker/src/subscription-billing.ts","utf8");
 assert.match(source,/verification\.reference!==reference/);
 assert.match(source,/Number\(verification\.amount\)!==Number\(o\.amount_minor\)/);
 assert.match(source,/String\(verification\.currency\)\.toUpperCase\(\)!=="GHS"/);
 assert.match(source,/await confirmPaidOrder\(env,sql,reference\)/);
});
