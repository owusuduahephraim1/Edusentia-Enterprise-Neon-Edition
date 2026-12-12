import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const file="database/migrations/0025p_paid_license_provisioning_invariant.sql";
const sql=fs.readFileSync(file,"utf8");
const worker=fs.readFileSync("worker/src/school-access.ts","utf8");
const ui=fs.readFileSync("frontend/platform-saas-admin.js","utf8");

test("new ready tenant does not receive paid academic access from provisioning alone",()=>{
  assert.match(sql,/create or replace function platform\.mark_isolated_tenant_ready\(/i);
  assert.match(sql,/security definer set search_path=platform,app,pg_catalog/i);
  assert.match(sql,/v_next_license_status:=case/i);
  assert.match(sql,/when not t\.requires_paid_activation or exists\(/i);
  assert.match(sql,/else 'pending_activation'/i);
  assert.match(sql,/update platform\.tenant_control set [^\n]*license_status=v_next_license_status/i);
  assert.match(sql,/update app\.tenant_licenses set status=v_next_license_status/i);
  assert.doesNotMatch(sql,/update platform\.tenant_control set [^\n]*license_status='active'/i);
  assert.doesNotMatch(sql,/update app\.tenant_licenses set status='active'/i);
});
test("paid proof requires a matching activated order and used authorization",()=>{
  const check=String.raw`bo.tenant_id=t.tenant_id and bo.status='active'`;
  assert.ok(sql.includes(check));
  for(const fragment of [
    "bo.tenant_id=t.tenant_id",
    "bo.status='active'",
    "pa.tenant_id=t.tenant_id",
    "pa.status='used'",
    "pa.to_plan_code=t.plan_code",
    "pa.license_starts_at=t.license_started_at",
    "pa.license_expires_at=t.license_expires_at",
    "bo.plan_code=t.plan_code",
    "bo.period_type=t.license_period_type",
  ])assert.ok(sql.includes(fragment),fragment);
  assert.match(worker,/bo\.status='active'/);
  assert.match(worker,/pa\.status='used'/);
  assert.match(worker,/paid_activation_active/);
});
test("corrective backfill applies only to unpaid paid-gated tenants and not grandfathered Nipe",()=>{
  assert.match(sql,/WITH unverified_paid AS \(/);
  assert.match(sql,/tc\.requires_paid_activation\s+AND tc\.license_status='active'/);
  assert.match(sql,/NOT EXISTS \([\s\S]*?bo\.tenant_id=tc\.tenant_id AND bo\.status='active'/);
  assert.match(sql,/UPDATE platform\.tenant_control tc\s+SET license_status='pending_activation'/);
  assert.match(sql,/UPDATE app\.tenant_licenses l\s+SET status='pending_activation'/);
  assert.match(sql,/tc\.requires_paid_activation\s+AND tc\.license_status='pending_activation'/);
  assert.doesNotMatch(sql,/delete from platform\.tenant_control|drop database|truncate|PAYSTACK_SECRET_KEY/i);
  assert.match(sql,/^BEGIN;/m);
  assert.match(sql,/^COMMIT;/m);
  assert.match(sql,/0025p_paid_license_provisioning_invariant/);
});
test("platform tenant list distinguishes provisioned school status from paid licence status",()=>{
  assert.match(ui,/Awaiting paid activation/);
  assert.match(ui,/t\.requires_paid_activation/);
  assert.match(ui,/t\.license_status/);
  assert.match(ui,/esc\(t\.plan_code\)/);
});

test("owner-only repair cannot use a pooled URL, wrong branch or unapproved payment environment",()=>{
  const y=fs.readFileSync(".github/workflows/controlled-frihands-unpaid-license-repair.yml","utf8");
  assert.match(y,/environment: paystack-live-verification/);
  assert.match(y,/REPAIR_FRIHANDS_PENDING_PAID_LICENSE/);
  assert.match(y,/GITHUB_ACTOR.*owusuduahephraim1/);
  assert.match(y,/GITHUB_REF.*refs\/heads\/main/);
  assert.match(y,/GITHUB_EVENT_NAME.*workflow_dispatch/);
  assert.match(y,/EXPECTED_PRODUCTION_BRANCH: br-billowing-sun-b5jctvmk/);
  assert.match(y,/EDUSENTIA_PRODUCTION_OWNER_DATABASE_URL/);
  assert.match(y,/u\.hostname!==process\.env\.EXPECTED_PRIMARY_HOST/);
  assert.match(y,/app\.schema_migrations/);
  assert.match(y,/BEFORE_FINANCIAL_COUNTS/);
  assert.match(y,/BEFORE_NIPE_FINGERPRINT/);
  assert.doesNotMatch(y,/PAYSTACK_SECRET_KEY|--env production|create database|api\/billing\/checkout/);
});
