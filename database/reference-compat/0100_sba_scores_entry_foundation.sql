-- 0100: School-gated, canonical SBA Scores Entry foundation.
-- No score policy is applied, no existing student mark is rewritten and no
-- public or browser role receives table access. Supabase remains reference-only.
BEGIN;

CREATE TABLE IF NOT EXISTS public.sba_entry_settings(
  tenant_id uuid PRIMARY KEY,
  enabled boolean NOT NULL DEFAULT false,
  policy_confirmed_by uuid,
  policy_note text NOT NULL DEFAULT '',
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.sba_entry_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sba_entry_settings FROM PUBLIC, edusentia_worker_runtime;

-- Additive, explicitly approved pilot scopes. Never transfer ownership of all school marks.
CREATE TABLE IF NOT EXISTS public.sba_entry_scopes(
 tenant_id uuid NOT NULL,
 term_id uuid NOT NULL REFERENCES public.terms(id),
 class_id uuid NOT NULL REFERENCES public.classes(id),
 subject_id uuid NOT NULL REFERENCES public.subjects(id),
 scheme_id uuid NOT NULL REFERENCES public.assessment_schemes(id),
 component_signature text NOT NULL CHECK(component_signature ~ '^[0-9a-f]{32}
 approved_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,term_id,class_id,subject_id)
);
ALTER TABLE public.sba_entry_scopes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sba_entry_scopes FROM PUBLIC, edusentia_worker_runtime;


CREATE TABLE IF NOT EXISTS public.sba_score_submissions(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  term_id uuid NOT NULL REFERENCES public.terms(id),
  class_id uuid NOT NULL REFERENCES public.classes(id),
  subject_id uuid NOT NULL REFERENCES public.subjects(id),
  scheme_id uuid NOT NULL REFERENCES public.assessment_schemes(id),
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','submitted','changes_requested','approved')),
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  submitted_by uuid,
  submitted_at timestamptz,
  reviewed_by uuid,
  reviewed_at timestamptz,
  review_note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(tenant_id,term_id,class_id,subject_id)
);
ALTER TABLE public.sba_score_submissions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sba_score_submissions FROM PUBLIC, edusentia_worker_runtime;
CREATE INDEX IF NOT EXISTS sba_score_submissions_pending_idx
  ON public.sba_score_submissions(tenant_id,status,term_id,updated_at DESC);

-- A retry with the same UUID returns its original result, never double-writes.
CREATE TABLE IF NOT EXISTS public.sba_score_write_receipts(
  tenant_id uuid NOT NULL,
  actor_id uuid NOT NULL,
  request_id uuid NOT NULL,
  request_hash text NOT NULL,
  response jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,actor_id,request_id)
);
ALTER TABLE public.sba_score_write_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sba_score_write_receipts FROM PUBLIC, edusentia_worker_runtime;

