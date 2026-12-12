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
