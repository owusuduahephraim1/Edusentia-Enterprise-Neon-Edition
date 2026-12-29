-- Run only on the freshly initialized synthetic SHS database.
do $$begin if current_database() not like 'edusentia_lifecycle_shs_%' then raise exception 'Synthetic SHS only';end if;end$$;
begin;
select id as tenant_id from app.tenants \gset
select id as admin_id from authn.users where email like 'admin@%.synthetic.invalid' \gset
insert into authn.users(email,display_name) values('teacher@shs.synthetic.invalid','Synthetic Teacher') returning id as prof \gset
insert into app.tenant_memberships(tenant_id,user_id,role,status,mfa_required) values(:'tenant_id',:'prof','subject_teacher','active',false);
insert into public.profiles(id,full_name,role) values(:'prof','Synthetic Teacher','subject_teacher') on conflict(id) do update set role='subject_teacher';
insert into public.teachers(profile_id,staff_no,first_name,last_name,gender) values(:'prof','QAT1','QA','Teacher','Male') returning id as teacher \gset
insert into public.classes(name,level_order) values ('SHS 1 Science',101) returning id as c \gset
insert into public.classes(name,level_order) values ('SHS 2 Science',102) returning id as c2 \gset
insert into public.academic_years(name,start_date,end_date,is_active) values ('QA 26','2026-09-01','2027-08-01',true) returning id as y \gset
insert into public.academic_years(name,start_date,end_date) values ('QA 27','2027-09-01','2028-08-01') returning id as y2 \gset
insert into public.terms(name,sequence,academic_year_id,start_date,end_date,is_active) values('Term 3',3,:'y','2026-09-01','2027-01-01',true) returning id as t \gset
insert into public.students(admission_no,first_name,last_name,gender) values ('QA-03','Synthetic','Learner','Male') returning id as s \gset
insert into public.subjects(code,name) values('QAM','Core Mathematics') returning id as m \gset
insert into public.subjects(code,name) values('QAP','Physics') returning id as physics \gset
set local role edusentia_worker_runtime;
select app.set_request_context(:'tenant_id',:'admin_id','system_admin',2::smallint);
select neon_shs_academic_insert('programme','{"code":"SCI","name":"Science"}')->>'id' as p \gset
select neon_shs_academic_insert('level',jsonb_build_object('programme_id',:'p','name','Form 1','code','F1','level_order',1))->>'id' as l \gset
select neon_shs_academic_insert('mapping',jsonb_build_object('programme_id',:'p','subject_id',:'m','subject_category','core','required',true)) is not null;
select neon_shs_academic_insert('mapping',jsonb_build_object('programme_id',:'p','level_id',:'l','subject_id',:'physics','subject_category','elective','required',false)) is not null;
select neon_shs_academic_insert('level',jsonb_build_object('programme_id',:'p','name','Form 2','code','F2','level_order',2)) is not null;
select shs_place(jsonb_build_object('student_id',:'s','academic_year_id',:'y','programme_id',:'p','level_id',:'l','class_id',:'c','choices',jsonb_build_array(:'physics'))) is not null;
select jsonb_array_length(shs_plan_console()->'plans');
reset role;
select 'AUTO '|| (select count(*) from enrollments)||' class enrollments, '||(select count(*) from class_subjects)||' assignments, '||(select count(*) from class_timetable_entries)||' timetable entries, '||(select count(*) from sba_entry_scopes)||' SBA scopes';
select id as e from public.enrollments where student_id=:'s' \gset
set local role edusentia_worker_runtime;
select shs_schedule(jsonb_build_object('programme_id',:'p','academic_year_id',:'y','class_id',:'c','teacher_id',:'teacher','subject_id',:'physics','day_of_week','Monday','period_start','08:00','period_end','09:00'));
select set_config('qa.clash',jsonb_build_object('programme_id',:'p','academic_year_id',:'y','class_id',:'c','teacher_id',:'teacher','subject_id',:'m','day_of_week','Monday','period_start','08:15','period_end','08:45')::text,true);
do $$begin
 begin
  perform shs_schedule(current_setting('qa.clash')::jsonb);
 exception when others then
  if sqlerrm !~* '(overlap|clash|conflict|already|booked|occupied)' then raise;end if;
  raise info 'PASS conflicting lesson rejected: %',sqlerrm;
  return;
 end;
 raise exception 'Conflicting lesson accepted';
