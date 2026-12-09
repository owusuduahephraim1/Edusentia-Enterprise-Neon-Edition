-- QA-ONLY SHADOW RELEASE CONTROL, not a production tenant-routing migration.
-- This stores candidate DB/R2 pointers in a distinct synthetic ledger and
-- NEVER changes platform.tenant_control, real R2 bindings or live school data.
-- Install ONLY on a disposable QA Neon branch's "edusentia" master database.
begin;

create table if not exists platform.qa_recovery_shadow_pointer (
  tenant_code text primary key check (tenant_code='QA_EDUSENTIA_BILLING'),
  generation bigint not null check (generation>=0),
  active_database text not null,
  active_object_prefix text not null,
  previous_database text,
  previous_object_prefix text,
  previous_generation bigint,
  current_manifest_sha256 text,
  current_evidence_id uuid,
  rollback_available boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists platform.qa_recovery_shadow_evidence (
  id uuid primary key default gen_random_uuid(),
  tenant_code text not null check (tenant_code='QA_EDUSENTIA_BILLING'),
  candidate_database text not null,
  candidate_object_prefix text not null,
  manifest_sha256 text not null check (manifest_sha256 ~ '^[a-f0-9]{64}$'),
  database_replay_verified boolean not null default false,
  r2_objects_verified boolean not null default false,
  restored_table_count integer not null check (restored_table_count=54),
  archived_table_count integer not null check (archived_table_count=64),
  verified_object_count integer not null check (verified_object_count>=0),
  verified_at timestamptz not null default now(),
  consumed_generation bigint
);

create table if not exists platform.qa_recovery_shadow_events (
  id bigint generated always as identity primary key,
  tenant_code text not null check (tenant_code='QA_EDUSENTIA_BILLING'),
  event_type text not null check (event_type in ('SHADOW_SWITCH','SHADOW_ROLLBACK')),
  generation bigint not null,
  previous_database text not null,
  previous_object_prefix text not null,
  new_database text not null,
  new_object_prefix text not null,
  evidence_id uuid,
  manifest_sha256 text,
  created_at timestamptz not null default now()
);

insert into platform.qa_recovery_shadow_pointer(tenant_code,generation,active_database,active_object_prefix)
select 'QA_EDUSENTIA_BILLING',0,'edusentia_qa_000001','qa/active-synthetic-only/'
where exists(select 1 from platform.tenant_control where tenant_code='QA_EDUSENTIA_BILLING'
 and database_name='edusentia_qa_000001' and status='active' and database_state='isolated_ready')
on conflict(tenant_code) do nothing;

create or replace function platform.qa_recovery_shadow_switch(
  expected_generation bigint,
  target_evidence uuid
) returns jsonb
language plpgsql security invoker
set search_path=pg_catalog,platform
as $qa$
declare cur platform.qa_recovery_shadow_pointer%rowtype;
declare evidence platform.qa_recovery_shadow_evidence%rowtype;
declare next_gen bigint;
begin
 if current_database()<>'edusentia' or current_user<>'edusentia_owner'
    or not exists(select 1 from platform.tenant_control
       where tenant_code='QA_EDUSENTIA_BILLING' and database_name='edusentia_qa_000001'
         and status='active' and database_state='isolated_ready') then
   raise exception 'QA-only recovery shadow switch forbidden outside certified synthetic master'
     using errcode='42501';
 end if;
 select * into cur from platform.qa_recovery_shadow_pointer
   where tenant_code='QA_EDUSENTIA_BILLING' for update;
 if cur.tenant_code is null or cur.generation<>expected_generation or cur.rollback_available then
   raise exception 'Stale generation or unresolved QA rollback; refuse switch' using errcode='55000';
 end if;
 select * into evidence from platform.qa_recovery_shadow_evidence
   where id=target_evidence and tenant_code=cur.tenant_code for update;
 if evidence.id is null or evidence.consumed_generation is not null
    or evidence.verified_at<now()-interval '1 hour'
    or not evidence.database_replay_verified or not evidence.r2_objects_verified
    or evidence.restored_table_count<>54 or evidence.archived_table_count<>64
    or evidence.candidate_database !~ '^edusentia_backup_restore_[a-z0-9_]{4,50}$'
    or evidence.candidate_object_prefix !~ '^qa/recovery-candidates/[a-zA-Z0-9_-]+/$'
    or evidence.manifest_sha256 !~ '^[a-f0-9]{64}$'
    or not exists(select 1 from pg_catalog.pg_database d
      where d.datname=evidence.candidate_database
        and pg_catalog.pg_get_userbyid(d.datdba)='edusentia_provisioner'
        and d.datallowconn) then
   raise exception 'Unverified QA candidate database/object namespace' using errcode='55000';
 end if;
 next_gen:=cur.generation+1;
 update platform.qa_recovery_shadow_pointer set
   previous_database=cur.active_database,
   previous_object_prefix=cur.active_object_prefix,
   previous_generation=cur.generation,
   active_database=evidence.candidate_database,
   active_object_prefix=evidence.candidate_object_prefix,
   generation=next_gen,
   current_manifest_sha256=evidence.manifest_sha256,
   current_evidence_id=evidence.id,
   rollback_available=true,
   updated_at=now()
 where tenant_code=cur.tenant_code;
 update platform.qa_recovery_shadow_evidence set consumed_generation=next_gen where id=evidence.id;
 insert into platform.qa_recovery_shadow_events(
   tenant_code,event_type,generation,previous_database,previous_object_prefix,
   new_database,new_object_prefix,evidence_id,manifest_sha256)
 values(cur.tenant_code,'SHADOW_SWITCH',next_gen,cur.active_database,cur.active_object_prefix,
   evidence.candidate_database,evidence.candidate_object_prefix,evidence.id,evidence.manifest_sha256);
 return jsonb_build_object('mode','shadow_only','generation',next_gen,
   'database',evidence.candidate_database,'object_prefix',evidence.candidate_object_prefix,
   'rollback_available',true,'live_routing_modified',false);
end
$qa$;

create or replace function platform.qa_recovery_shadow_rollback(
  expected_generation bigint
) returns jsonb
language plpgsql security invoker
set search_path=pg_catalog,platform
as $qa$
declare cur platform.qa_recovery_shadow_pointer%rowtype;
declare next_gen bigint;
begin
 if current_database()<>'edusentia' or current_user<>'edusentia_owner'
    or not exists(select 1 from platform.tenant_control
       where tenant_code='QA_EDUSENTIA_BILLING' and database_name='edusentia_qa_000001'
         and status='active' and database_state='isolated_ready') then
   raise exception 'QA-only shadow rollback forbidden outside synthetic master'
     using errcode='42501';
 end if;
 select * into cur from platform.qa_recovery_shadow_pointer
    where tenant_code='QA_EDUSENTIA_BILLING' for update;
 if cur.generation<>expected_generation or not cur.rollback_available
    or cur.previous_database is null or cur.previous_object_prefix is null then
   raise exception 'No valid QA recovery rollback generation' using errcode='55000';
 end if;
 next_gen:=cur.generation+1;
 update platform.qa_recovery_shadow_pointer set
   active_database=cur.previous_database,
   active_object_prefix=cur.previous_object_prefix,
   generation=next_gen,
   previous_database=null,previous_object_prefix=null,previous_generation=null,
   rollback_available=false,updated_at=now()
 where tenant_code=cur.tenant_code;
 insert into platform.qa_recovery_shadow_events(
   tenant_code,event_type,generation,previous_database,previous_object_prefix,
   new_database,new_object_prefix,evidence_id,manifest_sha256)
 values(cur.tenant_code,'SHADOW_ROLLBACK',next_gen,cur.active_database,cur.active_object_prefix,
   cur.previous_database,cur.previous_object_prefix,cur.current_evidence_id,cur.current_manifest_sha256);
 return jsonb_build_object('mode','shadow_only','generation',next_gen,
   'database',cur.previous_database,'object_prefix',cur.previous_object_prefix,
   'rollback_available',false,'live_routing_modified',false);
end
$qa$;

revoke all on platform.qa_recovery_shadow_pointer from public;
revoke all on platform.qa_recovery_shadow_evidence from public;
revoke all on platform.qa_recovery_shadow_events from public;
revoke all on function platform.qa_recovery_shadow_switch(bigint,uuid) from public;
revoke all on function platform.qa_recovery_shadow_rollback(bigint) from public;
-- No grants to worker runtime, nor any production installation path.
commit;
