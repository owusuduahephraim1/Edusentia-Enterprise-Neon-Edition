-- Explicitly simulate an accidental shared or misrouted school database.
-- All changes are rolled back. Never run this test against a real school DB.
begin;
insert into app.tenants(id,code)
values('00000000-0000-4000-8000-000000000002','SCHOOL_B');

do $school_boundary_test$
declare
 v_tenant uuid:='00000000-0000-4000-8000-000000000001';
 v_admin uuid:='00000000-0000-4000-8000-000000000030';
 v_principal uuid:='00000000-0000-4000-8000-000000000040';
 v_student uuid:='00000000-0000-4000-8000-000000000010';
begin
 perform app.set_test_session(v_tenant,v_principal,'principal',2);
 begin
   perform public.ghana_candidate_local_assessment_index(v_student);
   raise exception 'QA FAILED: index exposed certified student records in a shared school database';
 exception when sqlstate '42501' then null;
 end;
 begin
   perform public.ghana_cass_evidence_list(v_student,2027);
   raise exception 'QA FAILED: CASS evidence listing allowed a shared school DB';
 exception when sqlstate '42501' then null;
 end;
 perform app.set_test_session(v_tenant,v_admin,'system_admin',2);
 begin
   perform public.ghana_cass_evidence_action('create',
     jsonb_build_object('student_id',v_student,'exam_year',2027,
      'data',jsonb_build_object('form_level',1,'period_code','F1S1',
        'subject_code','ENG','evidence_kind','local_assessment',
        'evidence_status','present','reference_label','QA synthetic')));
   raise exception 'QA FAILED: CASS evidence write allowed a shared school DB';
 exception when sqlstate '42501' then null;
 end;
 perform public.ghana_qa_assert(
   not exists(select 1 from public.ghana_cass_evidence_items),
   'shared-database rejection must not create a student CASS record');
end;
$school_boundary_test$;
rollback;

-- Ensure the emergency-release guard did not mutate the synthetic school.
select public.ghana_qa_assert(
 (select count(*) from app.tenants)=1,
 'temporary second tenant was fully rolled back');
