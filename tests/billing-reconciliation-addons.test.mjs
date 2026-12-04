import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {stripTypeScriptTypes} from "node:module";

const src=fs.readFileSync("worker/src/billing-reconciliation.ts","utf8");
const compiled=stripTypeScriptTypes(src,{mode:"transform"}).replace(/^export /gm,"");
const fn=vm.runInNewContext(compiled+"\nreconcileBillingLedger;",{Number,String,Date,JSON,Array,Object,Set});
const when=new Date("2026-12-04T20:00:00Z");
const row=(status,extras={})=>({
  id:"11111111-1111-4111-8111-111111111111",reference:"EDS-11111111-1111-4111-8111-111111111111",
  status,amount_minor:30000,currency:"GHS",created_at:"2026-12-04T12:00:00Z",
  verified_at:"2026-12-04T13:00:00Z",provider_transaction_id:"tx_1234",
  authorization_id:null,authorization_status:null,plan_code:"professional",period_type:"academic_term",...extras
});

test("reconciliation shows recorded amounts and distinguishes provider settlement",()=>{
 const a=fn([row("paid_awaiting_approval"),row("pending_payment",{verified_at:null,provider_transaction_id:""})],when);
 assert.equal(a.confirmedRecordedMinor,30000);
 assert.equal(a.unconfirmedRecordedMinor,30000);
 assert.equal(a.providerSettlementVerified,false);
 assert.equal(a.source,"internal_ledger_only");
});
test("post-reversal redeemed licence is a critical exception, not collected revenue",()=>{
 const a=fn([row("refunded",{authorization_id:"abc",authorization_status:"used"})],when);
 assert.equal(a.exceptionCount,1);
 assert.equal(a.criticalCount,1);
 assert.equal(a.confirmedRecordedMinor,0);
 assert.equal(a.issues[0].codes.includes("reversed_payment_has_redeemed_licence"),true);
});
test("unpaid or stale provider transactions cannot look like confirmed purchases",()=>{
 const a=fn([row("initiating",{created_at:"2026-11-24T12:00:00Z",verified_at:null,provider_transaction_id:""})],when);
 assert.equal(a.issues[0].codes.includes("unresolved_payment_over_24h"),true);
 assert.equal(a.confirmedRecordedMinor,0);
});
test("activation and plan mismatches are visible to Platform Super Admin",()=>{
 const a=fn([row("active",{authorization_id:"abc",authorization_status:"issued",
   authorized_plan:"enterprise",authorized_period:"academic_year"})],when);
 assert.equal(a.criticalCount,1);
 assert.ok(a.issues[0].codes.includes("activation_not_redeemed"));
 assert.ok(a.issues[0].codes.includes("authorized_plan_mismatch"));
 assert.ok(a.issues[0].codes.includes("authorized_period_mismatch"));
});
test("paid add-on quotes are explicitly disabled pending fulfilment",()=>{
 const sql=fs.readFileSync("database/migrations/0025i_platform_billing_addons.sql","utf8");
 const api=fs.readFileSync("worker/src/subscription-billing.ts","utf8");
 const ui=fs.readFileSync("frontend/edusentia-billing.js","utf8");
 assert.match(sql,/constraint addon_sale_requires_fulfilment check\(not enabled or fulfilment_ready\)/);
 assert.match(sql,/'storage_5gb'/);
 assert.match(sql,/'sms_100'/);
 assert.match(sql,/,4000,false,false/);
 assert.match(sql,/,3000,false,false/);
 assert.match(api,/addon_fulfilment_unavailable/);
 assert.match(ui,/Not for sale yet/);
 assert.doesNotMatch(ui,/data-eds-addon-checkout/);
});
test("long Upgrade Plan does not use overlaying sticky header",()=>{
 const ui=fs.readFileSync("frontend/parity-enterprise-workspaces.js","utf8");
 const css=fs.readFileSync("frontend/edusentia-billing.css","utf8");
 assert.match(ui,/function schoolLicenceSummary/);
 assert.match(ui,/timeZone:"Africa\/Accra"/);
 assert.match(ui,/remaining:[\s\S]*" days remaining"/);
 const app=fs.readFileSync("frontend/app.js","utf8");
 assert.match(app,/byId\("content"\)\.innerHTML=\x60<div class="page-head">/);
 assert.match(app,/document\.body\.classList\.add\("eds-school-access-restricted"\)/);
 assert.match(css,/\.eds-enterprise-ui\.eds-school-access-restricted #appShell #content > \.page-head\s*\{\s*position:static;/);
 assert.doesNotMatch(css,/\.page-head\.eds-upgrade-title/);
});
