-- 0099: Tenant-guarded deletion requests for teacher-owned approved plans
-- and atomic deletion of historical multi-record weekly plans.
-- An approved lesson can be permanently deleted only by school leadership.
BEGIN;

CREATE TABLE IF NOT EXISTS public.teaching_lesson_deletion_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  requester_profile_id uuid NOT NULL,
  plan_ids uuid[] NOT NULL,
  plan_versions jsonb NOT NULL,
  week_number integer NOT NULL CHECK (week_number BETWEEN 1 AND 20),
  scope text NOT NULL CHECK (scope IN ('single','historical_group')),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','completed','rejected','cancelled')),
  reason text NOT NULL DEFAULT '',
  resolution_note text NOT NULL DEFAULT '',
  resolved_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  CHECK (cardinality(plan_ids) BETWEEN 1 AND 50)
);
CREATE INDEX IF NOT EXISTS teaching_lesson_deletion_requests_tenant_status_idx
  ON public.teaching_lesson_deletion_requests (tenant_id,status,created_at DESC);
CREATE INDEX IF NOT EXISTS teaching_lesson_deletion_requests_requester_idx
  ON public.teaching_lesson_deletion_requests (tenant_id,requester_profile_id,created_at DESC);
ALTER TABLE public.teaching_lesson_deletion_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teaching_lesson_deletion_requests FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.teaching_lesson_deletion_requests FROM PUBLIC;
REVOKE ALL ON TABLE public.teaching_lesson_deletion_requests FROM edusentia_worker_runtime;

