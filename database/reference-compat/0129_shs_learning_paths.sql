-- Per-school database. Existing classes remain unchanged until an explicit placement.
begin;
create table if not exists public.shs_study_plans(
  enrollment_id uuid primary key references public.enrollments(id) on delete restrict,
  programme_enrollment_id uuid not null unique references public.student_programme_enrollments(id) on delete restrict,
  level_id uuid not null references public.academic_levels(id) on delete restrict,
  class_id uuid not null references public.classes(id),
  year_id uuid not null references public.academic_years(id),
  programme_name text not null, level_name text not null,
  subjects jsonb not null, needs_review boolean not null default false,
  source text not null, actor uuid not null, changed_at timestamptz default now()
);
create index if not exists shs_plan_class_idx on public.shs_study_plans(class_id,year_id);
alter table public.shs_study_plans enable row level security;
alter table public.shs_study_plans force row level security;
drop policy if exists shs_plan_owner on public.shs_study_plans;
create policy shs_plan_owner on public.shs_study_plans to current_user using (app.current_tenant_id() is not null);
revoke all on public.shs_study_plans from public,edusentia_worker_runtime;

-- Scope only years/classes that have opted in. Never infer a learner's electives.
create or replace function public.shs_subject_allowed(eid uuid, sid uuid)
returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
 select case when plan.enrollment_id is not null then
   plan.class_id=e.class_id and plan.year_id=e.academic_year_id and not plan.needs_review and plan.subjects ? sid::text
 else not exists (
   select 1 from public.shs_study_plans p
   join public.student_programme_enrollments pe on pe.id=p.programme_enrollment_id
   join public.shs_programme_subjects m on m.programme_id=pe.programme_id
   where p.year_id=e.academic_year_id and p.class_id=e.class_id and m.subject_id=sid
   and (m.level_id is null or m.level_id=p.level_id)
 ) end
 from public.enrollments e left join public.shs_study_plans plan on plan.enrollment_id=e.id where e.id=eid
$$;
revoke all on function public.shs_subject_allowed(uuid,uuid) from public;

create or replace function public.shs_combination(pid uuid,lid uuid,choices jsonb)
returns jsonb language sql stable security definer set search_path=pg_catalog,public as $$
 select coalesce(jsonb_object_agg(m.subject_id::text,m.subject_category),'{}')
 from (select distinct on (a.subject_id) a.* from public.shs_programme_subjects a
       join public.subjects s on s.id=a.subject_id and s.active and s.deleted_at is null
       where a.programme_id=pid and (a.level_id is null or a.level_id=lid)
       order by a.subject_id,a.level_id nulls last,a.created_at desc,a.id) m
 where m.subject_category='core' or m.required or choices ? m.subject_id::text
$$;
revoke all on function public.shs_combination(uuid,uuid,jsonb) from public;

create or replace function public.shs_plan_console()
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare data jsonb;
begin
 data:=public.neon_shs_academic_console();
 return data||jsonb_build_object(
 'classes',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name) order by level_order,name) from public.classes where active and deleted_at is null),'[]'),
 'teachers',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'profile_id',t.profile_id,'name',p.full_name) order by p.full_name)
 from public.teachers t join public.profiles p on p.id=t.profile_id where t.active and t.deleted_at is null and p.active and p.role::text in ('subject_teacher','class_teacher')),'[]'),
 'links',coalesce((select jsonb_agg(jsonb_build_object('class_id',class_id,'subject_id',subject_id,'teacher_id',teacher_id)) from public.class_subjects where active),'[]'),
 'plans',coalesce((select jsonb_agg(to_jsonb(p)-'actor' order by p.changed_at desc) from public.shs_study_plans p),'[]'),
 'placements',coalesce((select jsonb_agg(jsonb_build_object('id',id,'class_id',class_id,'year_id',academic_year_id,'student_id',student_id))
 from public.enrollments where active and deleted_at is null),'[]'));
end $$;
revoke all on function public.shs_plan_console() from public;
grant execute on function public.shs_plan_console() to edusentia_worker_runtime;

