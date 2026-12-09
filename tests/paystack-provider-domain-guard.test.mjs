// Real Worker provider-domain policy, with fixture-only data. Never calls Paystack.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
const src=readFileSync("worker/src/subscription-billing.ts","utf8");
const start=src.indexOf("function providerDomainMatches(");
const end=src.indexOf("async function confirmPaidOrder(",start);
assert.ok(start>0&&end>start);
const fn=vm.runInNewContext(src.slice(start,end).replace("env:Env,verification:any","env,verification")+
"\nproviderDomainMatches",{String});
const testEnv={PAYSTACK_MODE:"test",PAYSTACK_SECRET_KEY:"sk_test_fixture_not_real",PAYSTACK_LIVE_APPROVED:"false"};
const liveEnv={PAYSTACK_MODE:"live",PAYSTACK_SECRET_KEY:"sk_live_fixture_not_real",PAYSTACK_LIVE_APPROVED:"true"};
test("verified TEST payments may settle only in TEST environment",()=>{
 assert.equal(fn(testEnv,{domain:"test"}),true);
 for(const payment of [{domain:"live"},{domain:""},{},{domain:"TEST"},{domain:null}])
   assert.equal(fn(testEnv,payment),false);
});
test("verified LIVE payments require both LIVE key and explicit approval",()=>{
 assert.equal(fn(liveEnv,{domain:"live"}),true);
 for(const invalid of [
  {PAYSTACK_LIVE_APPROVED:"false"},
  {PAYSTACK_MODE:"disabled"},
  {PAYSTACK_MODE:"test"},
  {PAYSTACK_SECRET_KEY:"sk_test_wrong_environment"},
  {PAYSTACK_SECRET_KEY:""}
 ])assert.equal(fn({...liveEnv,...invalid},{domain:"live"}),false);
 assert.equal(fn(liveEnv,{domain:"test"}),false);
});
test("both payment settlement and licence authorization recheck the provider domain",()=>{
 const check=src.slice(src.indexOf("async function confirmPaidOrder("),src.indexOf("// Paystack may send BOTH headers"));
 assert.equal((check.match(/if\(!providerDomainMatches\(env,(verification|payment)\)\)/g)||[]).length,2);
 assert.match(check,/payment_provider_mode_mismatch/);
 const wrangler=JSON.parse(readFileSync("worker/wrangler.jsonc","utf8"));
 assert.equal(wrangler.vars.BILLING_CHECKOUT_ENABLED,"false");
 assert.equal(wrangler.vars.PAYSTACK_MODE,"disabled");
 assert.equal(wrangler.vars.PAYSTACK_LIVE_APPROVED,"false");
});
