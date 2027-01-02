-- Apply once on the control database before deploying the Worker.
begin;
create table if not exists platform.school_login_domains (
  tenant_id uuid primary key,
  fallback text not null unique check (fallback ~ '^[a-z0-9]{1,63}\.edusentia\.com$'),
  configured text unique check (configured=lower(configured) and configured<>''),
  changed_by uuid not null,
  changed_at timestamptz not null default now()
);
-- Also support test installations of the earlier draft schema.
alter table platform.school_login_domains add column if not exists configured text unique;
-- Retain allocations after deletion to prevent reassignment of old login names.
create table if not exists platform.school_logins (
  login text primary key check (login=lower(login)),
  tenant_id uuid not null,
  user_id uuid not null,
  original text,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  unique (tenant_id,user_id)
);
revoke all on platform.school_login_domains, platform.school_logins from public;
grant select,insert,update on platform.school_login_domains to edusentia_worker_runtime;
grant select,insert,delete on platform.school_logins to edusentia_worker_runtime;
commit;