create or replace function public.shs_place(payload jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare
 st uuid:=(payload->>'student_id')::uuid; yr uuid:=(payload->>'academic_year_id')::uuid;
 cl uuid:=(payload->>'class_id')::uuid; pid uuid:=(payload->>'programme_id')::uuid;
 lid uuid:=(payload->>'level_id')::uuid; eid uuid; pe uuid; pn text; ln text; combo jsonb;
begin
 perform public.neon_shs_academic_console();
 perform public.require_sensitive_access();
 if not coalesce(public.license_write_allowed(),false) then raise exception 'School is read only' using errcode='42501';end if;
 select p.name,l.name into pn,ln from public.academic_programmes p join public.academic_levels l on l.programme_id=p.id
 where p.id=pid and l.id=lid and p.institution_scope='senior_high' and l.institution_scope='senior_high' and p.active and l.active;
 if pn is null or not exists(select 1 from public.classes where id=cl and active and deleted_at is null)
 or not exists(select 1 from public.academic_years where id=yr and deleted_at is null)
 then raise exception 'Select an active programme, level, year and class' using errcode='22023';end if;
 perform 1 from public.students where id=st and status='active' and deleted_at is null for update;
 if not found then raise exception 'Select an active student' using errcode='22023';end if;
 combo:=public.shs_combination(pid,lid,payload->'choices');
 if jsonb_typeof(payload->'choices') is distinct from 'array' or combo='{}' or exists(select 1 from jsonb_array_elements_text(payload->'choices') v where not (combo ? v))
 then raise exception 'Check the subject combination' using errcode='22023';end if;
 select id into eid from public.enrollments where student_id=st and academic_year_id=yr and class_id=cl and active and deleted_at is null for update;
 if exists(select 1 from public.enrollments where student_id=st and academic_year_id=yr and deleted_at is null and id is distinct from eid)
 then raise exception 'Review the existing class before changing placement' using errcode='22023';end if;
 if eid is null then
   insert into public.enrollments(student_id,academic_year_id,class_id) values(st,yr,cl) returning id into eid;
 end if;
 if exists(select 1 from public.student_reports where enrollment_id=eid and deleted_at is null)
 or exists(select 1 from public.sba_score_submissions sub join public.terms t on t.id=sub.term_id where sub.class_id=cl and t.academic_year_id=yr and sub.status in ('submitted','approved'))
 then raise exception 'This placement already has reports or submitted scores. Review the academic history first.' using errcode='22023';end if;
 select id into pe from public.student_programme_enrollments where student_id=st and academic_year_id=yr and programme_id=pid and status='active' and (level_id=lid or level_id is null) for update;
 if pe is null then
   pe:=(public.neon_shs_academic_insert('enrollment',payload||'{"status":"active"}')->>'id')::uuid;
 else
   update public.student_programme_enrollments set level_id=lid where id=pe;
 end if;
 insert into public.shs_study_plans(enrollment_id,programme_enrollment_id,level_id,class_id,year_id,programme_name,level_name,subjects,source,actor)
 values(eid,pe,lid,cl,yr,pn,ln,combo,'placement',auth.uid())
 on conflict(enrollment_id) do update set subjects=excluded.subjects,needs_review=false,actor=auth.uid(),changed_at=now();
 return jsonb_build_object('id',pe,'subjects',combo);
end $$;
revoke all on function public.shs_place(jsonb) from public;
grant execute on function public.shs_place(jsonb) to edusentia_worker_runtime;


-- Carry choices only on the existing approval-gated promotion. Never auto-choose a new elective.
create or replace function public.shs_advance() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare prev record; nxt record; pe uuid; choices jsonb;
begin
 if new.enrollment_origin is distinct from 'automatic_promotion' or new.promotion_source_report_id is null then return new;end if;
 select sp.*,p.programme_id,l.level_order into prev
 from public.student_reports r join public.shs_study_plans sp on sp.enrollment_id=r.enrollment_id
 join public.student_programme_enrollments p on p.id=sp.programme_enrollment_id and p.student_id=new.student_id
 join public.academic_levels l on l.id=sp.level_id where r.id=new.promotion_source_report_id;
 if not found then return new;end if;
 if exists(select 1 from public.shs_study_plans where enrollment_id=new.id) then
   update public.student_programme_enrollments pe set status=case when new.active and new.deleted_at is null then 'active' else 'withdrawn' end
    from public.shs_study_plans sp where sp.enrollment_id=new.id and sp.source='promotion' and pe.id=sp.programme_enrollment_id and pe.status in ('active','withdrawn');
   return new;
 end if;
 if not new.active or new.deleted_at is not null then return new;end if;
 select * into nxt from public.academic_levels where programme_id=prev.programme_id and active and level_order=prev.level_order+1 order by id limit 1;
 if not found then return new;end if;
 choices:=public.shs_combination(prev.programme_id,nxt.id,prev.subjects);
 insert into public.student_programme_enrollments(student_id,academic_year_id,programme_id,level_id)
 values(new.student_id,new.academic_year_id,prev.programme_id,nxt.id)
 on conflict(student_id,academic_year_id) do nothing returning id into pe;
 if pe is null then return new;end if;
 insert into public.shs_study_plans(enrollment_id,programme_enrollment_id,level_id,class_id,year_id,programme_name,level_name,subjects,needs_review,source,actor)
 values(new.id,pe,nxt.id,new.class_id,new.academic_year_id,prev.programme_name,nxt.name,choices,
 choices='{}' or not choices @> prev.subjects,'promotion',auth.uid());
 return new;
end $$;
revoke all on function public.shs_advance() from public;
drop trigger if exists shs_advance_plan on public.enrollments;
create trigger shs_advance_plan after insert or update of active,deleted_at,promotion_source_report_id on public.enrollments for each row execute function public.shs_advance();

create or replace function public.shs_finish() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if new.status='graduated' and old.status is distinct from new.status then
  update public.student_programme_enrollments e set status='completed',completed_on=current_date,updated_at=now()
  from public.academic_programmes p where p.id=e.programme_id and p.institution_scope='senior_high'
  and e.student_id=new.id and e.status='active';
 end if;
 return new;
end $$;
revoke all on function public.shs_finish() from public;
drop trigger if exists shs_finish_plan on public.students;
create trigger shs_finish_plan after update of status on public.students for each row execute function public.shs_finish();

create or replace function public.shs_report_guard() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if tg_table_name='subject_results' then
  if not public.shs_subject_allowed((select enrollment_id from public.student_reports where id=new.report_id),new.subject_id)
  then raise exception 'Subject is outside this learner’s study plan' using errcode='42501';end if;
 elsif new.status in ('submitted','approved','published') then
  if exists(select 1 from public.shs_study_plans p where p.enrollment_id=new.enrollment_id
    and (p.needs_review or exists(select 1 from jsonb_object_keys(p.subjects) sub
    where not exists(select 1 from public.subject_results r where r.report_id=new.id and r.subject_id=sub::uuid))))
   then raise exception 'Review the programme and complete each selected subject first' using errcode='22023';end if;
 end if;
 return new;
end $$;
revoke all on function public.shs_report_guard() from public;
drop trigger if exists shs_result_scope on public.subject_results;
create trigger shs_result_scope before insert or update of subject_id,report_id on public.subject_results for each row execute function public.shs_report_guard();
drop trigger if exists shs_publish_scope on public.student_reports;
create trigger shs_publish_scope before update of status on public.student_reports for each row when (old.status is distinct from new.status) execute function public.shs_report_guard();

-- Extend certified RPCs in place, retaining their existing ACLs, role checks and history.
-- Refuse to install on unknown definitions instead of silently skipping a filter.
do $patch$
declare rec record; src text; fn regprocedure; workspace_name text:='sba_workspace';
begin
 -- Existing releases route SBA intervention requests through a wrapper.
 -- Modify the implementation it actually calls, preserving the intervention checks.
 if exists(select 1 from pg_proc where oid=to_regprocedure('public.sba_workspace(text,jsonb)')
           and strpos(prosrc,'public.sba_workspace_core_0117(')>0) then
   workspace_name:='sba_workspace_core_0117';
 end if;
 for rec in select * from (values
 (workspace_name,'e.class_id=v_scope_class','public.shs_subject_allowed(e.id,v_scope_subject) AND e.class_id=v_scope_class'),
 (workspace_name,'e.class_id=v_class','public.shs_subject_allowed(e.id,v_subject) AND e.class_id=v_class'),
 ('sba_import','e.class_id=v_class','public.shs_subject_allowed(e.id,v_subject) AND e.class_id=v_class'),
 ('transition_report_status','cs.active and sr.id is null','cs.active and public.shs_subject_allowed(r.enrollment_id,cs.subject_id) and sr.id is null'),
 ('report_promotion_evaluation','cs.class_id=source_class_id and cs.active','cs.class_id=source_class_id and cs.active and public.shs_subject_allowed((select enrollment_id from public.student_reports where id=target_report_id),cs.subject_id)'),
 ('get_report_editor','cs.class_id=classid and cs.active','cs.class_id=classid and cs.active and public.shs_subject_allowed(enrollmentid,cs.subject_id)'),
 ('build_report_snapshot',$a$'class_name',c.name,$a$,$a$'shs_plan',(select jsonb_build_object('programme',programme_name,'level',level_name,'subjects',subjects) from public.shs_study_plans where enrollment_id=e.id),'class_name',c.name,$a$),
 ('build_report_snapshot',$a$'subject_code',sb.code,$a$,$a$'subject_category',(select subjects->>sb.id::text from public.shs_study_plans where enrollment_id=e.id),'subject_code',sb.code,$a$),
 ('build_student_transcript_snapshot',$a$'class_name',coalesce(q.published_snapshot$a$,$a$'shs_plan',q.published_snapshot#>'{student,shs_plan}','class_name',coalesce(q.published_snapshot$a$)
 ) x(n,needle,replacement) loop
  select oid::regprocedure,pg_get_functiondef(oid) into strict fn,src from pg_proc where pronamespace='public'::regnamespace and proname=rec.n;
  if strpos(src,rec.replacement)>0 then continue;end if;
  if rec.needle='e.class_id=v_scope_class' and strpos(src,rec.needle)=0 then continue;end if;
  if strpos(src,rec.needle)=0 then raise exception 'Unexpected academic function %',fn;end if;
  execute replace(src,rec.needle,rec.replacement);
 end loop;
end $patch$;
insert into app.schema_migrations(version) values('0129_shs_learning_paths') on conflict do nothing;

-- Assignment and lesson share a transaction. A clash must leave no partial assignment.
create or replace function public.shs_schedule(payload jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare
 cl uuid:=(payload->>'class_id')::uuid; yr uuid:=(payload->>'academic_year_id')::uuid;
 sid uuid:=(payload->>'subject_id')::uuid; tid uuid:=(payload->>'teacher_id')::uuid;
 prof uuid; assigned uuid; selected uuid:=(payload->>'programme_id')::uuid;
begin
 perform public.neon_shs_academic_console();
 perform public.require_sensitive_access();
 if not coalesce(public.license_write_allowed(),false) then raise exception 'Read only' using errcode='42501';end if;
 if not exists(select 1 from public.shs_study_plans p join public.student_programme_enrollments e on e.id=p.programme_enrollment_id
 where p.class_id=cl and p.year_id=yr and e.programme_id=selected and p.subjects ? sid::text and not p.needs_review and e.status='active')
 then raise exception 'Choose a placed programme subject' using errcode='22023';end if;
 select t.profile_id into prof from public.teachers t join public.profiles p on p.id=t.profile_id where t.id=tid
 and t.active and t.deleted_at is null and p.active and p.role::text in ('class_teacher','subject_teacher');
 if prof is null then raise exception 'Choose an active teacher account' using errcode='22023';end if;
 perform 1 from public.classes where id=cl for update;
 select teacher_id into assigned from public.class_subjects where class_id=cl and subject_id=sid and active;
 if assigned is not null and assigned<>prof then raise exception 'This class subject already has a teacher. Review Classes and Subjects first.' using errcode='22023';end if;
 if assigned is null then
  perform public.save_class_subject_assignments_batch(jsonb_build_object('teacher_id',prof,'active',true,'selections',
   jsonb_build_array(jsonb_build_object('class_id',cl,'subject_id',sid))));
 end if;
 perform public.save_class_timetable_entry(jsonb_build_object('academic_year_id',yr,'class_id',cl,'teacher_id',tid,'subject_id',sid,
 'day_of_week',payload->>'day_of_week','period_start',payload->>'period_start','period_end',payload->>'period_end','active',true));
 return jsonb_build_object('saved',true);
end $$;
revoke all on function public.shs_schedule(jsonb) from public;
grant execute on function public.shs_schedule(jsonb) to edusentia_worker_runtime;
commit;