CREATE OR REPLACE FUNCTION public.sba_workspace(p_action text,p_payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public','app','auth','pg_catalog'
AS $sba$
DECLARE
  v_tenant uuid := app.current_tenant_id();
  v_actor uuid := auth.uid();
  v_role text := coalesce(public.current_app_role()::text,'');
  v_leader boolean;
  v_enabled boolean := false;
  v_year uuid;
  v_term uuid;
  v_class uuid;
  v_subject uuid;
  v_enrollment uuid;
  v_scheme uuid;
  v_scheme_existing uuid;
  v_approved_scheme uuid;
  v_signature text;
  v_conflicts integer;
  v_scope_term uuid;
  v_scope_class uuid;
  v_scope_subject uuid;
  v_scope_year uuid;
  v_report uuid;
  v_result uuid;
  v_version integer;
  v_expected integer;
  v_status text;
  v_components jsonb;
  v_component jsonb;
  v_component_id uuid;
  v_maximum numeric;
  v_score numeric;
  v_seen uuid[] := array[]::uuid[];
  v_row jsonb;
  v_rows jsonb;
  v_sub public.sba_score_submissions%rowtype;
  v_receipt public.sba_score_write_receipts%rowtype;
  v_request uuid;
  v_fingerprint text;
  v_reason text;
  v_decision text;
  v_total integer;
  v_incomplete integer;
BEGIN
  IF v_tenant IS NULL OR v_actor IS NULL OR
     v_role NOT IN ('system_admin','principal','class_teacher','subject_teacher') OR
     NOT EXISTS(SELECT 1 FROM app.tenants WHERE id=v_tenant) THEN
    RAISE EXCEPTION 'School access is required' USING errcode='42501';
  END IF;
  IF p_payload IS NULL OR jsonb_typeof(p_payload)<>'object' THEN
    RAISE EXCEPTION 'Expected an object' USING errcode='22023';
  END IF;
  v_leader := v_role IN ('principal','system_admin');
  SELECT enabled INTO v_enabled FROM public.sba_entry_settings WHERE tenant_id=v_tenant;
  v_enabled:=coalesce(v_enabled,false);

  IF p_action='context' THEN
    RETURN jsonb_build_object(
      'enabled',v_enabled,
      'can_configure',v_role='system_admin',
      'role',v_role,
      'academic_years',coalesce((SELECT jsonb_agg(jsonb_build_object('id',y.id,'name',y.name,'is_active',y.is_active) ORDER BY y.start_date DESC)
        FROM public.academic_years y WHERE y.deleted_at IS NULL),'[]'::jsonb),
      'terms',coalesce((SELECT jsonb_agg(jsonb_build_object('id',t.id,'academic_year_id',t.academic_year_id,'name',t.name,'is_active',t.is_active) ORDER BY t.start_date DESC)
        FROM public.terms t WHERE t.deleted_at IS NULL),'[]'::jsonb),
      'scopes',CASE WHEN v_enabled THEN coalesce((SELECT jsonb_agg(jsonb_build_object(
         'term_id',sc.term_id,'class_id',sc.class_id,'subject_id',sc.subject_id,'scheme_id',sc.scheme_id))
         FROM public.sba_entry_scopes sc WHERE sc.tenant_id=v_tenant
         AND (v_leader OR public.can_score_class_subject_scope(sc.class_id,sc.subject_id,sc.term_id))
       ),'[]'::jsonb) ELSE '[]'::jsonb END,
      'assignments',CASE WHEN v_enabled OR v_role='system_admin' THEN coalesce((SELECT jsonb_agg(q.data ORDER BY q.class_name,q.subject_name)
        FROM (SELECT c.name::text class_name,s.name::text subject_name,
           jsonb_build_object('class_id',c.id,'class_name',c.name,'subject_id',s.id,'subject_name',s.name) data
          FROM public.class_subjects cs
          JOIN public.classes c ON c.id=cs.class_id
          JOIN public.subjects s ON s.id=cs.subject_id
          WHERE cs.active AND c.active AND c.deleted_at IS NULL AND s.active AND s.deleted_at IS NULL
            AND (v_leader OR EXISTS(
               SELECT 1 FROM public.sba_entry_scopes sc
               WHERE sc.tenant_id=v_tenant AND sc.class_id=c.id AND sc.subject_id=s.id
                 AND public.can_score_class_subject_scope(sc.class_id,sc.subject_id,sc.term_id)))
             AND (v_role='system_admin' OR EXISTS(
               SELECT 1 FROM public.sba_entry_scopes sc
               WHERE sc.tenant_id=v_tenant AND sc.class_id=c.id AND sc.subject_id=s.id))
        ) q),'[]'::jsonb) ELSE '[]'::jsonb END
    );
  END IF;

  IF p_action='configure' THEN
    IF v_role<>'system_admin' THEN RAISE EXCEPTION 'School administrator required' USING errcode='42501'; END IF;
    PERFORM public.require_sensitive_access();
    IF jsonb_typeof(p_payload->'enabled')<>'boolean' THEN
      RAISE EXCEPTION 'Choose whether SBA Entry is enabled' USING errcode='22023';
    END IF;
    IF p_payload->>'enabled'='true' AND length(btrim(coalesce(p_payload->>'policy_note','')))<15 THEN
      RAISE EXCEPTION 'Record the approved assessment policy and class scope before enabling' USING errcode='22023';
    END IF;
    IF p_payload->>'enabled'='true' THEN
      v_scope_term:=public.safe_uuid(p_payload->>'term_id');
      v_scope_class:=public.safe_uuid(p_payload->>'class_id');
      v_scope_subject:=public.safe_uuid(p_payload->>'subject_id');
      v_approved_scheme:=public.safe_uuid(p_payload->>'expected_scheme_id');
      IF v_scope_term IS NULL OR v_scope_class IS NULL OR v_scope_subject IS NULL
         OR v_approved_scheme IS NULL THEN
        RAISE EXCEPTION 'Select a pilot term, class, subject and reviewed assessment scheme'
          USING errcode='22023';
      END IF;
      SELECT academic_year_id INTO v_scope_year FROM public.terms
        WHERE id=v_scope_term AND deleted_at IS NULL;
      IF v_scope_year IS NULL OR NOT EXISTS(
        SELECT 1 FROM public.class_subjects cs JOIN public.classes c ON c.id=cs.class_id
        JOIN public.subjects sb ON sb.id=cs.subject_id
        WHERE cs.class_id=v_scope_class AND cs.subject_id=v_scope_subject AND cs.active
          AND c.active AND c.deleted_at IS NULL AND sb.active AND sb.deleted_at IS NULL
      ) THEN
        RAISE EXCEPTION 'Pilot assignment or term is unavailable' USING errcode='22023';
      END IF;
      v_scheme:=public.resolve_assessment_scheme(v_scope_class,v_scope_subject,v_scope_year,v_scope_term);
      SELECT md5(coalesce(jsonb_agg(
        jsonb_build_array(c.id,c.code::text,c.maximum_score,c.weight,c.required)
        ORDER BY c.display_order,c.id)::text,'[]')) INTO v_signature
      FROM public.assessment_components c WHERE c.scheme_id=v_scheme;
      IF v_scheme IS NULL OR v_scheme<>v_approved_scheme
        OR v_signature IS DISTINCT FROM p_payload->>'expected_signature'
        OR (SELECT count(*) FROM public.assessment_components WHERE scheme_id=v_scheme)<2
        OR abs((SELECT coalesce(sum(weight),0) FROM public.assessment_components WHERE scheme_id=v_scheme)-100)>0.01 THEN
        RAISE EXCEPTION 'The approved assessment scheme has changed or is incomplete. Review again.'
          USING errcode='40001';
      END IF;
      SELECT count(*)::integer INTO v_conflicts
      FROM public.enrollments e
      JOIN public.student_reports r ON r.enrollment_id=e.id AND r.term_id=v_scope_term AND r.deleted_at IS NULL
      JOIN public.subject_results sr ON sr.report_id=r.id AND sr.subject_id=v_scope_subject
      WHERE e.class_id=v_scope_class AND e.academic_year_id=v_scope_year
        AND sr.scheme_id<>v_scheme;
      IF v_conflicts>0 THEN
        RAISE EXCEPTION 'The pilot contains % existing results under another scheme. Historical marks are unchanged.',v_conflicts
          USING errcode='55000';
      END IF;
      INSERT INTO public.sba_entry_scopes(
        tenant_id,term_id,class_id,subject_id,scheme_id,component_signature,approved_by)
      VALUES(v_tenant,v_scope_term,v_scope_class,v_scope_subject,v_scheme,v_signature,v_actor)
      ON CONFLICT(tenant_id,term_id,class_id,subject_id) DO UPDATE SET
        scheme_id=EXCLUDED.scheme_id,component_signature=EXCLUDED.component_signature,
        approved_by=EXCLUDED.approved_by,approved_at=now();
    END IF;
    INSERT INTO public.sba_entry_settings(tenant_id,enabled,policy_confirmed_by,policy_note,updated_by,updated_at)
    VALUES(v_tenant,(p_payload->>'enabled')::boolean,
      CASE WHEN p_payload->>'enabled'='true' THEN v_actor ELSE NULL END,
      left(btrim(coalesce(p_payload->>'policy_note','')),600),v_actor,now())
    ON CONFLICT(tenant_id) DO UPDATE SET
      enabled=EXCLUDED.enabled,policy_confirmed_by=EXCLUDED.policy_confirmed_by,
      policy_note=EXCLUDED.policy_note,updated_by=EXCLUDED.updated_by,updated_at=now();
    RETURN jsonb_build_object('enabled',(p_payload->>'enabled')::boolean,
      'scope',CASE WHEN p_payload->>'enabled'='true' THEN
          jsonb_build_object('term_id',v_scope_term,'class_id',v_scope_class,
                             'subject_id',v_scope_subject,'scheme_id',v_approved_scheme)
          ELSE NULL END);
  END IF;

  IF p_action NOT IN ('preview_scope','roster','save','submit','review') THEN
    RAISE EXCEPTION 'Unknown SBA workspace action' USING errcode='22023';
  END IF;
  IF p_action='preview_scope' AND v_role<>'system_admin' THEN
    RAISE EXCEPTION 'Only the School System Administrator may preview pilot activation'
      USING errcode='42501';
  END IF;
  IF NOT v_enabled AND p_action<>'preview_scope' THEN
    RAISE EXCEPTION 'SBA Scores Entry is not enabled for this school' USING errcode='42501';
  END IF;
  v_term:=public.safe_uuid(p_payload->>'term_id');
  v_class:=public.safe_uuid(p_payload->>'class_id');
  v_subject:=public.safe_uuid(p_payload->>'subject_id');
  IF v_term IS NULL OR v_class IS NULL OR v_subject IS NULL THEN
    RAISE EXCEPTION 'Choose a valid term, class and subject' USING errcode='22023';
  END IF;
  SELECT t.academic_year_id INTO v_year FROM public.terms t
    WHERE t.id=v_term AND t.deleted_at IS NULL;
  IF v_year IS NULL
    OR NOT EXISTS(SELECT 1 FROM public.class_subjects cs JOIN public.classes c ON c.id=cs.class_id
      JOIN public.subjects s ON s.id=cs.subject_id
      WHERE cs.class_id=v_class AND cs.subject_id=v_subject AND cs.active
      AND c.active AND c.deleted_at IS NULL AND s.active AND s.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'Selected academic scope is unavailable' USING errcode='P0002';
  END IF;
  IF NOT v_leader AND NOT public.can_score_class_subject_scope(v_class,v_subject,v_term) THEN
    RAISE EXCEPTION 'This class and subject are not assigned to you' USING errcode='42501';
  END IF;
  v_scheme:=public.resolve_assessment_scheme(v_class,v_subject,v_year,v_term);
  IF v_scheme IS NULL THEN RAISE EXCEPTION 'An active assessment scheme is required' USING errcode='22023'; END IF;
  IF abs((SELECT coalesce(sum(c.weight),0) FROM public.assessment_components c WHERE c.scheme_id=v_scheme)-100)>0.01 THEN
    RAISE EXCEPTION 'Assessment component weights must total 100' USING errcode='22023';
  END IF;
  SELECT md5(coalesce(jsonb_agg(
      jsonb_build_array(c.id,c.code::text,c.maximum_score,c.weight,c.required)
      ORDER BY c.display_order,c.id)::text,'[]')) INTO v_signature
  FROM public.assessment_components c WHERE c.scheme_id=v_scheme;

  IF p_action='preview_scope' THEN
    RETURN jsonb_build_object(
      'term_id',v_term,'class_id',v_class,'subject_id',v_subject,
      'scheme_id',v_scheme,'component_signature',v_signature,
      'scheme_name',(SELECT name FROM public.assessment_schemes WHERE id=v_scheme),
      'components',coalesce((SELECT jsonb_agg(jsonb_build_object(
         'name',name,'code',code,'maximum_score',maximum_score,
         'weight',weight,'required',required) ORDER BY display_order)
         FROM public.assessment_components WHERE scheme_id=v_scheme),'[]'::jsonb),
      'enrolled_learners',(SELECT count(*) FROM public.enrollments e
         JOIN public.students st ON st.id=e.student_id WHERE
         e.class_id=v_class AND e.academic_year_id=v_year AND e.active AND e.deleted_at IS NULL
         AND st.deleted_at IS NULL AND st.status::text='active'),
      'conflicting_results',(SELECT count(*) FROM public.enrollments e
         JOIN public.student_reports r ON r.enrollment_id=e.id AND r.term_id=v_term AND r.deleted_at IS NULL
         JOIN public.subject_results sr ON sr.report_id=r.id AND sr.subject_id=v_subject
         WHERE e.class_id=v_class AND e.academic_year_id=v_year AND sr.scheme_id<>v_scheme)
    );
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.sba_entry_scopes sc
    WHERE sc.tenant_id=v_tenant AND sc.term_id=v_term AND sc.class_id=v_class
      AND sc.subject_id=v_subject AND sc.scheme_id=v_scheme
      AND sc.component_signature=v_signature) THEN
    RAISE EXCEPTION 'This term, class and subject have not been approved for SBA pilot entry'
      USING errcode='42501';
  END IF;

  IF p_action='roster' THEN
    RETURN jsonb_build_object(
      'enabled',true,'class_id',v_class,'subject_id',v_subject,'term_id',v_term,'scheme_id',v_scheme,
      'scheme', (SELECT jsonb_build_object('id',s.id,'name',s.name)
                  FROM public.assessment_schemes s WHERE s.id=v_scheme),
      'components',coalesce((SELECT jsonb_agg(jsonb_build_object(
          'id',c.id,'code',c.code,'name',c.name,'maximum_score',c.maximum_score,
          'weight',c.weight,'required',c.required) ORDER BY c.display_order,c.name)
          FROM public.assessment_components c WHERE c.scheme_id=v_scheme),'[]'::jsonb),
      'writable',public.can_score_class_subject_for_term(v_class,v_subject,v_term) AND v_role IN ('class_teacher','subject_teacher'),
      'submission', (SELECT jsonb_build_object('status',su.status,'version',su.version,'review_note',su.review_note,
                  'submitted_at',su.submitted_at,'reviewed_at',su.reviewed_at)
                      FROM public.sba_score_submissions su
                      WHERE su.tenant_id=v_tenant AND su.term_id=v_term AND su.class_id=v_class AND su.subject_id=v_subject),
      'rows',coalesce((SELECT jsonb_agg(q.item ORDER BY q.sort_name,q.enrollment_id)
        FROM (SELECT e.id enrollment_id,s.last_name sort_name,
          jsonb_build_object('enrollment_id',e.id,'student_name',concat_ws(' ',s.first_name,nullif(s.middle_name,''),s.last_name),
            'admission_no',s.admission_no,'report_id',r.id,'report_version',coalesce(r.version,0),
            'report_status',coalesce(r.status::text,'draft'),'scheme_id',sr.scheme_id,
            'raw_scores',coalesce((SELECT jsonb_object_agg(sc.component_id::text,sc.raw_score)
               FROM public.assessment_score_entries sc WHERE sc.subject_result_id=sr.id),'{}'::jsonb),
            'total_score',sr.total_score,'grade',sr.grade,'remark',sr.remark,
            'complete',(SELECT count(*)=count(se.id) FROM public.assessment_components ac
                 LEFT JOIN public.assessment_score_entries se ON se.component_id=ac.id AND se.subject_result_id=sr.id
                 WHERE ac.scheme_id=v_scheme AND ac.required),
            'scheme_conflict',(sr.scheme_id IS NOT NULL AND sr.scheme_id<>v_scheme)
          ) item
          FROM public.enrollments e JOIN public.students s ON s.id=e.student_id
          LEFT JOIN public.student_reports r ON r.enrollment_id=e.id AND r.term_id=v_term AND r.deleted_at IS NULL
          LEFT JOIN public.subject_results sr ON sr.report_id=r.id AND sr.subject_id=v_subject
          WHERE e.academic_year_id=v_year AND e.class_id=v_class AND e.active AND e.deleted_at IS NULL
            AND s.deleted_at IS NULL AND s.status::text='active'
          ORDER BY s.last_name,s.first_name,e.id LIMIT 300
        ) q),'[]'::jsonb)
    );
  END IF;

  IF p_action='save' THEN
    IF v_role NOT IN ('class_teacher','subject_teacher') OR
       NOT public.can_score_class_subject_for_term(v_class,v_subject,v_term) THEN
      RAISE EXCEPTION 'Score entry is not permitted for this teacher or term' USING errcode='42501';
    END IF;
    IF NOT public.license_write_allowed() THEN RAISE EXCEPTION 'School licence is read-only' USING errcode='42501'; END IF;
    SELECT * INTO v_sub FROM public.sba_score_submissions
      WHERE tenant_id=v_tenant AND term_id=v_term AND class_id=v_class AND subject_id=v_subject FOR UPDATE;
    IF FOUND AND v_sub.status NOT IN ('draft','changes_requested') THEN
      RAISE EXCEPTION 'Submitted or approved SBA scores cannot be edited' USING errcode='55000';
    END IF;
    v_enrollment:=public.safe_uuid(p_payload->>'enrollment_id');
    v_request:=public.safe_uuid(p_payload->>'request_id');
    IF v_enrollment IS NULL OR v_request IS NULL OR
       coalesce(p_payload->>'expected_version','') !~ '^[0-9]{1,8}$' THEN
      RAISE EXCEPTION 'A student, expected version and request ID are required' USING errcode='22023';
    END IF;
    v_expected:=(p_payload->>'expected_version')::integer;
    v_components:=p_payload->'components';
    IF jsonb_typeof(v_components)<>'array' OR jsonb_array_length(v_components) NOT BETWEEN 1 AND 20 THEN
      RAISE EXCEPTION 'Select one or more component marks to save' USING errcode='22023';
    END IF;
    v_reason:=left(btrim(coalesce(p_payload->>'reason','SBA score entry')),250);
    v_fingerprint:=md5((p_payload-'request_id')::text);
    PERFORM pg_advisory_xact_lock(hashtext(v_actor::text),hashtext(v_request::text));
    SELECT * INTO v_receipt FROM public.sba_score_write_receipts
      WHERE tenant_id=v_tenant AND actor_id=v_actor AND request_id=v_request;
    IF FOUND THEN
      IF v_receipt.request_hash<>v_fingerprint THEN
        RAISE EXCEPTION 'The retry identifier was already used for a different update' USING errcode='40001';
      END IF;
      RETURN v_receipt.response;
    END IF;
    IF NOT EXISTS(SELECT 1 FROM public.enrollments e
      JOIN public.students s ON s.id=e.student_id
      WHERE e.id=v_enrollment AND e.class_id=v_class AND e.academic_year_id=v_year
      AND e.deleted_at IS NULL AND e.active AND s.deleted_at IS NULL AND s.status::text='active') THEN
      RAISE EXCEPTION 'Learner is not enrolled in this class and academic year' USING errcode='P0002';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtext(v_enrollment::text),hashtext(v_term::text));
    SELECT r.id,r.version,r.status::text INTO v_report,v_version,v_status FROM public.student_reports r
      WHERE r.enrollment_id=v_enrollment AND r.term_id=v_term AND r.deleted_at IS NULL FOR UPDATE;
    IF v_report IS NULL THEN
      IF v_expected<>0 OR NOT public.can_create_report_for_class_term(v_class,v_term) THEN
        RAISE EXCEPTION 'A new draft report cannot be created for this learner' USING errcode='40001';
      END IF;
      -- Existing certified creation path preserves report numbering and revision behavior.
      PERFORM public.save_report_card(jsonb_build_object('enrollment_id',v_enrollment,'term_id',v_term,
         'fields','{}'::jsonb,'subjects','[]'::jsonb,'reason','SBA draft report initialization'),NULL);
      SELECT r.id,r.version,r.status::text INTO v_report,v_version,v_status
        FROM public.student_reports r WHERE r.enrollment_id=v_enrollment AND r.term_id=v_term AND r.deleted_at IS NULL FOR UPDATE;
    ELSIF v_version<>v_expected THEN
      RAISE EXCEPTION 'This report changed in another session. Refresh before saving.' USING errcode='40001';
    END IF;
    IF v_report IS NULL OR v_status NOT IN ('draft','returned') OR NOT public.can_score_subject(v_report,v_subject) THEN
      RAISE EXCEPTION 'This report is not editable by the assigned teacher' USING errcode='42501';
    END IF;
    SELECT sr.id,sr.scheme_id INTO v_result,v_scheme_existing
      FROM public.subject_results sr WHERE sr.report_id=v_report AND sr.subject_id=v_subject FOR UPDATE;
    IF v_result IS NOT NULL AND v_scheme_existing IS DISTINCT FROM v_scheme THEN
      RAISE EXCEPTION 'The saved result uses a different assessment scheme. Resolve its historical scope first.' USING errcode='55000';
    END IF;
    IF v_result IS NULL THEN
      INSERT INTO public.subject_results(report_id,subject_id,scheme_id,teacher_initials,created_by)
      VALUES(v_report,v_subject,v_scheme,'',v_actor)
      ON CONFLICT(report_id,subject_id) DO NOTHING;
      SELECT sr.id,sr.scheme_id INTO v_result,v_scheme_existing
        FROM public.subject_results sr WHERE sr.report_id=v_report AND sr.subject_id=v_subject FOR UPDATE;
      IF v_scheme_existing IS DISTINCT FROM v_scheme THEN
        RAISE EXCEPTION 'Another session selected a different scheme' USING errcode='40001';
      END IF;
    END IF;
    PERFORM set_config('app.report_write','on',true);
    PERFORM set_config('app.sba_canonical_write','on',true);
    PERFORM set_config('app.change_reason',coalesce(nullif(v_reason,''),'SBA scores entry'),true);
    FOR v_component IN SELECT value FROM jsonb_array_elements(v_components) LOOP
      IF jsonb_typeof(v_component)<>'object' OR
         jsonb_typeof(v_component->'raw_score')<>'number' THEN
        RAISE EXCEPTION 'Scores must be explicit numeric values; missing is not zero' USING errcode='22023';
      END IF;
      v_component_id:=public.safe_uuid(v_component->>'component_id');
      IF v_component_id IS NULL OR v_component_id=ANY(v_seen) THEN
        RAISE EXCEPTION 'Component IDs must be valid and unique' USING errcode='22023';
      END IF;
      v_seen:=array_append(v_seen,v_component_id);
      SELECT c.maximum_score INTO v_maximum FROM public.assessment_components c
        WHERE c.id=v_component_id AND c.scheme_id=v_scheme;
      IF v_maximum IS NULL THEN RAISE EXCEPTION 'Component is not in this scheme' USING errcode='22023'; END IF;
      v_score:=(v_component->>'raw_score')::numeric;
      IF v_score<0 OR v_score>v_maximum OR scale(v_score)>2 THEN
        RAISE EXCEPTION 'Score is outside the permitted range or precision' USING errcode='22023';
      END IF;
      INSERT INTO public.assessment_score_entries(subject_result_id,component_id,raw_score,created_by)
      VALUES(v_result,v_component_id,v_score,v_actor)
      ON CONFLICT(subject_result_id,component_id)
        DO UPDATE SET raw_score=EXCLUDED.raw_score,updated_at=now();
    END LOOP;
    UPDATE public.student_reports SET version=version+1,updated_at=now()
      WHERE id=v_report RETURNING version INTO v_version;
    INSERT INTO public.report_revisions(report_id,version,snapshot,reason,actor_id)
      VALUES(v_report,v_version,public.build_report_snapshot(v_report),'SBA component update: '||v_reason,v_actor)
      ON CONFLICT(report_id,version) DO NOTHING;
    SELECT jsonb_build_object('saved',true,'report_id',v_report,'report_version',v_version,
      'result_id',sr.id,'total_score',sr.total_score,'grade',sr.grade)
      INTO v_row FROM public.subject_results sr WHERE sr.id=v_result;
    INSERT INTO public.sba_score_write_receipts(tenant_id,actor_id,request_id,request_hash,response)
      VALUES(v_tenant,v_actor,v_request,v_fingerprint,v_row);
    -- Do not leak the elevated canonical-write marker to another statement in
    -- a batch/transaction or in any stored procedure called later.
    PERFORM set_config('app.sba_canonical_write','off',true);
    RETURN v_row;
  END IF;

  IF p_action='submit' THEN
    IF v_role NOT IN ('class_teacher','subject_teacher') OR
       NOT public.can_score_class_subject_for_term(v_class,v_subject,v_term) OR
       NOT public.license_write_allowed() THEN
      RAISE EXCEPTION 'You cannot submit this assessment scope' USING errcode='42501';
    END IF;
    SELECT * INTO v_sub FROM public.sba_score_submissions
      WHERE tenant_id=v_tenant AND term_id=v_term AND class_id=v_class AND subject_id=v_subject FOR UPDATE;
    IF FOUND AND v_sub.status NOT IN ('draft','changes_requested') THEN
      RAISE EXCEPTION 'Submission already completed or awaiting review' USING errcode='55000';
    END IF;
    SELECT count(*)::int INTO v_total FROM public.enrollments e JOIN public.students s ON s.id=e.student_id
      WHERE e.class_id=v_class AND e.academic_year_id=v_year AND e.active
        AND e.deleted_at IS NULL AND s.deleted_at IS NULL AND s.status::text='active';
    IF v_total<1 OR v_total>300 THEN RAISE EXCEPTION 'Expected an eligible class roster' USING errcode='22023'; END IF;
    SELECT count(*)::int INTO v_incomplete FROM public.enrollments e JOIN public.students s ON s.id=e.student_id
      LEFT JOIN public.student_reports r ON r.enrollment_id=e.id AND r.term_id=v_term AND r.deleted_at IS NULL
      LEFT JOIN public.subject_results sr ON sr.report_id=r.id AND sr.subject_id=v_subject AND sr.scheme_id=v_scheme
      WHERE e.class_id=v_class AND e.academic_year_id=v_year AND e.active
        AND e.deleted_at IS NULL AND s.deleted_at IS NULL AND s.status::text='active'
        AND (r.id IS NULL OR r.status::text NOT IN ('draft','returned') OR sr.id IS NULL OR
           EXISTS(SELECT 1 FROM public.assessment_components ac
             LEFT JOIN public.assessment_score_entries se ON se.component_id=ac.id AND se.subject_result_id=sr.id
             WHERE ac.scheme_id=v_scheme AND ac.required AND se.id IS NULL));
    IF v_incomplete>0 THEN
      RAISE EXCEPTION '% learners have missing assessment components or locked reports',v_incomplete USING errcode='22023';
    END IF;
    INSERT INTO public.sba_score_submissions(tenant_id,term_id,class_id,subject_id,scheme_id,status,submitted_by,submitted_at)
      VALUES(v_tenant,v_term,v_class,v_subject,v_scheme,'submitted',v_actor,now())
    ON CONFLICT(tenant_id,term_id,class_id,subject_id) DO UPDATE SET
      status='submitted',version=public.sba_score_submissions.version+1,scheme_id=EXCLUDED.scheme_id,
      submitted_by=v_actor,submitted_at=now(),review_note='',updated_at=now();
    RETURN jsonb_build_object('submitted',true,'students',v_total);
  END IF;

  IF p_action='review' THEN
    IF NOT v_leader THEN RAISE EXCEPTION 'Only school leadership may review submitted scores' USING errcode='42501'; END IF;
    v_decision:=coalesce(p_payload->>'decision','');
    IF v_decision NOT IN ('approved','changes_requested') THEN
      RAISE EXCEPTION 'Choose approve or request changes' USING errcode='22023';
    END IF;
    IF coalesce(p_payload->>'expected_version','') !~ '^[1-9][0-9]{0,7}$' THEN
      RAISE EXCEPTION 'Review version is required' USING errcode='22023';
    END IF;
    v_expected:=(p_payload->>'expected_version')::integer;
    SELECT * INTO v_sub FROM public.sba_score_submissions
      WHERE tenant_id=v_tenant AND term_id=v_term AND class_id=v_class AND subject_id=v_subject FOR UPDATE;
    IF NOT FOUND OR v_sub.status<>'submitted' OR v_sub.version<>v_expected THEN
      RAISE EXCEPTION 'Submission was modified. Refresh before reviewing' USING errcode='40001';
    END IF;
    UPDATE public.sba_score_submissions SET status=v_decision,version=version+1,
      reviewed_by=v_actor,reviewed_at=now(),review_note=left(btrim(coalesce(p_payload->>'review_note','')),600),updated_at=now()
      WHERE id=v_sub.id;
    RETURN jsonb_build_object('reviewed',true,'status',v_decision,'version',v_expected+1);
  END IF;
  RAISE EXCEPTION 'Unrecognized SBA workspace action' USING errcode='22023';
