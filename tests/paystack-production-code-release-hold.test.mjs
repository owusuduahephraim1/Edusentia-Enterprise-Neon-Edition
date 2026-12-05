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
 assert.match(pipeline,/\[g-m\]/);
 assert.match(pipeline,/0025m_license_renewal_runtime_grants/);
 assert.match(pipeline,/license-renewal-centre/);
 assert.match(pipeline,/license-activation-window/);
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

test("billing push detection is not vulnerable to grep -q SIGPIPE under pipefail",()=>{
 assert.match(pipeline,/changed_files="\$\(git diff --name-only/);
 assert.match(pipeline,/<<< "\$changed_files"/);
 assert.doesNotMatch(pipeline,/if git diff --name-only "\$PUSH_BEFORE" "\$GITHUB_SHA" \|/);
 assert.match(pipeline,/worker\/src\/\(routes\|platform-routes\|school-access/);
});
test("owner-only master migrations and catalogue ACL are required before runtime migration",()=>{
 const prerequisite=pipeline.indexOf("Require owner-installed subscription master migrations before runtime deployment");
 const installer=pipeline.indexOf("Install production Neon schema and verify all tenants without rotating live credentials");
 assert.ok(prerequisite>0&&installer>prerequisite);
 for(const migration of ["0025g_platform_subscription_billing","0025h_registration_contact_email","0025i_platform_billing_addons","0025j_registration_applicant_identity","0025k_platform_billing_addon_catalog_read"]){
   assert.ok(pipeline.includes(migration));
 }
 assert.match(pipeline,/current_user=\x27edusentia_runtime\x27/);
 assert.match(pipeline,/has_table_privilege\(\x27edusentia_worker_runtime\x27/);
 assert.match(pipeline,/Owner-required billing master migrations or least-privilege ACL missing/);
});

test("owner-only renewal migration gate runs before runtime and remains in a separate release",()=>{
 const gate=pipeline.indexOf("Require owner-installed subscription master migrations before runtime deployment");
 const installer=pipeline.indexOf("Install production Neon schema and verify all tenants");
 assert.ok(gate>0&&installer>gate);
 assert.match(pipeline,/0025l_license_renewal_management/);
 assert.match(pipeline,/has_function_privilege\('edusentia_worker_runtime'/);
 assert.match(pipeline,/license_renewal_proposals/);
 assert.match(pipeline,/edusentia_owner/);
});