end $$;
reset role;
select 1/(not exists(select 1 from class_subjects where class_id=:'c' and subject_id=:'m' and active) and (select count(*) from class_timetable_entries)=1)::int;
set local role edusentia_worker_runtime;
select shs_schedule(jsonb_build_object('programme_id',:'p','academic_year_id',:'y','class_id',:'c','teacher_id',:'teacher','subject_id',:'m','day_of_week','Tuesday','period_start','09:00','period_end','10:00'));
select 'CHECK timetable entries '||jsonb_array_length(get_class_timetable_console(:'y',:'c')->'entries');
select sba_standardize_school_scopes(jsonb_build_object('term_id',:'t','action','preview')) as preview \gset
select sba_standardize_school_scopes(jsonb_build_object('action','apply','term_id',:'t','expected_fingerprint',:'preview'::jsonb->>'fingerprint','selected_scopes',:'preview'::jsonb->'scopes','policy_note','Isolated synthetic school assessment workflow only','confirm','APPROVE FIVE-COMPONENT SBA'));
select jsonb_build_object('term_id',:'t','class_id',:'c','subject_id',:'physics') as scope \gset
select sba_workspace('preview_scope',:'scope') as review \gset
select sba_workspace('configure',:'scope'::jsonb||jsonb_build_object('enabled',true,'expected_signature',:'review'::jsonb->>'component_signature','expected_scheme_id',:'review'::jsonb->>'scheme_id','policy_note','Synthetic school assessment workflow only'));
reset role;
set local role edusentia_worker_runtime;
select app.set_request_context(:'tenant_id',:'prof','subject_teacher',2::smallint);
select sba_workspace('roster',:'scope') as roster \gset
select 'CHECK roster '||jsonb_array_length(:'roster'::jsonb->'rows')||' learners';
select sba_workspace('save',:'scope'::jsonb||jsonb_build_object('enrollment_id',:'e','expected_version',0,'request_id',gen_random_uuid(),'components',(select jsonb_agg(jsonb_build_object('component_id',r->>'id','raw_score',round((r->>'maximum_score')::numeric*0.8,2))) from jsonb_array_elements(:'roster'::jsonb->'components') r))) as saved \gset
select 'CHECK weighted score '||(:'saved'::jsonb->>'total_score');
select 'CHECK submitted '||sba_workspace('submit',:'scope')::text;
reset role;
do $$begin
 if (select count(*) from student_reports)<>1 or exists(select 1 from subject_results where total_score is distinct from 80) then
   raise exception 'Expected one report with 80 per scored subject';
 end if;
end $$;
set local role edusentia_worker_runtime;
select app.set_request_context(:'tenant_id',:'admin_id','system_admin',2::smallint);
select 'CHECK review '||sba_workspace('review',:'scope'::jsonb||jsonb_build_object('decision','approved','expected_version',1))::text;
select jsonb_build_object('term_id',:'t','class_id',:'c','subject_id',:'m') as scope \gset
reset role;
set local role edusentia_worker_runtime;
select app.set_request_context(:'tenant_id',:'prof','subject_teacher',2::smallint);
select sba_workspace('roster',:'scope') as roster \gset
select 'CHECK roster '||jsonb_array_length(:'roster'::jsonb->'rows')||' learners';
select sba_workspace('save',:'scope'::jsonb||jsonb_build_object('enrollment_id',:'e','expected_version',:'saved'::jsonb->>'report_version','request_id',gen_random_uuid(),'components',(select jsonb_agg(jsonb_build_object('component_id',r->>'id','raw_score',round((r->>'maximum_score')::numeric*0.8,2))) from jsonb_array_elements(:'roster'::jsonb->'components') r))) as saved \gset
select 'CHECK weighted score '||(:'saved'::jsonb->>'total_score');
select 'CHECK submitted '||sba_workspace('submit',:'scope')::text;
reset role;
do $$begin
 if (select count(*) from student_reports)<>1 or exists(select 1 from subject_results where total_score is distinct from 80) then
   raise exception 'Expected one report with 80 per scored subject';
 end if;
