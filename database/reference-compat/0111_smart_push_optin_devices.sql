-- Opt-in encrypted FCM device enrollment for teachers. NO push sending or
-- production rollout by itself. Safe on synthetic school databases only until
-- independently protected schema approval. Stores no raw FCM token.
BEGIN;
CREATE TABLE public.smart_push_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  user_id uuid NOT NULL,
  session_id uuid NOT NULL,
  token_digest text NOT NULL CHECK(token_digest ~ '^[a-f0-9]{64}$'),
  sealed_token text NOT NULL CHECK ((revoked_at IS NOT NULL AND sealed_token='REVOKED') OR (revoked_at IS NULL AND length(sealed_token) BETWEEN 35 AND 8192)),
  device_digest text NOT NULL CHECK(device_digest ~ '^[a-f0-9]{64}$'),
  attendance_enabled boolean NOT NULL DEFAULT true,
  sba_enabled boolean NOT NULL DEFAULT true,
  quiet_start time NOT NULL DEFAULT TIME '20:00',
  quiet_end time NOT NULL DEFAULT TIME '06:00',
  consent_at timestamptz NOT NULL DEFAULT now(),
  -- Explicit opt-in remains valid for 30 days even after an ordinary 8-hour
  -- web session times out; explicit logout/security revocation still disables it.
  grant_expires_at timestamptz NOT NULL DEFAULT (now()+interval '30 days'),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  UNIQUE(tenant_id,token_digest),
  UNIQUE(tenant_id,device_digest)
);
CREATE INDEX smart_push_active_owner_idx ON public.smart_push_devices
  (tenant_id,user_id,session_id) WHERE revoked_at IS NULL;
CREATE INDEX smart_push_current_consent_idx ON public.smart_push_devices
  (grant_expires_at) WHERE revoked_at IS NULL;
ALTER TABLE public.smart_push_devices ENABLE ROW LEVEL SECURITY;
CREATE POLICY smart_push_self_policy ON public.smart_push_devices
  USING (tenant_id=app.current_tenant_id() AND user_id=auth.uid())
  WITH CHECK (tenant_id=app.current_tenant_id() AND user_id=auth.uid());
REVOKE ALL ON public.smart_push_devices FROM PUBLIC;
REVOKE ALL ON public.smart_push_devices FROM edusentia_worker_runtime;

