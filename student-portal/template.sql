-- Install atomically in the empty enterprise template. No shared student records.
do $$begin
 if exists(select from app.tenants) or exists(select from public.students) then raise exception 'Empty template required';end if;
end$$;
create table app.shs_posts(
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null references app.tenants,
 author uuid not null references public.profiles, class_id uuid not null references public.classes,
 year_id uuid not null references public.academic_years, subject_id uuid references public.subjects,
 recipient uuid references public.students, kind text not null check(kind in ('assignment','resource','event','feedback','notice')),
 title text not null check(length(title) between 1 and 120), body text not null check(length(body) between 1 and 2000),
 due date, created_at timestamptz not null default now(), withdrawn_at timestamptz,
 check(kind not in ('assignment','event') or due is not null),
 check((kind='feedback')=(recipient is not null))
);
create index shs_posts_class on app.shs_posts(tenant_id,year_id,class_id,created_at desc);
alter table app.shs_posts enable row level security;
revoke all on app.shs_posts from public,edusentia_worker_runtime;

create function app.shs_login(school uuid,account uuid,admission text)
returns text language sql stable security definer set search_path=pg_catalog,pg_temp as $$
 select case when count(*)=1 then min(u.email::text) end
 from app.tenants t join app.tenant_memberships m on m.tenant_id=t.id and m.role='student' and m.status='active'
 join authn.users u on u.id=m.user_id and u.disabled_at is null
 join public.profiles p on p.id=u.id and p.active and p.role='student'
 join public.students s on s.profile_id=p.id and s.deleted_at is null and s.status='active'
 left join public.student_public_aliases a on a.student_id=s.id
 where t.id=school and t.institution_type='senior_high' and
 ((admission is null and account=p.id) or (account is null and lower(admission) in (lower(s.admission_no),lower(a.public_admission_no))))
 and exists(select from public.enrollments e join public.academic_years y on y.id=e.academic_year_id
 join public.classes c on c.id=e.class_id where e.student_id=s.id and e.active and e.deleted_at is null and y.is_active
 and y.deleted_at is null and c.active and c.deleted_at is null)
 and not exists(select from public.students other where other.profile_id=s.profile_id and other.deleted_at is null and other.id<>s.id)
$$;
revoke all on function app.shs_login(uuid,uuid,text) from public;
grant execute on function app.shs_login(uuid,uuid,text) to edusentia_worker_runtime;

-- Extend the existing publication check only for the linked learner.
create function app.shs_published(rid uuid) returns boolean language sql stable security definer set search_path=pg_catalog,pg_temp as $$
 select public.current_app_role()='student' and app.shs_login(app.current_tenant_id(),auth.uid(),null) is not null
 and exists(select from public.student_reports r join public.enrollments e on e.id=r.enrollment_id
 join public.students s on s.id=e.student_id join public.report_publications rp on rp.report_id=r.id
 where r.id=rid and r.status='published' and r.deleted_at is null and e.deleted_at is null and rp.revoked_at is null
 and s.profile_id=auth.uid() and s.deleted_at is null and s.status='active'
 and not coalesce((public.finance_student_hold_status(s.id)->>'block_grade_details')::boolean,false))
$$;
revoke all on function app.shs_published(uuid) from public;

