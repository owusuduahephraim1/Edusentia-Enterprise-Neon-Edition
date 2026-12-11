-- Disposable synthetic-only PostgreSQL 17: test preview, permission denial,
-- existing results/zero preservation, atomic approval and repeat safety.
DO $test$
DECLARE
  v_preview jsonb;
  v_scopes jsonb;
  v_result jsonb;
  v_fingerprint text;
  v_selected jsonb:=jsonb_build_array(
    jsonb_build_object('class_id','00000000-0000-4000-8000-000000000084',
                       'subject_id','76951cf8-63d6-4b05-93d5-8d4746d6ca19'),
    jsonb_build_object('class_id','00000000-0000-4000-8000-000000000085',
                       'subject_id','00000000-0000-4000-8000-000000000092'));
  v_apply jsonb;
  v_blocked boolean;
  v_original_scores integer;
  v_original_results integer;
  v_original_reports integer;
  v_original_global_components integer;
BEGIN
  -- Each psql -f runs in a fresh PostgreSQL session. Establish isolated,
  -- synthetic authenticated context again; never rely on a previous session.
  PERFORM set_config('test.tenant','00000000-0000-4000-8000-000000000010',true);
  PERFORM set_config('test.actor','00000000-0000-4000-8000-000000000020',true);
  PERFORM set_config('test.role','system_admin',true);
  PERFORM set_config('test.assurance','2',true);
  SELECT count(*) INTO v_original_scores FROM public.assessment_score_entries;
  SELECT count(*) INTO v_original_results FROM public.subject_results;
  SELECT count(*) INTO v_original_reports FROM public.student_reports;
  SELECT count(*) INTO v_original_global_components FROM public.assessment_components
    WHERE scheme_id='00000000-0000-4000-8000-0000000000b1'::uuid;
  v_preview:=public.sba_standardize_nis_approved_scopes('{"action":"preview"}'::jsonb);
  v_scopes:=v_preview->'scopes';
  IF jsonb_array_length(v_scopes)<>5 OR
     (SELECT count(*) FROM jsonb_array_elements(v_scopes) x WHERE x->>'status'='eligible')<>2 OR
     (SELECT count(*) FROM jsonb_array_elements(v_scopes) x WHERE x->>'status'='blocked_saved_results')<>1 OR
     (SELECT count(*) FROM jsonb_array_elements(v_scopes) x WHERE x->>'status'='blocked_locked_reports')<>1 OR
     (SELECT count(*) FROM jsonb_array_elements(v_scopes) x WHERE x->>'status'='already_standard')<>1 OR
     (SELECT count(*) FROM public.sba_five_component_rollout_audit)<>0 THEN
    RAISE EXCEPTION 'Incorrect protected-scope eligibility preview: %',v_preview;
  END IF;
  v_fingerprint:=v_preview->>'fingerprint';
  v_apply:=jsonb_build_object('action','apply','selected_scopes',v_selected,
    'expected_fingerprint',v_fingerprint,
    'policy_note','School leadership approves the reviewed NIS Term 1 2026/2027 five-component 50:50 policy for two test scopes',
    'confirm','APPROVE FIVE-COMPONENT SBA');
  PERFORM set_config('test.role','subject_teacher',true);
  v_blocked:=false;
  BEGIN PERFORM public.sba_standardize_nis_approved_scopes(v_apply);
    EXCEPTION WHEN OTHERS THEN v_blocked:=true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'Teacher bypassed school administrator restriction'; END IF;
  PERFORM set_config('test.role','system_admin',true);
  PERFORM set_config('test.assurance','1',true);
  v_blocked:=false;
  BEGIN PERFORM public.sba_standardize_nis_approved_scopes(v_apply);
    EXCEPTION WHEN OTHERS THEN v_blocked:=true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'Administrator bypassed MFA'; END IF;
  PERFORM set_config('test.assurance','2',true);
  v_blocked:=false;
  BEGIN
    PERFORM public.sba_standardize_nis_approved_scopes(
      v_apply||jsonb_build_object('selected_scopes',jsonb_build_array(
       jsonb_build_object('class_id','20f45304-8b2e-407d-91fe-eb3a7f660fa4',
                          'subject_id','00000000-0000-4000-8000-000000000091'))));
    EXCEPTION WHEN OTHERS THEN v_blocked:=true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'Existing saved zero was not protected'; END IF;
  v_blocked:=false;
  BEGIN
    PERFORM public.sba_standardize_nis_approved_scopes(
      v_apply||jsonb_build_object('selected_scopes',jsonb_build_array(
       jsonb_build_object('class_id','00000000-0000-4000-8000-000000000086',
                          'subject_id','76951cf8-63d6-4b05-93d5-8d4746d6ca19'))));
    EXCEPTION WHEN OTHERS THEN v_blocked:=true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'Locked report was not protected'; END IF;
  IF (SELECT count(*) FROM public.sba_five_component_rollout_audit)<>0 THEN
    RAISE EXCEPTION 'A blocked request changed a scope';
  END IF;
  v_result:=public.sba_standardize_nis_approved_scopes(v_apply);
  IF (v_result->>'changed_scopes')::int<>2 OR
     (SELECT count(*) FROM public.sba_five_component_rollout_audit)<>2 OR
     (SELECT count(*) FROM public.assessment_schemes)<>4 OR
     (SELECT count(*) FROM public.assessment_score_entries)<>v_original_scores OR
     (SELECT count(*) FROM public.subject_results)<>v_original_results OR
     (SELECT count(*) FROM public.student_reports)<>v_original_reports OR
     (SELECT count(*) FROM public.assessment_components
       WHERE scheme_id='00000000-0000-4000-8000-0000000000b1'::uuid)<>v_original_global_components OR
     NOT EXISTS(SELECT 1 FROM public.assessment_score_entries WHERE raw_score=0) THEN
    RAISE EXCEPTION 'Approved transition changed historical marks, global scheme or wrong count';
  END IF;
  IF EXISTS(SELECT 1 FROM public.sba_five_component_rollout_audit a
    JOIN public.assessment_schemes s ON s.id=a.new_scheme_id
    LEFT JOIN (SELECT scheme_id,count(*) n,sum(weight) weight_total FROM public.assessment_components
      GROUP BY scheme_id) c ON c.scheme_id=s.id
    WHERE c.n<>5 OR c.weight_total<>100 OR s.term_id IS DISTINCT FROM
      '76b04d5e-175d-40ef-90b3-9f55c8c4d0e6'::uuid) THEN
    RAISE EXCEPTION 'Rollout produced invalid new schemes';
  END IF;
  v_blocked:=false;
  BEGIN PERFORM public.sba_standardize_nis_approved_scopes(v_apply);
    EXCEPTION WHEN OTHERS THEN v_blocked:=true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'Stale or duplicate apply was accepted'; END IF;
  v_preview:=public.sba_standardize_nis_approved_scopes('{"action":"preview"}'::jsonb);
  IF (SELECT count(*) FROM jsonb_array_elements(v_preview->'scopes') x
        WHERE x->>'status'='already_standard')<>3 THEN
    RAISE EXCEPTION 'Completed new scopes were not recognized as idempotent';
  END IF;
  IF has_table_privilege('edusentia_worker_runtime',
        'public.sba_five_component_rollout_audit','SELECT') OR
     NOT has_function_privilege('edusentia_worker_runtime',
        'public.sba_standardize_nis_approved_scopes(jsonb)','EXECUTE') THEN
    RAISE EXCEPTION 'New NIS rollout RLS/EXECUTE privileges are incorrect';
  END IF;
  RAISE NOTICE 'NIS five-column scope rollout synthetic QA passed; historical zero, scores and reports preserved';
END
$test$;
