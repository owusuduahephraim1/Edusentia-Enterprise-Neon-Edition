-- Synthetic-only fixture for the master billing migration. No Neon credentials.
create schema app;
create schema authn;
create schema platform;
create role edusentia_worker_runtime;
-- Production Worker DATABASE_URL uses this role, not edusentia_worker_runtime.
create role edusentia_runtime;
grant usage on schema platform to edusentia_runtime, edusentia_worker_runtime;
create table app.tenants(id uuid primary key);
create table authn.users(id uuid primary key);
create table app.schema_migrations(version text primary key);
create table app.release_identity(edition text primary key,schema_version text not null);
insert into app.release_identity values ('Edusentia Enterprise Neon Edition','0025');
create table platform.license_plans(
  code text primary key,name text not null,active boolean default true,sort_order integer default 100
);
create table platform.plan_authorizations(
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references app.tenants(id),
  code_hash text not null unique,code_hint text not null,
  status text not null default 'issued',to_plan_code text not null,
  license_period_type text not null,license_period_label text not null,
  license_starts_at timestamptz not null,license_expires_at timestamptz not null,
  license_grace_days integer not null default 14
);
create table platform.admin_audit_events(id bigint generated always as identity primary key,action text);
create table platform.tenant_control(tenant_id uuid primary key,plan_code text not null);
create or replace function platform.issue_plan_authorization(
 p_tenant_id uuid,p_actor uuid,p_plan_code text,p_period_type text,p_period_label text,
 p_starts_at timestamptz,p_expires_at timestamptz,p_grace_days integer,
 p_code_hash text,p_code_hint text,p_valid_until timestamptz,p_reason text
) returns jsonb language plpgsql as $fn$
declare auth_id uuid;
begin
 insert into platform.plan_authorizations(tenant_id,code_hash,code_hint,to_plan_code,license_period_type,license_period_label,license_starts_at,license_expires_at)
 values(p_tenant_id,p_code_hash,p_code_hint,p_plan_code,p_period_type,p_period_label,p_starts_at,p_expires_at)
 returning id into auth_id;
 return jsonb_build_object('authorization_id',auth_id);
end;
$fn$;
-- Synthetic stand-in for the existing authorized revoke RPC. Production uses
-- the MFA-backed original in 0022_reference_control_operations.sql.
create or replace function platform.revoke_plan_authorization(
  p_authorization_id uuid,p_tenant_id uuid,p_actor uuid,p_reason text
) returns jsonb language plpgsql as $fn$
begin
  update platform.plan_authorizations set status='revoked'
  where id=p_authorization_id and tenant_id=p_tenant_id and status='issued';
  if not found then raise exception 'only_an_unused_code_can_be_revoked' using errcode='55000'; end if;
  return jsonb_build_object('ok',true,'status','revoked');
end;
$fn$;
insert into app.tenants values('11111111-1111-4111-8111-111111111111');
insert into authn.users values('22222222-2222-4222-8222-222222222222');
insert into platform.license_plans(code,name,sort_order) values ('starter','Starter',1),('professional','Professional',2),('enterprise','Enterprise',3);
