-- 0098. Tenant-scoped weekly schedule revision and authenticated permanent
-- deletion of lesson-plan rows and uploaded schemes. Neon-only migration.
-- No teacher or browser is granted direct DELETE on any table.
BEGIN;

ALTER TABLE public.teaching_library_deletion_audit
  DROP CONSTRAINT IF EXISTS teaching_library_deletion_audit_item_kind_check;
ALTER TABLE public.teaching_library_deletion_audit
  ADD CONSTRAINT teaching_library_deletion_audit_item_kind_check
  CHECK (item_kind IN ('resource','template','plan','scheme'));

ALTER TABLE public.teaching_lesson_events
  DROP CONSTRAINT IF EXISTS teaching_lesson_events_event_type_check;
ALTER TABLE public.teaching_lesson_events
  ADD CONSTRAINT teaching_lesson_events_event_type_check
  CHECK (event_type IN ('generated','edited','submitted','changes_requested',
    'approved','archived','exported','schedule_changed'));

CREATE OR REPLACE FUNCTION public.teaching_library_record_manage(
  p_action text, p_payload jsonb DEFAULT '{}'::jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public','app','auth','pg_catalog'
AS $body$
DECLARE
  v_tenant uuid := app.current_tenant_id();
  v_actor uuid := auth.uid();
  v_role text := coalesce(public.current_app_role()::text,'');
  v_lead boolean;
  v_id uuid;
  v_plan public.teaching_lesson_plans%rowtype;
  v_scheme public.teaching_schemes%rowtype;
  v_date date;
  v_first date;
  v_prior_date date;
  v_first_day text;
  v_begin date;
  v_end date;
  v_days jsonb;
  v_day jsonb;
  v_period jsonb;
  v_periods jsonb;
  v_start time;
  v_stop time;
  v_first_start time;
  v_first_stop time;
  v_content jsonb;
  v_previous jsonb;
  v_expected integer;
  v_count integer;
  v_rows integer;
  v_key text;
  v_seen date[] := ARRAY[]::date[];
BEGIN
  IF v_tenant IS NULL OR v_actor IS NULL OR
     v_role NOT IN ('system_admin','principal','class_teacher','subject_teacher') THEN
    RAISE EXCEPTION 'Teacher Library authentication is required' USING errcode='42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app.tenants t WHERE t.id=v_tenant) THEN
    RAISE EXCEPTION 'School tenant context is invalid' USING errcode='42501';
  END IF;
  IF NOT public.license_write_allowed() THEN
    RAISE EXCEPTION 'School licence is read-only' USING errcode='42501';
  END IF;
  v_lead := v_role IN ('system_admin','principal');
  IF NOT v_lead AND NOT coalesce(
      (SELECT x.enabled FROM public.teaching_library_settings x
        WHERE x.tenant_id=v_tenant),false) THEN
    RAISE EXCEPTION 'Teacher Library is disabled' USING errcode='42501';
  END IF;
  IF p_payload IS NULL OR jsonb_typeof(p_payload)<>'object' THEN
    RAISE EXCEPTION 'Expected a JSON object' USING errcode='22023';
  END IF;
  v_id := public.safe_uuid(p_payload->>'id');
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'Select a valid lesson or uploaded scheme' USING errcode='22023';
  END IF;

  IF p_action IN ('plan_delete','schedule_update') THEN
    SELECT * INTO v_plan FROM public.teaching_lesson_plans p
      WHERE p.id=v_id AND p.tenant_id=v_tenant FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Lesson not found in this school' USING errcode='P0002';
    END IF;
    IF NOT v_lead AND (v_plan.teacher_profile_id<>v_actor OR
       NOT public.teaching_library_assigned(v_plan.class_id,v_plan.subject_id)) THEN
      RAISE EXCEPTION 'Lesson belongs to a different teacher or class' USING errcode='42501';
    END IF;
    v_expected := nullif(p_payload->>'expected_version','')::integer;
    IF v_expected IS NULL OR v_expected<>v_plan.version THEN
      RAISE EXCEPTION 'Lesson changed elsewhere; refresh before continuing' USING errcode='40001';
    END IF;
    IF p_action='plan_delete' THEN
      IF NOT v_lead AND v_plan.status NOT IN ('draft','changes_requested') THEN
        RAISE EXCEPTION 'School leadership must remove a submitted or approved lesson' USING errcode='42501';
      END IF;
      DELETE FROM public.teaching_lesson_plans p
        WHERE p.id=v_id AND p.tenant_id=v_tenant;
      GET DIAGNOSTICS v_rows=ROW_COUNT;
      IF v_rows<>1 THEN
        RAISE EXCEPTION 'Lesson deletion was not completed' USING errcode='40001';
      END IF;
      -- Child review events cascade; a minimal immutable deletion receipt remains.
      INSERT INTO public.teaching_library_deletion_audit
        (tenant_id,item_kind,item_id,actor_profile_id)
      VALUES (v_tenant,'plan',v_id,v_actor);
      RETURN jsonb_build_object('ok',true,'deleted',true,'id',v_id,'kind','plan');
    END IF;

    IF v_plan.status NOT IN ('draft','changes_requested') OR
       v_plan.teacher_profile_id<>v_actor OR
       NOT public.teaching_library_assigned(v_plan.class_id,v_plan.subject_id) THEN
      RAISE EXCEPTION 'Only the assigned teacher may reschedule an editable draft'
        USING errcode='42501';
    END IF;
    IF jsonb_typeof(v_plan.lesson_content->'daily_sessions')<>'array' THEN
      RAISE EXCEPTION 'Rescheduling is available for combined weekly drafts only'
        USING errcode='22023';
    END IF;
    v_days := p_payload->'daily_sessions';
    IF jsonb_typeof(v_days)<>'array' OR jsonb_array_length(v_days) NOT BETWEEN 1 AND 5 THEN
      RAISE EXCEPTION 'Select 1 to 5 teaching days' USING errcode='22023';
    END IF;
    SELECT date_trunc('week',t.start_date)::date+(v_plan.week_number-1)*7,
           t.end_date
      INTO v_begin,v_end
      FROM public.terms t WHERE t.id=v_plan.term_id AND t.deleted_at IS NULL;
    IF v_begin IS NULL THEN
      RAISE EXCEPTION 'Academic term is unavailable' USING errcode='22023';
    END IF;
    v_previous := v_plan.lesson_content->'daily_sessions';
    FOR v_day IN SELECT value FROM jsonb_array_elements(v_days) LOOP
      IF jsonb_typeof(v_day)<>'object' OR
         jsonb_typeof(v_day->'phase1_starter')<>'string' OR
         jsonb_typeof(v_day->'phase2_main')<>'string' OR
         jsonb_typeof(v_day->'phase3_plenary')<>'string' THEN
        RAISE EXCEPTION 'Every day must contain Starter, Main and Plenary text'
          USING errcode='22023';
      END IF;
      v_date := nullif(v_day->>'lesson_date','')::date;
      IF v_date IS NULL OR v_date < v_begin OR v_date > v_begin+6 OR v_date > v_end OR
         v_date < (SELECT t.start_date FROM public.terms t WHERE t.id=v_plan.term_id) THEN
        RAISE EXCEPTION 'Selected lesson date is outside its scheme week or term'
          USING errcode='22023';
      END IF;
      IF v_date=ANY(v_seen) OR to_char(v_date,'FMDay') NOT IN
         ('Monday','Tuesday','Wednesday','Thursday','Friday') OR
         v_day->>'day_of_week'<>to_char(v_date,'FMDay') THEN
        RAISE EXCEPTION 'Lesson dates must be unique, correctly labelled school weekdays'
          USING errcode='22023';
      END IF;
      v_seen := array_append(v_seen,v_date);
      IF v_prior_date IS NOT NULL AND v_date<=v_prior_date THEN
        RAISE EXCEPTION 'Lesson dates must be in chronological order'
          USING errcode='22023';
      END IF;
      IF jsonb_typeof(v_day->'periods')<>'array' OR
         jsonb_array_length(v_day->'periods')>12 THEN
        RAISE EXCEPTION 'Use a valid list of teaching periods for each day'
          USING errcode='22023';
      END IF;
      FOR v_period IN SELECT value FROM jsonb_array_elements(v_day->'periods') LOOP
        v_start := nullif(v_period->>'period_start','')::time;
        v_stop := nullif(v_period->>'period_end','')::time;
        IF v_start IS NULL OR v_stop IS NULL OR v_stop<=v_start THEN
          RAISE EXCEPTION 'Every teaching period must have a valid start and finish'
            USING errcode='22023';
        END IF;
      END LOOP;
      v_prior_date:=v_date;
      IF v_first IS NULL THEN
        v_first:=v_date;
        v_first_day:=v_day->>'day_of_week';
        v_first_start:=nullif(v_day->>'period_start','')::time;
        v_first_stop:=nullif(v_day->>'period_end','')::time;
      END IF;
    END LOOP;
    IF EXISTS(
      SELECT 1 FROM public.teaching_lesson_plans x
      WHERE x.tenant_id=v_tenant AND x.scheme_id=v_plan.scheme_id
        AND x.id<>v_id AND x.lesson_date=v_first
        AND x.session_index=v_plan.session_index
    ) THEN
      RAISE EXCEPTION 'Another lesson already uses the new first day and session'
        USING errcode='23505';
    END IF;
    v_content := jsonb_set(v_plan.lesson_content,'{daily_sessions}',v_days);
    IF length(v_content::text)>18000 THEN
      RAISE EXCEPTION 'The complete weekly plan exceeds the storage limit'
        USING errcode='22023';
    END IF;
    UPDATE public.teaching_lesson_plans p SET
      lesson_content=v_content,lesson_date=v_first,day_of_week=v_first_day,
      period_start=v_first_start,period_end=v_first_stop,
      version=version+1,updated_at=now()
      WHERE p.id=v_id AND p.tenant_id=v_tenant
      RETURNING version INTO v_expected;
    INSERT INTO public.teaching_lesson_events
      (tenant_id,lesson_plan_id,actor_id,event_type,note)
    VALUES (v_tenant,v_id,v_actor,'schedule_changed',
      left('Teaching days updated from '||
        coalesce((SELECT string_agg(j.item->>'lesson_date',', ' ORDER BY j.item->>'lesson_date')
          FROM jsonb_array_elements(v_previous) AS j(item)),'')||
        ' to '||array_to_string(v_seen,', '),1000));
    RETURN jsonb_build_object('ok',true,'id',v_id,'version',v_expected,'updated',true);
  END IF;

  IF p_action IN ('scheme_authorize','scheme_finalize') THEN
    SELECT * INTO v_scheme FROM public.teaching_schemes s
      WHERE s.id=v_id AND s.tenant_id=v_tenant FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Scheme not found in this school' USING errcode='P0002';
    END IF;
    IF NOT v_lead AND (v_scheme.teacher_profile_id<>v_actor OR
      NOT public.teaching_library_assigned(v_scheme.class_id,v_scheme.subject_id)) THEN
      RAISE EXCEPTION 'Only this scheme uploader or school leadership may delete it'
        USING errcode='42501';
    END IF;
    IF EXISTS(
      SELECT 1 FROM public.teaching_lesson_plans p
      WHERE p.tenant_id=v_tenant AND p.scheme_id=v_id
    ) THEN
      RAISE EXCEPTION 'Delete or retain linked lesson plans before deleting this scheme'
        USING errcode='23503';
    END IF;
    v_key:=v_scheme.file_key;
    IF p_action='scheme_authorize' THEN
      RETURN jsonb_build_object('ok',true,'key',v_key,'id',v_id,'kind','scheme');
    END IF;
    IF v_key IS DISTINCT FROM p_payload->>'expected_key' THEN
      RAISE EXCEPTION 'Scheme file changed during deletion; retry' USING errcode='40001';
    END IF;
    DELETE FROM public.teaching_schemes s
      WHERE s.id=v_id AND s.tenant_id=v_tenant AND s.file_key=v_key;
    GET DIAGNOSTICS v_rows=ROW_COUNT;
    IF v_rows<>1 THEN
      RAISE EXCEPTION 'Scheme deletion was not completed; retry' USING errcode='40001';
    END IF;
    -- Saved extracted weeks cascade through their FK; all lesson FKs were
    -- checked and cannot be bypassed by this function.
    INSERT INTO public.teaching_library_deletion_audit
      (tenant_id,item_kind,item_id,actor_profile_id)
    VALUES(v_tenant,'scheme',v_id,v_actor);
    RETURN jsonb_build_object('ok',true,'id',v_id,'kind','scheme','deleted',true);
  END IF;
  RAISE EXCEPTION 'Unsupported Teacher Library record action' USING errcode='22023';
END
$body$;

REVOKE ALL ON FUNCTION public.teaching_library_record_manage(text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.teaching_library_record_manage(text,jsonb)
  TO edusentia_worker_runtime;

INSERT INTO app.schema_migrations(version)
  VALUES('0098_teacher_library_schedule_and_deletion')
  ON CONFLICT DO NOTHING;
COMMIT;
