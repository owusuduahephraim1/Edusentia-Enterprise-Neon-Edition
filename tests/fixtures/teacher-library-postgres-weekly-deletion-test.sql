-- Disposable PostgreSQL 17 ONLY. Tests weekly draft rescheduling,
-- permission-checked permanent plan deletion, and two-phase scheme deletion.
BEGIN;
DO $qa$
DECLARE
  v_tenant constant uuid := '00000000-0000-4000-8000-000000000010';
  v_other constant uuid := '00000000-0000-4000-8000-000000000099';
  v_teacher constant uuid := '00000000-0000-4000-8000-000000000020';
  v_principal constant uuid := '00000000-0000-4000-8000-000000000030';
  v_unassigned constant uuid := '00000000-0000-4000-8000-000000000040';
  v_class constant uuid := '00000000-0000-4000-8000-000000000050';
  v_subject constant uuid := '00000000-0000-4000-8000-000000000060';
  v_year constant uuid := '00000000-0000-4000-8000-000000000070';
  v_term constant uuid := '00000000-0000-4000-8000-000000000080';
  v_scheme uuid;
  v_plan uuid;
  v_other_plan uuid;
  v_version int;
  v_reply jsonb;
  v_key text;
  v_days jsonb;
  v_new jsonb;
BEGIN
  IF NOT has_function_privilege('edusentia_worker_runtime',
      'public.teaching_library_record_manage(text,jsonb)','EXECUTE') OR
     has_table_privilege('edusentia_worker_runtime',
      'public.teaching_schemes','DELETE') OR
     has_table_privilege('edusentia_worker_runtime',
      'public.teaching_lesson_plans','DELETE') THEN
    RAISE EXCEPTION 'Worker must have protected RPC rights only';
  END IF;
  PERFORM app.set_request_context(v_tenant,v_teacher,'class_teacher',1::smallint);
  v_reply:=public.teaching_library_action('register_scheme',jsonb_build_object(
    'class_id',v_class,'subject_id',v_subject,
    'academic_year_id',v_year,'term_id',v_term,
    'filename','Schedule QA scheme.pdf',
    'file_key','tenants/'||v_tenant||'/teaching-library/schemes/schedule-qa.pdf',
    'checksum',repeat('c',64),'file_size',501));
  v_scheme:=(v_reply->>'id')::uuid;
  PERFORM public.teaching_library_action('weeks_save',jsonb_build_object(
    'scheme_id',v_scheme,'weeks',jsonb_build_array(jsonb_build_object(
      'week_number',2,'teacher_confirmed',true,'source_page',1,
      'curriculum',jsonb_build_object('topic','QA computer parts')))));
  v_days:=jsonb_build_array(
    jsonb_build_object('day_of_week','Tuesday','lesson_date','2026-09-08',
      'session_index',1,'period_start','08:00','period_end','08:40',
      'periods',jsonb_build_array(jsonb_build_object(
        'period_start','08:00','period_end','08:40')),
      'phase1_starter','Original Tuesday starter',
      'phase2_main','Original Tuesday main',
      'phase3_plenary','Original Tuesday reflection'),
    jsonb_build_object('day_of_week','Wednesday','lesson_date','2026-09-09',
      'session_index',1,'period_start','09:00','period_end','09:40',
      'periods',jsonb_build_array(jsonb_build_object(
        'period_start','09:00','period_end','09:40')),
      'phase1_starter','Original Wednesday starter',
      'phase2_main','Original Wednesday main',
      'phase3_plenary','Original Wednesday reflection'));
  v_reply:=public.teaching_library_action('plan_save',jsonb_build_object(
    'scheme_id',v_scheme,'week_number',2,'session_index',1,
    'lesson_date','2026-09-08',
    'lesson_content',jsonb_build_object('topic','QA computer parts',
      'daily_sessions',v_days)));
  v_plan:=(v_reply->>'id')::uuid;
  v_version:=(v_reply->>'version')::integer;
  -- A scheme referenced by even a draft must never have its R2 file deleted.
  BEGIN
    PERFORM public.teaching_library_record_manage('scheme_authorize',
      jsonb_build_object('id',v_scheme));
    RAISE EXCEPTION 'Linked scheme was authorized for removal';
  EXCEPTION WHEN SQLSTATE '23503' THEN NULL; END;

  -- Teacher can edit only their own assigned, still-editable week.
  PERFORM app.set_request_context(v_tenant,v_unassigned,'class_teacher',1::smallint);
  BEGIN
    PERFORM public.teaching_library_record_manage('schedule_update',
      jsonb_build_object('id',v_plan,'expected_version',v_version,
        'daily_sessions',v_days));
    RAISE EXCEPTION 'Unassigned teacher edited someone else''s schedule';
  EXCEPTION WHEN SQLSTATE '42501' THEN NULL; END;
  PERFORM app.set_request_context(v_other,v_teacher,'class_teacher',1::smallint);
  BEGIN
    PERFORM public.teaching_library_record_manage('plan_delete',
      jsonb_build_object('id',v_plan,'expected_version',v_version));
    RAISE EXCEPTION 'Cross-tenant actor deleted the plan';
  EXCEPTION WHEN SQLSTATE '42501' THEN NULL; END;
  PERFORM app.set_request_context(v_tenant,v_teacher,'class_teacher',1::smallint);
  v_new:=jsonb_build_array(
    v_days->0,
    jsonb_build_object('day_of_week','Friday','lesson_date','2026-09-11',
      'session_index',1,'periods','[]'::jsonb,
      'phase1_starter','Continue from Tuesday',
      'phase2_main','Practise in groups',
      'phase3_plenary','Explain the new idea'));
  BEGIN
    PERFORM public.teaching_library_record_manage('schedule_update',
      jsonb_build_object('id',v_plan,'expected_version',v_version,
        'daily_sessions',jsonb_build_array(v_days->0,v_days->0)));
    RAISE EXCEPTION 'Repeated days were accepted';
  EXCEPTION WHEN SQLSTATE '22023' THEN NULL; END;
  BEGIN
    PERFORM public.teaching_library_record_manage('schedule_update',
      jsonb_build_object('id',v_plan,'expected_version',v_version,
        'daily_sessions',jsonb_build_array(
          jsonb_set(v_days->0,'{lesson_date}','"2026-10-13"'::jsonb))));
    RAISE EXCEPTION 'Date outside the confirmed week was accepted';
  EXCEPTION WHEN SQLSTATE '22023' THEN NULL; END;
  v_reply:=public.teaching_library_record_manage('schedule_update',
    jsonb_build_object('id',v_plan,'expected_version',v_version,'daily_sessions',v_new));
  IF (v_reply->>'updated')::boolean IS DISTINCT FROM true OR
      (SELECT lesson_content->'daily_sessions'->1->>'day_of_week'
        FROM public.teaching_lesson_plans WHERE id=v_plan)<>'Friday' OR
      (SELECT count(*) FROM public.teaching_lesson_events
        WHERE lesson_plan_id=v_plan AND event_type='schedule_changed')<>1 THEN
    RAISE EXCEPTION 'Week reschedule or audit failed';
  END IF;
  BEGIN
    PERFORM public.teaching_library_record_manage('plan_delete',
      jsonb_build_object('id',v_plan,'expected_version',v_version));
    RAISE EXCEPTION 'Stale version was allowed to delete';
  EXCEPTION WHEN SQLSTATE '40001' THEN NULL; END;
  SELECT version INTO v_version FROM public.teaching_lesson_plans WHERE id=v_plan;
  v_reply:=public.teaching_library_record_manage('plan_delete',
    jsonb_build_object('id',v_plan,'expected_version',v_version));
  IF (v_reply->>'deleted')::boolean IS DISTINCT FROM true OR EXISTS(
      SELECT 1 FROM public.teaching_lesson_plans WHERE id=v_plan) OR
     EXISTS(SELECT 1 FROM public.teaching_lesson_events WHERE lesson_plan_id=v_plan) OR
     (SELECT count(*) FROM public.teaching_library_deletion_audit
       WHERE item_id=v_plan AND item_kind='plan')<>1 THEN
    RAISE EXCEPTION 'Draft plan or child-event deletion and minimal audit failed';
  END IF;
  -- Approved plan requires leadership, not a teacher's Delete button.
  v_reply:=public.teaching_library_action('plan_save',jsonb_build_object(
    'scheme_id',v_scheme,'week_number',2,'session_index',1,
    'lesson_date','2026-09-08',
    'lesson_content',jsonb_build_object('topic','Approved QA plan')));
  v_other_plan:=(v_reply->>'id')::uuid;
  PERFORM public.teaching_library_action('submit',jsonb_build_object('id',v_other_plan));
  SELECT version INTO v_version FROM public.teaching_lesson_plans WHERE id=v_other_plan;
  BEGIN
    PERFORM public.teaching_library_record_manage('plan_delete',
      jsonb_build_object('id',v_other_plan,'expected_version',v_version));
    RAISE EXCEPTION 'Teacher removed a submitted lesson';
  EXCEPTION WHEN SQLSTATE '42501' THEN NULL; END;
  PERFORM app.set_request_context(v_tenant,v_principal,'principal',2::smallint);
  PERFORM public.teaching_library_action('review',jsonb_build_object(
    'id',v_other_plan,'decision','approved','note','Approved on disposable QA'));
  SELECT version INTO v_version FROM public.teaching_lesson_plans WHERE id=v_other_plan;
  PERFORM public.teaching_library_record_manage('plan_delete',
    jsonb_build_object('id',v_other_plan,'expected_version',v_version));
  IF EXISTS(SELECT 1 FROM public.teaching_lesson_plans WHERE id=v_other_plan) OR
     (SELECT count(*) FROM public.teaching_library_deletion_audit
       WHERE item_id=v_other_plan AND item_kind='plan')<>1 THEN
    RAISE EXCEPTION 'Leadership did not fully remove approved lesson or audit receipt';
  END IF;

  -- Scheme R2 authorization/finalization uses exact key and same tenant.
  PERFORM app.set_request_context(v_tenant,v_unassigned,'class_teacher',1::smallint);
  BEGIN
    PERFORM public.teaching_library_record_manage('scheme_authorize',
      jsonb_build_object('id',v_scheme));
    RAISE EXCEPTION 'Unassigned teacher could delete another uploader''s scheme';
  EXCEPTION WHEN SQLSTATE '42501' THEN NULL; END;
  PERFORM app.set_request_context(v_tenant,v_teacher,'class_teacher',1::smallint);
  v_reply:=public.teaching_library_record_manage('scheme_authorize',
    jsonb_build_object('id',v_scheme));
  v_key:=v_reply->>'key';
  IF v_key IS DISTINCT FROM
    'tenants/'||v_tenant||'/teaching-library/schemes/schedule-qa.pdf' THEN
    RAISE EXCEPTION 'Scheme authorization returned an unexpected R2 key';
  END IF;
  BEGIN
    PERFORM public.teaching_library_record_manage('scheme_finalize',
      jsonb_build_object('id',v_scheme,'expected_key','tampered-file-key'));
    RAISE EXCEPTION 'Unauthorized scheme file key finalized';
  EXCEPTION WHEN SQLSTATE '40001' THEN NULL; END;
  v_reply:=public.teaching_library_record_manage('scheme_finalize',
    jsonb_build_object('id',v_scheme,'expected_key',v_key));
  IF (v_reply->>'deleted')::boolean IS DISTINCT FROM true OR EXISTS(
      SELECT 1 FROM public.teaching_schemes WHERE id=v_scheme) OR EXISTS(
      SELECT 1 FROM public.teaching_scheme_weeks WHERE scheme_id=v_scheme) OR
     (SELECT count(*) FROM public.teaching_library_deletion_audit
       WHERE item_id=v_scheme AND item_kind='scheme')<>1 THEN
    RAISE EXCEPTION 'Scheme and extracted weeks did not delete completely';
  END IF;
  RAISE NOTICE 'TEACHER_WEEKLY_SCHEDULE_AND_SAFE_DELETION_QA=PASS';
END $qa$;
COMMIT;
