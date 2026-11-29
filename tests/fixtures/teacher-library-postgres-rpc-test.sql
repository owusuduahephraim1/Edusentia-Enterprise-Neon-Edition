-- Real PostgreSQL RPC integration tests on synthetic fixtures only.
-- Expects 0089, 0090 and 0091 migrations applied to isolated disposable PG17.
BEGIN;

DO $qa$
DECLARE
  v_tenant constant uuid := '00000000-0000-4000-8000-000000000010';
  v_other_tenant constant uuid := '00000000-0000-4000-8000-000000000099';
  v_teacher constant uuid := '00000000-0000-4000-8000-000000000020';
  v_principal constant uuid := '00000000-0000-4000-8000-000000000030';
  v_unassigned constant uuid := '00000000-0000-4000-8000-000000000040';
  v_class constant uuid := '00000000-0000-4000-8000-000000000050';
  v_subject constant uuid := '00000000-0000-4000-8000-000000000060';
  v_year constant uuid := '00000000-0000-4000-8000-000000000070';
  v_term constant uuid := '00000000-0000-4000-8000-000000000080';
  v_scheme uuid;
  v_plan uuid;
  v_second_scheme uuid;
  v_second_plan uuid;
  v_resource uuid;
  v_result jsonb;
  v_checksum text := repeat('a',64);
