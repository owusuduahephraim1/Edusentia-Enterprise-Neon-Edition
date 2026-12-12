import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {stripTypeScriptTypes} from "node:module";
const source=fs.readFileSync("worker/src/subscription-billing.ts","utf8");
const gate=new Function(stripTypeScriptTypes(source.slice(source.indexOf("function paidWindowError"),source.indexOf("export async function handlePlatformBilling")))+"\nreturn paidWindowError")();
test("paid codes must overlap the redemption period",()=>{
 const start=Date.parse("2026-12-19T00:00Z"),end=Date.parse("2027-04-18T23:59Z");
 assert.match(gate(start,end,Date.parse("2026-12-12T11:00Z")),/2026-12-19/);
 assert.ok(gate(start,end,start-72*3600000));
 assert.equal(gate(start,end,start-71*3600000),null);
 assert.equal(gate(start,end,start),null);
 assert.ok(gate(start,end,end));
 assert.ok(gate(NaN,end,start));
});
test("authorization and replacement both guard before provider and SQL issuance",()=>{
 for(const name of ["issue","reissue"]){
   const section=source.slice(0,source.indexOf("platform."+name+"_paid_order_authorization("));
   const guard=section.lastIndexOf('return error("unredeemable_licence_window"');
   assert.ok(guard>section.lastIndexOf('if(method==="POST"'));
   assert.ok(guard<section.lastIndexOf("await assertPaidOrderStillSettled("));
 }
});
test("first payment keeps approved dates and zero grace, renewal preserves paid coverage",()=>{
 const ui=fs.readFileSync("frontend/platform-saas-admin.js","utf8");
 const read=name=>ui.split("\n").find(line=>line.startsWith("function "+name+"("));
 const defaults=new Function([read("dateValue"),read("plusDays"),
   ui.slice(ui.indexOf("function paidCoverageDefaults"),ui.indexOf("function openBillingApproval")),
   "return paidCoverageDefaults"].join("\n"))();
 const school={license_period_type:"academic_term",license_started_at:"2026-12-12T00:00:00Z",
   license_expires_at:"2027-04-11T23:59:59.999Z",license_grace_days:0,license_period_label:"Term 1"};
 const order={period_type:"academic_term",initial_paid_coverage:true};
 const today=new Date("2026-12-12T12:00:00Z");
 assert.deepEqual(defaults(order,school,today),{start:"2026-12-12",end:"2027-04-11",grace:0,label:"Term 1"});
 assert.equal(defaults({...order,initial_paid_coverage:false},school,today).start,"2027-04-12");
 assert.equal(defaults({...order,period_type:"academic_year"},school,today).start,"2026-12-12");
 assert.match(source,/prior\.tenant_id=o\.tenant_id and prior\.status='active'/);
});