do $install$
declare src text;
begin
 if (select md5(prosrc) from pg_proc where oid='public.can_view_report(uuid)'::regprocedure)<>'4a72900ed371de5ac726f95b6f1ab096'
 or (select md5(prosrc) from pg_proc where oid='public.finance_portal_report_detail(uuid)'::regprocedure)<>'61c1811caa06bf195b1d4cad5b64d14a'
 then raise exception 'Recheck published report schema';end if;
 src:=pg_get_functiondef('public.can_view_report(uuid)'::regprocedure);
 src:=replace(src,'select public.current_app_role() in', 'select case when public.current_app_role()=''student'' then app.shs_published(target_report_id) else public.current_app_role() in');
 src:=split_part(src,'$function$',1)||'$function$'||split_part(src,'$function$',2)||' end $function$';
 execute src;
 src:=pg_get_functiondef('public.finance_portal_report_detail(uuid)'::regprocedure);
 src:=replace(src,'public.finance_portal_report_detail(','app.shs_detail(');
 src:=replace(src,'if rrole not in (''student'',''parent_guardian'')','if app.shs_published(target_report_id) is not true');
 src:=replace(src,'rrole=''parent_guardian'' and public.can_view_report_pdf','rrole=''student'' and public.can_view_report_pdf');
 src:=replace(src,'and nullif(btrim(rp.storage_path),'''') is null','');
 src:=replace(src,'''direct_principal_comment'',r.direct_principal_comment,','');
 if position('app.shs_published' in src)=0 or position('direct_principal_comment' in src)>0 then raise exception 'Report guard missing';end if;
 execute src;
end $install$;
revoke all on function app.shs_detail(uuid) from public;

create function app.shs_portal(input jsonb) returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare
 school uuid:=app.current_tenant_id(); actor uuid:=auth.uid(); who text:=public.current_app_role()::text;
 op text:=input->>'op'; d jsonb; person jsonb; sid uuid; cid uuid; yr uuid; sub uuid; target uuid;
 options jsonb; plan jsonb; sector text; kind text; msg uuid;
begin
 select v.ownership into sector from app.tenants t join app.verified_sector v on v.tenant_id=t.id
 where t.id=school and t.institution_type='senior_high';
 if sector is null or actor is null or who is null then raise insufficient_privilege;end if;
 if who='student' then
  if app.shs_login(school,actor,null) is null or exists(select from public.profiles where id=actor and must_change_password) then raise insufficient_privilege;end if;
  if op='report' then return app.shs_detail((input->>'report')::uuid)-'hold';end if;
  if op='read' then
    update public.notifications set read_at=now() where id=(input->>'id')::uuid and recipient_id=actor and read_at is null;
  elsif op is distinct from 'home' then raise insufficient_privilege;end if;
  d:=public.get_my_student_portal_v2();person:=d->'student';sid:=(person->>'id')::uuid;
  cid:=(person->>'class_id')::uuid;yr:=(person->>'academic_year_id')::uuid;
  if sid is null or not exists(select from public.enrollments e where e.id=(person->>'enrollment_id')::uuid and e.active and e.student_id=sid and e.deleted_at is null) then raise insufficient_privilege;end if;
  select jsonb_build_object('programme',p.programme_name,'level',p.level_name,'subjects',p.subjects) into plan
    from public.shs_study_plans p where p.enrollment_id=(person->>'enrollment_id')::uuid;
  return jsonb_build_object(
   'student',(person-array['guardian_name','guardian_email','guardian_phone','photo_url','date_of_birth'])||
    jsonb_build_object('admission_no',coalesce((select public_admission_no from public.student_public_aliases where student_id=sid),person->>'admission_no')),
   'programme',plan->>'programme','level',plan->>'level',
   'subjects',(select jsonb_agg(jsonb_build_object('name',s.name,'kind',plan->'subjects'->>s.id::text) order by s.name)
    from public.subjects s where s.active and s.deleted_at is null and
    case when plan is null then exists(select from public.class_subjects cs where cs.class_id=cid and cs.active and cs.subject_id=s.id)
      else (plan->'subjects') ? s.id::text end),
   'reports',(select jsonb_agg((r-'publication')||jsonb_build_object('printable',r#>>'{publication,id}' is not null) order by ord)
       from jsonb_array_elements(d->'reports') with ordinality x(r,ord) where app.shs_published((r->>'id')::uuid)),
   'attendance',case when (d#>>'{features,attendance}')::boolean then
    (select jsonb_agg(jsonb_build_object('date',r.attendance_date,'status',a.attendance_status,'term',t.name) order by r.attendance_date desc)
     from public.student_attendance_entries a join public.class_attendance_registers r on r.id=a.register_id
     join public.terms t on t.id=r.term_id where a.enrollment_id=(person->>'enrollment_id')::uuid and r.class_id=cid and t.deleted_at is null) end,
   'terms',(select jsonb_agg(jsonb_build_object('name',name,'start',start_date,'end',end_date) order by sequence) from public.terms where academic_year_id=yr and deleted_at is null),
   'timetable',(select jsonb_agg(x-'notes'-'teacher_id') from jsonb_array_elements(d#>'{timetable,entries}') x where plan is null or (plan->'subjects') ? (x->>'subject_id')),
   'messages',(select jsonb_agg(x-'entity_id') from jsonb_array_elements(d#>'{notifications,recent}') x),
   'fees',case when sector='private' and (d#>>'{features,finance}')::boolean then
      jsonb_build_object('balance',d#>'{fee_statement,outstanding}','charged',d#>'{fee_statement,total_charged}','paid',d#>'{fee_statement,total_paid}',
      'payments',(select jsonb_agg(jsonb_build_object('amount',x->'amount','date',x->'transaction_date','receipt',x->'receipt_no')) from jsonb_array_elements(d#>'{fee_statement,payments}') x)) end,
   'posts',(select jsonb_agg(jsonb_build_object('kind',p.kind,'title',p.title,'body',p.body,'due',p.due,'subject',s.name,'created',p.created_at) order by p.created_at desc)
     from app.shs_posts p left join public.subjects s on s.id=p.subject_id where p.class_id=cid and p.year_id=yr and p.tenant_id=school
       and p.withdrawn_at is null and (p.recipient is null or p.recipient=sid)
       and (p.subject_id is null or plan is null or (plan->'subjects') ? p.subject_id::text))
  );
 end if;
 if who not in ('system_admin','principal','class_teacher','subject_teacher') then raise insufficient_privilege;end if;
 select jsonb_agg(jsonb_build_object('class',c.name,'id',c.id,'year',y.id,'subjects',
   (select jsonb_agg(jsonb_build_object('id',s.id,'name',s.name) order by s.name) from public.class_subjects cs join public.subjects s on s.id=cs.subject_id where cs.class_id=c.id and cs.active and s.active and s.deleted_at is null and (who in ('system_admin','principal') or c.class_teacher_id=actor or cs.teacher_id=actor)),
   'learners',(select jsonb_agg(jsonb_build_object('id',s.id,'name',concat_ws(' ',s.first_name,s.last_name),'linked',s.profile_id is not null,'admission',coalesce(a.public_admission_no,s.admission_no)) order by s.last_name)
    from public.enrollments e join public.students s on s.id=e.student_id left join public.student_public_aliases a on a.student_id=s.id
    where e.academic_year_id=y.id and e.class_id=c.id and e.active and e.deleted_at is null and s.status='active' and s.deleted_at is null))) into options
 from public.classes c cross join public.academic_years y where y.is_active and y.deleted_at is null and c.active and c.deleted_at is null
 and (who in ('system_admin','principal') or c.class_teacher_id=actor or exists(select from public.class_subjects cs where cs.active and cs.class_id=c.id and cs.teacher_id=actor));
 if op='publish' then
  cid:=(input->>'class')::uuid; sub:=nullif(input->>'subject','')::uuid;target:=nullif(input->>'recipient','')::uuid;kind:=input->>'kind';
  select (x->>'year')::uuid into yr from jsonb_array_elements(options) x where x->>'id'=cid::text
    and (sub is null or (x->'subjects') @> jsonb_build_array(jsonb_build_object('id',sub)))
    and (target is null or (x->'learners') @> jsonb_build_array(jsonb_build_object('id',target)));
  if yr is null or (who='subject_teacher' and sub is null) then raise insufficient_privilege;end if;
  insert into app.shs_posts(tenant_id,author,class_id,year_id,subject_id,recipient,kind,title,body,due)
    values(school,actor,cid,yr,sub,target,kind,btrim(input->>'title'),btrim(input->>'body'),nullif(input->>'due','')::date);
 elsif op='withdraw' then
  update app.shs_posts set withdrawn_at=now() where author=actor and tenant_id=school and id=(input->>'id')::uuid and withdrawn_at is null;
 elsif op is distinct from 'staff' then raise insufficient_privilege;end if;
 return jsonb_build_object('classes',options,'posts',(select jsonb_agg(jsonb_build_object('id',id,'title',title,'kind',shs_posts.kind,'created',created_at) order by created_at desc)
   from app.shs_posts where author=actor and tenant_id=school and withdrawn_at is null));
end $$;
revoke all on function app.shs_portal(jsonb) from public;
grant execute on function app.shs_portal(jsonb) to edusentia_worker_runtime;
