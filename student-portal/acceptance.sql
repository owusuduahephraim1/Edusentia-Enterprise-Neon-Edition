do $qa$
declare t uuid:=gen_random_uuid();u uuid:=gen_random_uuid();admin uuid:=gen_random_uuid();s uuid:=gen_random_uuid();c uuid:=gen_random_uuid();y uuid:=gen_random_uuid();term uuid:=gen_random_uuid();e uuid:=gen_random_uuid();r uuid:=gen_random_uuid(); d jsonb;
begin
 if exists(select from app.tenants) then raise exception 'Empty isolated school required';end if;
 begin
 insert into app.tenants(id,name,code,institution_type,status) values(t,'QA Senior High','QSH-990001','senior_high','active');
 insert into authn.users(id,email) values(admin,'admin@learner.invalid');
 insert into app.tenant_memberships(tenant_id,user_id,role,status) values(t,admin,'system_admin','active');
 insert into public.profiles(id,full_name,role,active,mfa_required,must_change_password) values(admin,'QA Admin','system_admin',true,true,false) on conflict(id) do update set role=excluded.role,active=true,must_change_password=false,mfa_required=excluded.mfa_required;
 perform app.set_request_context(t,admin,'system_admin',2::smallint);
 insert into app.verified_sector values(t,'private',admin,now());
 insert into public.academic_years(id,name,start_date,end_date,is_active) values(y,'2026/2027',current_date-100,current_date+180,true);
 insert into public.terms(id,academic_year_id,name,sequence,start_date,end_date,is_active) values(term,y,'Term 1',1,current_date-60,current_date+15,true);
 insert into public.classes(id,name,active) values(c,'SHS 1',true);
 insert into public.students(id,admission_no,first_name,last_name,gender,profile_id) values(s,'QA123','QA','Learner','Female',null);
 insert into public.enrollments(id,student_id,class_id,academic_year_id,active) values(e,s,c,y,true);
 perform public.neon_identity_create_auth_user(admin,t,u,'test@learner.invalid','QA Learner',null,true,'student',false,true,'synthetic','synthetic','test');
 perform public.admin_apply_user_bundle(admin,jsonb_build_object('user_id',u,'role','student','full_name','QA Learner','email','test@learner.invalid','staff_record_id',s,'active',true,'must_change_password',true,'access','[]'::jsonb));
 perform app.set_request_context(t,u,'student',1::smallint);
 if not public.required_password_change_state() then raise exception 'Password enforcement';end if;
 begin perform app.shs_portal('{"op":"home"}');raise exception 'Temporary password access';exception when insufficient_privilege then null;end;
 perform public.neon_identity_reset_password(u,t,u,'replaced','synthetic','test',false);
 if not exists(select from authn.lookup_login('test@learner.invalid','QSH-990001') x where x.user_id=u and x.role='student') then raise exception 'Credential link';end if;
 perform app.set_request_context(t,admin,'system_admin',2::smallint);
 if app.shs_login(t,null,'qa123') is distinct from 'test@learner.invalid' or app.shs_login(gen_random_uuid(),u,null) is not null then raise exception 'Sign-in failed';end if;
 perform app.shs_portal(jsonb_build_object('op','publish','class',c,'kind','assignment','title','Quadratics','body','Practice','due',current_date+1));
 insert into public.student_reports(id,term_id,enrollment_id,status) values(r,term,e,'draft');
 perform app.set_request_context(t,u,'student',1::smallint);
 d:=app.shs_portal('{"op":"home"}');
 if d#>>'{student,id}' is distinct from s::text or d#>>'{posts,0,title}' is distinct from 'Quadratics' or d#>>'{reports,0,id}' is not null then raise exception 'Home scoping';end if;
 begin perform app.shs_portal('{"op":"publish"}');raise exception 'Student published';exception when insufficient_privilege then null;end;
 begin perform app.shs_portal(jsonb_build_object('op','report','report',r));raise exception 'Draft leaked';exception when insufficient_privilege then null;end;
 perform app.set_request_context(t,admin,'system_admin',2::smallint);
 update public.student_reports set status='published',published_at=now() where id=r;
 insert into public.report_publications(report_id) values(r);
 perform app.set_request_context(t,u,'student',1::smallint);
 d:=app.shs_portal(jsonb_build_object('op','report','report',r));
 if d#>>'{print,student,id}' is distinct from s::text then raise exception 'PDF missing';end if;
 perform app.set_request_context(t,admin,'system_admin',2::smallint);
 declare
  peer uuid:=gen_random_uuid();peer_student uuid:=gen_random_uuid();peer_e uuid:=gen_random_uuid();
 begin
  insert into authn.users(id,email) values(peer,'peer@learner.invalid');
  insert into app.tenant_memberships(tenant_id,user_id,role,status) values(t,peer,'student','active');
  insert into public.profiles(id,full_name,role,active,must_change_password) values(peer,'QA Peer','student',true,false)
    on conflict(id) do update set role=excluded.role,active=true,must_change_password=false;
  insert into public.students(id,admission_no,first_name,last_name,gender,profile_id) values(peer_student,'QA234','QA','Peer','Male',peer);
  insert into public.enrollments(id,student_id,class_id,academic_year_id,active) values(peer_e,peer_student,c,y,true);
  perform app.shs_portal(jsonb_build_object('op','publish','class',c,'recipient',s,'kind','feedback','title','Private','body','Example'));
  perform app.set_request_context(t,peer,'student',1::smallint);
  d:=app.shs_portal('{"op":"home"}');
  if d#>>'{student,id}' is distinct from peer_student::text or d#>>'{reports,0,id}' is not null or jsonb_array_length(d->'posts')<>1 then raise exception 'Peer data leaked';end if;
  begin perform app.shs_portal(jsonb_build_object('op','report','report',r));raise exception 'Peer report leaked';exception when insufficient_privilege then null;end;
  perform app.set_request_context(t,u,'student',1::smallint);
 end;
 update public.report_publications set revoked_at=now() where report_id=r;
 if app.shs_published(r) then raise exception 'Revoked report visible';end if;
 update app.verified_sector set ownership='government' where tenant_id=t;
 if app.shs_portal('{"op":"home"}')->>'fees' is not null then raise exception 'Government school billing';end if;
 update app.tenants set institution_type='basic_jhs' where id=t;
 if app.shs_login(t,u,null) is not null then raise exception 'Basic access';end if;
 update app.tenants set institution_type='senior_high' where id=t;
 perform app.set_request_context(t,admin,'system_admin',2::smallint);
 update public.students set status='graduated' where id=s;
 if app.shs_login(t,u,null) is not null then raise exception 'Graduate access';end if;
 raise sqlstate 'ZQ001';
 exception when sqlstate 'ZQ001' then null;end;
end $qa$;