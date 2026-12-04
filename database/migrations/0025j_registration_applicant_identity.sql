begin;
-- Master control-plane applicant identities. No tenant privileges are granted.
-- Installed only by the protected master migration gate; not a tenant migration.
create table if not exists platform.registration_applicant_accounts (
  registration_id uuid primary key references platform.school_registrations(id) on delete cascade,
  email_normalized text not null,
  verification_token_hash text,
  verification_expires_at timestamptz,
  verification_sent_at timestamptz,
  verification_send_count integer not null default 0 check (verification_send_count between 0 and 10),
  verified_at timestamptz,
  password_hash text,
  password_salt text,
  credential_transferred_at timestamptz,
  session_token_hash text,
  session_expires_at timestamptz,
  failed_login_attempts integer not null default 0 check (failed_login_attempts between 0 and 20),
  locked_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint applicant_password_verified check (
    (password_hash is null and password_salt is null)
    or (password_hash is not null and password_salt is not null and verified_at is not null)
  ),
  constraint applicant_session_requires_password check (
    session_token_hash is null or (password_hash is not null and verified_at is not null)
  )
);
create index if not exists registration_applicant_email_idx
  on platform.registration_applicant_accounts(email_normalized);
create unique index if not exists registration_applicant_verification_token_idx
  on platform.registration_applicant_accounts(verification_token_hash)
  where verification_token_hash is not null;
create unique index if not exists registration_applicant_session_token_idx
  on platform.registration_applicant_accounts(session_token_hash)
  where session_token_hash is not null;

revoke all on platform.registration_applicant_accounts from public;
grant select,insert,update on platform.registration_applicant_accounts to edusentia_worker_runtime;
comment on table platform.registration_applicant_accounts is
  'Email-verified preapproval applicants: no tenant login/session rights; secrets hashed and held only in master.';

insert into app.schema_migrations(version) values ('0025j_registration_applicant_identity')
  on conflict do nothing;
commit;
