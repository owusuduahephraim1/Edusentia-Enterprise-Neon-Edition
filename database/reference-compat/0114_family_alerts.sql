-- Isolated tenant database, installed in a transaction by the protected migration.
-- No historical replay. A link is verified separately from account creation.
CREATE TABLE public.family_alerts(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL,
 link_id uuid NOT NULL, recipient uuid NOT NULL, student_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('attendance','report','invoice','payment','announcement','exam')),
 email_requested boolean NOT NULL DEFAULT false, email_attempts int NOT NULL DEFAULT 0, email_accepted timestamptz,
 email_retry timestamptz NOT NULL DEFAULT now(), detail text NOT NULL, source_id uuid NOT NULL, revision text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), due_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,recipient,student_id,kind,source_id,revision));
CREATE INDEX family_inbox ON public.family_alerts(tenant_id,recipient,created_at DESC);
CREATE TABLE public.family_settings(
 tenant_id uuid NOT NULL, recipient uuid NOT NULL, email_enabled boolean NOT NULL DEFAULT false,
 categories text[] NOT NULL DEFAULT ARRAY['report','attendance','invoice','payment','announcement','exam'],
 PRIMARY KEY(tenant_id,recipient));
CREATE TABLE public.family_delivery(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), alert_id uuid NOT NULL REFERENCES public.family_alerts(id) ON DELETE CASCADE,
 device_id uuid NOT NULL REFERENCES public.smart_push_devices(id) ON DELETE CASCADE,
 claim uuid, retry_at timestamptz NOT NULL DEFAULT now(), attempts integer NOT NULL DEFAULT 0,
 accepted_at timestamptz, UNIQUE(alert_id,device_id));
ALTER TABLE public.family_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.family_delivery ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.family_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.family_alerts,public.family_delivery,public.family_settings FROM PUBLIC,edusentia_worker_runtime;

CREATE VIEW public.family_eligible AS
 SELECT DISTINCT t.id tenant_id,g.id link_id,g.student_id,g.auth_user_id recipient,
 g.can_view_reports,g.verified_at,coalesce(p.email_enabled,false) email_enabled,
 coalesce(p.categories,ARRAY['report','attendance','invoice','payment','announcement','exam']) categories
 FROM public.guardian_links g JOIN public.students st ON st.id=g.student_id AND st.deleted_at IS NULL AND st.status='active'
 JOIN authn.users u ON u.id=g.auth_user_id AND u.disabled_at IS NULL
 JOIN app.tenant_memberships m ON m.user_id=u.id AND m.status='active' AND m.role='parent_guardian'
 JOIN app.tenants t ON t.id=m.tenant_id AND t.status='active'
 LEFT JOIN public.family_settings p ON p.recipient=u.id AND p.tenant_id=t.id
 WHERE g.can_receive_notifications AND g.verified_at IS NOT NULL AND g.verified_at<=now();
REVOKE ALL ON public.family_eligible FROM PUBLIC,edusentia_worker_runtime;

CREATE FUNCTION public.family_reset_link() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF NEW.auth_user_id IS DISTINCT FROM OLD.auth_user_id OR NEW.student_id IS DISTINCT FROM OLD.student_id
 OR NEW.guardian_id IS DISTINCT FROM OLD.guardian_id OR NOT NEW.can_receive_notifications THEN NEW.verified_at:=NULL; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER family_link_reset BEFORE UPDATE ON public.guardian_links FOR EACH ROW EXECUTE FUNCTION public.family_reset_link();

CREATE FUNCTION public.family_enqueue(child uuid,k text,info text,source uuid,rev text,due timestamptz DEFAULT now())
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE g record; a uuid;
BEGIN
 FOR g IN SELECT DISTINCT ON (recipient) * FROM public.family_eligible
 WHERE student_id=child AND tenant_id=app.current_tenant_id() AND k=ANY(categories)
 AND (k<>'report' OR can_view_reports) ORDER BY recipient,link_id LOOP
 INSERT INTO public.family_alerts(tenant_id,link_id,recipient,student_id,kind,detail,source_id,revision,due_at,email_requested)
 VALUES(g.tenant_id,g.link_id,g.recipient,child,k,info,source,rev,due,g.email_enabled)
 ON CONFLICT DO NOTHING RETURNING id INTO a;
 IF a IS NULL THEN CONTINUE; END IF;
 INSERT INTO public.family_delivery(alert_id,device_id,retry_at)
 SELECT a,d.id,due FROM public.smart_push_devices d JOIN authn.sessions s ON s.id=d.session_id
 AND s.role='parent_guardian' AND s.user_id=d.user_id AND s.tenant_id=d.tenant_id AND s.assurance_level>=2 AND s.revoked_at IS NULL AND s.expires_at>now()
 WHERE d.tenant_id=g.tenant_id AND d.user_id=g.recipient AND d.revoked_at IS NULL AND d.grant_expires_at>now() AND d.consent_at<=now();
 END LOOP;
