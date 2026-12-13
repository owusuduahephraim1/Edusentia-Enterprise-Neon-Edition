-- PostgreSQL 17 acceptance against disposable synthetic-only school data.
set app.test_tenant = '10000000-0000-4000-8000-000000000001';
set app.test_user = '10000000-0000-4000-8000-000000000003';
set app.test_role = 'class_teacher';
set app.test_mfa = 'on';
set app.test_locked = 'off';

insert into app.tenants(id) values ('10000000-0000-4000-8000-000000000001');
insert into public.profiles(id,role) values
('10000000-0000-4000-8000-000000000002','principal'),
('10000000-0000-4000-8000-000000000003','class_teacher'),
('10000000-0000-4000-8000-000000000004','subject_teacher');
insert into public.classes(id,name,class_teacher_id) values
('20000000-0000-4000-8000-000000000001','Synthetic Class','10000000-0000-4000-8000-000000000003');
insert into public.terms(id,name,academic_year_id) values
('20000000-0000-4000-8000-000000000003','Synthetic Term','20000000-0000-4000-8000-000000000002');
insert into public.class_subjects(class_id,subject_id) values
('20000000-0000-4000-8000-000000000001','60000000-0000-4000-8000-000000000001');
insert into public.assessment_components(id,scheme_id) values
('60000000-0000-4000-8000-000000000003','60000000-0000-4000-8000-000000000002');
insert into public.students(id,first_name,last_name,admission_no)
select ('30000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,
 'Synthetic', 'Learner '||i, 'SYN-'||i
from generate_series(1,5) g(i);
insert into public.enrollments(id,student_id,class_id,academic_year_id)
select ('40000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,
       ('30000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,
       '20000000-0000-4000-8000-000000000001'::uuid,
       '20000000-0000-4000-8000-000000000002'::uuid
from generate_series(1,5) g(i);
insert into public.student_reports(id,enrollment_id,term_id,report_number,teacher_comment,head_comment)
select ('50000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,
 ('40000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,
 '20000000-0000-4000-8000-000000000003'::uuid,
 'RPT-SYN-'||i,'Synthetic teacher comment','Synthetic Principal comment'
from generate_series(1,5) g(i);
-- Report 3 deliberately has no subject results, to test the fail-closed path.
insert into public.subject_results(id,report_id,subject_id,scheme_id)
select ('70000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,
 ('50000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,
 '60000000-0000-4000-8000-000000000001'::uuid,
 '60000000-0000-4000-8000-000000000002'::uuid
from generate_series(1,5) g(i) where i<>3;
insert into public.assessment_score_entries(subject_result_id,component_id)
select id,'60000000-0000-4000-8000-000000000003'::uuid from public.subject_results;

do $qa$
begin
  if not public.report_principal_approval_is_optional() then raise exception 'Default must be optional for an existing tenant'; end if;
  if not 'published'=any(public.allowed_report_transitions('50000000-0000-4000-8000-000000000001')) then
    raise exception 'Assigned Class Teacher should have the direct option';
  end if;
end $qa$;

select public.transition_report_status('50000000-0000-4000-8000-000000000001','published','Direct Class Teacher test',1);

do $qa$
begin
  if not exists (select 1 from public.student_reports r where r.id='50000000-0000-4000-8000-000000000001'
    and r.status='published' and r.submitted_by=auth.uid() and r.published_by=auth.uid()
    and r.approved_at is null and r.approved_by is null) then
    raise exception 'Direct publication incorrectly asserts approval or failed to set the publisher';
  end if;
  if not exists (select 1 from public.report_publications p where p.report_id='50000000-0000-4000-8000-000000000001'
    and p.approval_method='teacher_direct' and p.revoked_at is null) then
    raise exception 'Direct publication provenance missing';
  end if;
  if not exists (select 1 from public.test_notifications n where n.recipient_id='10000000-0000-4000-8000-000000000002'
    and n.target_report_id='50000000-0000-4000-8000-000000000001'
    and n.title='Report published directly by Class Teacher') then
    raise exception 'Principal oversight notification missing';
  end if;
  if not exists (select 1 from public.report_revisions where report_id='50000000-0000-4000-8000-000000000001')
     or not exists (select 1 from public.report_workflow_events where report_id='50000000-0000-4000-8000-000000000001') then
    raise exception 'Revision or audit trail missing';
  end if;
end $qa$;

-- Mandatory mode prevents bypass, while the original approval flow still works.
update app.tenants set settings='{"report_principal_approval_mode":"mandatory"}' where id='10000000-0000-4000-8000-000000000001';
do $qa$ declare denied boolean:=false;
begin
  begin
    perform public.transition_report_status('50000000-0000-4000-8000-000000000002','published','Must refuse',1);
  exception when sqlstate '42501' then denied:=true;
  end;
  if not denied then raise exception 'Mandatory policy allowed direct publication'; end if;
end $qa$;
select public.transition_report_status('50000000-0000-4000-8000-000000000002','submitted','For Principal',1);
set app.test_user = '10000000-0000-4000-8000-000000000002';
set app.test_role = 'principal';
select public.transition_report_status('50000000-0000-4000-8000-000000000002','approved','Principal approved',2);
set app.test_user = '10000000-0000-4000-8000-000000000003';
set app.test_role = 'class_teacher';
select public.transition_report_status('50000000-0000-4000-8000-000000000002','published','Published after approval',3);

do $qa$
begin
  if not exists(select 1 from public.report_publications p
    join public.student_reports r on r.id=p.report_id
    where r.id='50000000-0000-4000-8000-000000000002'
      and p.approval_method='principal_approved' and r.approved_by='10000000-0000-4000-8000-000000000002') then
    raise exception 'Legacy Principal approval publication changed';
  end if;
end $qa$;

update app.tenants set settings='{"report_principal_approval_mode":"optional"}' where id='10000000-0000-4000-8000-000000000001';

-- Missing subject/required marks must reject direct publication.
do $qa$ declare denied boolean:=false;
begin
  begin perform public.transition_report_status('50000000-0000-4000-8000-000000000003','published','Incomplete',1);
  exception when others then
    if sqlerrm like '%All assigned subjects must be completed%' then denied:=true; else raise; end if;
  end;
  if not denied then raise exception 'Incomplete report published directly'; end if;
end $qa$;

-- Subject Teacher cannot publish an assigned Class Teacher's draft.
set app.test_user = '10000000-0000-4000-8000-000000000004';
set app.test_role = 'subject_teacher';
do $qa$ declare denied boolean:=false;
begin
  begin perform public.transition_report_status('50000000-0000-4000-8000-000000000004','published','Unauthorized',1);
  exception when sqlstate '42501' then denied:=true;
  end;
  if not denied then raise exception 'Subject Teacher directly published a class report'; end if;
end $qa$;
set app.test_user = '10000000-0000-4000-8000-000000000003';
set app.test_role = 'class_teacher';

-- Protected session and term locks also block direct publication.
set app.test_mfa = 'off';
do $qa$ declare denied boolean:=false;
begin
  begin perform public.transition_report_status('50000000-0000-4000-8000-000000000004','published','No MFA',1);
  exception when sqlstate '42501' then denied:=true;
  end;
  if not denied then raise exception 'MFA bypassed'; end if;
end $qa$;
set app.test_mfa = 'on';
set app.test_locked = 'on';
do $qa$ declare denied boolean:=false;
begin
  begin perform public.transition_report_status('50000000-0000-4000-8000-000000000004','published','Locked',1);
  exception when sqlstate '42501' then denied:=true;
  end;
  if not denied then raise exception 'Term lock bypassed'; end if;
end $qa$;
set app.test_locked = 'off';

-- Bulk runs per-report guards; incomplete records stay unchanged and failures are counted.
create temporary table test_bulk_result as
select public.bulk_transition_class_reports(
  '20000000-0000-4000-8000-000000000003'::uuid,
  '20000000-0000-4000-8000-000000000001'::uuid,
  'published'::public.report_status,'Synthetic bulk direct publication'
) result;
do $qa$
begin
  if (select (result->>'transitioned_reports')::integer from test_bulk_result)<>2
    or (select (result->>'failed_reports')::integer from test_bulk_result)<>1 then
    raise exception 'Bulk direct publication must return two successes and one incomplete failure';
  end if;
  if not exists(select 1 from public.student_reports where id='50000000-0000-4000-8000-000000000003' and status='draft') then
    raise exception 'Bulk publication changed incomplete report';
  end if;
  if (select count(*) from public.report_publications where approval_method='teacher_direct')<>3 then
    raise exception 'Bulk publication did not preserve direct publication provenance';
  end if;
end $qa$;

-- Fail closed without the tenant record; never grant another school a policy by default.
set app.test_tenant = '10000000-0000-4000-8000-000000000999';
do $qa$
begin
  if public.report_principal_approval_is_optional() then raise exception 'Missing tenant policy must fail closed'; end if;
end $qa$;
set app.test_tenant = '10000000-0000-4000-8000-000000000001';
update app.tenants set settings='{"report_principal_approval_mode":"mandatory"}' where id='10000000-0000-4000-8000-000000000001';
do $qa$
begin
  if not exists(select 1 from public.report_publications
    where report_id='50000000-0000-4000-8000-000000000001'
      and approval_method='teacher_direct') then
    raise exception 'Switching to mandatory overwrote historical direct publication';
  end if;
end $qa$;
select 'PASS: optional/mandatory Principal approval, MFA, tenant scope, completeness, bulk and provenance' result;
