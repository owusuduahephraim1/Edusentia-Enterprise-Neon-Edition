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
  i uuid,s text,t integer,r bigint,o integer,b bigint,n text,e text
) returns void language plpgsql as $stub$
begin
 update public.recovery_test_runs
 set status=s,checked_tables=t,checked_rows=r,
     checked_storage_objects=o,checked_storage_bytes=b,
     notes=n,error_message=e,completed_at=now()
 where id=i;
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
SQL
psql "${TEST_DATABASE_URL}" -X -v ON_ERROR_STOP=1 -f database/proposed/0092_backup_async_verify_jobs.sql >/dev/null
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
  insert into public.recovery_test_runs(backup_export_id,status,started_at)
  values(b,'processing',now()-interval '30 minutes');
  k:=public.backup_async_reconcile_legacy();
  if k<>1 then raise exception 'Legacy abandoned test not closed: %',k;end if;
  if not exists(select 1 from public.recovery_test_runs
    where status='failed' and notes like 'Earlier recovery rehearsal%')then
    raise exception 'Legacy interrupted record failed to reconcile';end if;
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
