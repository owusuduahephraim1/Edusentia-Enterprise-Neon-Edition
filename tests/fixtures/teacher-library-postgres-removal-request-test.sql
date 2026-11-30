-- Disposable PostgreSQL 17 only. No school data or R2 object is touched.
-- School-wide layout removal requests must not grant teachers delete authority.
BEGIN;
DO $template_request_qa$
DECLARE
  v_tenant uuid := '00000000-0000-4000-8000-000000000010';
  v_other_tenant uuid := '00000000-0000-4000-8000-000000000099';
  v_teacher uuid := '00000000-0000-4000-8000-000000000020';
  v_principal uuid := '00000000-0000-4000-8000-000000000030';
  v_other_teacher uuid := '00000000-0000-4000-8000-000000000040';
  v_template uuid;
  v_historical uuid;
  v_result jsonb;
  v_key text;
BEGIN
  PERFORM app.set_request_context(v_tenant,v_principal,'principal',2::smallint);
  v_result := public.teaching_library_action('register_template',
    jsonb_build_object('title','School template removal request QA','mime_type','image/png',
      'image_key','tenants/'||v_tenant||'/teaching-library/templates/removal-request-qa.png',
      'field_boxes','{}'::jsonb));
  v_template := (v_result->>'id')::uuid;

  PERFORM app.set_request_context(v_tenant,v_teacher,'class_teacher',1::smallint);
  v_result := public.teaching_template_removal_request('request',
    jsonb_build_object('id',v_template));
  IF (v_result->>'requested')::boolean IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Teacher could not request deletion of school template';
  END IF;
  PERFORM public.teaching_template_removal_request('request',
    jsonb_build_object('id',v_template));
  IF (SELECT count(*) FROM public.teaching_template_removal_requests
    WHERE template_id=v_template AND status='pending')<>1 THEN
    RAISE EXCEPTION 'Duplicate teacher requests were inserted'; END IF;
  IF jsonb_array_length(public.teaching_template_removal_request('list','{}'::jsonb)
      ->'template_removal_requests')<>1 THEN
    RAISE EXCEPTION 'Teacher cannot see own pending request'; END IF;
  BEGIN
    PERFORM public.teaching_library_file_delete('authorize',
      jsonb_build_object('kind','template','id',v_template));
    RAISE EXCEPTION 'Teacher could delete school layout after requesting';
  EXCEPTION WHEN SQLSTATE '42501' THEN NULL; END;

  PERFORM app.set_request_context(v_tenant,v_other_teacher,'class_teacher',1::smallint);
  IF jsonb_array_length(public.teaching_template_removal_request('list','{}'::jsonb)
      ->'template_removal_requests')<>0 THEN
    RAISE EXCEPTION 'Another teacher could read a colleague request'; END IF;

  PERFORM app.set_request_context(v_other_tenant,v_teacher,'class_teacher',1::smallint);
  BEGIN
    PERFORM public.teaching_template_removal_request('request',
      jsonb_build_object('id',v_template));
    RAISE EXCEPTION 'Cross-school request was permitted';
  EXCEPTION WHEN SQLSTATE '42501' THEN NULL; END;

  PERFORM app.set_request_context(v_tenant,v_principal,'principal',2::smallint);
  IF jsonb_array_length(public.teaching_template_removal_request('list','{}'::jsonb)
      ->'template_removal_requests')<>1 THEN
    RAISE EXCEPTION 'Principal cannot review pending request'; END IF;
  BEGIN
    PERFORM public.teaching_template_removal_request('request',
      jsonb_build_object('id',v_template));
    RAISE EXCEPTION 'Principal used teacher request endpoint';
  EXCEPTION WHEN SQLSTATE '42501' THEN NULL; END;

  PERFORM app.set_request_context(v_tenant,v_teacher,'class_teacher',1::smallint);
  v_result := public.teaching_template_removal_request('cancel',
    jsonb_build_object('id',v_template));
  IF (v_result->>'cancelled')::boolean IS DISTINCT FROM true OR
    jsonb_array_length(public.teaching_template_removal_request('list','{}'::jsonb)
      ->'template_removal_requests')<>0 THEN
    RAISE EXCEPTION 'Request cancellation did not clear the pending request';
  END IF;
  PERFORM public.teaching_template_removal_request('request',
    jsonb_build_object('id',v_template));

  PERFORM app.set_request_context(v_tenant,v_principal,'principal',2::smallint);
  v_result := public.teaching_library_file_delete('authorize',
    jsonb_build_object('kind','template','id',v_template));
  v_key := v_result->>'key';
  PERFORM public.teaching_library_file_delete('finalize',
    jsonb_build_object('kind','template','id',v_template,'expected_key',v_key));
  IF EXISTS(SELECT 1 FROM public.teaching_template_removal_requests
      WHERE template_id=v_template) THEN
    RAISE EXCEPTION 'Completed deletion retained requests for a removed template'; END IF;

  SELECT id INTO v_historical FROM public.teaching_templates
    WHERE title='Historically referenced layout' LIMIT 1;
  IF v_historical IS NULL THEN RAISE EXCEPTION 'Historical template fixture missing'; END IF;
  PERFORM app.set_request_context(v_tenant,v_teacher,'class_teacher',1::smallint);
  BEGIN
    PERFORM public.teaching_template_removal_request('request',
      jsonb_build_object('id',v_historical));
    RAISE EXCEPTION 'Teacher could request deletion of a referenced template';
  EXCEPTION WHEN SQLSTATE '23503' THEN NULL; END;

  IF has_table_privilege('edusentia_worker_runtime',
        'public.teaching_template_removal_requests','SELECT') OR
     NOT has_function_privilege('edusentia_worker_runtime',
       'public.teaching_template_removal_request(text,jsonb)','EXECUTE') THEN
    RAISE EXCEPTION 'Request RPC or direct-table Worker privileges are incorrect';
  END IF;
  RAISE NOTICE 'TEACHER_LIBRARY_TEMPLATE_REQUEST_QA=PASS';
END $template_request_qa$;
COMMIT;