BEGIN
  IF (SELECT count(*) FROM app.schema_migrations
      WHERE version IN ('0089_teacher_planning_library',
                        '0090_teacher_planning_library_api',
                        '0091_teacher_library_resources_ai_archive'))<>3 THEN
    RAISE EXCEPTION 'All three Teacher Library SQL migrations must be installed';
  END IF;
  IF has_table_privilege('edusentia_worker_runtime','public.teaching_schemes','SELECT')
    OR has_table_privilege('edusentia_worker_runtime','public.teaching_resources','SELECT')
    OR NOT has_function_privilege('edusentia_worker_runtime','public.teaching_library_action(text,jsonb)','EXECUTE')
    OR NOT has_function_privilege('edusentia_worker_runtime','public.teaching_library_extra_action(text,jsonb)','EXECUTE')
  THEN RAISE EXCEPTION 'Worker RPC grants or direct table ACLs are incorrect'; END IF;

  -- Disabled by default, and a teacher cannot enable the feature.
  PERFORM app.set_request_context(v_tenant,v_teacher,'class_teacher',1::smallint);
  v_result := public.teaching_library_action('context','{}'::jsonb);
  IF (v_result#>>'{settings,enabled}')::boolean IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'Teacher Library must be disabled by default';
  END IF;
  BEGIN
    PERFORM public.teaching_library_action('configure','{"enabled":true}'::jsonb);
    RAISE EXCEPTION 'Teacher must not be able to enable Teacher Library';
  EXCEPTION WHEN SQLSTATE '42501' THEN NULL; END;
  BEGIN
    PERFORM public.teaching_library_action('can_upload',jsonb_build_object(
      'class_id',v_class,'subject_id',v_subject,
      'academic_year_id',v_year,'term_id',v_term));
    RAISE EXCEPTION 'Disabled Teacher Library must refuse teacher uploads';
  EXCEPTION WHEN SQLSTATE '42501' THEN NULL; END;

  -- A valid identity in an invalid tenant must be rejected before any operation.
  PERFORM app.set_request_context(v_other_tenant,v_principal,'principal',2::smallint);
  BEGIN
    PERFORM public.teaching_library_action('context','{}'::jsonb);
    RAISE EXCEPTION 'Mismatched principal tenant was accepted';
  EXCEPTION WHEN SQLSTATE '42501' THEN NULL; END;
  BEGIN
    PERFORM public.teaching_library_extra_action('context','{}'::jsonb);
    RAISE EXCEPTION 'Mismatched extra-action tenant was accepted';
  EXCEPTION WHEN SQLSTATE '42501' THEN NULL; END;

  -- Principal enables the academic workspace without enabling paid AI.
  PERFORM app.set_request_context(v_tenant,v_principal,'principal',2::smallint);
  PERFORM public.teaching_library_action('configure','{"enabled":true}'::jsonb);
  v_result := public.teaching_library_action('context','{}'::jsonb);
  IF (v_result#>>'{settings,enabled}')::boolean IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Principal approval did not enable Teacher Library';
  END IF;
  v_result := public.teaching_library_extra_action('context','{}'::jsonb);
  IF (v_result->>'ai_enabled')::boolean IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'AI must remain leadership-opt-in and disabled';
  END IF;

  -- Only the assigned teacher can upload and confirm that class/subject scheme.
  PERFORM app.set_request_context(v_tenant,v_unassigned,'class_teacher',1::smallint);
  BEGIN
    PERFORM public.teaching_library_action('can_upload',jsonb_build_object(
      'class_id',v_class,'subject_id',v_subject,
      'academic_year_id',v_year,'term_id',v_term));
    RAISE EXCEPTION 'Teacher without this class assignment was accepted';
  EXCEPTION WHEN SQLSTATE '42501' THEN NULL; END;

  PERFORM app.set_request_context(v_tenant,v_teacher,'class_teacher',1::smallint);
  PERFORM public.teaching_library_action('can_upload',jsonb_build_object(
      'class_id',v_class,'subject_id',v_subject,
      'academic_year_id',v_year,'term_id',v_term));
  v_result := public.teaching_library_action('register_scheme',jsonb_build_object(
      'class_id',v_class,'subject_id',v_subject,
      'academic_year_id',v_year,'term_id',v_term,
      'filename','QA Scheme of Learning.pdf',
      'file_key','tenants/'||v_tenant||'/teaching-library/schemes/qa.pdf',
      'checksum',v_checksum,'file_size',1024));
  v_scheme := (v_result->>'id')::uuid;
  IF v_scheme IS NULL THEN RAISE EXCEPTION 'Scheme registration failed'; END IF;

  PERFORM public.teaching_library_action('weeks_save',jsonb_build_object(
    'scheme_id',v_scheme,
    'weeks',jsonb_build_array(
      jsonb_build_object('week_number',1,'source_page',1,
       'teacher_confirmed',true,
       'curriculum',jsonb_build_object(
          'strand','Number','topic','QA Place Value',
          'objectives','Identify tens and ones',
          'activities','Use numbered cards',
          'assessment','Answer three questions')))));

  v_result := public.teaching_library_action('plan_save',jsonb_build_object(
    'scheme_id',v_scheme,'week_number',1,
    'lesson_date','2026-09-08','session_index',1,
    'lesson_content',jsonb_build_object(
      'topic','QA Place Value','activities','Group learners with number cards')));
  v_plan := (v_result->>'id')::uuid;
  IF v_plan IS NULL THEN RAISE EXCEPTION 'Teaching lesson plan not created'; END IF;
  PERFORM public.teaching_library_action('submit',jsonb_build_object('id',v_plan));

  -- Principal is the only reviewer. The teacher cannot approve their own plan.
  BEGIN
    PERFORM public.teaching_library_action('review',jsonb_build_object(
      'id',v_plan,'decision','approved','note','QA test'));
    RAISE EXCEPTION 'Teacher was allowed to approve own plan';
  EXCEPTION WHEN SQLSTATE '42501' THEN NULL; END;
  PERFORM app.set_request_context(v_tenant,v_principal,'principal',2::smallint);
  v_result := public.teaching_library_action('review',jsonb_build_object(
    'id',v_plan,'decision','approved','note','Approved on synthetic database'));
  IF v_result->>'status' <> 'approved' THEN
    RAISE EXCEPTION 'Principal review did not approve lesson';
  END IF;

  -- Resource upload metadata, teacher download ACL and archive operation.
  PERFORM app.set_request_context(v_tenant,v_teacher,'class_teacher',1::smallint);
  v_result := public.teaching_library_extra_action('resource_register',jsonb_build_object(
    'class_id',v_class,'subject_id',v_subject,
    'academic_year_id',v_year,'term_id',v_term,
    'title','QA Worksheet','filename','qa-worksheet.txt',
    'description','Synthetic teaching material',
    'category','worksheet','mime_type','text/plain',
    'file_key','tenants/'||v_tenant||'/teaching-library/resources/qa.txt',
    'checksum',repeat('b',64),'file_size',45,'is_shared',true));
  v_resource := (v_result->>'id')::uuid;
  IF v_resource IS NULL THEN RAISE EXCEPTION 'Teaching resource registration failed'; END IF;
  v_result := public.teaching_library_extra_action('resource_file',jsonb_build_object('id',v_resource));
  IF v_result->>'filename' <> 'qa-worksheet.txt' THEN
    RAISE EXCEPTION 'Assigned teacher cannot read authorized resource';
  END IF;

  -- Real AI billing is never invoked. Disabled AI request must fail.
  BEGIN
    PERFORM public.teaching_library_extra_action('ai_authorize',jsonb_build_object(
      'scheme_id',v_scheme,'week_number',1));
    RAISE EXCEPTION 'AI drafting authorized without leadership opt-in';
  EXCEPTION WHEN SQLSTATE '42501' THEN NULL; END;

  PERFORM public.teaching_library_extra_action('resource_archive',jsonb_build_object('id',v_resource));
  BEGIN
    PERFORM public.teaching_library_extra_action('resource_file',jsonb_build_object('id',v_resource));
    RAISE EXCEPTION 'Archived resource remained downloadable';
  EXCEPTION WHEN SQLSTATE 'P0002' THEN NULL; END;

  v_result := public.teaching_library_extra_action('plan_archive',jsonb_build_object(
    'id',v_plan,'note','Stored after approval'));
  IF v_result->>'status' <> 'archived' THEN
    RAISE EXCEPTION 'Approved lesson could not be archived';
  END IF;
  IF (SELECT count(*) FROM public.teaching_lesson_events WHERE lesson_plan_id=v_plan)<3 THEN
    RAISE EXCEPTION 'Lesson workflow audit trail incomplete';
  END IF;

  -- The same teacher teaches a different subject in a different basic level.
  -- Two schemes and two weekly lesson plans must remain separate by class and subject.
  v_result := public.teaching_library_action('register_scheme',jsonb_build_object(
    'class_id','00000000-0000-4000-8000-000000000051',
    'subject_id','00000000-0000-4000-8000-000000000061',
    'academic_year_id',v_year,'term_id',v_term,
    'filename','QA Science Scheme Basic 4.pdf',
    'file_key','tenants/'||v_tenant||'/teaching-library/schemes/qa-basic4-science.pdf',
    'checksum',v_checksum,'file_size',512));
  v_second_scheme := (v_result->>'id')::uuid;
  PERFORM public.teaching_library_action('weeks_save',jsonb_build_object(
    'scheme_id',v_second_scheme,'weeks',jsonb_build_array(
      jsonb_build_object('week_number',1,'source_page',2,
       'teacher_confirmed',true,
       'curriculum',jsonb_build_object('strand','Living Things',
        'topic','QA Plants and Animals','activities','Sort object cards')))));
  v_result := public.teaching_library_action('plan_save',jsonb_build_object(
    'scheme_id',v_second_scheme,'week_number',1,
    'lesson_date','2026-09-09','session_index',1,
    'lesson_content',jsonb_build_object(
      'topic','QA Living Things','activities','Group and label picture cards')));
  v_second_plan := (v_result->>'id')::uuid;
  IF v_second_scheme=v_scheme OR v_second_plan=v_plan OR
     (SELECT count(DISTINCT class_id::text||':'||subject_id::text)
        FROM public.teaching_lesson_plans WHERE tenant_id=v_tenant)<>2 OR
     (SELECT count(*) FROM public.teaching_schemes WHERE tenant_id=v_tenant)<>2 THEN
    RAISE EXCEPTION 'Cross-class or cross-subject lesson plans were mixed';
  END IF;

  RAISE NOTICE 'TEACHER_LIBRARY_REAL_POSTGRES_SYNTHETIC_RPC=PASS';
END $qa$;
COMMIT;
