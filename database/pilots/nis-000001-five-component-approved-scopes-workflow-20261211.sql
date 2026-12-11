-- NIS-only five-component SBA extension for *already approved* Term 1 pilot scopes.
-- A preview is read-only. Applying changes requires authenticated NIS School
-- System Administrator MFA and individually selected, current, conflict-free scopes.
-- It never rewrites, deletes, normalizes or invents ANY learner marks, report,
-- older subject result or old two-component/global assessment scheme.
-- Do not install in other school databases or generic tenant templates.

DO $guard$
BEGIN
  IF current_database()<>'edusentia_nis_000001'
     OR current_user<>'edusentia_runtime'
     OR NOT EXISTS(SELECT 1 FROM app.tenants WHERE code='NIS-000001')
     OR (SELECT count(*) FROM app.tenants)<>1 THEN
    RAISE EXCEPTION 'NIS-only school runtime installation identity required' USING errcode='42501';
  END IF;
END $guard$;

CREATE TABLE IF NOT EXISTS public.sba_five_component_rollout_audit(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES app.tenants(id),
  term_id uuid NOT NULL,
  class_id uuid NOT NULL,
  subject_id uuid NOT NULL,
  prior_scheme_id uuid NOT NULL,
  new_scheme_id uuid NOT NULL,
  approved_by uuid NOT NULL,
  policy_note text NOT NULL,
  approved_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(tenant_id,term_id,class_id,subject_id)
);
ALTER TABLE public.sba_five_component_rollout_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sba_five_component_rollout_audit FROM PUBLIC,edusentia_worker_runtime;

