-- 0123. Membership remains the login policy. Staff requirements previously
-- came from administrators. Family members already have a personal choice.
-- Never manufacture an AAL2 session or weaken a role, licence or scope check.
UPDATE app.tenant_memberships SET mfa_required=false
 WHERE role IN ('teacher','class_teacher','subject_teacher','principal') AND mfa_required;
UPDATE public.profiles SET mfa_required=false
 WHERE role::text IN ('teacher','class_teacher','subject_teacher','principal') AND mfa_required;

-- New accounts default to optional. Protect the owner's preference on edits,
-- including directory upserts and automatic Student Services appointments.
CREATE FUNCTION public.preserve_school_mfa_choice() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $f$
DECLARE person uuid;
BEGIN
 IF NEW.role::text IN ('system_admin','admin','platform_super_admin') THEN
   NEW.mfa_required:=true;
 ELSIF NEW.role::text IN ('class_teacher','teacher','subject_teacher','principal','parent_guardian') THEN
   IF TG_OP='INSERT' OR OLD.role IS DISTINCT FROM NEW.role THEN
     NEW.mfa_required:=false;
   ELSE
     person:=CASE WHEN TG_TABLE_SCHEMA='app' THEN (to_jsonb(NEW)->>'user_id')::uuid ELSE (to_jsonb(NEW)->>'id')::uuid END;
     IF current_setting('app.personal_mfa',true) IS DISTINCT FROM person::text
        OR person IS DISTINCT FROM auth.uid() THEN
       NEW.mfa_required:=OLD.mfa_required;
     END IF;
   END IF;
 END IF;
 RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION public.preserve_school_mfa_choice() FROM PUBLIC;
CREATE TRIGGER school_mfa_choice BEFORE INSERT OR UPDATE OF role,mfa_required ON app.tenant_memberships
FOR EACH ROW EXECUTE FUNCTION public.preserve_school_mfa_choice();
CREATE TRIGGER school_mfa_choice BEFORE INSERT OR UPDATE OF role,mfa_required ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.preserve_school_mfa_choice();

-- Invoked only after current-password verification by the tenant Worker.
CREATE FUNCTION public.staff_mfa_choice(enabled boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $f$
DECLARE tid uuid:=app.current_tenant_id(); uid uuid:=auth.uid(); r text:=public.current_app_role()::text; prior boolean;
BEGIN
 IF tid IS NULL OR uid IS NULL OR uid IS DISTINCT FROM app.current_user_id() OR enabled IS NULL
   OR r IS NULL OR r NOT IN ('principal','class_teacher','subject_teacher')
   OR app.current_aal()<1 OR (NOT enabled AND app.current_aal()<>2) THEN
   RAISE insufficient_privilege;
 END IF;
 SELECT m.mfa_required INTO prior FROM app.tenant_memberships m
 JOIN app.tenants t ON t.id=m.tenant_id AND t.status='active'
 WHERE m.user_id=uid AND m.tenant_id=tid AND m.status='active'
 AND (m.role=r OR (m.role='teacher' AND r='class_teacher')) FOR UPDATE OF m;
 IF NOT FOUND OR prior IS NOT DISTINCT FROM enabled THEN RAISE insufficient_privilege; END IF;
 PERFORM set_config('app.personal_mfa',uid::text,true);
 UPDATE app.tenant_memberships SET mfa_required=enabled WHERE tenant_id=tid AND user_id=uid;
 UPDATE public.profiles SET mfa_required=enabled WHERE id=uid AND active AND public.current_app_role_for(role)=r;
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 PERFORM set_config('app.personal_mfa','',true);
 UPDATE authn.login_challenges SET used_at=now() WHERE user_id=uid AND tenant_id=tid AND used_at IS NULL;
 UPDATE authn.sessions SET revoked_at=now() WHERE user_id=uid AND tenant_id=tid AND revoked_at IS NULL;
 IF NOT enabled THEN
   UPDATE authn.mfa_totp_factors SET disabled_at=now() WHERE user_id=uid AND disabled_at IS NULL;
   DELETE FROM authn.mfa_recovery_codes WHERE user_id=uid;
 END IF;
 PERFORM audit.record_auth_event(tid,uid,'auth.personal_mfa.changed',jsonb_build_object('enabled',enabled));
 RETURN jsonb_build_object('ok',true);
END $f$;
REVOKE ALL ON FUNCTION public.staff_mfa_choice(boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.staff_mfa_choice(boolean) TO edusentia_worker_runtime;

CREATE FUNCTION public.school_feature_assured() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT app.current_aal()=2 OR (app.current_aal()=1 AND EXISTS (
   SELECT FROM app.tenant_memberships m JOIN app.tenants t ON t.id=m.tenant_id AND t.status='active'
   WHERE m.tenant_id=app.current_tenant_id() AND m.user_id=auth.uid() AND m.user_id=app.current_user_id()
     AND m.status='active' AND m.mfa_required=false
     AND m.role IN ('class_teacher','teacher','subject_teacher','principal','parent_guardian')
     AND (CASE WHEN m.role='teacher' THEN 'class_teacher' ELSE m.role END)=public.current_app_role()::text
 ));
$f$;
REVOKE ALL ON FUNCTION public.school_feature_assured() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.school_feature_assured() TO edusentia_worker_runtime;

-- Keep the deployed functions' access lists, ownership, grants and business
-- logic. Require exactly one match for each old condition, or abort the DDL.
DO $migration$
DECLARE item record; src text;
BEGIN
 FOR item IN SELECT * FROM (VALUES
   ('guardian_workspace(text,jsonb)','UPDATE app.tenant_memberships SET mfa_required=opt',
    'PERFORM set_config(''app.personal_mfa'',uid::text,true); UPDATE app.tenant_memberships SET mfa_required=opt'),
   ('guardian_workspace(text,jsonb)','IF NOT opt THEN',
    'PERFORM set_config(''app.personal_mfa'','''',true); IF NOT opt THEN'),
   ('student_services_require_access(text,text)','public.current_aal()<>''aal2''','NOT public.school_feature_assured()'),
   ('hr_require_access(boolean,text[])','public.current_aal()<>''aal2''','NOT public.school_feature_assured()'),
   ('ghana_candidate_local_assessment_index(uuid)','app.current_aal() < 2','NOT public.school_feature_assured()'),
   ('ghana_cass_evidence_list(uuid,integer)','app.current_aal()<2','NOT public.school_feature_assured()'),
   ('ghana_cass_evidence_action(text,jsonb)','app.current_aal()<2','NOT public.school_feature_assured()'),
   ('smart_push_revalidate(uuid,uuid)','s.assurance_level>=2','(s.assurance_level>=2 OR (s.assurance_level=1 AND m.mfa_required=false))'),
   ('smart_push_claim_due(uuid,integer)','s.assurance_level>=2','(s.assurance_level>=2 OR (s.assurance_level=1 AND m.mfa_required=false))')
 ) AS patch(signature,old_part,new_part) LOOP
   src:=pg_get_functiondef(('public.'||item.signature)::regprocedure);
   IF cardinality(string_to_array(src,item.old_part))<>2 THEN RAISE EXCEPTION 'SCHOOL_MFA_SOURCE_DRIFT %',item.signature; END IF;
   EXECUTE replace(src,item.old_part,item.new_part);
 END LOOP;
END $migration$;
INSERT INTO app.schema_migrations(version) VALUES ('0123_voluntary_school_mfa');