END
$sba$;
-- Guard the canonical mark rows even when an older Report Card path is used.
-- A submitted or approved SBA batch is locked across *all* score writers.
CREATE OR REPLACE FUNCTION public.sba_protect_submitted_components()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public','app','pg_catalog'
AS $guard$
DECLARE
  v_result uuid;
BEGIN
  IF TG_OP='UPDATE' AND (
      new.subject_result_id IS DISTINCT FROM old.subject_result_id
      OR new.component_id IS DISTINCT FROM old.component_id) THEN
    RAISE EXCEPTION 'Reassigning an existing SBA score component is prohibited'
      USING errcode='42501';
  END IF;
  v_result:=CASE WHEN TG_OP='DELETE' THEN old.subject_result_id ELSE new.subject_result_id END;
  -- When SBA is enabled, the legacy full report-save method must not replace
  -- canonical component marks. This guard applies even to draft scores.
  IF EXISTS (
    SELECT 1 FROM public.sba_entry_settings cfg
    JOIN public.subject_results sr ON sr.id=v_result
    JOIN public.student_reports r ON r.id=sr.report_id
    JOIN public.enrollments e ON e.id=r.enrollment_id
    JOIN public.sba_entry_scopes sc ON sc.tenant_id=cfg.tenant_id
      AND sc.term_id=r.term_id AND sc.class_id=e.class_id AND sc.subject_id=sr.subject_id
    WHERE cfg.tenant_id=app.current_tenant_id() AND cfg.enabled
  )
    AND coalesce(current_setting('app.sba_canonical_write',true),'')<>'on' THEN
    RAISE EXCEPTION 'Enter subject assessment marks through SBA Scores Entry'
      USING errcode='42501';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.subject_results sr
    JOIN public.student_reports r ON r.id=sr.report_id
    JOIN public.enrollments e ON e.id=r.enrollment_id
    JOIN public.sba_score_submissions sub ON sub.term_id=r.term_id
      AND sub.class_id=e.class_id AND sub.subject_id=sr.subject_id
      AND sub.tenant_id=app.current_tenant_id() AND sub.status IN ('submitted','approved')
    WHERE sr.id=v_result
  ) THEN
    RAISE EXCEPTION 'These SBA scores have been submitted and cannot be modified until returned'
      USING errcode='55000';
  END IF;
  RETURN CASE WHEN TG_OP='DELETE' THEN old ELSE new END;
