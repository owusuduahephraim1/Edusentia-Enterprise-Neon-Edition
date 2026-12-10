import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const code=fs.readFileSync("worker/src/subscription-billing.ts","utf8");
const wrangler=JSON.parse(fs.readFileSync("worker/wrangler.jsonc","utf8"));

test("Production LIVE checkout is fail closed with no owner-managed pilot",()=>{
  for(const [key,value] of Object.entries({
    BILLING_CHECKOUT_ENABLED:"false",
    PAYSTACK_MODE:"disabled",
    PAYSTACK_LIVE_APPROVED:"false",
    PAYSTACK_WEBHOOK_SIGNING_MODE:"disabled",
    PAYSTACK_LIVE_PILOT_SCOPE:"disabled",
    PAYSTACK_LIVE_PILOT_EXPIRES_AT:""
  }))assert.equal(wrangler.vars[key],value,key);
  assert.equal(wrangler.env.staging.vars.BILLING_CHECKOUT_ENABLED,"false");
  assert.equal(wrangler.env.staging.vars.PAYSTACK_MODE,"disabled");
});

test("Live approval must expire and scope to exact Nipe pilot regardless of global switches",()=>{
  assert.match(code,/livePilotExpiry>now&&livePilotExpiry<=now\+24\*60\*60\*1000/);
  assert.match(code,/env\.PAYSTACK_LIVE_PILOT_SCOPE==="nis-enterprise-term-ghs2-v1"/);
  assert.match(code,/env\.PAYSTACK_LIVE_APPROVED==="true"&&livePilotWindow/);
  assert.match(code,/key\.startsWith\("sk_live_"\)/);
});

test("Other schools never see a ready LIVE checkout or create pilot orders",()=>{
  assert.match(code,/env\.PAYSTACK_MODE!=="live"\|\|String\(\(currentRows\[0\] as any\)\?\.tenant_code\|\|""\)==="NIS-000001"/);
  assert.match(code,/select tenant_code from platform\.tenant_control/);
  assert.match(code,/\(tenant\[0\] as any\)\?\.tenant_code\|\|""\)!=="NIS-000001"/);
  assert.match(code,/live_pilot_scope_denied/);
  assert.match(code,/where tenant_id=\$\{ctx\.tenantId\}::uuid and status='active' limit 1/);
});

test("Only one GH₵2 Enterprise Term order can exist, even under concurrent clicks",()=>{
  assert.match(code,/planCode!=="enterprise"\|\|periodType!=="academic_term"/);
  assert.match(code,/amount!==200\|\|currency!=="GHS"/);
  assert.match(code,/requestKey=pilot\?"00000000-0000-4000-8000-000000000026":submittedKey/);
  assert.match(code,/on conflict \(tenant_id,request_key\) do nothing returning id/);
  assert.match(code,/where tenant_id=\$\{ctx\.tenantId\}::uuid\s*`;/);
  assert.match(code,/live_pilot_already_attempted/);
  assert.match(code,/requiresVerification:o\.status==="initiating"\|\|o\.status==="failed"/);
  assert.match(code,/o\.status==="pending_payment"\?o\.checkout_url:""/);
});

test("Never count callback, unverified cross-mode response or unsigned webhook as paid",()=>{
  assert.match(code,/env\.PAYSTACK_MODE==="live"&&verification\?\.domain!=="live"/);
  assert.match(code,/env\.PAYSTACK_MODE==="live"&&payment\?\.domain!=="live"/);
  assert.match(code,/payment_domain_mismatch/);
  assert.match(code,/signatureValid\(env,raw,request\.headers\)/);
  assert.match(code,/verifyHmac\(/);
  assert.match(code,/confirmPaidOrder\(env,sql,reference\)/);
  assert.match(code,/Only previously verified paid orders can receive licence codes/);
});
