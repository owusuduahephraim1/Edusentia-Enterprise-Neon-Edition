import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {scopedSource,settings} from "../scripts/qa-ridge-checkout.mjs";
import {verifyBindings} from "../scripts/applicant-staging-real-email.mjs";
test("Ridge TEST window rejects live credentials and expired or excessive windows",()=>{
 const date=n=>new Date(Date.now()+n).toISOString();
 for(const [key,ttl] of [["sk_live_invalid",60000],["sk_test_abcdefgh",-1],["sk_test_abcdefgh",7200000]])
   assert.throws(()=>settings(key,date(ttl)));
 const flags=settings("sk_test_abcdefgh",date(600000));
 assert.equal(flags.PAYSTACK_LIVE_APPROVED,"false");
 assert.equal(flags.PAYSTACK_MODE,"test");
 assert.throws(()=>verifyBindings([],{...flags,PAYSTACK_MODE:"live"}));
});
test("ephemeral Worker requires exact school, TEST domain, amount, plan and one request key",()=>{
 const body=scopedSource(fs.readFileSync("worker/src/subscription-billing.ts","utf8"));
 assert.ok(body.includes('String(planCode)!=="starter"||periodType!=="academic_term"'));
 assert.ok(body.includes('amount!==100||currency!=="GHS"'));
 assert.ok(body.includes('verification?.domain!=="test"'));
 assert.ok(body.includes('payment?.domain!=="test"'));
 assert.ok(body.includes('00000000-0000-4000-8000-000000000004'));
 assert.equal(body.split('ce160834-f172-4a10-8b59-dd3c4a53dfc7').length,3);
 assert.throws(()=>scopedSource(body));
});
