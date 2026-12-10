-- Restore-compatible backup support for permanent student aliases.
-- Idempotent and additive; never rewinds a serial or changes an issued short ID.
begin;
create or replace function public.backup_worker_read_batch(
  target_backup uuid,
  target_requests jsonb
)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_catalog
as $fn$
declare
  allowed constant text[]:=array[
    'school_settings','id_card_settings','id_card_deletion_tombstones','profiles','teachers','headteachers',
    'academic_years','terms','classes','subjects','class_subjects','class_timetable_entries',
    'school_prospectuses','school_prospectus_sections','school_prospectus_items','school_prospectus_revisions',
    'user_class_access','students','student_public_alias_sequences','student_public_aliases','student_guardians','guardian_links','enrollments','student_id_cards',
    'id_card_events','staff_id_cards','staff_id_card_events','class_attendance_registers','student_attendance_entries',
    'grading_scales','assessment_schemes','assessment_components','student_reports','subject_scores','subject_results',
    'assessment_score_entries','emergency_academic_delegations','emergency_academic_delegation_events',
    'academic_period_controls','report_correction_requests','report_correction_events','student_lifecycle_events',
    'transcript_issuances','data_retention_policies','privacy_requests','security_events','security_verification_runs',
    'recovery_test_runs','certificate_templates','teacher_award_categories','certificate_batches','certificates',
    'certificate_events','report_workflow_events','report_revisions','report_publications','report_card_templates',
    'notifications','notification_outbox','import_batches','import_errors','audit_log','audit_log_archives',
    'audit_log_archive_entries','client_error_events','system_maintenance_log'
  ];
  request_count integer;
  item jsonb;
  table_name text;
  page_offset integer;
  page_limit integer;
  page_rows jsonb;
  result jsonb:='{}'::jsonb;
begin
  if target_backup is null then
    raise exception 'backup id is required' using errcode='22023';
  end if;
  if jsonb_typeof(target_requests)<>'array' then
    raise exception 'backup batch requests must be an array' using errcode='22023';
  end if;

  request_count:=jsonb_array_length(target_requests);
  if request_count<1 or request_count>16 then
    raise exception 'backup batch must contain between 1 and 16 table requests' using errcode='22023';
  end if;

  if not exists(
    select 1 from public.backup_exports
     where id=target_backup and status='processing'
  ) then
    raise exception 'backup is not processing' using errcode='55000';
  end if;

  for item in select value from jsonb_array_elements(target_requests)
  loop
    table_name:=btrim(coalesce(item->>'table',''));
    if not (table_name=any(allowed)) then
      raise exception 'backup table is not allowlisted: %',table_name using errcode='42501';
    end if;
    if to_regclass(format('public.%I',table_name)) is null then
      raise exception 'backup table is unavailable: %',table_name using errcode='42P01';
    end if;

    page_offset:=coalesce(nullif(item->>'offset','')::integer,0);
    page_limit:=coalesce(nullif(item->>'limit','')::integer,1000);
    if page_offset<0 or page_limit<1 or page_limit>1000 then
      raise exception 'invalid backup page request' using errcode='22023';
    end if;

    execute format(
      'select coalesce(jsonb_agg(to_jsonb(t)),''[]''::jsonb)
         from (select * from public.%I order by ctid offset $1 limit $2) t',
      table_name
    ) into page_rows using page_offset,page_limit;

    result:=result||jsonb_build_object(table_name,coalesce(page_rows,'[]'::jsonb));
  end loop;

  update public.backup_exports
     set heartbeat_at=now()
   where id=target_backup and status='processing';

  return result;
end
$fn$;

create or replace function public.backup_worker_read_table(
  target_table text,
  target_offset integer default 0,
  target_limit integer default 1000
)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_catalog
as $fn$
declare
  allowed constant text[]:=array[
    'school_settings','id_card_settings','id_card_deletion_tombstones','profiles','teachers','headteachers',
    'academic_years','terms','classes','subjects','class_subjects','class_timetable_entries',
    'school_prospectuses','school_prospectus_sections','school_prospectus_items','school_prospectus_revisions',
    'user_class_access','students','student_public_alias_sequences','student_public_aliases','student_guardians','guardian_links','enrollments','student_id_cards',
    'id_card_events','staff_id_cards','staff_id_card_events','class_attendance_registers','student_attendance_entries',
    'grading_scales','assessment_schemes','assessment_components','student_reports','subject_scores','subject_results',
    'assessment_score_entries','emergency_academic_delegations','emergency_academic_delegation_events',
    'academic_period_controls','report_correction_requests','report_correction_events','student_lifecycle_events',
    'transcript_issuances','data_retention_policies','privacy_requests','security_events','security_verification_runs',
    'recovery_test_runs','certificate_templates','teacher_award_categories','certificate_batches','certificates',
    'certificate_events','report_workflow_events','report_revisions','report_publications','report_card_templates',
    'license_plans','school_licenses','platform_access_locks','license_events','license_verification_logs',
    'license_feature_catalog','license_plan_revisions','license_entitlement_overrides','license_binding_sessions',
    'platform_distribution_authorities','platform_audit_archives','platform_package_templates','platform_package_artifacts',
    'platform_package_events','platform_package_reconciliation','notifications','notification_outbox','import_batches',
    'import_errors','audit_log','audit_log_archives','audit_log_archive_entries','client_error_events',
    'system_maintenance_log','backup_exports','backup_storage_objects'
  ];
  result jsonb;
