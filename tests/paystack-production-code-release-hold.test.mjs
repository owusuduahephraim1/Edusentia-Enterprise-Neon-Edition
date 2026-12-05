import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const pipeline=readFileSync(".github/workflows/deploy-worker.yml","utf8");
const prod=JSON.parse(readFileSync("worker/wrangler.jsonc","utf8")).vars;

test("production merge containing billing code requires explicit one-time approval",()=>{
 assert.match(pipeline,/PAYSTACK_PROD_CODE_RELEASE_APPROVED/);
 assert.match(pipeline,/vars\.PAYSTACK_PROD_CODE_RELEASE_APPROVED/);
 assert.match(pipeline,/github\.event\.before/);
 assert.match(pipeline,/fetch-depth: 0/);
 assert.match(pipeline,/git diff --name-only/);
 assert.match(pipeline,/billing_changed=true/);
 assert.match(pipeline,/billing code\/migrations require/);
 assert.match(pipeline,/\(subscription-billing\|billing-reconciliation\)/);
 assert.match(pipeline,/\[g-k\]/);
});
test("manual Worker release cannot bypass the billing source-tree hold",()=>{
 assert.match(pipeline,/GITHUB_EVENT_NAME" = "workflow_dispatch"/);
 assert.match(pipeline,/\[ -f worker\/src\/subscription-billing\.ts \]/);
});
test("source-level production payment and signing switches remain disabled",()=>{
 assert.equal(prod.BILLING_CHECKOUT_ENABLED,"false");
 assert.equal(prod.PAYSTACK_MODE,"disabled");
 assert.equal(prod.PAYSTACK_LIVE_APPROVED,"false");
 assert.equal(prod.PAYSTACK_WEBHOOK_SIGNING_MODE,"disabled");
 assert.match(pipeline,/Production code release must preserve disabled live payments/);
});