end $$;
set local role edusentia_worker_runtime;
select app.set_request_context(:'tenant_id',:'admin_id','system_admin',2::smallint);
select 'CHECK review '||sba_workspace('review',:'scope'::jsonb||jsonb_build_object('decision','approved','expected_version',1))::text;
select :'saved'::jsonb->>'report_id' as rid \gset
savepoint before_checks;
select 'CHECK promotion '||bulk_promote_class(:'y',:'c',:'y2',:'c2')::text;
reset role;
do $$begin
 if (select count(*) from subject_results)<>2 or (select count(*) from assessment_score_entries)<>10
   or (select count(*) from sba_score_submissions where status='approved')<>2
   or (select count(*) from class_timetable_entries)<>2 then
   raise exception 'Incomplete SHS assessment or timetable';
 end if;
end $$;
select 'CHECK target programme '||count(*) from student_programme_enrollments where academic_year_id=:'y2';
insert into public.students(admission_no,first_name,last_name,gender) values ('QA-04','Second','Learner','Female') returning id as other \gset
insert into public.enrollments(student_id,academic_year_id,class_id) values(:'other',:'y',:'c');
set local role edusentia_worker_runtime;
-- The same subject remains available outside the exact class and year.
reset role;
savepoint class_scope;
insert into public.classes(name,level_order) values('Separate class',92) returning id as jhs \gset
insert into public.students(admission_no,first_name,last_name,gender) values ('QA-05','Separate','Learner','Female') returning id as junior \gset
insert into public.enrollments(student_id,academic_year_id,class_id) values(:'junior',:'y',:'jhs') returning id as je \gset
insert into public.enrollments(student_id,academic_year_id,class_id) values(:'junior',:'y2',:'c') returning id as later \gset
select 1/(shs_subject_allowed(:'je',:'physics') is true and shs_subject_allowed(:'later',:'physics') is true)::int;
set local role edusentia_worker_runtime;
select 1/(jsonb_array_length(shs_plan_console()->'plans')=1)::int;
select 'PASS SHS class and year isolation';
rollback to class_scope;
set local role edusentia_worker_runtime;
select 'CHECK Physics roster with second learner lacking programme '||jsonb_array_length(sba_workspace('roster',:'scope'::jsonb||jsonb_build_object('subject_id',:'physics'))->'rows');
select sba_workspace('roster',:'scope'::jsonb||jsonb_build_object('subject_id',:'physics')) as filtered \gset
select 1/(jsonb_array_length(:'filtered'::jsonb->'rows')=1)::integer;
select set_config('qa.student',:'s',true);
do $$begin
 perform issue_student_transcript(current_setting('qa.student')::uuid);
 raise exception 'Issued without signature';
exception when invalid_parameter_value then if sqlerrm not like '%authorized signature%' then raise;end if;raise info 'CHECK transcript %',sqlerrm;end$$;
reset role;
select updated_at as revision from students where id=:'s' \gset
set local role edusentia_worker_runtime;
select save_student(jsonb_build_object('student',jsonb_build_object('id',:'s','updated_at',:'revision','admission_no','QA-03','first_name','Synthetic','last_name','Learner','gender','Male','status','graduated'),'guardian','{}'::jsonb,'enrollment','{}'::jsonb,'reason','Isolated QA graduation test')) is not null;
reset role;
select 'CHECK student status '||s.status::text||' and programme status '||p.status from students s join student_programme_enrollments p on p.student_id=s.id where s.id=:'s';
do $$begin
 if not exists(select 1 from student_programme_enrollments where status='completed') then raise exception 'Graduation not synchronized';end if;
