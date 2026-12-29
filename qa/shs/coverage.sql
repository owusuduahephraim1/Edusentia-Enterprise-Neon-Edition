-- Run only on the freshly initialized synthetic SHS database.
do $$begin if current_database() not like 'edusentia_lifecycle_shs_%' then raise exception 'Synthetic SHS only';end if;end$$;
begin;
select id as tenant_id from app.tenants \gset
select id as admin_id from authn.users where email like 'admin@%.synthetic.invalid' \gset
insert into authn.users(email,display_name) values('teacher@shs.synthetic.invalid','Synthetic Teacher') returning id as prof \gset
insert into public.profiles(id,full_name,role) values(:'prof','Synthetic Teacher','subject_teacher') on conflict(id) do update set role='subject_teacher';
insert into public.teachers(profile_id,staff_no,first_name,last_name,gender) values(:'prof','QAT1','QA','Teacher','Male') returning id as teacher \gset
insert into public.classes(name,level_order) values ('SHS 1 Science',101) returning id as c \gset
insert into public.classes(name,level_order) values ('SHS 2 Science',102) returning id as c2 \gset
insert into public.academic_years(name,start_date,end_date,is_active) values ('QA 26','2026-09-01','2027-08-01',true) returning id as y \gset
insert into public.academic_years(name,start_date,end_date) values ('QA 27','2027-09-01','2028-08-01') returning id as y2 \gset
insert into public.terms(name,sequence,academic_year_id,start_date,end_date,is_active) values('Term 1',1,:'y','2026-09-01','2027-01-01',true) returning id as t \gset
insert into public.students(admission_no,first_name,last_name,gender) values ('QA-03','Synthetic','Learner','Male') returning id as s \gset
insert into public.subjects(code,name) values('QAM','Core Mathematics') returning id as m \gset
insert into public.subjects(code,name) values('QAP','Physics') returning id as physics \gset
set local role edusentia_worker_runtime;
select app.set_request_context(:'tenant_id',:'admin_id','system_admin',2::smallint);
select neon_shs_academic_insert('programme','{"code":"SCI","name":"Science"}')->>'id' as p \gset
select neon_shs_academic_insert('level',jsonb_build_object('programme_id',:'p','name','Form 1','code','F1','level_order',1))->>'id' as l \gset
select neon_shs_academic_insert('mapping',jsonb_build_object('programme_id',:'p','subject_id',:'m','subject_category','core','required',true)) is not null;
select neon_shs_academic_insert('mapping',jsonb_build_object('programme_id',:'p','level_id',:'l','subject_id',:'physics','subject_category','elective','required',false)) is not null;
select neon_shs_academic_insert('enrollment',jsonb_build_object('programme_id',:'p','level_id',:'l','student_id',:'s','academic_year_id',:'y')) is not null;
reset role;
select 'AUTO '|| (select count(*) from enrollments)||' class enrollments, '||(select count(*) from class_subjects)||' assignments, '||(select count(*) from class_timetable_entries)||' timetable entries, '||(select count(*) from sba_entry_scopes)||' SBA scopes';
insert into public.enrollments(student_id,academic_year_id,class_id) values(:'s',:'y',:'c') returning id as e \gset
set local role edusentia_worker_runtime;
select save_class_subject_assignments_batch(jsonb_build_object('teacher_id',:'prof','active',true,'selections',jsonb_build_array(jsonb_build_object('class_id',:'c','subject_id',:'m'),jsonb_build_object('class_id',:'c','subject_id',:'physics')))) is not null;
select 'SBA '||sba_standardize_school_scopes(jsonb_build_object('term_id',:'t','action','preview'))::text;
select save_class_timetable_entry(jsonb_build_object('academic_year_id',:'y','class_id',:'c','teacher_id',:'teacher','subject_id',:'physics','day_of_week',1,'period_start','08:00','period_end','09:00','active',true)) is not null;
select 'TIMETABLE '||get_class_timetable_console(:'y',:'c')::text;
rollback;
