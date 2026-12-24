create schema auth;
create schema extensions;
create extension pgcrypto schema extensions;
create role edusentia_worker_runtime;
create function auth.uid() returns uuid language sql as $$select '00000000-0000-4000-8000-000000000001'::uuid$$;
create function current_app_role() returns text language sql as $$select current_setting('qa.role')$$;
create function is_system_admin() returns boolean language sql as $$select current_app_role()='system_admin'$$;
create function license_write_allowed() returns boolean language sql as $$select true$$;
create function require_sensitive_access() returns void language plpgsql as $$begin return; end$$;
create function can_view_student_history(uuid) returns boolean language sql as $$select $1=auth.uid()$$;
create table students(id uuid,admission_no text,first_name text,middle_name text,last_name text,gender text,date_of_birth date,created_at date,status text,deleted_at date);
create table enrollments(id int,student_id uuid,class_id int,created_at date);
create table school_settings(id int,school_name text,motto text,address text,phone text,email text,website text,logo_url text,primary_colour text,accent_colour text,tenant_code text,verification_base_url text,head_name text,created_at date);
create table headteachers(id int,profile_id uuid,first_name text,middle_name text,last_name text,signature_path text,active boolean,deleted_at date,date_appointed date,created_at date);
create table classes(id int,name text,level_order int);
create function resolve_grading_guide(int,int) returns jsonb language sql as $$select '{"rows":[{"grade":"QA","min_mark":0,"max_mark":100}]}'::jsonb$$;
create table academic_years(id int,name text,start_date date,end_date date);
create table terms(id int,name text,sequence int,start_date date,end_date date,academic_year_id int);
create table report_publications(id int,verification_token uuid,published_at date,report_id int,revision_id int,revoked_at date);
create table report_revisions(id int,version int,snapshot jsonb);
create table student_reports(id int,term_id int,enrollment_id int,report_number text,status text,deleted_at date);
create table student_lifecycle_events(id int,event_type text,effective_date date,destination_school text,reason text,reference text,created_at date,from_class_id int,to_class_id int,created_by uuid,student_id uuid);
create table profiles(id uuid,full_name text);
create sequence transcript_number_seq;
create table transcript_issuances(issued_by uuid, revoked_by uuid,id uuid default gen_random_uuid(),student_id uuid,transcript_number text,purpose text,snapshot jsonb,snapshot_checksum text,academic_period_count int,latest_academic_year text,latest_term text,latest_class text,template_version text,verification_token uuid default gen_random_uuid(),issued_at timestamptz default now(),status text default 'valid',revoked_at date,revocation_reason text);
create table audit_log(old_data jsonb,actor_id uuid,table_name text,record_id uuid,action text,new_data jsonb,reason text);
\i :base
\ir ../database/reference-compat/0108_transcript_publication_policy.sql
\ir ../database/reference-compat/0108_transcript_publication_policy.sql
insert into students(id,first_name) values(auth.uid(),'Sample');
insert into enrollments values(1,auth.uid(),1,current_date);
insert into school_settings(id,school_name,tenant_code) values(1,'Example','QAD-900001');
insert into headteachers(id,active) values(1,true);
insert into classes values(1,'Historical class',1);
insert into academic_years(id,name,transcript_term_weights) values(1,'2026/2027',array[1,1,1]);
insert into terms(id,name,sequence,academic_year_id) values(1,'Term 1',1,1);
insert into student_reports values(1,1,1,'QA-1','published',null);
insert into report_revisions values(1,1,'{"results":[{"subject_name":"A","total_score":0},{"subject_name":"B","total_score":null}]}'),(2,2,'{"results":[{"subject_name":"A","total_score":70}]}');
insert into report_publications values(1,gen_random_uuid(),current_date,1,1,null),(2,gen_random_uuid(),current_date,1,2,now());
do $$
declare a jsonb; b jsonb; token uuid;
begin
 set qa.role='class_teacher';
 begin perform issue_student_transcript(auth.uid()); raise exception 'teacher issued'; exception when insufficient_privilege then null; end;
 set qa.role='principal';
 begin perform issue_student_transcript(gen_random_uuid()); raise exception 'foreign student'; exception when insufficient_privilege then null; end;
 begin perform issue_student_transcript(auth.uid()); raise exception 'missing signature'; exception when invalid_parameter_value then null; end;
 update headteachers set signature_path='qa.png';
 a:=issue_student_transcript(auth.uid());
 token:=(a->>'verification_token')::uuid;
 assert (verify_transcript(token)->>'valid')::boolean;
 assert a#>>'{snapshot,academic_records,0,grading_scale,0,grade}'='QA';
 assert public.transcript_grading_rows('[{"grade":"Frozen"}]',1,1)#>>'{0,grade}'='Frozen';
 assert a#>>'{snapshot,academic_records,0,average}' is null;
 assert a#>>'{snapshot,academic_records,0,subjects,0,total_score}'='0';
 assert a#>>'{snapshot,academic_records,0,academic_policy,term_weights,0}'='1';
 assert a#>>'{snapshot,summary,subject_result_count}'='1';
 update report_publications set revoked_at=null where id=2;
 b:=issue_student_transcript(auth.uid());
 assert b#>>'{snapshot,academic_records,0,subjects,0,total_score}'='70';
 assert verify_transcript(token)->>'status'='superseded';
 assert (select snapshot=a->'snapshot' from transcript_issuances where verification_token=token);
 token:=(b->>'verification_token')::uuid;
 update transcript_issuances set status='revoked' where verification_token=token;
 assert not (verify_transcript(token)->>'valid')::boolean;
 update transcript_issuances set snapshot='{}',status='valid' where verification_token=token;
 assert not (verify_transcript(token)->>'integrity_valid')::boolean;
end $$;

-- Exercise the production deletion RPC exclusively in the disposable database.
do $$
declare issuance jsonb; target uuid; token uuid; result jsonb; remaining int;
begin
 set qa.role='system_admin';
 issuance:=issue_student_transcript(auth.uid());
 target:=(issuance->>'id')::uuid;
 token:=(issuance->>'verification_token')::uuid;
 select count(*) into remaining from transcript_issuances where id<>target;
 set qa.role='principal';
 begin perform delete_transcript_issuance_permanently(target,'Duplicate','DELETE'); raise exception 'principal deleted'; exception when insufficient_privilege then null; end;
 set qa.role='system_admin';
 begin perform delete_transcript_issuance_permanently(target,'Duplicate','delete'); raise exception 'incorrect confirmation'; exception when invalid_parameter_value then null; end;
 begin perform delete_transcript_issuance_permanently(target,'    x','DELETE'); raise exception 'short reason'; exception when invalid_parameter_value then null; end;
 assert (verify_transcript(token)->>'valid')::boolean;
 result:=delete_transcript_issuance_permanently(target,'Duplicate','DELETE');
 assert result->>'status'='deleted' and (result->>'id')::uuid=target;
 assert (result->>'student_id')::uuid=auth.uid();
 assert not (verify_transcript(token)->>'found')::boolean;
 assert (select count(*) from transcript_issuances)=remaining;
 assert (select count(*) from report_revisions)=2;
 assert (select count(*) from report_publications)=2;
 assert (select count(*) from audit_log where record_id=target and action='PERMANENT_DELETE' and reason='Duplicate')=1;
 begin perform delete_transcript_issuance_permanently(target,'Duplicate','DELETE'); raise exception 'deleted twice'; exception when no_data_found then null; end;
end $$;
