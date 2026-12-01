-- Ghana Stage 3 metadata-only PRE-MIGRATION release gate (read-only).
-- Run only against a deliberately isolated, disposable school database branch.
-- It reads pg_catalog, school settings counts and schema metadata, never learner data.
-- This file does not apply migrations, modify school settings or submit data to WAEC.
begin transaction read only;

do $ghana_cass_preflight$
declare
  item text;
  missing text[]:='{}';
  v_role record;
  required_functions text[]:=array[
    'auth.uid()',
    'app.current_user_id()','app.current_tenant_id()','app.current_aal()',
    'public.current_app_role()',
    'public.require_sensitive_access()',
    'public.license_read_allowed()','public.license_write_allowed()',
    'public.require_license_feature(text)',
    'public.can_view_student_history(uuid)',
    'public.ghana_shs_profile_enabled()',
    'public.safe_uuid(text)',
    'audit.record_auth_event(uuid,uuid,text,jsonb)'
  ];
  required_columns text[]:=array[
    'app.tenants.id',
    'public.students.id',
    'public.school_settings.institution_type',
    'public.school_settings.created_at',
    'public.enrollments.id',
    'public.enrollments.student_id',
    'public.enrollments.academic_year_id',
    'public.enrollments.class_id',
    'public.enrollments.deleted_at',
    'public.student_reports.id',
    'public.student_reports.enrollment_id',
    'public.student_reports.term_id',
    'public.student_reports.status',
    'public.student_reports.deleted_at',
    'public.terms.id',
    'public.terms.academic_year_id',
    'public.terms.name',
    'public.terms.sequence',
    'public.terms.deleted_at',
    'public.academic_years.id',
    'public.academic_years.name',
    'public.academic_years.start_date',
    'public.academic_years.deleted_at',
    'public.classes.id',
    'public.classes.name',
    'public.classes.deleted_at',
    'public.subject_results.id',
    'public.subject_results.report_id',
    'public.subject_results.subject_id',
    'public.subject_results.scheme_id',
    'public.subjects.id',
    'public.subjects.name',
    'public.subjects.code',
    'public.assessment_score_entries.subject_result_id',
    'public.assessment_components.scheme_id',
    'audit.events.tenant_id',
    'audit.events.actor_id',
    'audit.events.action',
    'audit.events.metadata'
  ];
  v_parts text[];
  v_ns text;
  v_table text;
  v_column text;
  v_tenant_count integer;
begin
  foreach item in array required_functions loop
    if to_regprocedure(item) is null then
      missing:=array_append(missing,'function: '||item);
    end if;
  end loop;
  foreach item in array required_columns loop
    v_parts:=string_to_array(item,'.');
    v_ns:=v_parts[1];v_table:=v_parts[2];v_column:=v_parts[3];
    if not exists(
      select 1 from pg_catalog.pg_attribute a
      join pg_catalog.pg_class c on c.oid=a.attrelid
      join pg_catalog.pg_namespace n on n.oid=c.relnamespace
      where n.nspname=v_ns and c.relname=v_table
        and a.attname=v_column and a.attnum>0 and not a.attisdropped
    ) then
      missing:=array_append(missing,'column: '||item);
    end if;
  end loop;
  if array_length(missing,1)>0 then
    raise exception 'Stage 3 preflight refused migration; missing required schema: %',
      array_to_string(missing,', ')
      using errcode='P0001';
  end if;

  select rolcanlogin,rolsuper,rolbypassrls into v_role
  from pg_catalog.pg_roles
  where rolname='edusentia_worker_runtime';
  if not found or v_role.rolsuper or v_role.rolbypassrls then
    raise exception 'Stage 3 preflight refused migration: unsafe or missing runtime role'
      using errcode='42501';
  end if;
  if not has_function_privilege('edusentia_worker_runtime',
    'audit.record_auth_event(uuid,uuid,text,jsonb)','EXECUTE') then
    raise exception 'Stage 3 preflight refused migration: audit event RPC cannot be called by Worker'
      using errcode='42501';
  end if;
  if not exists(select 1 from app.tenants) then
    raise exception 'Stage 3 preflight refused migration: no school tenant'
      using errcode='P0001';
  end if;
  select count(*)::integer into v_tenant_count from app.tenants;
  if v_tenant_count<>1 then
    raise notice 'Multiple tenant rows detected (count %). Verify isolated school database boundaries before release.',v_tenant_count;
  end if;
  raise notice 'Ghana Stage 3 metadata-only preflight PASS. Actual school-level runtime and privacy testing still required.';
end;
$ghana_cass_preflight$;

commit;
