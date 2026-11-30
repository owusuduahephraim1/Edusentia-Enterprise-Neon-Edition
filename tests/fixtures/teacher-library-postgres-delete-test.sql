-- Disposable PostgreSQL 17 only. Tests the exact 0092 deletion authorization
-- and DB finalization RPC. R2 object deletion is separately guarded by Worker.
BEGIN;
DO $delete_qa$
DECLARE
  v_tenant uuid := '00000000-0000-4000-8000-000000000010';
  v_other_tenant uuid := '00000000-0000-4000-8000-000000000099';
  v_teacher uuid := '00000000-0000-4000-8000-000000000020';
  v_principal uuid := '00000000-0000-4000-8000-000000000030';
  v_unassigned uuid := '00000000-0000-4000-8000-000000000040';
  v_resource uuid;
  v_school_layout uuid;
  v_protected_layout uuid;
  v_result jsonb;
  v_key text;
BEGIN
  SELECT r.id INTO v_resource FROM public.teaching_resources r
    WHERE r.title='QA Worksheet';
  IF v_resource IS NULL OR NOT EXISTS(
    SELECT 1 FROM public.teaching_resources WHERE id=v_resource AND archived_at IS NOT NULL
  ) THEN RAISE EXCEPTION 'Archived QA resource fixture missing'; END IF;

  PERFORM app.set_request_context(v_tenant,v_unassigned,'class_teacher',1::smallint);
  BEGIN
    PERFORM public.teaching_library_file_delete('authorize',
      jsonb_build_object('kind','resource','id',v_resource));
    RAISE EXCEPTION 'Unrelated teacher was allowed to delete a shared resource';
  EXCEPTION WHEN SQLSTATE '42501' THEN NULL; END;

  PERFORM app.set_request_context(v_other_tenant,v_teacher,'class_teacher',1::smallint);
  BEGIN
    PERFORM public.teaching_library_file_delete('authorize',
      jsonb_build_object('kind','resource','id',v_resource));
    RAISE EXCEPTION 'Wrong school tenant was permitted to delete';
  EXCEPTION WHEN SQLSTATE '42501' THEN NULL; END;

  PERFORM app.set_request_context(v_tenant,v_teacher,'class_teacher',1::smallint);
  v_result := public.teaching_library_file_delete('authorize',
    jsonb_build_object('kind','resource','id',v_resource));
  v_key := v_result->>'key';
  IF v_key IS DISTINCT FROM 'tenants/'||v_tenant||'/teaching-library/resources/qa.txt' THEN
    RAISE EXCEPTION 'Authorized key did not match server-side resource registration';
  END IF;
  BEGIN
    PERFORM public.teaching_library_file_delete('finalize',
      jsonb_build_object('kind','resource','id',v_resource,
        'expected_key','tenant/tampered/file'));
    RAISE EXCEPTION 'Tampered R2 object key permitted finalization';
  EXCEPTION WHEN SQLSTATE '40001' THEN NULL; END;
  IF NOT EXISTS(SELECT 1 FROM public.teaching_resources WHERE id=v_resource) THEN
    RAISE EXCEPTION 'Failed deletion request modified the original resource';
  END IF;
  v_result := public.teaching_library_file_delete('finalize',
    jsonb_build_object('kind','resource','id',v_resource,'expected_key',v_key));
  IF (v_result->>'deleted')::boolean IS DISTINCT FROM true OR EXISTS(
    SELECT 1 FROM public.teaching_resources WHERE id=v_resource
  ) THEN RAISE EXCEPTION 'Archived resource did not permanently remove metadata'; END IF;
  IF (SELECT count(*) FROM public.teaching_library_deletion_audit
      WHERE item_kind='resource' AND item_id=v_resource AND actor_profile_id=v_teacher)<>1 THEN
    RAISE EXCEPTION 'Resource deletion metadata audit missing'; END IF;

  -- Leadership-owned layout belongs to the school, not an unrelated teacher.
  PERFORM app.set_request_context(v_tenant,v_principal,'principal',2::smallint);
  v_result := public.teaching_library_action('register_template',
    jsonb_build_object('title','Synthetic school layout','mime_type','image/png',
      'image_key','tenants/'||v_tenant||'/teaching-library/templates/school.png',
      'field_boxes','{}'::jsonb));
  v_school_layout := (v_result->>'id')::uuid;

  PERFORM app.set_request_context(v_tenant,v_teacher,'class_teacher',1::smallint);
  BEGIN
    PERFORM public.teaching_library_file_delete('authorize',
      jsonb_build_object('kind','template','id',v_school_layout));
    RAISE EXCEPTION 'Teacher was allowed to delete school-wide template';
  EXCEPTION WHEN SQLSTATE '42501' THEN NULL; END;

  PERFORM app.set_request_context(v_tenant,v_principal,'principal',2::smallint);
  v_result := public.teaching_library_file_delete('authorize',
    jsonb_build_object('kind','template','id',v_school_layout));
  v_key := v_result->>'key';
  PERFORM public.teaching_library_file_delete('finalize',
    jsonb_build_object('kind','template','id',v_school_layout,'expected_key',v_key));
  IF EXISTS(SELECT 1 FROM public.teaching_templates WHERE id=v_school_layout) THEN
    RAISE EXCEPTION 'School-wide template metadata was not removed'; END IF;

  -- A template referenced by an existing approved plan must never be removed.
  v_result := public.teaching_library_action('register_template',
    jsonb_build_object('title','Historically referenced layout','mime_type','image/jpeg',
      'image_key','tenants/'||v_tenant||'/teaching-library/templates/historic.jpg',
      'field_boxes','{}'::jsonb));
  v_protected_layout := (v_result->>'id')::uuid;
  UPDATE public.teaching_lesson_plans p SET template_id=v_protected_layout
    WHERE p.tenant_id=v_tenant AND p.week_number=1 AND p.status='archived';
  IF NOT FOUND THEN RAISE EXCEPTION 'Synthetic archived lesson fixture missing'; END IF;
  BEGIN
    PERFORM public.teaching_library_file_delete('authorize',
      jsonb_build_object('kind','template','id',v_protected_layout));
    RAISE EXCEPTION 'Layout attached to a saved lesson was deletable';
  EXCEPTION WHEN SQLSTATE '23503' THEN NULL; END;
  IF NOT EXISTS(SELECT 1 FROM public.teaching_templates WHERE id=v_protected_layout) THEN
    RAISE EXCEPTION 'Protected template unexpectedly removed'; END IF;

  IF has_table_privilege('edusentia_worker_runtime','public.teaching_library_deletion_audit','SELECT') OR
     has_table_privilege('edusentia_worker_runtime','public.teaching_resources','DELETE') OR
     NOT has_function_privilege('edusentia_worker_runtime',
       'public.teaching_library_file_delete(text,jsonb)','EXECUTE') THEN
    RAISE EXCEPTION 'Deletion audit ACL or Worker RPC privilege incorrect'; END IF;
  RAISE NOTICE 'TEACHER_LIBRARY_PERMANENT_DELETE_QA=PASS';
END $delete_qa$;
COMMIT;