END $$;

CREATE FUNCTION public.family_event() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE child uuid; day date;
BEGIN
 IF app.current_tenant_id() IS NULL OR auth.uid() IS NULL THEN RETURN NEW; END IF;
 IF TG_TABLE_NAME='student_attendance_entries' THEN
 IF TG_OP='UPDATE' AND NEW.attendance_status IS NOT DISTINCT FROM OLD.attendance_status THEN RETURN NEW; END IF;
 IF NEW.attendance_status IS NULL OR NEW.attendance_status NOT IN ('present','absent','late','excused') THEN RETURN NEW; END IF;
 SELECT e.student_id,r.attendance_date INTO child,day FROM public.enrollments e JOIN public.class_attendance_registers r ON r.class_id=e.class_id WHERE e.id=NEW.enrollment_id AND r.id=NEW.register_id;
 IF child IS NOT NULL THEN
 PERFORM public.family_enqueue(child,'attendance',CASE WHEN TG_OP='UPDATE' THEN 'Attendance corrected' ELSE 'Attendance recorded' END||' for '||to_char(day,'DD Mon YYYY')||': '||NEW.attendance_status,NEW.id,gen_random_uuid()::text);
 END IF;
 ELSIF TG_TABLE_NAME='student_reports' THEN
 IF NEW.status='published' AND NEW.deleted_at IS NULL AND (TG_OP='INSERT' OR OLD.status IS DISTINCT FROM NEW.status OR OLD.version IS DISTINCT FROM NEW.version) THEN
 SELECT student_id INTO child FROM public.enrollments WHERE id=NEW.enrollment_id;
 PERFORM public.family_enqueue(child,'report','A published report is available in Report Cards.',NEW.id,NEW.version::text);
 END IF;
 ELSIF TG_TABLE_NAME='finance_fee_invoices' THEN
 PERFORM public.family_enqueue(NEW.student_id,'invoice','A new fee invoice is available.',NEW.id,'issued');
 ELSIF TG_TABLE_NAME='finance_fee_transactions' AND NEW.entry_type='payment' AND NEW.credit_amount>0 AND NEW.reversal_of_id IS NULL THEN
 PERFORM public.family_enqueue(NEW.student_id,'payment','A fee payment was recorded. Check your statement for details.',NEW.id,'received');
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER family_attendance AFTER INSERT OR UPDATE OF attendance_status ON public.student_attendance_entries FOR EACH ROW EXECUTE FUNCTION public.family_event();
CREATE TRIGGER family_report AFTER INSERT OR UPDATE OF status,version ON public.student_reports FOR EACH ROW EXECUTE FUNCTION public.family_event();
CREATE TRIGGER family_invoice AFTER INSERT ON public.finance_fee_invoices FOR EACH ROW EXECUTE FUNCTION public.family_event();
CREATE TRIGGER family_payment AFTER INSERT ON public.finance_fee_transactions FOR EACH ROW EXECUTE FUNCTION public.family_event();

-- Replace only the old publication recipient loop. Other workflow recipients are preserved.
DO $migration$
DECLARE f text; i int;
BEGIN
 SELECT pg_get_functiondef('public.create_workflow_notifications(uuid,public.report_status)'::regprocedure) INTO f;
 i:=strpos(f,'elsif target_status=''published'' then');
 IF i=0 OR strpos(f,'gl.can_receive_notifications')<i THEN RAISE EXCEPTION 'unexpected report workflow'; END IF;
 EXECUTE left(f,i-1)||'end if; end; $function$';
 FOR f IN SELECT pg_get_functiondef(oid) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN
 ('smart_push_enroll','smart_push_revoke','smart_push_preferences','smart_push_set_preferences') LOOP
 IF strpos(f,'''class_teacher'',''subject_teacher''')=0 THEN RAISE EXCEPTION 'unexpected role gate'; END IF;
 EXECUTE replace(f,'''class_teacher'',''subject_teacher''','''class_teacher'',''subject_teacher'',''parent_guardian''');
 END LOOP;
END $migration$;

