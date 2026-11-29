-- 0091 Teacher Library resources, AI approval gate and audited archive. Neon tenant DBs only.
-- This migration deliberately does not modify the Supabase reference implementation.
BEGIN;

CREATE TABLE IF NOT EXISTS public.teaching_resources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  owner_profile_id uuid NOT NULL REFERENCES public.profiles(id),
  class_id uuid REFERENCES public.classes(id),
  subject_id uuid REFERENCES public.subjects(id),
  academic_year_id uuid REFERENCES public.academic_years(id),
  term_id uuid REFERENCES public.terms(id),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 1200),
  category text NOT NULL CHECK (category IN ('worksheet','teaching_aid','assessment','reading','other')),
  filename text NOT NULL CHECK (length(filename) BETWEEN 1 AND 160),
  file_key text NOT NULL UNIQUE,
  mime_type text NOT NULL CHECK (mime_type IN ('application/pdf','image/png','image/jpeg','text/plain')),
  file_size integer NOT NULL CHECK (file_size BETWEEN 1 AND 10485760),
  checksum text NOT NULL CHECK (checksum ~ '^[0-9a-f]{64}$'),
  is_shared boolean NOT NULL DEFAULT false,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS teaching_resources_context_idx
  ON public.teaching_resources (tenant_id,owner_profile_id,class_id,subject_id,created_at DESC);

CREATE TABLE IF NOT EXISTS public.teaching_ai_usage (
  tenant_id uuid NOT NULL,
  actor_id uuid NOT NULL,
  usage_day date NOT NULL DEFAULT CURRENT_DATE,
  draft_count integer NOT NULL DEFAULT 0 CHECK (draft_count BETWEEN 0 AND 20),
  PRIMARY KEY (tenant_id,actor_id,usage_day)
);

DO $acl$
BEGIN
  ALTER TABLE public.teaching_resources ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.teaching_resources NO FORCE ROW LEVEL SECURITY;
  ALTER TABLE public.teaching_ai_usage ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.teaching_ai_usage NO FORCE ROW LEVEL SECURITY;
  REVOKE ALL ON TABLE public.teaching_resources FROM PUBLIC,edusentia_worker_runtime;
  REVOKE ALL ON TABLE public.teaching_ai_usage FROM PUBLIC,edusentia_worker_runtime;
END
$acl$;

