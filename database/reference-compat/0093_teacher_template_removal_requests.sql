-- 0093: A class/subject teacher may request removal of a school-owned
-- uploaded lesson-plan layout. Only a Principal/System Administrator can
-- execute permanent file deletion through the existing 0092 authorization.
-- Neon tenant databases only. The Supabase reference is unchanged.
BEGIN;

CREATE TABLE IF NOT EXISTS public.teaching_template_removal_requests(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  template_id uuid NOT NULL REFERENCES public.teaching_templates(id) ON DELETE CASCADE,
  requester_profile_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','cancelled')),
  requested_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS teaching_template_removal_one_pending
  ON public.teaching_template_removal_requests(tenant_id,template_id,requester_profile_id)
  WHERE status='pending';
CREATE INDEX IF NOT EXISTS teaching_template_removal_school_pending
  ON public.teaching_template_removal_requests(tenant_id,template_id,requested_at DESC)
  WHERE status='pending';

ALTER TABLE public.teaching_template_removal_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.teaching_template_removal_requests
  FROM PUBLIC,edusentia_worker_runtime;

CREATE OR REPLACE FUNCTION public.teaching_template_removal_request(
  p_action text,p_payload jsonb DEFAULT '{}'::jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public','app','auth','pg_catalog'
AS $body$
DECLARE
  v_tenant uuid := app.current_tenant_id();
  v_actor uuid := auth.uid();
  v_role text := coalesce(public.current_app_role()::text,'');
  v_reviewer boolean;
  v_template_id uuid;
  v_rows integer;
BEGIN
  IF v_tenant IS NULL OR v_actor IS NULL OR
     v_role NOT IN ('system_admin','principal','class_teacher','subject_teacher') THEN
    RAISE EXCEPTION 'Teacher Library authentication is required' USING errcode='42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app.tenants WHERE id=v_tenant) THEN
    RAISE EXCEPTION 'Session tenant does not match this school database'
      USING errcode='42501';
  END IF;
  v_reviewer := v_role IN ('system_admin','principal');
  IF p_payload IS NULL OR jsonb_typeof(p_payload)<>'object' THEN
    RAISE EXCEPTION 'Expected a JSON object' USING errcode='22023';
  END IF;
  IF p_action='list' THEN
    RETURN jsonb_build_object('template_removal_requests',coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'template_id',r.template_id,'requester_profile_id',r.requester_profile_id,
        'requested_at',r.requested_at)
        ORDER BY r.requested_at DESC)
      FROM public.teaching_template_removal_requests r
      JOIN public.teaching_templates t ON t.id=r.template_id
        AND t.tenant_id=v_tenant AND t.is_active AND t.owner_profile_id IS NULL
      WHERE r.tenant_id=v_tenant AND r.status='pending'
        AND (v_reviewer OR r.requester_profile_id=v_actor)
    ),'[]'::jsonb));
  END IF;

  IF p_action NOT IN ('request','cancel') THEN
    RAISE EXCEPTION 'Unsupported template removal request action' USING errcode='22023';
  END IF;
  IF v_reviewer THEN
    RAISE EXCEPTION 'School leadership must use Delete permanently for school layouts'
      USING errcode='42501';
  END IF;
  IF NOT public.license_write_allowed() OR NOT coalesce(
      (SELECT enabled FROM public.teaching_library_settings WHERE tenant_id=v_tenant),false) THEN
    RAISE EXCEPTION 'Teacher Library write access is unavailable' USING errcode='42501';
  END IF;
  v_template_id := public.safe_uuid(p_payload->>'id');
  IF v_template_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.teaching_templates t
    WHERE t.id=v_template_id AND t.tenant_id=v_tenant
      AND t.is_active AND t.owner_profile_id IS NULL
  ) THEN
    RAISE EXCEPTION 'Choose an available school-owned uploaded layout'
      USING errcode='42501';
  END IF;
  IF p_action='request' THEN
    IF EXISTS (
      SELECT 1 FROM public.teaching_lesson_plans p
      WHERE p.tenant_id=v_tenant AND p.template_id=v_template_id
    ) THEN
      RAISE EXCEPTION 'This layout is used by saved lesson plans and cannot be removed'
        USING errcode='23503';
    END IF;
    INSERT INTO public.teaching_template_removal_requests
      (tenant_id,template_id,requester_profile_id)
    VALUES(v_tenant,v_template_id,v_actor)
    ON CONFLICT DO NOTHING;
    RETURN jsonb_build_object('ok',true,'requested',true,'template_id',v_template_id);
  END IF;
  UPDATE public.teaching_template_removal_requests r
    SET status='cancelled',cancelled_at=now()
    WHERE r.tenant_id=v_tenant AND r.template_id=v_template_id
      AND r.requester_profile_id=v_actor AND r.status='pending';
  GET DIAGNOSTICS v_rows=ROW_COUNT;
  RETURN jsonb_build_object('ok',true,'requested',false,'cancelled',v_rows>0,
    'template_id',v_template_id);
END
$body$;

REVOKE ALL ON FUNCTION public.teaching_template_removal_request(text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.teaching_template_removal_request(text,jsonb)
  TO edusentia_worker_runtime;

INSERT INTO app.schema_migrations(version)
 VALUES('0093_teacher_template_removal_requests') ON CONFLICT DO NOTHING;
COMMIT;
