-- 0089 Teacher Planning Library. Neon Edition only. Supabase certified reference unchanged.
-- Apply to isolated tenant databases and tenant template AFTER recovery safeguards.
BEGIN;

CREATE TABLE IF NOT EXISTS public.teaching_library_settings(
  tenant_id uuid PRIMARY KEY,
  enabled boolean NOT NULL DEFAULT false,
  ai_enabled boolean NOT NULL DEFAULT false,
  teacher_templates_enabled boolean NOT NULL DEFAULT true,
  max_generation_weeks smallint NOT NULL DEFAULT 14 CHECK(max_generation_weeks BETWEEN 1 AND 20),
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.teaching_schemes(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  teacher_profile_id uuid NOT NULL REFERENCES public.profiles(id),
  academic_year_id uuid NOT NULL REFERENCES public.academic_years(id),
  term_id uuid NOT NULL REFERENCES public.terms(id),
  class_id uuid NOT NULL REFERENCES public.classes(id),
  subject_id uuid NOT NULL REFERENCES public.subjects(id),
  filename text NOT NULL CHECK(length(filename) BETWEEN 1 AND 160),
  file_key text NOT NULL UNIQUE,
  file_size integer NOT NULL CHECK(file_size > 0 AND file_size <= 10485760),
  checksum text NOT NULL CHECK(checksum ~ '^[0-9a-f]{64}$'),
  extraction_status text NOT NULL DEFAULT 'pending' CHECK(extraction_status IN ('pending','extracted','failed','confirmed')),
  extraction_notes text NOT NULL DEFAULT '',
  extracted_at timestamptz,
  confirmed_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT teaching_schemes_term_year FOREIGN KEY (term_id) REFERENCES public.terms(id)
);
CREATE INDEX IF NOT EXISTS teaching_schemes_assignment_idx
  ON public.teaching_schemes(tenant_id,teacher_profile_id,term_id,class_id,subject_id,created_at DESC);

CREATE TABLE IF NOT EXISTS public.teaching_scheme_weeks(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  scheme_id uuid NOT NULL REFERENCES public.teaching_schemes(id) ON DELETE CASCADE,
  week_number smallint NOT NULL CHECK(week_number BETWEEN 1 AND 20),
  source_page smallint CHECK(source_page BETWEEN 1 AND 500),
  curriculum jsonb NOT NULL DEFAULT '{}'::jsonb,
  teacher_confirmed boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(scheme_id,week_number),
  CHECK(jsonb_typeof(curriculum)='object')
);
CREATE INDEX IF NOT EXISTS teaching_scheme_weeks_tenant_idx ON public.teaching_scheme_weeks(tenant_id,scheme_id);

CREATE TABLE IF NOT EXISTS public.teaching_templates(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  owner_profile_id uuid REFERENCES public.profiles(id),
  title text NOT NULL CHECK(length(title) BETWEEN 1 AND 120),
  image_key text NOT NULL UNIQUE,
  mime_type text NOT NULL CHECK(mime_type IN ('image/png','image/jpeg')),
  page_format text NOT NULL DEFAULT 'A4' CHECK(page_format IN ('A4')),
  is_active boolean NOT NULL DEFAULT true,
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(tenant_id,id)
);
CREATE INDEX IF NOT EXISTS teaching_templates_tenant_idx ON public.teaching_templates(tenant_id,owner_profile_id,is_active);

CREATE TABLE IF NOT EXISTS public.teaching_lesson_plans(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  scheme_id uuid NOT NULL REFERENCES public.teaching_schemes(id),
  teacher_profile_id uuid NOT NULL REFERENCES public.profiles(id),
  template_id uuid REFERENCES public.teaching_templates(id) ON DELETE SET NULL,
  academic_year_id uuid NOT NULL REFERENCES public.academic_years(id),
  term_id uuid NOT NULL REFERENCES public.terms(id),
  class_id uuid NOT NULL REFERENCES public.classes(id),
  subject_id uuid NOT NULL REFERENCES public.subjects(id),
  week_number smallint NOT NULL CHECK(week_number BETWEEN 1 AND 20),
  lesson_date date NOT NULL,
  session_index smallint NOT NULL CHECK(session_index BETWEEN 1 AND 12),
  day_of_week text NOT NULL CHECK(day_of_week IN ('Monday','Tuesday','Wednesday','Thursday','Friday')),
  period_start time,
  period_end time,
  lesson_content jsonb NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(lesson_content)='object'),
  source_page smallint,
  ai_generated boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','submitted','changes_requested','approved','archived')),
  version integer NOT NULL DEFAULT 1 CHECK(version>=1),
  reviewed_by uuid REFERENCES public.profiles(id),
  review_notes text NOT NULL DEFAULT '',
  submitted_at timestamptz,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(tenant_id,scheme_id,lesson_date,session_index)
);
CREATE INDEX IF NOT EXISTS teaching_plans_owner_idx ON public.teaching_lesson_plans(tenant_id,teacher_profile_id,term_id,class_id,subject_id,week_number);
CREATE INDEX IF NOT EXISTS teaching_plans_review_idx ON public.teaching_lesson_plans(tenant_id,status,submitted_at DESC);

