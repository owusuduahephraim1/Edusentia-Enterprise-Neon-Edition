-- PROPOSED MASTER-ONLY SQL, intentionally NOT in database/migrations.
-- No installation is authorized by this PR. Review + install separately
-- with the approved QA owner first; production owner action requires a
-- separate protected code/data-release window and verified backups.
--
-- Outbox rows contain no raw verification URL, token or password. The
-- future Worker derives the 64-hex token from registration UUID, delivery
-- UUID and SESSION_PEPPER. Email/address/school name are joined only from
-- existing master registration, subject to the same access controls.
begin;

do $guard$
begin
  if current_user not in ('edusentia_owner','postgres') then
    raise exception 'applicant_outbox_requires_master_owner' using errcode='42501';
  end if;
  if current_database()<>'edusentia'
     or not exists(select 1 from app.schema_migrations
       where version='0025j_registration_applicant_identity') then
    raise exception 'applicant_identity_master_prerequisite_missing' using errcode='55000';
  end if;
end
$guard$;

create table if not exists platform.applicant_verification_deliveries (
  id uuid primary key,
  registration_id uuid not null references platform.school_registrations(id) on delete cascade,
  status text not null default 'queued' check (
    status in ('queued','sending','retry','accepted','suppressed','failed','cancelled','expired')
  ),
  attempts integer not null default 0 check (attempts between 0 and 5),
  next_attempt_at timestamptz not null default now(),
  lease_until timestamptz,
  lease_token uuid,
  provider_email_id text,
  accepted_at timestamptz,
  terminal_code text check (char_length(terminal_code)<=48),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint applicant_delivery_lease_check check (
    status<>'sending' or lease_until is not null
  )
);

-- At most one queued/in-flight verification delivery per registration.
-- New human-authorized resends can supersede accepted/terminal deliveries
-- after enforcing 90s cooldown and five-request (24h recovery) policies.
create unique index if not exists applicant_verification_active_delivery_idx
  on platform.applicant_verification_deliveries(registration_id)
  where status in ('queued','sending','retry');

create unique index if not exists applicant_verification_provider_id_idx
  on platform.applicant_verification_deliveries(provider_email_id)
  where provider_email_id is not null;
create index if not exists applicant_verification_due_idx
  on platform.applicant_verification_deliveries(next_attempt_at,created_at)
  where status in ('queued','retry');

-- Explicitly associate the currently valid single-use verification digest
-- with the delivery identity. A cancelled/superseded delivery must never
-- be allowed to reset an account's verification hash.
alter table platform.registration_applicant_accounts
  add column if not exists verification_delivery_id uuid
    references platform.applicant_verification_deliveries(id) on delete set null;
alter table platform.registration_applicant_accounts
  add column if not exists email_suppressed_at timestamptz;
alter table platform.registration_applicant_accounts
  add column if not exists email_suppression_reason text;

-- Svix message IDs are unique. Do not save signed payload contents, personal
-- email addresses, verification URLs, verification tokens or provider secrets.
create table if not exists platform.applicant_verification_webhook_events (
  event_id text primary key,
  provider_email_id text not null,
  event_type text not null check (
    event_type in ('email.bounced','email.complained','email.suppressed','email.failed')
  ),
  received_at timestamptz not null default now(),
  constraint applicant_delivery_webhook_id_len check (
    char_length(event_id) between 1 and 180 and char_length(provider_email_id) between 1 and 160
  )
);
create index if not exists applicant_webhook_provider_id_idx
  on platform.applicant_verification_webhook_events(provider_email_id);

revoke all on platform.applicant_verification_webhook_events from public;
grant select,insert on platform.applicant_verification_webhook_events
  to edusentia_worker_runtime;
revoke update,delete,truncate on platform.applicant_verification_webhook_events
  from edusentia_worker_runtime;


revoke all on platform.applicant_verification_deliveries from public;
grant select,insert,update on platform.applicant_verification_deliveries
  to edusentia_worker_runtime;
revoke delete,truncate on platform.applicant_verification_deliveries
  from edusentia_worker_runtime;

comment on table platform.applicant_verification_deliveries is
  'Uninstalled proposal. Durable applicant verification dispatch leases, provider identity and bounded retries. No plaintext tokens/passwords.';

insert into app.schema_migrations(version)
  values('0025n_applicant_verification_outbox') on conflict do nothing;
commit;
