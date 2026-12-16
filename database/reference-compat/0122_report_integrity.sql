-- Keep the automatic school remark separate from personally authored feedback.
ALTER TABLE public.student_reports ADD COLUMN direct_principal_comment text;

CREATE FUNCTION public.report_automatic_remark(rid uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT CASE
   WHEN avg(sr.total_score)>=90 THEN 'An exceptional academic performance. Well done!'
   WHEN avg(sr.total_score)>=80 THEN 'Excellent results. Maintain this high standard.'
   WHEN avg(sr.total_score)>=70 THEN 'Very good results. Keep striving for excellence.'
   WHEN avg(sr.total_score)>=60 THEN 'Good academic performance. Aim for greater consistency.'
   WHEN avg(sr.total_score)>=50 THEN 'Fair results. A regular study routine will support progress.'
   WHEN avg(sr.total_score)>=40 THEN 'Regular academic support is recommended next term.'
   WHEN avg(sr.total_score)>=0 THEN 'Focused support and frequent progress checks are needed.'
 END FROM public.subject_results sr WHERE sr.report_id=rid AND sr.total_score BETWEEN 0 AND 100
 AND EXISTS(SELECT FROM public.assessment_score_entries a WHERE a.subject_result_id=sr.id AND a.raw_score IS NOT NULL)
$$;
REVOKE ALL ON FUNCTION public.report_automatic_remark(uuid) FROM PUBLIC,edusentia_worker_runtime;

-- Rank the active class in this school year and term independently of publication order.
-- A missing report/required mark holds the position until the class can be compared.
DO $$ BEGIN
 IF md5((SELECT prosrc FROM pg_proc WHERE oid='public.report_position(uuid)'::regprocedure)) IS DISTINCT FROM 'ebbf045e9fb0a4d59bc301eda51ca05d' THEN RAISE EXCEPTION 'POSITION_SOURCE_DRIFT'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.report_position(target_report_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE result jsonb;
BEGIN
 IF auth.uid() IS NULL THEN RAISE insufficient_privilege; END IF;
 IF public.can_view_report(target_report_id) IS NOT TRUE AND NOT EXISTS(
    SELECT FROM public.student_reports r JOIN public.enrollments e ON e.id=r.enrollment_id
    JOIN public.students s ON s.id=e.student_id
    WHERE r.id=target_report_id AND public.current_app_role()='student' AND s.profile_id=auth.uid()
      AND s.deleted_at IS NULL AND r.status='published' AND r.deleted_at IS NULL
      AND NOT coalesce((public.finance_student_hold_status(s.id)->>'block_grade_details')::boolean,false))
 THEN RAISE insufficient_privilege; END IF;
 WITH target AS (
  SELECT e.class_id,r.term_id,e.academic_year_id FROM public.student_reports r
  JOIN public.enrollments e ON e.id=r.enrollment_id
  WHERE r.id=target_report_id AND r.deleted_at IS NULL AND e.deleted_at IS NULL
 ), roster AS (
  SELECT e.id eid,r.id rid,t.class_id FROM target t
  JOIN public.enrollments e ON e.class_id=t.class_id AND e.academic_year_id=t.academic_year_id
  JOIN public.students s ON s.id=e.student_id AND s.deleted_at IS NULL AND s.status='active'
  LEFT JOIN public.student_reports r ON r.enrollment_id=e.id AND r.term_id=t.term_id
    AND r.deleted_at IS NULL AND r.status<>'withdrawn'
  WHERE e.active AND e.deleted_at IS NULL
 ), scores AS (
  SELECT x.eid,x.rid,avg(sr.total_score) mean_score,
    count(sr.total_score)>0 AND bool_and(sr.total_score IS NOT NULL
      AND EXISTS(SELECT FROM public.assessment_score_entries a WHERE a.subject_result_id=sr.id AND a.raw_score IS NOT NULL)
      AND NOT EXISTS(SELECT FROM public.assessment_components ac WHERE ac.scheme_id=sr.scheme_id AND ac.required
        AND NOT EXISTS(SELECT FROM public.assessment_score_entries a
          WHERE a.subject_result_id=sr.id AND a.component_id=ac.id AND a.raw_score IS NOT NULL))) complete
  FROM roster x
  LEFT JOIN (public.class_subjects cs JOIN public.subjects sb ON sb.id=cs.subject_id AND sb.active AND sb.deleted_at IS NULL)
    ON cs.class_id=x.class_id AND cs.active
  LEFT JOIN public.subject_results sr ON sr.report_id=x.rid AND sr.subject_id=cs.subject_id
  GROUP BY x.eid,x.rid
 ), ranked AS (
  SELECT rid,dense_rank() over(order by mean_score desc nulls last) pos,
   count(*) over() size,bool_and(complete) over() ready FROM scores
 )
 SELECT jsonb_build_object('class_size',size,'position',CASE WHEN ready THEN pos ELSE 0 END,'ready',ready)
 INTO result FROM ranked WHERE rid=target_report_id;
 RETURN coalesce(result,'{"position":0,"class_size":0,"ready":false}'::jsonb);
END $$;

-- Preserve ACLs, version guards, audit events and snapshot creation. A caller chooses
-- inclusion only via the existing comment parameter. Text is always server-computed.
DO $patch$
DECLARE src text; digest text;
BEGIN
  SELECT pg_get_functiondef(oid),md5(prosrc) INTO STRICT src,digest FROM pg_proc
    WHERE pronamespace='public'::regnamespace AND proname='transition_report_status' AND prosecdef;
  IF digest<>'db3535866751a0874ec85927b3f54643' THEN RAISE EXCEPTION 'SOURCE_DRIFT_TRANSITION_REPORT_STATUS'; END IF;
  src:=replace(src,$old$  direct_publication boolean:=false;$old$,$new$  direct_publication boolean:=false;
  include_remark boolean:=coalesce(comment_text,'') NOT LIKE '%[omit automatic principal comment]';$new$);
  src:=replace(src,$old$  perform set_config('app.report_write'$old$,$new$  if direct_publication then
    publication_reason:=publication_reason||case when include_remark then ' (automatic remark enabled)' else ' (automatic remark disabled)' end;
  end if;
  perform set_config('app.report_write'$new$);
  src:=replace(src,$old$    status=target_status,$old$,$new$    status=target_status,
    direct_principal_comment=case when direct_publication and include_remark and nullif(btrim(head_comment),'') is null
      then public.report_automatic_remark(target_report_id) end,$new$);
  EXECUTE src;

  SELECT pg_get_functiondef(oid),md5(prosrc) INTO STRICT src,digest FROM pg_proc
    WHERE pronamespace='public'::regnamespace AND proname='school_report_release' AND prosecdef;
  IF digest<>'db398a7f1543a54e70e74235af374754' THEN RAISE EXCEPTION 'SOURCE_DRIFT_SCHOOL_REPORT_RELEASE'; END IF;
  src:=replace(src,$old$SET status='published',version=version+1,$old$,$new$SET status='published',version=version+1,
    direct_principal_comment=CASE WHEN nullif(btrim(head_comment),'') IS NULL THEN public.report_automatic_remark(item.id) END,$new$);
  EXECUTE src;

  SELECT pg_get_functiondef(oid),md5(prosrc) INTO STRICT src,digest FROM pg_proc
    WHERE pronamespace='public'::regnamespace AND proname='archive_on_event' AND prosecdef;
  IF digest<>'52b9d5c2309ea93c88f052d410e79ef5' THEN RAISE EXCEPTION 'SOURCE_DRIFT_ARCHIVE_ON_EVENT'; END IF;
  src:=replace(src,$old$'signature',CASE WHEN NEW.approval_method='principal_approved' THEN
   (SELECT signature_path FROM public.headteachers WHERE active AND deleted_at IS NULL AND employment_status='active'
    ORDER BY signature_updated_at DESC NULLS LAST LIMIT 1) END,
   $old$,$new$'signature',signer.signature_path,'signer_name',signer.full_name,
   'publication_method',NEW.approval_method,
   $new$);
  src:=replace(src,$old$WHERE r.id=NEW.report_id;$old$,$new$LEFT JOIN LATERAL (
    SELECT h.signature_path,concat_ws(' ',h.first_name,nullif(h.middle_name,''),h.last_name) full_name
    FROM public.headteachers h WHERE h.active AND h.deleted_at IS NULL AND h.employment_status='active'
    ORDER BY CASE WHEN btrim(coalesce(h.signature_path,''))<>'' THEN 0 ELSE 1 END,h.updated_at DESC,h.created_at DESC LIMIT 1
   ) signer ON true WHERE r.id=NEW.report_id;$new$);
  EXECUTE src;

  SELECT pg_get_functiondef(oid),md5(prosrc) INTO STRICT src,digest FROM pg_proc
    WHERE pronamespace='public'::regnamespace AND proname='finance_portal_report_detail' AND prosecdef;
  IF digest<>'b64da3e3520515909a676fa2114278bf' THEN RAISE EXCEPTION 'SOURCE_DRIFT_FINANCE_PORTAL_REPORT_DETAIL'; END IF;
  src:=replace(src,$old$'head_comment',r.head_comment,$old$,$new$'head_comment',r.head_comment,'direct_principal_comment',r.direct_principal_comment,$new$);
  src:=replace(src,$old$r.attendance_present$old$,$new$r.days_present$new$);
  src:=replace(src,$old$r.attendance_total$old$,$new$r.days_school_opened$new$);
  EXECUTE src;

END $patch$;
INSERT INTO app.schema_migrations(version) VALUES('0122_report_integrity');
