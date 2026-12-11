import test from "node:test";
import assert from "node:assert/strict";
import {validateServingPaymentBindings} from "../scripts/nis-sba-payment-state-policy.mjs";
import {readFileSync} from "node:fs";

const now=Date.parse("2026-12-11T15:00:00Z");
function bindings({mode="live",checkout="true",approved="true",
  signing="modern",scope="nis-enterprise-term-ghs2-v1",
  expiry="2026-12-11T09:49:03.000Z"}={}){
  const vars={PAYSTACK_MODE:mode,BILLING_CHECKOUT_ENABLED:checkout,
    PAYSTACK_LIVE_APPROVED:approved,PAYSTACK_WEBHOOK_SIGNING_MODE:signing,
    PAYSTACK_LIVE_PILOT_SCOPE:scope,PAYSTACK_LIVE_PILOT_EXPIRES_AT:expiry};
  return [
    ...Object.entries(vars).map(([name,text])=>({name,type:"plain_text",text})),
    ...["PAYSTACK_SECRET_KEY","PAYSTACK_WEBHOOK_SECRET","DATABASE_URL",
      "LICENSE_RENEWAL_DATABASE_URL"].map(name=>({name,type:"secret_text"})),
    {name:"OBJECTS",type:"r2_bucket",bucket_name:"edusentia-enterprise-neon"}
  ];
}
test("Previously approved GH2 live payment pilot is accepted ONLY after its window expires",()=>{
  const result=validateServingPaymentBindings(bindings(),now);
  assert.equal(result.state,"expired-live-pilot");
  assert.equal(result.mode,"live");
  assert.throws(()=>validateServingPaymentBindings(
    bindings({expiry:"2026-12-11T16:00:00Z"}),now),/expired/);
});
test("Postpayment disabled mode is preserved without enabling checkout or webhook",()=>{
  const p=validateServingPaymentBindings(bindings({mode:"disabled",checkout:"false",approved:"false",signing:"disabled",scope:"disabled",expiry:""}),now);
  assert.equal(p.state,"disabled-after-pilot");
  assert.equal(p.checkout,"false");
});
test("Paused live webhook continues to accept prior signed settlements without new checkout",()=>{
  const p=validateServingPaymentBindings(bindings({checkout:"false"}),now);
  assert.equal(p.state,"paused-live-pilot");
  assert.equal(p.signing,"modern");
});
test("Invalid payment states and unexpired checkout cannot be used to rush SBA deployment",()=>{
  for(const changes of [
    {mode:"test"},{mode:"disabled",checkout:"true",approved:"true"},
    {mode:"disabled",checkout:"false",approved:"true"},
    {mode:"live",approved:"false"},{mode:"live",signing:"disabled"},
    {mode:"live",scope:"disabled"}, {signing:"legacy"}
  ])assert.throws(()=>validateServingPaymentBindings(bindings(changes),now),/state|checkout|inconsistent|mode/);
});
test("Never accept absent, malformed or duplicate binding values",()=>{
  const a=bindings();
  assert.throws(()=>validateServingPaymentBindings(a.filter(b=>b.name!=="PAYSTACK_MODE"),now));
  assert.throws(()=>validateServingPaymentBindings([...a,a[0]],now));
  assert.throws(()=>validateServingPaymentBindings(a.map(b=>b.name==="PAYSTACK_MODE"?{...b,type:"secret_text"}:b),now));
  assert.throws(()=>validateServingPaymentBindings(a.filter(b=>b.name!=="DATABASE_URL"),now),/secret/);
  assert.throws(()=>validateServingPaymentBindings(a.filter(b=>b.name!=="OBJECTS"),now),/R2/);
});
test("Payment probes are synthetic and require matching pre/post statuses, not checkout activation",()=>{
  const script=readFileSync(new URL("../scripts/nis-sba-payment-probe.mjs",import.meta.url),"utf8");
  const workflow=readFileSync(new URL("../.github/workflows/nis-sba-owner-protected-worker-release.yml",import.meta.url),"utf8");
  assert.match(script,/event:"ping"/);
  assert.match(script,/policy\.mode==="live"/);
  assert.match(script,/response\.status!==503/);
  assert.match(script,/billing_not_configured/);
  assert.match(script,/JSON\.stringify\(prior\)!==JSON\.stringify\(snapshot\)/);
  assert.match(script,/sba\.status!==401/);
  assert.match(workflow,/nis-sba-payment-probe\.mjs before/);
  assert.match(workflow,/nis-sba-payment-probe\.mjs after/);
  assert.doesNotMatch(workflow,/STUDENT_ALIAS_PRODUCTION_RELEASE_APPROVED|wrangler secret put/);
  assert.doesNotMatch(script,/charge\.success|api\.paystack\.co|payment\/initialize/);
});
