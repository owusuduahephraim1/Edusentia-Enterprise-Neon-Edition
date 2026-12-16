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
CREATE FUNCTION term_phase_writable(uuid,text,uuid) RETURNS boolean LANGUAGE sql AS $$select true$$;
CREATE FUNCTION can_score_class_subject_for_term(uuid,uuid,uuid) RETURNS boolean LANGUAGE sql AS $$select false$$;
CREATE FUNCTION can_create_report_for_class_term(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$select false$$;
CREATE FUNCTION sba_workspace(p_action text,p_payload jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_leader boolean; v_role text:=current_app_role(); v_class uuid; v_subject uuid; v_term uuid; v_expected integer:=0; v_reason text; v_fingerprint text;
BEGIN
  IF p_action='roster' THEN
   RETURN jsonb_build_object('writable',public.can_score_class_subject_for_term(v_class,v_subject,v_term) AND v_role IN ('class_teacher','subject_teacher'),'rows',0);
  END IF;
  IF v_role NOT IN ('class_teacher','subject_teacher') OR
       NOT public.can_score_class_subject_for_term(v_class,v_subject,v_term) THEN RETURN 'false'::jsonb; END IF;
  IF v_expected<>0 OR NOT public.can_create_report_for_class_term(v_class,v_term) THEN RETURN 'false'::jsonb; END IF;
  v_fingerprint:=md5((p_payload-'request_id')::text);
  RETURN to_jsonb(v_reason);
END $$;
CREATE TABLE terms(id uuid,academic_year_id uuid,deleted_at date);
CREATE TABLE academic_period_controls(term_id uuid);
CREATE TABLE students(id uuid,status text,deleted_at date);
CREATE TABLE enrollments(id uuid,student_id uuid,class_id uuid,academic_year_id uuid,active boolean,deleted_at date);
CREATE TABLE classes(id uuid,name text,class_teacher_id uuid,class_teacher_record_id uuid,active boolean,deleted_at date);
CREATE TABLE profiles(id uuid,full_name text,active boolean);
CREATE TABLE teachers(id uuid,first_name text,last_name text,active boolean,deleted_at date);
CREATE TABLE class_subjects(id uuid,class_id uuid,subject_id uuid,teacher_id uuid,active boolean);
CREATE TABLE subjects(id uuid,name text,active boolean,deleted_at date);
CREATE TABLE student_reports(id uuid,enrollment_id uuid,term_id uuid,status text,version int,teacher_comment text,deleted_at date,published_by uuid,published_at timestamp,updated_at timestamp);
CREATE TABLE subject_results(id uuid,report_id uuid,subject_id uuid,scheme_id uuid,total_score numeric);
CREATE TABLE assessment_schemes(id uuid);
CREATE TABLE assessment_components(id uuid,scheme_id uuid,weight numeric,maximum_score numeric,required boolean);
CREATE TABLE assessment_score_entries(subject_result_id uuid,component_id uuid,raw_score numeric);
CREATE TABLE report_publications(report_id uuid unique,revision_id uuid,published_by uuid,approval_method text CONSTRAINT report_publications_approval_method_check CHECK(approval_method='teacher_direct'));
CREATE TABLE report_revisions(id uuid default gen_random_uuid(),report_id uuid,version integer,snapshot jsonb,reason text,actor_id uuid);
CREATE TABLE report_workflow_events(report_id uuid,from_status text,to_status text,comment text,actor_id uuid);
CREATE FUNCTION resolve_assessment_scheme(uuid,uuid,uuid,uuid) RETURNS uuid LANGUAGE sql AS $$select $2$$;
CREATE FUNCTION report_transition_deadline_allowed(uuid,text) RETURNS boolean LANGUAGE sql AS $$select true$$;
CREATE FUNCTION build_report_snapshot(uuid) RETURNS jsonb LANGUAGE sql AS $$select '{}'::jsonb$$;
CREATE FUNCTION mark_report_correction_applied(uuid) RETURNS void LANGUAGE sql AS $$select pg_sleep(0)$$;
CREATE FUNCTION create_workflow_notifications(uuid,text) RETURNS void LANGUAGE sql AS $$select pg_sleep(0)$$;
-- MIGRATION
DO $$
DECLARE t uuid:=gen_random_uuid(); a uuid; b uuid; snap jsonb;
BEGIN
 SET LOCAL test.actor='system_admin';
 SET LOCAL test.mfa='off';
 BEGIN PERFORM school_report_release(t,null); RAISE EXCEPTION 'MFA bypass'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 SET LOCAL test.mfa='on';
 SET LOCAL test.actor='class_teacher';
 BEGIN PERFORM school_report_release(t,null); RAISE EXCEPTION 'Teacher bypass'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 ASSERT sba_workspace('save','{}')='false'::jsonb;
 SET LOCAL test.actor='system_admin';
 ASSERT sba_workspace('roster','{}')->>'writable'='true';
 ASSERT sba_workspace('save','{}')::text LIKE '%administrator%';
 INSERT INTO terms VALUES(t,t);
 ASSERT school_report_release(t,null)->>'ready'='false';
 FOR i IN 1..2 LOOP
  a:=gen_random_uuid();
  INSERT INTO students VALUES(a,'active');
  INSERT INTO enrollments VALUES(a,a,a,t,true);
  INSERT INTO classes VALUES(a,'Class '||i,a,null,true);
  INSERT INTO profiles VALUES(a,'Teacher '||i,true);
  INSERT INTO class_subjects VALUES(a,a,a,a,true);
  INSERT INTO subjects VALUES(a,'Math',true);
  ASSERT school_report_release(t,null)->>'ready'='false';
  INSERT INTO student_reports VALUES(a,a,t,'draft',1,'Comment');
  INSERT INTO subject_results VALUES(a,a,a,a,0);
  INSERT INTO assessment_components VALUES(a,a,100,100,true);
  snap:=school_report_release(t,null);
  ASSERT snap->>'ready'='false' AND snap->'issues'->0->>'teacher'=('Teacher '||i);
  ASSERT school_report_release(t,snap->>'snapshot')->>'released'='0';
  INSERT INTO assessment_score_entries VALUES(a,a,0);
 END LOOP;
 snap:=school_report_release(t,null);
 ASSERT snap->>'ready'='true';
 UPDATE student_reports SET version=version+1;
 ASSERT school_report_release(t,snap->>'snapshot')->>'released'='0';
 ASSERT (SELECT count(*) FROM report_publications)=0;
 snap:=school_report_release(t,null);
 ASSERT school_report_release(t,snap->>'snapshot')->>'released'='2';
 ASSERT school_report_release(t,snap->>'snapshot')->>'released'='0';
 ASSERT (SELECT count(*) FROM report_publications WHERE approval_method='admin_direct')=2;
 ASSERT (SELECT count(*) FROM report_revisions)=2;
 RAISE NOTICE 'PASS two classes, missing reports, teacher attribution, zero scores, MFA, stale review and duplicate prevention';
END $$;
