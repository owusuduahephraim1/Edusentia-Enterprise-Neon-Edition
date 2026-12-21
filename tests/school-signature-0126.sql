-- Disposable PostgreSQL only
CREATE ROLE edusentia_worker_runtime;
CREATE SCHEMA app;
CREATE SCHEMA auth;
CREATE SCHEMA storage;
CREATE TABLE app.schema_migrations(version text primary key);
CREATE TABLE storage.object_metadata(id uuid default gen_random_uuid(),tenant_id uuid,object_key text,
 original_name text,content_type text,size_bytes bigint,created_by uuid,status text,
 created_at timestamptz default now(),stored_at timestamptz,deleted_at timestamptz);
CREATE TABLE public.headteachers(id uuid primary key,active boolean,deleted_at timestamptz,
 updated_at timestamptz,signature_path text,signature_updated_at timestamptz);
CREATE FUNCTION app.current_tenant_id() RETURNS uuid LANGUAGE sql AS $$ SELECT '10000000-0000-4000-8000-000000000000'::uuid $$;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT current_setting('test.uid')::uuid $$;
CREATE FUNCTION public.current_app_role() RETURNS text LANGUAGE sql AS $$ SELECT current_setting('test.role') $$;
CREATE FUNCTION public.is_system_admin() RETURNS boolean LANGUAGE sql AS $$ SELECT public.current_app_role()='system_admin' $$;
CREATE FUNCTION public.license_write_allowed() RETURNS boolean LANGUAGE sql AS $$ SELECT current_setting('test.licensed')::boolean $$;
CREATE FUNCTION public.require_sensitive_access() RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF current_setting('test.mfa')<>'yes' THEN RAISE insufficient_privilege; END IF;END $$;
\ir ../database/reference-compat/0051_r2_upload_metadata_api.sql
\ir ../database/reference-compat/0126_school_signature.sql
SET test.uid='20000000-0000-4000-8000-000000000000';
SET test.role='system_admin';
SET test.mfa='yes';
SET test.licensed='true';
INSERT INTO public.headteachers VALUES ('30000000-0000-4000-8000-000000000000',true,null,now(),'old',now());
DO $test$
DECLARE
 principal text:='30000000-0000-4000-8000-000000000000';
 folder text:='tenants/'||app.current_tenant_id()||'/';
 name text:=principal||'.png';
 key text:=folder||'principal-signatures/'||gen_random_uuid()||'-'||name;
 stamp timestamptz:=(SELECT updated_at FROM public.headteachers);
 id1 uuid;
 r text;
BEGIN
 FOREACH r IN ARRAY ARRAY['principal','class_teacher','parent_guardian','accountant'] LOOP
   PERFORM set_config('test.role',r,true);
   BEGIN PERFORM public.prepare_object_upload(key,name,'image/png',20); RAISE EXCEPTION 'UPLOAD_NOT_BLOCKED'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
   BEGIN PERFORM public.set_my_headteacher_signature('',stamp); RAISE EXCEPTION 'LEGACY_NOT_BLOCKED'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
   BEGIN PERFORM public.set_my_headteacher_signature('remove/'||principal,stamp); RAISE EXCEPTION 'REMOVE_NOT_BLOCKED'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 END LOOP;
 PERFORM public.prepare_object_upload(folder||'student-photos/test','test','image/png',20);
 PERFORM set_config('test.role','system_admin',true);
 BEGIN PERFORM public.prepare_object_upload(key,name,'application/pdf',20); RAISE EXCEPTION 'TYPE'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 id1:=(public.prepare_object_upload(key,name,'image/png',20)->>'id')::uuid;
 PERFORM set_config('test.role','principal',true);
 BEGIN PERFORM public.get_object_upload_metadata(key,'pending'); RAISE EXCEPTION 'PUT'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('test.role','system_admin',true);
 PERFORM public.get_object_upload_metadata(key,'pending');
 BEGIN PERFORM public.set_my_headteacher_signature(key,stamp); RAISE EXCEPTION 'PENDING'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 PERFORM public.transition_object_upload(id1,'pending','active');
 BEGIN PERFORM public.set_my_headteacher_signature(replace(key,app.current_tenant_id()::text,gen_random_uuid()::text),stamp); RAISE EXCEPTION 'TENANT'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 PERFORM set_config('test.mfa','no',true);
 BEGIN PERFORM public.set_my_headteacher_signature(key,stamp); RAISE EXCEPTION 'MFA'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('test.mfa','yes',true);
 PERFORM set_config('test.licensed','false',true);
 BEGIN PERFORM public.set_my_headteacher_signature(key,stamp); RAISE EXCEPTION 'LICENCE'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('test.licensed','true',true);
 PERFORM public.set_my_headteacher_signature(key,stamp);
 IF (SELECT signature_path FROM public.headteachers) IS DISTINCT FROM key THEN RAISE EXCEPTION 'BINDING';END IF;
 BEGIN PERFORM public.set_my_headteacher_signature('remove/'||principal,stamp);RAISE EXCEPTION 'STALE';EXCEPTION WHEN serialization_failure THEN NULL;END;
 SELECT updated_at INTO stamp FROM public.headteachers;
 PERFORM set_config('test.role','principal',true);
 IF public.get_object_upload_metadata(key,'active') IS NULL THEN RAISE EXCEPTION 'READ';END IF;
 BEGIN PERFORM public.set_my_headteacher_signature(key,stamp); RAISE EXCEPTION 'WRITE'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('test.role','system_admin',true);
 PERFORM public.set_my_headteacher_signature('remove/'||principal,stamp);
 IF (SELECT signature_path FROM public.headteachers) IS DISTINCT FROM '' OR public.get_object_upload_metadata(key,'active') IS NULL THEN RAISE EXCEPTION 'REMOVE';END IF;
END $test$;
