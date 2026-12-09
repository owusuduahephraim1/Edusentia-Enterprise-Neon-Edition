#!/usr/bin/env bash
# Disposable PostgreSQL only. Never pass an Edusentia production/QA Neon URL.
set -euo pipefail
: "${TEST_DATABASE_URL:?Use disposable localhost PostgreSQL only}"
if [[ "${TEST_DATABASE_URL}" != *"localhost"* && "${TEST_DATABASE_URL}" != *"127.0.0.1"* ]];then
  echo "Refusing nonlocal database URL" >&2; exit 3
fi
psql "${TEST_DATABASE_URL}" -X -v ON_ERROR_STOP=1 <<'SQL'
create schema if not exists app;
create table app.schema_migrations(version text primary key);
do $init$
begin
  if not exists(select 1 from pg_roles where rolname='edusentia_worker_runtime')then
    create role edusentia_worker_runtime;
  end if;
end
$init$;
create table public.backup_exports(
  id uuid primary key, backup_type text, status text,
  verification_status text default 'not_tested',
  verification_notes text,verification_checked_at timestamptz
);
create table public.profiles(
  id uuid primary key,role text not null,active boolean not null,
  mfa_required boolean not null
);
create table public.audit_log(
  id uuid primary key default gen_random_uuid(),
  actor_id uuid,table_name text,record_id uuid,action text,
  old_data jsonb,new_data jsonb,reason text
);
create table public.recovery_test_runs(
  id uuid primary key default gen_random_uuid(),
  backup_export_id uuid not null,
  status text not null, started_at timestamptz not null default now(),
  completed_at timestamptz,initiated_by uuid,
  test_type text,notes text,error_message text,
  checked_tables integer,checked_rows bigint,
  checked_storage_objects integer,checked_storage_bytes bigint
);
create or replace function public.backup_worker_recovery_test_begin(b uuid,a uuid)
returns uuid language plpgsql as $stub$
declare result uuid;
begin
 insert into public.recovery_test_runs(backup_export_id,initiated_by,status,test_type)
 values(b,a,'processing','encrypted_restore_rehearsal') returning id into result;
 return result;
end
$stub$;
create or replace function public.backup_worker_recovery_test_complete(
  target_run uuid,target_status text,target_tables integer,target_rows bigint,
  target_objects integer,target_bytes bigint,target_notes text,target_error text
) returns void language plpgsql as $stub$
begin
 update public.recovery_test_runs
 set status=target_status,checked_tables=target_tables,checked_rows=target_rows,
     checked_storage_objects=target_objects,checked_storage_bytes=target_bytes,
     notes=target_notes,error_message=target_error,completed_at=now()
 where id=target_run;
end
$stub$;
create or replace function public.backup_worker_set_verification(
 b uuid,s text,n text
) returns void language plpgsql as $stub$
begin
 update public.backup_exports
 set verification_status=s,verification_notes=n,
     verification_checked_at=case when s='not_tested' then null else now() end
 where id=b;
