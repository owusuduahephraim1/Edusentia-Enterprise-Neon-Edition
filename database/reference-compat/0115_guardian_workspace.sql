-- Applied in a transaction to one isolated school or empty template.
-- Preserve enrolled authenticators. Clear only compulsory flags without a verified factor.
UPDATE app.tenant_memberships m SET mfa_required=false WHERE m.role='parent_guardian' AND m.mfa_required
 AND NOT EXISTS(SELECT FROM authn.mfa_totp_factors f WHERE f.user_id=m.user_id AND f.verified_at IS NOT NULL AND f.disabled_at IS NULL);
UPDATE public.profiles p SET mfa_required=false WHERE p.role='parent_guardian' AND p.mfa_required
 AND EXISTS(SELECT FROM app.tenant_memberships m WHERE m.user_id=p.id AND m.role='parent_guardian' AND NOT m.mfa_required)
 AND NOT EXISTS(SELECT FROM authn.mfa_totp_factors f WHERE f.user_id=p.id AND f.verified_at IS NOT NULL AND f.disabled_at IS NULL);
ALTER TABLE public.family_alerts ADD COLUMN read_at timestamptz;

CREATE OR REPLACE FUNCTION public.family_enqueue(child uuid,k text,info text,source uuid,rev text,due timestamptz DEFAULT now())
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
 AND s.role='parent_guardian' AND s.user_id=d.user_id AND s.tenant_id=d.tenant_id AND s.assurance_level>=1 AND EXISTS (SELECT 1 FROM app.tenant_memberships m WHERE m.tenant_id=s.tenant_id AND m.user_id=s.user_id AND m.role='parent_guardian' AND m.status='active' AND (NOT m.mfa_required OR s.assurance_level>=2)) AND s.revoked_at IS NULL AND s.expires_at>now()
 WHERE d.tenant_id=g.tenant_id AND d.user_id=g.recipient AND d.revoked_at IS NULL AND d.grant_expires_at>now() AND d.consent_at<=now();
 END LOOP;
END $$;
CREATE OR REPLACE VIEW public.family_ready AS
 SELECT j.id,d.tenant_id,d.user_id,d.session_id,d.device_digest,d.token_digest,d.sealed_token,a.kind
 FROM public.family_delivery j JOIN public.family_visible a ON a.id=j.alert_id
 JOIN public.smart_push_devices d ON d.id=j.device_id AND d.tenant_id=a.tenant_id AND d.user_id=a.recipient
 JOIN authn.sessions s ON s.id=d.session_id AND s.user_id=d.user_id AND s.tenant_id=d.tenant_id
 WHERE s.role='parent_guardian' AND s.assurance_level>=1 AND EXISTS (SELECT 1 FROM app.tenant_memberships m WHERE m.tenant_id=s.tenant_id AND m.user_id=s.user_id AND m.role='parent_guardian' AND m.status='active' AND (NOT m.mfa_required OR s.assurance_level>=2)) AND s.expires_at>now() AND s.revoked_at IS NULL
 AND d.revoked_at IS NULL AND d.grant_expires_at>now() AND d.consent_at<=a.created_at
 AND j.accepted_at IS NULL AND a.due_at>now()-interval '24 hours'
 AND CASE WHEN d.quiet_start<d.quiet_end THEN (now() AT TIME ZONE 'Africa/Accra')::time<d.quiet_start OR (now() AT TIME ZONE 'Africa/Accra')::time>=d.quiet_end
 ELSE (now() AT TIME ZONE 'Africa/Accra')::time>=d.quiet_end AND (now() AT TIME ZONE 'Africa/Accra')::time<d.quiet_start END;
REVOKE ALL ON public.family_ready FROM PUBLIC,edusentia_worker_runtime;
CREATE OR REPLACE VIEW public.family_visible AS
 SELECT a.* FROM public.family_alerts a JOIN public.family_eligible g USING(tenant_id,link_id,recipient,student_id)
 WHERE g.verified_at<=a.created_at AND a.kind=ANY(g.categories) AND a.due_at<=now()
 AND (a.kind<>'report' OR (g.can_view_reports AND EXISTS(SELECT 1 FROM public.student_reports r JOIN public.enrollments e ON e.id=r.enrollment_id
 WHERE r.id=a.source_id AND r.version::text=a.revision AND r.status='published' AND r.deleted_at IS NULL AND e.student_id=a.student_id)));
REVOKE ALL ON public.family_visible FROM PUBLIC,edusentia_worker_runtime;

