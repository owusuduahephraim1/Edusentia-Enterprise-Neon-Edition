-- Read-only Teacher Library migration post-install verification (Neon tenant databases).
-- Usage (with a Neon tenant owner/maintenance role):
--   psql "$TARGET_DATABASE_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/verify-teacher-library-readonly.sql
-- Fails closed if migrations, RLS or Worker RPC privileges are wrong.
-- This script performs no writes and does not modify the Supabase certified reference.
DO $teacher_library_verify$
DECLARE
  v_name text;
  v_version text;
  v_table_oid oid;
  v_rls boolean;
BEGIN
  FOREACH v_version IN ARRAY ARRAY[
    '0089_teacher_planning_library',
    '0090_teacher_planning_library_api',
    '0091_teacher_library_resources_ai_archive',
    '0092_teacher_library_permanent_file_deletion',
    '0093_teacher_template_removal_requests',
    '0098_teacher_library_schedule_and_deletion',
    '0099_teacher_lesson_approved_historical_removal'
  ] LOOP
    IF NOT EXISTS (SELECT 1 FROM app.schema_migrations m WHERE m.version=v_version) THEN
      RAISE EXCEPTION 'Teacher Library migration % is missing',v_version;
    END IF;
  END LOOP;

  FOREACH v_name IN ARRAY ARRAY[
    'teaching_library_settings','teaching_schemes','teaching_scheme_weeks',
    'teaching_templates','teaching_lesson_plans','teaching_lesson_events',
    'teaching_resources','teaching_ai_usage','teaching_library_deletion_audit',
    'teaching_template_removal_requests'
  ] LOOP
    SELECT c.oid,c.relrowsecurity INTO v_table_oid,v_rls
      FROM pg_catalog.pg_class c
      JOIN pg_catalog.pg_namespace n ON c.relnamespace=n.oid
      WHERE n.nspname='public' AND c.relname=v_name AND c.relkind='r';
    IF v_table_oid IS NULL OR NOT v_rls THEN
      RAISE EXCEPTION 'Table missing or RLS disabled: %',v_name;
    END IF;
    IF has_table_privilege('edusentia_worker_runtime',v_table_oid,'SELECT') OR
      has_table_privilege('edusentia_worker_runtime',v_table_oid,'INSERT') OR
      has_table_privilege('edusentia_worker_runtime',v_table_oid,'UPDATE') OR
      has_table_privilege('edusentia_worker_runtime',v_table_oid,'DELETE') THEN
      RAISE EXCEPTION 'Direct Worker table grants present: %',v_name;
    END IF;
  END LOOP;

  IF NOT has_function_privilege('edusentia_worker_runtime',
       'public.teaching_library_action(text,jsonb)','EXECUTE') OR
     NOT has_function_privilege('edusentia_worker_runtime',
       'public.teaching_library_extra_action(text,jsonb)','EXECUTE') OR
     NOT has_function_privilege('edusentia_worker_runtime',
       'public.teaching_library_file_delete(text,jsonb)','EXECUTE') OR
     NOT has_function_privilege('edusentia_worker_runtime',
       'public.teaching_template_removal_request(text,jsonb)','EXECUTE') THEN
    RAISE EXCEPTION 'Teacher Library Worker RPC grants are missing';
  END IF;
  IF NOT has_function_privilege('edusentia_worker_runtime',
        'public.teaching_library_plan_removal(text,jsonb)','EXECUTE') THEN
    RAISE EXCEPTION 'Teacher Library approved lesson removal RPC grant is missing';
  END IF;
  IF has_table_privilege('edusentia_worker_runtime',
        'public.teaching_lesson_deletion_requests','DELETE') THEN
    RAISE EXCEPTION 'Worker must never delete approved lesson requests directly';
  END IF;
  IF NOT has_function_privilege('edusentia_worker_runtime',
        'public.teaching_library_record_manage(text,jsonb)','EXECUTE') THEN
    RAISE EXCEPTION 'Teacher Library record management RPC grant is missing';
  END IF;
END $teacher_library_verify$;
