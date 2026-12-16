-- Disposable school. Exercise both administrator and teacher branches of the
-- roster/save guard with the same source anchors required by the migration.
CREATE SCHEMA app;
CREATE SCHEMA auth;
DO $$ BEGIN IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='edusentia_worker_runtime') THEN CREATE ROLE edusentia_worker_runtime; END IF; END $$;
CREATE TABLE app.tenants(id uuid);
INSERT INTO app.tenants VALUES(gen_random_uuid());
CREATE TABLE app.schema_migrations(version text);
CREATE FUNCTION app.current_tenant_id() RETURNS uuid LANGUAGE sql AS 'select id from app.tenants';
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS 'select app.current_tenant_id()';
CREATE FUNCTION current_app_role() RETURNS text LANGUAGE sql AS $$select current_setting('test.actor')$$;
CREATE FUNCTION is_academic_manager() RETURNS boolean LANGUAGE sql AS $$select current_app_role()='system_admin' and current_setting('test.mfa')='on'$$;
CREATE FUNCTION require_sensitive_access() RETURNS void LANGUAGE sql AS $$select pg_sleep(0)$$;
CREATE FUNCTION license_write_allowed() RETURNS boolean LANGUAGE sql AS $$select true$$;
CREATE TABLE academic_period_controls(term_id uuid,score_entry_deadline timestamp with time zone,attendance_deadline timestamp with time zone,report_submission_deadline timestamp with time zone,principal_approval_deadline timestamp with time zone,publication_deadline timestamp with time zone,scores_locked boolean,attendance_locked boolean,reports_locked boolean,lock_reason text,locked_by uuid,locked_at timestamp with time zone,updated_by uuid,created_at timestamp with time zone,updated_at timestamp with time zone);
CREATE TABLE academic_years(id uuid,name citext,start_date date,end_date date,is_active boolean,deleted_at timestamp with time zone,created_at timestamp with time zone,updated_at timestamp with time zone);
CREATE TABLE assessment_components(id uuid,scheme_id uuid,name text,code citext,maximum_score numeric(7,2),weight numeric(6,3),display_order integer,required boolean,created_at timestamp with time zone,updated_at timestamp with time zone);
CREATE TABLE assessment_score_entries(id uuid,subject_result_id uuid,component_id uuid,raw_score numeric(7,2),weighted_score numeric(7,2),created_by uuid,created_at timestamp with time zone,updated_at timestamp with time zone);
CREATE TABLE certificate_batches(id uuid,certificate_type text,academic_year_id uuid,term_id uuid,class_id uuid,teacher_award_category_id uuid,template_id uuid,title text,custom_citation text,notes text,status text,review_note text,prepared_by uuid,submitted_by uuid,approved_by uuid,issued_by uuid,submitted_at timestamp with time zone,approved_at timestamp with time zone,issued_at timestamp with time zone,created_at timestamp with time zone,updated_at timestamp with time zone);
CREATE TABLE certificates(id uuid,batch_id uuid,recipient_kind text,student_id uuid,teacher_id uuid,source_report_id uuid,certificate_number citext,verification_token uuid,revision_no integer,supersedes_certificate_id uuid,recipient_name text,recipient_identifier text,current_class_name text,destination_class_name text,academic_year_name text,certificate_title text,award_category_name text,statement_text text,issue_date date,status text,snapshot jsonb,pdf_storage_path text,pdf_sha256 text,revocation_reason text,replacement_reason text,approved_by uuid,issued_by uuid,revoked_by uuid,approved_at timestamp with time zone,issued_at timestamp with time zone,revoked_at timestamp with time zone,created_at timestamp with time zone,updated_at timestamp with time zone);
CREATE TABLE class_attendance_registers(id uuid,term_id uuid,class_id uuid,attendance_date date,marked_by uuid,notes text,created_at timestamp with time zone,updated_at timestamp with time zone);
CREATE TABLE class_subjects(id uuid,class_id uuid,subject_id uuid,teacher_id uuid,active boolean,created_at timestamp with time zone,updated_at timestamp with time zone);
CREATE TABLE classes(id uuid,name citext,level_order integer,class_teacher_id uuid,active boolean,deleted_at timestamp with time zone,created_at timestamp with time zone,updated_at timestamp with time zone,class_teacher_record_id uuid);
CREATE TABLE enrollments(id uuid,student_id uuid,academic_year_id uuid,class_id uuid,roll_number integer,active boolean,deleted_at timestamp with time zone,created_at timestamp with time zone,updated_at timestamp with time zone,enrollment_origin text,promotion_source_report_id uuid,promotion_applied_at timestamp with time zone);
CREATE TABLE grading_scales(id uuid,academic_year_id uuid,class_id uuid,subject_id uuid,min_mark numeric(6,2),max_mark numeric(6,2),grade text,remark text,grade_point numeric(5,2),display_order integer,deleted_at timestamp with time zone,created_at timestamp with time zone,updated_at timestamp with time zone,interpretation text);
CREATE TABLE headteachers(id uuid,profile_id uuid,staff_no citext,first_name text,middle_name text,last_name text,gender text,phone text,email citext,address text,qualification text,date_appointed date,employment_status text,notes text,active boolean,deleted_at timestamp with time zone,created_by uuid,created_at timestamp with time zone,updated_at timestamp with time zone,signature_path text,signature_updated_at timestamp with time zone,photo_url text);
CREATE TABLE profiles(id uuid,full_name text,role text,active boolean,mfa_required boolean,phone text,last_seen_at timestamp with time zone,created_at timestamp with time zone,updated_at timestamp with time zone,must_change_password boolean);
CREATE TABLE report_card_templates(range_key text,storage_path text,original_name text,mime_type text,file_size bigint,checksum text,version integer,active boolean,uploaded_by uuid,created_at timestamp with time zone,updated_at timestamp with time zone);
CREATE TABLE report_publications(id uuid,report_id uuid,revision_id uuid,verification_token uuid,storage_path text,checksum text,page_count integer,revoked_at timestamp with time zone,revoked_by uuid,published_by uuid,published_at timestamp with time zone,approval_method text);
CREATE TABLE report_revisions(id uuid,report_id uuid,version integer,snapshot jsonb,reason text,actor_id uuid,created_at timestamp with time zone);
CREATE TABLE school_closures(id uuid,term_id uuid,start_date date,end_date date,closure_type text,reason text,created_by uuid,updated_by uuid,created_at timestamp with time zone,updated_at timestamp with time zone,deleted_at timestamp with time zone,deleted_reason text);
CREATE TABLE school_settings(id uuid,school_name text,motto text,address text,phone text,email text,website text,logo_url text,report_title text,report_footer text,head_name text,timezone text,locale text,report_number_prefix text,primary_colour text,accent_colour text,verification_base_url text,created_at timestamp with time zone,updated_at timestamp with time zone,promotion_cutoff_score smallint,tenant_code text,identifier_root text,institution_type text,certificate_completion_class_id uuid,certificate_footer_text text,backup_retention_days integer,backup_minimum_copies integer,backup_schedule_mode text,backup_schedule_updated_at timestamp with time zone,public_school_code text);
CREATE TABLE student_attendance_entries(id uuid,register_id uuid,enrollment_id uuid,attendance_status text,created_at timestamp with time zone,updated_at timestamp with time zone);
CREATE TABLE student_guardians(id uuid,full_name text,relationship text,phone text,email citext,address text,is_primary boolean,created_at timestamp with time zone,updated_at timestamp with time zone);
CREATE TABLE student_reports(id uuid,enrollment_id uuid,term_id uuid,report_number citext,days_school_opened integer,days_present integer,attitude text,conduct text,interest text,teacher_comment text,head_comment text,promoted_to_class_id uuid,status text,version integer,submitted_at timestamp with time zone,reviewed_at timestamp with time zone,approved_at timestamp with time zone,published_at timestamp with time zone,withdrawn_at timestamp with time zone,submitted_by uuid,reviewed_by uuid,approved_by uuid,published_by uuid,created_by uuid,deleted_at timestamp with time zone,created_at timestamp with time zone,updated_at timestamp with time zone,archived_status text);
CREATE TABLE students(id uuid,admission_no citext,first_name text,middle_name text,last_name text,gender text,date_of_birth date,guardian_name text,guardian_phone text,guardian_email text,photo_url text,status text,deleted_at timestamp with time zone,created_at timestamp with time zone,updated_at timestamp with time zone,profile_id uuid);
CREATE TABLE subject_results(id uuid,report_id uuid,subject_id uuid,scheme_id uuid,total_score numeric(7,2),grade text,remark text,grade_point numeric(5,2),teacher_initials text,created_by uuid,created_at timestamp with time zone,updated_at timestamp with time zone);
CREATE TABLE subjects(id uuid,code citext,name citext,max_class_score numeric(6,2),max_exam_score numeric(6,2),display_order integer,active boolean,deleted_at timestamp with time zone,created_at timestamp with time zone,updated_at timestamp with time zone);
CREATE TABLE teachers(id uuid,profile_id uuid,staff_no citext,first_name text,middle_name text,last_name text,gender text,phone text,email citext,address text,qualification text,specialization text,date_joined date,employment_status text,notes text,active boolean,deleted_at timestamp with time zone,created_by uuid,created_at timestamp with time zone,updated_at timestamp with time zone,emis_code citext,date_of_birth date,photo_url text);
CREATE TABLE terms(id uuid,academic_year_id uuid,name citext,sequence smallint,start_date date,end_date date,next_term_begins date,is_active boolean,deleted_at timestamp with time zone,created_at timestamp with time zone,updated_at timestamp with time zone);
CREATE TABLE user_class_access(id uuid,user_id uuid,class_id uuid,subject_id uuid,access_level text,created_at timestamp with time zone);
CREATE FUNCTION save_academic_period_control(p jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$ BEGIN
 INSERT INTO academic_period_controls(term_id,scores_locked,attendance_locked,reports_locked) VALUES((p->>'term_id')::uuid,true,true,true); RETURN p;END $$;
CREATE FUNCTION build_report_snapshot(target_report_id uuid) RETURNS jsonb LANGUAGE sql AS $$
  select jsonb_build_object(
    'school',(select to_jsonb(s) from public.school_settings s limit 1),
    'report',to_jsonb(r),
    'student',jsonb_build_object(
      'id',st.id,'admission_no',st.admission_no,
      'full_name',concat_ws(' ',st.first_name,nullif(st.middle_name,''),st.last_name),
      'gender',st.gender,'date_of_birth',st.date_of_birth,'photo_url',st.photo_url,
      'class_name',c.name,'academic_year',ay.name,'term',t.name,'roll_number',e.roll_number,
      'next_term_begins',t.next_term_begins
    ),
    'results',coalesce((select jsonb_agg(jsonb_build_object(
      'subject_id',sb.id,'subject_code',sb.code,'subject_name',sb.name,'total_score',sr.total_score,
      'grade',sr.grade,'remark',sr.remark,'grade_point',sr.grade_point,'teacher_initials',sr.teacher_initials,
      'components',coalesce((select jsonb_agg(jsonb_build_object(
        'component_id',ac.id,'name',ac.name,'code',ac.code,'maximum_score',ac.maximum_score,
        'weight',ac.weight,'raw_score',se.raw_score,'weighted_score',se.weighted_score
      ) order by ac.display_order,ac.name)
      from public.assessment_score_entries se join public.assessment_components ac on ac.id=se.component_id
      where se.subject_result_id=sr.id),'[]'::jsonb)
    ) order by sb.display_order,sb.name)
    from public.subject_results sr join public.subjects sb on sb.id=sr.subject_id
    where sr.report_id=r.id),'[]'::jsonb),
    'summary',jsonb_build_object(
      'average',(select round(coalesce(avg(total_score),0),2) from public.subject_results where report_id=r.id),
      'aggregate',(select round(coalesce(sum(grade_point),0),2) from public.subject_results where report_id=r.id),
      'subjects',(select count(*) from public.subject_results where report_id=r.id)
    )
  )
  from public.student_reports r
  join public.enrollments e on e.id=r.enrollment_id
  join public.students st on st.id=e.student_id
  join public.classes c on c.id=e.class_id
  join public.terms t on t.id=r.term_id
  join public.academic_years ay on ay.id=t.academic_year_id
  where r.id=target_report_id
$$;
-- MIGRATION
SET test.actor='system_admin';
SET test.mfa='on';
DO $$
DECLARE y uuid:=gen_random_uuid(); t uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); e uuid:=gen_random_uuid();
 r uuid:=gen_random_uuid(); v uuid:=gen_random_uuid(); sub uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); req jsonb; result jsonb;
