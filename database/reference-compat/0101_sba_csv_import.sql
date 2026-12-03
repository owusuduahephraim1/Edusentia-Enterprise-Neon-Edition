-- 0101: validate-before-commit SBA CSV import. One tenant, one teacher, no parallel marks.
BEGIN;
CREATE TABLE IF NOT EXISTS public.sba_import_previews(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  actor_id uuid NOT NULL,
  term_id uuid NOT NULL REFERENCES public.terms(id),
  class_id uuid NOT NULL REFERENCES public.classes(id),
  subject_id uuid NOT NULL REFERENCES public.subjects(id),
  scheme_id uuid NOT NULL REFERENCES public.assessment_schemes(id),
  normalized_rows jsonb NOT NULL CHECK(jsonb_typeof(normalized_rows)='array'),
  digest text NOT NULL,
  status text NOT NULL DEFAULT 'preview' CHECK(status IN ('preview','committed')),
  result jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now()+interval '15 minutes'),
  CHECK(jsonb_array_length(normalized_rows) BETWEEN 1 AND 80)
);
CREATE INDEX IF NOT EXISTS sba_import_previews_actor_idx
  ON public.sba_import_previews(tenant_id,actor_id,created_at DESC);
ALTER TABLE public.sba_import_previews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sba_import_previews FROM PUBLIC,edusentia_worker_runtime;

