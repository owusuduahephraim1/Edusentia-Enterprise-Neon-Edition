-- Disposable synthetic tests only, never run against a school database.
-- The base fixture ran in a separate psql connection. Authenticated
-- synthetic test identity is transaction-local and must be set again.
SELECT set_config('test.tenant','00000000-0000-4000-8000-000000000010',false);
SELECT set_config('test.actor','00000000-0000-4000-8000-000000000020',false);
SELECT set_config('test.role','system_admin',false);
SELECT set_config('test.assurance','2',false);
-- A sixth synthetic class assignment proves Basic 4 Mathematics uses the same
-- scheme as Basic 3 Computing and Basic 5 RME.
INSERT INTO public.subjects(id,name,active,deleted_at)
VALUES('00000000-0000-4000-8000-000000000093','Mathematics',true,NULL);
INSERT INTO public.class_subjects(class_id,subject_id,active)
VALUES('00000000-0000-4000-8000-000000000084',
       '00000000-0000-4000-8000-000000000093',true);
DO $test$
DECLARE v_pre jsonb;v_after jsonb;v_apply jsonb;v_blocked boolean:=false;
  v_before_marks int;v_before_results int;v_before_reports int;
BEGIN
 SELECT count(*) INTO v_before_marks FROM public.assessment_score_entries;
 SELECT count(*) INTO v_before_results FROM public.subject_results;
 SELECT count(*) INTO v_before_reports FROM public.student_reports;
 v_pre:=public.sba_standardize_school_scopes(jsonb_build_object('action','preview',
   'term_id','76b04d5e-175d-40ef-90b3-9f55c8c4d0e6'));
 IF jsonb_array_length(v_pre->'scopes')<>6 THEN
   RAISE EXCEPTION 'Preview must cover all six subject assignments';
 END IF;
 IF (SELECT count(*) FROM jsonb_array_elements(v_pre->'scopes') r
     WHERE r->>'status'='eligible')<>3 THEN
   RAISE EXCEPTION 'Expected three eligible unmarked synthetic class-subject scopes';
 END IF;
 IF (SELECT count(*) FROM jsonb_array_elements(v_pre->'scopes') r
     WHERE r->>'status'='already_standard')<>1 THEN
   RAISE EXCEPTION 'Existing Computing five-column scope should stay standard';
 END IF;
 IF (SELECT count(*) FROM jsonb_array_elements(v_pre->'scopes') r
     WHERE r->>'status'='blocked_saved_results')<>1 THEN
   RAISE EXCEPTION 'Saved legacy zero score must be protected';
 END IF;
 IF (SELECT count(*) FROM jsonb_array_elements(v_pre->'scopes') r
     WHERE r->>'status'='blocked_locked_reports')<>1 THEN
   RAISE EXCEPTION 'Approved report must be protected';
 END IF;
 PERFORM set_config('test.assurance','1',true);
 BEGIN
   PERFORM public.sba_standardize_school_scopes(jsonb_build_object(
     'action','apply','term_id',v_pre->>'term_id',
     'expected_fingerprint',v_pre->>'fingerprint',
     'policy_note','Synthetic school approval for universal five-component structure',
     'confirm','APPROVE FIVE-COMPONENT SBA',
     'selected_scopes',jsonb_build_array(jsonb_build_object(
       'class_id','00000000-0000-4000-8000-000000000084',
       'subject_id','76951cf8-63d6-4b05-93d5-8d4746d6ca19'))));
 EXCEPTION WHEN insufficient_privilege THEN v_blocked:=true;
 END;
 IF NOT v_blocked THEN RAISE EXCEPTION 'MFA bypass detected'; END IF;
 PERFORM set_config('test.assurance','2',true);
 v_apply:=public.sba_standardize_school_scopes(jsonb_build_object(
   'action','apply','term_id',v_pre->>'term_id',
   'expected_fingerprint',v_pre->>'fingerprint',
   'policy_note','Synthetic school administrator approved five-component class subjects',
   'confirm','APPROVE FIVE-COMPONENT SBA',
   'selected_scopes',jsonb_build_array(
     jsonb_build_object('class_id','00000000-0000-4000-8000-000000000084',
       'subject_id','76951cf8-63d6-4b05-93d5-8d4746d6ca19'),
     jsonb_build_object('class_id','00000000-0000-4000-8000-000000000085',
       'subject_id','00000000-0000-4000-8000-000000000092'),
     jsonb_build_object('class_id','00000000-0000-4000-8000-000000000084',
       'subject_id','00000000-0000-4000-8000-000000000093'))));
 IF (v_apply->>'changed_scopes')::integer<>3 THEN
   RAISE EXCEPTION 'Exactly three synthetic subjects must be standardized';
 END IF;
 IF (SELECT count(*) FROM public.sba_universal_standard_audit)<>3 THEN
   RAISE EXCEPTION 'Missing scope audit entries';
 END IF;
 IF EXISTS(
   SELECT 1 FROM public.sba_universal_standard_audit a
   LEFT JOIN public.assessment_components c ON c.scheme_id=a.new_scheme_id
   GROUP BY a.new_scheme_id HAVING count(c.id)<>5 OR sum(c.weight)<>100
 ) THEN RAISE EXCEPTION 'Incorrect standard component count or weights';END IF;
 IF (SELECT count(*) FROM public.assessment_score_entries)<>v_before_marks OR
    (SELECT count(*) FROM public.subject_results)<>v_before_results OR
    (SELECT count(*) FROM public.student_reports)<>v_before_reports OR
    (SELECT count(*) FROM public.assessment_score_entries WHERE raw_score=0)<>1
 THEN RAISE EXCEPTION 'Existing zero mark or report changed'; END IF;
 v_after:=public.sba_standardize_school_scopes(jsonb_build_object(
   'action','preview','term_id',v_pre->>'term_id'));
 IF (SELECT count(*) FROM jsonb_array_elements(v_after->'scopes') r
     WHERE r->>'status'='already_standard')<>4 THEN
   RAISE EXCEPTION 'New scopes do not resolve to the reviewed five-component policy';
 END IF;
 v_blocked:=false;
 BEGIN
   PERFORM public.sba_standardize_school_scopes(jsonb_build_object(
     'action','apply','term_id',v_after->>'term_id',
     'expected_fingerprint',v_after->>'fingerprint',
     'policy_note','Synthetic unauthorized attempt to overwrite a saved zero score',
     'confirm','APPROVE FIVE-COMPONENT SBA',
     'selected_scopes',jsonb_build_array(jsonb_build_object(
       'class_id','20f45304-8b2e-407d-91fe-eb3a7f660fa4',
       'subject_id','00000000-0000-4000-8000-000000000091'))));
 EXCEPTION WHEN OTHERS THEN v_blocked:=true;
 END;
 IF NOT v_blocked THEN RAISE EXCEPTION 'Existing scored subject not protected'; END IF;
