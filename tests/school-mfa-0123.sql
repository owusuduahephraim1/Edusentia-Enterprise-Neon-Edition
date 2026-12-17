-- Synthetic isolated database. All test DDL and fixtures are rolled back.
BEGIN;
DO $$ BEGIN IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='edusentia_worker_runtime') THEN CREATE ROLE edusentia_worker_runtime; END IF; END $$;
CREATE SCHEMA app;
CREATE SCHEMA auth;
CREATE SCHEMA authn;
CREATE SCHEMA audit;
CREATE TABLE app.schema_migrations(version text PRIMARY KEY);
CREATE TABLE app.tenants(id uuid PRIMARY KEY,status text);
CREATE TABLE app.tenant_memberships(tenant_id uuid,user_id uuid,role text,status text,mfa_required boolean);
CREATE TABLE public.profiles(id uuid PRIMARY KEY,role text,active boolean,mfa_required boolean);
CREATE TABLE authn.sessions(tenant_id uuid,user_id uuid,revoked_at timestamptz);
CREATE TABLE authn.login_challenges(tenant_id uuid,user_id uuid,used_at timestamptz);
CREATE TABLE authn.mfa_totp_factors(user_id uuid,disabled_at timestamptz);
CREATE TABLE authn.mfa_recovery_codes(user_id uuid);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT current_setting('app.uid',true)::uuid$$;
CREATE FUNCTION app.current_user_id() RETURNS uuid LANGUAGE sql AS $$SELECT auth.uid()$$;
CREATE FUNCTION app.current_tenant_id() RETURNS uuid LANGUAGE sql AS $$SELECT current_setting('app.tid',true)::uuid$$;
CREATE FUNCTION app.current_aal() RETURNS integer LANGUAGE sql AS $$SELECT current_setting('app.test_aal')::integer$$;
CREATE FUNCTION public.current_aal() RETURNS text LANGUAGE sql AS $$SELECT 'aal'||app.current_aal()$$;
CREATE FUNCTION public.current_app_role_for(text) RETURNS text LANGUAGE sql AS $$SELECT $1$$;
CREATE FUNCTION public.current_app_role() RETURNS text LANGUAGE sql AS $$SELECT role FROM public.profiles WHERE id=auth.uid() AND active$$;
CREATE FUNCTION audit.record_auth_event(uuid,uuid,text,jsonb) RETURNS void LANGUAGE plpgsql AS $$BEGIN RETURN; END$$;
CREATE FUNCTION public.guardian_workspace(text,jsonb) RETURNS void LANGUAGE plpgsql AS $$
DECLARE uid uuid:=auth.uid(); opt boolean:=($2->>'enabled')::boolean;
BEGIN
 UPDATE app.tenant_memberships SET mfa_required=opt WHERE user_id=uid;
 UPDATE public.profiles SET mfa_required=opt WHERE id=uid;
 IF NOT opt THEN RETURN; END IF;
