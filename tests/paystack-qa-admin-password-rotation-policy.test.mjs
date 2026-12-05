import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {execFileSync} from "node:child_process";

const script=readFileSync("scripts/paystack-qa-admin-password-rotate.mjs","utf8");
const workflow=readFileSync(".github/workflows/paystack-qa-admin-password-rotate.yml","utf8");

test("QA rotation script parses without executing credentials or database queries",()=>{
  execFileSync(process.execPath,["--check","scripts/paystack-qa-admin-password-rotate.mjs"],{
    stdio:"pipe",timeout:10000
  });
});
test("An explicit repository opt-in and protected GitHub secrets are mandatory for rotation",()=>{
  assert.match(workflow,/vars\.PAYSTACK_QA_ADMIN_ROTATE_PR_ENABLED == 'true'/);
  assert.match(workflow,/environment: paystack-qa-bootstrap/);
  assert.match(workflow,/secrets\.PAYSTACK_QA_OWNER_DATABASE_URL/);
  assert.match(workflow,/secrets\.PAYSTACK_QA_ADMIN_PASSWORD/);
  assert.match(workflow,/PAYSTACK_QA_IDENTITIES_PR_ENABLED/);
  assert.doesNotMatch(workflow,/workflow_dispatch:/);
});
test("QA password rotation refuses another host, wrong role, any real school or payment order",()=>{
  assert.match(script,/ep-dark-band-bebb71rp\.c-9\.us-east-2\.aws\.neon\.tech/);
  assert.match(script,/edusentia_owner/);
  assert.match(script,/edusentia_qa_000001/);
  assert.match(script,/QA_EDUSENTIA_BILLING/);
  assert.match(script,/license_status='pending_activation'/);
  assert.match(script,/other_schools/);
  assert.match(script,/other_routes/);
  assert.match(script,/from platform\.billing_orders/);
  assert.match(script,/Number\(t\.users\)!==1/);
  assert.match(script,/Number\(t\.teachers\)!==0/);
  assert.match(script,/Number\(t\.pupils\)!==0/);
});
test("QA rotation requires a new password and revokes pending sessions and stale MFA",()=>{
  assert.match(script,/Array\.from\(next\)\.length<8/);
  assert.match(script,/timingSafeEqual\(candidate,/);
  assert.match(script,/set revoked_at=coalesce\(revoked_at,now\(\)\)/);
  assert.match(script,/set used_at=coalesce\(used_at,now\(\)\)/);
  assert.match(script,/set disabled_at=coalesce\(disabled_at,now\(\)\)/);
  assert.match(script,/password_changed_at=now\(\)/);
  assert.doesNotMatch(script,/insert into authn\.users|insert into public\.teachers|insert into platform\.billing_orders/);
});