CREATE TABLE IF NOT EXISTS public.teaching_lesson_events(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  lesson_plan_id uuid NOT NULL REFERENCES public.teaching_lesson_plans(id) ON DELETE CASCADE,
  actor_id uuid NOT NULL,
  event_type text NOT NULL CHECK(event_type IN ('generated','edited','submitted','changes_requested','approved','archived','exported')),
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS teaching_lesson_events_idx ON public.teaching_lesson_events(tenant_id,lesson_plan_id,created_at DESC);

-- No public or browser table access. Worker has no direct table grants after 0090.
-- ENABLE RLS is retained; NO FORCE lets the migration-owner SECURITY DEFINER
-- RPC validate operations without a separate BYPASSRLS database role.
DO $$
DECLARE tab text;
BEGIN
  FOREACH tab IN ARRAY ARRAY['teaching_library_settings','teaching_schemes','teaching_scheme_weeks','teaching_templates','teaching_lesson_plans','teaching_lesson_events']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',tab);
    EXECUTE format('ALTER TABLE public.%I NO FORCE ROW LEVEL SECURITY',tab);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC',tab);
    EXECUTE format('GRANT SELECT,INSERT,UPDATE ON public.%I TO edusentia_worker_runtime',tab);
  END LOOP;
END$$;

CREATE OR REPLACE FUNCTION public.teaching_library_is_reviewer()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public','pg_catalog','auth','app'
AS $f$
  SELECT auth.uid() IS NOT NULL AND app.current_tenant_id() IS NOT NULL
  AND public.current_app_role() IN ('system_admin','principal')
$f$;
CREATE OR REPLACE FUNCTION public.teaching_library_assigned(target_class uuid,target_subject uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public','pg_catalog','auth','app'
AS $f$
 SELECT auth.uid() IS NOT NULL
 AND public.current_app_role() IN ('class_teacher','subject_teacher')
 AND EXISTS(
   SELECT 1 FROM public.class_subjects cs
   WHERE cs.class_id=target_class AND cs.subject_id=target_subject
     AND cs.teacher_id=auth.uid() AND cs.active
 )
$f$;
REVOKE ALL ON FUNCTION public.teaching_library_is_reviewer() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.teaching_library_assigned(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.teaching_library_is_reviewer() TO edusentia_worker_runtime;
GRANT EXECUTE ON FUNCTION public.teaching_library_assigned(uuid,uuid) TO edusentia_worker_runtime;

DROP POLICY IF EXISTS teaching_settings_admin ON public.teaching_library_settings;
CREATE POLICY teaching_settings_admin ON public.teaching_library_settings FOR ALL TO edusentia_worker_runtime
USING (tenant_id=app.current_tenant_id() AND public.teaching_library_is_reviewer())
WITH CHECK (tenant_id=app.current_tenant_id() AND public.teaching_library_is_reviewer());

DROP POLICY IF EXISTS teaching_schemes_read ON public.teaching_schemes;
CREATE POLICY teaching_schemes_read ON public.teaching_schemes FOR SELECT TO edusentia_worker_runtime
USING (tenant_id=app.current_tenant_id() AND
 (public.teaching_library_is_reviewer() OR
  (teacher_profile_id=auth.uid() AND public.teaching_library_assigned(class_id,subject_id))));
DROP POLICY IF EXISTS teaching_schemes_write ON public.teaching_schemes;
CREATE POLICY teaching_schemes_write ON public.teaching_schemes FOR INSERT TO edusentia_worker_runtime
WITH CHECK(tenant_id=app.current_tenant_id() AND teacher_profile_id=auth.uid()
 AND public.teaching_library_assigned(class_id,subject_id));
DROP POLICY IF EXISTS teaching_schemes_edit ON public.teaching_schemes;
CREATE POLICY teaching_schemes_edit ON public.teaching_schemes FOR UPDATE TO edusentia_worker_runtime
USING (tenant_id=app.current_tenant_id() AND teacher_profile_id=auth.uid()
 AND public.teaching_library_assigned(class_id,subject_id))
WITH CHECK(tenant_id=app.current_tenant_id() AND teacher_profile_id=auth.uid()
 AND public.teaching_library_assigned(class_id,subject_id));

DROP POLICY IF EXISTS teaching_weeks_read ON public.teaching_scheme_weeks;
CREATE POLICY teaching_weeks_read ON public.teaching_scheme_weeks FOR SELECT TO edusentia_worker_runtime
USING(tenant_id=app.current_tenant_id() AND EXISTS(
 SELECT 1 FROM public.teaching_schemes s WHERE s.id=scheme_id AND s.tenant_id=tenant_id));
DROP POLICY IF EXISTS teaching_weeks_insert ON public.teaching_scheme_weeks;
CREATE POLICY teaching_weeks_insert ON public.teaching_scheme_weeks FOR INSERT TO edusentia_worker_runtime
WITH CHECK(tenant_id=app.current_tenant_id() AND EXISTS(
 SELECT 1 FROM public.teaching_schemes s WHERE s.id=scheme_id AND s.tenant_id=tenant_id
 AND s.teacher_profile_id=auth.uid() AND public.teaching_library_assigned(s.class_id,s.subject_id)));
DROP POLICY IF EXISTS teaching_weeks_update ON public.teaching_scheme_weeks;
CREATE POLICY teaching_weeks_update ON public.teaching_scheme_weeks FOR UPDATE TO edusentia_worker_runtime
USING(tenant_id=app.current_tenant_id() AND EXISTS(
 SELECT 1 FROM public.teaching_schemes s WHERE s.id=scheme_id AND s.tenant_id=tenant_id
 AND s.teacher_profile_id=auth.uid() AND public.teaching_library_assigned(s.class_id,s.subject_id)))
WITH CHECK(tenant_id=app.current_tenant_id() AND EXISTS(
 SELECT 1 FROM public.teaching_schemes s WHERE s.id=scheme_id AND s.tenant_id=tenant_id
 AND s.teacher_profile_id=auth.uid() AND public.teaching_library_assigned(s.class_id,s.subject_id)));

DROP POLICY IF EXISTS teaching_templates_read ON public.teaching_templates;
CREATE POLICY teaching_templates_read ON public.teaching_templates FOR SELECT TO edusentia_worker_runtime
USING(tenant_id=app.current_tenant_id() AND
 (public.teaching_library_is_reviewer() OR owner_profile_id IS NULL OR owner_profile_id=auth.uid()));
DROP POLICY IF EXISTS teaching_templates_insert ON public.teaching_templates;
CREATE POLICY teaching_templates_insert ON public.teaching_templates FOR INSERT TO edusentia_worker_runtime
WITH CHECK(tenant_id=app.current_tenant_id() AND
 (public.teaching_library_is_reviewer() AND owner_profile_id IS NULL
 OR owner_profile_id=auth.uid() AND public.current_app_role() IN ('class_teacher','subject_teacher')));
DROP POLICY IF EXISTS teaching_templates_update ON public.teaching_templates;
CREATE POLICY teaching_templates_update ON public.teaching_templates FOR UPDATE TO edusentia_worker_runtime
USING (tenant_id=app.current_tenant_id() AND (public.teaching_library_is_reviewer() OR owner_profile_id=auth.uid()))
WITH CHECK (tenant_id=app.current_tenant_id() AND (public.teaching_library_is_reviewer() OR owner_profile_id=auth.uid()));

DROP POLICY IF EXISTS teaching_plans_read ON public.teaching_lesson_plans;
CREATE POLICY teaching_plans_read ON public.teaching_lesson_plans FOR SELECT TO edusentia_worker_runtime
USING(tenant_id=app.current_tenant_id() AND
 (public.teaching_library_is_reviewer() OR
  (teacher_profile_id=auth.uid() AND public.teaching_library_assigned(class_id,subject_id))));
DROP POLICY IF EXISTS teaching_plans_insert ON public.teaching_lesson_plans;
CREATE POLICY teaching_plans_insert ON public.teaching_lesson_plans FOR INSERT TO edusentia_worker_runtime
WITH CHECK(tenant_id=app.current_tenant_id() AND teacher_profile_id=auth.uid()
 AND public.teaching_library_assigned(class_id,subject_id));
DROP POLICY IF EXISTS teaching_plans_update ON public.teaching_lesson_plans;
CREATE POLICY teaching_plans_update ON public.teaching_lesson_plans FOR UPDATE TO edusentia_worker_runtime
USING(tenant_id=app.current_tenant_id() AND
 (public.teaching_library_is_reviewer() OR
 (teacher_profile_id=auth.uid() AND public.teaching_library_assigned(class_id,subject_id))))
WITH CHECK(tenant_id=app.current_tenant_id() AND
 (public.teaching_library_is_reviewer() OR
 (teacher_profile_id=auth.uid() AND public.teaching_library_assigned(class_id,subject_id))));

DROP POLICY IF EXISTS teaching_events_select ON public.teaching_lesson_events;
CREATE POLICY teaching_events_select ON public.teaching_lesson_events FOR SELECT TO edusentia_worker_runtime
USING (tenant_id=app.current_tenant_id() AND EXISTS(
 SELECT 1 FROM public.teaching_lesson_plans p WHERE p.id=lesson_plan_id AND p.tenant_id=tenant_id));
DROP POLICY IF EXISTS teaching_events_insert ON public.teaching_lesson_events;
CREATE POLICY teaching_events_insert ON public.teaching_lesson_events FOR INSERT TO edusentia_worker_runtime
WITH CHECK(tenant_id=app.current_tenant_id() AND actor_id=auth.uid() AND EXISTS(
 SELECT 1 FROM public.teaching_lesson_plans p WHERE p.id=lesson_plan_id AND p.tenant_id=tenant_id));

-- Prevent cross-tenant/assignment retargeting on UPDATE, and review forgery via direct SQL.
CREATE OR REPLACE FUNCTION public.teaching_library_guard_immutable_identity()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public','pg_catalog' AS $f$
BEGIN
 IF tg_op='UPDATE' THEN
   IF to_jsonb(NEW) - ARRAY['extraction_status','extraction_notes','extracted_at','confirmed_at','updated_at','version']
      IS DISTINCT FROM to_jsonb(OLD) - ARRAY['extraction_status','extraction_notes','extracted_at','confirmed_at','updated_at','version']
      THEN RAISE EXCEPTION 'Scheme identity is immutable' USING errcode='42501'; END IF;
 END IF;
 RETURN NEW;
END $f$;
DROP TRIGGER IF EXISTS teaching_scheme_identity_guard ON public.teaching_schemes;
CREATE TRIGGER teaching_scheme_identity_guard BEFORE UPDATE ON public.teaching_schemes
FOR EACH ROW EXECUTE FUNCTION public.teaching_library_guard_immutable_identity();

INSERT INTO app.schema_migrations(version) VALUES('0089_teacher_planning_library') ON CONFLICT DO NOTHING;
COMMIT;
