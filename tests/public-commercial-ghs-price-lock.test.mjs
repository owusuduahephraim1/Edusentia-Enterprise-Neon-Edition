import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";
import {stripTypeScriptTypes} from "node:module";
import {createHash} from "node:crypto";
import {
 scheduleFromOwnerInputs,canonicalLivePrices,scheduleFingerprint,compareOwnerAndLive
} from "../scripts/public-ghs-price-schedule.mjs";

const input={
 GHS_STARTER_TERM_MINOR:"12000",GHS_STARTER_YEAR_MINOR:"45000",
 GHS_PROFESSIONAL_TERM_MINOR:"23000",GHS_PROFESSIONAL_YEAR_MINOR:"85000",
 GHS_ENTERPRISE_TERM_MINOR:"41000",GHS_ENTERPRISE_YEAR_MINOR:"155000"
};
const approved=scheduleFromOwnerInputs(input);
const prices=approved.map(([plan_code,period_type,amount_minor])=>({
 plan_code,period_type,amount_minor,currency:"GHS",enabled:true
}));
const digest=scheduleFingerprint(approved);
const source=readFileSync("worker/src/subscription-billing.ts","utf8");
const start=source.indexOf("const isReady=");
const end=source.indexOf("function paymentCallbackUrl(",start);
assert.ok(start>=0&&end>start,"Actual payment guard missing");
const helperStart=source.indexOf("const COMMERCIAL_PRICE_KEYS=");
const helperEnd=source.indexOf("// END_PUBLIC_COMMERCIAL_PRICE_GATE",helperStart);
assert.ok(helperStart>=0&&helperEnd>helperStart,"Commercial price gate missing");
const js=stripTypeScriptTypes(source.slice(start,end),{mode:"transform"})+"\n"+
 stripTypeScriptTypes(source.slice(helperStart,helperEnd),{mode:"transform"});
const ctx=vm.createContext({
 Date,Number,String,Array,Map,JSON,Set,
 FEC_PILOT_SCOPE:"fec-starter-term-ghs2-v1",
 sha256Hex:async text=>createHash("sha256").update(text).digest("hex")
});
const {isReady,approvedCommercialPrices}=vm.runInContext(js+
 "\n({isReady,approvedCommercialPrices})",ctx);
const env=()=>({
 PAYSTACK_MODE:"live",PAYSTACK_SECRET_KEY:"sk_live_synthetic_not_real",
 PAYSTACK_LIVE_APPROVED:"true",BILLING_CHECKOUT_ENABLED:"true",
 PAYSTACK_WEBHOOK_SIGNING_MODE:"modern",PAYSTACK_WEBHOOK_SECRET:"whsec_synthetic_not_real",
 PAYSTACK_COMMERCIAL_RELEASE:"public-ghs-v1",
 PAYSTACK_COMMERCIAL_PILOT_ACCEPTED:"true",
 PAYSTACK_LIVE_PILOT_SCOPE:"disabled",PAYSTACK_LIVE_PILOT_EXPIRES_AT:"",
 PAYSTACK_COMMERCIAL_PRICE_SHA256:digest
});
const sql=(rows,release={revision:0,approved_digest:null})=>async (strings)=>
 String(strings.join("")).includes("billing_price_schedule_state")?[release]:rows;