END $test$;
-- Only dispose synthetic records before rechecking fresh-school defaults.
TRUNCATE TABLE public.assessment_score_entries,public.subject_results,
  public.student_reports,public.sba_entry_scopes,public.sba_universal_standard_audit,
  public.assessment_components,public.assessment_schemes;
-- Reapply in synthetic fresh-state to verify new tenants receive 5 components.
\i database/reference-compat/0105_universal_five_component_sba.sql
DO $fresh$
DECLARE v_count integer;
BEGIN
 SELECT count(*) INTO v_count FROM public.assessment_schemes s
 JOIN public.assessment_components c ON c.scheme_id=s.id
 WHERE s.name='Edusentia SBA 50:50 Five-Component Default'
   AND c.code IN ('TEST1','TEST2','GROUP','PROJECT','EXAM');
 IF v_count<>5 THEN RAISE EXCEPTION 'New tenant template default is not five-component';END IF;
 IF EXISTS (SELECT 1 FROM public.assessment_schemes
     WHERE name='Synthetic legacy school global 50/50') THEN
   RAISE EXCEPTION 'Test fixture not reset correctly';
 END IF;
END $fresh$;

-- A second synthetic school, with its own tenant code in an otherwise
-- isolated database, must receive the identical default and permissions.
UPDATE app.tenants SET code='FEC-000002'
WHERE id='00000000-0000-4000-8000-000000000010';
DO $future_school$
DECLARE v_preview jsonb;v_scope jsonb;v_applied jsonb;
BEGIN
  v_preview:=public.sba_standardize_school_scopes(jsonb_build_object(
    'action','preview','term_id','76b04d5e-175d-40ef-90b3-9f55c8c4d0e6'));
  SELECT value INTO v_scope FROM jsonb_array_elements(v_preview->'scopes') value
    WHERE value->>'class_name'='Basic 4' AND value->>'subject_name'='Mathematics';
  IF v_scope IS NULL OR v_scope->>'status'<>'eligible' THEN
    RAISE EXCEPTION 'A newly onboarded school must offer Basic 4 Mathematics';
  END IF;
  v_applied:=public.sba_standardize_school_scopes(jsonb_build_object(
    'action','apply','term_id',v_preview->>'term_id',
    'expected_fingerprint',v_preview->>'fingerprint',
    'policy_note','Synthetic FEC school leader approved unified 50:50 Basic 4 policy',
    'confirm','APPROVE FIVE-COMPONENT SBA',
    'selected_scopes',jsonb_build_array(jsonb_build_object(
      'class_id',v_scope->>'class_id','subject_id',v_scope->>'subject_id'))));
  IF (v_applied->>'changed_scopes')::integer<>1 THEN
    RAISE EXCEPTION 'A separate school cannot apply its five-column policy';
  END IF;
  IF (SELECT count(*) FROM public.assessment_components ac
      JOIN public.sba_entry_scopes sc ON sc.scheme_id=ac.scheme_id
      WHERE sc.class_id=(v_scope->>'class_id')::uuid
        AND sc.subject_id=(v_scope->>'subject_id')::uuid)<>5 THEN
    RAISE EXCEPTION 'Second school Basic 4 Mathematics must use five columns';
  END IF;
END $future_school$;
