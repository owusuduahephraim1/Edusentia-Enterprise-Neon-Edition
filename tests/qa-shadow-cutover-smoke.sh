#!/usr/bin/env bash
# PostgreSQL 17 disposable CI only. No Neon, Cloudflare, or production.
set -euo pipefail
: "\${TEST_DATABASE_URL:?Disposable localhost Postgres is required}"
expected='postgresql://postgres:synthetic-only-no-production@127.0.0.1:5432/postgres'
if [[ "\${TEST_DATABASE_URL}" != "\${expected}" ]]; then
  echo 'Refusing non-disposable database URL' >&2
  exit 3
fi
psql "\${TEST_DATABASE_URL}" -X -v ON_ERROR_STOP=1 <<'SQL'
create role edusentia_owner login;
create role edusentia_provisioner login;
SQL
psql "\${TEST_DATABASE_URL}" -X -v ON_ERROR_STOP=1 -c 'create database edusentia owner edusentia_owner'
psql "\${TEST_DATABASE_URL}" -X -v ON_ERROR_STOP=1 -c 'create database edusentia_backup_restore_atomic_qa owner edusentia_provisioner'
qa_db="\${TEST_DATABASE_URL%/postgres}/edusentia"
psql "\${qa_db}" -X -v ON_ERROR_STOP=1 <<'SQL'
set role edusentia_owner;
create schema platform authorization edusentia_owner;
create table platform.tenant_control(
 tenant_code text primary key, database_name text not null,
 status text not null, database_state text not null
);
insert into platform.tenant_control values
 ('QA_EDUSENTIA_BILLING','edusentia_qa_000001','active','isolated_ready');
\i database/proposed/0094_qa_shadow_recovery_cutover.sql

do $test$
declare proof_id uuid;result jsonb;refused boolean;
begin
 if (select generation from platform.qa_recovery_shadow_pointer where tenant_code='QA_EDUSENTIA_BILLING')<>0
 then raise exception 'Initial generation not zero';end if;
 insert into platform.qa_recovery_shadow_evidence(
  tenant_code,candidate_database,candidate_object_prefix,manifest_sha256,
  database_replay_verified,r2_objects_verified,restored_table_count,archived_table_count,verified_object_count)
 values('QA_EDUSENTIA_BILLING','edusentia_backup_restore_atomic_qa',
  'qa/recovery-candidates/qa-smoke-ci/',repeat('f',64),true,true,54,64,93)
 returning id into proof_id;
 result:=platform.qa_recovery_shadow_switch(0,proof_id);
 if result->>'mode'<>'shadow_only' or (result->>'generation')::integer<>1 or
    (result->>'live_routing_modified')::boolean
 then raise exception 'QA shadow switch failed';end if;
 refused:=false;
 begin perform platform.qa_recovery_shadow_switch(0,proof_id);
 exception when sqlstate '55000' then refused:=true;end;
 if not refused then raise exception 'Stale switch accepted';end if;
 if (select database_name from platform.tenant_control where tenant_code='QA_EDUSENTIA_BILLING')
    <>'edusentia_qa_000001' then raise exception 'REAL routing changed';end if;
 result:=platform.qa_recovery_shadow_rollback(1);
 if (result->>'generation')::integer<>2 or result->>'database'<>'edusentia_qa_000001'
 then raise exception 'QA shadow rollback failed';end if;
 refused:=false;
 begin perform platform.qa_recovery_shadow_rollback(2);
 exception when sqlstate '55000' then refused:=true;end;
 if not refused then raise exception 'Repeated rollback accepted';end if;
 insert into platform.qa_recovery_shadow_evidence(
  tenant_code,candidate_database,candidate_object_prefix,manifest_sha256,
  database_replay_verified,r2_objects_verified,restored_table_count,archived_table_count,verified_object_count)
 values('QA_EDUSENTIA_BILLING','edusentia_backup_restore_atomic_qa',
  'qa/recovery-candidates/qa-unverified-ci/',repeat('e',64),true,false,54,64,93)
 returning id into proof_id;
 refused:=false;
 begin perform platform.qa_recovery_shadow_switch(2,proof_id);
 exception when sqlstate '55000' then refused:=true;end;
 if not refused then raise exception 'Unverified R2 candidate accepted';end if;
 if (select generation from platform.qa_recovery_shadow_pointer)<>2 or
    (select count(*) from platform.qa_recovery_shadow_events)<>2 or
    (select rollback_available from platform.qa_recovery_shadow_pointer) then
    raise exception 'Rejected request changed shadow pointers or audit';end if;
end $test$;

select 'QA_SHADOW_POINTER_CAS_ROLLBACK_PASS' as status,
 (select count(*) from platform.qa_recovery_shadow_events) as audited_events,
 (select active_database from platform.qa_recovery_shadow_pointer) as restored_db;
SQL
