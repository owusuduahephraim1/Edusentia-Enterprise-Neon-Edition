-- Optional Firebase FCM delivery queue. Requires PR #298 read-only
-- reminder preview and PR #305 encrypted, consented device records.
-- No production install without separate owner-protected schema approval.
BEGIN;
DO $preflight$
BEGIN
  IF to_regclass('public.smart_push_devices') IS NULL
    OR to_regprocedure('public.smart_reminder_preview()') IS NULL
    OR to_regclass('authn.sessions') IS NULL
    OR to_regclass('authn.users') IS NULL
    OR to_regclass('app.tenant_memberships') IS NULL
    OR to_regprocedure('app.set_request_context(uuid,uuid,text,smallint)') IS NULL THEN
    RAISE EXCEPTION 'SMART_PUSH_SENDER_DEPENDENCY_MISSING' USING ERRCODE='55000';
  END IF;
END $preflight$;

CREATE TABLE public.smart_push_deliveries (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 device_id uuid NOT NULL REFERENCES public.smart_push_devices(id) ON DELETE CASCADE,
 tenant_id uuid NOT NULL,
 reminder_key text NOT NULL CHECK(length(reminder_key) BETWEEN 12 AND 240),
 category text NOT NULL CHECK(category IN ('attendance','sba')),
 task_day date NOT NULL,
 attempts integer NOT NULL DEFAULT 1 CHECK(attempts BETWEEN 1 AND 3),
 claim_owner uuid NOT NULL,
 claim_expires_at timestamptz NOT NULL,
 next_attempt_at timestamptz NOT NULL DEFAULT now(),
 sent_at timestamptz,
 failed_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(device_id,category,task_day)
);
CREATE INDEX smart_push_claim_idx ON public.smart_push_deliveries
  (claim_expires_at,next_attempt_at)
  WHERE sent_at IS NULL AND failed_at IS NULL;
ALTER TABLE public.smart_push_deliveries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.smart_push_deliveries FROM PUBLIC;
REVOKE ALL ON public.smart_push_deliveries FROM edusentia_worker_runtime;

-- Aggregate at most ONE reminder per category per device per Ghana local day;
-- an SBA teacher with many incomplete subjects must not get spammed.
-- This RPC is internal to the protected Worker cron. Users cannot invoke it
-- through the certified-RPC route. Session, membership, disabled-user checks
-- and the approved teacher-only reminder RPC are re-evaluated for every claim.
CREATE FUNCTION public.smart_push_claim_due(p_worker uuid,p_limit integer DEFAULT 12)
RETURNS TABLE(job_id uuid) LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public','app','authn','auth','pg_temp'
AS $func$
DECLARE
 v_device record;
 v_item jsonb;
 v_items jsonb;
 v_job uuid;
 v_claimed integer:=0;
 v_limit integer:=least(greatest(coalesce(p_limit,1),1),24);
 v_now time:=(now() AT TIME ZONE 'Africa/Accra')::time;
 v_day date:=(now() AT TIME ZONE 'Africa/Accra')::date;
