-- Each school has an isolated database. Only extend the roster and canonical
-- row writer. Submission, approval, CSV and all existing teacher rules stay intact.
DO $patch$
DECLARE
 src text:=pg_get_functiondef('public.sba_workspace(text,jsonb)'::regprocedure);
 anchor text;
 replacements text[][]:=ARRAY[
 [$a$v_leader boolean;$a$,$a$v_leader boolean;
  v_admin_score boolean:=false;$a$],
 [$a$IF p_action='roster' THEN$a$,$a$v_admin_score:=coalesce(v_role='system_admin' AND public.is_academic_manager()
       AND public.term_phase_writable(v_term,'scores',null),false);
  IF p_action='roster' THEN$a$],
 [$a$'writable',public.can_score_class_subject_for_term(v_class,v_subject,v_term) AND v_role IN ('class_teacher','subject_teacher'),$a$,
  $a$'writable',v_admin_score OR (public.can_score_class_subject_for_term(v_class,v_subject,v_term) AND v_role IN ('class_teacher','subject_teacher')),$a$],
 [$a$IF v_role NOT IN ('class_teacher','subject_teacher') OR
       NOT public.can_score_class_subject_for_term(v_class,v_subject,v_term) THEN$a$,
  $a$IF NOT v_admin_score AND (v_role NOT IN ('class_teacher','subject_teacher') OR
       NOT public.can_score_class_subject_for_term(v_class,v_subject,v_term)) THEN$a$],
 [$a$IF v_expected<>0 OR NOT public.can_create_report_for_class_term(v_class,v_term) THEN$a$,
  $a$IF v_expected<>0 OR NOT (v_admin_score OR public.can_create_report_for_class_term(v_class,v_term)) THEN$a$],
 [$a$v_fingerprint:=md5((p_payload-'request_id')::text);$a$,
  $a$IF v_admin_score THEN v_reason:='School administrator SBA entry'; END IF;
    v_fingerprint:=md5((p_payload-'request_id')::text);$a$]
 ];
BEGIN
 FOR i IN 1..array_length(replacements,1) LOOP
   anchor:=replacements[i][1];
   IF cardinality(string_to_array(src,anchor))<>2 THEN RAISE EXCEPTION 'SBA_SOURCE_DRIFT %',i; END IF;
   src:=replace(src,anchor,replacements[i][2]);
 END LOOP;
 EXECUTE src;
END $patch$;

ALTER TABLE public.report_publications DROP CONSTRAINT report_publications_approval_method_check,
 ADD CONSTRAINT report_publications_approval_method_check
 CHECK(approval_method IN ('principal_approved','teacher_direct','admin_direct'));

