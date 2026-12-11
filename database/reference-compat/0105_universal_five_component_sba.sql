-- Universal, tenant-isolated five-component 50:50 SBA standard.
-- Install in the certified tenant template and each school runtime through
-- protected, separately reviewed tenant migrations. Never in master.
-- Historical assessment schemes, saved marks, reports and revisions are immutable.
BEGIN;
CREATE TABLE IF NOT EXISTS public.sba_universal_standard_audit(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  term_id uuid NOT NULL,
  class_id uuid NOT NULL,
  subject_id uuid NOT NULL,
  old_scheme_id uuid,
  new_scheme_id uuid NOT NULL,
  approved_by uuid NOT NULL,
  policy_note text NOT NULL,
  approved_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(tenant_id,term_id,class_id,subject_id)
);
ALTER TABLE public.sba_universal_standard_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sba_universal_standard_audit FROM PUBLIC,edusentia_worker_runtime;

-- A new school/template without historical reports or school approvals starts
-- with the actual five-component default, never the legacy CA/EXAM two-column
-- fallback. Existing scored/approved schools are NOT silently switched.
DO $new_school$
DECLARE v_default uuid;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.student_reports)
     AND NOT EXISTS(SELECT 1 FROM public.subject_results)
     AND NOT EXISTS(SELECT 1 FROM public.assessment_score_entries)
     AND NOT EXISTS(SELECT 1 FROM public.sba_entry_scopes) THEN
    SELECT id INTO v_default FROM public.assessment_schemes
    WHERE name='Edusentia SBA 50:50 Five-Component Default'
      AND academic_year_id IS NULL AND term_id IS NULL
      AND class_id IS NULL AND subject_id IS NULL
      AND active AND deleted_at IS NULL LIMIT 1;
    IF v_default IS NULL THEN
      INSERT INTO public.assessment_schemes(name,active)
      VALUES('Edusentia SBA 50:50 Five-Component Default',true)
      RETURNING id INTO v_default;
      INSERT INTO public.assessment_components
        (scheme_id,name,code,maximum_score,weight,display_order,required)
      VALUES
        (v_default,'Class Test 1','TEST1',20,10,1,true),
        (v_default,'Class Test 2','TEST2',20,10,2,true),
        (v_default,'Group Work','GROUP',40,20,3,true),
        (v_default,'Project Work','PROJECT',20,10,4,true),
        (v_default,'End-of-Term Examination','EXAM',100,50,5,true);
    END IF;
  END IF;
END $new_school$;