CREATE FUNCTION public.guardian_workspace(op text,p jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
 SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE tid uuid:=app.current_tenant_id(); uid uuid:=auth.uid(); result jsonb; opt boolean;
BEGIN
 IF tid IS NULL OR uid IS NULL OR public.current_app_role()::text IS DISTINCT FROM 'parent_guardian' OR NOT EXISTS(
 SELECT FROM app.tenant_memberships m JOIN app.tenants t ON t.id=m.tenant_id AND t.status='active'
 WHERE m.user_id=uid AND m.tenant_id=tid AND m.role='parent_guardian' AND m.status='active') THEN RAISE insufficient_privilege; END IF;
 PERFORM public.require_sensitive_access();
 IF op='security' THEN
   opt:=(p->>'enabled')::boolean;
   IF opt IS NULL OR (NOT opt AND public.current_aal() IS DISTINCT FROM 'aal2') THEN RAISE insufficient_privilege; END IF;
   UPDATE app.tenant_memberships SET mfa_required=opt WHERE tenant_id=tid AND user_id=uid AND role='parent_guardian';
   UPDATE public.profiles SET mfa_required=opt WHERE id=uid AND role='parent_guardian';
   IF NOT opt THEN
     UPDATE authn.mfa_totp_factors SET disabled_at=now() WHERE user_id=uid AND disabled_at IS NULL;
   END IF;
   UPDATE authn.sessions SET revoked_at=now() WHERE user_id=uid AND tenant_id=tid AND revoked_at IS NULL;
   RETURN jsonb_build_object('ok',true);
 ELSIF op='read' THEN
   UPDATE public.family_alerts a SET read_at=now() WHERE a.tenant_id=tid AND a.recipient=uid AND a.read_at IS NULL
    AND (p->>'id'='all' OR a.id::text=p->>'id') AND EXISTS(SELECT FROM public.family_visible v WHERE v.id=a.id);
 ELSIF op<>'workspace' THEN RAISE insufficient_privilege; END IF;
 SELECT jsonb_build_object(
 'mfa',(SELECT mfa_required FROM app.tenant_memberships WHERE user_id=uid AND tenant_id=tid AND role='parent_guardian'),
 'unread',(SELECT count(*) FROM public.family_visible WHERE tenant_id=tid AND recipient=uid AND read_at IS NULL),
 'updates',coalesce((SELECT jsonb_agg(q) FROM (SELECT a.id,a.kind,a.detail,a.due_at,a.read_at,concat_ws(' ',s.first_name,s.last_name) child
 FROM public.family_visible a JOIN public.students s ON s.id=a.student_id WHERE a.tenant_id=tid AND a.recipient=uid
 ORDER BY (a.read_at IS NULL) DESC,a.due_at DESC LIMIT 100)q),'[]'::jsonb),
 'children',coalesce((SELECT jsonb_agg(q ORDER BY q.full_name) FROM (
 SELECT s.id,concat_ws(' ',s.first_name,nullif(s.middle_name,''),s.last_name) full_name,s.admission_no,to_jsonb(s)->>'photo_url' photo_url,c.name class_name,
 concat_ws(' ',tr.first_name,tr.last_name) teacher,y.name school_year,t.name term,t.start_date,t.end_date,
 EXISTS(SELECT FROM public.guardian_links g WHERE g.student_id=s.id AND g.auth_user_id=uid AND g.can_view_reports) reports_allowed,
 coalesce((SELECT jsonb_agg(jsonb_build_object('date',r.attendance_date,'status',a.attendance_status) ORDER BY r.attendance_date DESC)
 FROM public.class_attendance_registers r LEFT JOIN public.student_attendance_entries a ON a.register_id=r.id AND a.enrollment_id=e.id
 WHERE r.class_id=e.class_id AND r.term_id=t.id AND r.attendance_date<=current_date),'[]'::jsonb) attendance,
 coalesce((SELECT jsonb_agg(jsonb_build_object('day',b.day_of_week,'start',b.period_start,'end',b.period_end,'subject',sub.name) ORDER BY b.day_of_week,b.period_start)
 FROM public.class_timetable_entries b JOIN public.subjects sub ON sub.id=b.subject_id AND sub.active AND sub.deleted_at IS NULL
 WHERE b.active AND b.class_id=e.class_id AND b.academic_year_id=y.id),'[]'::jsonb) timetable
 FROM public.students s LEFT JOIN LATERAL(SELECT * FROM public.enrollments en WHERE en.student_id=s.id AND en.active AND en.deleted_at IS NULL ORDER BY en.updated_at DESC LIMIT 1)e ON true
 LEFT JOIN public.classes c ON c.id=e.class_id AND c.deleted_at IS NULL
 LEFT JOIN public.teachers tr ON tr.id=c.class_teacher_record_id AND tr.active AND tr.deleted_at IS NULL
 LEFT JOIN public.academic_years y ON y.id=e.academic_year_id AND y.deleted_at IS NULL
 LEFT JOIN LATERAL(SELECT * FROM public.terms tm WHERE tm.academic_year_id=y.id AND tm.is_active AND tm.deleted_at IS NULL ORDER BY tm.sequence DESC LIMIT 1)t ON true
 WHERE s.deleted_at IS NULL AND s.status='active' AND EXISTS(SELECT FROM public.guardian_links g WHERE g.student_id=s.id AND g.auth_user_id=uid AND g.can_view_reports)
 )q),'[]'::jsonb)) INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.guardian_workspace(text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.guardian_workspace(text,jsonb) TO edusentia_worker_runtime;
INSERT INTO app.schema_migrations(version) VALUES('0115_guardian_workspace');