END
$guard$;
DROP TRIGGER IF EXISTS sba_protect_submitted_components ON public.assessment_score_entries;
CREATE TRIGGER sba_protect_submitted_components
  BEFORE INSERT OR UPDATE OR DELETE ON public.assessment_score_entries
  FOR EACH ROW EXECUTE FUNCTION public.sba_protect_submitted_components();
REVOKE ALL ON FUNCTION public.sba_protect_submitted_components() FROM PUBLIC;

-- The report save RPC may otherwise swap the scheme in a subject result while
-- retaining component IDs. Reject that for a submitted or approved SBA batch.
CREATE OR REPLACE FUNCTION public.sba_protect_submitted_scheme()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public','app','pg_catalog'
AS $guard$
BEGIN
  IF TG_OP='UPDATE' AND (
       new.report_id IS DISTINCT FROM old.report_id OR
       new.subject_id IS DISTINCT FROM old.subject_id) THEN
    RAISE EXCEPTION 'An existing subject result cannot be reassigned to another report or subject'
      USING errcode='42501';
  END IF;
  IF (TG_OP='DELETE' OR (TG_OP='UPDATE' AND new.scheme_id IS DISTINCT FROM old.scheme_id))
    AND EXISTS(
      SELECT 1 FROM public.sba_entry_settings cfg
      JOIN public.student_reports r ON r.id=old.report_id
      JOIN public.enrollments e ON e.id=r.enrollment_id
      JOIN public.sba_entry_scopes sc ON sc.tenant_id=cfg.tenant_id
        AND sc.term_id=r.term_id AND sc.class_id=e.class_id AND sc.subject_id=old.subject_id
      WHERE cfg.tenant_id=app.current_tenant_id() AND cfg.enabled
    )
    AND coalesce(current_setting('app.sba_canonical_write',true),'')<>'on' THEN
    RAISE EXCEPTION 'Edit assessment schemes through the controlled SBA workflow'
      USING errcode='42501';
  END IF;
  IF (TG_OP='DELETE' OR (TG_OP='UPDATE' AND new.scheme_id IS DISTINCT FROM old.scheme_id))
    AND EXISTS(
      SELECT 1 FROM public.student_reports r
      JOIN public.enrollments e ON e.id=r.enrollment_id
      JOIN public.sba_score_submissions sub ON sub.term_id=r.term_id AND sub.class_id=e.class_id
       AND sub.subject_id=old.subject_id AND sub.tenant_id=app.current_tenant_id()
       AND sub.status IN ('submitted','approved')
      WHERE r.id=old.report_id
    ) THEN
    RAISE EXCEPTION 'Submitted SBA subject schemes cannot be replaced'
      USING errcode='55000';
  END IF;
  RETURN CASE WHEN TG_OP='DELETE' THEN old ELSE new END;