CREATE VIEW public.family_visible AS
 SELECT a.* FROM public.family_alerts a JOIN public.family_eligible g USING(tenant_id,link_id,recipient,student_id)
 WHERE g.verified_at<=a.created_at AND a.kind=ANY(g.categories) AND a.due_at<=now()
 AND (a.kind<>'report' OR (g.can_view_reports AND EXISTS(SELECT 1 FROM public.student_reports r JOIN public.enrollments e ON e.id=r.enrollment_id
 WHERE r.id=a.source_id AND r.version::text=a.revision AND r.status='published' AND r.deleted_at IS NULL AND e.student_id=a.student_id)));
REVOKE ALL ON public.family_visible FROM PUBLIC,edusentia_worker_runtime;

CREATE FUNCTION public.family_portal(op text,p jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE tid uuid:=app.current_tenant_id(); uid uuid:=auth.uid(); result jsonb; cats text[]; msg text; eid uuid; child uuid; due timestamptz;
BEGIN
 IF tid IS NULL OR uid IS NULL THEN RAISE insufficient_privilege; END IF;
 PERFORM public.require_sensitive_access();
 IF public.is_system_admin() THEN
 IF op='links' THEN
 SELECT jsonb_agg(jsonb_build_object('id',g.id,'guardian',u.email,'child',concat_ws(' ',st.first_name,st.last_name),'verified',g.verified_at IS NOT NULL AND g.can_receive_notifications,'reports',g.can_view_reports)) INTO result
 FROM public.guardian_links g JOIN authn.users u ON u.id=g.auth_user_id AND u.disabled_at IS NULL
 JOIN public.students st ON st.id=g.student_id AND st.deleted_at IS NULL
 JOIN app.tenant_memberships m ON m.tenant_id=tid AND m.user_id=u.id AND m.role='parent_guardian' AND m.status='active';
 RETURN coalesce(result,'[]'::jsonb);
 ELSIF op IN ('verify','revoke') THEN
 UPDATE public.guardian_links SET verified_at=CASE WHEN op='verify' THEN now() END,can_receive_notifications=(op='verify')
 WHERE id=(p->>'id')::uuid AND auth_user_id=(SELECT id FROM authn.users WHERE email::text=p->>'guardian' AND disabled_at IS NULL)
 AND student_id IN (SELECT id FROM public.students WHERE concat_ws(' ',first_name,last_name)=p->>'child' AND deleted_at IS NULL);
 IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
 RETURN '{"ok":true}';
 ELSIF op IN ('announcement','exam') THEN
 msg:=btrim(p->>'message'); eid:=(p->>'id')::uuid; due:=coalesce((p->>'due')::timestamptz,now());
 IF coalesce(length(msg),0) NOT BETWEEN 1 AND 500 OR eid IS NULL OR due>now()+interval '1 year' THEN RAISE invalid_parameter_value; END IF;
 FOR child IN SELECT DISTINCT student_id FROM public.family_eligible WHERE tenant_id=tid LOOP
 PERFORM public.family_enqueue(child,op,msg,eid,'published',due);
 END LOOP;
 RETURN '{"ok":true}';
 END IF;
 ELSIF public.current_app_role()::text='parent_guardian' THEN
 IF op='settings' THEN
 SELECT array_agg(DISTINCT x) INTO cats FROM jsonb_array_elements_text(p->'categories') x WHERE x IN ('attendance','report','exam','invoice','payment','announcement');
 INSERT INTO public.family_settings VALUES(tid,uid,coalesce((p->>'email')::boolean,false),coalesce(cats,ARRAY[]::text[]))
 ON CONFLICT(tenant_id,recipient) DO UPDATE SET email_enabled=excluded.email_enabled,categories=excluded.categories;
 ELSIF op<>'inbox' THEN RAISE insufficient_privilege; END IF;
 RETURN jsonb_build_object('eligible',EXISTS(SELECT 1 FROM public.family_eligible WHERE tenant_id=tid AND recipient=uid),
 'settings',(SELECT to_jsonb(f)-'recipient'-'tenant_id' FROM public.family_settings f WHERE tenant_id=tid AND recipient=uid),
 'items',coalesce((SELECT jsonb_agg(x) FROM (SELECT a.kind,a.detail,a.due_at,concat_ws(' ',st.first_name,st.last_name) child FROM public.family_visible a JOIN public.students st ON st.id=a.student_id WHERE a.tenant_id=tid AND a.recipient=uid ORDER BY a.due_at DESC LIMIT 100)x),'[]'));
 END IF;
 RAISE insufficient_privilege;
END $$;
CREATE VIEW public.family_ready AS
 SELECT j.id,d.tenant_id,d.user_id,d.session_id,d.device_digest,d.token_digest,d.sealed_token,a.kind
 FROM public.family_delivery j JOIN public.family_visible a ON a.id=j.alert_id
 JOIN public.smart_push_devices d ON d.id=j.device_id AND d.tenant_id=a.tenant_id AND d.user_id=a.recipient
 JOIN authn.sessions s ON s.id=d.session_id AND s.user_id=d.user_id AND s.tenant_id=d.tenant_id
 WHERE s.role='parent_guardian' AND s.assurance_level>=2 AND s.expires_at>now() AND s.revoked_at IS NULL
 AND d.revoked_at IS NULL AND d.grant_expires_at>now() AND d.consent_at<=a.created_at
 AND j.accepted_at IS NULL AND a.due_at>now()-interval '24 hours'
 AND CASE WHEN d.quiet_start<d.quiet_end THEN (now() AT TIME ZONE 'Africa/Accra')::time<d.quiet_start OR (now() AT TIME ZONE 'Africa/Accra')::time>=d.quiet_end
 ELSE (now() AT TIME ZONE 'Africa/Accra')::time>=d.quiet_end AND (now() AT TIME ZONE 'Africa/Accra')::time<d.quiet_start END;
REVOKE ALL ON public.family_ready FROM PUBLIC,edusentia_worker_runtime;
CREATE FUNCTION public.family_claim(worker uuid) RETURNS TABLE(job_id uuid) LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 WITH candidates AS (SELECT j.id FROM public.family_delivery j JOIN public.family_ready r ON r.id=j.id WHERE j.attempts<3 AND j.retry_at<=now()
 ORDER BY j.retry_at,j.id LIMIT 6 FOR UPDATE OF j SKIP LOCKED)
 UPDATE public.family_delivery j SET attempts=attempts+1,claim=worker,retry_at=now()+interval '5 minutes' FROM candidates c WHERE c.id=j.id RETURNING j.id
$$;
CREATE FUNCTION public.family_proof(job uuid,worker uuid) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT jsonb_build_object('tenantId',r.tenant_id,'userId',r.user_id,'sessionId',r.session_id,'deviceDigest',r.device_digest,'tokenDigest',r.token_digest,'sealedToken',r.sealed_token,'category',r.kind)
 FROM public.family_ready r JOIN public.family_delivery j ON j.id=r.id WHERE j.id=job AND j.claim=worker AND j.retry_at>now()
$$;
CREATE FUNCTION public.family_complete(job uuid,worker uuid,ok boolean) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 UPDATE public.family_delivery SET claim=NULL,accepted_at=CASE WHEN ok THEN now() END WHERE id=job AND claim=worker AND accepted_at IS NULL
$$;
CREATE FUNCTION public.family_mail_claim() RETURNS TABLE(job uuid,school uuid,address text)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $mail$
 WITH eligible AS (
 SELECT a.id,u.email::text address FROM public.family_alerts a
 JOIN public.family_visible v ON v.id=a.id
 JOIN public.family_settings f ON f.tenant_id=a.tenant_id AND f.recipient=a.recipient AND f.email_enabled
 JOIN authn.users u ON u.id=a.recipient AND u.disabled_at IS NULL
 WHERE a.email_requested AND a.email_accepted IS NULL AND a.email_attempts<3 AND a.email_retry<=now()
 AND a.due_at>now()-interval '24 hours' AND u.email IS NOT NULL
 AND (now() at time zone 'Africa/Accra')::time>=time '06:00' AND (now() at time zone 'Africa/Accra')::time<time '20:00'
 ORDER BY a.email_retry,a.id LIMIT 5 FOR UPDATE OF a SKIP LOCKED)
 UPDATE public.family_alerts a SET email_retry=now()+interval '10 minutes',email_attempts=email_attempts+1
 FROM eligible e WHERE a.id=e.id RETURNING a.id,a.tenant_id,e.address
$mail$;
CREATE FUNCTION public.family_mail_done(job uuid) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $mail$
 UPDATE public.family_alerts SET email_accepted=now() WHERE id=job AND email_requested AND email_attempts>0 AND email_accepted IS NULL
$mail$;
DO $acl$
DECLARE f regprocedure;
BEGIN
 FOR f IN SELECT oid::regprocedure FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('family_mail_claim','family_mail_done','family_event','family_reset_link','family_enqueue','family_portal','family_claim','family_proof','family_complete') LOOP
 EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,edusentia_worker_runtime',f);
 END LOOP;
END $acl$;
GRANT EXECUTE ON FUNCTION public.family_mail_claim(),public.family_mail_done(uuid),public.family_portal(text,jsonb),public.family_claim(uuid),public.family_proof(uuid,uuid),public.family_complete(uuid,uuid,boolean) TO edusentia_worker_runtime;
INSERT INTO app.schema_migrations(version) VALUES('0114_family_alerts');
