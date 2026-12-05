import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const workflow=readFileSync(".github/workflows/paystack-staging-readiness.yml","utf8");
const roleStep=workflow.slice(
  workflow.indexOf("      - name: Confirm Platform Super Admin AAL2"),
  workflow.indexOf("      - name: Verify QA add-on catalogue")
);

test("Platform MFA prerequisite uses isolated read-only QA auditor and checks real AAL2",()=>{
  assert.ok(roleStep.length>500);
  assert.match(workflow,/environment: teacher-library-staging/);
  assert.match(workflow,/TEACHER_STAGING_ADMIN_NEON_URL: \$\{\{ secrets\.TEACHER_STAGING_ADMIN_NEON_URL \}\}/);
  assert.match(roleStep,/psql "\$TEACHER_STAGING_ADMIN_NEON_URL"/);
  assert.match(roleStep,/qa\.platform\.admin@example\.test/);
  assert.match(roleStep,/role='platform_super_admin' and a\.mfa_required/);
  assert.match(roleStep,/f\.verified_at is not null and f\.disabled_at is null/);
  assert.match(roleStep,/s\.assurance_level=2 and s\.revoked_at is null/);
  assert.match(roleStep,/s\.expires_at>now\(\)/);
});

test("No payment verification or approval can start while synthetic licence is pending or any order exists",()=>{
  assert.match(roleStep,/license_status='pending_activation'/);
  assert.match(roleStep,/requires_paid_activation/);
  assert.match(roleStep,/from platform\.billing_orders/);
  assert.match(roleStep,/from platform\.plan_authorizations/);
  assert.match(roleStep,/where tenant_code<>'QA_EDUSENTIA_BILLING'/);
  assert.match(roleStep,/\[ "\$result" != "1\|1\|1\|t\|0\|0\|1\|0" \]/);
  assert.match(roleStep,/payment tests must remain blocked/);
  assert.doesNotMatch(roleStep,/\b(?:insert|update|delete|grant|alter|truncate)\s+(?:into|from|table|platform\.)/i);
});

test("Readiness requires the QA platform step before catalogue and storage inventory",()=>{
  const idx=workflow.indexOf("      - name: Confirm Platform Super Admin AAL2");
  const addons=workflow.indexOf("      - name: Verify QA add-on catalogue");
  const cloudflare=workflow.indexOf("      - name: Read-only Cloudflare staging Pages");
  assert.ok(idx>=0&&addons>idx&&cloudflare>addons);
});
