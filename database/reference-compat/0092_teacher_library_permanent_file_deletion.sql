-- 0092: Explicit, tenant-authorized permanent removal of Teacher Library
-- resource/template file metadata after the private Cloudflare R2 object is
-- deleted and verified absent by the Worker. Neon edition only.
BEGIN;

CREATE TABLE IF NOT EXISTS public.teaching_library_deletion_audit(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  item_kind text NOT NULL CHECK(item_kind IN ('resource','template')),
  item_id uuid NOT NULL,
  actor_profile_id uuid NOT NULL,
  deleted_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS teaching_library_deletion_audit_tenant_idx
  ON public.teaching_library_deletion_audit(tenant_id,deleted_at DESC);

ALTER TABLE public.teaching_library_deletion_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teaching_library_deletion_audit NO FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.teaching_library_deletion_audit
  FROM PUBLIC,edusentia_worker_runtime;

CREATE OR REPLACE FUNCTION public.teaching_library_file_delete(
  p_phase text,p_payload jsonb DEFAULT '{}'::jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public','app','auth','pg_catalog'
AS $body$
DECLARE
  v_tenant uuid := app.current_tenant_id();
  v_actor uuid := auth.uid();
  v_role text := coalesce(public.current_app_role()::text,'');
  v_reviewer boolean;
  v_kind text;
  v_id uuid;
  v_key text;
  v_rows integer;
BEGIN
  IF v_tenant IS NULL OR v_actor IS NULL OR
     v_role NOT IN ('system_admin','principal','class_teacher','subject_teacher') THEN
    RAISE EXCEPTION 'Teacher Library authentication is required' USING errcode='42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app.tenants t WHERE t.id=v_tenant) THEN
    RAISE EXCEPTION 'Session tenant does not match this school database'
      USING errcode='42501';
  END IF;
  v_reviewer := v_role IN ('system_admin','principal');
  IF p_payload IS NULL OR jsonb_typeof(p_payload)<>'object' THEN
    RAISE EXCEPTION 'Expected a JSON object' USING errcode='22023';
  END IF;
  IF p_phase IS NULL OR p_phase NOT IN ('authorize','finalize') THEN
    RAISE EXCEPTION 'Unsupported permanent removal phase' USING errcode='22023';
  END IF;
  v_kind := p_payload->>'kind';
  v_id := public.safe_uuid(p_payload->>'id');
  IF v_kind IS NULL OR v_kind NOT IN ('resource','template') OR v_id IS NULL THEN
    RAISE EXCEPTION 'Select a valid teaching resource or custom template'
      USING errcode='22023';
  END IF;
  IF NOT public.license_write_allowed() THEN
    RAISE EXCEPTION 'The school licence is read-only' USING errcode='42501';
  END IF;
  IF NOT v_reviewer AND NOT coalesce(
      (SELECT s.enabled FROM public.teaching_library_settings s
       WHERE s.tenant_id=v_tenant),false) THEN
    RAISE EXCEPTION 'Teacher Library is disabled' USING errcode='42501';
  END IF;

  IF v_kind='resource' THEN
    SELECT r.file_key INTO v_key
    FROM public.teaching_resources r
    WHERE r.id=v_id AND r.tenant_id=v_tenant
      AND (v_reviewer OR r.owner_profile_id=v_actor);
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Resource not found or removal not permitted'
        USING errcode='42501';
    END IF;
  ELSE
    SELECT t.image_key INTO v_key
    FROM public.teaching_templates t
    WHERE t.id=v_id AND t.tenant_id=v_tenant
      AND (v_reviewer OR (t.owner_profile_id IS NOT NULL AND
                           t.owner_profile_id=v_actor));
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Template not found or removal not permitted'
        USING errcode='42501';
    END IF;
    -- Preserve approved and draft historical lesson layouts. Once a
    -- template is no longer referenced by any plan, it may be deleted.
    IF EXISTS(
      SELECT 1 FROM public.teaching_lesson_plans p
      WHERE p.tenant_id=v_tenant AND p.template_id=v_id
    ) THEN
      RAISE EXCEPTION 'This layout is used by saved lesson plans and cannot be permanently deleted'
        USING errcode='23503';
    END IF;
  END IF;

  IF p_phase='authorize' THEN
    RETURN jsonb_build_object('ok',true,'kind',v_kind,'id',v_id,'key',v_key);
  END IF;

  -- The Worker sends back the exact R2 object key authorized earlier.
  -- Never finalize deletion if the resource was replaced in the meantime.
  IF v_key IS DISTINCT FROM (p_payload->>'expected_key') THEN
    RAISE EXCEPTION 'Attachment changed; recheck before deleting'
      USING errcode='40001';
  END IF;
  IF v_kind='resource' THEN
    DELETE FROM public.teaching_resources r
      WHERE r.id=v_id AND r.tenant_id=v_tenant AND r.file_key=v_key
        AND (v_reviewer OR r.owner_profile_id=v_actor);
  ELSE
    DELETE FROM public.teaching_templates t
      WHERE t.id=v_id AND t.tenant_id=v_tenant AND t.image_key=v_key
        AND (v_reviewer OR (t.owner_profile_id IS NOT NULL
                            AND t.owner_profile_id=v_actor));
  END IF;
  GET DIAGNOSTICS v_rows=ROW_COUNT;
  IF v_rows<>1 THEN
    RAISE EXCEPTION 'Permanent removal was not completed; retry safely'
      USING errcode='40001';
  END IF;
  INSERT INTO public.teaching_library_deletion_audit
    (tenant_id,item_kind,item_id,actor_profile_id)
  VALUES(v_tenant,v_kind,v_id,v_actor);
  RETURN jsonb_build_object('ok',true,'kind',v_kind,'id',v_id,'deleted',true);
END
$body$;

REVOKE ALL ON FUNCTION public.teaching_library_file_delete(text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.teaching_library_file_delete(text,jsonb)
  TO edusentia_worker_runtime;

INSERT INTO app.schema_migrations(version) VALUES
  ('0092_teacher_library_permanent_file_deletion') ON CONFLICT DO NOTHING;
COMMIT;
