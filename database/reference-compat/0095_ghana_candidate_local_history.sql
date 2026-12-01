begin;

-- Ghana Stage 3: bounded, read-only local student assessment history.
-- Intentionally does NOT claim that term reports equal uploaded WAEC CASS.
-- Only installed in an isolated per-school database after verified migration.
create or replace function public.ghana_candidate_local_assessment_index(target_student_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'pg_catalog','public','app','auth','extensions'
as $ghana_candidate_local_index$
declare
  v_records jsonb := '[]'::jsonb;
  v_truncated boolean := false;
begin
  if target_student_id is null
     or auth.uid() is null
     or auth.uid() is distinct from app.current_user_id()
     or app.current_tenant_id() is null
     or public.current_app_role()::text not in ('system_admin','principal')
     or app.current_aal() < 2 then
    raise exception 'Access denied' using errcode='42501';
  end if;
  -- Certified academic tables do not carry tenant_id on every student row.
  -- This RPC is valid only inside a single-school Neon database. Never run it
  -- against the shared control plane or an unexpectedly pooled tenant DB.
  if (select count(*) from app.tenants)<>1
     or not exists(select 1 from app.tenants where id=app.current_tenant_id()) then
    raise exception 'School database boundary could not be verified'
      using errcode='42501';
  end if;
  perform public.require_sensitive_access();
  if not public.license_read_allowed() then
    raise exception 'School academic records are unavailable under the current licence'
      using errcode='42501';
  end if;
  perform public.require_license_feature('core_records');
  if not public.can_view_student_history(target_student_id) then
    raise exception 'Access denied' using errcode='42501';
  end if;
  if not exists(
    select 1 from public.students s
    where s.id=target_student_id
    -- Archived learners remain visible to authorised leaders, consistent with
    -- the existing certified Student Academic History workspace.
  ) then
    raise exception 'Student record not found' using errcode='P0002';
  end if;

  -- No student names, admission numbers, birth dates, marks or scores returned.
  -- Missing local report subjects are not proof of missing CASS on WAEC's portal.
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'academic_year',x.academic_year_name,
      'term_id',x.term_id,
      'term_name',x.term_name,
      'term_sequence',x.term_sequence,
      'class_name',x.class_name,
      'report_id',x.report_id,
      'report_status',x.report_status,
      'subject_code',x.subject_code,
      'subject_name',x.subject_name,
      'has_local_subject_result',x.subject_result_id is not null,
      'assessment_components_recorded',x.components_recorded,
      'assessment_components_expected',x.components_expected
    )
    order by x.year_start nulls last,x.academic_year_name,x.term_sequence,x.subject_code nulls last,x.report_id
  ),'[]'::jsonb) into v_records
  from (
    select
      y.name::text academic_year_name,y.start_date year_start,
      t.id term_id,t.name::text term_name,t.sequence term_sequence,
      c.name::text class_name,r.id report_id,r.status::text report_status,
      sr.id subject_result_id,s.code::text subject_code,s.name::text subject_name,
      (select count(*)::int from public.assessment_score_entries ae
       where ae.subject_result_id=sr.id) components_recorded,
      (select count(*)::int from public.assessment_components ac
       where ac.scheme_id=sr.scheme_id) components_expected
    from public.enrollments e
    join public.student_reports r
      on r.enrollment_id=e.id and r.deleted_at is null
    join public.terms t
      on t.id=r.term_id and t.deleted_at is null and t.academic_year_id=e.academic_year_id
    join public.academic_years y
      on y.id=e.academic_year_id and y.deleted_at is null
    join public.classes c
      on c.id=e.class_id and c.deleted_at is null
    left join public.subject_results sr on sr.report_id=r.id
    left join public.subjects s on s.id=sr.subject_id
    where e.student_id=target_student_id and e.deleted_at is null
    order by y.start_date nulls last,y.name,t.sequence,s.code nulls last,r.id
    limit 201
  ) x;

  v_truncated := jsonb_array_length(v_records) > 200;
  if v_truncated then
    v_records := v_records - 200;
  end if;
  return jsonb_build_object(
    'source','internal_edusentia_reports_not_waec_cass',
    'student_id',target_student_id,
    'records',v_records,
    'truncated',v_truncated,
    'waec_portal_verified',false,
    'official_eligibility','not_determined',
    'notice','Local assessment history is not proof of WAEC CASS upload or BECE/WASSCE eligibility.'
  );
end;
$ghana_candidate_local_index$;

revoke all on function public.ghana_candidate_local_assessment_index(uuid) from public;
grant execute on function public.ghana_candidate_local_assessment_index(uuid) to edusentia_worker_runtime;

insert into app.schema_migrations(version)
values ('0095_ghana_candidate_local_history')
on conflict do nothing;
commit;
