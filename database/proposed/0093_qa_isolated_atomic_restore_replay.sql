-- PROPOSED ONLY, QA-ISOLATED: atomic relational replay into a fresh recovery database.
-- NOT installed by tenant-template, platform, or production update scripts.
-- No live tenant or R2 cutover is authorized by this helper.
-- Source inventory: worker/src/restore-service.ts, 54 RESTORABLE_TABLES.
begin;

create or replace function public.qa_restore_atomic_replay(
  target_job uuid,
  target_tables jsonb,
  target_expected_counts jsonb,
  target_auth_expected integer,
  target_auth_reconciled integer,
  target_backup_key text,
  target_schema_version text,
  target_school_name text,
  target_school_code text
)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_catalog
as $qa$
declare
  actor uuid;
  target public.school_restore_jobs%rowtype;
  name text;
  expected_count bigint;
  rows_applied integer;
  total_rows bigint:=0;
  allowlist constant text[]:=array[
    'profiles',
    'teachers',
    'headteachers',
    'academic_years',
    'terms',
    'classes',
    'school_settings',
    'id_card_settings',
    'id_card_deletion_tombstones',
    'subjects',
    'class_subjects',
    'class_timetable_entries',
    'school_prospectuses',
    'school_prospectus_sections',
    'school_prospectus_items',
    'school_prospectus_revisions',
    'user_class_access',
    'students',
    'student_guardians',
    'guardian_links',
    'enrollments',
    'student_id_cards',
    'id_card_events',
    'staff_id_cards',
    'staff_id_card_events',
    'class_attendance_registers',
    'student_attendance_entries',
    'grading_scales',
    'assessment_schemes',
    'assessment_components',
    'student_reports',
    'subject_scores',
    'subject_results',
    'assessment_score_entries',
    'emergency_academic_delegations',
    'emergency_academic_delegation_events',
    'academic_period_controls',
    'report_correction_requests',
    'report_correction_events',
    'student_lifecycle_events',
    'transcript_issuances',
    'certificate_templates',
    'teacher_award_categories',
    'certificate_batches',
    'certificates',
    'certificate_events',
    'report_workflow_events',
    'report_revisions',
    'report_publications',
    'report_card_templates',
    'notifications',
    'notification_outbox',
    'import_batches',
    'import_errors'
  ];
begin
  actor:=public.backup_worker_require_restore_context(null);

  -- Strong guard even if this proposed QA SQL is accidentally installed elsewhere.
  -- This database must be separate from normal app tenant DBs and QA main.
  if current_database() !~ '^edusentia_backup_restore_[a-z0-9_]{4,50}$' then
    raise exception 'Atomic recovery replay is restricted to isolated recovery databases'
      using errcode='42501';
  end if;
  if (select pg_get_userbyid(datdba) from pg_catalog.pg_database
       where datname=current_database())<>'edusentia_provisioner' then
    raise exception 'Isolated recovery database owner does not match certified provisioner'
      using errcode='42501';
  end if;
  select * into target from public.school_restore_jobs
    where id=target_job and initiated_by=actor and status='validating'
    for update;
  if target.id is null then
    raise exception 'A validating, administrator-owned recovery job is required'
      using errcode='55000';
  end if;
  if jsonb_typeof(target_tables) is distinct from 'object' or
     jsonb_typeof(target_expected_counts) is distinct from 'object' then
    raise exception 'Complete restore inventories must be objects'
      using errcode='22023';
  end if;
  if (select count(*) from jsonb_object_keys(target_tables))<>array_length(allowlist,1) or
     (select count(*) from jsonb_object_keys(target_expected_counts))<>array_length(allowlist,1) then
    raise exception 'Complete 54-table recovery inventory is required'
      using errcode='22023';
  end if;
  for name in select unnest(allowlist) loop
    if jsonb_typeof(target_tables->name) is distinct from 'array' or
       jsonb_typeof(target_expected_counts->name) is distinct from 'number' then
      raise exception 'Missing or invalid recovery payload/count: %',name
        using errcode='22023';
    end if;
    expected_count:=(target_expected_counts->>name)::bigint;
    if expected_count<0 or expected_count<>jsonb_array_length(target_tables->name) then
      raise exception 'Recovery preflight row-count mismatch for %',name
        using errcode='22023';
    end if;
    if expected_count>200000 then
      raise exception 'QA recovery batch row-count exceeds reviewed bound for %',name
        using errcode='54000';
    end if;
  end loop;

  -- A single PostgreSQL function invocation is ONE transaction. If ANY
  -- table import, FK, trigger, count or finalization fails, previous clears
  -- and writes are rolled back. This cannot atomically restore R2 objects.
  perform public.school_restore_clear_operational_data(target_job);
  for name in select unnest(allowlist) loop
    rows_applied:=public.school_restore_apply_table(target_job,name,target_tables->name);
    expected_count:=(target_expected_counts->>name)::bigint;
    if rows_applied is distinct from expected_count then
      raise exception 'Atomic replay applied % rows for % instead of %',
        rows_applied,name,expected_count using errcode='55000';
    end if;
    total_rows:=total_rows+rows_applied;
  end loop;
  if not public.school_restore_complete(target_job,target_expected_counts,'{}'::jsonb,
    target_auth_expected,target_auth_reconciled,
    target_backup_key,target_schema_version,target_school_name,target_school_code,
    'QA isolated atomic relational replay only. R2 objects and encrypted ZIP require separate certified recovery.') then
    raise exception 'Isolated recovery job was not completed' using errcode='55000';
  end if;
  return jsonb_build_object('job_id',target_job,'status','completed',
    'tables',array_length(allowlist,1),'rows',total_rows,
    'database',current_database(),'r2_restored',false,'cutover_authorized',false);
end
$qa$;

revoke all on function public.qa_restore_atomic_replay(
  uuid,jsonb,jsonb,integer,integer,text,text,text,text
) from public;
-- Deliberately DO NOT grant this proposed QA-only helper to the Worker runtime.
insert into app.schema_migrations(version)
values ('0093_qa_isolated_atomic_restore_replay')
on conflict do nothing;
commit;
