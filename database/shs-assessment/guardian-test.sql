-- Run only on the isolated template copy. Discard every fixture.
do $qa$
declare k uuid; a jsonb; yr uuid; t uuid; scheme uuid; kind text; sector text;
 cl uuid; sb uuid; learner uuid; eid uuid; guardian uuid; parent uuid; rid uuid; resultid uuid; doc jsonb; exam int;
begin
foreach kind in array array['senior_high','basic_jhs'] loop
foreach sector in array array['government','private'] loop
begin
 k:=gen_random_uuid();
 a:=app.platform_initialize_tenant(k,'SYN-000099','Synthetic QA',kind,'qa@example.invalid','QA','starter',now(),now()+interval '30 days');
 perform set_config('app.user_id',a->>'admin_user_id',true);
 perform app.assign_verified_sector(k,sector,gen_random_uuid(),now());
 insert into academic_years(name,start_date,end_date) values ('2031/2032','2031-09-01','2032-07-31') returning id into yr;
 insert into terms(academic_year_id,name,sequence,start_date,end_date) values(yr,'Term 1',1,'2031-09-01','2031-12-20') returning id into t;
 insert into classes(name) values('QA Class') returning id into cl;
 insert into subjects(name,code) values('Synthetic QA','QA') returning id into sb;
 insert into class_subjects(class_id,subject_id) values(cl,sb);
 insert into students(admission_no,first_name,last_name,gender) values('SYN-STU-000001','Synthetic','QA','Male') returning id into learner;
 insert into enrollments(student_id,academic_year_id,class_id) values(learner,yr,cl) returning id into eid;
 insert into authn.users(email) values('guardian@example.invalid') returning id into parent;
 insert into profiles(id,role,full_name) values(parent,'parent_guardian','Test guardian') on conflict(id) do update set role='parent_guardian',active=true;
 insert into student_guardians(full_name) values('Synthetic guardian') returning id into guardian;
 insert into guardian_links(guardian_id,student_id,auth_user_id,can_view_reports) values(guardian,learner,parent,true);
 scheme:=resolve_assessment_scheme(cl,sb,yr,t);
 insert into student_reports(enrollment_id,term_id) values(eid,t) returning id into rid;
 insert into subject_results(report_id,subject_id,scheme_id) values(rid,sb,scheme) returning id into resultid;
 insert into assessment_score_entries(subject_result_id,component_id,raw_score)
 select resultid,id,round(maximum_score*0.8,2) from assessment_components where scheme_id=scheme;
 update student_reports set status='published',published_at=now(),approved_at=now() where id=rid;
 insert into report_publications(report_id,published_by) values(rid,auth.uid());
 perform set_config('app.user_id',parent::text,true);
 perform set_config('app.role','parent_guardian',true);
 doc:=finance_portal_report_detail(rid);
 exam:=case when kind='senior_high' then 70 else 50 end;
 if doc#>>'{print,school,institution_type}' is distinct from kind or
 (doc#>>'{print,subjects,0,components,4,weight}')::numeric is distinct from exam::numeric or
 (doc#>>'{print,subjects,0,components,4,weighted_score}')::numeric is distinct from exam*0.8 or doc::text like '%raw_score%'
 then raise exception 'Projection mismatch % % %',kind,doc#>>'{print,school,institution_type}',doc#>'{print,subjects,0,components}';end if;
 update guardian_links set can_view_reports=false where student_id=learner;
 begin
  perform finance_portal_report_detail(rid);
  raise exception 'Unauthorised access';
 exception when insufficient_privilege then null; end;
 raise exception using errcode='Z0001',message='discard fixture';
exception when sqlstate 'Z0001' then null;end;
end loop;end loop;end$qa$;