begin
  if not (target_table=any(allowed)) then
    raise exception 'backup table is not allowlisted' using errcode='42501';
  end if;
  if target_offset<0 or target_limit<1 or target_limit>1000 then
    raise exception 'invalid backup page request' using errcode='22023';
  end if;
  execute format(
    'select coalesce(jsonb_agg(to_jsonb(t)),''[]''::jsonb) from (select * from public.%I offset $1 limit $2) t',
    target_table
  ) into result using target_offset,target_limit;
  return coalesce(result,'[]'::jsonb);
end
$fn$;


create or replace function public.school_restore_apply_student_public_alias_table(
 target_job uuid,target_table text,target_rows jsonb
) returns integer language plpgsql security definer set search_path=public,pg_catalog
as $alias_restore$
declare
 actor uuid;
 clean_name text:=lower(btrim(coalesce(target_table,'')));
 new_count integer:=0;
 declared_count integer:=0;
 corrupt boolean;
begin
 actor:=public.backup_worker_require_restore_context(null);
 if clean_name not in ('student_public_alias_sequences','student_public_aliases')
   or jsonb_typeof(target_rows) is distinct from 'array'
 then raise exception 'Permanent alias restore payload is invalid' using errcode='22023';end if;
 if not exists(select 1 from public.school_restore_jobs
   where id=target_job and initiated_by=actor and status='restoring')
 then raise exception 'Permanent alias restore job has no authorization' using errcode='42501';end if;
 declared_count:=jsonb_array_length(target_rows);
 if clean_name='student_public_alias_sequences' then
   -- Persist the highest ever issued number; a restore must never rewind it.
   insert into public.student_public_alias_sequences(class_prefix,last_number,updated_at)
   select r.class_prefix,r.last_number,coalesce(r.updated_at,now())
   from jsonb_populate_recordset(null::public.student_public_alias_sequences,target_rows) r
   on conflict(class_prefix) do update
     set last_number=greatest(public.student_public_alias_sequences.last_number,excluded.last_number),
         updated_at=now();
   get diagnostics new_count=row_count;
 else
   -- Existing never-recycled UUID mappings are sacrosanct. Importing the exact
   -- same row is idempotent; changing its identifier is an integrity failure.
   select exists(
     select 1 from jsonb_populate_recordset(null::public.student_public_aliases,target_rows) r
     join public.student_public_aliases old on old.student_id=r.student_id
     where old.public_admission_no is distinct from r.public_admission_no
        or old.school_code is distinct from r.school_code
        or old.class_prefix is distinct from r.class_prefix
        or old.serial_no is distinct from r.serial_no
   ) into corrupt;
   if corrupt then raise exception 'Immutable historical admission alias conflict' using errcode='23505';end if;
   insert into public.student_public_aliases
      (student_id,public_admission_no,school_code,class_prefix,serial_no,created_at)
   select r.student_id,r.public_admission_no,r.school_code,r.class_prefix,r.serial_no,coalesce(r.created_at,now())
   from jsonb_populate_recordset(null::public.student_public_aliases,target_rows) r
   on conflict(student_id) do nothing;
   get diagnostics new_count=row_count;
 end if;
 -- Match the package's verified row count, including identical existing rows.
 update public.school_restore_jobs
 set restored_table_counts=jsonb_set(coalesce(restored_table_counts,'{}'::jsonb),
     array[clean_name],to_jsonb(declared_count),true),
     updated_at=now()
 where id=target_job and initiated_by=actor;
 if not found then raise exception 'Permanent alias restore job vanished' using errcode='55000';end if;
 return declared_count;
end
$alias_restore$;
revoke all on function public.school_restore_apply_student_public_alias_table(uuid,text,jsonb) from public;
grant execute on function public.school_restore_apply_student_public_alias_table(uuid,text,jsonb) to edusentia_worker_runtime;

insert into app.schema_migrations(version) values('0103_student_public_alias_backup_restore') on conflict do nothing;
commit;