CREATE OR REPLACE FUNCTION public.teaching_library_extra_action(p_action text,p_payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public','app','auth','pg_catalog'
AS $body$
DECLARE
  v_tenant uuid := app.current_tenant_id();
  v_actor uuid := auth.uid();
  v_role text := coalesce(public.current_app_role()::text,'');
  v_reviewer boolean;
  v_id uuid;
  v_class uuid;
  v_subject uuid;
  v_year uuid;
  v_term uuid;
  v_scheme uuid;
  v_week int;
  v_name text;
  v_title text;
  v_description text;
  v_category text;
  v_mime text;
  v_key text;
  v_hash text;
  v_size int;
  v_note text;
  v_shared boolean;
  v_scheme_rec public.teaching_schemes%rowtype;
  v_resource public.teaching_resources%rowtype;
  v_plan public.teaching_lesson_plans%rowtype;
  v_count int;
BEGIN
  IF v_tenant IS NULL OR v_actor IS NULL OR v_role NOT IN
     ('system_admin','principal','class_teacher','subject_teacher') THEN
    RAISE EXCEPTION 'Teacher Library authentication is required' USING errcode='42501';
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
      'resources',coalesce((
        SELECT jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC) FROM (
          SELECT r.id,r.owner_profile_id,r.class_id,r.subject_id,r.academic_year_id,
            r.term_id,r.title,r.description,r.category,r.filename,r.mime_type,
            r.file_size,r.is_shared,r.created_at,r.archived_at
          FROM public.teaching_resources r WHERE r.tenant_id=v_tenant
          AND (v_reviewer OR r.owner_profile_id=v_actor OR
            (r.is_shared AND r.archived_at IS NULL
              AND (r.class_id IS NULL OR r.subject_id IS NULL OR
                public.teaching_library_assigned(r.class_id,r.subject_id))))
          ORDER BY r.created_at DESC LIMIT 300
        ) x
      ),'[]'::jsonb),
      'events',coalesce((
        SELECT jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC) FROM (
          SELECT e.id,e.lesson_plan_id,e.actor_id,e.event_type,e.note,e.created_at
          FROM public.teaching_lesson_events e
          JOIN public.teaching_lesson_plans p ON p.id=e.lesson_plan_id
          WHERE e.tenant_id=v_tenant AND p.tenant_id=v_tenant
          AND (v_reviewer OR (p.teacher_profile_id=v_actor
            AND public.teaching_library_assigned(p.class_id,p.subject_id)))
          ORDER BY e.created_at DESC LIMIT 300
        ) x
      ),'[]'::jsonb),
      'ai_enabled',coalesce((SELECT s.ai_enabled FROM public.teaching_library_settings s
        WHERE s.tenant_id=v_tenant),false),
      'ai_quota_used',coalesce((SELECT u.draft_count FROM public.teaching_ai_usage u
        WHERE u.tenant_id=v_tenant AND u.actor_id=v_actor AND u.usage_day=CURRENT_DATE),0)
    );
  END IF;

  IF p_action='resource_file' THEN
    v_id := public.safe_uuid(p_payload->>'id');
    SELECT * INTO v_resource FROM public.teaching_resources r
    WHERE r.id=v_id AND r.tenant_id=v_tenant AND r.archived_at IS NULL
      AND (v_reviewer OR r.owner_profile_id=v_actor OR
        (r.is_shared AND (r.class_id IS NULL OR r.subject_id IS NULL OR
          public.teaching_library_assigned(r.class_id,r.subject_id))));
    IF NOT FOUND THEN RAISE EXCEPTION 'Teaching resource not available' USING errcode='P0002'; END IF;
    RETURN jsonb_build_object('key',v_resource.file_key,
      'filename',v_resource.filename,'mime_type',v_resource.mime_type);
  END IF;

  IF NOT public.license_write_allowed() THEN
    RAISE EXCEPTION 'The school licence is read-only' USING errcode='42501';
  END IF;
  IF NOT v_reviewer AND NOT coalesce(
    (SELECT s.enabled FROM public.teaching_library_settings s WHERE s.tenant_id=v_tenant),false) THEN
    RAISE EXCEPTION 'Teacher Library is disabled' USING errcode='42501';
  END IF;

  IF p_action='ai_configure' THEN
    IF NOT v_reviewer THEN RAISE EXCEPTION 'School leadership permission required' USING errcode='42501'; END IF;
    INSERT INTO public.teaching_library_settings (tenant_id,enabled,ai_enabled,updated_by,updated_at)
    VALUES(v_tenant,true,coalesce((p_payload->>'enabled')::boolean,false),v_actor,now())
    ON CONFLICT(tenant_id) DO UPDATE SET
      ai_enabled=EXCLUDED.ai_enabled,updated_by=v_actor,updated_at=now();
    RETURN jsonb_build_object('ok',true,'ai_enabled',
      coalesce((p_payload->>'enabled')::boolean,false));
  END IF;

  IF p_action='ai_authorize' THEN
    IF v_reviewer THEN RAISE EXCEPTION 'AI drafting is for the assigned teacher only' USING errcode='42501'; END IF;
    IF NOT coalesce((SELECT s.ai_enabled FROM public.teaching_library_settings s
      WHERE s.tenant_id=v_tenant),false) THEN
      RAISE EXCEPTION 'School leadership has not enabled AI-assisted drafting' USING errcode='42501';
    END IF;
    v_scheme := public.safe_uuid(p_payload->>'scheme_id');
    v_week := nullif(p_payload->>'week_number','')::int;
    SELECT * INTO v_scheme_rec FROM public.teaching_schemes s
      WHERE s.id=v_scheme AND s.tenant_id=v_tenant AND s.teacher_profile_id=v_actor
        AND public.teaching_library_assigned(s.class_id,s.subject_id);
    IF NOT FOUND OR v_week NOT BETWEEN 1 AND 20 THEN
      RAISE EXCEPTION 'Select an assigned scheme and valid week' USING errcode='42501';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.teaching_scheme_weeks w
      WHERE w.scheme_id=v_scheme AND w.tenant_id=v_tenant AND w.week_number=v_week
      AND w.teacher_confirmed) THEN
      RAISE EXCEPTION 'Confirm the curriculum before requesting AI assistance' USING errcode='42501';
    END IF;
    INSERT INTO public.teaching_ai_usage (tenant_id,actor_id,usage_day,draft_count)
      VALUES(v_tenant,v_actor,CURRENT_DATE,1)
      ON CONFLICT(tenant_id,actor_id,usage_day)
      DO UPDATE SET draft_count=public.teaching_ai_usage.draft_count+1
        WHERE public.teaching_ai_usage.draft_count<20
      RETURNING draft_count INTO v_count;
    IF v_count IS NULL THEN RAISE EXCEPTION 'Daily AI drafting limit reached' USING errcode='22023'; END IF;
    RETURN jsonb_build_object(
      'week_number',v_week,'quota_used',v_count,
      'curriculum',(SELECT w.curriculum FROM public.teaching_scheme_weeks w
        WHERE w.scheme_id=v_scheme AND w.week_number=v_week),
      'class_name',(SELECT c.name FROM public.classes c WHERE c.id=v_scheme_rec.class_id),
      'subject_name',(SELECT s.name FROM public.subjects s WHERE s.id=v_scheme_rec.subject_id)
    );
  END IF;

  IF p_action IN ('resource_can_upload','resource_register') THEN
    v_class := public.safe_uuid(p_payload->>'class_id');
    v_subject := public.safe_uuid(p_payload->>'subject_id');
    v_year := public.safe_uuid(p_payload->>'academic_year_id');
    v_term := public.safe_uuid(p_payload->>'term_id');
    IF v_reviewer THEN
      IF (v_class IS NULL)<>(v_subject IS NULL) THEN
        RAISE EXCEPTION 'Select both class and subject or neither' USING errcode='22023';
      END IF;
      IF v_class IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.class_subjects cs
        WHERE cs.class_id=v_class AND cs.subject_id=v_subject AND cs.active) THEN
        RAISE EXCEPTION 'Select an assigned subject' USING errcode='22023';
      END IF;
    ELSIF v_class IS NULL OR v_subject IS NULL OR
          NOT public.teaching_library_assigned(v_class,v_subject) THEN
      RAISE EXCEPTION 'Only your assigned class and subject may receive teaching resources'
        USING errcode='42501';
    END IF;
    IF v_term IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.terms t
      WHERE t.id=v_term AND t.academic_year_id=v_year AND t.deleted_at IS NULL) THEN
      RAISE EXCEPTION 'Academic term does not belong to the selected year' USING errcode='22023';
    END IF;
    IF p_action='resource_can_upload' THEN RETURN jsonb_build_object('ok',true); END IF;
    v_name := left(btrim(coalesce(p_payload->>'filename','')),160);
    v_title := left(btrim(coalesce(p_payload->>'title','')),120);
    v_description := left(btrim(coalesce(p_payload->>'description','')),1200);
    v_category := coalesce(p_payload->>'category','');
    v_mime := coalesce(p_payload->>'mime_type','');
    v_key := coalesce(p_payload->>'file_key','');
    v_hash := coalesce(p_payload->>'checksum','');
    v_size := coalesce(nullif(p_payload->>'file_size','')::int,0);
    v_shared := coalesce((p_payload->>'is_shared')::boolean,false);
    IF v_name='' OR v_title='' OR v_category NOT IN
      ('worksheet','teaching_aid','assessment','reading','other')
      OR v_mime NOT IN ('application/pdf','image/png','image/jpeg','text/plain')
      OR v_size NOT BETWEEN 1 AND 10485760 OR v_hash !~ '^[0-9a-f]{64}$'
      OR left(v_key,length('tenants/'||v_tenant||'/teaching-library/resources/'))
        <> 'tenants/'||v_tenant||'/teaching-library/resources/' THEN
      RAISE EXCEPTION 'Invalid teaching resource' USING errcode='22023';
    END IF;
    INSERT INTO public.teaching_resources
      (tenant_id,owner_profile_id,class_id,subject_id,academic_year_id,term_id,title,
        description,category,filename,file_key,mime_type,file_size,checksum,is_shared)
    VALUES (v_tenant,v_actor,v_class,v_subject,v_year,v_term,v_title,
        v_description,v_category,v_name,v_key,v_mime,v_size,v_hash,v_shared)
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('ok',true,'id',v_id);
  END IF;

  IF p_action='resource_archive' THEN
    v_id := public.safe_uuid(p_payload->>'id');
    UPDATE public.teaching_resources r SET archived_at=now()
      WHERE r.id=v_id AND r.tenant_id=v_tenant AND r.archived_at IS NULL
        AND (v_reviewer OR r.owner_profile_id=v_actor)
      RETURNING * INTO v_resource;
    IF NOT FOUND THEN RAISE EXCEPTION 'Resource cannot be archived' USING errcode='42501'; END IF;
    RETURN jsonb_build_object('ok',true,'id',v_resource.id);
  END IF;

  IF p_action='plan_archive' THEN
    v_id := public.safe_uuid(p_payload->>'id');
    SELECT * INTO v_plan FROM public.teaching_lesson_plans p
      WHERE p.id=v_id AND p.tenant_id=v_tenant FOR UPDATE;
    IF NOT FOUND OR v_plan.status<>'approved' OR NOT
      (v_reviewer OR (v_plan.teacher_profile_id=v_actor AND
       public.teaching_library_assigned(v_plan.class_id,v_plan.subject_id))) THEN
      RAISE EXCEPTION 'Only an approved lesson may be archived by its teacher or leadership'
        USING errcode='42501';
    END IF;
    UPDATE public.teaching_lesson_plans p SET status='archived',version=version+1,
      updated_at=now() WHERE p.id=v_id;
    INSERT INTO public.teaching_lesson_events
      (tenant_id,lesson_plan_id,actor_id,event_type,note)
      VALUES(v_tenant,v_id,v_actor,'archived',
        left(btrim(coalesce(p_payload->>'note','')),1000));
    RETURN jsonb_build_object('ok',true,'id',v_id,'status','archived');
  END IF;
  RAISE EXCEPTION 'Unsupported Teacher Library action' USING errcode='22023';
END
$body$;

REVOKE ALL ON FUNCTION public.teaching_library_extra_action(text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.teaching_library_extra_action(text,jsonb)
  TO edusentia_worker_runtime;
INSERT INTO app.schema_migrations(version) VALUES
 ('0091_teacher_library_resources_ai_archive') ON CONFLICT DO NOTHING;
COMMIT;