END
$guard$;
DROP TRIGGER IF EXISTS sba_protect_submitted_scheme ON public.subject_results;
CREATE TRIGGER sba_protect_submitted_scheme
  BEFORE UPDATE OR DELETE ON public.subject_results
  FOR EACH ROW EXECUTE FUNCTION public.sba_protect_submitted_scheme();
REVOKE ALL ON FUNCTION public.sba_protect_submitted_scheme() FROM PUBLIC;

REVOKE ALL ON FUNCTION public.sba_workspace(text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sba_workspace(text,jsonb) TO edusentia_worker_runtime;
COMMIT;
),
 approved_by uuid NOT NULL,
 approved_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,term_id,class_id,subject_id)
);
ALTER TABLE public.sba_entry_scopes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sba_entry_scopes FROM PUBLIC, edusentia_worker_runtime;


CREATE TABLE IF NOT EXISTS public.sba_score_submissions(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  term_id uuid NOT NULL REFERENCES public.terms(id),
  class_id uuid NOT NULL REFERENCES public.classes(id),
  subject_id uuid NOT NULL REFERENCES public.subjects(id),
  scheme_id uuid NOT NULL REFERENCES public.assessment_schemes(id),
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','submitted','changes_requested','approved')),
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  submitted_by uuid,
  submitted_at timestamptz,
  reviewed_by uuid,
  reviewed_at timestamptz,
  review_note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(tenant_id,term_id,class_id,subject_id)
);
ALTER TABLE public.sba_score_submissions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sba_score_submissions FROM PUBLIC, edusentia_worker_runtime;
CREATE INDEX IF NOT EXISTS sba_score_submissions_pending_idx
  ON public.sba_score_submissions(tenant_id,status,term_id,updated_at DESC);

-- A retry with the same UUID returns its original result, never double-writes.
CREATE TABLE IF NOT EXISTS public.sba_score_write_receipts(
  tenant_id uuid NOT NULL,
  actor_id uuid NOT NULL,
  request_id uuid NOT NULL,
  request_hash text NOT NULL,
  response jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,actor_id,request_id)
);
ALTER TABLE public.sba_score_write_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sba_score_write_receipts FROM PUBLIC, edusentia_worker_runtime;