CREATE OR REPLACE FUNCTION public.sba_standardize_nis_approved_scopes(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public','app','auth','pg_catalog'
AS $nis_five$
DECLARE
  v_tenant uuid:=app.current_tenant_id();
  v_actor uuid:=auth.uid();
  v_term constant uuid:='76b04d5e-175d-40ef-90b3-9f55c8c4d0e6';
  v_year constant uuid:='accc7c8d-6402-40b6-84c8-e534e0e4dbd0';
  v_source constant uuid:='4609e4b5-fdfa-4e52-a04b-b421cf7059c9';
  v_action text:=coalesce(p_payload->>'action','');
  v_rows jsonb:='[]'::jsonb;
  v_row jsonb;
  v_selection jsonb;
  v_item jsonb;
  v_fingerprint text;
  v_note text;
  v_source_ok boolean;
  v_status text;
  v_resolved uuid;
  v_current_sig text;
  v_saved_results integer;
  v_locked_reports integer;
  v_locked_submissions integer;
  v_inserted integer:=0;
  v_seen text[]:=ARRAY[]::text[];
  v_key text;
  v_new uuid;
  v_new_sig text;
  v_expected text;
  v_count integer;
  v_scope record;
BEGIN
  IF current_database()<>'edusentia_nis_000001'
     OR v_tenant IS NULL OR v_actor IS NULL
     OR public.current_app_role()::text<>'system_admin'
     OR NOT EXISTS(SELECT 1 FROM app.tenants t
                   WHERE t.id=v_tenant AND t.code='NIS-000001')
     OR (SELECT count(*) FROM app.tenants)<>1 THEN
    RAISE EXCEPTION 'An authenticated NIS School System Administrator is required'
      USING errcode='42501';
  END IF;
  IF p_payload IS NULL OR jsonb_typeof(p_payload)<>'object' OR
     v_action NOT IN ('preview','apply') THEN
    RAISE EXCEPTION 'Choose preview or apply for a valid five-component policy request'
      USING errcode='22023';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.terms tr JOIN public.academic_years ay
      ON ay.id=tr.academic_year_id
      WHERE tr.id=v_term AND tr.academic_year_id=v_year
        AND tr.deleted_at IS NULL AND ay.deleted_at IS NULL
        AND tr.name::text='Term 1' AND ay.name::text='2026/2027') THEN
    RAISE EXCEPTION 'The NIS pilot term is not configured'
      USING errcode='55000';
  END IF;
  SELECT count(*)=5 AND coalesce(bool_and(
    CASE c.code::text
      WHEN 'TEST1' THEN c.maximum_score=20 AND c.weight=10 AND c.display_order=1
      WHEN 'TEST2' THEN c.maximum_score=20 AND c.weight=10 AND c.display_order=2
      WHEN 'GROUP' THEN c.maximum_score=40 AND c.weight=20 AND c.display_order=3
      WHEN 'PROJECT' THEN c.maximum_score=20 AND c.weight=10 AND c.display_order=4
      WHEN 'EXAM' THEN c.maximum_score=100 AND c.weight=50 AND c.display_order=5
      ELSE false END AND c.required),false)
    INTO v_source_ok
    FROM public.assessment_components c WHERE c.scheme_id=v_source;
  IF NOT coalesce(v_source_ok,false) OR
     NOT EXISTS(SELECT 1 FROM public.assessment_schemes s
                WHERE s.id=v_source AND s.active AND s.deleted_at IS NULL
                  AND s.class_id='20f45304-8b2e-407d-91fe-eb3a7f660fa4'::uuid
                  AND s.subject_id='76951cf8-63d6-4b05-93d5-8d4746d6ca19'::uuid
                  AND s.term_id=v_term AND s.academic_year_id=v_year) THEN
    RAISE EXCEPTION 'The approved Basic 3 Computing five-component blueprint changed'
      USING errcode='40001';
  END IF;
  IF v_action='apply' THEN
    -- Enforce the same sensitive-access/MFA gate as the SBA approval workflow.
    PERFORM public.require_sensitive_access();
    IF NOT public.license_write_allowed() THEN
      RAISE EXCEPTION 'School licence does not allow academic writes' USING errcode='42501';
    END IF;
    -- Serialize with subject-score creation and other configuration writers,
    -- otherwise an empty scope could become scored between preview and insert.
    LOCK TABLE public.subject_results IN SHARE ROW EXCLUSIVE MODE;
    LOCK TABLE public.assessment_schemes IN SHARE ROW EXCLUSIVE MODE;
    LOCK TABLE public.sba_entry_scopes IN SHARE ROW EXCLUSIVE MODE;
  END IF;

  FOR v_scope IN
    SELECT sc.class_id,sc.subject_id,sc.scheme_id,sc.component_signature,
      cl.name::text AS class_name, sb.name::text AS subject_name,cl.level_order
    FROM public.sba_entry_scopes sc
    JOIN public.classes cl ON cl.id=sc.class_id AND cl.active AND cl.deleted_at IS NULL
    JOIN public.subjects sb ON sb.id=sc.subject_id AND sb.active AND sb.deleted_at IS NULL
    JOIN public.class_subjects cs ON cs.class_id=sc.class_id AND cs.subject_id=sc.subject_id AND cs.active
    WHERE sc.tenant_id=v_tenant AND sc.term_id=v_term
    ORDER BY cl.level_order,cl.name::text,sb.name::text
  LOOP
    v_resolved:=public.resolve_assessment_scheme(v_scope.class_id,v_scope.subject_id,v_year,v_term);
    SELECT md5(coalesce(jsonb_agg(jsonb_build_array(
      ac.id,ac.code::text,ac.maximum_score,ac.weight,ac.required)
      ORDER BY ac.display_order,ac.id)::text,'[]'))
      INTO v_current_sig FROM public.assessment_components ac WHERE ac.scheme_id=v_resolved;
    SELECT count(*) INTO v_saved_results
    FROM public.subject_results sr
    JOIN public.student_reports rep ON rep.id=sr.report_id AND rep.term_id=v_term
    JOIN public.enrollments e ON e.id=rep.enrollment_id
       AND e.class_id=v_scope.class_id AND e.academic_year_id=v_year
    WHERE sr.subject_id=v_scope.subject_id;
    SELECT count(*) INTO v_locked_reports
    FROM public.student_reports rep
    JOIN public.enrollments e ON e.id=rep.enrollment_id
      AND e.class_id=v_scope.class_id AND e.academic_year_id=v_year
    WHERE rep.term_id=v_term AND rep.deleted_at IS NULL
      AND rep.status::text NOT IN ('draft','returned');
    SELECT count(*) INTO v_locked_submissions
      FROM public.sba_score_submissions ss
      WHERE ss.tenant_id=v_tenant AND ss.term_id=v_term
        AND ss.class_id=v_scope.class_id AND ss.subject_id=v_scope.subject_id
        AND ss.status::text NOT IN ('draft','changes_requested');

    v_status:=CASE
      WHEN v_resolved=v_source AND v_scope.scheme_id=v_source
           AND v_scope.component_signature=v_current_sig THEN 'already_standard'
      WHEN EXISTS(SELECT 1 FROM public.sba_five_component_rollout_audit a
                  WHERE a.tenant_id=v_tenant AND a.term_id=v_term
                    AND a.class_id=v_scope.class_id AND a.subject_id=v_scope.subject_id)
           AND v_scope.scheme_id=v_resolved AND v_scope.component_signature=v_current_sig
           THEN 'already_standard'
      WHEN v_saved_results>0 THEN 'blocked_saved_results'
      WHEN v_locked_reports>0 THEN 'blocked_locked_reports'
      WHEN v_locked_submissions>0 THEN 'blocked_submitted_scores'
      WHEN v_scope.scheme_id IS DISTINCT FROM v_resolved
           OR v_scope.component_signature IS DISTINCT FROM v_current_sig
           THEN 'blocked_scheme_changed'
      WHEN v_resolved=v_source THEN 'already_standard'
      WHEN EXISTS(SELECT 1 FROM public.assessment_schemes sch
          WHERE sch.active AND sch.deleted_at IS NULL
            AND sch.academic_year_id=v_year AND sch.term_id=v_term
            AND sch.class_id=v_scope.class_id AND sch.subject_id=v_scope.subject_id)
           THEN 'blocked_existing_scoped_scheme'
      ELSE 'eligible'
    END;
    v_rows:=v_rows||jsonb_build_array(jsonb_build_object(
      'term_id',v_term,'class_id',v_scope.class_id,'subject_id',v_scope.subject_id,
      'class_name',v_scope.class_name,'subject_name',v_scope.subject_name,
      'prior_scheme_id',v_scope.scheme_id,'status',v_status,
      'saved_results',v_saved_results,'locked_reports',v_locked_reports,
      'locked_submissions',v_locked_submissions));
  END LOOP;
  v_fingerprint:=md5(v_rows::text);
  IF v_action='preview' THEN
    RETURN jsonb_build_object('term_id',v_term,'academic_year','2026/2027',
      'term_name','Term 1','fingerprint',v_fingerprint,
      'components',jsonb_build_array(
        jsonb_build_object('code','TEST1','name','Class Test 1','maximum_score',20,'weight',10),
        jsonb_build_object('code','TEST2','name','Class Test 2','maximum_score',20,'weight',10),
        jsonb_build_object('code','GROUP','name','Group Work','maximum_score',40,'weight',20),
        jsonb_build_object('code','PROJECT','name','Project Work','maximum_score',20,'weight',10),
        jsonb_build_object('code','EXAM','name','End-of-Term Examination','maximum_score',100,'weight',50)),
      'scopes',v_rows,'changes_applied',false);
  END IF;
  v_expected:=p_payload->>'expected_fingerprint';
  v_note:=btrim(coalesce(p_payload->>'policy_note',''));
  v_selection:=p_payload->'selected_scopes';
  IF v_expected IS DISTINCT FROM v_fingerprint OR
     length(v_note)<30 OR length(v_note)>600 OR
     jsonb_typeof(v_selection) IS DISTINCT FROM 'array' OR
     jsonb_array_length(v_selection) NOT BETWEEN 1 AND 50 OR
     p_payload->>'confirm' IS DISTINCT FROM 'APPROVE FIVE-COMPONENT SBA' THEN
    RAISE EXCEPTION 'Confirm the currently reviewed scopes and the school-approved policy'
      USING errcode='40001';
  END IF;
  PERFORM set_config('app.change_reason',
    left('NIS approved five-component 50:50 scope rollout: '||v_note,250),true);
  FOR v_item IN SELECT value FROM jsonb_array_elements(v_selection)
  LOOP
    IF jsonb_typeof(v_item)<>'object' THEN
      RAISE EXCEPTION 'Selected school scope is invalid' USING errcode='22023';
    END IF;
    v_key:=coalesce(v_item->>'class_id','')||':'||coalesce(v_item->>'subject_id','');
    IF v_key=ANY(v_seen) OR
       public.safe_uuid(v_item->>'class_id') IS NULL OR
       public.safe_uuid(v_item->>'subject_id') IS NULL THEN
      RAISE EXCEPTION 'School scopes must be unique and valid' USING errcode='22023';
    END IF;
    v_seen:=array_append(v_seen,v_key);
    SELECT value INTO v_row FROM jsonb_array_elements(v_rows) value
      WHERE value->>'class_id'=v_item->>'class_id'
        AND value->>'subject_id'=v_item->>'subject_id';
    IF v_row IS NULL OR v_row->>'status'<>'eligible' THEN
      RAISE EXCEPTION 'Selected scope already has marks, is locked or is not eligible; nothing changed'
        USING errcode='55000';
    END IF;
    INSERT INTO public.assessment_schemes(
      name,academic_year_id,term_id,class_id,subject_id,active,created_by)
    VALUES('NIS '||(v_row->>'class_name')||' '||(v_row->>'subject_name')||
      ' SBA 50:50 - Term 1 2026/2027',v_year,v_term,
      (v_row->>'class_id')::uuid,(v_row->>'subject_id')::uuid,true,v_actor)
    RETURNING id INTO v_new;
    INSERT INTO public.assessment_components(
      scheme_id,name,code,maximum_score,weight,display_order,required)
      SELECT v_new,ac.name,ac.code,ac.maximum_score,ac.weight,ac.display_order,ac.required
      FROM public.assessment_components ac WHERE ac.scheme_id=v_source ORDER BY ac.display_order;
    SELECT md5(coalesce(jsonb_agg(jsonb_build_array(
      ac.id,ac.code::text,ac.maximum_score,ac.weight,ac.required)
      ORDER BY ac.display_order,ac.id)::text,'[]'))
      INTO v_new_sig FROM public.assessment_components ac WHERE ac.scheme_id=v_new;
    IF public.resolve_assessment_scheme((v_row->>'class_id')::uuid,
      (v_row->>'subject_id')::uuid,v_year,v_term) IS DISTINCT FROM v_new THEN
      RAISE EXCEPTION 'Five-component assessment scheme was not resolved' USING errcode='40001';
    END IF;
    UPDATE public.sba_entry_scopes sc SET scheme_id=v_new,component_signature=v_new_sig,
        approved_by=v_actor,approved_at=now()
      WHERE sc.tenant_id=v_tenant AND sc.term_id=v_term
        AND sc.class_id=(v_row->>'class_id')::uuid
        AND sc.subject_id=(v_row->>'subject_id')::uuid
        AND sc.scheme_id=(v_row->>'prior_scheme_id')::uuid;
    GET DIAGNOSTICS v_count=ROW_COUNT;
    IF v_count<>1 THEN
      RAISE EXCEPTION 'Approved school pilot changed while processing' USING errcode='40001';
    END IF;
    INSERT INTO public.sba_five_component_rollout_audit(
      tenant_id,term_id,class_id,subject_id,prior_scheme_id,new_scheme_id,
      approved_by,policy_note)
    VALUES(v_tenant,v_term,(v_row->>'class_id')::uuid,
      (v_row->>'subject_id')::uuid,(v_row->>'prior_scheme_id')::uuid,v_new,v_actor,v_note);
    v_inserted:=v_inserted+1;
  END LOOP;
  RETURN jsonb_build_object('changes_applied',true,'changed_scopes',v_inserted,
    'unmodified_saved_results',true,'unmodified_report_cards',true);
END
$nis_five$;

REVOKE ALL ON FUNCTION public.sba_standardize_nis_approved_scopes(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sba_standardize_nis_approved_scopes(jsonb)
  TO edusentia_worker_runtime;
