import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const source=fs.readFileSync("worker/src/subscription-billing.ts","utf8");
const wrangler=JSON.parse(fs.readFileSync("worker/wrangler.jsonc","utf8"));
const start=source.indexOf("const isReady=");
const end=source.indexOf("function paymentCallbackUrl(",start);
assert.ok(start>=0&&end>start);
const constants=source.slice(source.indexOf("const FEC_PILOT_SCOPE="),source.indexOf("const fail=("));
const text=constants+"\n"+source.slice(start,end).replace("(env:Env)","(env)");
const isReady=new Function(text+"\nreturn isReady;")();
const valid={
 BILLING_CHECKOUT_ENABLED:"true",
 PAYSTACK_WEBHOOK_SECRET:"whsec_synthetic_signing_key",
 PAYSTACK_WEBHOOK_SIGNING_MODE:"modern",
 PAYSTACK_MODE:"test",
 PAYSTACK_QA_TEST_CHECKOUT_EXPIRES_AT:new Date(Date.now()+12*60*60*1000).toISOString(),
 PAYSTACK_LIVE_APPROVED:"false",
 PAYSTACK_SECRET_KEY:"sk_test_synthetic_merchant_key"
};
test("Checkout is explicitly disabled by default in all configured Worker environments",()=>{
 assert.equal(wrangler.vars.BILLING_CHECKOUT_ENABLED,"false");
 assert.equal(wrangler.vars.PAYSTACK_MODE,"disabled");
 assert.equal(wrangler.vars.PAYSTACK_LIVE_APPROVED,"false");
 assert.equal(wrangler.vars.PAYSTACK_LIVE_PILOT_SCOPE,"disabled");
 assert.equal(wrangler.vars.PAYSTACK_LIVE_PILOT_EXPIRES_AT,"");
 assert.equal(wrangler.env.staging.vars.BILLING_CHECKOUT_ENABLED,"false");
 assert.equal(wrangler.env.staging.vars.PAYSTACK_MODE,"disabled");
 assert.equal(wrangler.env.staging.vars.PAYSTACK_LIVE_APPROVED,"false");
});
test("Sandbox checkout accepts explicitly configured signing modes but never a missing signature guard",()=>{
 assert.equal(isReady(valid),true);
 for(const invalid of [
  {BILLING_CHECKOUT_ENABLED:"false"},
  {PAYSTACK_MODE:"disabled"},
  {PAYSTACK_SECRET_KEY:"sk_live_wrong_mode"},
  {PAYSTACK_SECRET_KEY:""},
  {PAYSTACK_WEBHOOK_SECRET:""},
  {PAYSTACK_WEBHOOK_SECRET:"secret_test"},
  {PAYSTACK_WEBHOOK_SIGNING_MODE:"disabled"},
  {PAYSTACK_WEBHOOK_SIGNING_MODE:"random"},
 ]){
   assert.equal(isReady({...valid,...invalid}),false,JSON.stringify(invalid));
 }
});
test("TEST checkout expires automatically and never accepts an open-ended staging session",()=>{
 const expired=new Date(Date.now()-60*1000).toISOString();
 const farFuture=new Date(Date.now()+14*24*60*60*1000).toISOString();
 for(const expiry of ["",expired,farFuture,"not-a-date"]){
  assert.equal(isReady({...valid,PAYSTACK_QA_TEST_CHECKOUT_EXPIRES_AT:expiry}),false,expiry);
 }
});
test("Legacy Test Mode uses sk_test_ for signed webhooks without requiring whsec_",()=>{
 const legacy={...valid,PAYSTACK_WEBHOOK_SIGNING_MODE:"legacy",PAYSTACK_WEBHOOK_SECRET:""};
 assert.equal(isReady(legacy),true);
 assert.equal(isReady({...legacy,PAYSTACK_MODE:"disabled"}),false);
 assert.equal(isReady({...legacy,PAYSTACK_SECRET_KEY:"sk_live_wrong"}),false);
 assert.equal(isReady({...legacy,BILLING_CHECKOUT_ENABLED:"false"}),false);
 assert.equal(isReady({...legacy,PAYSTACK_WEBHOOK_SIGNING_MODE:"modern"}),false);
});

test("Live billing requires independent live approval and a 24h Nipe GH₵2.00 scope",()=>{
 const live={...valid,PAYSTACK_MODE:"live",PAYSTACK_SECRET_KEY:"sk_live_synthetic_merchant_key"};
 const pilot={
   ...live,
   PAYSTACK_LIVE_APPROVED:"true",
   PAYSTACK_LIVE_PILOT_SCOPE:"nis-enterprise-term-ghs2-v1",
   PAYSTACK_LIVE_PILOT_EXPIRES_AT:new Date(Date.now()+8*60*60*1000).toISOString()
 };
 assert.equal(isReady(live),false);
 assert.equal(isReady({...live,PAYSTACK_LIVE_APPROVED:"true"}),false,"Global live flags alone cannot activate unrestricted real-money checkout");
 assert.equal(isReady(pilot),true);
 assert.equal(isReady({...pilot,PAYSTACK_WEBHOOK_SIGNING_MODE:"legacy",PAYSTACK_WEBHOOK_SECRET:""}),true);
 assert.equal(isReady({...pilot,PAYSTACK_SECRET_KEY:"sk_test_wrong_mode"}),false);
 assert.equal(isReady({...pilot,PAYSTACK_LIVE_PILOT_SCOPE:"all-schools"}),false);
 assert.equal(isReady({...pilot,PAYSTACK_LIVE_PILOT_SCOPE:"disabled"}),false);
 for(const value of ["", "bad",new Date(Date.now()-1000).toISOString(),new Date(Date.now()+48*60*60*1000).toISOString()])
   assert.equal(isReady({...pilot,PAYSTACK_LIVE_PILOT_EXPIRES_AT:value}),false,value);
});
test("Neither mode can bypass the enabled feature switch",()=>{
 for(const mode of ["test","live"]){
  const env={...valid,PAYSTACK_MODE:mode,PAYSTACK_SECRET_KEY:mode==="test"?"sk_test_synthetic":"sk_live_synthetic",
   PAYSTACK_LIVE_APPROVED:"true",BILLING_CHECKOUT_ENABLED:"false"};
  assert.equal(isReady(env),false);
 }
});
