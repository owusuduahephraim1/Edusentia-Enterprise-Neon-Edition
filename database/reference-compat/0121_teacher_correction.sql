-- Reuse the versioned published -> returned -> published lifecycle.
-- No new exposed RPC, no change to score locks or Principal review.
CREATE FUNCTION public.teacher_correction_open(rid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT EXISTS(
   SELECT FROM public.student_reports r
   JOIN public.report_publications p ON p.report_id=r.id
   JOIN public.report_revisions v ON v.id=p.revision_id AND v.report_id=r.id
   JOIN public.report_revisions next_rev ON next_rev.report_id=r.id AND next_rev.version=v.version+1
   WHERE r.id=rid AND r.status='returned' AND r.deleted_at IS NULL
     AND p.approval_method='teacher_direct' AND p.revoked_by=p.published_by
     AND next_rev.reason LIKE 'Teacher correction: %'
     AND NOT EXISTS (SELECT FROM public.report_publications later
       JOIN public.report_revisions lv ON lv.id=later.revision_id
       WHERE later.report_id=r.id AND lv.version>v.version)
 )
$$;
REVOKE ALL ON FUNCTION public.teacher_correction_open(uuid) FROM PUBLIC,edusentia_worker_runtime;

CREATE FUNCTION public.teacher_correction_allowed(rid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT EXISTS(
   SELECT FROM public.student_reports r
   JOIN public.enrollments e ON e.id=r.enrollment_id AND e.active AND e.deleted_at IS NULL
   JOIN public.students s ON s.id=e.student_id AND s.status='active' AND s.deleted_at IS NULL
   JOIN public.terms t ON t.id=r.term_id AND t.academic_year_id=e.academic_year_id
   JOIN public.academic_years y ON y.id=t.academic_year_id AND y.is_active AND y.deleted_at IS NULL
   JOIN public.report_publications p ON p.report_id=r.id
   JOIN public.report_revisions v ON v.id=p.revision_id AND v.report_id=r.id
   WHERE r.id=rid AND r.deleted_at IS NULL AND r.archived_status IS NULL
     AND t.is_active AND t.deleted_at IS NULL AND current_date BETWEEN t.start_date AND t.end_date
     AND public.current_app_role()='class_teacher' AND public.is_assigned_class_teacher(e.class_id)
     AND public.report_principal_approval_is_optional() AND public.term_phase_writable(t.id,'reports',NULL)
     AND public.report_transition_deadline_allowed(r.id,'published')
     AND r.published_by=auth.uid() AND p.published_by=auth.uid() AND p.approval_method='teacher_direct'
     AND ((r.status='published' AND p.revoked_at IS NULL AND v.version=r.version)
       OR (r.status='returned' AND p.revoked_by=auth.uid() AND r.version>v.version+1
         AND NOT EXISTS (SELECT FROM public.report_publications later JOIN public.report_revisions lv ON lv.id=later.revision_id
           WHERE later.report_id=r.id AND lv.version>v.version)))
     AND NOT EXISTS (SELECT FROM public.report_correction_requests q
                     WHERE q.report_id=r.id AND q.status IN ('pending','approved'))
 )
$$;
REVOKE ALL ON FUNCTION public.teacher_correction_allowed(uuid) FROM PUBLIC,edusentia_worker_runtime;

-- Fail closed if a tenant has a different workflow. CREATE OR REPLACE retains its ACL.
DO $patch$
DECLARE src text; digest text;
BEGIN
  SELECT pg_get_functiondef(oid),md5(prosrc) INTO STRICT src,digest FROM pg_proc
    WHERE pronamespace='public'::regnamespace AND proname='allowed_report_transitions' AND prosecdef;
  IF digest<>'7823b0010981c6a470f351259cee8e1b' THEN RAISE EXCEPTION 'SOURCE_DRIFT_ALLOWED_REPORT_TRANSITIONS'; END IF;
  src:=replace(src,$old$and public.can_publish_report(target_report_id) then
    result := array_append(result,'published');
  end if;
  if current_status in$old$,$new$and public.can_publish_report(target_report_id)
     and (not public.teacher_correction_open(target_report_id) or public.teacher_correction_allowed(target_report_id)) then
    result := array_append(result,'published');
  end if;
  if current_status='published' and public.teacher_correction_allowed(target_report_id) then
    result := array_append(result,'returned');
  end if;
  if current_status in$new$);
  EXECUTE src;

  SELECT pg_get_functiondef(oid),md5(prosrc) INTO STRICT src,digest FROM pg_proc
    WHERE pronamespace='public'::regnamespace AND proname='transition_report_status' AND prosecdef;
  IF digest<>'0692bb9c2253b11ef89e7978e67e16b4' THEN RAISE EXCEPTION 'SOURCE_DRIFT_TRANSITION_REPORT_STATUS'; END IF;
  src:=replace(src,$old$  if target_status='approved' and not exists ($old$,$new$  if current_status='published' and target_status='returned' and public.current_app_role()='class_teacher' then
    if expected_version is null or public.teacher_correction_allowed(target_report_id) is not true then
      raise exception 'Refresh this report before correcting it' using errcode='42501';
    end if;
    if comment_text is null or left(comment_text,20)<>'Teacher correction: '
       or length(btrim(regexp_replace(substr(comment_text,21),'[[:space:]]+',' ','g'))) not between 10 and 500
       or length(comment_text)>520 then
      raise exception 'Give a correction reason of 10 to 500 characters' using errcode='22023';
    end if;
    perform 1 from public.report_publications where report_id=target_report_id and revoked_at is null
      and published_by=auth.uid() and approval_method='teacher_direct' for update;
    if not found then raise exception 'VERSION_CONFLICT'; end if;
  elsif current_status='returned' and public.teacher_correction_open(target_report_id) then
    if expected_version is null then raise exception 'VERSION_CONFLICT'; end if;
    if direct_publication then
      if public.teacher_correction_allowed(target_report_id) is not true then raise insufficient_privilege; end if;
      comment_text:='Corrected report republished by assigned Class Teacher';
    end if;
  end if;

  if target_status='approved' and not exists ($new$);
  EXECUTE src;

  SELECT pg_get_functiondef(oid),md5(prosrc) INTO STRICT src,digest FROM pg_proc
    WHERE pronamespace='public'::regnamespace AND proname='school_report_release' AND prosecdef;
  IF digest<>'729af5e1593ca3fe941af1348f65bd7d' THEN RAISE EXCEPTION 'SOURCE_DRIFT_SCHOOL_REPORT_RELEASE'; END IF;
  src:=replace(src,$old$WHEN r.id IS NULL THEN 'Report not created'$old$,$new$WHEN r.id IS NULL THEN 'Report not created'
      WHEN r.status='returned' AND public.teacher_correction_open(r.id) THEN 'Teacher correction in progress'$new$);
  EXECUTE src;

  SELECT pg_get_functiondef(oid),md5(prosrc) INTO STRICT src,digest FROM pg_proc
    WHERE pronamespace='public'::regnamespace AND proname='bulk_transition_class_reports' AND prosecdef;
  IF digest<>'9733d3bcd68adb2aa95148a6ad0bdc8e' THEN RAISE EXCEPTION 'SOURCE_DRIFT_BULK_TRANSITION_CLASS_REPORTS'; END IF;
  src:=replace(src,$old$and r.status=any(source_statuses)$old$,$new$and r.status=any(source_statuses)
      and not (r.status='returned' and public.teacher_correction_open(r.id))$new$);
  EXECUTE src;

  SELECT pg_get_functiondef(oid),md5(prosrc) INTO STRICT src,digest FROM pg_proc
    WHERE pronamespace='public'::regnamespace AND proname='family_event' AND prosecdef;
  IF digest<>'a84125684125aefec0110f4c9df3e7a0' THEN RAISE EXCEPTION 'SOURCE_DRIFT_FAMILY_EVENT'; END IF;
  src:=replace(src,$old$'A published report is available in Report Cards.'$old$,$new$CASE WHEN TG_OP='UPDATE' AND OLD.status='returned' AND OLD.published_at IS NOT NULL
    THEN 'A corrected report is available in Report Cards.'
    ELSE 'A published report is available in Report Cards.' END$new$);
  EXECUTE src;

END $patch$;
INSERT INTO app.schema_migrations(version) VALUES('0121_teacher_correction');