end$$;
rollback to before_checks;
reset role;
insert into authn.users(email,display_name) values('class@shs.synthetic.invalid','Synthetic Class Teacher') returning id as ct \gset
insert into app.tenant_memberships(tenant_id,user_id,role,status,mfa_required) values(:'tenant_id',:'ct','class_teacher','active',false);
insert into public.profiles(id,full_name,role) values(:'ct','Synthetic Class Teacher','class_teacher') on conflict(id) do update set role='class_teacher';
insert into public.teachers(profile_id,staff_no,first_name,last_name,gender) values(:'ct','QAT2','QA','Tutor','Female') returning id as tutor \gset
update classes set class_teacher_id=:'ct',class_teacher_record_id=:'tutor' where id=:'c';
insert into public.headteachers(staff_no,first_name,last_name,signature_path) values ('QAHT','QA','Head','qa/fictional.png');
set local role edusentia_worker_runtime;
select app.set_request_context(:'tenant_id',:'ct','class_teacher',2::smallint);
select save_report_comments(:'rid','Solid progress throughout the term.',null,null) is not null;
select transition_report_status(:'rid','published','Isolated synthetic report',null) is not null;
select app.set_request_context(:'tenant_id',:'admin_id','system_admin',2::smallint);
select 'CHECK Term 3 processing '||bulk_promote_class(:'y',:'c',:'y2',:'c2')::text;
select issue_student_transcript(:'s','Synthetic QA') is not null as issued \gset
\if :issued
  \echo CHECK transcript issued
\else
  do $$begin raise exception 'Transcript missing';end $$;
\endif
reset role;
select 'CHECK next class '||(select count(*) from enrollments where academic_year_id=:'y2')||' next programme '||(select count(*) from student_programme_enrollments where academic_year_id=:'y2');
do $$begin
 if not exists(select 1 from shs_study_plans where level_name='Form 2' and source='promotion') then raise exception 'SHS progression missing';end if;
 if not exists(select 1 from report_revisions where snapshot#>>'{student,shs_plan,programme}'='Science' and snapshot#>>'{results,0,subject_category}' is not null) then raise exception 'Missing SHS report labels';end if;
 if (select count(*) from enrollments where active and deleted_at is null and class_id in (select id from classes where name='SHS 2 Science'))<>1 or (select count(*) from student_reports where status='published')<>1 then raise exception 'Publication or promotion failed';end if;
end $$;
-- Reapply the migration body with published data inside this disposable transaction.
create temporary table saved_academic_state as
 select (select jsonb_agg(to_jsonb(p) order by enrollment_id) from shs_study_plans p) as plans,
        (select jsonb_agg(to_jsonb(r) order by id) from report_revisions r) as revisions;
-- Reproduce the existing intervention wrapper on a populated scratch school.
-- Remove only the synthetic implementation's filters to simulate its first update.
alter function public.sba_workspace(text,jsonb) rename to sba_workspace_core_0117;
do $$declare src text;
begin
 src:=pg_get_functiondef('public.sba_workspace_core_0117(text,jsonb)'::regprocedure);
 execute replace(replace(src,'public.shs_subject_allowed(e.id,v_subject) AND ',''),'public.shs_subject_allowed(e.id,v_scope_subject) AND ','');
end $$;
create function public.sba_workspace(p_action text,p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql as $$
begin
 return public.sba_workspace_core_0117(p_action,p_payload);
end $$;
\\i :reinstall
do $$begin
 if strpos(pg_get_functiondef('public.sba_workspace_core_0117(text,jsonb)'::regprocedure),'shs_subject_allowed(e.id,v_subject)')=0
 or strpos(pg_get_functiondef('public.sba_workspace(text,jsonb)'::regprocedure),'public.sba_workspace_core_0117(')=0
 then raise exception 'Missing SBA core filtering or intervention wrapper';end if;
end $$;
do $$begin
 if exists(select 1 from saved_academic_state where
  plans is distinct from (select jsonb_agg(to_jsonb(p) order by enrollment_id) from shs_study_plans p)
  or revisions is distinct from (select jsonb_agg(to_jsonb(r) order by id) from report_revisions r))
 then raise exception 'Reinstallation modified plans or published history';end if;
 raise info 'PASS populated reinstallation preserves study plans and published report history';
end $$;
rollback;
