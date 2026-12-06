-- Proposed, operator-reviewed tenant-only migration. NEVER run against
-- platform master or an active school without verified backup/restore proof.
-- Installs a resumable journal, not a data restore. Synthetic QA first.
begin;

create table if not exists public.backup_verification_jobs (
  id uuid primary key default gen_random_uuid(),
  backup_export_id uuid not null references public.backup_exports(id) on delete restrict,
  requested_by uuid not null,
  kind text not null check (kind in ('verification','recovery')),
  status text not null default 'queued'
    check (status in ('queued','processing','passed','failed','interrupted')),
  phase text not null default 'manifest'
    check (phase in ('manifest','database','objects','finalize')),
  next_object integer not null default 0 check (next_object>=0),
  total_objects integer not null default 0 check (total_objects>=0),
  checked_tables integer not null default 0 check (checked_tables>=0),
  checked_rows bigint not null default 0 check (checked_rows>=0),
  checked_objects integer not null default 0 check (checked_objects>=0),
  checked_bytes bigint not null default 0 check (checked_bytes>=0),
  attempts integer not null default 0 check (attempts>=0),
  next_attempt_at timestamptz not null default now(),
  lease_token uuid,
  lease_until timestamptz,
  recovery_test_id uuid references public.recovery_test_runs(id) on delete restrict,
  error_code text,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint backup_verification_phase_bounds check (checked_objects<=total_objects)
);
create unique index if not exists backup_verification_one_active_per_backup
  on public.backup_verification_jobs(backup_export_id)
  where status in ('queued','processing');
create index if not exists backup_verification_due
  on public.backup_verification_jobs(status,next_attempt_at,lease_until);
create index if not exists backup_verification_recovery
  on public.backup_verification_jobs(recovery_test_id);

create or replace function public.backup_async_begin(
  target_backup uuid,target_actor uuid,target_kind text)
returns jsonb
language plpgsql security definer set search_path=public,pg_catalog
as $fn$
declare j public.backup_verification_jobs%rowtype;
declare run_id uuid;
begin
  if target_kind not in ('verification','recovery') then
    raise exception 'Unsupported backup verification kind' using errcode='22023';
  end if;
  if not exists(select 1 from public.backup_exports
    where id=target_backup and status='completed' and backup_type='full') then
    raise exception 'Completed full backup not found' using errcode='P0002';
  end if;
  select * into j from public.backup_verification_jobs
    where backup_export_id=target_backup
      and status in ('queued','processing')
    order by created_at desc limit 1 for update;
  if j.id is not null then
    -- Never describe a plain verification as a passed recovery rehearsal.
    -- Different operation kinds must be requested after the active job ends.
    if j.kind<>target_kind then
      raise exception 'Another verification job is active for this backup'
        using errcode='55000';
    end if;
    -- Preserve an active job. Repeated HTTP requests cannot produce a second
    -- recovery-test row or overwrite a valid lease.
    return jsonb_build_object('job_id',j.id,'status',j.status,
      'kind',j.kind,'phase',j.phase,'reused',true);
  end if;
  if target_kind='recovery' then
    run_id:=public.backup_worker_recovery_test_begin(target_backup,target_actor);
  end if;
  insert into public.backup_verification_jobs(
    backup_export_id,requested_by,kind,recovery_test_id)
  values(target_backup,target_actor,target_kind,run_id)
  returning * into j;
  return jsonb_build_object('job_id',j.id,'status',j.status,
    'kind',j.kind,'phase',j.phase,'reused',false);
exception when unique_violation then
  select * into j from public.backup_verification_jobs
    where backup_export_id=target_backup and status in ('queued','processing')
    order by created_at desc limit 1;
  if j.id is null then raise; end if;
  if j.kind<>target_kind then
    raise exception 'Another verification job is active for this backup'
      using errcode='55000';
  end if;
  return jsonb_build_object('job_id',j.id,'status',j.status,
    'kind',j.kind,'phase',j.phase,'reused',true);
end
$fn$;

create or replace function public.backup_async_latest(
  target_backup uuid,target_actor uuid)
returns jsonb language sql security definer set search_path=public,pg_catalog
as $fn$
 select jsonb_build_object(
   'job_id',j.id,'backup_id',j.backup_export_id,
   'kind',j.kind,'status',j.status,'phase',j.phase,
   'checked_objects',j.checked_objects,'total_objects',j.total_objects,
   'error_code',j.error_code,'updated_at',j.updated_at)
 from public.backup_verification_jobs j
 where j.backup_export_id=target_backup and j.requested_by=target_actor
 order by j.created_at desc limit 1
$fn$;
create or replace function public.backup_async_status(
  target_job uuid,target_actor uuid)
