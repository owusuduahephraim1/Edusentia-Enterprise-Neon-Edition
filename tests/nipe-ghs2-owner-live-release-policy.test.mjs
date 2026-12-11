import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const path=".github/workflows/nipe-ghs2-owner-gated-live-release.yml";
const workflow=fs.readFileSync(path,"utf8");

test("only an explicit owner-dispatched event can initiate checkout deployment",()=>{
 assert.match(workflow,/workflow_dispatch:/);
 assert.match(workflow,/github\.event_name == 'workflow_dispatch'/);
 assert.match(workflow,/github\.ref == 'refs\/heads\/main'/);
 assert.match(workflow,/github\.actor == 'owusuduahephraim1'/);
 assert.match(workflow,/inputs\.confirmation == 'AUTHORIZE_NIPE_GHS2_ONE_CHARGE'/);
 assert.doesNotMatch(workflow,/^\s+push:\s*$/m);
 assert.match(workflow,/group: cloudflare-worker-production/);
});
test("actual deployment job uses the EXISTING reviewer-protected Paystack environment",()=>{
 assert.match(workflow,/owner-approved-live-checkout:/);
 assert.match(workflow,/environment:\s*\n\s+name: paystack-live-verification/);
 assert.match(workflow,/needs: isolated-billing-release-dry-run/);
 assert.match(workflow,/secrets\.PAYSTACK_LIVE_PILOT_SECRET_KEY/);
 assert.match(workflow,/secrets\.PAYSTACK_LIVE_PILOT_WEBHOOK_SECRET/);
 assert.match(workflow,/secrets\.CLOUDFLARE_API_TOKEN/);
});
test("frozen original Worker and only three reviewed billing files",()=>{
 assert.match(workflow,/1a8601922e5f58e7a23ae60ae9bd8895d695c65b/);
 assert.match(workflow,/429af7c9-7a9a-4d89-ab2f-ddf6e0d491f8/);
 for(const file of ["subscription-billing.ts","types.ts","wrangler.jsonc"])
  assert.match(workflow,new RegExp("source/worker/"+(file.endsWith(".ts")?"src/":"")+file.replace(".","\\.")));
 for(const suffix of ["0102_permanent_student_public_aliases",
  "0103_student_public_alias_backup_restore","0104_student_public_alias_release_integrity"])
  assert.ok(workflow.includes(suffix));
 assert.match(workflow,/test "\$changed" = "\$expected"/);
 assert.match(workflow,/student_public_aliases/);
});
test("Live merchant and whsec are required and uploaded only as protected secret bindings",()=>{
 assert.match(workflow,/node source\/scripts\/nipe-paystack-live-readonly-preflight\.mjs/);
 assert.match(workflow,/node source\/scripts\/audit-production-paystack-worker-bindings\.mjs/);
 assert.match(workflow,/node source\/scripts\/nipe-paystack-serving-webhook-readonly-audit\.mjs/);
 assert.match(workflow,/secrets-file "\$secret_file"/);
 assert.match(workflow,/PAYSTACK_SECRET_KEY:process\.env\.PAYSTACK_LIVE_PILOT_SECRET_KEY/);
 assert.match(workflow,/PAYSTACK_WEBHOOK_SECRET:process\.env\.PAYSTACK_LIVE_PILOT_WEBHOOK_SECRET/);
 assert.match(workflow,/fs\.writeFileSync\(process\.env\.RUNNER_TEMP\+"\/nipe-ghs2-live-secrets\.json"/);
 assert.match(workflow,/mode:0o600/);
 assert.match(workflow,/trap cleanup EXIT/);
 assert.doesNotMatch(workflow,/echo "\$PAYSTACK_LIVE_PILOT_SECRET_KEY"/);
});
test("actual Live release strictly scopes checkout to Nipe Enterprise Term for one hour",()=>{
 assert.match(workflow,/upload\.vars\.PAYSTACK_LIVE_PILOT_SCOPE="nis-enterprise-term-ghs2-v1"/);
 assert.match(workflow,/new Date\(Date\.now\(\)\+60\*60\*1000\)/);
 assert.match(workflow,/upload\.vars\.PAYSTACK_MODE="live"/);
 assert.match(workflow,/upload\.vars\.BILLING_CHECKOUT_ENABLED="true"/);
 assert.match(workflow,/upload\.vars\.PAYSTACK_LIVE_APPROVED="true"/);
 assert.match(workflow,/upload\.vars\.PAYSTACK_WEBHOOK_SIGNING_MODE="modern"/);
 assert.match(workflow,/upload\.vars\.PAYSTACK_WEBHOOK_DIAGNOSTIC_ENABLED="false"/);
 assert.match(workflow,/tests\/nipe-live-ghs2-checkout-behavior\.test\.mjs/);
});
test("deployments must pin original 100 percent and support failure rollback",()=>{
 assert.match(workflow,/b\.activeVersionId!=="429af7c9-7a9a-4d89-ab2f-ddf6e0d491f8"/);
 assert.match(workflow,/b\.activeTrafficPercentage!==100/);
 assert.match(workflow,/versions upload/);
 assert.match(workflow,/--strict --keep-vars/);
 assert.match(workflow,/nipe-deploy-before\.json/);
 assert.match(workflow,/nipe-deploy-after-upload\.json/);
 assert.match(workflow,/JSON\.stringify\(a\)!==JSON\.stringify\(b\)/);
 assert.match(workflow,/trap rollback ERR/);
 assert.match(workflow,/versions deploy/);
 assert.match(workflow,/--version-tag "\$tag@100%"/);
 assert.match(workflow,/"\$RELEASE_ORIGINAL_VERSION@100%"/);
 assert.match(workflow,/ROLLBACK_FAILED/);
});
test("signed probe is never a fake charge or provider-delivery claim",()=>{
 assert.match(workflow,/JSON\.stringify\(\{event:"ping"/);
 assert.match(workflow,/createHmac\("sha512",process\.env\.PAYSTACK_LIVE_PILOT_WEBHOOK_SECRET\)/);
 assert.match(workflow,/Paystack-Signature/);
 assert.match(workflow,/data\?\.ignored===true/);
 assert.match(workflow,/NOT Paystack-origin/);
 assert.doesNotMatch(workflow,/event:"charge\.success"/);
 assert.doesNotMatch(workflow,/transaction\/initialize/);
});
test("release tests do not run real payments in PRs",()=>{
 assert.match(workflow,/isolated-billing-release-dry-run:/);
 assert.match(workflow,/wrangler deploy --dry-run/);
 assert.match(workflow,/npm run check:worker/);
 assert.match(workflow,/node --test/);
});
