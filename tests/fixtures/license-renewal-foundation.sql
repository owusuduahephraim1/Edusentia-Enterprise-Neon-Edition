-- Disposable PostgreSQL 17 only. Use the exact master renewal migration under test.
\i tests/fixtures/subscription-billing-schema-foundation.sql
alter table platform.tenant_control
  add column status text not null default 'active',
  add column database_state text not null default 'isolated_ready',
  add column license_status text not null default 'active',
  add column license_expires_at timestamptz not null default (now()+interval '12 days'),
  add column tenant_code text not null default 'TEST-000001';
-- Existing restricted Worker-login wrapper, tested as the active renewal role.
create role edusentia_worker_login login nosuperuser nocreatedb nocreaterole inherit nobypassrls;
grant edusentia_worker_runtime to edusentia_worker_login with admin false, inherit true, set true;
-- The production plan authorization record includes code expiry; fixture keeps it explicit.
alter table platform.plan_authorizations add column expires_at timestamptz not null default (now()+interval '72 hours');
alter table platform.admin_audit_events add column actor_user_id uuid;
alter table platform.admin_audit_events add column target_type text;
alter table platform.admin_audit_events add column target_id text;
alter table platform.admin_audit_events add column details jsonb;
create table platform.admins(user_id uuid primary key references authn.users(id),
  active boolean not null,role text not null,mfa_required boolean not null);
insert into platform.admins values('22222222-2222-4222-8222-222222222222',true,'platform_super_admin',true);
insert into platform.tenant_control(tenant_id,plan_code)
 values('11111111-1111-4111-8111-111111111111','professional');
insert into app.schema_migrations(version) values('0025k_platform_billing_addon_catalog_read');
