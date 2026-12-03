-- Synthetic test of canonical score writes. Never run against live school data.
DO $test$
DECLARE
  tenant constant uuid:='00000000-0000-4000-8000-000000000010';
  teacher constant uuid:='00000000-0000-4000-8000-000000000020';
  principal constant uuid:='00000000-0000-4000-8000-000000000030';
  otherteacher constant uuid:='00000000-0000-4000-8000-000000000040';
  classid constant uuid:='00000000-0000-4000-8000-000000000050';
  subjectid constant uuid:='00000000-0000-4000-8000-000000000060';
  termid constant uuid:='00000000-0000-4000-8000-000000000080';
  firstid constant uuid:='00000000-0000-4000-8000-000000000101';
  secondid constant uuid:='00000000-0000-4000-8000-000000000102';
  one constant uuid:='00000000-0000-4000-8000-000000000111';
  two constant uuid:='00000000-0000-4000-8000-000000000112';
  three constant uuid:='00000000-0000-4000-8000-000000000113';
  four constant uuid:='00000000-0000-4000-8000-000000000114';
  exam constant uuid:='00000000-0000-4000-8000-000000000115';
  scope jsonb :=jsonb_build_object('term_id',termid,'class_id',classid,'subject_id',subjectid);
  req1 uuid:='00000000-0000-4000-8000-000000000201';
  req2 uuid:='00000000-0000-4000-8000-000000000202';
  req3 uuid:='00000000-0000-4000-8000-000000000203';
  p1 jsonb; response jsonb; v_import jsonb; blocked boolean;
  v_report uuid;v_result uuid;
