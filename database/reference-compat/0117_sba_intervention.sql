-- Run once in an isolated school transaction. Keep the canonical writer private.
CREATE TABLE public.sba_interventions(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid NOT NULL,actor_id uuid NOT NULL,
 session_hash bytea NOT NULL,key_hash bytea NOT NULL,
 term_id uuid NOT NULL,class_id uuid NOT NULL,subject_id uuid NOT NULL,scheme_id uuid NOT NULL,
 class_teacher_id uuid,subject_teacher_id uuid,teacher_record_id uuid,
 reason text NOT NULL,started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 last_activity timestamptz NOT NULL DEFAULT clock_timestamp(),closed_at timestamptz
);
CREATE UNIQUE INDEX sba_one_intervention ON public.sba_interventions(tenant_id,actor_id,session_hash) WHERE closed_at IS NULL;
ALTER TABLE public.sba_interventions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sba_interventions FROM PUBLIC,edusentia_worker_runtime;

-- Preserve the existing public function identity and its callers. No direct runtime access to the inner implementation.
DO $patch$
DECLARE source text:=pg_get_functiondef('public.sba_workspace(text,jsonb)'::regprocedure);
BEGIN
 IF position('public.sba_workspace(' in source)=0 OR position('v_admin_score' in source)=0 OR
    position($a$v_reason:='School administrator SBA entry';$a$ in source)=0 THEN
    RAISE EXCEPTION 'SBA_INTERVENTION_SOURCE_DRIFT';
 END IF;
 EXECUTE replace(replace(source,'FUNCTION public.sba_workspace(','FUNCTION public.sba_workspace_core_0117('),
   $a$v_reason:='School administrator SBA entry';$a$,
   $a$v_reason:=left(p_payload->>'reason',250);$a$);
END $patch$;
REVOKE ALL ON FUNCTION public.sba_workspace_core_0117(text,jsonb) FROM PUBLIC,edusentia_worker_runtime;