end
$stub$;
insert into public.backup_exports(id,backup_type,status)
values('11111111-1111-4111-8111-111111111111','full','completed');
insert into public.profiles(id,role,active,mfa_required)
values('22222222-2222-4222-8222-222222222222','system_admin',true,true);
SQL
psql "${TEST_DATABASE_URL}" -X -v ON_ERROR_STOP=1 -f database/proposed/0092_backup_async_verify_jobs.sql >/dev/null
psql "${TEST_DATABASE_URL}" -X -v ON_ERROR_STOP=1 -f database/proposed/0095_backup_recovery_interruption_audit.sql >/dev/null
psql "${TEST_DATABASE_URL}" -X -v ON_ERROR_STOP=1 <<'SQL'
do $check$
declare b constant uuid:='11111111-1111-4111-8111-111111111111';
declare a constant uuid:='22222222-2222-4222-8222-222222222222';
declare init jsonb; same jsonb;j jsonb; lease uuid; prior_lease uuid;jobid uuid;
declare result boolean; k integer;
begin
  init:=public.backup_async_begin(b,a,'verification');
  jobid:=(init->>'job_id')::uuid;
  if init->>'status'<>'queued' or jobid is null then
    raise exception 'Initial job not queued'; end if;
  same:=public.backup_async_begin(b,a,'verification');
  if same->>'job_id'<>init->>'job_id' or same->>'reused'<>'true' then
    raise exception 'Repeated start was not idempotent';end if;
  -- A verification job cannot be falsely presented as a recovery rehearsal.
  begin
    perform public.backup_async_begin(b,a,'recovery');
    raise exception 'Different job kind was silently reused';
  exception when sqlstate '55000' then null;
  end;
  j:=public.backup_async_claim();lease:=(j->>'lease_token')::uuid;
  if j->>'phase'<>'manifest' then raise exception 'Invalid initial phase';end if;
  if public.backup_async_finish(jobid,lease) then
    raise exception 'Premature finish accepted';end if;
  result:=public.backup_async_advance(jobid,gen_random_uuid(),
    'manifest','database',0,2,0,0,0,0);
  if result then raise exception 'Unowned lease advanced journal';end if;
  result:=public.backup_async_advance(jobid,lease,
    'manifest','database',0,2,0,0,0,0);
  if not result then raise exception 'Manifest checkpoint failed';end if;
  j:=public.backup_async_claim();lease:=(j->>'lease_token')::uuid;
  result:=public.backup_async_advance(jobid,lease,
    'database','objects',0,2,4,50,0,0);
  if not result then raise exception 'Database checkpoint failed';end if;
  j:=public.backup_async_claim();lease:=(j->>'lease_token')::uuid;
  result:=public.backup_async_advance(jobid,lease,
    'objects','objects',1,2,0,0,1,1024);
  if not result then raise exception 'Object checkpoint 1 failed';end if;
  j:=public.backup_async_claim();lease:=(j->>'lease_token')::uuid;
  result:=public.backup_async_advance(jobid,lease,
    'objects','finalize',2,2,0,0,1,2048);
  if not result then raise exception 'Object checkpoint 2 failed';end if;
  j:=public.backup_async_claim();lease:=(j->>'lease_token')::uuid;
  if not public.backup_async_finish(jobid,lease) then raise exception 'Valid finish failed';end if;
  if public.backup_async_finish(jobid,lease) then raise exception 'Duplicate finish accepted';end if;
  if (select verification_status from public.backup_exports where id=b)<>'passed' then
    raise exception 'Passed evidence not persisted'; end if;
  if (select checked_bytes from public.backup_verification_jobs where id=jobid)<>3072 then
    raise exception 'Progress counters incorrect';end if;
  if (select status from public.backup_verification_jobs where id=jobid)<>'passed' then
    raise exception 'Job not completed';end if;
  init:=public.backup_async_begin(b,a,'recovery');
  if init->>'kind'<>'recovery' then raise exception 'Recovery job wrong kind';end if;
  jobid:=(init->>'job_id')::uuid;
  if not exists(select 1 from public.recovery_test_runs r
    join public.backup_verification_jobs j on j.recovery_test_id=r.id
    where j.id=jobid and r.status='processing') then
      raise exception 'Recovery audit row missing';end if;
  j:=public.backup_async_claim();lease:=(j->>'lease_token')::uuid;
  result:=public.backup_async_release(jobid,lease,'synthetic_timeout',false);
  if not result or (select status from public.backup_verification_jobs where id=jobid)<>'queued' then
    raise exception 'Transient failure not retryable';end if;
  -- Simulate a Worker dying without releasing a claimed lease, and confirm
  -- the next Cron resumes the SAME durable job and rejects stale credentials.
  update public.backup_verification_jobs
    set next_attempt_at=now()-interval '1 second' where id=jobid;
  j:=public.backup_async_claim();prior_lease:=(j->>'lease_token')::uuid;
  if (j->>'id')::uuid is distinct from jobid then
    raise exception 'Recovery job not reclaimed from queued retry';end if;
  update public.backup_verification_jobs
    set lease_until=now()-interval '1 second' where id=jobid;
  j:=public.backup_async_claim();lease:=(j->>'lease_token')::uuid;
  if (j->>'id')::uuid is distinct from jobid
     or lease is null or lease=prior_lease
     or (j->>'phase')<>'manifest'
     or (j->>'next_object')::integer<>0 then
    raise exception 'Expired lease failed to resume persisted job';end if;
  if public.backup_async_advance(jobid,prior_lease,'manifest','database',0,0,0,0,0,0) then
    raise exception 'Old interrupted Worker lease was accepted';end if;
  if not public.backup_async_release(jobid,lease,'synthetic_worker_kill',false) then
    raise exception 'Reclaimed lease did not release cleanly';end if;
  if (select r.status from public.recovery_test_runs r
      join public.backup_verification_jobs x on x.recovery_test_id=r.id
      where x.id=jobid)<>'processing' then
    raise exception 'Reclaimed recovery attempt lost its audit record';end if;
  -- A bulk reconciliation is forbidden. Every old run requires MFA and
  -- explicit review by ID; the backup remains untouched.
  insert into public.recovery_test_runs(
    backup_export_id,status,started_at,test_type,notes)
  values(b,'processing',now()-interval '2 hours',
    'encrypted_restore_rehearsal','Legacy synthetic worker started');
  k:=public.backup_async_reconcile_legacy();
  if k<>0 then raise exception 'Legacy bulk reconciliation should be disabled';end if;
  if not exists(select 1 from public.recovery_test_runs
    where status='processing' and notes='Legacy synthetic worker started')then
    raise exception 'Automatic reconciliation unexpectedly rewrote historical evidence';end if;
  if not exists(select 1 from public.recovery_test_runs r
    join public.backup_verification_jobs j on j.recovery_test_id=r.id
    where j.id=jobid and r.status='processing') then
    raise exception 'Active recovery unexpectedly closed';end if;
  if has_table_privilege('edusentia_worker_runtime','public.backup_verification_jobs','select') then
    raise exception 'Worker should not access journal tables directly';end if;
  if not has_function_privilege('edusentia_worker_runtime',
      'public.backup_async_claim()','execute') then
    raise exception 'Worker lacked narrow RPC grant';end if;
