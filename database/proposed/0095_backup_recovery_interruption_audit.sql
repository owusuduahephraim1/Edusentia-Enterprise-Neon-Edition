-- PROPOSED TENANT-ONLY, QA FIRST. Must be installed after 0092.
-- No automatic mutation of old recovery records or original backup exports.
-- Implements honest 'interrupted' state and explicit audited administrator review.
begin;

alter table public.recovery_test_runs
  drop constraint if exists recovery_test_runs_status_check;
alter table public.recovery_test_runs
  add constraint recovery_test_runs_status_check
  check (status in ('processing','passed','failed','interrupted'));

create table if not exists public.backup_recovery_reconciliation_events (
  id uuid primary key default gen_random_uuid(),
  recovery_test_id uuid not null unique
    references public.recovery_test_runs(id) on delete restrict,
  backup_export_id uuid not null
    references public.backup_exports(id) on delete restrict,
  requested_by uuid not null,
  previous_status text not null check (previous_status='processing'),
  new_status text not null check (new_status='interrupted'),
  original_started_at timestamptz not null,
  original_notes text,
  reason_code text not null check
    (reason_code in ('legacy_worker_exit_unconfirmed','legacy_cpu_limit_suspected','operator_confirmed_worker_exit')),
  outcome_classification text not null default 'execution_incomplete'
    check (outcome_classification='execution_incomplete'),
  recorded_at timestamptz not null default now()
);
revoke all on public.backup_recovery_reconciliation_events from public;
alter table public.backup_recovery_reconciliation_events enable row level security;

-- Once recorded, the per-run reconciliation evidence is append-only even to
-- accidental owner UPDATE/DELETE paths. Administrative repair requires a
-- separate explicitly reviewed migration rather than silent history edits.
create or replace function public.backup_recovery_reconciliation_immutable()
returns trigger language plpgsql security invoker
set search_path=public,pg_catalog
as $fn$
begin
  raise exception 'Historical recovery reconciliation evidence is append-only'
    using errcode='42501';
end
$fn$;
drop trigger if exists trg_backup_recovery_reconciliation_immutable
  on public.backup_recovery_reconciliation_events;
create trigger trg_backup_recovery_reconciliation_immutable
before update or delete on public.backup_recovery_reconciliation_events
for each row execute function public.backup_recovery_reconciliation_immutable();
revoke all on function public.backup_recovery_reconciliation_immutable() from public;

-- Legacy helper signature is retained. The journal may now mark interruption
-- separately from a real checksum failure. Do not imply object corruption.
create or replace function public.backup_worker_recovery_test_complete(
  target_run uuid,target_status text,target_tables integer,target_rows bigint,
  target_objects integer,target_bytes bigint,target_notes text,target_error text)
returns void language plpgsql security definer
set search_path=public,pg_catalog
as $fn$
begin
  if target_status not in ('passed','failed','interrupted') then
    raise exception 'invalid recovery-test status' using errcode='22023';
  end if;
  update public.recovery_test_runs
     set status=target_status,
         checked_tables=greatest(coalesce(target_tables,0),0),
         checked_rows=greatest(coalesce(target_rows,0),0),
         checked_storage_objects=greatest(coalesce(target_objects,0),0),
         checked_storage_bytes=greatest(coalesce(target_bytes,0),0),
         notes=left(coalesce(target_notes,''),4000),
         error_message=left(coalesce(target_error,''),2000),
         completed_at=now()
   where id=target_run and status='processing' and completed_at is null;
  -- Existing terminal events are immutable; idempotent retries do not rewrite.
end
$fn$;

-- Prevent older mass-reconciliation entrypoint from silently changing history.
-- Deliberate reconciliation is by audited ID and administrator with MFA only.
create or replace function public.backup_async_reconcile_legacy()
returns integer language plpgsql security definer
set search_path=public,pg_catalog
as $fn$
begin
  return 0;
end
$fn$;

create or replace function public.backup_recovery_review_candidates(target_actor uuid)
returns jsonb language plpgsql security definer
set search_path=public,pg_catalog
as $fn$
declare result jsonb;
begin
  if current_setting('app.user_id',true) is distinct from target_actor::text
     or current_setting('app.role',true)<>'system_admin'
     or current_setting('app.aal',true)<>'2'
     or not exists(select 1 from public.profiles p where p.id=target_actor
           and p.role='system_admin' and p.active and p.mfa_required) then
    raise exception 'MFA-qualified system administrator required'
      using errcode='42501';
  end if;
  select coalesce(jsonb_agg(to_jsonb(q) order by q.started_at desc),'[]'::jsonb)
    into result
  from (
    select t.id as recovery_test_id,t.backup_export_id,
           t.started_at,t.status,
           t.completed_at,
           t.test_type,
           'execution_incomplete'::text as proposed_classification
      from public.recovery_test_runs t
      join public.backup_exports b on b.id=t.backup_export_id
     where t.status='processing' and t.completed_at is null
       and t.started_at<now()-interval '60 minutes'
       and b.status='completed' and b.backup_type='full'
       and not exists(
         select 1 from public.backup_verification_jobs j
           where j.recovery_test_id=t.id
             and j.status in ('queued','processing')
       )
       and not exists(
         select 1 from public.backup_recovery_reconciliation_events e
           where e.recovery_test_id=t.id
       )
     order by t.started_at desc
     limit 50
  ) q;
  return jsonb_build_object('candidates',result,
    'classification','execution_incomplete',
    'backup_integrity_unmodified',true);
