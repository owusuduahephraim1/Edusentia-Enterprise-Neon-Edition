import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");

test("Paid reissue repair preserves row locks without granting Worker direct licence updates",()=>{
  const sql=read("database/migrations/0025o_paid_license_reissue_runtime_privilege_fix.sql");
  assert.match(sql,/current_database\(\)<>'edusentia'/);
  assert.match(sql,/0025g_platform_subscription_billing/);
  assert.match(sql,/language plpgsql security invoker/);
  assert.match(sql,/from platform\.billing_orders where id=p_order_id for update/);
  assert.match(sql,/from platform\.plan_authorizations\s+where id=o\.authorization_id and tenant_id=o\.tenant_id;/);
  assert.doesNotMatch(sql,/tenant_id=o\.tenant_id for update/);
  assert.match(sql,/platform\.revoke_plan_authorization\(/);
  assert.match(sql,/previous_code\.status not in\('issued','expired'\)/);
  assert.match(sql,/code_reissue_limit_reached/);
  assert.match(sql,/from platform\.billing_events/);
  assert.match(sql,/revoke all on function platform\.reissue_paid_order_authorization[\s\S]*?from public/);
  assert.doesNotMatch(sql,/grant\s+update\s+on\s+platform\.plan_authorizations/i);
  assert.match(sql,/edusentia_worker_runtime,edusentia_runtime/);
  const roles=read("database/runtime-role.sql");
  assert.match(roles,/grant select on platform\.plan_authorizations/);
  assert.doesNotMatch(roles,/grant (?:select,)?update on platform\.plan_authorizations/);
});

test("Paid code delivery uses a visible recipient-confirmed native link and never sends automatically",()=>{
  const admin=read("frontend/platform-saas-admin.js");
  const html=read("frontend/platform-saas-admin.html");
  assert.match(admin,/id="paPaidMessageReadyLink"/);
  assert.match(admin,/draftLink\.href=link/);
  assert.match(admin,/draftLink\.focus\(\)/);
  assert.match(admin,/recipientInput\.addEventListener\("input",clearDraft\)/);
  assert.match(admin,/https:\/\/wa\.me\//);
  assert.match(admin,/if\(!confirm\("Confirm that "/);
  assert.doesNotMatch(admin,/anchor\.click\(\);anchor\.remove\(\)/);
  assert.match(admin,/id="paPaidReissueError"/);
  assert.match(admin,/inlineError\.textContent=message/);
  assert.match(admin,/expires \(72 hours after issue\)/);
  assert.match(html,/platform-saas-admin\.js\?v=platform-licensing-flow-v1-paid-reissue-20261211-live2/);
  assert.doesNotThrow(()=>new Function(admin));
});

test("Protected owner-only repair neither bypasses billing permissions nor mutates paid orders",()=>{
  const job=read(".github/workflows/paid-code-reissue-master-fix.yml");
  assert.match(job,/workflow_dispatch:/);
  assert.match(job,/APPLY_NIPE_PAID_CODE_REISSUE_ACL_FIX/);
  assert.match(job,/environment: paystack-live-verification/);
  assert.match(job,/EDUSENTIA_PRODUCTION_OWNER_DATABASE_URL/);
  assert.match(job,/ep-green-night-b5ctawee\.c-7\.us-east-2\.aws\.neon\.tech/);
  assert.match(job,/role_db.*edusentia_owner\|edusentia/);
  assert.match(job,/0025o_paid_license_reissue_runtime_privilege_fix\.sql/);
  assert.match(job,/not has_table_privilege\('edusentia_runtime','platform.plan_authorizations','UPDATE'\)/);
  assert.match(job,/test "\$after" = "\$BASELINE_COUNTS"/);
  assert.doesNotMatch(job,/transaction\/initialize|checkout\.paystack|wrangler deploy/);
});