CREATE OR REPLACE FUNCTION public.sba_import(p_action text,p_payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public','app','auth','pg_catalog'
AS $body$
DECLARE
  v_tenant uuid:=app.current_tenant_id();
  v_actor uuid:=auth.uid();
  v_role text:=coalesce(public.current_app_role()::text,'');
  v_term uuid:=public.safe_uuid(p_payload->>'term_id');
  v_class uuid:=public.safe_uuid(p_payload->>'class_id');
  v_subject uuid:=public.safe_uuid(p_payload->>'subject_id');
  v_year uuid;
  v_scheme uuid;
  v_signature text;
  v_rows jsonb;
  v_item jsonb;
  v_marks jsonb;
  v_components jsonb;
  v_key text;
  v_value jsonb;
  v_component uuid;
  v_max numeric;
  v_score numeric;
  v_student uuid;
  v_enrollment uuid;
  v_report uuid;
  v_status text;
  v_version integer;
  v_seen uuid[]:=ARRAY[]::uuid[];
  v_errors jsonb:='[]'::jsonb;
  v_normalized jsonb:='[]'::jsonb;
  v_preview public.sba_import_previews%rowtype;
  v_fingerprint text;
  v_count integer:=0;
  v_row_number integer:=0;
  v_response jsonb;
  v_results jsonb:='[]'::jsonb;
  v_scope jsonb;
BEGIN
  IF v_tenant IS NULL OR v_actor IS NULL OR
     v_role NOT IN ('class_teacher','subject_teacher') THEN
    RAISE EXCEPTION 'Authorized teacher access required' USING errcode='42501';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.sba_entry_settings cfg
      WHERE cfg.tenant_id=v_tenant AND cfg.enabled) THEN
    RAISE EXCEPTION 'SBA Scores Entry is disabled' USING errcode='42501';
  END IF;
  IF NOT public.license_write_allowed() THEN
    RAISE EXCEPTION 'School is not licensed for score writes' USING errcode='42501';
  END IF;
  IF p_action='commit' THEN
    SELECT * INTO v_preview FROM public.sba_import_previews p
      WHERE p.id=public.safe_uuid(p_payload->>'preview_id')
        AND p.actor_id=v_actor AND p.tenant_id=v_tenant FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Your import preview was not found' USING errcode='P0002'; END IF;
    IF v_preview.status='committed' THEN RETURN v_preview.result; END IF;
    IF v_preview.expires_at<=now() OR v_preview.digest<>coalesce(p_payload->>'digest','') THEN
      RAISE EXCEPTION 'Import preview expired or changed. Validate it again.' USING errcode='40001';
    END IF;
    v_term:=v_preview.term_id;v_class:=v_preview.class_id;v_subject:=v_preview.subject_id;
    v_rows:=v_preview.normalized_rows;
  END IF;
  IF v_term IS NULL OR v_class IS NULL OR v_subject IS NULL THEN
    RAISE EXCEPTION 'Choose term, class and subject' USING errcode='22023';
  END IF;
  IF NOT public.can_score_class_subject_for_term(v_class,v_subject,v_term) THEN
    RAISE EXCEPTION 'Class, subject or term is not writable by this teacher' USING errcode='42501';
  END IF;
  SELECT t.academic_year_id INTO v_year FROM public.terms t
    WHERE t.id=v_term AND t.deleted_at IS NULL;
  IF v_year IS NULL THEN RAISE EXCEPTION 'Term is unavailable' USING errcode='P0002'; END IF;
  v_scheme:=public.resolve_assessment_scheme(v_class,v_subject,v_year,v_term);
  IF v_scheme IS NULL OR abs((SELECT coalesce(sum(c.weight),0)
      FROM public.assessment_components c WHERE c.scheme_id=v_scheme)-100)>0.01 THEN
    RAISE EXCEPTION 'A valid assessment scheme is required' USING errcode='22023';
  END IF;
  SELECT md5(coalesce(jsonb_agg(
    jsonb_build_array(c.id,c.code::text,c.maximum_score,c.weight,c.required)
    ORDER BY c.display_order,c.id)::text,'[]')) INTO v_signature
  FROM public.assessment_components c WHERE c.scheme_id=v_scheme;
  IF NOT EXISTS(SELECT 1 FROM public.sba_entry_scopes sc WHERE sc.tenant_id=v_tenant
    AND sc.term_id=v_term AND sc.class_id=v_class AND sc.subject_id=v_subject
    AND sc.scheme_id=v_scheme AND sc.component_signature=v_signature) THEN
    RAISE EXCEPTION 'CSV import is not authorized for this specific pilot scope'
      USING errcode='42501';
  END IF;
  IF EXISTS(SELECT 1 FROM public.sba_score_submissions su
      WHERE su.tenant_id=v_tenant AND su.class_id=v_class
        AND su.subject_id=v_subject AND su.term_id=v_term
        AND su.status IN ('submitted','approved')) THEN
    RAISE EXCEPTION 'Submitted assessment marks are locked' USING errcode='55000';
  END IF;
  v_scope:=jsonb_build_object('term_id',v_term,'class_id',v_class,'subject_id',v_subject);
  IF p_action='commit' THEN
    IF v_preview.scheme_id<>v_scheme THEN
      RAISE EXCEPTION 'Assessment scheme changed since preview' USING errcode='40001';
    END IF;
    FOR v_item IN SELECT value FROM jsonb_array_elements(v_rows) LOOP
      v_response:=public.sba_workspace('save',v_scope||v_item);
      v_results:=v_results||jsonb_build_array(jsonb_build_object(
        'enrollment_id',v_item->>'enrollment_id',
        'report_version',v_response->'report_version'));
      v_count:=v_count+1;
    END LOOP;
    v_response:=jsonb_build_object('imported',v_count,'results',v_results,
      'message','All validated rows saved into canonical report components');
    UPDATE public.sba_import_previews SET status='committed',result=v_response
      WHERE id=v_preview.id;
    RETURN v_response;
  END IF;
  IF p_action<>'validate' THEN RAISE EXCEPTION 'Unknown SBA import operation' USING errcode='22023'; END IF;
  v_rows:=p_payload->'rows';
  IF jsonb_typeof(v_rows)<>'array' OR jsonb_array_length(v_rows) NOT BETWEEN 1 AND 80 THEN
    RAISE EXCEPTION 'CSV preview requires 1 to 80 rows' USING errcode='22023';
  END IF;
  FOR v_item IN SELECT value FROM jsonb_array_elements(v_rows) LOOP
    v_row_number:=v_row_number+1;
    IF jsonb_typeof(v_item)<>'object' OR
      length(btrim(coalesce(v_item->>'admission_no','')))=0 OR
      length(btrim(coalesce(v_item->>'admission_no','')))>80 OR
      jsonb_typeof(v_item->'marks')<>'object' THEN
      v_errors:=v_errors||jsonb_build_array(jsonb_build_object('row',v_row_number,'error','Admission number and component marks are required'));
      CONTINUE;
    END IF;
    SELECT e.id INTO v_enrollment FROM public.enrollments e
      JOIN public.students s ON s.id=e.student_id
      WHERE e.class_id=v_class AND e.academic_year_id=v_year AND e.active
        AND e.deleted_at IS NULL AND s.deleted_at IS NULL AND s.status::text='active'
        AND lower(s.admission_no::text)=lower(btrim(v_item->>'admission_no'));
    IF v_enrollment IS NULL THEN
      v_errors:=v_errors||jsonb_build_array(jsonb_build_object('row',v_row_number,'error','Learner is not enrolled in this class'));
      CONTINUE;
    END IF;
    IF v_enrollment=ANY(v_seen) THEN
      v_errors:=v_errors||jsonb_build_array(jsonb_build_object('row',v_row_number,'error','Duplicate learner in uploaded rows'));
      CONTINUE;
    END IF;
    v_seen:=array_append(v_seen,v_enrollment);
    SELECT r.id,r.version,r.status::text INTO v_report,v_version,v_status
      FROM public.student_reports r WHERE r.enrollment_id=v_enrollment AND r.term_id=v_term AND r.deleted_at IS NULL;
    IF v_report IS NOT NULL AND v_status NOT IN ('draft','returned') THEN
      v_errors:=v_errors||jsonb_build_array(jsonb_build_object('row',v_row_number,'error','Learner report is not editable'));
      CONTINUE;
    END IF;
    IF EXISTS(SELECT 1 FROM public.subject_results sr
      WHERE sr.report_id=v_report AND sr.subject_id=v_subject AND sr.scheme_id<>v_scheme) THEN
      v_errors:=v_errors||jsonb_build_array(jsonb_build_object('row',v_row_number,'error','Saved result has a different scheme'));
      CONTINUE;
    END IF;
    v_marks:=v_item->'marks';v_components:='[]'::jsonb;
    FOR v_key,v_value IN SELECT key,value FROM jsonb_each(v_marks) LOOP
      SELECT id,maximum_score INTO v_component,v_max FROM public.assessment_components c
        WHERE c.scheme_id=v_scheme AND lower(c.code::text)=lower(v_key);
      IF v_component IS NULL THEN
        v_errors:=v_errors||jsonb_build_array(jsonb_build_object('row',v_row_number,'error','Unrecognized assessment component: '||left(v_key,30)));
        CONTINUE;
      END IF;
      IF v_value IS NULL OR jsonb_typeof(v_value)='null' THEN CONTINUE; END IF;
      IF jsonb_typeof(v_value)<>'number' THEN
        v_errors:=v_errors||jsonb_build_array(jsonb_build_object('row',v_row_number,'error','Component mark is not numeric: '||left(v_key,30)));
        CONTINUE;
      END IF;
      v_score:=(v_value::text)::numeric;
      IF v_score<0 OR v_score>v_max OR scale(v_score)>2 THEN
        v_errors:=v_errors||jsonb_build_array(jsonb_build_object('row',v_row_number,'error','Mark outside configured maximum: '||left(v_key,30)));
        CONTINUE;
      END IF;
      v_components:=v_components||jsonb_build_array(jsonb_build_object('component_id',v_component,'raw_score',v_score));
    END LOOP;
    IF jsonb_array_length(v_components)=0 THEN
      v_errors:=v_errors||jsonb_build_array(jsonb_build_object('row',v_row_number,'error','No valid marks to import'));
      CONTINUE;
    END IF;
    v_normalized:=v_normalized||jsonb_build_array(jsonb_build_object('enrollment_id',v_enrollment,
      'expected_version',coalesce(v_version,0),'request_id',gen_random_uuid(),
      'components',v_components,'reason','Validated CSV SBA import'));
  END LOOP;
  IF jsonb_array_length(v_errors)>0 THEN
    RETURN jsonb_build_object('valid',false,'errors',v_errors,'row_count',jsonb_array_length(v_rows));
  END IF;
  v_fingerprint:=md5(v_normalized::text||v_tenant::text||v_actor::text||v_term::text||v_class::text||v_subject::text);
  INSERT INTO public.sba_import_previews(tenant_id,actor_id,term_id,class_id,subject_id,scheme_id,normalized_rows,digest)
  VALUES(v_tenant,v_actor,v_term,v_class,v_subject,v_scheme,v_normalized,v_fingerprint)
  RETURNING * INTO v_preview;
  RETURN jsonb_build_object('valid',true,'preview_id',v_preview.id,'digest',v_fingerprint,
    'row_count',jsonb_array_length(v_normalized),'expires_at',v_preview.expires_at,'errors','[]'::jsonb);
END
$body$;
REVOKE ALL ON FUNCTION public.sba_import(text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sba_import(text,jsonb) TO edusentia_worker_runtime;
COMMIT;