test("six owner-specified prices produce stable canonical digest",()=>{
 assert.equal(approved.length,6);
 assert.equal(compareOwnerAndLive(approved,prices),digest);
 assert.equal(JSON.stringify(canonicalLivePrices([...prices].reverse())),JSON.stringify(approved));
});
test("public live checkout stays OFF without all independent release switches",()=>{
 for(const patch of [
  {PAYSTACK_COMMERCIAL_PRICE_SHA256:""},
  {PAYSTACK_COMMERCIAL_PRICE_SHA256:"0".repeat(64)},
  {PAYSTACK_COMMERCIAL_RELEASE:""},
  {PAYSTACK_COMMERCIAL_PILOT_ACCEPTED:"false"},
  {PAYSTACK_LIVE_APPROVED:"false"},
  {PAYSTACK_SECRET_KEY:"sk_test_fake"},
  {PAYSTACK_MODE:"disabled"},
  {PAYSTACK_WEBHOOK_SIGNING_MODE:"disabled"},
  {PAYSTACK_LIVE_PILOT_SCOPE:"fec-starter-term-ghs2-v1"},
  {PAYSTACK_LIVE_PILOT_EXPIRES_AT:new Date(Date.now()+3600000).toISOString()},
  {BILLING_CHECKOUT_ENABLED:"false"}
 ]){
  const x={...env(),...patch};
  if(patch.PAYSTACK_COMMERCIAL_PRICE_SHA256==="0".repeat(64)){
   assert.equal(isReady(x),true,"Digest format alone is not DB attestation");
   continue;
  }
  assert.equal(isReady(x),false,JSON.stringify(patch));
 }
});
test("public SHA-256 must equal EXACT enabled six-price live database schedule",async()=>{
 assert.equal(isReady(env()),true);
 assert.equal(await approvedCommercialPrices(env(),sql(prices)),true);
 const edits=[
  prices.map((r,i)=>i===0?{...r,amount_minor:r.amount_minor+100}:r),
  prices.slice(0,5),
  [...prices,prices[0]],
  prices.map((r,i)=>i===0?{...r,enabled:false}:r),
  prices.map((r,i)=>i===0?{...r,currency:"USD"}:r),
  prices.map((r,i)=>i===0?{...r,amount_minor:200}:r)
 ];
 for(const change of edits)assert.equal(await approvedCommercialPrices(env(),sql(change)),false);
});
test("price editing requires a new owner approval before any buyer is charged",async()=>{
 const p=prices.map((r,i)=>i===2?{...r,amount_minor:r.amount_minor+1}:r);
 assert.throws(()=>compareOwnerAndLive(approved,p),/PUBLIC_GHS_PRICE_OWNER_AND_PRODUCTION_DIFFER/);
 assert.equal(await approvedCommercialPrices(env(),sql(p)),false);
});
test("MFA-approved database tariff revision replaces the original release hash without disabling checkout",async()=>{
 const revised=prices.map((p,i)=>({...p,amount_minor:p.amount_minor+(i===2?325:0)}));
 const v2=rows=>createHash("sha256").update(JSON.stringify(
   rows.map(p=>[p.plan_code,p.period_type,p.amount_minor,p.enabled])
 )).digest("hex");
 const updatedDigest=v2(revised);
 assert.equal(await approvedCommercialPrices(env(),sql(revised,{revision:1,approved_digest:updatedDigest})),true);
 assert.equal(await approvedCommercialPrices(env(),sql(revised,{revision:1,approved_digest:digest})),false);
 const unapproved=revised.map((p,i)=>i===3?{...p,amount_minor:p.amount_minor+1}:p);
 assert.equal(await approvedCommercialPrices(env(),sql(unapproved,{revision:1,approved_digest:updatedDigest})),false);
 const disabled=revised.map((p,i)=>i===3?{...p,enabled:false}:p);
 const disabledHash=v2(disabled);
 assert.equal(await approvedCommercialPrices(env(),sql(disabled,{revision:2,approved_digest:disabledHash})),true);
 const noPurchasable=revised.map(p=>({...p,enabled:false}));
 assert.equal(await approvedCommercialPrices(env(),sql(noPurchasable,{revision:3,approved_digest:v2(noPurchasable)})),false);
 assert.equal(await approvedCommercialPrices(env(),sql(revised,{revision:1,approved_digest:null})),false);
 assert.equal(await approvedCommercialPrices(env(),sql(revised,undefined)),false);
});

test("pilot-priced live rows are NOT silently authorized as public commercial tariffs",async()=>{
 const pilot=prices.map((r,i)=>({...r,amount_minor:i%2?500:200}));
 assert.equal(await approvedCommercialPrices(env(),sql(pilot)),false);
});
test("owner input rejects malformed, incomplete or invalid monetary schedules",()=>{
 for(const patch of [
  {GHS_STARTER_TERM_MINOR:"2.00"},
  {GHS_STARTER_TERM_MINOR:"-100"},
  {GHS_STARTER_TERM_MINOR:""},
  {GHS_STARTER_TERM_MINOR:"99"},
  {GHS_STARTER_TERM_MINOR:"100000001"}
 ])assert.throws(()=>scheduleFromOwnerInputs({...input,...patch}),/PUBLIC_GHS_PRICE_INVALID/);
});
test("source preserves independently guarded payment and owner-code activation",()=>{
 assert.match(source,/if\(env\.PAYSTACK_COMMERCIAL_RELEASE==="public-ghs-v1"&&/);
 assert.match(source,/!await approvedCommercialPrices\(env,sql\)/);
 assert.match(source,/commercial_tenant_not_ready/);
 assert.match(source,/assertPaidOrderStillSettled\(env,sql,orderId\)/);
 assert.match(source,/FEC_PILOT_ORDER_KEY/);
 assert.match(readFileSync("worker/wrangler.jsonc","utf8"),/"BILLING_CHECKOUT_ENABLED": "false"/);
});
