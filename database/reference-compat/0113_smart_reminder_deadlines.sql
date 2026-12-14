-- Smart academic reminders, read-only and tenant-scoped. No reminder delivery
-- or production tenant mutation is authorized by installing this function.
BEGIN;
DO $preflight$
BEGIN
  IF to_regclass('public.academic_period_controls') IS NULL OR
     NOT EXISTS (SELECT FROM app.schema_migrations WHERE version='0112_smart_push_fcm_dispatch') OR
     to_regclass('public.sba_entry_scopes') IS NULL OR
     to_regclass('public.school_closures') IS NULL OR
     to_regprocedure('public.can_score_class_subject_scope(uuid,uuid,uuid)') IS NULL
  THEN RAISE EXCEPTION 'SMART_REMINDER_DEPENDENCY_MISSING' USING ERRCODE='55000'; END IF;
END $preflight$;
CREATE OR REPLACE FUNCTION public.smart_reminder_preview()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public','auth','pg_temp'
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_role text := public.current_app_role()::text;
  v_day date := (now() AT TIME ZONE 'Africa/Accra')::date;
  v_time time := (now() AT TIME ZONE 'Africa/Accra')::time;
  v_items jsonb := '[]'::jsonb;
  v record;
BEGIN
  IF v_actor IS NULL OR v_role IS NULL OR v_role NOT IN ('class_teacher','subject_teacher') THEN
    RETURN v_items;
  END IF;
  -- Unmarked is never interpreted as absent. Class teacher only; no holidays.
  IF v_role='class_teacher' AND extract(isodow FROM v_day)::int BETWEEN 1 AND 5 THEN
    FOR v IN
      SELECT c.id class_id,c.name::text class_name,t.id term_id,
             tally.expected_count,tally.marked_count,pc.attendance_deadline
        FROM public.classes c
        JOIN public.terms t ON t.is_active AND t.deleted_at IS NULL
        LEFT JOIN public.academic_period_controls pc ON pc.term_id=t.id
        CROSS JOIN LATERAL (
          SELECT count(*)::int expected_count,
                 count(*) FILTER (
                   WHERE EXISTS (
                     SELECT 1 FROM public.class_attendance_registers r
                      JOIN public.student_attendance_entries a ON a.register_id=r.id
                      WHERE r.term_id=t.id AND r.class_id=c.id
                        AND r.attendance_date=v_day AND a.enrollment_id=e.id
                   )
                 )::int marked_count
            FROM public.enrollments e
            JOIN public.students st ON st.id=e.student_id
              AND st.deleted_at IS NULL AND st.status='active'
           WHERE e.class_id=c.id AND e.academic_year_id=t.academic_year_id
             AND e.active AND e.deleted_at IS NULL
        ) tally
       WHERE NOT coalesce(pc.attendance_locked,false)
         AND (pc.attendance_deadline IS NULL OR pc.attendance_deadline>now())
         AND c.class_teacher_id=v_actor AND c.active AND c.deleted_at IS NULL
         AND v_day BETWEEN coalesce(t.start_date,v_day) AND coalesce(t.end_date,v_day)
         AND tally.expected_count>0 AND tally.marked_count<tally.expected_count
         AND NOT EXISTS(SELECT 1 FROM public.school_closures h WHERE h.term_id=t.id
           AND h.deleted_at IS NULL AND v_day BETWEEN h.start_date AND h.end_date)
       ORDER BY c.name LIMIT 12
    LOOP
      v_items := v_items || jsonb_build_array(jsonb_build_object(
        'kind','attendance','view','attendance','classId',v.class_id,'termId',v.term_id,
        'title',CASE WHEN v.marked_count=0 THEN 'Attendance register not marked'
                     ELSE 'Incomplete attendance register' END,
        'body',CASE WHEN v.marked_count=0
                  THEN v.class_name||' attendance is still unmarked today.'
                  ELSE v.class_name||' attendance is incomplete: '||
                       v.marked_count::text||' of '||v.expected_count::text||
                       ' learner records marked today.' END,
        'missingCount',v.expected_count-v.marked_count,
        'due',v_time >= time '15:00' OR coalesce(v.attendance_deadline<=now()+interval '1 hour',false),
        'reminderKey','attendance:'||v.term_id::text||':'||v.class_id::text||':'||v_day::text));
    END LOOP;
  END IF;
  -- Include untouched authorized scopes only near an explicit deadline.
  FOR v IN
    SELECT sc.term_id,sc.class_id,sc.subject_id,c.name::text class_name,
           s.name::text subject_name,progress.incomplete_count,progress.last_saved_at,pc.score_entry_deadline
      FROM public.sba_entry_scopes sc
      JOIN public.sba_entry_settings config ON config.tenant_id=sc.tenant_id AND config.enabled
      JOIN public.terms t ON t.id=sc.term_id AND t.is_active AND t.deleted_at IS NULL
      LEFT JOIN public.academic_period_controls pc ON pc.term_id=t.id
      JOIN public.classes c ON c.id=sc.class_id AND c.active AND c.deleted_at IS NULL
      JOIN public.subjects s ON s.id=sc.subject_id AND s.active AND s.deleted_at IS NULL
      LEFT JOIN public.sba_score_submissions sub ON sub.tenant_id=sc.tenant_id
        AND sub.term_id=sc.term_id AND sub.class_id=sc.class_id AND sub.subject_id=sc.subject_id
      CROSS JOIN LATERAL (
        SELECT
          (SELECT count(*)::int FROM public.enrollments e
           JOIN public.students st ON st.id=e.student_id
           LEFT JOIN public.student_reports r ON r.enrollment_id=e.id AND r.term_id=sc.term_id
             AND r.deleted_at IS NULL
           LEFT JOIN public.subject_results sr ON sr.report_id=r.id AND sr.subject_id=sc.subject_id AND sr.scheme_id=sc.scheme_id
           WHERE e.class_id=sc.class_id AND e.academic_year_id=t.academic_year_id
             AND e.active AND e.deleted_at IS NULL AND st.deleted_at IS NULL AND st.status::text='active'
             AND EXISTS(SELECT 1 FROM public.assessment_components ac
               WHERE ac.scheme_id=sc.scheme_id AND ac.required
                 AND NOT EXISTS(SELECT 1 FROM public.assessment_score_entries se
                   WHERE se.subject_result_id=sr.id AND se.component_id=ac.id))
          ) incomplete_count,
          (SELECT max(se.updated_at) FROM public.enrollments e
           JOIN public.student_reports r ON r.enrollment_id=e.id AND r.term_id=sc.term_id
             AND r.deleted_at IS NULL
           JOIN public.subject_results sr ON sr.report_id=r.id AND sr.subject_id=sc.subject_id AND sr.scheme_id=sc.scheme_id
           JOIN public.assessment_score_entries se ON se.subject_result_id=sr.id
           WHERE e.class_id=sc.class_id AND e.academic_year_id=t.academic_year_id
             AND e.active AND e.deleted_at IS NULL) last_saved_at
      ) progress
     WHERE sc.tenant_id=app.current_tenant_id()
       AND v_day BETWEEN coalesce(t.start_date,v_day) AND coalesce(t.end_date,v_day)
       AND (sub.status IS NULL OR sub.status IN ('draft','changes_requested'))
       AND public.can_score_class_subject_scope(sc.class_id,sc.subject_id,sc.term_id)
       AND progress.incomplete_count > 0 AND NOT coalesce(pc.scores_locked,false)
       AND (pc.score_entry_deadline IS NULL OR pc.score_entry_deadline>now())
       AND (progress.last_saved_at IS NOT NULL OR pc.score_entry_deadline<=now()+interval '24 hours')
     ORDER BY progress.last_saved_at,c.name,s.name LIMIT 20
  LOOP
    v_items := v_items || jsonb_build_array(jsonb_build_object(
      'kind','sba','view','sba_scores','classId',v.class_id,'subjectId',v.subject_id,
      'termId',v.term_id,'title','Incomplete SBA score entries',
      'body',v.class_name||' / '||v.subject_name||' has '||
        v.incomplete_count::text||' learner records needing completion.',
      'due',coalesce(v.last_saved_at <= now()-interval '24 hours',false)
        OR coalesce(v.score_entry_deadline<=now()+interval '24 hours',false),
      'reminderKey','sba:'||v.term_id::text||':'||v.class_id::text||':'||v.subject_id::text));
  END LOOP;
  RETURN v_items;
END $function$;
REVOKE ALL ON FUNCTION public.smart_reminder_preview() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.smart_reminder_preview() TO edusentia_worker_runtime;
INSERT INTO app.schema_migrations(version)
VALUES ('0113_smart_reminder_deadlines') ON CONFLICT DO NOTHING;
COMMIT;