BEGIN
 IF p_worker IS NULL THEN RAISE EXCEPTION 'PUSH_WORKER_ID_REQUIRED' USING ERRCODE='22023'; END IF;
 FOR v_device IN
   SELECT d.id,d.tenant_id,d.user_id,d.session_id,d.device_digest,
          d.attendance_enabled,d.sba_enabled,d.quiet_start,d.quiet_end,
          s.assurance_level,m.role
     FROM public.smart_push_devices d
     JOIN authn.sessions s ON s.id=d.session_id AND s.user_id=d.user_id
       AND s.tenant_id=d.tenant_id AND s.revoked_at IS NULL
     JOIN authn.users u ON u.id=d.user_id AND u.disabled_at IS NULL
     JOIN app.tenant_memberships m ON m.user_id=d.user_id AND m.tenant_id=d.tenant_id
       AND m.status='active' AND m.role=s.role
       AND m.role IN ('class_teacher','subject_teacher')
     JOIN app.tenants t ON t.id=d.tenant_id AND t.status='active'
    WHERE d.revoked_at IS NULL AND d.consent_at<=now() AND d.grant_expires_at>now()
    ORDER BY d.last_seen_at DESC,d.id
    LIMIT least(v_limit*8,192)
 LOOP
   -- Quiet interval [start,end), supports midnight crossover. Equal
   -- endpoints mean always quiet, never send.
   IF v_device.quiet_start=v_device.quiet_end OR
      (v_device.quiet_start<v_device.quiet_end AND
       v_now>=v_device.quiet_start AND v_now<v_device.quiet_end) OR
      (v_device.quiet_start>v_device.quiet_end AND
       (v_now>=v_device.quiet_start OR v_now<v_device.quiet_end)) THEN
     CONTINUE;
   END IF;
   PERFORM app.set_request_context(v_device.tenant_id,v_device.user_id,
     v_device.role,v_device.assurance_level);
   v_items:=public.smart_reminder_preview();
   IF jsonb_typeof(v_items)<>'array' THEN
     RAISE EXCEPTION 'PUSH_REMINDER_PREVIEW_INVALID' USING ERRCODE='55000';
   END IF;
   FOR v_item IN SELECT value FROM jsonb_array_elements(v_items) AS x(value) LOOP
     IF v_item->>'due'<>'true' OR
        v_item->>'kind' NOT IN ('attendance','sba') OR
        length(v_item->>'reminderKey') NOT BETWEEN 12 AND 240 OR
        (v_item->>'kind'='attendance' AND NOT v_device.attendance_enabled) OR
        (v_item->>'kind'='sba' AND NOT v_device.sba_enabled) THEN
       CONTINUE;
     END IF;
     v_job:=NULL;
     INSERT INTO public.smart_push_deliveries(
       device_id,tenant_id,reminder_key,category,task_day,
       attempts,claim_owner,claim_expires_at,next_attempt_at
     ) VALUES(
       v_device.id,v_device.tenant_id,'daily:'||(v_item->>'kind')||':all-pending',
       v_item->>'kind',v_day,1,p_worker,now()+interval '2 minutes',now()
     )
     ON CONFLICT(device_id,category,task_day)
     DO UPDATE SET claim_owner=excluded.claim_owner,
       claim_expires_at=excluded.claim_expires_at,
       attempts=public.smart_push_deliveries.attempts+1
     WHERE public.smart_push_deliveries.sent_at IS NULL
       AND public.smart_push_deliveries.failed_at IS NULL
       AND public.smart_push_deliveries.attempts<3
       AND public.smart_push_deliveries.claim_expires_at<now()
       AND public.smart_push_deliveries.next_attempt_at<=now()
     RETURNING id INTO v_job;
     IF v_job IS NOT NULL THEN
       job_id:=v_job;RETURN NEXT;
       v_claimed:=v_claimed+1;
       IF v_claimed>=v_limit THEN RETURN; END IF;
     END IF;
   END LOOP;
 END LOOP;
END $func$;