END$$;
CREATE FUNCTION public.student_services_require_access(text,text) RETURNS boolean LANGUAGE sql AS $$ SELECT public.current_aal()<>'aal2' $$;
CREATE FUNCTION public.hr_require_access(boolean,text[]) RETURNS boolean LANGUAGE sql AS $$ SELECT public.current_aal()<>'aal2' $$;
CREATE FUNCTION public.ghana_candidate_local_assessment_index(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT app.current_aal() < 2 $$;
CREATE FUNCTION public.ghana_cass_evidence_list(uuid,integer) RETURNS boolean LANGUAGE sql AS $$ SELECT app.current_aal()<2 $$;
CREATE FUNCTION public.ghana_cass_evidence_action(text,jsonb) RETURNS boolean LANGUAGE sql AS $$ SELECT app.current_aal()<2 $$;
CREATE FUNCTION public.smart_push_revalidate(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT s.assurance_level>=2 FROM (SELECT app.current_aal() assurance_level) s,app.tenant_memberships m WHERE m.user_id=auth.uid() $$;
CREATE FUNCTION public.smart_push_claim_due(uuid,integer) RETURNS boolean LANGUAGE sql AS $$ SELECT s.assurance_level>=2 FROM (SELECT app.current_aal() assurance_level) s,app.tenant_memberships m WHERE m.user_id=auth.uid() $$;
INSERT INTO app.tenants VALUES(gen_random_uuid(),'active');
INSERT INTO public.profiles SELECT gen_random_uuid(),r,true,true FROM unnest(ARRAY['class_teacher','subject_teacher','principal','parent_guardian','system_admin','platform_super_admin','accountant']) r;
INSERT INTO app.tenant_memberships SELECT t.id,p.id,p.role,'active',true FROM app.tenants t,public.profiles p;
INSERT INTO authn.mfa_totp_factors SELECT id,NULL FROM public.profiles;
-- MIGRATION
DO $test$
DECLARE u record; tid uuid:=(SELECT id FROM app.tenants);
BEGIN
 PERFORM set_config('app.tid',tid::text,true);
 FOR u IN SELECT * FROM public.profiles LOOP
   PERFORM set_config('app.uid',u.id::text,true);
   PERFORM set_config('app.test_aal','1',true);
   IF u.role IN ('class_teacher','subject_teacher','principal') THEN
     IF u.mfa_required OR NOT public.school_feature_assured() OR public.student_services_require_access('','') OR public.hr_require_access(false,ARRAY[u.role]) THEN RAISE EXCEPTION 'staff default'; END IF;
     IF NOT EXISTS(SELECT FROM authn.mfa_totp_factors WHERE user_id=u.id AND disabled_at IS NULL) THEN RAISE EXCEPTION 'factor lost'; END IF;
     IF NOT public.smart_push_revalidate(NULL,NULL) THEN RAISE EXCEPTION 'reminder'; END IF;
     UPDATE public.profiles SET mfa_required=true WHERE id=u.id;
     UPDATE app.tenant_memberships SET mfa_required=true WHERE user_id=u.id;
     IF NOT public.school_feature_assured() OR (SELECT mfa_required FROM public.profiles WHERE id=u.id) THEN RAISE EXCEPTION 'forced by edit'; END IF;
     PERFORM set_config('app.tid',gen_random_uuid()::text,true);
     IF public.school_feature_assured() THEN RAISE EXCEPTION 'scope'; END IF;
     BEGIN PERFORM public.staff_mfa_choice(true); RAISE EXCEPTION 'tenant'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
     PERFORM set_config('app.tid',tid::text,true);
     INSERT INTO authn.sessions VALUES(tid,u.id,NULL);
     PERFORM public.staff_mfa_choice(true);
     IF public.school_feature_assured() OR EXISTS(SELECT FROM authn.sessions WHERE user_id=u.id AND revoked_at IS NULL) THEN RAISE EXCEPTION 'stale login'; END IF;
     UPDATE app.tenant_memberships SET mfa_required=false WHERE user_id=u.id;
     IF public.school_feature_assured() THEN RAISE EXCEPTION 'preference lost'; END IF;
     BEGIN PERFORM public.staff_mfa_choice(false); RAISE EXCEPTION 'weak opt out'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
     PERFORM set_config('app.test_aal','2',true);
     PERFORM public.staff_mfa_choice(false);
   ELSE
     IF NOT u.mfa_required OR public.school_feature_assured() THEN RAISE EXCEPTION 'protected role'; END IF;
     PERFORM set_config('app.test_aal','2',true);
     BEGIN PERFORM public.staff_mfa_choice(false); RAISE EXCEPTION 'unauthorized change'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
     IF u.role='parent_guardian' THEN
       PERFORM public.guardian_workspace('security','{"enabled":false}');
       PERFORM set_config('app.test_aal','1',true);
       IF NOT public.school_feature_assured() THEN RAISE EXCEPTION 'guardian'; END IF;
     END IF;
   END IF;
 END LOOP;
 INSERT INTO public.profiles VALUES(gen_random_uuid(),'subject_teacher',true,true);
 IF EXISTS(SELECT FROM public.profiles WHERE role='subject_teacher' AND mfa_required) THEN RAISE EXCEPTION 'future account'; END IF;
END $test$;
ROLLBACK;
