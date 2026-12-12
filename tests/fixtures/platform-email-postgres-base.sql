-- Disposable PostgreSQL 17 only. DO NOT run on production.
create extension if not exists pgcrypto;
create role edusentia_runtime;
create role edusentia_worker_runtime;
create schema if not exists app;
create schema if not exists platform;
create table app.schema_migrations(version text primary key);
create table platform.school_registrations(
 id uuid primary key,school_name text not null,contact_email text not null,
 status text not null default 'pending'
);
create table platform.registration_applicant_accounts(
 registration_id uuid primary key references platform.school_registrations(id),
 verified_at timestamptz,password_hash text
);
create table platform.tenant_control(
 tenant_id uuid primary key,tenant_code text not null,school_name text not null,
 admin_email text not null,status text not null default 'active',
 requires_paid_activation boolean not null default false,
 license_status text not null default 'pending_activation',
 plan_code text not null default 'starter',
 license_started_at timestamptz,license_expires_at timestamptz,
 license_period_type text not null default 'academic_term',
 license_period_label text not null default 'Term 1'
);
create table platform.billing_orders(
 id uuid primary key,tenant_id uuid not null references platform.tenant_control(tenant_id),
 reference text not null,plan_code text not null,period_type text not null,
 amount_minor integer not null,currency text not null default 'GHS',
 status text not null,verified_at timestamptz,authorization_id uuid,
 authorized_at timestamptz
);
create table platform.plan_authorizations(
 id uuid primary key,tenant_id uuid not null,to_plan_code text not null,
 status text not null,license_starts_at timestamptz not null,
 license_expires_at timestamptz not null
);
create table platform.admins(user_id uuid primary key,active boolean not null,
 role text not null,mfa_required boolean not null);
create table platform.admin_audit_events(
 actor_user_id uuid,action text,target_type text,target_id text,details jsonb
);