CREATE OR REPLACE FUNCTION public.sba_standardize_school_scopes(p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public','app','auth','pg_catalog'
AS $universal$
DECLARE
  v_tenant uuid:=app.current_tenant_id();
  v_actor uuid:=auth.uid();
  v_term uuid:=public.safe_uuid(p_payload->>'term_id');
  v_year uuid;
  v_year_name text;
  v_term_name text;
  v_prefix text;
  v_action text:=coalesce(p_payload->>'action','');
  v_rows jsonb:='[]'::jsonb;
  v_fingerprint text;
  v_sc record;
  v_row jsonb;
  v_selection jsonb;
  v_item jsonb;
  v_resolved uuid;
  v_new uuid;
  v_signature text;
  v_new_signature text;
  v_standard boolean;
  v_saved integer;
  v_locked integer;
  v_submitted integer;
  v_status text;
  v_note text;
  v_key text;
  v_keys text[]:=ARRAY[]::text[];
  v_changed integer:=0;
BEGIN
  IF v_tenant IS NULL OR v_actor IS NULL
      OR public.current_app_role()::text<>'system_admin'
      OR (SELECT count(*) FROM app.tenants)<>1 THEN
    RAISE EXCEPTION 'Authenticated school System Administrator required'
      USING errcode='42501';
  END IF;
  SELECT split_part(t.code,'-',1) INTO v_prefix FROM app.tenants t WHERE t.id=v_tenant;
  SELECT t.academic_year_id,t.name::text,y.name::text
    INTO v_year,v_term_name,v_year_name
  FROM public.terms t JOIN public.academic_years y ON y.id=t.academic_year_id
  WHERE t.id=v_term AND t.deleted_at IS NULL AND y.deleted_at IS NULL;
  IF v_year IS NULL OR v_action NOT IN ('preview','apply') THEN
    RAISE EXCEPTION 'Choose an existing term and preview or apply' USING errcode='22023';
  END IF;
  IF v_action='apply' THEN
    PERFORM public.require_sensitive_access();
    IF NOT public.license_write_allowed() THEN
      RAISE EXCEPTION 'School licence does not allow academic updates' USING errcode='42501';
    END IF;
    -- Serialize with score and report creation before repeating the preview.
    LOCK TABLE public.subject_results IN SHARE ROW EXCLUSIVE MODE;
    LOCK TABLE public.student_reports IN SHARE ROW EXCLUSIVE MODE;
    LOCK TABLE public.assessment_schemes IN SHARE ROW EXCLUSIVE MODE;
    LOCK TABLE public.sba_entry_scopes IN SHARE ROW EXCLUSIVE MODE;
    LOCK TABLE public.sba_score_submissions IN SHARE ROW EXCLUSIVE MODE;
  END IF;
  FOR v_sc IN
    SELECT c.id class_id,c.name::text class_name,
           sb.id subject_id,sb.name::text subject_name,
           sc.scheme_id approved_scheme,sc.component_signature approved_signature
    FROM public.class_subjects cs
    JOIN public.classes c ON c.id=cs.class_id AND c.active AND c.deleted_at IS NULL
    JOIN public.subjects sb ON sb.id=cs.subject_id AND sb.active AND sb.deleted_at IS NULL
    LEFT JOIN public.sba_entry_scopes sc ON sc.tenant_id=v_tenant
       AND sc.term_id=v_term AND sc.class_id=c.id AND sc.subject_id=sb.id
    WHERE cs.active ORDER BY c.level_order,c.name::text,sb.name::text
  LOOP
    v_resolved:=public.resolve_assessment_scheme(v_sc.class_id,v_sc.subject_id,v_year,v_term);
    SELECT count(*)=5 AND count(DISTINCT ac.code::text)=5
      AND coalesce(bool_and(CASE ac.code::text
       WHEN 'TEST1' THEN ac.maximum_score=20 AND ac.weight=10 AND ac.display_order=1
       WHEN 'TEST2' THEN ac.maximum_score=20 AND ac.weight=10 AND ac.display_order=2
       WHEN 'GROUP' THEN ac.maximum_score=40 AND ac.weight=20 AND ac.display_order=3
       WHEN 'PROJECT' THEN ac.maximum_score=20 AND ac.weight=10 AND ac.display_order=4
       WHEN 'EXAM' THEN ac.maximum_score=100 AND ac.weight=50 AND ac.display_order=5
       ELSE false END AND ac.required),false)
      INTO v_standard FROM public.assessment_components ac WHERE ac.scheme_id=v_resolved;
    SELECT md5(coalesce(jsonb_agg(jsonb_build_array(
      ac.id,ac.code::text,ac.maximum_score,ac.weight,ac.required)
      ORDER BY ac.display_order,ac.id)::text,'[]'))
      INTO v_signature FROM public.assessment_components ac WHERE ac.scheme_id=v_resolved;
    SELECT count(*) INTO v_saved
      FROM public.subject_results sr JOIN public.student_reports rep ON rep.id=sr.report_id
      JOIN public.enrollments e ON e.id=rep.enrollment_id
      WHERE rep.term_id=v_term AND e.academic_year_id=v_year
        AND e.class_id=v_sc.class_id AND sr.subject_id=v_sc.subject_id;
    SELECT count(*) INTO v_locked
      FROM public.student_reports rep JOIN public.enrollments e ON e.id=rep.enrollment_id
      WHERE rep.term_id=v_term AND rep.deleted_at IS NULL
        AND e.academic_year_id=v_year AND e.class_id=v_sc.class_id
        AND rep.status::text NOT IN ('draft','returned');
    SELECT count(*) INTO v_submitted FROM public.sba_score_submissions ss
      WHERE ss.tenant_id=v_tenant AND ss.term_id=v_term
        AND ss.class_id=v_sc.class_id AND ss.subject_id=v_sc.subject_id
        AND ss.status::text NOT IN ('draft','changes_requested');
    v_status:=CASE
      WHEN v_standard AND v_sc.approved_scheme=v_resolved
           AND v_sc.approved_signature=v_signature THEN 'already_standard'
      WHEN v_saved>0 THEN 'blocked_saved_results'
      WHEN v_locked>0 THEN 'blocked_locked_reports'
      WHEN v_submitted>0 THEN 'blocked_submitted_scores'
      ELSE 'eligible' END;
    v_rows:=v_rows||jsonb_build_array(jsonb_build_object(
      'term_id',v_term,'class_id',v_sc.class_id,'subject_id',v_sc.subject_id,
      'class_name',v_sc.class_name,'subject_name',v_sc.subject_name,
      'prior_scheme_id',v_resolved,'status',v_status,
      'saved_results',v_saved,'locked_reports',v_locked,
      'locked_submissions',v_submitted));
  END LOOP;
  v_fingerprint:=md5(v_rows::text);
  IF v_action='preview' THEN
    RETURN jsonb_build_object(
      'term_id',v_term,'term_name',v_term_name,'academic_year',v_year_name,
      'fingerprint',v_fingerprint,'scopes',v_rows,'changes_applied',false,
      'components',jsonb_build_array(
        jsonb_build_object('code','TEST1','name','Class Test 1','maximum_score',20,'weight',10),
        jsonb_build_object('code','TEST2','name','Class Test 2','maximum_score',20,'weight',10),
        jsonb_build_object('code','GROUP','name','Group Work','maximum_score',40,'weight',20),
        jsonb_build_object('code','PROJECT','name','Project Work','maximum_score',20,'weight',10),
        jsonb_build_object('code','EXAM','name','End-of-Term Examination','maximum_score',100,'weight',50)));
  END IF;
  v_note:=btrim(coalesce(p_payload->>'policy_note',''));
  v_selection:=p_payload->'selected_scopes';
  IF p_payload->>'expected_fingerprint' IS DISTINCT FROM v_fingerprint
      OR length(v_note) NOT BETWEEN 30 AND 600
      OR jsonb_typeof(v_selection) IS DISTINCT FROM 'array'
      OR jsonb_array_length(v_selection) NOT BETWEEN 1 AND 50
      OR p_payload->>'confirm' IS DISTINCT FROM 'APPROVE FIVE-COMPONENT SBA' THEN
    RAISE EXCEPTION 'Review the exact scopes and record school policy approval again'
      USING errcode='40001';
  END IF;
  PERFORM set_config('app.change_reason',
      left('Approved universal five-component 50:50 SBA: '||v_note,250),true);
  FOR v_item IN SELECT value FROM jsonb_array_elements(v_selection)
  LOOP
    IF jsonb_typeof(v_item)<>'object' OR
       public.safe_uuid(v_item->>'class_id') IS NULL OR
       public.safe_uuid(v_item->>'subject_id') IS NULL THEN
      RAISE EXCEPTION 'Selected class/subject must be valid' USING errcode='22023';
    END IF;
    v_key:=(v_item->>'class_id')||':'||(v_item->>'subject_id');
    IF v_key=ANY(v_keys) THEN RAISE EXCEPTION 'Duplicate selected scope' USING errcode='22023'; END IF;
    v_keys:=array_append(v_keys,v_key);
    SELECT value INTO v_row FROM jsonb_array_elements(v_rows) value
      WHERE value->>'class_id'=v_item->>'class_id'
        AND value->>'subject_id'=v_item->>'subject_id';
    IF v_row IS NULL OR v_row->>'status'<>'eligible' THEN
      RAISE EXCEPTION 'Saved marks or locked school scope; no schemes were changed'
        USING errcode='55000';
    END IF;
    -- A source already in the requested five-component format is reused.
    v_resolved:=(v_row->>'prior_scheme_id')::uuid;
    SELECT count(*)=5 AND count(DISTINCT ac.code::text)=5
      AND coalesce(bool_and(CASE ac.code::text
        WHEN 'TEST1' THEN ac.maximum_score=20 AND ac.weight=10 AND ac.display_order=1
        WHEN 'TEST2' THEN ac.maximum_score=20 AND ac.weight=10 AND ac.display_order=2
        WHEN 'GROUP' THEN ac.maximum_score=40 AND ac.weight=20 AND ac.display_order=3
        WHEN 'PROJECT' THEN ac.maximum_score=20 AND ac.weight=10 AND ac.display_order=4
        WHEN 'EXAM' THEN ac.maximum_score=100 AND ac.weight=50 AND ac.display_order=5
        ELSE false END AND ac.required),false)
      INTO v_standard FROM public.assessment_components ac WHERE ac.scheme_id=v_resolved;
    IF v_standard THEN
      v_new:=v_resolved;
    ELSE
      INSERT INTO public.assessment_schemes(
        name,academic_year_id,term_id,class_id,subject_id,active,created_by)
      VALUES(concat_ws(' ',v_prefix,v_row->>'class_name',v_row->>'subject_name',
          'SBA 50:50 -',v_term_name,v_year_name),
        v_year,v_term,(v_row->>'class_id')::uuid,
        (v_row->>'subject_id')::uuid,true,v_actor)
      RETURNING id INTO v_new;
      INSERT INTO public.assessment_components(
        scheme_id,name,code,maximum_score,weight,display_order,required)
      VALUES
        (v_new,'Class Test 1','TEST1',20,10,1,true),
        (v_new,'Class Test 2','TEST2',20,10,2,true),
        (v_new,'Group Work','GROUP',40,20,3,true),
        (v_new,'Project Work','PROJECT',20,10,4,true),
        (v_new,'End-of-Term Examination','EXAM',100,50,5,true);
    END IF;
    SELECT md5(coalesce(jsonb_agg(jsonb_build_array(
      ac.id,ac.code::text,ac.maximum_score,ac.weight,ac.required)
      ORDER BY ac.display_order,ac.id)::text,'[]'))
      INTO v_new_signature FROM public.assessment_components ac WHERE ac.scheme_id=v_new;
    IF public.resolve_assessment_scheme((v_row->>'class_id')::uuid,
       (v_row->>'subject_id')::uuid,v_year,v_term) IS DISTINCT FROM v_new THEN
      RAISE EXCEPTION 'New five-component assessment scheme did not resolve'
        USING errcode='40001';
    END IF;
    INSERT INTO public.sba_entry_scopes(
      tenant_id,term_id,class_id,subject_id,scheme_id,component_signature,approved_by)
    VALUES(v_tenant,v_term,(v_row->>'class_id')::uuid,
      (v_row->>'subject_id')::uuid,v_new,v_new_signature,v_actor)
    ON CONFLICT(tenant_id,term_id,class_id,subject_id) DO UPDATE SET
      scheme_id=EXCLUDED.scheme_id,
      component_signature=EXCLUDED.component_signature,
      approved_by=EXCLUDED.approved_by,approved_at=now();
    INSERT INTO public.sba_universal_standard_audit(
      tenant_id,term_id,class_id,subject_id,old_scheme_id,
      new_scheme_id,approved_by,policy_note)
    VALUES(v_tenant,v_term,(v_row->>'class_id')::uuid,
      (v_row->>'subject_id')::uuid,v_resolved,v_new,v_actor,v_note)
    ON CONFLICT(tenant_id,term_id,class_id,subject_id) DO UPDATE SET
      old_scheme_id=EXCLUDED.old_scheme_id,new_scheme_id=EXCLUDED.new_scheme_id,
      approved_by=EXCLUDED.approved_by,policy_note=EXCLUDED.policy_note,approved_at=now();
    v_changed:=v_changed+1;
  END LOOP;
  RETURN jsonb_build_object('changes_applied',true,'changed_scopes',v_changed,
    'unmodified_saved_results',true,'unmodified_report_cards',true);
END
$universal$;
REVOKE ALL ON FUNCTION public.sba_standardize_school_scopes(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sba_standardize_school_scopes(jsonb)
  TO edusentia_worker_runtime;
COMMIT;
