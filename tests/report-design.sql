CREATE SCHEMA app;
CREATE SCHEMA auth;
CREATE SCHEMA storage;
DO $$ BEGIN IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='edusentia_worker_runtime') THEN CREATE ROLE edusentia_worker_runtime; END IF; END $$;
CREATE TABLE app.schema_migrations(version text);
CREATE FUNCTION app.current_tenant_id() RETURNS uuid LANGUAGE sql AS $$select current_setting('test.tid')::uuid$$;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$select app.current_tenant_id()$$;
CREATE FUNCTION current_app_role() RETURNS text LANGUAGE sql AS $$select current_setting('test.actor')$$;
CREATE FUNCTION is_system_admin() RETURNS boolean LANGUAGE sql AS $$select current_app_role()='system_admin'$$;
CREATE FUNCTION require_sensitive_access() RETURNS void LANGUAGE sql AS $$select pg_sleep(0)$$;
CREATE FUNCTION license_write_allowed() RETURNS boolean LANGUAGE sql AS $$select true$$;
CREATE TABLE storage.object_metadata(tenant_id uuid,object_key text,status text,deleted_at timestamptz);
CREATE TABLE report_card_templates(range_key text,storage_path text,version int);
CREATE FUNCTION remove_report_card_template(text) RETURNS void LANGUAGE sql AS 'select pg_sleep(0)';
CREATE TABLE assessment_score_entries(subject_result_id uuid,raw_score numeric);
CREATE FUNCTION get_report_editor(uuid,uuid,uuid) RETURNS jsonb LANGUAGE sql AS $$
 select to_jsonb(x) from (select sr.id result_id,jsonb_build_object('raw_score',coalesce(se.raw_score,0)) component
 from (select $1 id) sr left join assessment_score_entries se on se.subject_result_id=sr.id) x
$$;
-- MIGRATION
DO $$
DECLARE tenant uuid:=gen_random_uuid(); k text:='tenants/'||tenant||'/report-card-templates/basic_1_6/qa.pdf';
BEGIN
 PERFORM set_config('test.tid',tenant::text,false);
 ASSERT get_report_editor(tenant,null,null)->>'has_score_entry'='false';
 INSERT INTO assessment_score_entries VALUES(tenant,0);
 ASSERT get_report_editor(tenant,null,null)->>'has_score_entry'='true';
 ASSERT get_report_editor(tenant,null,null)#>>'{component,entered}'='true';
 INSERT INTO report_card_templates VALUES('basic_1_6',k,2),('basic_7_9','other',1);
 INSERT INTO storage.object_metadata VALUES(tenant,k,'active',null);
 PERFORM set_config('test.actor','class_teacher',false);
 BEGIN PERFORM retire_report_design('basic_1_6',k,2,false);RAISE EXCEPTION 'teacher'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('test.actor','system_admin',false);
 BEGIN PERFORM retire_report_design('basic_1_6',replace(k,tenant::text,gen_random_uuid()::text),2,false);RAISE EXCEPTION 'cross tenant'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 ASSERT NOT retire_report_design('basic_1_6',k,1,false);
 ASSERT retire_report_design('basic_1_6',k,2,false);
 ASSERT retire_report_design('basic_1_6',k,2,false);
 ASSERT retire_report_design('basic_1_6',k,2,true);
 ASSERT (SELECT count(*)=1 FROM report_card_templates WHERE range_key='basic_7_9');
 ASSERT (SELECT count(*)=1 FROM storage.object_metadata WHERE status='deleted');
 ASSERT NOT has_function_privilege('edusentia_worker_runtime','public.remove_report_card_template(text)','EXECUTE');
END $$;