BEGIN
 INSERT INTO academic_years(id,name,is_active) VALUES(y,'QA',true);
 INSERT INTO terms(id,academic_year_id,name,is_active,start_date,end_date) VALUES(t,y,'First',true,'2025-01-06','2025-01-06');
 INSERT INTO students(id,first_name,status) VALUES(s,'Synthetic','active');
 INSERT INTO enrollments(id,student_id,class_id,academic_year_id,active) VALUES(e,s,c,y,true);
 INSERT INTO classes(id,name,active) VALUES(c,'Basic',true);
 INSERT INTO subjects(id,name,active) VALUES(sub,'Math',true);
 INSERT INTO class_subjects(class_id,subject_id,active) VALUES(c,sub,true);
 req:=jsonb_build_object('term',t);
 ASSERT jsonb_array_length(archive_records('terms','{}'))=1;
 result:=archive_records('read',req);
 ASSERT result#>>'{check,ready}'='false';
 ASSERT archive_records('close',req||jsonb_build_object('token',result#>>'{check,token}'))->>'refresh'='true';
 INSERT INTO student_reports(id,enrollment_id,term_id,status,teacher_comment,head_comment) VALUES(r,e,t,'published','Good','Well done');
 INSERT INTO subject_results(id,report_id,subject_id,scheme_id,total_score) VALUES(r,r,sub,r,80);
 INSERT INTO assessment_components(id,scheme_id,required,maximum_score) VALUES(sub,r,true,100);
 INSERT INTO assessment_score_entries(subject_result_id,component_id,raw_score) VALUES(r,sub,80);
 INSERT INTO report_revisions(id,report_id,version,snapshot) VALUES(v,r,1,build_report_snapshot(r));
 INSERT INTO report_publications(id,report_id,revision_id,published_at,published_by) VALUES(gen_random_uuid(),r,v,now(),auth.uid());
 ASSERT archive_check(t)->>'ready'='false';
 INSERT INTO class_attendance_registers(id,class_id,term_id,attendance_date) VALUES(a,c,t,'2025-01-06');
 INSERT INTO student_attendance_entries(register_id,enrollment_id,attendance_status) VALUES(a,e,'present');
 result:=archive_records('read',req);
 ASSERT result#>>'{check,ready}'='true';
 req:=req||jsonb_build_object('token',result#>>'{check,token}');
 PERFORM set_config('test.actor','principal',false);
 BEGIN PERFORM archive_records('close',req); RAISE EXCEPTION 'leadership write'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('test.actor','subject_teacher',false);
 ASSERT archive_records('read',req)->'rows'='[]'::jsonb;
 UPDATE class_subjects SET teacher_id=auth.uid();
 result:=archive_records('read',req);
 ASSERT result#>>'{rows,0,results,0,subject_name}'='Math' AND result#>>'{rows,0,report}' IS NULL;
 PERFORM set_config('test.actor','system_admin',false);
 ASSERT archive_records('close',req)->>'saved'='1';
 ASSERT archive_records('close',req)->>'refresh'='true';
 UPDATE students SET status='withdrawn',first_name='Changed';
 UPDATE terms SET is_active=false;
 ASSERT EXISTS(SELECT FROM academic_archive WHERE kind='Final' AND payload->>'name'='Synthetic');
 ASSERT EXISTS(SELECT FROM academic_archive WHERE kind='Student status change');
 ASSERT jsonb_array_length(archive_records('activity',req))>0;
 ASSERT NOT has_table_privilege('edusentia_worker_runtime','public.academic_archive','SELECT');
 UPDATE app.tenants SET id=gen_random_uuid();
 PERFORM set_config('test.actor','parent_guardian',false);
 BEGIN PERFORM archive_records('read',req); RAISE EXCEPTION 'family staff bypass'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