-- Re-evaluate ANY still-due task in the aggregate category immediately
-- before HTTP POST, after rechecking
-- current membership, user status, school status and session validity.
-- Returns encrypted token bytes only to the protected Worker runtime.
CREATE FUNCTION public.smart_push_revalidate(p_job uuid,p_worker uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public','app','authn','auth','pg_temp'
AS $func$
DECLARE
 v record;
 v_items jsonb;
 v_now time:=(now() AT TIME ZONE 'Africa/Accra')::time;
BEGIN
 SELECT j.id,j.reminder_key,j.category,
        d.tenant_id,d.user_id,d.session_id,d.device_digest,
        d.token_digest,d.sealed_token,
        d.attendance_enabled,d.sba_enabled,d.quiet_start,d.quiet_end,
        s.assurance_level,m.role INTO v
   FROM public.smart_push_deliveries j
   JOIN public.smart_push_devices d ON d.id=j.device_id AND d.revoked_at IS NULL
     AND d.grant_expires_at>now()
     AND j.tenant_id=d.tenant_id
   JOIN authn.sessions s ON s.id=d.session_id AND s.user_id=d.user_id
     AND s.tenant_id=d.tenant_id AND s.revoked_at IS NULL
   JOIN authn.users u ON u.id=d.user_id AND u.disabled_at IS NULL
   JOIN app.tenant_memberships m ON m.user_id=d.user_id AND m.tenant_id=d.tenant_id
     AND m.status='active' AND m.role=s.role AND m.role IN ('class_teacher','subject_teacher')
   JOIN app.tenants t ON t.id=d.tenant_id AND t.status='active'
  WHERE j.id=p_job AND j.claim_owner=p_worker
    AND j.claim_expires_at>now() AND j.sent_at IS NULL AND j.failed_at IS NULL
    AND j.task_day=(now() AT TIME ZONE 'Africa/Accra')::date
    AND ((j.category='attendance' AND d.attendance_enabled)
      OR (j.category='sba' AND d.sba_enabled))
  LIMIT 1;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF v.quiet_start=v.quiet_end OR
    (v.quiet_start<v.quiet_end AND v_now>=v.quiet_start AND v_now<v.quiet_end) OR
    (v.quiet_start>v.quiet_end AND (v_now>=v.quiet_start OR v_now<v.quiet_end)) THEN
   RETURN NULL;
 END IF;
 PERFORM app.set_request_context(v.tenant_id,v.user_id,v.role,v.assurance_level);
 v_items:=public.smart_reminder_preview();
 IF jsonb_typeof(v_items)<>'array' OR NOT EXISTS(
    SELECT 1 FROM jsonb_array_elements(v_items) AS x(value)
    WHERE x.value->>'kind'=v.category
      AND length(x.value->>'reminderKey') BETWEEN 12 AND 240
      AND x.value->>'due'='true'
 ) THEN RETURN NULL; END IF;
 RETURN jsonb_build_object(
   'tenantId',v.tenant_id,'userId',v.user_id,'sessionId',v.session_id,
   'deviceDigest',v.device_digest,'tokenDigest',v.token_digest,
   'sealedToken',v.sealed_token,'category',v.category);
END $func$;

CREATE FUNCTION public.smart_push_complete(
 p_job uuid,p_worker uuid,p_success boolean,p_permanent boolean DEFAULT false
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public','pg_temp'
AS $func$
DECLARE v_updated integer;
BEGIN
 IF p_job IS NULL OR p_worker IS NULL OR p_success IS NULL OR p_permanent IS NULL THEN
   RAISE EXCEPTION 'PUSH_COMPLETION_INVALID' USING ERRCODE='22023';
 END IF;
 UPDATE public.smart_push_deliveries
 SET sent_at=CASE WHEN p_success THEN now() ELSE sent_at END,
     failed_at=CASE WHEN NOT p_success AND (p_permanent OR attempts>=3)
                    THEN now() ELSE failed_at END,
     next_attempt_at=CASE WHEN p_success THEN now()
       ELSE now()+(interval '5 minutes' * power(2,least(attempts-1,2))) END,
     claim_expires_at=now()
 WHERE id=p_job AND claim_owner=p_worker AND claim_expires_at>now()
   AND sent_at IS NULL AND failed_at IS NULL;
 GET DIAGNOSTICS v_updated=ROW_COUNT;
 RETURN v_updated=1;
END $func$;

REVOKE ALL ON FUNCTION public.smart_push_claim_due(uuid,integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.smart_push_revalidate(uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.smart_push_complete(uuid,uuid,boolean,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.smart_push_claim_due(uuid,integer) TO edusentia_worker_runtime;
GRANT EXECUTE ON FUNCTION public.smart_push_revalidate(uuid,uuid) TO edusentia_worker_runtime;
GRANT EXECUTE ON FUNCTION public.smart_push_complete(uuid,uuid,boolean,boolean) TO edusentia_worker_runtime;
INSERT INTO app.schema_migrations(version) VALUES('0112_smart_push_fcm_dispatch')
 ON CONFLICT DO NOTHING;
COMMIT;
