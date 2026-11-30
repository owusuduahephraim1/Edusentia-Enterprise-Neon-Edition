-- Teacher Planning Library operational API, private to isolated Neon tenant databases.
-- Supabase remains an unchanged, read-only certified reference.
BEGIN;
ALTER TABLE public.teaching_templates ADD COLUMN IF NOT EXISTS field_boxes jsonb NOT NULL DEFAULT '{}'::jsonb;
CREATE OR REPLACE FUNCTION public.teaching_library_action(p_action text, p_payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public','app','auth','pg_catalog'
AS $body$
DECLARE
  v_tenant uuid := app.current_tenant_id();
  v_actor uuid := auth.uid();
  v_role text := coalesce(public.current_app_role()::text,'');
  v_reviewer boolean;
  v_year uuid;
  v_term uuid;
  v_class uuid;
  v_subject uuid;
  v_scheme_id uuid;
  v_plan_id uuid;
  v_record_id uuid;
  v_key text;
  v_name text;
  v_kind text;
  v_title text;
  v_checksum text;
  v_mime text;
  v_status text;
  v_note text;
  v_date date;
  v_day text;
  v_start time;
  v_end time;
  v_size integer;
  v_index integer;
  v_week integer;
  v_limit integer;
  v_version integer;
  v_count integer := 0;
  v_payload jsonb;
  v_item jsonb;
  v_content jsonb;
  v_scheme public.teaching_schemes%rowtype;
  v_plan public.teaching_lesson_plans%rowtype;
BEGIN
  IF v_tenant IS NULL OR v_actor IS NULL OR v_role NOT IN
    ('system_admin','principal','class_teacher','subject_teacher') THEN
    RAISE EXCEPTION 'Teacher Library sign-in required' USING errcode='42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app.tenants t WHERE t.id=v_tenant) THEN
    RAISE EXCEPTION 'Session tenant does not match this school database' USING errcode='42501';
  END IF;
  v_reviewer := v_role IN ('system_admin','principal');
  IF p_payload IS NULL OR jsonb_typeof(p_payload)<>'object' THEN
    RAISE EXCEPTION 'Expected a JSON object' USING errcode='22023';
  END IF;

  IF p_action='context' THEN
    RETURN jsonb_build_object(
      'actor_id',v_actor,'role',v_role,
      'settings',jsonb_build_object(
        'enabled',coalesce((SELECT s.enabled FROM public.teaching_library_settings s WHERE s.tenant_id=v_tenant),false),
        'max_generation_weeks',coalesce((SELECT s.max_generation_weeks FROM public.teaching_library_settings s WHERE s.tenant_id=v_tenant),14)
      ),
      'academic_years',coalesce((
        SELECT jsonb_agg(jsonb_build_object('id',y.id,'name',y.name,'is_active',y.is_active,'start_date',y.start_date,'end_date',y.end_date)
          ORDER BY y.start_date DESC) FROM public.academic_years y WHERE y.deleted_at IS NULL
      ),'[]'::jsonb),
      'terms',coalesce((
        SELECT jsonb_agg(jsonb_build_object('id',t.id,'academic_year_id',t.academic_year_id,'name',t.name,'start_date',t.start_date,'end_date',t.end_date,'is_active',t.is_active)
          ORDER BY t.start_date DESC) FROM public.terms t WHERE t.deleted_at IS NULL
      ),'[]'::jsonb),
      'assignments',coalesce((
        SELECT jsonb_agg(jsonb_build_object(
          'class_id',c.id,'class_name',c.name,'subject_id',s.id,'subject_name',s.name,
          'teacher_profile_id',cs.teacher_id,'teacher_name',coalesce(nullif(btrim(concat_ws(' ',tr.first_name,tr.last_name)),''),'Teacher'))
          ORDER BY c.name,s.name)
        FROM public.class_subjects cs
        JOIN public.classes c ON c.id=cs.class_id AND c.deleted_at IS NULL
        JOIN public.subjects s ON s.id=cs.subject_id AND s.deleted_at IS NULL
        LEFT JOIN public.teachers tr ON tr.profile_id=cs.teacher_id AND tr.deleted_at IS NULL
        WHERE cs.active AND (v_reviewer OR cs.teacher_id=v_actor)
      ),'[]'::jsonb),
      'schemes',coalesce((
        SELECT jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC)
        FROM (SELECT s.id,s.teacher_profile_id,s.academic_year_id,s.term_id,s.class_id,s.subject_id,
          s.filename,s.extraction_status,s.version,s.created_at,s.updated_at
          FROM public.teaching_schemes s WHERE s.tenant_id=v_tenant
          AND (v_reviewer OR (s.teacher_profile_id=v_actor AND public.teaching_library_assigned(s.class_id,s.subject_id)))
          ORDER BY s.created_at DESC LIMIT 200) x
      ),'[]'::jsonb),
      'weeks',coalesce((
        SELECT jsonb_agg(to_jsonb(x) ORDER BY x.scheme_id,x.week_number)
        FROM (SELECT w.id,w.scheme_id,w.week_number,w.source_page,w.curriculum,w.teacher_confirmed
          FROM public.teaching_scheme_weeks w JOIN public.teaching_schemes s ON s.id=w.scheme_id
          WHERE w.tenant_id=v_tenant AND s.tenant_id=v_tenant
          AND (v_reviewer OR (s.teacher_profile_id=v_actor AND public.teaching_library_assigned(s.class_id,s.subject_id)))
          ORDER BY w.scheme_id,w.week_number LIMIT 2500) x
      ),'[]'::jsonb),
      'templates',coalesce((
        SELECT jsonb_agg(jsonb_build_object('id',x.id,'title',x.title,'mime_type',x.mime_type,'owner_profile_id',x.owner_profile_id,'is_default',x.is_default,'field_boxes',x.field_boxes,'created_at',x.created_at)
          ORDER BY x.is_default DESC,x.created_at DESC)
        FROM public.teaching_templates x WHERE x.tenant_id=v_tenant AND x.is_active
        AND (v_reviewer OR x.owner_profile_id IS NULL OR x.owner_profile_id=v_actor)
      ),'[]'::jsonb),
      'plans',coalesce((
        SELECT jsonb_agg(to_jsonb(x) ORDER BY x.lesson_date,x.session_index)
        FROM (SELECT p.id,p.scheme_id,p.teacher_profile_id,p.template_id,p.academic_year_id,p.term_id,
          p.class_id,p.subject_id,p.week_number,p.lesson_date,p.session_index,p.day_of_week,
          p.period_start,p.period_end,p.lesson_content,p.status,p.version,p.review_notes,p.created_at,p.updated_at
          FROM public.teaching_lesson_plans p WHERE p.tenant_id=v_tenant AND
          (v_reviewer OR (p.teacher_profile_id=v_actor AND public.teaching_library_assigned(p.class_id,p.subject_id)))
          ORDER BY p.lesson_date DESC,p.session_index LIMIT 1200) x
      ),'[]'::jsonb)
    );
  END IF;

  IF p_action='file' THEN
    v_kind := p_payload->>'kind';
    v_record_id := public.safe_uuid(p_payload->>'id');
    IF v_kind='scheme' THEN
      SELECT * INTO v_scheme FROM public.teaching_schemes s
      WHERE s.id=v_record_id AND s.tenant_id=v_tenant
        AND (v_reviewer OR (s.teacher_profile_id=v_actor AND public.teaching_library_assigned(s.class_id,s.subject_id)));
      IF NOT FOUND THEN RAISE EXCEPTION 'Scheme not available' USING errcode='P0002'; END IF;
      RETURN jsonb_build_object('key',v_scheme.file_key,'filename',v_scheme.filename,'mime_type','application/pdf');
    ELSIF v_kind='template' THEN
      SELECT x.image_key,x.title,x.mime_type INTO v_key,v_name,v_mime
      FROM public.teaching_templates x
      WHERE x.id=v_record_id AND x.tenant_id=v_tenant AND x.is_active
        AND (v_reviewer OR x.owner_profile_id IS NULL OR x.owner_profile_id=v_actor);
      IF NOT FOUND THEN RAISE EXCEPTION 'Template not available' USING errcode='P0002'; END IF;
      RETURN jsonb_build_object('key',v_key,'filename',v_name,'mime_type',v_mime);
    END IF;
    RAISE EXCEPTION 'Invalid attachment type' USING errcode='22023';
  END IF;

  IF NOT public.license_write_allowed() THEN
    RAISE EXCEPTION 'The school licence is currently read-only' USING errcode='42501';
  END IF;
  IF NOT v_reviewer AND NOT coalesce(
    (SELECT s.enabled FROM public.teaching_library_settings s WHERE s.tenant_id=v_tenant),false) THEN
    RAISE EXCEPTION 'Teacher Library is disabled by school leadership' USING errcode='42501';
  END IF;

  IF p_action='configure' THEN
    IF NOT v_reviewer THEN RAISE EXCEPTION 'Leadership approval required' USING errcode='42501'; END IF;
    INSERT INTO public.teaching_library_settings(tenant_id,enabled,updated_by,updated_at)
    VALUES(v_tenant,coalesce((p_payload->>'enabled')::boolean,true),v_actor,now())
    ON CONFLICT(tenant_id) DO UPDATE
      SET enabled=EXCLUDED.enabled,updated_by=v_actor,updated_at=now();
    RETURN jsonb_build_object('ok',true);
  END IF;

  IF p_action='can_upload' OR p_action='register_scheme' THEN
    v_class := public.safe_uuid(p_payload->>'class_id');
    v_subject := public.safe_uuid(p_payload->>'subject_id');
    v_year := public.safe_uuid(p_payload->>'academic_year_id');
    v_term := public.safe_uuid(p_payload->>'term_id');
    IF v_class IS NULL OR v_subject IS NULL OR v_year IS NULL OR v_term IS NULL
      OR NOT public.teaching_library_assigned(v_class,v_subject) THEN
      RAISE EXCEPTION 'Select a subject assigned to your teaching account' USING errcode='42501';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.terms t
        WHERE t.id=v_term AND t.academic_year_id=v_year AND t.deleted_at IS NULL
          AND t.start_date IS NOT NULL AND t.end_date IS NOT NULL AND t.end_date>=t.start_date) THEN
      RAISE EXCEPTION 'Select a valid academic year and dated term' USING errcode='22023';
    END IF;
    IF p_action='can_upload' THEN RETURN jsonb_build_object('ok',true); END IF;
    v_name := left(btrim(coalesce(p_payload->>'filename','')),160);
    v_key := coalesce(p_payload->>'file_key','');
    v_checksum := coalesce(p_payload->>'checksum','');
    v_size := coalesce((p_payload->>'file_size')::integer,0);
    IF v_name='' OR v_size NOT BETWEEN 1 AND 10485760 OR v_checksum !~ '^[0-9a-f]{64}$'
      OR left(v_key,length('tenants/'||v_tenant||'/teaching-library/schemes/'))
           <> 'tenants/'||v_tenant||'/teaching-library/schemes/' THEN
      RAISE EXCEPTION 'Invalid scheme attachment' USING errcode='22023';
    END IF;
    INSERT INTO public.teaching_schemes
      (tenant_id,teacher_profile_id,academic_year_id,term_id,class_id,subject_id,filename,file_key,file_size,checksum)
    VALUES(v_tenant,v_actor,v_year,v_term,v_class,v_subject,v_name,v_key,v_size,v_checksum)
    RETURNING id INTO v_record_id;
    RETURN jsonb_build_object('id',v_record_id,'ok',true);
  END IF;

  IF p_action='can_upload_template' OR p_action='register_template' THEN
    IF p_action='can_upload_template' THEN RETURN jsonb_build_object('ok',true); END IF;
    v_key := coalesce(p_payload->>'image_key','');
    v_title := left(btrim(coalesce(p_payload->>'title','')),120);
    v_mime := coalesce(p_payload->>'mime_type','');
    IF v_title='' OR v_mime NOT IN ('image/png','image/jpeg')
       OR left(v_key,length('tenants/'||v_tenant||'/teaching-library/templates/'))
          <> 'tenants/'||v_tenant||'/teaching-library/templates/' THEN
      RAISE EXCEPTION 'Invalid lesson-plan template' USING errcode='22023';
    END IF;
    INSERT INTO public.teaching_templates
      (tenant_id,owner_profile_id,title,image_key,mime_type,field_boxes,is_default)
    VALUES(v_tenant,CASE WHEN v_reviewer THEN NULL ELSE v_actor END,
      v_title,v_key,v_mime,coalesce(p_payload->'field_boxes','{}'::jsonb),coalesce((p_payload->>'is_default')::boolean,false) AND v_reviewer)
    RETURNING id INTO v_record_id;
    RETURN jsonb_build_object('id',v_record_id,'ok',true);
  END IF;

  IF p_action='weeks_save' THEN
    v_scheme_id := public.safe_uuid(p_payload->>'scheme_id');
    SELECT * INTO v_scheme FROM public.teaching_schemes s
      WHERE s.id=v_scheme_id AND s.tenant_id=v_tenant AND s.teacher_profile_id=v_actor
        AND public.teaching_library_assigned(s.class_id,s.subject_id);
    IF NOT FOUND THEN RAISE EXCEPTION 'Scheme is not assigned to you' USING errcode='42501'; END IF;
    IF jsonb_typeof(p_payload->'weeks')<>'array' OR jsonb_array_length(p_payload->'weeks') NOT BETWEEN 1 AND 20 THEN
      RAISE EXCEPTION 'Supply 1 to 20 scheme weeks' USING errcode='22023';
    END IF;
    v_limit := coalesce((SELECT s.max_generation_weeks FROM public.teaching_library_settings s
      WHERE s.tenant_id=v_tenant),14);
    FOR v_item IN SELECT value FROM jsonb_array_elements(p_payload->'weeks')
    LOOP
      v_week := (v_item->>'week_number')::integer;
      v_content := v_item->'curriculum';
      IF v_week NOT BETWEEN 1 AND v_limit OR jsonb_typeof(v_content)<>'object'
         OR length(v_content::text)>12000 THEN
        RAISE EXCEPTION 'Invalid curriculum week or content' USING errcode='22023';
      END IF;
      INSERT INTO public.teaching_scheme_weeks
        (tenant_id,scheme_id,week_number,source_page,curriculum,teacher_confirmed)
      VALUES(v_tenant,v_scheme_id,v_week,
        nullif(v_item->>'source_page','')::smallint,v_content,
        coalesce((v_item->>'teacher_confirmed')::boolean,false))
      ON CONFLICT(scheme_id,week_number) DO UPDATE SET
        curriculum=EXCLUDED.curriculum,source_page=EXCLUDED.source_page,
        teacher_confirmed=EXCLUDED.teacher_confirmed,updated_at=now();
      v_count:=v_count+1;
    END LOOP;
    UPDATE public.teaching_schemes SET
      extraction_status=CASE WHEN EXISTS (SELECT 1 FROM public.teaching_scheme_weeks x WHERE x.scheme_id=v_scheme_id AND x.teacher_confirmed) THEN 'confirmed' ELSE 'extracted' END,
      confirmed_at=CASE WHEN EXISTS (SELECT 1 FROM public.teaching_scheme_weeks x WHERE x.scheme_id=v_scheme_id AND x.teacher_confirmed) THEN now() ELSE NULL END,
      updated_at=now(),version=version+1
    WHERE id=v_scheme_id;
    RETURN jsonb_build_object('ok',true,'weeks',v_count);
  END IF;

  IF p_action='plans_batch' THEN
    IF jsonb_typeof(p_payload->'plans')<>'array' OR jsonb_array_length(p_payload->'plans') NOT BETWEEN 1 AND 80 THEN
      RAISE EXCEPTION 'Generate between 1 and 80 lesson sessions at a time' USING errcode='22023';
    END IF;
    FOR v_item IN SELECT value FROM jsonb_array_elements(p_payload->'plans')
    LOOP
      PERFORM public.teaching_library_action('plan_save',v_item);
      v_count:=v_count+1;
    END LOOP;
    RETURN jsonb_build_object('ok',true,'saved',v_count);
  END IF;

  IF p_action='plan_save' THEN
    v_scheme_id := public.safe_uuid(p_payload->>'scheme_id');
    SELECT * INTO v_scheme FROM public.teaching_schemes s
      WHERE s.id=v_scheme_id AND s.tenant_id=v_tenant AND s.teacher_profile_id=v_actor
        AND public.teaching_library_assigned(s.class_id,s.subject_id);
    IF NOT FOUND THEN RAISE EXCEPTION 'You are not assigned to the selected scheme' USING errcode='42501'; END IF;
    v_week := nullif(p_payload->>'week_number','')::integer;
    v_index := nullif(p_payload->>'session_index','')::integer;
    v_date := nullif(p_payload->>'lesson_date','')::date;
    v_content := p_payload->'lesson_content';
    IF v_week NOT BETWEEN 1 AND 20 OR v_index NOT BETWEEN 1 AND 12
       OR v_date IS NULL OR jsonb_typeof(v_content)<>'object'
       OR v_content='{}'::jsonb OR length(v_content::text)>18000 THEN
      RAISE EXCEPTION 'A complete, dated lesson draft is required' USING errcode='22023';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.teaching_scheme_weeks w
       WHERE w.scheme_id=v_scheme_id AND w.week_number=v_week AND w.teacher_confirmed) THEN
      RAISE EXCEPTION 'Confirm the scheme week before generating lessons' USING errcode='22023';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.terms t WHERE t.id=v_scheme.term_id
       AND v_date BETWEEN t.start_date AND t.end_date) THEN
      RAISE EXCEPTION 'Lesson date is outside the academic term' USING errcode='22023';
    END IF;
    v_day := to_char(v_date,'FMDay');
    IF v_day NOT IN ('Monday','Tuesday','Wednesday','Thursday','Friday') THEN
      RAISE EXCEPTION 'Lesson dates must be on school teaching weekdays' USING errcode='22023';
    END IF;
    v_start := nullif(p_payload->>'period_start','')::time;
    v_end := nullif(p_payload->>'period_end','')::time;
    IF (v_start IS NULL)<> (v_end IS NULL) OR (v_start IS NOT NULL AND v_end<=v_start) THEN
      RAISE EXCEPTION 'A timetable session needs valid start and end times' USING errcode='22023';
    END IF;
    v_record_id := public.safe_uuid(p_payload->>'template_id');
    IF v_record_id IS NOT NULL AND NOT EXISTS(
       SELECT 1 FROM public.teaching_templates x WHERE x.id=v_record_id AND x.tenant_id=v_tenant
         AND x.is_active AND (x.owner_profile_id IS NULL OR x.owner_profile_id=v_actor)) THEN
      RAISE EXCEPTION 'Template is unavailable' USING errcode='42501';
    END IF;
    SELECT * INTO v_plan FROM public.teaching_lesson_plans p
      WHERE p.tenant_id=v_tenant AND p.scheme_id=v_scheme_id
        AND p.lesson_date=v_date AND p.session_index=v_index FOR UPDATE;
    IF FOUND THEN
      IF coalesce((p_payload->>'create_only')::boolean,false) THEN
        RETURN jsonb_build_object('ok',true,'existing',true,'id',v_plan.id);
      END IF;
      IF v_plan.teacher_profile_id<>v_actor OR v_plan.status NOT IN ('draft','changes_requested') THEN
        RAISE EXCEPTION 'Only editable drafts may be changed' USING errcode='42501';
      END IF;
      v_version := nullif(p_payload->>'expected_version','')::integer;
      IF v_version IS NOT NULL AND v_version<>v_plan.version THEN
        RAISE EXCEPTION 'The lesson has been updated elsewhere; reload it' USING errcode='40001';
      END IF;
      UPDATE public.teaching_lesson_plans p SET lesson_content=v_content,week_number=v_week,
        template_id=v_record_id,period_start=v_start,period_end=v_end,
        version=p.version+1,updated_at=now()
      WHERE p.id=v_plan.id RETURNING * INTO v_plan;
      v_status:='edited';
    ELSE
      INSERT INTO public.teaching_lesson_plans
        (tenant_id,scheme_id,teacher_profile_id,template_id,academic_year_id,term_id,class_id,subject_id,
         week_number,lesson_date,session_index,day_of_week,period_start,period_end,lesson_content)
      VALUES(v_tenant,v_scheme_id,v_actor,v_record_id,v_scheme.academic_year_id,v_scheme.term_id,
         v_scheme.class_id,v_scheme.subject_id,v_week,v_date,v_index,v_day,v_start,v_end,v_content)
      RETURNING * INTO v_plan;
      v_status:='generated';
    END IF;
    INSERT INTO public.teaching_lesson_events(tenant_id,lesson_plan_id,actor_id,event_type)
      VALUES(v_tenant,v_plan.id,v_actor,v_status);
    RETURN jsonb_build_object('ok',true,'id',v_plan.id,'version',v_plan.version);
  END IF;

  IF p_action IN ('submit','review','export_log') THEN
    v_plan_id := public.safe_uuid(p_payload->>'id');
    SELECT * INTO v_plan FROM public.teaching_lesson_plans p
      WHERE p.id=v_plan_id AND p.tenant_id=v_tenant FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Lesson plan not found' USING errcode='P0002'; END IF;
    IF NOT v_reviewer AND
       (v_plan.teacher_profile_id<>v_actor OR
        NOT public.teaching_library_assigned(v_plan.class_id,v_plan.subject_id)) THEN
      RAISE EXCEPTION 'This lesson plan is not assigned to you' USING errcode='42501';
    END IF;
    IF p_action='submit' THEN
      IF v_reviewer OR v_plan.status NOT IN ('draft','changes_requested') THEN
        RAISE EXCEPTION 'Only the assigned teacher may submit an editable draft' USING errcode='42501';
      END IF;
      UPDATE public.teaching_lesson_plans SET status='submitted',submitted_at=now(),
        review_notes='',updated_at=now(),version=version+1 WHERE id=v_plan_id;
      v_status:='submitted';
    ELSIF p_action='review' THEN
      IF NOT v_reviewer OR v_plan.status<>'submitted' THEN
        RAISE EXCEPTION 'Only school leadership may review submitted lessons' USING errcode='42501';
      END IF;
      v_status := coalesce(p_payload->>'decision','');
      IF v_status NOT IN ('approved','changes_requested') THEN
        RAISE EXCEPTION 'Choose approved or changes_requested' USING errcode='22023';
      END IF;
      v_note := left(btrim(coalesce(p_payload->>'note','')),1000);
      IF v_status='changes_requested' AND v_note='' THEN
        RAISE EXCEPTION 'Provide feedback when requesting changes' USING errcode='22023';
      END IF;
      UPDATE public.teaching_lesson_plans SET status=v_status,reviewed_by=v_actor,
        review_notes=v_note,reviewed_at=now(),version=version+1,updated_at=now()
      WHERE id=v_plan_id;
    ELSE
      v_status:='exported';
    END IF;
    INSERT INTO public.teaching_lesson_events(tenant_id,lesson_plan_id,actor_id,event_type,note)
      VALUES(v_tenant,v_plan_id,v_actor,v_status,coalesce(v_note,''));
    RETURN jsonb_build_object('ok',true,'status',v_status);
  END IF;

  RAISE EXCEPTION 'Unsupported Teacher Library operation' USING errcode='22023';
END
$body$;

REVOKE ALL ON FUNCTION public.teaching_library_action(text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.teaching_library_action(text,jsonb) TO edusentia_worker_runtime;
-- No browser-exposed table access: all mutations use the audited, validated RPC.
DO $guard$
DECLARE tab text;
BEGIN
  FOREACH tab IN ARRAY ARRAY[
    'teaching_library_settings','teaching_schemes','teaching_scheme_weeks',
    'teaching_templates','teaching_lesson_plans','teaching_lesson_events'
  ] LOOP
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM edusentia_worker_runtime',tab);
  END LOOP;
END $guard$;
INSERT INTO app.schema_migrations(version)
VALUES ('0090_teacher_planning_library_api') ON CONFLICT DO NOTHING;
COMMIT;
