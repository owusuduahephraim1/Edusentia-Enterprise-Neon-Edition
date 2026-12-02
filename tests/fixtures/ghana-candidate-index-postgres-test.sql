-- Real PostgreSQL 17 syntax, history and privilege checks for migration 0095.
-- Synthetic school and learner IDs only. No real students or WAEC results.
do $ghana_local_index_qa$
declare
  school uuid:='00000000-0000-4000-8000-000000000001';
  student uuid:='00000000-0000-4000-8000-000000000010';
  admin uuid:='00000000-0000-4000-8000-000000000030';
  principal uuid:='00000000-0000-4000-8000-000000000040';
  data jsonb;
begin
  perform app.set_test_session(school,admin,'system_admin',1);
  begin
    perform public.ghana_candidate_local_assessment_index(student);
    raise exception 'QA FAILED: candidate history accessible without MFA';
  exception when sqlstate '42501' then null;
  end;

  perform app.set_test_session(school,admin,'class_teacher',2);
  begin
    perform public.ghana_candidate_local_assessment_index(student);
    raise exception 'QA FAILED: class teacher received leadership-only index';
  exception when sqlstate '42501' then null;
  end;

  perform app.set_test_session(school,principal,'principal',2);
  data:=public.ghana_candidate_local_assessment_index(student);
  perform public.ghana_qa_assert(
    jsonb_array_length(data->'records')=2,
    'index retains historical published and current draft periods');
  perform public.ghana_qa_assert(
    data->>'source'='internal_edusentia_reports_not_waec_cass',
    'index cannot be represented as official WAEC CASS');
  perform public.ghana_qa_assert(
    data->>'waec_portal_verified'='false'
      and data->>'official_eligibility'='not_determined',
    'local index cannot certify WAEC data or eligibility');
  perform public.ghana_qa_assert(
    (data#>>'{records,0,academic_year}')='2024/2025',
    'historical year is indexed first');
  perform public.ghana_qa_assert(
    (data#>>'{records,0,assessment_components_recorded}')='1'
      and (data#>>'{records,0,assessment_components_expected}')='2',
    'component completeness is counted without disclosing marks');
  perform public.ghana_qa_assert(
    (data#>>'{records,1,report_status}')='draft',
    'draft local report is not incorrectly counted as WAEC upload');
  perform public.ghana_qa_assert(
    not (data::text ~ '"(raw_score|weighted_score|total_score|admission_no|date_of_birth)"'),
    'individual marks and student identifiers are not in response');

  -- Existing certified Student Academic History supports archived learners.
  update public.students set deleted_at=now() where id=student;
  data:=public.ghana_candidate_local_assessment_index(student);
  perform public.ghana_qa_assert(jsonb_array_length(data->'records')=2,
    'authorised principal may access archived learner history');
  update public.students set deleted_at=null where id=student;

  begin
    perform public.ghana_candidate_local_assessment_index(
      '00000000-0000-4000-8000-000000000099'::uuid);
    raise exception 'QA FAILED: unknown learner was accepted';
  exception
    when sqlstate '42501' or sqlstate 'P0002' then null;
  end;
end;
$ghana_local_index_qa$;

do $ghana_acl$
begin
  perform public.ghana_qa_assert(
    has_function_privilege('edusentia_worker_runtime',
    'public.ghana_candidate_local_assessment_index(uuid)','EXECUTE'),
    'Worker-only function grant is mandatory');
  perform public.ghana_qa_assert(
    not has_function_privilege('ghana_qa_unprivileged',
    'public.ghana_candidate_local_assessment_index(uuid)','EXECUTE'),
    'Public execute on individual student history is forbidden');
end;
$ghana_acl$;