end
$check$;
select 'Synthetic backup verification journal SQL acceptance passed' as result;
SQL

# MFA-only per-ID reconciliation. Never infer corruption from a killed Worker.
psql "$TEST_DATABASE_URL" -X -v ON_ERROR_STOP=1 <<'SQL'
do $review$
declare
 actor constant uuid:='22222222-2222-4222-8222-222222222222';
 b constant uuid:='11111111-1111-4111-8111-111111111111';
 old_id uuid;started timestamptz;active_run uuid;jobid uuid;
 recent_id uuid;response jsonb;refused boolean;
begin
 perform set_config('app.user_id',actor::text,true);
 perform set_config('app.role','system_admin',true);
 perform set_config('app.aal','2',true);
 select id,started_at into old_id,started from public.recovery_test_runs
  where notes='Legacy synthetic worker started' limit 1;
 if old_id is null then raise exception 'Missing synthetic historical run';end if;
 response:=public.backup_recovery_review_candidates(actor);
 if jsonb_array_length(response->'candidates')<>1 or
    response->'candidates'->0->>'recovery_test_id'<>old_id::text then
   raise exception 'Stale candidate preview incorrect: %',response;end if;
 select recovery_test_id,id into active_run,jobid from public.backup_verification_jobs
  where status in ('queued','processing') and kind='recovery' limit 1;
 if active_run is null then raise exception 'Active recovery job missing';end if;
 insert into public.recovery_test_runs(backup_export_id,status,started_at,test_type)
 values(b,'processing',now()-interval '10 minutes','encrypted_restore_rehearsal')
 returning id into recent_id;
 refused:=false;
 begin
  perform public.backup_recovery_reconcile_one(recent_id,actor,now()-interval '10 minutes','legacy_worker_exit_unconfirmed');
 exception when sqlstate '55000' then refused:=true;end;
 if not refused then raise exception 'Recent run incorrectly reconciled';end if;
 refused:=false;
 begin
  perform public.backup_recovery_reconcile_one(old_id,
    '33333333-3333-4333-8333-333333333333',started,'legacy_worker_exit_unconfirmed');
 exception when sqlstate '42501' then refused:=true;end;
 if not refused then raise exception 'Mismatched operator accepted';end if;
 perform set_config('app.aal','1',true);
 refused:=false;
 begin
  perform public.backup_recovery_reconcile_one(old_id,actor,started,'legacy_worker_exit_unconfirmed');
 exception when sqlstate '42501' then refused:=true;end;
 if not refused then raise exception 'No-MFA review accepted';end if;
 perform set_config('app.aal','2',true);
 response:=public.backup_recovery_reconcile_one(old_id,actor,started,'legacy_worker_exit_unconfirmed');
 if response->>'status'<>'interrupted' or response->>'classification'<>'execution_incomplete'
    or (response->>'backup_integrity_unmodified')::boolean is distinct from true then
   raise exception 'Reconciliation misclassified execution: %',response;end if;
 if (select verification_status from public.backup_exports where id=b)<>'passed' then
   raise exception 'Reconciliation modified actual backup integrity status';end if;
 if (select count(*) from public.backup_recovery_reconciliation_events
  where recovery_test_id=old_id and outcome_classification='execution_incomplete')<>1
 or (select count(*) from public.audit_log
  where record_id=old_id and action='BACKUP_RECOVERY_REHEARSAL_INTERRUPTED')<>1 then
   raise exception 'Missing unique dual audit evidence';end if;
 refused:=false;
 begin
  perform public.backup_recovery_reconcile_one(old_id,actor,started,'legacy_worker_exit_unconfirmed');
 exception when sqlstate '55000' then refused:=true;end;
 if not refused then raise exception 'Duplicate reconciliation succeeded';end if;
 if (select status from public.recovery_test_runs where id=active_run)<>'processing'
 or (select status from public.recovery_test_runs where id=recent_id)<>'processing' then
   raise exception 'Active or fresh history was changed';end if;
 refused:=false;
 begin
  update public.backup_recovery_reconciliation_events set reason_code='operator_confirmed_worker_exit'
   where recovery_test_id=old_id;
 exception when sqlstate '42501' then refused:=true;end;
 if not refused then raise exception 'Audited evidence accepted an UPDATE';end if;
 refused:=false;
 begin delete from public.backup_recovery_reconciliation_events
    where recovery_test_id=old_id;
 exception when sqlstate '42501' then refused:=true;end;
 if not refused then raise exception 'Audited evidence accepted a DELETE';end if;
 if has_table_privilege('edusentia_worker_runtime',
    'public.backup_recovery_reconciliation_events','SELECT') then
    raise exception 'Worker can read raw reconciliation audit';end if;
 -- Simulate a Worker that exceeded retry budget after an expired lease.
 update public.backup_verification_jobs set attempts=7,next_attempt_at=now()-interval '1 minute'
 where id=jobid and status='queued';
 response:=public.backup_async_claim();
 if response is not null or
    (select status from public.backup_verification_jobs where id=jobid)<>'interrupted'
 or (select status from public.recovery_test_runs where id=active_run)<>'interrupted'
 or (select verification_status from public.backup_exports where id=b)<>'passed'
 or (select verification_checked_at from public.backup_exports where id=b) is null then
   raise exception 'Retry exhaustion erased earlier successful verification evidence';end if;
end
$review$;
select 'MFA, stale-only audit, retry exhaustion and integrity preservation PASS' as result;
SQL
