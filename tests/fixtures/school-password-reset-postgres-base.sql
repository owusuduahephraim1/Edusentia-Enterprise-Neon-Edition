-- Disposable PostgreSQL 17 ONLY; synthetic accounts and schemas.
create extension if not exists pgcrypto;
create role edusentia_worker_runtime;
create schema app;
create schema platform;
create table app.schema_migrations(version text primary key);
create table platform.school_registrations(
 id uuid primary key,contact_email text not null
);
create table platform.tenant_control(
 tenant_id uuid primary key,registration_id uuid not null references platform.school_registrations(id),
 tenant_code text not null,public_school_code text,
 school_name text not null,admin_email text not null,
 database_state text not null,status text not null
);
create table platform.login_directory(
 tenant_id uuid not null,email_normalized text not null,role_hint text not null,active boolean not null
);
create table platform.tenant_admin_handoff_tokens(
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid not null,token_hash text not null unique,
 purpose text not null,admin_email text not null,
 created_by uuid,created_at timestamptz not null default now(),
 expires_at timestamptz not null,used_at timestamptz
);
revoke all on platform.tenant_admin_handoff_tokens from public;
grant update on platform.tenant_admin_handoff_tokens to edusentia_worker_runtime;
