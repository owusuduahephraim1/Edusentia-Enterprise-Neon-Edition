import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const yaml=fs.readFileSync(".github/workflows/paystack-qa-staging-closeout.yml","utf8");
const production=JSON.parse(fs.readFileSync("worker/wrangler.jsonc","utf8")).vars;

test("QA payment closeout requires a separately approved one-time staging gate",()=>{
 assert.match(yaml,/vars\.PAYSTACK_QA_CLOSEOUT_PR_ENABLED == 'true'/);
 assert.match(yaml,/environment: teacher-library-staging/);
 assert.match(yaml,/github\.head_ref == 'feat\/school-subscription-paystack-checkout'/);
 assert.match(yaml,/PAYSTACK_QA_SANDBOX_PR_ENABLED/);
 assert.match(yaml,/PAYSTACK_QA_WEBHOOK_REPAIR_PR_ENABLED/);
 assert.doesNotMatch(yaml,/workflow_dispatch:/);
});
test("QA closeout refuses active production collections and is restricted to the exact staging Worker",()=>{
 assert.match(yaml,/PAYSTACK_MODE="disabled"/);
 assert.match(yaml,/PAYSTACK_WEBHOOK_SIGNING_MODE="disabled"/);
 assert.match(yaml,/BILLING_CHECKOUT_ENABLED="false"/);
 assert.match(yaml,/PAYSTACK_LIVE_APPROVED="false"/);
 assert.match(yaml,/--env staging/);
 assert.doesNotMatch(yaml,/wrangler deploy --env production|wrangler secret delete .*--env production/i);
 assert.match(yaml,/edusentia-enterprise-neon-api-staging\.edusentia-enterprise-neon\.workers\.dev/);
 assert.match(yaml,/edusentia_qa_000001/);
 assert.equal(production.PAYSTACK_MODE,"disabled");
 assert.equal(production.BILLING_CHECKOUT_ENABLED,"false");
});
test("TEST secret deletion occurs only after disabled Worker and school smoke check",()=>{
 const deploy=yaml.indexOf("Disable staging TEST billing without changing the operational school");
 const smoke=yaml.indexOf("Verify disabled staging Worker still serves school operations");
 const deletion=yaml.indexOf("Retire only the staging Worker Paystack TEST secret");
 const binding=yaml.indexOf("Verify staging script has no Paystack secret");
 assert.ok(deploy>0&&smoke>deploy&&deletion>smoke&&binding>deletion);
 assert.match(yaml,/workers\\/scripts\\/\\$script_name\\/secrets\\/PAYSTACK_SECRET_KEY\\?url_encoded=true/);
 assert.match(yaml,/curl --silent --show-error --max-time 30 -X DELETE/);
 assert.match(yaml,/Staging-only TEST credential deletion requested/);
 assert.doesNotMatch(yaml,/wrangler secret delete PAYSTACK_SECRET_KEY --env staging --yes/);
 assert.match(yaml,/bindings\.some\(b=>b\.name==="PAYSTACK_SECRET_KEY"\)/);
 assert.match(yaml,/status.*503/);
 assert.match(yaml,/platform\.plan_authorizations/);
});