-- Same physical device and same FCM token can be rebound to a fresh session
-- only by the currently authenticated teacher and explicit on-device opt-in.
-- Never trust user_id, tenant_id or role supplied in a JSON request.
CREATE FUNCTION public.smart_push_enroll(
  p_session uuid,p_token_digest text,p_sealed_token text,p_device_digest text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public','auth','app','pg_temp'
AS $f$
DECLARE
  v_tenant uuid := app.current_tenant_id();
  v_user uuid := auth.uid();
  v_role text := public.current_app_role()::text;
  v_attendance boolean := true;
  v_sba boolean := true;
  v_quiet_start time := time '20:00';
  v_quiet_end time := time '06:00';
BEGIN
  IF v_tenant IS NULL OR v_user IS NULL OR
     v_role IS NULL OR v_role NOT IN ('class_teacher','subject_teacher') THEN
    RAISE EXCEPTION 'PUSH_ENROLL_NOT_AUTHORIZED' USING ERRCODE='42501';
  END IF;
  IF p_session IS NULL OR p_token_digest !~ '^[a-f0-9]{64}$'
    OR p_device_digest !~ '^[a-f0-9]{64}$'
    OR length(p_sealed_token) NOT BETWEEN 35 AND 8192 THEN
    RAISE EXCEPTION 'PUSH_ENROLL_INVALID_INPUT' USING ERRCODE='22023';
  END IF;
  -- Keep same-teacher choices when a Firebase token rotates on the same
  -- physical device. Never import choices from another user or school.
  SELECT d.attendance_enabled,d.sba_enabled,d.quiet_start,d.quiet_end
    INTO v_attendance,v_sba,v_quiet_start,v_quiet_end
    FROM public.smart_push_devices d
   WHERE d.tenant_id=v_tenant AND d.user_id=v_user
     AND d.device_digest=p_device_digest AND d.revoked_at IS NULL
   ORDER BY d.last_seen_at DESC LIMIT 1;
  v_attendance:=coalesce(v_attendance,true);
  v_sba:=coalesce(v_sba,true);
  v_quiet_start:=coalesce(v_quiet_start,time '20:00');
  v_quiet_end:=coalesce(v_quiet_end,time '06:00');
  -- Preserve the delivery ledger for this teacher and installation. A delete
  -- would cascade into the queue and permit a second alert on the same day.
  DELETE FROM public.smart_push_devices d
    WHERE d.tenant_id=v_tenant AND d.token_digest=p_token_digest
      AND d.device_digest<>p_device_digest;
  UPDATE public.smart_push_devices d SET
    session_id=p_session,token_digest=p_token_digest,sealed_token=p_sealed_token,
    consent_at=now(),grant_expires_at=now()+interval '30 days',last_seen_at=now()
    WHERE d.tenant_id=v_tenant AND d.user_id=v_user AND d.device_digest=p_device_digest
      AND d.revoked_at IS NULL;
  IF FOUND THEN
    RETURN jsonb_build_object('registered',true,'deliveryEnabled',false);
  END IF;
  -- A previously assigned token/device cannot keep a second active owner
  -- within the same isolated tenant database.
  DELETE FROM public.smart_push_devices d
   WHERE d.tenant_id=v_tenant AND
      (d.token_digest=p_token_digest OR d.device_digest=p_device_digest);
  INSERT INTO public.smart_push_devices(
    tenant_id,user_id,session_id,token_digest,sealed_token,device_digest,
    attendance_enabled,sba_enabled,quiet_start,quiet_end
  ) VALUES(v_tenant,v_user,p_session,p_token_digest,p_sealed_token,p_device_digest,
    v_attendance,v_sba,v_quiet_start,v_quiet_end);
  RETURN jsonb_build_object('registered',true,'deliveryEnabled',false);
END $f$;

CREATE FUNCTION public.smart_push_revoke(p_session uuid,p_token_digest text DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public','auth','app','pg_temp'
AS $f$
DECLARE
 v_tenant uuid:=app.current_tenant_id();
 v_user uuid:=auth.uid();
 v_removed integer;
BEGIN
 IF v_tenant IS NULL OR v_user IS NULL OR
    coalesce(public.current_app_role()::text,'') NOT IN ('class_teacher','subject_teacher') THEN
   RAISE EXCEPTION 'PUSH_REVOKE_NOT_AUTHORIZED' USING ERRCODE='42501';
 END IF;
 IF p_session IS NULL OR
    (p_token_digest IS NOT NULL AND p_token_digest !~ '^[a-f0-9]{64}$') THEN
   RAISE EXCEPTION 'PUSH_REVOKE_INVALID_INPUT' USING ERRCODE='22023';
 END IF;
 UPDATE public.smart_push_devices SET revoked_at=now(),sealed_token='REVOKED'
   WHERE tenant_id=v_tenant AND user_id=v_user AND session_id=p_session
     AND revoked_at IS NULL
     AND (p_token_digest IS NULL OR token_digest=p_token_digest);
 GET DIAGNOSTICS v_removed=ROW_COUNT;
 RETURN v_removed;
END $f$;

CREATE FUNCTION public.smart_push_preferences(p_session uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public','auth','app','pg_temp'
AS $f$
DECLARE
 v_tenant uuid:=app.current_tenant_id();
 v_user uuid:=auth.uid();
 v_count integer;
 v_prefs record;
BEGIN
 IF v_tenant IS NULL OR v_user IS NULL OR
    coalesce(public.current_app_role()::text,'') NOT IN ('class_teacher','subject_teacher') THEN
   RAISE EXCEPTION 'PUSH_PREFERENCES_NOT_AUTHORIZED' USING ERRCODE='42501';
 END IF;
 SELECT count(*)::integer INTO v_count FROM public.smart_push_devices
  WHERE tenant_id=v_tenant AND user_id=v_user AND session_id=p_session AND revoked_at IS NULL
     AND grant_expires_at>now();
 SELECT attendance_enabled,sba_enabled,quiet_start,quiet_end INTO v_prefs
  FROM public.smart_push_devices
  WHERE tenant_id=v_tenant AND user_id=v_user AND session_id=p_session AND revoked_at IS NULL
     AND grant_expires_at>now()
  ORDER BY last_seen_at DESC LIMIT 1;
 RETURN jsonb_build_object(
   'registeredDeviceCount',v_count,'deliveryEnabled',false,
   'consentLifetimeDays',30,
   'attendanceEnabled',coalesce(v_prefs.attendance_enabled,true),
   'sbaEnabled',coalesce(v_prefs.sba_enabled,true),
   'quietStart',coalesce(to_char(v_prefs.quiet_start,'HH24:MI'),'20:00'),
   'quietEnd',coalesce(to_char(v_prefs.quiet_end,'HH24:MI'),'06:00'));
END $f$;

-- Preferences are scoped to the current tenant, teacher and active session.
CREATE FUNCTION public.smart_push_set_preferences(
  p_session uuid,p_attendance boolean,p_sba boolean,p_quiet_start time,p_quiet_end time
) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public','auth','app','pg_temp'
AS $f$
DECLARE
 v_tenant uuid:=app.current_tenant_id();
 v_user uuid:=auth.uid();
 v_count integer;
BEGIN
 IF v_tenant IS NULL OR v_user IS NULL OR
    coalesce(public.current_app_role()::text,'') NOT IN ('class_teacher','subject_teacher') THEN
   RAISE EXCEPTION 'PUSH_PREFERENCES_NOT_AUTHORIZED' USING ERRCODE='42501';
 END IF;
 IF p_session IS NULL OR p_attendance IS NULL OR p_sba IS NULL
   OR p_quiet_start IS NULL OR p_quiet_end IS NULL THEN
   RAISE EXCEPTION 'PUSH_PREFERENCES_INVALID' USING ERRCODE='22023';
 END IF;
 UPDATE public.smart_push_devices SET
   attendance_enabled=p_attendance,sba_enabled=p_sba,
   quiet_start=p_quiet_start,quiet_end=p_quiet_end,last_seen_at=now()
 WHERE tenant_id=v_tenant AND user_id=v_user AND session_id=p_session
   AND revoked_at IS NULL AND grant_expires_at>now();
 GET DIAGNOSTICS v_count=ROW_COUNT;
 RETURN v_count;
END $f$;

REVOKE ALL ON FUNCTION public.smart_push_enroll(uuid,text,text,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.smart_push_revoke(uuid,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.smart_push_preferences(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.smart_push_set_preferences(uuid,boolean,boolean,time,time) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.smart_push_enroll(uuid,text,text,text) TO edusentia_worker_runtime;
GRANT EXECUTE ON FUNCTION public.smart_push_revoke(uuid,text) TO edusentia_worker_runtime;
GRANT EXECUTE ON FUNCTION public.smart_push_preferences(uuid) TO edusentia_worker_runtime;
GRANT EXECUTE ON FUNCTION public.smart_push_set_preferences(uuid,boolean,boolean,time,time) TO edusentia_worker_runtime;
INSERT INTO app.schema_migrations(version) VALUES('0111_smart_push_optin_devices')
  ON CONFLICT DO NOTHING;
COMMIT;