returns jsonb language sql security definer set search_path=public,pg_catalog
as $fn$
 select jsonb_build_object(
   'job_id',j.id,'backup_id',j.backup_export_id,
   'kind',j.kind,'status',j.status,'phase',j.phase,
   'checked_objects',j.checked_objects,'total_objects',j.total_objects,
   'checked_tables',j.checked_tables,'checked_rows',j.checked_rows,
   'checked_bytes',j.checked_bytes,'error_code',j.error_code,
   'updated_at',j.updated_at,'completed_at',j.completed_at)
 from public.backup_verification_jobs j
 where j.id=target_job and j.requested_by=target_actor
$fn$;

-- A Worker can claim one expired lease or due queue. Jobs are not forcibly
-- overwritten by another worker; compare-and-swap lease token is mandatory.
create or replace function public.backup_async_claim()
returns jsonb language plpgsql security definer set search_path=public,pg_catalog
as $fn$
declare j public.backup_verification_jobs%rowtype;
begin
  select * into j from public.backup_verification_jobs
    where (status='queued' and next_attempt_at<=now())
       or (status='processing' and lease_until<now())
    order by created_at limit 1 for update skip locked;
  if j.id is null then return null; end if;
  if j.attempts>=7 then
    update public.backup_verification_jobs
      set status='interrupted',error_code='retry_budget_exhausted',
        lease_until=null,lease_token=null,completed_at=now(),updated_at=now()
      where id=j.id;
    if j.recovery_test_id is not null then
      perform public.backup_worker_recovery_test_complete(j.recovery_test_id,'failed',
        0,0,0,0,'Recovery test interrupted and automatic retry budget exhausted.',
        'Verification worker interrupted before checksum completion.');
    end if;
    perform public.backup_worker_set_verification(j.backup_export_id,'not_tested',
      'Verification interrupted; no successful checksum proof is recorded.');
    return null;
  end if;
  update public.backup_verification_jobs
     set status='processing',attempts=attempts+1,
       lease_token=gen_random_uuid(),lease_until=now()+interval '3 minutes',
       started_at=coalesce(started_at,now()),updated_at=now()
    where id=j.id returning * into j;
  return jsonb_build_object('id',j.id,'backup_id',j.backup_export_id,
    'kind',j.kind,'phase',j.phase,'next_object',j.next_object,
    'total_objects',j.total_objects,'checked_tables',j.checked_tables,
    'checked_rows',j.checked_rows,'checked_objects',j.checked_objects,
    'checked_bytes',j.checked_bytes,'lease_token',j.lease_token,
    'attempts',j.attempts);
end
$fn$;

create or replace function public.backup_async_advance(
  target_job uuid,target_lease uuid,target_phase text,
  next_phase text,target_next_object integer,target_total_objects integer,
  added_tables integer,added_rows bigint,added_objects integer,added_bytes bigint)
returns boolean language plpgsql security definer set search_path=public,pg_catalog
as $fn$
declare j public.backup_verification_jobs%rowtype;
begin
  select * into j from public.backup_verification_jobs where id=target_job for update;
  if j.id is null or j.status<>'processing'
     or j.lease_token is distinct from target_lease
     or j.lease_until<now() or j.phase<>target_phase then return false; end if;
  if target_next_object<j.next_object
     or target_total_objects<j.total_objects
     or target_next_object>target_total_objects
     or added_tables<0 or added_rows<0 or added_objects<0 or added_bytes<0
     or j.checked_objects+added_objects<>target_next_object
     or next_phase not in ('manifest','database','objects','finalize') then return false; end if;
  if (j.phase='manifest' and next_phase<>'database')
     or (j.phase='database' and next_phase not in ('objects','finalize'))
     or (j.phase='objects' and next_phase not in ('objects','finalize'))
     or (j.phase='finalize') then return false; end if;
  if (j.phase='objects' and added_objects<>1)
     or (j.phase<>'objects' and added_objects<>0) then return false; end if;
  if next_phase='finalize' and target_next_object<>target_total_objects then return false; end if;
  update public.backup_verification_jobs
     set phase=next_phase,next_object=target_next_object,total_objects=target_total_objects,
       checked_tables=checked_tables+added_tables,checked_rows=checked_rows+added_rows,
       attempts=0, -- completed checkpoint resets consecutive retry allowance
       checked_objects=checked_objects+added_objects,checked_bytes=checked_bytes+added_bytes,
       status='queued',next_attempt_at=now(),lease_token=null,lease_until=null,
       updated_at=now()
    where id=target_job;
  return true;
end
$fn$;

create or replace function public.backup_async_finish(
  target_job uuid,target_lease uuid)