CREATE OR REPLACE FUNCTION public.teaching_library_plan_removal(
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
  v_payload jsonb;
  v_items jsonb;
  v_item jsonb;
  v_plan public.teaching_lesson_plans%rowtype;
  v_request public.teaching_lesson_deletion_requests%rowtype;
  v_ids uuid[] := ARRAY[]::uuid[];
  v_id uuid;
  v_first_scheme uuid;
  v_first_teacher uuid;
  v_first_class uuid;
  v_first_subject uuid;
  v_first_week integer;
  v_version integer;
  v_rows integer;
  v_scope text;
  v_reason text;
  v_out jsonb;
BEGIN
  IF v_tenant IS NULL OR v_actor IS NULL OR
     v_role NOT IN ('system_admin','principal','class_teacher','subject_teacher') OR
     NOT EXISTS (SELECT 1 FROM app.tenants t WHERE t.id=v_tenant) THEN
    RAISE EXCEPTION 'Teacher Library authentication and school context are required'
      USING errcode='42501';
  END IF;
  v_lead := v_role IN ('system_admin','principal');
  IF p_payload IS NULL OR jsonb_typeof(p_payload)<>'object' THEN
    RAISE EXCEPTION 'Expected a JSON object' USING errcode='22023';
  END IF;
  IF p_action='list' THEN
    RETURN jsonb_build_object('plan_deletion_requests',coalesce((
      SELECT jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC)
      FROM (
        SELECT r.id,r.requester_profile_id,r.plan_ids,r.week_number,r.scope,
          r.status,r.reason,r.resolution_note,r.created_at,r.resolved_at,r.resolved_by
        FROM public.teaching_lesson_deletion_requests r
        WHERE r.tenant_id=v_tenant AND
          (v_lead OR r.requester_profile_id=v_actor)
        ORDER BY r.created_at DESC LIMIT 150
      ) x
    ),'[]'::jsonb));
  END IF;

  IF NOT public.license_write_allowed() THEN
    RAISE EXCEPTION 'School licence is read-only' USING errcode='42501';
  END IF;
  IF NOT v_lead AND NOT coalesce((
      SELECT t.enabled FROM public.teaching_library_settings t
        WHERE t.tenant_id=v_tenant),false) THEN
    RAISE EXCEPTION 'Teacher Library is disabled' USING errcode='42501';
  END IF;

  IF p_action IN ('cancel','resolve') THEN
    v_id:=public.safe_uuid(p_payload->>'id');
    IF v_id IS NULL THEN RAISE EXCEPTION 'Select a deletion request' USING errcode='22023'; END IF;
    SELECT * INTO v_request FROM public.teaching_lesson_deletion_requests r
      WHERE r.id=v_id AND r.tenant_id=v_tenant FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Deletion request not found' USING errcode='P0002'; END IF;
    IF v_request.status<>'pending' THEN
      RAISE EXCEPTION 'This request has already been resolved' USING errcode='40001';
    END IF;
    IF p_action='cancel' THEN
      IF NOT v_lead AND v_request.requester_profile_id<>v_actor THEN
        RAISE EXCEPTION 'Only the requester can cancel their request' USING errcode='42501';
      END IF;
      UPDATE public.teaching_lesson_deletion_requests
        SET status='cancelled',resolved_by=v_actor,resolved_at=now()
        WHERE id=v_id AND tenant_id=v_tenant;
      RETURN jsonb_build_object('ok',true,'status','cancelled','id',v_id);
    END IF;
    IF NOT v_lead THEN
      RAISE EXCEPTION 'Only school leadership can decide approved-plan deletion'
        USING errcode='42501';
    END IF;
    IF p_payload->>'decision' NOT IN ('approve','reject') THEN
      RAISE EXCEPTION 'Choose approve or reject' USING errcode='22023';
    END IF;
    v_reason:=left(trim(coalesce(p_payload->>'note','')),500);
    IF p_payload->>'decision'='reject' THEN
      UPDATE public.teaching_lesson_deletion_requests SET
        status='rejected',resolution_note=v_reason,
        resolved_at=now(),resolved_by=v_actor
        WHERE id=v_id AND tenant_id=v_tenant;
      RETURN jsonb_build_object('ok',true,'status','rejected','id',v_id);
    END IF;
    -- Approval rechecks every plan and optimistic version. No partial deletes.
    v_items:=v_request.plan_versions;
    v_scope:=v_request.scope;
  ELSIF p_action IN ('request','delete_group') THEN
    v_items:=p_payload->'plans';
    v_scope:=p_payload->>'scope';
    IF v_scope NOT IN ('single','historical_group') THEN
      RAISE EXCEPTION 'Specify a single lesson or one historical weekly group'
        USING errcode='22023';
    END IF;
  ELSE
    RAISE EXCEPTION 'Unknown plan removal operation' USING errcode='22023';
  END IF;

  IF jsonb_typeof(v_items)<>'array' OR
     jsonb_array_length(v_items) NOT BETWEEN 1 AND 50 OR
     (v_scope='single' AND jsonb_array_length(v_items)<>1) OR
     (v_scope='historical_group' AND jsonb_array_length(v_items)<2) THEN
    RAISE EXCEPTION 'Select 1 to 50 valid records from one lesson week'
      USING errcode='22023';
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(v_items) AS e(value) LOOP
    IF jsonb_typeof(v_item)<>'object' THEN
      RAISE EXCEPTION 'Expected a versioned lesson record' USING errcode='22023';
    END IF;
    v_id:=public.safe_uuid(v_item->>'id');
    IF v_id IS NULL OR v_id=ANY(v_ids) THEN
      RAISE EXCEPTION 'Lesson IDs must be valid and unique' USING errcode='22023';
    END IF;
    BEGIN
      v_version:=(v_item->>'expected_version')::integer;
    EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN
      RAISE EXCEPTION 'Invalid lesson version' USING errcode='22023';
    END;
    IF v_version IS NULL THEN
      RAISE EXCEPTION 'The lesson version is required' USING errcode='22023';
    END IF;
    SELECT * INTO v_plan FROM public.teaching_lesson_plans p
      WHERE p.id=v_id AND p.tenant_id=v_tenant FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Lesson no longer exists' USING errcode='P0002'; END IF;
    IF v_plan.version<>v_version THEN
      RAISE EXCEPTION 'One or more lessons changed; refresh before deleting'
        USING errcode='40001';
    END IF;
    IF NOT v_lead AND (v_plan.teacher_profile_id<>v_actor OR
      NOT public.teaching_library_assigned(v_plan.class_id,v_plan.subject_id)) THEN
      RAISE EXCEPTION 'Only your assigned lessons can be requested for deletion'
        USING errcode='42501';
    END IF;
    IF v_first_scheme IS NULL THEN
      v_first_scheme:=v_plan.scheme_id;
      v_first_teacher:=v_plan.teacher_profile_id;
      v_first_class:=v_plan.class_id;
      v_first_subject:=v_plan.subject_id;
      v_first_week:=v_plan.week_number;
    ELSIF v_first_scheme IS DISTINCT FROM v_plan.scheme_id OR
      v_first_teacher IS DISTINCT FROM v_plan.teacher_profile_id OR
      v_first_class IS DISTINCT FROM v_plan.class_id OR
      v_first_subject IS DISTINCT FROM v_plan.subject_id OR
      v_first_week IS DISTINCT FROM v_plan.week_number THEN
      RAISE EXCEPTION 'Historical group must contain one teacher, subject, class and scheme week'
        USING errcode='22023';
    END IF;
    IF p_action='delete_group' AND NOT v_lead AND
       v_plan.status NOT IN ('draft','changes_requested') THEN
      RAISE EXCEPTION 'Approved or submitted lessons require leadership approval'
        USING errcode='42501';
    END IF;
    v_ids:=array_append(v_ids,v_id);
  END LOOP;

  IF p_action='request' THEN
    IF v_lead THEN
      RAISE EXCEPTION 'School leadership can delete a verified group directly'
        USING errcode='22023';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.teaching_lesson_deletion_requests r
      WHERE r.tenant_id=v_tenant AND r.status='pending'
        AND r.plan_ids && v_ids
    ) THEN
      RAISE EXCEPTION 'A deletion request already covers one of these lessons'
        USING errcode='23505';
    END IF;
    v_reason:=left(trim(coalesce(p_payload->>'reason','')),500);
    IF length(v_reason)<5 THEN
      RAISE EXCEPTION 'Provide a brief reason for deleting approved lesson records'
        USING errcode='22023';
    END IF;
    INSERT INTO public.teaching_lesson_deletion_requests
      (tenant_id,requester_profile_id,plan_ids,plan_versions,week_number,scope,reason)
    VALUES (v_tenant,v_actor,v_ids,v_items,v_first_week,v_scope,v_reason)
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('ok',true,'id',v_id,'status','pending','count',cardinality(v_ids));
  END IF;

  -- All rows have been locked, version-checked and authorized. One transaction
  -- either deletes the complete group and writes receipts or deletes none.
  FOREACH v_id IN ARRAY v_ids LOOP
    DELETE FROM public.teaching_lesson_plans p
      WHERE p.id=v_id AND p.tenant_id=v_tenant;
    GET DIAGNOSTICS v_rows=ROW_COUNT;
    IF v_rows<>1 THEN
      RAISE EXCEPTION 'Group deletion was not completed; no changes committed'
        USING errcode='40001';
    END IF;
    INSERT INTO public.teaching_library_deletion_audit
      (tenant_id,item_kind,item_id,actor_profile_id)
    VALUES (v_tenant,'plan',v_id,v_actor);
  END LOOP;
  IF p_action='resolve' THEN
    UPDATE public.teaching_lesson_deletion_requests
      SET status='completed',resolution_note=v_reason,
      resolved_at=now(),resolved_by=v_actor
      WHERE id=v_request.id AND tenant_id=v_tenant;
  END IF;
  RETURN jsonb_build_object('ok',true,'deleted',true,
    'count',cardinality(v_ids),'status','completed');
END
$body$;

REVOKE ALL ON FUNCTION public.teaching_library_plan_removal(text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.teaching_library_plan_removal(text,jsonb)
  TO edusentia_worker_runtime;

INSERT INTO app.schema_migrations(version)
  VALUES ('0099_teacher_lesson_approved_historical_removal')
  ON CONFLICT DO NOTHING;
COMMIT;
