-- One isolated school per database. Reuse the session-bound, sealed Android device.
DO $migration$
DECLARE f text; n int:=0;
 old_roles text:=$roles$'class_teacher','subject_teacher','parent_guardian'$roles$;
 new_roles text:=old_roles||$roles$,'system_admin','principal','accountant'$roles$;
BEGIN
 FOR f IN SELECT pg_get_functiondef(oid) FROM pg_proc WHERE pronamespace='public'::regnamespace AND prosecdef
 AND proname IN ('smart_push_enroll','smart_push_revoke','smart_push_preferences','smart_push_set_preferences') LOOP
  IF strpos(f,old_roles)=0 THEN RAISE EXCEPTION 'UNKNOWN_ROLE_GATE'; END IF;
  IF strpos(f,new_roles)=0 THEN EXECUTE replace(f,old_roles,new_roles); END IF;
  n:=n+1;
 END LOOP;
 IF n<>4 THEN RAISE EXCEPTION 'MISSING_PHONE_FUNCTIONS'; END IF;
END $migration$;
ALTER TABLE public.smart_push_devices ADD COLUMN IF NOT EXISTS staff_categories text[] NOT NULL DEFAULT '{}';
CREATE OR REPLACE FUNCTION public.staff_phone_preferences(sid uuid,qs time,qe time,cats jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE categories text[]; changed int;
BEGIN
 categories:=ARRAY(SELECT jsonb_array_elements_text(cats));
 IF qs IS NULL OR qe IS NULL OR qs=qe OR cardinality(categories) NOT BETWEEN 1 AND 7 OR
 array_position(categories,NULL) IS NOT NULL OR NOT categories <@ ARRAY['attendance','report','invoice','payment','exam','announcement','other']
 THEN RAISE EXCEPTION 'INVALID_PHONE_SETTINGS'; END IF;
 UPDATE public.smart_push_devices d SET quiet_start=qs,quiet_end=qe,staff_categories=categories,attendance_enabled=false,sba_enabled=false
 FROM authn.sessions s JOIN app.tenant_memberships m ON m.tenant_id=s.tenant_id AND m.user_id=s.user_id AND m.role=s.role
 WHERE s.id=sid AND s.id=d.session_id AND s.user_id=d.user_id AND s.tenant_id=d.tenant_id
 AND s.role::text=public.current_app_role()::text AND s.role IN ('system_admin','principal','accountant')
 AND s.assurance_level>=2 AND s.expires_at>now() AND s.revoked_at IS NULL AND m.status='active'
 AND d.tenant_id=app.current_tenant_id() AND d.user_id=auth.uid() AND d.revoked_at IS NULL AND d.grant_expires_at>now();
 GET DIAGNOSTICS changed=ROW_COUNT;
 RETURN changed;
END $$;
CREATE TABLE IF NOT EXISTS public.staff_phone_delivery(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),notice_id uuid NOT NULL REFERENCES public.notifications(id) ON DELETE CASCADE,
 device_id uuid NOT NULL REFERENCES public.smart_push_devices(id) ON DELETE CASCADE, UNIQUE(notice_id,device_id),
 attempts int NOT NULL DEFAULT 0, retry_at timestamptz NOT NULL DEFAULT now(),claim uuid,accepted_at timestamptz);
