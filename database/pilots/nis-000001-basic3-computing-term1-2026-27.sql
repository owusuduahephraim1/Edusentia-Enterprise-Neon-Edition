-- NIS-000001 | Approved first SBA pilot, Basic 3 / Computing (ICT)
-- Academic Year 2026/2027, Term 1; 5-component private-school 50:50.
-- Idempotency: fails closed on an existing scoped scheme rather than
-- overwriting or reconciling live school results. Do not run on another tenant.
-- Approval: school owner approved pilot and its first scope in ChatGPT.
-- Does NOT enable the SBA feature flag, insert into sba_entry_scopes,
-- impersonate a school administrator, or bypass MFA.
DO $nis_sba_pilot$
DECLARE
  v_year CONSTANT uuid := 'accc7c8d-6402-40b6-84c8-e534e0e4dbd0';
  v_term CONSTANT uuid := '76b04d5e-175d-40ef-90b3-9f55c8c4d0e6';
  v_class CONSTANT uuid := '20f45304-8b2e-407d-91fe-eb3a7f660fa4';
  v_subject CONSTANT uuid := '76951cf8-63d6-4b05-93d5-8d4746d6ca19';
  v_scheme uuid;
  v_global uuid;
  v_count integer;
BEGIN
  IF current_database()<>'edusentia_nis_000001'
     OR current_user<>'edusentia_runtime' THEN
    RAISE EXCEPTION 'NIS-only deployment identity is required' USING errcode='42501';
  END IF;
  IF (SELECT count(*) FROM app.tenants)<>1
    OR NOT EXISTS(SELECT 1 FROM app.tenants WHERE code='NIS-000001') THEN
    RAISE EXCEPTION 'School tenant identity mismatch' USING errcode='42501';
  END IF;
  -- Required existing production backup gate, checked again at write time.
  IF NOT EXISTS(
    SELECT 1 FROM public.backup_exports b
    WHERE b.backup_type='full' AND b.status='completed'
      AND b.verification_status='passed' AND b.encrypted IS TRUE
      AND b.completed_at>now()-interval '72 hours'
      AND b.expires_at>now() AND b.verification_checked_at IS NOT NULL
      AND coalesce(b.storage_bytes,0)>0
      AND nullif(b.manifest_path,'') IS NOT NULL
      AND nullif(b.database_path,'') IS NOT NULL
      AND EXISTS(
        SELECT 1 FROM public.recovery_test_runs r
        WHERE r.backup_export_id=b.id AND r.status='passed'
          AND coalesce(r.checked_tables,0)>0 AND r.completed_at>=b.completed_at
      )
  ) THEN RAISE EXCEPTION 'Verified recent full backup and recovery required' USING errcode='55000';
  END IF;
  IF NOT EXISTS(
    SELECT 1 FROM public.terms t
    JOIN public.academic_years y ON y.id=t.academic_year_id
    WHERE t.id=v_term AND y.id=v_year
      AND t.name::text='Term 1' AND y.name::text='2026/2027'
      AND t.is_active AND y.is_active
      AND t.deleted_at IS NULL AND y.deleted_at IS NULL
  ) THEN RAISE EXCEPTION 'Approved academic term is not active' USING errcode='22023';
  END IF;
  IF NOT EXISTS(
    SELECT 1 FROM public.classes c
    JOIN public.class_subjects cs ON cs.class_id=c.id
    JOIN public.subjects sb ON sb.id=cs.subject_id
    WHERE c.id=v_class AND sb.id=v_subject AND cs.active
      AND c.name::text='Basic 3' AND sb.name::text='Computing (ICT)'
      AND c.active AND sb.active AND c.deleted_at IS NULL AND sb.deleted_at IS NULL
      AND cs.teacher_id IS NOT NULL
  ) THEN RAISE EXCEPTION 'Active Basic 3 Computing (ICT) teaching assignment required' USING errcode='42501';
  END IF;
  SELECT count(*) INTO v_count
  FROM public.enrollments e JOIN public.students s ON s.id=e.student_id
  WHERE e.class_id=v_class AND e.academic_year_id=v_year AND e.active AND e.deleted_at IS NULL
    AND s.status::text='active' AND s.deleted_at IS NULL;
  IF v_count<>6 THEN
    RAISE EXCEPTION 'Expected 6 NIS Basic 3 pilot learners, found %; review enrollment before applying',v_count
      USING errcode='55000';
  END IF;
  IF EXISTS(
    SELECT 1 FROM public.student_reports r JOIN public.enrollments e ON e.id=r.enrollment_id
    WHERE e.class_id=v_class AND e.academic_year_id=v_year AND r.term_id=v_term AND r.deleted_at IS NULL
  ) THEN RAISE EXCEPTION 'Existing term report detected; do not change its assessment scheme' USING errcode='55000';
  END IF;
  IF EXISTS(
    SELECT 1 FROM public.assessment_schemes s
    WHERE s.deleted_at IS NULL AND s.term_id=v_term
      AND s.class_id=v_class AND s.subject_id=v_subject
  ) THEN RAISE EXCEPTION 'A scoped pilot assessment scheme already exists; refuse duplicate' USING errcode='23505';
  END IF;
  SELECT s.id INTO v_global
  FROM public.assessment_schemes s
  WHERE s.active AND s.deleted_at IS NULL
    AND s.name='Standard 50/70'
    AND s.academic_year_id IS NULL AND s.term_id IS NULL
    AND s.class_id IS NULL AND s.subject_id IS NULL;
  IF v_global IS NULL OR
    (SELECT count(*) FROM public.assessment_components c WHERE c.scheme_id=v_global)<>2 OR
    NOT EXISTS(SELECT 1 FROM public.assessment_components c
      WHERE c.scheme_id=v_global AND c.code::text='CA' AND c.maximum_score=50 AND c.weight=50) OR
    NOT EXISTS(SELECT 1 FROM public.assessment_components c
      WHERE c.scheme_id=v_global AND c.code::text='EXAM' AND c.maximum_score=50 AND c.weight=50)
  THEN RAISE EXCEPTION 'Existing school-wide 50:50 scheme differs from verified baseline' USING errcode='40001';
  END IF;
  -- Important: normal score-entry activation still needs the authorized
  -- School System Administrator to verify scope and perform an MFA-backed approval.
  PERFORM set_config('app.change_reason',
    'School owner approved first NIS SBA 50:50 pilot: Basic 3 Computing (ICT), Term 1 2026/2027. Additive scheme only.',true);
  INSERT INTO public.assessment_schemes
    (name,academic_year_id,term_id,class_id,subject_id,active,created_by)
  VALUES
    ('NIS Basic 3 Computing (ICT) SBA 50:50 Pilot - Term 1 2026/2027',
     v_year,v_term,v_class,v_subject,true,NULL)
  RETURNING id INTO v_scheme;
  INSERT INTO public.assessment_components
    (scheme_id,name,code,maximum_score,weight,display_order,required)
  VALUES
    (v_scheme,'Class Test 1','TEST1',20,10,1,true),
    (v_scheme,'Class Test 2','TEST2',20,10,2,true),
    (v_scheme,'Group Work','GROUP',40,20,3,true),
    (v_scheme,'Project Work','PROJECT',20,10,4,true),
    (v_scheme,'End-of-Term Examination','EXAM',100,50,5,true);
  IF public.resolve_assessment_scheme(v_class,v_subject,v_year,v_term) IS DISTINCT FROM v_scheme
    OR (SELECT count(*) FROM public.assessment_components WHERE scheme_id=v_scheme)<>5
    OR (SELECT sum(weight) FROM public.assessment_components WHERE scheme_id=v_scheme)<>100
    OR (SELECT sum(maximum_score) FROM public.assessment_components WHERE scheme_id=v_scheme)<>200
    OR EXISTS(SELECT 1 FROM public.sba_entry_settings WHERE enabled)
    OR EXISTS(SELECT 1 FROM public.sba_entry_scopes)
  THEN RAISE EXCEPTION 'Pilot configuration verification failed; rolled back' USING errcode='55000';
  END IF;
  RAISE NOTICE 'NIS Basic 3 Computing scheme created; SBA entry remains disabled pending administrator MFA activation.';
END
$nis_sba_pilot$;