CREATE OR REPLACE FUNCTION public.sba_workspace(p_action text,p_payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $gate$
DECLARE
 actor uuid:=auth.uid();
 school uuid:=app.current_tenant_id();
 admin boolean:=coalesce(public.current_app_role()::text='system_admin',false);
 intervention boolean:=p_action IN ('intervention_start','intervention_end','intervention_touch');
 session_digest bytea:=sha256(convert_to(nullif(p_payload->>'_session',''),'UTF8'));
 payload jsonb:=p_payload-'_session'-'entry_key';
 lease public.sba_interventions%ROWTYPE;
 roster jsonb;
 secret text;
 explanation text;
 ct uuid; st uuid; teacher_record uuid;
BEGIN
 IF intervention AND NOT admin THEN RAISE EXCEPTION 'Administrator required' USING errcode='42501'; END IF;
 IF NOT admin OR (NOT intervention AND p_action NOT IN ('save','roster')) THEN
   RETURN public.sba_workspace_core_0117(p_action,payload);
 END IF;
 IF actor IS NULL OR school IS NULL OR NOT EXISTS(SELECT FROM app.tenants WHERE id=school) THEN
   RAISE EXCEPTION 'School required' USING errcode='42501';
 END IF;
 IF p_action='roster' THEN
   roster:=public.sba_workspace_core_0117('roster',payload);
   -- Reload, navigation back and switching registers retire the previous session grant.
   UPDATE public.sba_interventions SET closed_at=clock_timestamp()
    WHERE tenant_id=school AND actor_id=actor AND session_hash=session_digest AND closed_at IS NULL;
   RETURN roster||jsonb_build_object('writable',false,'can_intervene',
     coalesce((roster->>'writable')::boolean,false) AND public.license_write_allowed() IS TRUE
     AND coalesce(roster#>>'{submission,status}','draft') IN ('draft','changes_requested'));
 END IF;
 IF session_digest IS NULL OR public.is_academic_manager() IS NOT TRUE THEN
   RAISE EXCEPTION 'Verified school administrator session required' USING errcode='42501';
 END IF;
 PERFORM public.require_sensitive_access();
 IF p_action='intervention_end' THEN
   UPDATE public.sba_interventions SET closed_at=clock_timestamp()
    WHERE tenant_id=school AND actor_id=actor AND session_hash=session_digest AND closed_at IS NULL
      AND key_hash=sha256(convert_to(p_payload->>'entry_key','UTF8'));
   RETURN jsonb_build_object('closed',true);
 END IF;
 SELECT c.class_teacher_id,cs.teacher_id,c.class_teacher_record_id INTO ct,st,teacher_record
   FROM public.classes c JOIN public.class_subjects cs ON cs.class_id=c.id
   WHERE c.id=(payload->>'class_id')::uuid AND cs.subject_id=(payload->>'subject_id')::uuid
    AND cs.active AND c.active AND c.deleted_at IS NULL FOR SHARE OF c,cs;
 IF NOT FOUND THEN RAISE EXCEPTION 'Invalid assignment' USING errcode='42501'; END IF;
 IF p_action='intervention_start' THEN
   explanation:=btrim(payload->>'reason');
   IF payload->'confirmed' IS DISTINCT FROM 'true'::jsonb OR explanation IS NULL
     OR length(explanation) NOT BETWEEN 4 AND 140 OR explanation !~ '[[:alnum:]]' THEN
     RAISE EXCEPTION 'Confirm teacher unavailability and enter a reason' USING errcode='22023';
   END IF;
   roster:=public.sba_workspace_core_0117('roster',payload);
   IF (roster->>'writable')::boolean IS NOT TRUE OR public.license_write_allowed() IS NOT TRUE
      OR coalesce(roster#>>'{submission,status}','draft') NOT IN ('draft','changes_requested') THEN
     RAISE EXCEPTION 'Register locked' USING errcode='42501';
   END IF;
   UPDATE public.sba_interventions SET closed_at=clock_timestamp()
     WHERE actor_id=actor AND tenant_id=school AND session_hash=session_digest AND closed_at IS NULL;
   secret:=gen_random_uuid()::text;
   INSERT INTO public.sba_interventions(tenant_id,actor_id,session_hash,key_hash,term_id,class_id,subject_id,scheme_id,
       class_teacher_id,subject_teacher_id,teacher_record_id,reason)
     VALUES(school,actor,session_digest,sha256(convert_to(secret,'UTF8')),(payload->>'term_id')::uuid,
       (payload->>'class_id')::uuid,(payload->>'subject_id')::uuid,(roster->>'scheme_id')::uuid,ct,st,teacher_record,explanation)
     RETURNING * INTO lease;
   INSERT INTO public.audit_log(actor_id,table_name,record_id,action,new_data,reason)
    VALUES(actor,'sba_interventions',lease.id,'INSERT',to_jsonb(lease)-'session_hash'-'key_hash','Teacher unavailable: '||explanation);
   RETURN jsonb_build_object('entry_key',secret,'roster',roster);
 END IF;
 SELECT * INTO lease FROM public.sba_interventions
  WHERE tenant_id=school AND actor_id=actor AND session_hash=session_digest AND closed_at IS NULL
   AND key_hash=sha256(convert_to(p_payload->>'entry_key','UTF8'))
   AND term_id=(payload->>'term_id')::uuid AND class_id=(payload->>'class_id')::uuid
   AND subject_id=(payload->>'subject_id')::uuid FOR UPDATE;
 IF NOT FOUND OR lease.last_activity<=clock_timestamp()-interval '15 minutes'
    OR lease.class_teacher_id IS DISTINCT FROM ct OR lease.subject_teacher_id IS DISTINCT FROM st
    OR lease.teacher_record_id IS DISTINCT FROM teacher_record
    OR public.term_phase_writable(lease.term_id,'scores',null) IS NOT TRUE
    OR lease.scheme_id IS DISTINCT FROM public.resolve_assessment_scheme(lease.class_id,lease.subject_id,
      (SELECT academic_year_id FROM public.terms WHERE id=lease.term_id AND deleted_at IS NULL),lease.term_id) THEN
   RETURN jsonb_build_object('entry_locked',true);
 END IF;
 UPDATE public.sba_interventions SET last_activity=clock_timestamp() WHERE id=lease.id;
 IF p_action='intervention_touch' THEN RETURN jsonb_build_object('active',true); END IF;
 IF p_action IS DISTINCT FROM 'save' THEN RAISE EXCEPTION 'Unsupported entry action'; END IF;
 -- Existing component audit triggers retain old and new scores alongside this reason.
 RETURN public.sba_workspace_core_0117('save',payload||jsonb_build_object('reason',
    'Administrator SBA intervention '||lease.id::text||' · '||lease.reason));
END $gate$;
REVOKE ALL ON FUNCTION public.sba_workspace(text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sba_workspace(text,jsonb) TO edusentia_worker_runtime;
INSERT INTO app.schema_migrations(version) VALUES('0117_sba_intervention');