CREATE FUNCTION public.school_report_release(p_term uuid,p_snapshot text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $school$
DECLARE
 actor uuid:=auth.uid();
 tenant uuid:=app.current_tenant_id();
 preview jsonb;
 batch uuid[];
 item record;
 rev uuid;
 new_version integer;
 reason constant text:='School administrator direct publication';
BEGIN
 IF actor IS NULL OR public.current_app_role()::text IS DISTINCT FROM 'system_admin'
   OR public.is_academic_manager() IS NOT TRUE
   OR NOT EXISTS(SELECT FROM app.tenants WHERE id=tenant) THEN
   RAISE EXCEPTION 'School administrator required' USING errcode='42501';
 END IF;
 PERFORM public.require_sensitive_access();
 IF p_snapshot IS NOT NULL THEN
   -- Serialize releases and prevent phantoms during the final readiness check.
   LOCK TABLE public.student_reports IN SHARE ROW EXCLUSIVE MODE NOWAIT;
   LOCK TABLE public.terms,public.academic_period_controls,public.enrollments,public.students,
    public.classes,public.class_subjects,public.subjects,public.assessment_schemes,
    public.assessment_components,public.subject_results,public.assessment_score_entries
    IN SHARE MODE NOWAIT;
 END IF;
 IF NOT EXISTS(SELECT FROM public.terms WHERE id=p_term AND deleted_at IS NULL) THEN
   RAISE EXCEPTION 'Unknown term' USING errcode='22023';
 END IF;
 WITH roster AS MATERIALIZED (
   SELECT e.id eid,c.id cid,c.name class_name,t.academic_year_id yr,
    coalesce(cp.full_name,nullif(concat_ws(' ',tr.first_name,tr.last_name),''),'Unassigned') class_teacher,
    r.id rid,r.status::text stage,r.version,r.teacher_comment,
    CASE WHEN r.status='published' THEN NULL
      WHEN r.id IS NULL THEN 'Report not created'
      WHEN r.status NOT IN ('draft','returned','submitted','class_reviewed','approved') THEN 'Report locked or withdrawn'
      WHEN public.report_transition_deadline_allowed(r.id,'published') IS NOT TRUE THEN 'Publication locked or deadline passed'
      WHEN nullif(btrim(r.teacher_comment),'') IS NULL THEN 'Class teacher comment missing'
    END problem
   FROM public.terms t JOIN public.enrollments e ON e.academic_year_id=t.academic_year_id
   JOIN public.students s ON s.id=e.student_id
   JOIN public.classes c ON c.id=e.class_id
   LEFT JOIN public.profiles cp ON cp.id=c.class_teacher_id AND cp.active
   LEFT JOIN public.teachers tr ON tr.id=c.class_teacher_record_id AND tr.active AND tr.deleted_at IS NULL
   LEFT JOIN public.student_reports r ON r.enrollment_id=e.id AND r.term_id=t.id AND r.deleted_at IS NULL
   WHERE t.id=p_term AND e.active AND e.deleted_at IS NULL AND s.status='active' AND s.deleted_at IS NULL
     AND c.active AND c.deleted_at IS NULL
 ), marks AS MATERIALIZED (
   SELECT a.*,cs.subject_id,sub.name subject_name,
     coalesce(sp.full_name,a.class_teacher) teacher,sr.id result_id,checks.scores,
     CASE WHEN a.stage='published' THEN NULL
       WHEN cs.id IS NULL THEN 'No assigned subjects'
       WHEN sub.id IS NULL THEN 'Inactive subject assignment'
       WHEN sr.id IS NULL THEN 'Subject result missing'
       WHEN sr.scheme_id IS DISTINCT FROM public.resolve_assessment_scheme(a.cid,cs.subject_id,a.yr,p_term)
         OR checks.n=0 OR abs(checks.weights-100)>0.01 THEN 'Check assessment scheme'
       WHEN checks.missing OR sr.total_score IS NULL THEN 'Incomplete marks'
     END issue
   FROM roster a LEFT JOIN public.class_subjects cs ON cs.class_id=a.cid AND cs.active
   LEFT JOIN public.subjects sub ON sub.id=cs.subject_id AND sub.active AND sub.deleted_at IS NULL
   LEFT JOIN public.profiles sp ON sp.id=cs.teacher_id AND sp.active
   LEFT JOIN public.subject_results sr ON sr.report_id=a.rid AND sr.subject_id=cs.subject_id
   LEFT JOIN LATERAL (
     SELECT count(*) n,sum(ac.weight) weights,
       bool_or((ac.required AND se.raw_score IS NULL) OR se.raw_score<0 OR se.raw_score>ac.maximum_score) missing,
       jsonb_agg(jsonb_build_array(ac.id,se.raw_score,ac.weight,ac.maximum_score) ORDER BY ac.id) scores
     FROM public.assessment_components ac
     LEFT JOIN public.assessment_score_entries se ON se.subject_result_id=sr.id AND se.component_id=ac.id
     WHERE ac.scheme_id=sr.scheme_id
   ) checks ON true
 ), problems AS (
   SELECT eid,cid,class_name,class_teacher,NULL::text subject_name,class_teacher teacher,problem issue FROM roster WHERE problem IS NOT NULL
   UNION ALL
   SELECT eid,cid,class_name,class_teacher,subject_name,teacher,issue FROM marks WHERE issue IS NOT NULL
 ), grouped AS (
   SELECT class_name,class_teacher,subject_name,teacher,issue,count(DISTINCT eid) affected
   FROM problems GROUP BY cid,class_name,class_teacher,subject_name,teacher,issue
 ), totals AS (
   SELECT count(*) learners,count(DISTINCT cid) classes,count(*) FILTER(WHERE stage='published') published,
    (SELECT count(DISTINCT eid) FROM problems) blocked,
    array_agg(rid ORDER BY rid) FILTER(WHERE stage IS DISTINCT FROM 'published') pending
   FROM roster
 )
 SELECT jsonb_build_object('learners',learners,'classes',classes,'published',published,'blocked',blocked,
    'writable',public.license_write_allowed() IS TRUE,
    'ready',blocked=0 AND learners>published AND public.license_write_allowed() IS TRUE,
    'issues',coalesce((SELECT jsonb_agg(g ORDER BY class_name,subject_name,issue) FROM grouped g),'[]'::jsonb),
    'snapshot',md5(concat(tenant,actor,p_term,(SELECT string_agg(md5(to_jsonb(m)::text),'' ORDER BY eid,subject_id,result_id) FROM marks m)))),
    pending INTO preview,batch FROM totals;
 IF p_snapshot IS NULL THEN RETURN preview; END IF;
 IF p_snapshot IS DISTINCT FROM preview->>'snapshot' OR (preview->>'ready')::boolean IS NOT TRUE THEN
   RETURN preview||jsonb_build_object('released',0,'refresh',true);
 END IF;
 PERFORM set_config('app.report_write','on',true);
 PERFORM set_config('app.change_reason',reason,true);
 FOR item IN SELECT id,status FROM public.student_reports WHERE id=ANY(batch) ORDER BY id LOOP
   UPDATE public.student_reports SET status='published',version=version+1,
    published_at=now(),published_by=actor,updated_at=now() WHERE id=item.id RETURNING version INTO new_version;
   INSERT INTO public.report_workflow_events(report_id,from_status,to_status,comment,actor_id)
    VALUES(item.id,item.status,'published',reason,actor);
   INSERT INTO public.report_revisions(report_id,version,snapshot,reason,actor_id)
    VALUES(item.id,new_version,public.build_report_snapshot(item.id),reason,actor) RETURNING id INTO rev;
   INSERT INTO public.report_publications(report_id,revision_id,published_by,approval_method)
    VALUES(item.id,rev,actor,'admin_direct');
   PERFORM public.mark_report_correction_applied(item.id);
   PERFORM public.create_workflow_notifications(item.id,'published');
 END LOOP;
 PERFORM set_config('app.report_write','off',true);
 RETURN jsonb_build_object('released',cardinality(batch));
END $school$;
REVOKE ALL ON FUNCTION public.school_report_release(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.school_report_release(uuid,text) TO edusentia_worker_runtime;
INSERT INTO app.schema_migrations(version) VALUES('0116_school_release');