CREATE OR REPLACE FUNCTION public.sba_workspace(p_action text,p_payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public','app','auth','pg_catalog'
AS $sba$
DECLARE
  v_tenant uuid := app.current_tenant_id();
  v_actor uuid := auth.uid();
  v_role text := coalesce(public.current_app_role()::text,'');
  v_leader boolean;
  v_enabled boolean := false;
  v_year uuid;
  v_term uuid;
  v_class uuid;
  v_subject uuid;
  v_enrollment uuid;
  v_scheme uuid;
  v_scheme_existing uuid;
  v_approved_scheme uuid;
  v_conflicts integer;
  v_scope_term uuid;
  v_scope_class uuid;
  v_scope_subject uuid;
  v_scope_year uuid;
  v_report uuid;
  v_result uuid;
  v_version integer;
  v_expected integer;
  v_status text;
  v_components jsonb;
  v_component jsonb;
  v_component_id uuid;
  v_maximum numeric;
  v_score numeric;
  v_seen uuid[] := array[]::uuid[];
  v_row jsonb;
  v_rows jsonb;
  v_sub public.sba_score_submissions%rowtype;
  v_receipt public.sba_score_write_receipts%rowtype;
  v_request uuid;
  v_fingerprint text;
  v_reason text;
  v_decision text;
  v_total integer;
  v_incomplete integer;
BEGIN
  IF v_tenant IS NULL OR v_actor IS NULL OR
     v_role NOT IN ('system_admin','principal','class_teacher','subject_teacher') OR
     NOT EXISTS(SELECT 1 FROM app.tenants WHERE id=v_tenant) THEN
    RAISE EXCEPTION 'School access is required' USING errcode='42501';
  END IF;
  IF p_payload IS NULL OR jsonb_typeof(p_payload)<>'object' THEN
    RAISE EXCEPTION 'Expected an object' USING errcode='22023';
  END IF;
  v_leader := v_role IN ('principal','system_admin');
  SELECT enabled INTO v_enabled FROM public.sba_entry_settings WHERE tenant_id=v_tenant;
  v_enabled:=coalesce(v_enabled,false);

  IF p_action='context' THEN
    RETURN jsonb_build_object(
      'enabled',v_enabled,
      'can_configure',v_role='system_admin',
      'role',v_role,
      'academic_years',coalesce((SELECT jsonb_agg(jsonb_build_object('id',y.id,'name',y.name,'is_active',y.is_active) ORDER BY y.start_date DESC)
        FROM public.academic_years y WHERE y.deleted_at IS NULL),'[]'::jsonb),
      'terms',coalesce((SELECT jsonb_agg(jsonb_build_object('id',t.id,'academic_year_id',t.academic_year_id,'name',t.name,'is_active',t.is_active) ORDER BY t.start_date DESC)
        FROM public.terms t WHERE t.deleted_at IS NULL),'[]'::jsonb),
      'scopes',CASE WHEN v_enabled THEN coalesce((SELECT jsonb_agg(jsonb_build_object(
         'term_id',sc.term_id,'class_id',sc.class_id,'subject_id',sc.subject_id,'scheme_id',sc.scheme_id))
         FROM public.sba_entry_scopes sc WHERE sc.tenant_id=v_tenant
         AND (v_leader OR public.can_score_class_subject_scope(sc.class_id,sc.subject_id,sc.term_id))
       ),'[]'::jsonb) ELSE '[]'::jsonb END,
      'assignments',CASE WHEN v_enabled OR v_role='system_admin' THEN coalesce((SELECT jsonb_agg(q.data ORDER BY q.class_name,q.subject_name)
        FROM (SELECT c.name::text class_name,s.name::text subject_name,
           jsonb_build_object('class_id',c.id,'class_name',c.name,'subject_id',s.id,'subject_name',s.name) data
          FROM public.class_subjects cs
          JOIN public.classes c ON c.id=cs.class_id
          JOIN public.subjects s ON s.id=cs.subject_id
          WHERE cs.active AND c.active AND c.deleted_at IS NULL AND s.active AND s.deleted_at IS NULL
            AND (v_leader OR EXISTS(
               SELECT 1 FROM public.sba_entry_scopes sc
               WHERE sc.tenant_id=v_tenant AND sc.class_id=c.id AND sc.subject_id=s.id
                 AND public.can_score_class_subject_scope(sc.class_id,sc.subject_id,sc.term_id)))
             AND (v_role='system_admin' OR EXISTS(
               SELECT 1 FROM public.sba_entry_scopes sc
               WHERE sc.tenant_id=v_tenant AND sc.class_id=c.id AND sc.subject_id=s.id))
        ) q),'[]'::jsonb) ELSE '[]'::jsonb END
    );
  END IF;

  IF p_action='configure' THEN
    IF v_role<>'system_admin' THEN RAISE EXCEPTION 'School administrator required' USING errcode='42501'; END IF;
    PERFORM public.require_sensitive_access();
    IF jsonb_typeof(p_payload->'enabled')<>'boolean' THEN
      RAISE EXCEPTION 'Choose whether SBA Entry is enabled' USING errcode='22023';
    END IF;
    IF p_payload->>'enabled'='true' AND length(btrim(coalesce(p_payload->>'policy_note','')))<15 THEN
      RAISE EXCEPTION 'Record the approved assessment policy and class scope before enabling' USING errcode='22023';
    END IF;
    IF p_payload->>'enabled'='true' THEN
      v_scope_term:=public.safe_uuid(p_payload->>'term_id');
      v_scope_class:=public.safe_uuid(p_payload->>'class_id');
      v_scope_subject:=public.safe_uuid(p_payload->>'subject_id');
      v_approved_scheme:=public.safe_uuid(p_payload->>'expected_scheme_id');
      IF v_scope_term IS NULL OR v_scope_class IS NULL OR v_scope_subject IS NULL
         OR v_approved_scheme IS NULL THEN
        RAISE EXCEPTION 'Select a pilot term, class, subject and reviewed assessment scheme'
          USING errcode='22023';
      END IF;
      SELECT academic_year_id INTO v_scope_year FROM public.terms
        WHERE id=v_scope_term AND deleted_at IS NULL;
      IF v_scope_year IS NULL OR NOT EXISTS(
        SELECT 1 FROM public.class_subjects cs JOIN public.classes c ON c.id=cs.class_id
        JOIN public.subjects sb ON sb.id=cs.subject_id
        WHERE cs.class_id=v_scope_class AND cs.subject_id=v_scope_subject AND cs.active
          AND c.active AND c.deleted_at IS NULL AND sb.active AND sb.deleted_at IS NULL
      ) THEN
        RAISE EXCEPTION 'Pilot assignment or term is unavailable' USING errcode='22023';
      END IF;
      v_scheme:=public.resolve_assessment_scheme(v_scope_class,v_scope_subject,v_scope_year,v_scope_term);
      IF v_scheme IS NULL OR v_scheme<>v_approved_scheme
        OR (SELECT count(*) FROM public.assessment_components WHERE scheme_id=v_scheme)<2
        OR abs((SELECT coalesce(sum(weight),0) FROM public.assessment_components WHERE scheme_id=v_scheme)-100)>0.01 THEN
        RAISE EXCEPTION 'The approved assessment scheme has changed or is incomplete. Review again.'
          USING errcode='40001';
      END IF;
      SELECT count(*)::integer INTO v_conflicts
      FROM public.enrollments e
      JOIN public.student_reports r ON r.enrollment_id=e.id AND r.term_id=v_scope_term AND r.deleted_at IS NULL
      JOIN public.subject_results sr ON sr.report_id=r.id AND sr.subject_id=v_scope_subject
      WHERE e.class_id=v_scope_class AND e.academic_year_id=v_scope_year
        AND sr.scheme_id<>v_scheme;
      IF v_conflicts>0 THEN
        RAISE EXCEPTION 'The pilot contains % existing results under another scheme. Historical marks are unchanged.',v_conflicts
          USING errcode='55000';
      END IF;
      INSERT INTO public.sba_entry_scopes(tenant_id,term_id,class_id,subject_id,scheme_id,approved_by)
      VALUES(v_tenant,v_scope_term,v_scope_class,v_scope_subject,v_scheme,v_actor)
      ON CONFLICT(tenant_id,term_id,class_id,subject_id) DO UPDATE SET
        scheme_id=EXCLUDED.scheme_id,approved_by=EXCLUDED.approved_by,approved_at=now();
    END IF;
    INSERT INTO public.sba_entry_settings(tenant_id,enabled,policy_confirmed_by,policy_note,updated_by,updated_at)
    VALUES(v_tenant,(p_payload->>'enabled')::boolean,
      CASE WHEN p_payload->>'enabled'='true' THEN v_actor ELSE NULL END,
      left(btrim(coalesce(p_payload->>'policy_note','')),600),v_actor,now())
    ON CONFLICT(tenant_id) DO UPDATE SET
      enabled=EXCLUDED.enabled,policy_confirmed_by=EXCLUDED.policy_confirmed_by,
      policy_note=EXCLUDED.policy_note,updated_by=EXCLUDED.updated_by,updated_at=now();
    RETURN jsonb_build_object('enabled',(p_payload->>'enabled')::boolean,
      'scope',CASE WHEN p_payload->>'enabled'='true' THEN
          jsonb_build_object('term_id',v_scope_term,'class_id',v_scope_class,
                             'subject_id',v_scope_subject,'scheme_id',v_approved_scheme)
          ELSE NULL END);
  END IF;

  IF p_action NOT IN ('preview_scope','roster','save','submit','review') THEN
    RAISE EXCEPTION 'Unknown SBA workspace action' USING errcode='22023';
  END IF;
  IF p_action='preview_scope' AND v_role<>'system_admin' THEN
    RAISE EXCEPTION 'Only the School System Administrator may preview pilot activation'
      USING errcode='42501';
  END IF;
  IF NOT v_enabled AND p_action<>'preview_scope' THEN
    RAISE EXCEPTION 'SBA Scores Entry is not enabled for this school' USING errcode='42501';
  END IF;
  v_term:=public.safe_uuid(p_payload->>'term_id');
  v_class:=public.safe_uuid(p_payload->>'class_id');
  v_subject:=public.safe_uuid(p_payload->>'subject_id');
  IF v_term IS NULL OR v_class IS NULL OR v_subject IS NULL THEN
    RAISE EXCEPTION 'Choose a valid term, class and subject' USING errcode='22023';
  END IF;
  SELECT t.academic_year_id INTO v_year FROM public.terms t
    WHERE t.id=v_term AND t.deleted_at IS NULL;
  IF v_year IS NULL
    OR NOT EXISTS(SELECT 1 FROM public.class_subjects cs JOIN public.classes c ON c.id=cs.class_id
      JOIN public.subjects s ON s.id=cs.subject_id
      WHERE cs.class_id=v_class AND cs.subject_id=v_subject AND cs.active
      AND c.active AND c.deleted_at IS NULL AND s.active AND s.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'Selected academic scope is unavailable' USING errcode='P0002';
  END IF;
  IF NOT v_leader AND NOT public.can_score_class_subject_scope(v_class,v_subject,v_term) THEN
    RAISE EXCEPTION 'This class and subject are not assigned to you' USING errcode='42501';
  END IF;
  v_scheme:=public.resolve_assessment_scheme(v_class,v_subject,v_year,v_term);
  IF v_scheme IS NULL THEN RAISE EXCEPTION 'An active assessment scheme is required' USING errcode='22023'; END IF;
  IF abs((SELECT coalesce(sum(c.weight),0) FROM public.assessment_components c WHERE c.scheme_id=v_scheme)-100)>0.01 THEN
    RAISE EXCEPTION 'Assessment component weights must total 100' USING errcode='22023';
  END IF;

  IF p_action='preview_scope' THEN
    RETURN jsonb_build_object(
      'term_id',v_term,'class_id',v_class,'subject_id',v_subject,
      'scheme_id',v_scheme,
      'scheme_name',(SELECT name FROM public.assessment_schemes WHERE id=v_scheme),
      'components',coalesce((SELECT jsonb_agg(jsonb_build_object(
         'name',name,'code',code,'maximum_score',maximum_score,
         'weight',weight,'required',required) ORDER BY display_order)
         FROM public.assessment_components WHERE scheme_id=v_scheme),'[]'::jsonb),
      'enrolled_learners',(SELECT count(*) FROM public.enrollments e
         JOIN public.students st ON st.id=e.student_id WHERE
         e.class_id=v_class AND e.academic_year_id=v_year AND e.active AND e.deleted_at IS NULL
         AND st.deleted_at IS NULL AND st.status::text='active'),
      'conflicting_results',(SELECT count(*) FROM public.enrollments e
         JOIN public.student_reports r ON r.enrollment_id=e.id AND r.term_id=v_term AND r.deleted_at IS NULL
         JOIN public.subject_results sr ON sr.report_id=r.id AND sr.subject_id=v_subject
         WHERE e.class_id=v_class AND e.academic_year_id=v_year AND sr.scheme_id<>v_scheme)
    );
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.sba_entry_scopes sc
    WHERE sc.tenant_id=v_tenant AND sc.term_id=v_term AND sc.class_id=v_class
      AND sc.subject_id=v_subject AND sc.scheme_id=v_scheme) THEN
    RAISE EXCEPTION 'This term, class and subject have not been approved for SBA pilot entry'
      USING errcode='42501';
  END IF;

  IF p_action='roster' THEN
    RETURN jsonb_build_object(
      'enabled',true,'class_id',v_class,'subject_id',v_subject,'term_id',v_term,'scheme_id',v_scheme,
      'scheme', (SELECT jsonb_build_object('id',s.id,'name',s.name)
                  FROM public.assessment_schemes s WHERE s.id=v_scheme),
      'components',coalesce((SELECT jsonb_agg(jsonb_build_object(
          'id',c.id,'code',c.code,'name',c.name,'maximum_score',c.maximum_score,
          'weight',c.weight,'required',c.required) ORDER BY c.display_order,c.name)
          FROM public.assessment_components c WHERE c.scheme_id=v_scheme),'[]'::jsonb),
      'writable',public.can_score_class_subject_for_term(v_class,v_subject,v_term) AND v_role IN ('class_teacher','subject_teacher'),
      'submission', (SELECT jsonb_build_object('status',su.status,'version',su.version,'review_note',su.review_note,
                  'submitted_at',su.submitted_at,'reviewed_at',su.reviewed_at)
                      FROM public.sba_score_submissions su
                      WHERE su.tenant_id=v_tenant AND su.term_id=v_term AND su.class_id=v_class AND su.subject_id=v_subject),
      'rows',coalesce((SELECT jsonb_agg(q.item ORDER BY q.sort_name,q.enrollment_id)
        FROM (SELECT e.id enrollment_id,s.last_name sort_name,
          jsonb_build_object('enrollment_id',e.id,'student_name',concat_ws(' ',s.first_name,nullif(s.middle_name,''),s.last_name),
            'admission_no',s.admission_no,'report_id',r.id,'report_version',coalesce(r.version,0),
            'report_status',coalesce(r.status::text,'draft'),'scheme_id',sr.scheme_id,
            'raw_scores',coalesce((SELECT jsonb_object_agg(sc.component_id::text,sc.raw_score)
               FROM public.assessment_score_entries sc WHERE sc.subject_result_id=sr.id),'{}'::jsonb),
            'total_score',sr.total_score,'grade',sr.grade,'remark',sr.remark,
            'complete',(SELECT count(*)=count(se.id) FROM public.assessment_components ac
                 LEFT JOIN public.assessment_score_entries se ON se.component_id=ac.id AND se.subject_result_id=sr.id
                 WHERE ac.scheme_id=v_scheme AND ac.required),
            'scheme_conflict',(sr.scheme_id IS NOT NULL AND sr.scheme_id<>v_scheme)
          ) item
          FROM public.enrollments e JOIN public.students s ON s.id=e.student_id
          LEFT JOIN public.student_reports r ON r.enrollment_id=e.id AND r.term_id=v_term AND r.deleted_at IS NULL
          LEFT JOIN public.subject_results sr ON sr.report_id=r.id AND sr.subject_id=v_subject
          WHERE e.academic_year_id=v_year AND e.class_id=v_class AND e.active AND e.deleted_at IS NULL
            AND s.deleted_at IS NULL AND s.status::text='active'
          ORDER BY s.last_name,s.first_name,e.id LIMIT 300
        ) q),'[]'::jsonb)
    );
  END IF;

  IF p_action='save' THEN
    IF v_role NOT IN ('class_teacher','subject_teacher') OR
       NOT public.can_score_class_subject_for_term(v_class,v_subject,v_term) THEN
      RAISE EXCEPTION 'Score entry is not permitted for this teacher or term' USING errcode='42501';
    END IF;
    IF NOT public.license_write_allowed() THEN RAISE EXCEPTION 'School licence is read-only' USING errcode='42501'; END IF;
    SELECT * INTO v_sub FROM public.sba_score_submissions
      WHERE tenant_id=v_tenant AND term_id=v_term AND class_id=v_class AND subject_id=v_subject FOR UPDATE;
    IF FOUND AND v_sub.status NOT IN ('draft','changes_requested') THEN
      RAISE EXCEPTION 'Submitted or approved SBA scores cannot be edited' USING errcode='55000';
    END IF;
    v_enrollment:=public.safe_uuid(p_payload->>'enrollment_id');
    v_request:=public.safe_uuid(p_payload->>'request_id');
    IF v_enrollment IS NULL OR v_request IS NULL OR
       coalesce(p_payload->>'expected_version','') !~ '^[0-9]{1,8}$' THEN
      RAISE EXCEPTION 'A student, expected version and request ID are required' USING errcode='22023';
    END IF;
    v_expected:=(p_payload->>'expected_version')::integer;
    v_components:=p_payload->'components';
    IF jsonb_typeof(v_components)<>'array' OR jsonb_array_length(v_components) NOT BETWEEN 1 AND 20 THEN
      RAISE EXCEPTION 'Select one or more component marks to save' USING errcode='22023';
    END IF;
    v_reason:=left(btrim(coalesce(p_payload->>'reason','SBA score entry')),250);
    v_fingerprint:=md5((p_payload-'request_id')::text);
    PERFORM pg_advisory_xact_lock(hashtext(v_actor::text),hashtext(v_request::text));
    SELECT * INTO v_receipt FROM public.sba_score_write_receipts
      WHERE tenant_id=v_tenant AND actor_id=v_actor AND request_id=v_request;
    IF FOUND THEN
      IF v_receipt.request_hash<>v_fingerprint THEN
        RAISE EXCEPTION 'The retry identifier was already used for a different update' USING errcode='40001';
      END IF;
      RETURN v_receipt.response;
    END IF;
    IF NOT EXISTS(SELECT 1 FROM public.enrollments e
      JOIN public.students s ON s.id=e.student_id
      WHERE e.id=v_enrollment AND e.class_id=v_class AND e.academic_year_id=v_year
      AND e.deleted_at IS NULL AND e.active AND s.deleted_at IS NULL AND s.status::text='active') THEN
      RAISE EXCEPTION 'Learner is not enrolled in this class and academic year' USING errcode='P0002';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtext(v_enrollment::text),hashtext(v_term::text));
    SELECT r.id,r.version,r.status::text INTO v_report,v_version,v_status FROM public.student_reports r
      WHERE r.enrollment_id=v_enrollment AND r.term_id=v_term AND r.deleted_at IS NULL FOR UPDATE;
    IF v_report IS NULL THEN
      IF v_expected<>0 OR NOT public.can_create_report_for_class_term(v_class,v_term) THEN
        RAISE EXCEPTION 'A new draft report cannot be created for this learner' USING errcode='40001';
      END IF;
      -- Existing certified creation path preserves report numbering and revision behavior.
      PERFORM public.save_report_card(jsonb_build_object('enrollment_id',v_enrollment,'term_id',v_term,
         'fields','{}'::jsonb,'subjects','[]'::jsonb,'reason','SBA draft report initialization'),NULL);
      SELECT r.id,r.version,r.status::text INTO v_report,v_version,v_status
        FROM public.student_reports r WHERE r.enrollment_id=v_enrollment AND r.term_id=v_term AND r.deleted_at IS NULL FOR UPDATE;
    ELSIF v_version<>v_expected THEN
      RAISE EXCEPTION 'This report changed in another session. Refresh before saving.' USING errcode='40001';
    END IF;
    IF v_report IS NULL OR v_status NOT IN ('draft','returned') OR NOT public.can_score_subject(v_report,v_subject) THEN
      RAISE EXCEPTION 'This report is not editable by the assigned teacher' USING errcode='42501';
    END IF;
    SELECT sr.id,sr.scheme_id INTO v_result,v_scheme_existing
      FROM public.subject_results sr WHERE sr.report_id=v_report AND sr.subject_id=v_subject FOR UPDATE;
    IF v_result IS NOT NULL AND v_scheme_existing IS DISTINCT FROM v_scheme THEN
      RAISE EXCEPTION 'The saved result uses a different assessment scheme. Resolve its historical scope first.' USING errcode='55000';
    END IF;
    IF v_result IS NULL THEN
      INSERT INTO public.subject_results(report_id,subject_id,scheme_id,teacher_initials,created_by)
      VALUES(v_report,v_subject,v_scheme,'',v_actor)
      ON CONFLICT(report_id,subject_id) DO NOTHING;
      SELECT sr.id,sr.scheme_id INTO v_result,v_scheme_existing
        FROM public.subject_results sr WHERE sr.report_id=v_report AND sr.subject_id=v_subject FOR UPDATE;
      IF v_scheme_existing IS DISTINCT FROM v_scheme THEN
        RAISE EXCEPTION 'Another session selected a different scheme' USING errcode='40001';
      END IF;
    END IF;
    PERFORM set_config('app.report_write','on',true);
    PERFORM set_config('app.sba_canonical_write','on',true);
    PERFORM set_config('app.change_reason',coalesce(nullif(v_reason,''),'SBA scores entry'),true);
    FOR v_component IN SELECT value FROM jsonb_array_elements(v_components) LOOP
      IF jsonb_typeof(v_component)<>'object' OR
         jsonb_typeof(v_component->'raw_score')<>'number' THEN
        RAISE EXCEPTION 'Scores must be explicit numeric values; missing is not zero' USING errcode='22023';
      END IF;
      v_component_id:=public.safe_uuid(v_component->>'component_id');
      IF v_component_id IS NULL OR v_component_id=ANY(v_seen) THEN
        RAISE EXCEPTION 'Component IDs must be valid and unique' USING errcode='22023';
      END IF;
      v_seen:=array_append(v_seen,v_component_id);
      SELECT c.maximum_score INTO v_maximum FROM public.assessment_components c
        WHERE c.id=v_component_id AND c.scheme_id=v_scheme;
      IF v_maximum IS NULL THEN RAISE EXCEPTION 'Component is not in this scheme' USING errcode='22023'; END IF;
      v_score:=(v_component->>'raw_score')::numeric;
      IF v_score<0 OR v_score>v_maximum OR scale(v_score)>2 THEN
        RAISE EXCEPTION 'Score is outside the permitted range or precision' USING errcode='22023';
      END IF;
      INSERT INTO public.assessment_score_entries(subject_result_id,component_id,raw_score,created_by)
      VALUES(v_result,v_component_id,v_score,v_actor)
      ON CONFLICT(subject_result_id,component_id)
        DO UPDATE SET raw_score=EXCLUDED.raw_score,updated_at=now();
    END LOOP;
    UPDATE public.student_reports SET version=version+1,updated_at=now()
      WHERE id=v_report RETURNING version INTO v_version;
    INSERT INTO public.report_revisions(report_id,version,snapshot,reason,actor_id)
      VALUES(v_report,v_version,public.build_report_snapshot(v_report),'SBA component update: '||v_reason,v_actor)
      ON CONFLICT(report_id,version) DO NOTHING;
    SELECT jsonb_build_object('saved',true,'report_id',v_report,'report_version',v_version,
      'result_id',sr.id,'total_score',sr.total_score,'grade',sr.grade)
      INTO v_row FROM public.subject_results sr WHERE sr.id=v_result;
    INSERT INTO public.sba_score_write_receipts(tenant_id,actor_id,request_id,request_hash,response)
      VALUES(v_tenant,v_actor,v_request,v_fingerprint,v_row);
    -- Do not leak the elevated canonical-write marker to another statement in
    -- a batch/transaction or in any stored procedure called later.
    PERFORM set_config('app.sba_canonical_write','off',true);
    RETURN v_row;
  END IF;

  IF p_action='submit' THEN
    IF v_role NOT IN ('class_teacher','subject_teacher') OR
       NOT public.can_score_class_subject_for_term(v_class,v_subject,v_term) OR
       NOT public.license_write_allowed() THEN
      RAISE EXCEPTION 'You cannot submit this assessment scope' USING errcode='42501';
    END IF;
    SELECT * INTO v_sub FROM public.sba_score_submissions
      WHERE tenant_id=v_tenant AND term_id=v_term AND class_id=v_class AND subject_id=v_subject FOR UPDATE;
    IF FOUND AND v_sub.status NOT IN ('draft','changes_requested') THEN
      RAISE EXCEPTION 'Submission already completed or awaiting review' USING errcode='55000';
    END IF;
    SELECT count(*)::int INTO v_total FROM public.enrollments e JOIN public.students s ON s.id=e.student_id
      WHERE e.class_id=v_class AND e.academic_year_id=v_year AND e.active
        AND e.deleted_at IS NULL AND s.deleted_at IS NULL AND s.status::text='active';
    IF v_total<1 OR v_total>300 THEN RAISE EXCEPTION 'Expected an eligible class roster' USING errcode='22023'; END IF;
    SELECT count(*)::int INTO v_incomplete FROM public.enrollments e JOIN public.students s ON s.id=e.student_id
      LEFT JOIN public.student_reports r ON r.enrollment_id=e.id AND r.term_id=v_term AND r.deleted_at IS NULL
      LEFT JOIN public.subject_results sr ON sr.report_id=r.id AND sr.subject_id=v_subject AND sr.scheme_id=v_scheme
      WHERE e.class_id=v_class AND e.academic_year_id=v_year AND e.active
        AND e.deleted_at IS NULL AND s.deleted_at IS NULL AND s.status::text='active'
        AND (r.id IS NULL OR r.status::text NOT IN ('draft','returned') OR sr.id IS NULL OR
           EXISTS(SELECT 1 FROM public.assessment_components ac
             LEFT JOIN public.assessment_score_entries se ON se.component_id=ac.id AND se.subject_result_id=sr.id
             WHERE ac.scheme_id=v_scheme AND ac.required AND se.id IS NULL));
    IF v_incomplete>0 THEN
      RAISE EXCEPTION '% learners have missing assessment components or locked reports',v_incomplete USING errcode='22023';
    END IF;
    INSERT INTO public.sba_score_submissions(tenant_id,term_id,class_id,subject_id,scheme_id,status,submitted_by,submitted_at)
      VALUES(v_tenant,v_term,v_class,v_subject,v_scheme,'submitted',v_actor,now())
    ON CONFLICT(tenant_id,term_id,class_id,subject_id) DO UPDATE SET
      status='submitted',version=public.sba_score_submissions.version+1,scheme_id=EXCLUDED.scheme_id,
      submitted_by=v_actor,submitted_at=now(),review_note='',updated_at=now();
    RETURN jsonb_build_object('submitted',true,'students',v_total);
  END IF;

  IF p_action='review' THEN
    IF NOT v_leader THEN RAISE EXCEPTION 'Only school leadership may review submitted scores' USING errcode='42501'; END IF;
    v_decision:=coalesce(p_payload->>'decision','');
    IF v_decision NOT IN ('approved','changes_requested') THEN
      RAISE EXCEPTION 'Choose approve or request changes' USING errcode='22023';
    END IF;
    IF coalesce(p_payload->>'expected_version','') !~ '^[1-9][0-9]{0,7}$' THEN
      RAISE EXCEPTION 'Review version is required' USING errcode='22023';
    END IF;
    v_expected:=(p_payload->>'expected_version')::integer;
    SELECT * INTO v_sub FROM public.sba_score_submissions
      WHERE tenant_id=v_tenant AND term_id=v_term AND class_id=v_class AND subject_id=v_subject FOR UPDATE;
    IF NOT FOUND OR v_sub.status<>'submitted' OR v_sub.version<>v_expected THEN
      RAISE EXCEPTION 'Submission was modified. Refresh before reviewing' USING errcode='40001';
    END IF;
    UPDATE public.sba_score_submissions SET status=v_decision,version=version+1,
      reviewed_by=v_actor,reviewed_at=now(),review_note=left(btrim(coalesce(p_payload->>'review_note','')),600),updated_at=now()
      WHERE id=v_sub.id;
    RETURN jsonb_build_object('reviewed',true,'status',v_decision,'version',v_expected+1);
  END IF;
  RAISE EXCEPTION 'Unrecognized SBA workspace action' USING errcode='22023';