end
$fn$;

create or replace function public.backup_recovery_reconcile_one(
  target_run uuid,target_actor uuid,target_started_at timestamptz,target_reason text)
returns jsonb language plpgsql security definer
set search_path=public,pg_catalog
as $fn$
declare r public.recovery_test_runs%rowtype;
declare b public.backup_exports%rowtype;
declare e_id uuid;
begin
  if current_setting('app.user_id',true) is distinct from target_actor::text
    or current_setting('app.role',true)<>'system_admin'
    or current_setting('app.aal',true)<>'2'
    or not exists(select 1 from public.profiles p where p.id=target_actor
          and p.role='system_admin' and p.active and p.mfa_required) then
    raise exception 'MFA-qualified system administrator required'
      using errcode='42501';
  end if;
  if target_reason not in
     ('legacy_worker_exit_unconfirmed','legacy_cpu_limit_suspected','operator_confirmed_worker_exit') then
    raise exception 'Invalid interruption evidence classification'
      using errcode='22023';
  end if;
  if target_started_at is null or target_started_at>now()-interval '60 minutes' then
    raise exception 'Reconciliation requires an expired observation window'
      using errcode='55000';
  end if;
  select * into r from public.recovery_test_runs
    where id=target_run for update;
  if r.id is null or r.status<>'processing' or r.completed_at is not null
    or r.started_at is distinct from target_started_at
    or r.started_at>now()-interval '60 minutes'
    or r.test_type<>'encrypted_restore_rehearsal' then
    raise exception 'Rehearsal changed, active or missing; no reconciliation'
      using errcode='55000';
  end if;
  select * into b from public.backup_exports
    where id=r.backup_export_id for share;
  if b.id is null or b.status<>'completed' or b.backup_type<>'full'
    or exists(select 1 from public.backup_verification_jobs j
      where j.recovery_test_id=r.id and j.status in ('queued','processing'))
    or exists(select 1 from public.backup_recovery_reconciliation_events e
      where e.recovery_test_id=r.id) then
    raise exception 'Cannot reconcile active job or noncompleted backup'
      using errcode='55000';
  end if;
  insert into public.backup_recovery_reconciliation_events(
    recovery_test_id,backup_export_id,requested_by,
    previous_status,new_status,original_started_at,original_notes,reason_code)
  values(r.id,r.backup_export_id,target_actor,'processing','interrupted',
    r.started_at,left(r.notes,4000),target_reason)
  returning id into e_id;

  update public.recovery_test_runs set
    status='interrupted',completed_at=now(),
    notes='Historical integrity rehearsal interrupted before completion. Backup integrity remains unclassified.',
    error_message='No completed checksum or independent restore proof; operator reviewed incomplete execution.'
  where id=r.id and status='processing' and completed_at is null;
  if not found then
    raise exception 'Concurrent change prevented historical reconciliation'
      using errcode='55000';
  end if;
  -- Explicit permanent audit event, with no plaintext backup data.
  insert into public.audit_log(actor_id,table_name,record_id,action,old_data,new_data,reason)
  values(target_actor,'recovery_test_runs',r.id,'BACKUP_RECOVERY_REHEARSAL_INTERRUPTED',
    jsonb_build_object('status','processing','started_at',r.started_at),
    jsonb_build_object('status','interrupted','reconciliation_event_id',e_id,
      'reason_code',target_reason,'classification','execution_incomplete'),
    'Administrator reviewed unfinished checksum rehearsal; encrypted backup integrity not changed.');

  return jsonb_build_object('recovery_test_id',r.id,'status','interrupted',
    'reconciliation_event_id',e_id,'backup_integrity_unmodified',true,
    'classification','execution_incomplete');
end
$fn$;

revoke all on function public.backup_worker_recovery_test_complete(
  uuid,text,integer,bigint,integer,bigint,text,text) from public;
revoke all on function public.backup_async_reconcile_legacy() from public;
revoke all on function public.backup_recovery_review_candidates(uuid) from public;
revoke all on function public.backup_recovery_reconcile_one(
  uuid,uuid,timestamptz,text) from public;

grant execute on function public.backup_worker_recovery_test_complete(
  uuid,text,integer,bigint,integer,bigint,text,text),
  public.backup_recovery_review_candidates(uuid),
  public.backup_recovery_reconcile_one(uuid,uuid,timestamptz,text)
  to edusentia_worker_runtime;

-- No direct read/write access to the reconciliation evidence table for
-- the Worker. It may only use the narrowly-scoped MFA-protected functions.
insert into app.schema_migrations(version)
values('0095_backup_recovery_interruption_audit') on conflict do nothing;

commit;
