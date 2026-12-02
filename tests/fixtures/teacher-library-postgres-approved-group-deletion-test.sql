-- Disposable PostgreSQL only. Guard approved plan deletion by school leadership.
BEGIN;
DO $checks$
DECLARE
  tenant_id constant uuid := '00000000-0000-4000-8000-000000000010';
  outsider constant uuid := '00000000-0000-4000-8000-000000000099';
  teacher_id constant uuid := '00000000-0000-4000-8000-000000000020';
  principal_id constant uuid := '00000000-0000-4000-8000-000000000030';
  other_teacher constant uuid := '00000000-0000-4000-8000-000000000040';
  class_id constant uuid := '00000000-0000-4000-8000-000000000050';
  subject_id constant uuid := '00000000-0000-4000-8000-000000000060';
  year_id constant uuid := '00000000-0000-4000-8000-000000000070';
  term_id constant uuid := '00000000-0000-4000-8000-000000000080';
  scheme_id uuid;
  plan_a uuid;
  plan_b uuid;
  plan_c uuid;
  request_id uuid;
  group_req uuid;
  versions jsonb;
  response jsonb;
  plan_version int;
  cnt int;
BEGIN
  IF NOT has_function_privilege('edusentia_worker_runtime',
      'public.teaching_library_plan_removal(text,jsonb)','EXECUTE') OR
     has_table_privilege('edusentia_worker_runtime',
      'public.teaching_lesson_deletion_requests','DELETE') THEN
    RAISE EXCEPTION 'Only the protected RPC may manage school deletion requests';
  END IF;
  PERFORM app.set_request_context(tenant_id,teacher_id,'class_teacher',1::smallint);
  response:=public.teaching_library_action('register_scheme',jsonb_build_object(
    'class_id',class_id,'subject_id',subject_id,
    'academic_year_id',year_id,'term_id',term_id,
    'filename','Approved deletion request QA.pdf',
    'file_key','tenants/'||tenant_id||'/teaching-library/schemes/group-removal-qa.pdf',
    'checksum',repeat('f',64),'file_size',260));
  scheme_id:=(response->>'id')::uuid;
  PERFORM public.teaching_library_action('weeks_save',jsonb_build_object(
    'scheme_id',scheme_id,'weeks',jsonb_build_array(jsonb_build_object(
      'week_number',3,'teacher_confirmed',true,'source_page',1,
      'curriculum',jsonb_build_object('topic','QA school ICT')))));
  response:=public.teaching_library_action('plan_save',jsonb_build_object(
    'scheme_id',scheme_id,'week_number',3,'session_index',1,
    'lesson_date','2026-09-21','lesson_content',
    jsonb_build_object('topic','QA approved lesson')));
  plan_a:=(response->>'id')::uuid;
  PERFORM public.teaching_library_action('submit',jsonb_build_object('id',plan_a));
  PERFORM app.set_request_context(tenant_id,principal_id,'principal',2::smallint);
  PERFORM public.teaching_library_action('review',jsonb_build_object(
    'id',plan_a,'decision','approved','note','QA acceptance'));
  SELECT version INTO plan_version FROM public.teaching_lesson_plans WHERE id=plan_a;
  versions:=jsonb_build_array(jsonb_build_object('id',plan_a,'expected_version',plan_version));
  PERFORM app.set_request_context(tenant_id,teacher_id,'class_teacher',1::smallint);
  BEGIN
    PERFORM public.teaching_library_plan_removal('delete_group',jsonb_build_object(
      'scope','single','plans',versions));
    RAISE EXCEPTION 'Teacher directly deleted an approved lesson';
  EXCEPTION WHEN SQLSTATE '42501' THEN NULL; END;
  BEGIN
    PERFORM public.teaching_library_plan_removal('request',jsonb_build_object(
      'scope','single','plans',versions,'reason',''));
    RAISE EXCEPTION 'Empty reason was accepted';
  EXCEPTION WHEN SQLSTATE '22023' THEN NULL; END;
  response:=public.teaching_library_plan_removal('request',jsonb_build_object(
    'scope','single','plans',versions,'reason','Duplicate plan for approved week'));
  request_id:=(response->>'id')::uuid;
  IF response->>'status'<>'pending' OR
    (SELECT count(*) FROM public.teaching_lesson_plans p WHERE p.id=plan_a)<>1 THEN
    RAISE EXCEPTION 'Teacher request must not delete records before leadership review';
  END IF;
  BEGIN
    PERFORM public.teaching_library_plan_removal('request',jsonb_build_object(
      'scope','single','plans',versions,'reason','Duplicate plan for approved week'));
    RAISE EXCEPTION 'Overlapping pending request accepted';
  EXCEPTION WHEN SQLSTATE '23505' THEN NULL; END;
  PERFORM app.set_request_context(outsider,teacher_id,'class_teacher',1::smallint);
  BEGIN
    PERFORM public.teaching_library_plan_removal('list','{}'::jsonb);
    RAISE EXCEPTION 'Cross-school deletion requests visible';
  EXCEPTION WHEN SQLSTATE '42501' THEN NULL; END;
  PERFORM app.set_request_context(tenant_id,other_teacher,'class_teacher',1::smallint);
  BEGIN
    PERFORM public.teaching_library_plan_removal('resolve',jsonb_build_object(
      'id',request_id,'decision','approve'));
    RAISE EXCEPTION 'Other teacher approved deletion';
  EXCEPTION WHEN SQLSTATE '42501' THEN NULL; END;
  PERFORM app.set_request_context(tenant_id,teacher_id,'class_teacher',1::smallint);
  response:=public.teaching_library_plan_removal('list','{}'::jsonb);
  IF jsonb_array_length(response->'plan_deletion_requests')<1 THEN
    RAISE EXCEPTION 'Teacher cannot see own pending deletion request';
  END IF;
  PERFORM app.set_request_context(tenant_id,principal_id,'principal',2::smallint);
  response:=public.teaching_library_plan_removal('resolve',jsonb_build_object(
    'id',request_id,'decision','reject','note','Keep approved lesson'));
  IF response->>'status'<>'rejected' OR NOT EXISTS(
    SELECT 1 FROM public.teaching_lesson_plans WHERE id=plan_a) THEN
    RAISE EXCEPTION 'Leadership rejection failed to preserve approved lesson';
  END IF;
  PERFORM app.set_request_context(tenant_id,teacher_id,'class_teacher',1::smallint);
  response:=public.teaching_library_plan_removal('request',jsonb_build_object(
    'scope','single','plans',versions,'reason','Approved duplicate should be removed'));
  request_id:=(response->>'id')::uuid;
  PERFORM app.set_request_context(tenant_id,principal_id,'principal',2::smallint);
  response:=public.teaching_library_plan_removal('resolve',jsonb_build_object(
    'id',request_id,'decision','approve'));
  IF response->>'status'<>'completed' OR response->>'deleted'<>'true' OR EXISTS(
    SELECT 1 FROM public.teaching_lesson_plans WHERE id=plan_a) OR
    (SELECT count(*) FROM public.teaching_library_deletion_audit
      WHERE tenant_id=tenant_id AND item_id=plan_a AND item_kind='plan')<>1 THEN
    RAISE EXCEPTION 'Leadership approved single deletion did not complete atomically';
  END IF;

  -- Two historic draft rows: one UI grouped deletion must remove both or none.
  PERFORM app.set_request_context(tenant_id,teacher_id,'class_teacher',1::smallint);
  response:=public.teaching_library_action('plan_save',jsonb_build_object(
    'scheme_id',scheme_id,'week_number',3,'session_index',1,
    'lesson_date','2026-09-21','lesson_content',jsonb_build_object('topic','QA Monday')));
  plan_b:=(response->>'id')::uuid;
  response:=public.teaching_library_action('plan_save',jsonb_build_object(
    'scheme_id',scheme_id,'week_number',3,'session_index',1,
    'lesson_date','2026-09-23','lesson_content',jsonb_build_object('topic','QA Wednesday')));
  plan_c:=(response->>'id')::uuid;
  versions:=(SELECT jsonb_agg(jsonb_build_object('id',id,'expected_version',version)
    ORDER BY lesson_date) FROM public.teaching_lesson_plans
    WHERE id IN (plan_b,plan_c));
  BEGIN
    PERFORM public.teaching_library_plan_removal('delete_group',jsonb_build_object(
      'scope','historical_group','plans',jsonb_build_array(
        versions->0,jsonb_set(versions->1,'{expected_version}','999'::jsonb))));
    RAISE EXCEPTION 'Partial history deletion accepted a stale record version';
  EXCEPTION WHEN SQLSTATE '40001' THEN NULL; END;
  IF (SELECT count(*) FROM public.teaching_lesson_plans
      WHERE id IN (plan_b,plan_c))<>2 THEN
    RAISE EXCEPTION 'Group deletion was not atomic';
  END IF;
  response:=public.teaching_library_plan_removal('delete_group',jsonb_build_object(
    'scope','historical_group','plans',versions));
  IF response->>'deleted'<>'true' OR (response->>'count')::int<>2 OR EXISTS(
    SELECT 1 FROM public.teaching_lesson_plans WHERE id IN (plan_b,plan_c)) THEN
    RAISE EXCEPTION 'Historical group did not delete completely';
  END IF;
  RAISE NOTICE 'APPROVED_AND_HISTORICAL_LESSON_REMOVAL_QA=PASS';
END $checks$;
COMMIT;