END
$sba$;
-- Guard the canonical mark rows even when an older Report Card path is used.
-- A submitted or approved SBA batch is locked across *all* score writers.
CREATE OR REPLACE FUNCTION public.sba_protect_submitted_components()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public','app','pg_catalog'
AS $guard$
DECLARE
  v_result uuid;
BEGIN
  IF TG_OP='UPDATE' AND (
      new.subject_result_id IS DISTINCT FROM old.subject_result_id
      OR new.component_id IS DISTINCT FROM old.component_id) THEN
    RAISE EXCEPTION 'Reassigning an existing SBA score component is prohibited'
      USING errcode='42501';
  END IF;
  v_result:=CASE WHEN TG_OP='DELETE' THEN old.subject_result_id ELSE new.subject_result_id END;
  -- When SBA is enabled, the legacy full report-save method must not replace
  -- canonical component marks. This guard applies even to draft scores.
  IF EXISTS (
    SELECT 1 FROM public.sba_entry_settings cfg
    JOIN public.subject_results sr ON sr.id=v_result
    JOIN public.student_reports r ON r.id=sr.report_id
    JOIN public.enrollments e ON e.id=r.enrollment_id
    JOIN public.sba_entry_scopes sc ON sc.tenant_id=cfg.tenant_id
      AND sc.term_id=r.term_id AND sc.class_id=e.class_id AND sc.subject_id=sr.subject_id
    WHERE cfg.tenant_id=app.current_tenant_id() AND cfg.enabled
  )
    AND coalesce(current_setting('app.sba_canonical_write',true),'')<>'on' THEN
    RAISE EXCEPTION 'Enter subject assessment marks through SBA Scores Entry'
      USING errcode='42501';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.subject_results sr
    JOIN public.student_reports r ON r.id=sr.report_id
    JOIN public.enrollments e ON e.id=r.enrollment_id
    JOIN public.sba_score_submissions sub ON sub.term_id=r.term_id
      AND sub.class_id=e.class_id AND sub.subject_id=sr.subject_id
      AND sub.tenant_id=app.current_tenant_id() AND sub.status IN ('submitted','approved')
    WHERE sr.id=v_result
  ) THEN
    RAISE EXCEPTION 'These SBA scores have been submitted and cannot be modified until returned'
      USING errcode='55000';
  END IF;
  RETURN CASE WHEN TG_OP='DELETE' THEN old ELSE new END;