CREATE OR REPLACE VIEW public.staff_phone_visible AS
 SELECT n.id notice_id,d.id device_id,d.tenant_id,d.user_id,d.session_id,d.device_digest,d.token_digest,d.sealed_token
 FROM public.smart_push_devices d JOIN authn.sessions s ON s.id=d.session_id AND s.user_id=d.user_id AND s.tenant_id=d.tenant_id
 JOIN public.notifications n ON n.recipient_id=d.user_id
 CROSS JOIN LATERAL (SELECT lower(concat_ws(' ',to_jsonb(n)->>'entity_type',to_jsonb(n)->>'kind',to_jsonb(n)->>'type',n.title)) AS val) k
 WHERE s.role IN ('system_admin','principal','accountant') AND s.assurance_level>=2 AND s.expires_at>now() AND s.revoked_at IS NULL
 AND EXISTS (SELECT FROM app.tenant_memberships m WHERE m.user_id=s.user_id AND m.tenant_id=s.tenant_id AND m.role=s.role AND m.status='active')
 AND EXISTS (SELECT FROM authn.users u WHERE u.id=s.user_id AND u.disabled_at IS NULL)
 AND d.revoked_at IS NULL AND d.grant_expires_at>now() AND d.consent_at<=n.created_at AND n.read_at IS NULL
 AND coalesce(to_jsonb(n)->>'tenant_id',d.tenant_id::text)=d.tenant_id::text
 AND n.created_at>now()-interval '24 hours' AND n.created_at<=now()
 AND (CASE WHEN k.val~'attendance|absen' THEN 'attendance' WHEN k.val~'invoice|fee due|fee balance' THEN 'invoice'
 WHEN k.val~'payment|receipt|fee paid' THEN 'payment' WHEN k.val~'exam|sba|assessment' THEN 'exam'
 WHEN k.val~'report' THEN 'report' WHEN k.val~'notice|announcement|broadcast' THEN 'announcement' ELSE 'other' END)=ANY(d.staff_categories)
 AND CASE WHEN d.quiet_start<d.quiet_end THEN (now() AT TIME ZONE 'Africa/Accra')::time<d.quiet_start OR (now() AT TIME ZONE 'Africa/Accra')::time>=d.quiet_end
 ELSE (now() AT TIME ZONE 'Africa/Accra')::time>=d.quiet_end AND (now() AT TIME ZONE 'Africa/Accra')::time<d.quiet_start END;
CREATE OR REPLACE VIEW public.staff_phone_ready AS
 SELECT j.id,r.*,'staff'::text kind FROM public.staff_phone_delivery j JOIN public.staff_phone_visible r USING(notice_id,device_id)
 WHERE j.accepted_at IS NULL;
REVOKE ALL ON public.staff_phone_ready,public.staff_phone_visible,public.staff_phone_delivery FROM PUBLIC,edusentia_worker_runtime;
CREATE OR REPLACE FUNCTION public.staff_phone_claim(worker uuid) RETURNS TABLE(job_id uuid) LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 DELETE FROM public.staff_phone_delivery WHERE retry_at<now()-interval '3 days';
 INSERT INTO public.staff_phone_delivery(notice_id,device_id)
 SELECT r.notice_id,r.device_id FROM public.staff_phone_visible r WHERE NOT EXISTS
 (SELECT FROM public.staff_phone_delivery d WHERE d.notice_id=r.notice_id AND d.device_id=r.device_id)
 ORDER BY r.notice_id,r.device_id LIMIT 24 ON CONFLICT DO NOTHING;
 RETURN QUERY
 WITH candidates AS (SELECT j.id FROM public.staff_phone_delivery j JOIN public.staff_phone_ready r ON r.id=j.id WHERE j.attempts<3 AND j.retry_at<=now()
 ORDER BY j.retry_at,j.id LIMIT 6 FOR UPDATE OF j SKIP LOCKED)
 UPDATE public.staff_phone_delivery j SET attempts=attempts+1,claim=worker,retry_at=now()+interval '5 minutes' FROM candidates c WHERE c.id=j.id RETURNING j.id;
END;
$$;
CREATE OR REPLACE FUNCTION public.staff_phone_proof(job uuid,worker uuid) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT jsonb_build_object('tenantId',r.tenant_id,'userId',r.user_id,'sessionId',r.session_id,'deviceDigest',r.device_digest,'tokenDigest',r.token_digest,'sealedToken',r.sealed_token,'category',r.kind)
 FROM public.staff_phone_ready r JOIN public.staff_phone_delivery j ON j.id=r.id WHERE j.id=job AND j.claim=worker AND j.retry_at>now()
$$;
CREATE OR REPLACE FUNCTION public.staff_phone_complete(job uuid,worker uuid,ok boolean) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 UPDATE public.staff_phone_delivery SET claim=NULL,accepted_at=CASE WHEN ok THEN now() END WHERE id=job AND claim=worker AND accepted_at IS NULL
$$;
REVOKE ALL ON FUNCTION public.staff_phone_claim(uuid),public.staff_phone_proof(uuid,uuid),public.staff_phone_complete(uuid,uuid,boolean),public.staff_phone_preferences(uuid,time,time,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.staff_phone_claim(uuid),public.staff_phone_proof(uuid,uuid),public.staff_phone_complete(uuid,uuid,boolean),public.staff_phone_preferences(uuid,time,time,jsonb) TO edusentia_worker_runtime;
INSERT INTO app.schema_migrations(version) VALUES ('staff_phone_v1') ON CONFLICT DO NOTHING;