BEGIN
  PERFORM app.set_request_context(tenant,teacher,'subject_teacher',1::smallint);
  response:=public.sba_workspace('context','{}');
  IF response->>'enabled'<>'false' THEN RAISE EXCEPTION 'SBA must be disabled by default'; END IF;
  blocked:=false;
  BEGIN PERFORM public.sba_workspace('roster',scope);
    EXCEPTION WHEN OTHERS THEN blocked:=true;
  END;
  IF NOT blocked THEN RAISE EXCEPTION 'Disabled SBA roster must be private'; END IF;

  PERFORM app.set_request_context(tenant,principal,'system_admin',1::smallint);
  blocked:=false;
  BEGIN PERFORM public.sba_workspace('configure',jsonb_build_object('enabled',true,'policy_note','QA policy test for a synthetic school'));
    EXCEPTION WHEN OTHERS THEN blocked:=true;
  END;
  IF NOT blocked THEN RAISE EXCEPTION 'MFA gate is missing'; END IF;

  PERFORM app.set_request_context(tenant,principal,'system_admin',2::smallint);
  response:=public.sba_workspace('preview_scope',scope);
  IF response->>'scheme_name'<>'QA 50:50 Scheme'
      OR jsonb_array_length(response->'components')<>5
      OR (SELECT count(*) FROM public.sba_entry_settings)<>0 THEN
    RAISE EXCEPTION 'Scope preview should be correct and must not write';
  END IF;
  response:=public.sba_workspace('configure',scope||jsonb_build_object(
    'enabled',true,'expected_scheme_id','00000000-0000-4000-8000-000000000110',
    'expected_signature',response->>'component_signature',
    'policy_note','Approved synthetic-only QA 50:50 pilot policy'));
  IF response->>'enabled'<>'true' THEN RAISE EXCEPTION 'Explicit setting failed'; END IF;
  IF (SELECT count(*) FROM public.sba_entry_scopes WHERE tenant_id=tenant)<>1 THEN
    RAISE EXCEPTION 'Only one explicitly selected pilot scope should be enabled';
  END IF;
  UPDATE public.assessment_components SET weight=weight+1 WHERE id=one;
  UPDATE public.assessment_components SET weight=weight-1 WHERE id=two;
  blocked:=false;
  BEGIN PERFORM public.sba_workspace('roster',scope);
    EXCEPTION WHEN OTHERS THEN blocked:=true;
  END;
  IF NOT blocked THEN
    RAISE EXCEPTION 'Changing two weights while preserving 100 must invalidate scope approval';
  END IF;
  UPDATE public.assessment_components SET weight=weight-1 WHERE id=one;
  UPDATE public.assessment_components SET weight=weight+1 WHERE id=two;
  -- A second tenant in this synthetic database has no approved scope.
  INSERT INTO app.tenants(id,code,name)
    VALUES('00000000-0000-4000-8000-000000000011','QA_OTHER','Synthetic Other School');
  PERFORM app.set_request_context('00000000-0000-4000-8000-000000000011',
     teacher,'subject_teacher',1::smallint);
  response:=public.sba_workspace('context','{}'::jsonb);
  IF response->>'enabled'<>'false' THEN
    RAISE EXCEPTION 'A separate tenant must not inherit another school SBA settings';
  END IF;
  blocked:=false;
  BEGIN PERFORM public.sba_workspace('roster',scope);
    EXCEPTION WHEN OTHERS THEN blocked:=true;
  END;
  IF NOT blocked THEN
    RAISE EXCEPTION 'A separate tenant must not access the NIS pilot roster';
  END IF;
  PERFORM app.set_request_context(tenant,principal,'system_admin',2::smallint);

  blocked:=false;
  BEGIN PERFORM public.sba_workspace('roster',jsonb_build_object(
      'term_id',termid,'class_id','00000000-0000-4000-8000-000000000051',
      'subject_id','00000000-0000-4000-8000-000000000061'));
    EXCEPTION WHEN OTHERS THEN blocked:=true;
  END;
  IF NOT blocked THEN RAISE EXCEPTION 'Unapproved class and subject must remain outside SBA'; END IF;
  PERFORM app.set_request_context(tenant,otherteacher,'subject_teacher',1::smallint);
  blocked:=false;
  BEGIN PERFORM public.sba_workspace('roster',scope);
    EXCEPTION WHEN OTHERS THEN blocked:=true;
  END;
  IF NOT blocked THEN RAISE EXCEPTION 'Unassigned teacher accessed class roster'; END IF;

  PERFORM app.set_request_context(tenant,teacher,'subject_teacher',1::smallint);
  response:=public.sba_workspace('roster',scope);
  IF jsonb_array_length(response->'rows')<>2 THEN RAISE EXCEPTION 'Expected two synthetic learners'; END IF;
  IF (response->'rows'->0->>'complete')::boolean THEN RAISE EXCEPTION 'Empty scores cannot be complete'; END IF;

  p1:=scope||jsonb_build_object('enrollment_id',firstid,'expected_version',0,'request_id',req1,
       'components',jsonb_build_array(jsonb_build_object('component_id',one,'raw_score',16)));
  response:=public.sba_workspace('save',p1);
  IF NOT (response->>'saved')::boolean OR (response->>'report_version')::int<>2 THEN
    RAISE EXCEPTION 'Canonical report initialization or score write failed';
  END IF;
  IF (SELECT count(*) FROM public.assessment_score_entries)<>1 THEN
    RAISE EXCEPTION 'Partial SBA save created missing components as zero';
  END IF;
  IF (SELECT raw_score FROM public.assessment_score_entries WHERE component_id=one)<>16 THEN
    RAISE EXCEPTION 'Incorrect raw mark';
  END IF;
  IF (SELECT weighted_score FROM public.assessment_score_entries WHERE component_id=one)<>8 THEN
    RAISE EXCEPTION 'Incorrect weighted mark';
  END IF;
  -- A legacy report editor or forged API must not touch canonical marks,
  -- even while the SBA submission is still a draft.
  blocked:=false;
  BEGIN UPDATE public.assessment_score_entries SET raw_score=12 WHERE component_id=one;
    EXCEPTION WHEN OTHERS THEN blocked:=true;
  END;
  IF NOT blocked THEN RAISE EXCEPTION 'Legacy report score mutation must be blocked while SBA enabled'; END IF;
  response:=public.sba_workspace('save',p1);
  IF (response->>'report_version')::int<>2 OR (SELECT count(*) FROM public.assessment_score_entries)<>1 THEN
    RAISE EXCEPTION 'Idempotent retry must not change result';
  END IF;

  blocked:=false;
  BEGIN PERFORM public.sba_workspace('save',p1||jsonb_build_object('components',
        jsonb_build_array(jsonb_build_object('component_id',one,'raw_score',18))));
    EXCEPTION WHEN OTHERS THEN blocked:=true;
  END;
  IF NOT blocked THEN RAISE EXCEPTION 'Idempotency request reused with different mark'; END IF;
  blocked:=false;
  BEGIN PERFORM public.sba_workspace('save',scope||jsonb_build_object('enrollment_id',firstid,
       'expected_version',2,'request_id',req2,
       'components',jsonb_build_array(jsonb_build_object('component_id',one,'raw_score',21))));
    EXCEPTION WHEN OTHERS THEN blocked:=true;
  END;
  IF NOT blocked THEN RAISE EXCEPTION '21/20 must be rejected'; END IF;

  response:=public.sba_workspace('save',scope||jsonb_build_object('enrollment_id',firstid,
       'expected_version',2,'request_id',req2,
       'components',jsonb_build_array(
        jsonb_build_object('component_id',two,'raw_score',18),
        jsonb_build_object('component_id',three,'raw_score',33),
        jsonb_build_object('component_id',four,'raw_score',14),
        jsonb_build_object('component_id',exam,'raw_score',76))));
  IF (response->>'total_score')::numeric<>78.50 THEN
    RAISE EXCEPTION '50:50 canonical total is wrong: %',response->>'total_score';
  END IF;
  IF (SELECT count(*) FROM public.assessment_score_entries)<>5 THEN
    RAISE EXCEPTION 'Partial update lost previous component';
  END IF;
  blocked:=false;
  BEGIN PERFORM public.sba_workspace('submit',scope);
    EXCEPTION WHEN OTHERS THEN blocked:=true;
  END;
  IF NOT blocked THEN RAISE EXCEPTION 'Unfinished roster must block submission'; END IF;

  -- Invalid CSV is read-only and yields usable row-level errors.
  v_import:=public.sba_import('validate',scope||jsonb_build_object('rows',jsonb_build_array(
    jsonb_build_object('admission_no','QA-002','marks',jsonb_build_object('TEST1',22)))));
  IF v_import->>'valid'<>'false' OR jsonb_array_length(v_import->'errors')<1 THEN
    RAISE EXCEPTION 'CSV validation must reject over-maximum scores';
  END IF;
  IF (SELECT count(*) FROM public.student_reports)<>1 THEN
    RAISE EXCEPTION 'CSV dry-run wrote a report';
  END IF;
  v_import:=public.sba_import('validate',scope||jsonb_build_object('rows',jsonb_build_array(
    jsonb_build_object('admission_no','QA-002','marks',jsonb_build_object(
      'TEST1',10,'TEST2',10,'GROUP',20,'PROJECT',10,'EXAM',80)))));
  IF v_import->>'valid'<>'true' OR (v_import->>'row_count')::int<>1 THEN
    RAISE EXCEPTION 'Correct CSV should validate before saving';
  END IF;
  response:=public.sba_import('commit',jsonb_build_object(
      'preview_id',v_import->>'preview_id','digest',v_import->>'digest'));
  IF (response->>'imported')::int<>1 THEN RAISE EXCEPTION 'Second learner was not imported'; END IF;
  response:=public.sba_import('commit',jsonb_build_object(
      'preview_id',v_import->>'preview_id','digest',v_import->>'digest'));
  IF (response->>'imported')::int<>1 OR (SELECT count(*) FROM public.assessment_score_entries)<>10 THEN
    RAISE EXCEPTION 'CSV commit retry must not duplicate marks';
  END IF;
  response:=public.sba_workspace('submit',scope);
  IF (response->>'submitted')::boolean IS DISTINCT FROM true OR (response->>'students')::int<>2 THEN
    RAISE EXCEPTION 'Complete class submission failed';
  END IF;
  blocked:=false;
  BEGIN UPDATE public.assessment_score_entries SET raw_score=17 WHERE component_id=one;
    EXCEPTION WHEN OTHERS THEN blocked:=true;
  END;
  IF NOT blocked THEN RAISE EXCEPTION 'Submitted scores were modified via legacy route'; END IF;
  blocked:=false;
  BEGIN UPDATE public.assessment_score_entries SET component_id=two WHERE component_id=one;
    EXCEPTION WHEN OTHERS THEN blocked:=true;
  END;
  IF NOT blocked THEN RAISE EXCEPTION 'A score component cannot be reassigned'; END IF;

  PERFORM app.set_request_context(tenant,principal,'principal',1::smallint);
  response:=public.sba_workspace('review',scope||jsonb_build_object('decision','approved',
       'expected_version',1,'review_note','Checked against the synthetic register'));
  IF response->>'status'<>'approved' THEN RAISE EXCEPTION 'Principal review failed'; END IF;
  IF EXISTS(SELECT 1 FROM public.student_reports WHERE status<>'draft') THEN
    RAISE EXCEPTION 'SBA approval must not publish the report card';
  END IF;
  IF has_table_privilege('edusentia_worker_runtime','public.sba_score_submissions','select') THEN
    RAISE EXCEPTION 'Worker role must not read SBA metadata directly';
  END IF;
  -- The legacy report-card score pathway remains writable for an unapproved
  -- subject, even when this school has an SBA pilot enabled elsewhere.
  INSERT INTO public.students(id,first_name,last_name,admission_no)
    VALUES('00000000-0000-4000-8000-000000000093','Synthetic','Outside Pilot','QA-003');
  INSERT INTO public.enrollments(id,student_id,academic_year_id,class_id)
    VALUES('00000000-0000-4000-8000-000000000103',
      '00000000-0000-4000-8000-000000000093',
      '00000000-0000-4000-8000-000000000070',
      '00000000-0000-4000-8000-000000000051');
  INSERT INTO public.student_reports(enrollment_id,term_id)
    VALUES('00000000-0000-4000-8000-000000000103',termid) RETURNING id INTO v_report;
  INSERT INTO public.subject_results(report_id,subject_id,scheme_id)
    VALUES(v_report,'00000000-0000-4000-8000-000000000061','00000000-0000-4000-8000-000000000110')
    RETURNING id INTO v_result;
  INSERT INTO public.assessment_score_entries(subject_result_id,component_id,raw_score)
    VALUES(v_result,one,7);
  IF NOT EXISTS(SELECT 1 FROM public.assessment_score_entries
      WHERE subject_result_id=v_result AND component_id=one AND raw_score=7) THEN
    RAISE EXCEPTION 'Legacy score writes outside the approved pilot must continue to work';
  END IF;
  RAISE NOTICE 'SBA synthetic integration passed: school off by default, MFA, assignments, missing vs zero, weights, idempotency, submit lock, principal review';
END
$test$;