END
$guard$;
DROP TRIGGER IF EXISTS sba_protect_submitted_components ON public.assessment_score_entries;
CREATE TRIGGER sba_protect_submitted_components
  BEFORE INSERT OR UPDATE OR DELETE ON public.assessment_score_entries
  FOR EACH ROW EXECUTE FUNCTION public.sba_protect_submitted_components();
REVOKE ALL ON FUNCTION public.sba_protect_submitted_components() FROM PUBLIC;

-- The report save RPC may otherwise swap the scheme in a subject result while
-- retaining component IDs. Reject that for a submitted or approved SBA batch.
CREATE OR REPLACE FUNCTION public.sba_protect_submitted_scheme()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public','app','pg_catalog'
AS $guard$
BEGIN
  IF TG_OP='UPDATE' AND (
       new.report_id IS DISTINCT FROM old.report_id OR
       new.subject_id IS DISTINCT FROM old.subject_id) THEN
    RAISE EXCEPTION 'An existing subject result cannot be reassigned to another report or subject'
      USING errcode='42501';
  END IF;
  IF (TG_OP='DELETE' OR (TG_OP='UPDATE' AND new.scheme_id IS DISTINCT FROM old.scheme_id))
    AND EXISTS(
      SELECT 1 FROM public.sba_entry_settings cfg
      JOIN public.student_reports r ON r.id=old.report_id
      JOIN public.enrollments e ON e.id=r.enrollment_id
      JOIN public.sba_entry_scopes sc ON sc.tenant_id=cfg.tenant_id
        AND sc.term_id=r.term_id AND sc.class_id=e.class_id AND sc.subject_id=old.subject_id
      WHERE cfg.tenant_id=app.current_tenant_id() AND cfg.enabled
    )
    AND coalesce(current_setting('app.sba_canonical_write',true),'')<>'on' THEN
    RAISE EXCEPTION 'Edit assessment schemes through the controlled SBA workflow'
      USING errcode='42501';
  END IF;
  IF (TG_OP='DELETE' OR (TG_OP='UPDATE' AND new.scheme_id IS DISTINCT FROM old.scheme_id))
    AND EXISTS(
      SELECT 1 FROM public.student_reports r
      JOIN public.enrollments e ON e.id=r.enrollment_id
      JOIN public.sba_score_submissions sub ON sub.term_id=r.term_id AND sub.class_id=e.class_id
       AND sub.subject_id=old.subject_id AND sub.tenant_id=app.current_tenant_id()
       AND sub.status IN ('submitted','approved')
      WHERE r.id=old.report_id
    ) THEN
    RAISE EXCEPTION 'Submitted SBA subject schemes cannot be replaced'
      USING errcode='55000';
  END IF;
  RETURN CASE WHEN TG_OP='DELETE' THEN old ELSE new END;
END
$guard$;
DROP TRIGGER IF EXISTS sba_protect_submitted_scheme ON public.subject_results;
CREATE TRIGGER sba_protect_submitted_scheme
  BEFORE UPDATE OR DELETE ON public.subject_results
  FOR EACH ROW EXECUTE FUNCTION public.sba_protect_submitted_scheme();
REVOKE ALL ON FUNCTION public.sba_protect_submitted_scheme() FROM PUBLIC;

REVOKE ALL ON FUNCTION public.sba_workspace(text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sba_workspace(text,jsonb) TO edusentia_worker_runtime;
COMMIT;
