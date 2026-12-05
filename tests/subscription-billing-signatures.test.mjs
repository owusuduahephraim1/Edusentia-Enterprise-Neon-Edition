// Exercises the actual Worker signature checker with synthetic payloads.
// No merchant credentials, external requests, Neon or school data.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {createHmac,webcrypto} from "node:crypto";
import {TextEncoder} from "node:util";
// Evaluate the two real Worker verification functions without importing the
// Worker runtime or depending on TypeScript's evolving module enums.
const source=fs.readFileSync("worker/src/subscription-billing.ts","utf8");
const from=source.indexOf("async function verifyHmac(");
const to=source.indexOf("export async function handleBillingWebhook(",from);
assert.ok(from>=0&&to>from,"Webhook signature functions must exist");
const actual=source.slice(from,to)
  .replace("secret:string,message:string,digestHex:string","secret,message,digestHex")
  .replace("env:Env,body:string,headers:Headers","env,body,headers")
  .replace("digestHex.match(/../g)!","digestHex.match(/../g)");
// Freeze only the extracted verifier's clock. A moving real clock causes
// the exact 301-second boundary to drift across test execution seconds.
const fixedNow=Date.now();
class FixedDate extends Date {static now(){return fixedNow;}}
const sandbox={TextEncoder,crypto:webcrypto,Headers,Date:FixedDate,URL,Uint8Array,Number,String,Boolean,Math};
const context=vm.createContext(sandbox);
vm.runInContext(actual+"\nthis.testSignatureValid=signatureValid;",context,{filename:"subscription-billing-signature.js"});
const check=context.testSignatureValid;
const raw=JSON.stringify({event:"charge.success",data:{reference:"EDS-11111111-1111-4111-8111-111111111111"}});
const secret="whsec_test_fixture_only_not_a_real_secret",legacy="sk_test_fixture_only_not_a_real_secret",keyId="whk_synthetic123";
const digest=(key,payload)=>createHmac("sha512",key).update(payload).digest("hex");
const recent=Math.floor(fixedNow/1000);
const modern=(timestamp=recent,message=raw,token=secret)=>new Headers({
  "Paystack-Signature":"t="+timestamp+",v1="+keyId+":"+digest(token,String(timestamp)+"."+message)
});
const env={PAYSTACK_WEBHOOK_SIGNING_MODE:"modern",PAYSTACK_WEBHOOK_SECRET:secret,PAYSTACK_SECRET_KEY:legacy};

test("Paystack modern timestamped HMAC SHA512 accepts the unchanged raw event body",async()=>{
  assert.equal(await check(env,raw,modern()),true);
});
test("Timestamped signing rejects changed event data and signatures older than 300 seconds",async()=>{
  assert.equal(await check(env,raw+" ",modern()),false);
  assert.equal(await check(env,raw,modern(recent-301)),false);
  assert.equal(await check(env,raw,modern(recent+301)),false);
});
test("Modern signing supports multiple rotation signatures, rejects modified key identifiers",async()=>{
  const valid=digest(secret,String(recent)+"."+raw);
  const fields="t="+recent+",v1=whk_rotation1:"+"0".repeat(128)+",v1="+keyId+":"+valid;
  assert.equal(await check(env,raw,new Headers({"Paystack-Signature":fields})),true);
  assert.equal(await check(env,raw,new Headers({"Paystack-Signature":"t="+recent+",v1=invalid:"+valid})),false);
  assert.equal(await check(env,raw,new Headers({"Paystack-Signature":"t="+recent+",v1="+keyId+":"+"0".repeat(128)})),false);
});
test("A bad modern signature cannot bypass validation using a valid deprecated header",async()=>{
  const headers=new Headers({
    "Paystack-Signature":"t="+recent+",v1="+keyId+":"+"0".repeat(128),
    "X-Paystack-Signature":digest(legacy,raw)
  });
  assert.equal(await check(env,raw,headers),false);
});
test("Explicit legacy mode validates HMAC SHA512, including a real dual-header event",async()=>{
  const legacyEnv={...env,PAYSTACK_WEBHOOK_SIGNING_MODE:"legacy",PAYSTACK_WEBHOOK_SECRET:""};
  const h=modern();
  h.set("X-Paystack-Signature",digest(legacy,raw));
  assert.equal(await check(legacyEnv,raw,h),true);
  h.set("X-Paystack-Signature",digest(secret,raw));
  assert.equal(await check(legacyEnv,raw,h),false);
  assert.equal(await check(legacyEnv,raw,new Headers()),false);
  assert.equal(await check({...legacyEnv,PAYSTACK_WEBHOOK_SIGNING_MODE:"disabled"},raw,h),false);
});
