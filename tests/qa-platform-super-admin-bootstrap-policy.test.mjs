import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {execFileSync} from "node:child_process";

const js=readFileSync("scripts/paystack-qa-platform-super-admin-provision.mjs","utf8");
const workflow=readFileSync(".github/workflows/paystack-qa-platform-super-admin-bootstrap.yml","utf8");
const auth=readFileSync("worker/src/platform-auth.ts","utf8");
const migration=readFileSync("database/migrations/0018_platform_super_admin_functions.sql","utf8");

test("Protected Platform QA provisioning script parses safely without credentials or external connections",()=>{
  assert.doesNotThrow(()=>execFileSync(process.execPath,["--check",
    "scripts/paystack-qa-platform-super-admin-provision.mjs"],{stdio:"pipe",timeout:10000}));
});
test("One-time bootstrap is opt-in only on the protected PR and exact environment",()=>{
  assert.match(workflow,/vars\.PAYSTACK_QA_PLATFORM_ADMIN_PR_ENABLED == 'true'/);
  assert.match(workflow,/environment: paystack-qa-bootstrap/);
  assert.match(workflow,/github\.head_ref == 'feat\/school-subscription-paystack-checkout'/);
  assert.match(workflow,/secrets\.PAYSTACK_QA_PLATFORM_ADMIN_PASSWORD/);
  assert.match(workflow,/secrets\.PAYSTACK_QA_OWNER_DATABASE_URL/);
  assert.doesNotMatch(workflow,/workflow_dispatch:/);
});
test("Synthetic Platform Administrator never shares the school Administrator password",()=>{
  assert.match(js,/PAYSTACK_QA_PLATFORM_ADMIN_PASSWORD/);
  assert.match(js,/PAYSTACK_QA_ADMIN_PASSWORD/);
  assert.match(js,/password===schoolPassword/);
  assert.match(js,/Array\.from\(password\)\.length<8/);
  assert.match(js,/PAYSTACK_QA_IDENTITIES_PR_ENABLED/);
  assert.match(js,/PAYSTACK_QA_ADMIN_ROTATE_PR_ENABLED/);
});
test("Master bootstrap refuses another database, users, schools, admins, orders, sessions, or licence state",()=>{
  assert.match(js,/ep-dark-band-bebb71rp\.c-9\.us-east-2\.aws\.neon\.tech/);
  assert.match(js,/edusentia_owner/);
  assert.match(js,/u\.pathname!=="\/edusentia"/);
  assert.match(js,/QA_EDUSENTIA_BILLING/);
  assert.match(js,/license_status='pending_activation'/);
  for(const key of ["other_schools","unexpected_routes","master_users",
    "master_credentials","platform_admins","platform_challenges",
    "platform_sessions","orders","authorizations"]){
    assert.match(js,new RegExp("scope\\."+key));
  }
  assert.match(js,/public\.teachers/);
  assert.match(js,/public\.students/);
  assert.match(js,/app\.students/);
});
test("The platform uses the existing one-time secured bootstrap and mandatory MFA",()=>{
  assert.match(js,/platform\.bootstrap_first_super_admin\(/);
  assert.match(js,/String\(result\?\.result\?\.role\)!=="platform_super_admin"/);
  assert.match(js,/result\?\.result\?\.mfa_required!==true/);
  assert.match(js,/after\.license_status!=="pending_activation"/);
  assert.match(auth,/row\.role!=="platform_super_admin"/);
  assert.match(auth,/row\.mfa_required!==true/);
  assert.match(migration,/if exists\(select 1 from platform\.admins limit 1\)/);
  assert.match(migration,/insert into platform\.admins\(user_id,role,active,mfa_required\)/);
  assert.doesNotMatch(js,/insert into platform\.billing_orders|update platform\.tenant_control|insert into public\.teachers/i);
});