returns boolean language plpgsql security definer set search_path=public,pg_catalog
as $fn$
declare j public.backup_verification_jobs%rowtype;
declare note text;
begin
  select * into j from public.backup_verification_jobs where id=target_job for update;
  if j.id is null or j.status<>'processing' or j.phase<>'finalize'
     or j.lease_token is distinct from target_lease or j.lease_until<now()
     or j.checked_tables<1 or j.checked_objects<>j.total_objects then return false; end if;
  note:=format('Verification passed: %s tables, %s rows and %s encrypted R2 objects independently decrypted and checksum-verified in resumable stages.',
    j.checked_tables,j.checked_rows,j.checked_objects);
  perform public.backup_worker_set_verification(j.backup_export_id,'passed',note);
  if j.recovery_test_id is not null then
    perform public.backup_worker_recovery_test_complete(j.recovery_test_id,
      'passed',j.checked_tables,j.checked_rows,j.checked_objects,j.checked_bytes,
      'Resumable recovery rehearsal passed; no production data overwritten.','');
  end if;
  update public.backup_verification_jobs
    set status='passed',completed_at=now(),lease_token=null,lease_until=null,updated_at=now()
    where id=j.id;
  return true;
end
$fn$;

create or replace function public.backup_async_release(
  target_job uuid,target_lease uuid,target_error text,target_integrity_failure boolean)
returns boolean language plpgsql security definer set search_path=public,pg_catalog
as $fn$
declare j public.backup_verification_jobs%rowtype;
declare terminal boolean;
begin
  select * into j from public.backup_verification_jobs where id=target_job for update;
  if j.id is null or j.status<>'processing'
     or j.lease_token is distinct from target_lease then return false; end if;
  terminal:=target_integrity_failure or j.attempts>=7;
  update public.backup_verification_jobs
     set status=case when terminal then 'failed' else 'queued' end,
       next_attempt_at=now()+make_interval(secs=>least(900,30*(2^least(j.attempts,5))::integer)),
       lease_token=null,lease_until=null,error_code=left(coalesce(target_error,'job_error'),140),
       completed_at=case when terminal then now() else null end,updated_at=now()
   where id=j.id;
  if terminal then
    if target_integrity_failure then
      perform public.backup_worker_set_verification(j.backup_export_id,'failed',
        'Encrypted backup integrity validation failed. Review without deleting backup.');
    else
      perform public.backup_worker_set_verification(j.backup_export_id,'not_tested',
        'Verification interrupted before completion; no checksum proof.');
    end if;
    if j.recovery_test_id is not null then
      perform public.backup_worker_recovery_test_complete(j.recovery_test_id,'failed',
        0,0,0,0,'Recovery rehearsal did not complete. No production data overwritten.',
        'Job terminated without a completed checksum proof.');
    end if;
  end if;
  return true;
end
$fn$;

-- Reconcile only abandoned legacy recovery tests. Never mark them as passed;
-- preserve their audit history and the underlying encrypted backup objects.
create or replace function public.backup_async_reconcile_legacy()
returns integer language plpgsql security definer set search_path=public,pg_catalog
as $fn$
declare n integer;
begin
  update public.recovery_test_runs t
    set status='failed',completed_at=now(),
      notes='Earlier recovery rehearsal interrupted; no restoration was performed.',
      error_message='Worker exited before checksum verification completed.'
    where t.status='processing'
      and t.started_at<now()-interval '20 minutes'
      and not exists(select 1 from public.backup_verification_jobs j
        where j.recovery_test_id=t.id and j.status in ('queued','processing'));
  get diagnostics n=row_count;
  return n;
end
$fn$;

revoke all on public.backup_verification_jobs from public;
revoke all on function public.backup_async_begin(uuid,uuid,text) from public;
revoke all on function public.backup_async_status(uuid,uuid) from public;
revoke all on function public.backup_async_latest(uuid,uuid) from public;
revoke all on function public.backup_async_claim() from public;
revoke all on function public.backup_async_advance(uuid,uuid,text,text,integer,integer,integer,bigint,integer,bigint) from public;
revoke all on function public.backup_async_finish(uuid,uuid) from public;
revoke all on function public.backup_async_release(uuid,uuid,text,boolean) from public;
revoke all on function public.backup_async_reconcile_legacy() from public;
grant execute on function public.backup_async_begin(uuid,uuid,text),
  public.backup_async_status(uuid,uuid),
  public.backup_async_latest(uuid,uuid),
  public.backup_async_claim(),
  public.backup_async_advance(uuid,uuid,text,text,integer,integer,integer,bigint,integer,bigint),
  public.backup_async_finish(uuid,uuid),
  public.backup_async_release(uuid,uuid,text,boolean),
  public.backup_async_reconcile_legacy()
  to edusentia_worker_runtime;
insert into app.schema_migrations(version)
values('0092_backup_async_verify_jobs') on conflict do nothing;
commit;
