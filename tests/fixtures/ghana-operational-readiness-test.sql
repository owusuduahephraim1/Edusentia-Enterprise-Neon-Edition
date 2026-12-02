-- Actual school-readiness aggregate RPC, tested as safe counts only.
do $ghana_readiness_qa$
declare
 v_tenant uuid:='00000000-0000-4000-8000-000000000001';
 v_other uuid:='00000000-0000-4000-8000-000000000002';
 v_admin uuid:='00000000-0000-4000-8000-000000000030';
 v_result jsonb;
 v_denied boolean:=false;
begin
 perform app.set_test_session(v_tenant,v_admin,'system_admin',2);
 v_result:=public.ghana_operational_readiness_counts();
 perform public.ghana_qa_assert((v_result->>'students')::int=1,'only 1 nondeleted active pupil');
 perform public.ghana_qa_assert((v_result->>'teachers')::int=1,'only active nondeleted teachers');
 perform public.ghana_qa_assert((v_result->>'classes')::int=1,'only active nondeleted classes');
 perform public.ghana_qa_assert((v_result->>'assessment_schemes')::int=1,'only active schemes');
 perform public.ghana_qa_assert((v_result->>'grading_scales')::int=1,'exclude deleted grading bands');
 perform public.ghana_qa_assert((v_result->>'subjects')::int=1,'only active subjects');
 perform public.ghana_qa_assert((v_result->>'active_years')::int=1,'only active years');
 perform public.ghana_qa_assert((v_result->>'active_terms')::int=1,'only active terms');
 perform public.ghana_qa_assert((select count(*) from jsonb_object_keys(v_result))=8,'8 public aggregate fields only');

 perform app.set_test_session(v_tenant,v_admin,'principal',2);
 perform public.ghana_qa_assert(public.ghana_operational_readiness_counts()=v_result,
   'principal must read the same school-only aggregate');

 perform app.set_test_session(v_tenant,v_admin,'class_teacher',2);
 begin
   perform public.ghana_operational_readiness_counts();
 exception when insufficient_privilege then v_denied:=true;
 end;
 perform public.ghana_qa_assert(v_denied,'teacher aggregate must be forbidden');

 v_denied:=false;
 perform app.set_test_session(v_other,v_admin,'system_admin',2);
 begin
   perform public.ghana_operational_readiness_counts();
 exception when insufficient_privilege then v_denied:=true;
 end;
 perform public.ghana_qa_assert(v_denied,'foreign-school context must be forbidden');

 perform public.ghana_qa_assert(
   not has_function_privilege('ghana_qa_unprivileged',
     'public.ghana_operational_readiness_counts()','EXECUTE'),
   'unprivileged SQL caller must not be granted aggregate');
 perform public.ghana_qa_assert(
   has_function_privilege('edusentia_worker_runtime',
     'public.ghana_operational_readiness_counts()','EXECUTE'),
   'Worker gets only restricted aggregate function grant');
end;
$ghana_readiness_qa$;
