import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const migration=source('database/migrations/0025n_automatic_public_school_codes.sql');
const registration=source('database/migrations/0025h_registration_contact_email.sql');
const routes=source('worker/src/platform-routes.ts');
const ui=source('frontend/platform-saas-admin.js');

test('public short codes automatically allocate only at protected tenant creation',()=>{
  assert.match(migration,/create trigger tenant_public_code_insert\s+before insert on platform\.tenant_control/i);
  assert.match(migration,/new\.registration_id is null/i);
  assert.match(migration,/platform\.school_prefix\(reg\.school_name\)/i);
  assert.match(migration,/extract\(year from reg\.created_at at time zone 'Africa\/Accra'\)/i);
  assert.match(migration,/pg_advisory_xact_lock\(/i);
  assert.match(migration,/school_public_code_reservations/i);
  assert.match(migration,/public_school_code_is_immutable/i);
  assert.match(migration,/public_school_code_is_permanent/i);
  assert.match(migration,/school_public_code_exhausted/i);
  assert.match(migration,/revoke all on platform\.school_public_code_reservations from edusentia_worker_runtime/i);
  assert.match(migration,/unique index if not exists platform_tenant_control_public_code_uidx/i);
});
test('canonical IDs and protected approval are not weakened',()=>{
  assert.match(registration,/v_code:=platform\.next_tenant_code\(r\.school_name\)/);
  assert.match(registration,/insert into app\.tenants\(id,code,name/i);
  assert.match(registration,/insert into platform\.tenant_control\(tenant_id,registration_id,tenant_code/i);
  assert.match(routes,/select platform\.approve_registration\(/);
  assert.match(routes,/public_school_code from platform\.tenant_control/);
  assert.match(routes,/return json\(\{\.\.\.approved,public_school_code:/);
  assert.doesNotMatch(routes,/where public_school_code=.*tenantId/i);
});
test('super admin sees both short and canonical codes and cannot force a client alias',()=>{
  assert.match(ui,/function publicSchoolIdentity\(tenant\)/);
  assert.match(ui,/tenant\?\.public_school_code\|\|""/);
  assert.match(ui,/System: <code>/);
  assert.match(ui,/publicSchoolIdentity\(t\)/);
  assert.match(ui,/School "\+publicCode\+" registered automatically/);
  assert.doesNotMatch(ui,/Number\(t\.license_grace_days\|\|0\)/);
  assert.match(ui,/Number\(reg\.initial_license_grace_days\?\?14\)/);
});
test('the public alias is never substituted for canonical school routing or student admission',()=>{
  const tenantDb=source('worker/src/tenant-db.ts');
  assert.match(tenantDb,/tenant_code|tenantCode/);
  assert.doesNotMatch(tenantDb,/public_school_code/);
  const provisioner=source('worker/src/provisioning.ts');
  assert.match(provisioner,/tenantDatabaseName\(String\(t\.tenant_code\)\)/);
  assert.match(provisioner,/tc\.public_school_code/);
  assert.match(provisioner,/app\.configure_student_public_school_code/);
  assert.doesNotMatch(provisioner,/tenantDatabaseName\(String\(t\.public_school_code\)\)/);
  const auth=source('worker/src/auth.ts');
  assert.match(auth,/public_school_code=/);
  assert.match(auth,/canonicalCode/);
  assert.match(auth,/resolve_login_route/);
  assert.match(auth,/tokenTenantCode/);
  assert.match(routes,/resolve_public_school/);
  assert.doesNotMatch(migration,/update\s+public\.students\b/i);
  assert.doesNotMatch(migration,/update\s+platform\.tenant_control\s+set\s+tenant_code/i);
  assert.doesNotMatch(migration,/insert\s+into\s+public\.students\b/i);
});

test('production deployment fails closed until backup recovery gate and 0025n schema attestation pass',()=>{
  const wf=source('.github/workflows/deploy-worker.yml');
  const backup=wf.indexOf('Require current verified encrypted school backups and non-destructive recovery tests');
  const schema=wf.indexOf('Require owner-installed automatic school public-code schema before Worker release');
  const install=wf.indexOf('Install production Neon schema and verify all tenants without rotating live credentials');
  assert.ok(backup>0&&schema>backup&&install>schema,'backup and owner schema gates must precede production migrations');
  assert.match(wf,/0025n_automatic_public_school_codes/);
  assert.match(wf,/to_regclass\('platform\.school_public_code_reservations'\)/);
  assert.match(wf,/platform\.tenant_control/);
  assert.match(wf,/tenant_public_code_insert/);
  assert.match(wf,/school_public_code_immutable/);
  assert.match(wf,/public_school_code/);
  assert.match(wf,/edusentia_nis_000001/);
  assert.match(wf,/Install and attest 0025n using the protected database-owner release/);
});
