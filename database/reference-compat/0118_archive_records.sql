-- One isolated school per database. Existing publication revisions remain authoritative.
CREATE TABLE public.academic_archive (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), term_id uuid NOT NULL, kind text NOT NULL,
 actor uuid, recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 enrollment_id uuid, student_id uuid,class_id uuid,publication_id uuid UNIQUE,
 payload jsonb NOT NULL
);
CREATE INDEX academic_archive_term ON public.academic_archive(term_id,recorded_at DESC);
CREATE INDEX academic_archive_student ON public.academic_archive(student_id,term_id);
ALTER TABLE public.academic_archive ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.academic_archive FROM PUBLIC,edusentia_worker_runtime;

-- Register with existing encrypted backup and controlled restore, including the batched reader.
DO $$
DECLARE f record; src text;
BEGIN
 FOR f IN SELECT oid,proname FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN
 ('backup_worker_read_table','backup_worker_read_batch','school_restore_clear_operational_data','school_restore_apply_table')
 LOOP
  src:=pg_get_functiondef(f.oid);
  IF strpos(src,'''report_revisions'',''report_publications''')=0 THEN RAISE EXCEPTION 'BACKUP_SOURCE_DRIFT'; END IF;
  src:=replace(src,'''report_revisions'',''report_publications''','''report_revisions'',''report_publications'',''academic_archive''');
  IF f.proname='school_restore_apply_table' THEN
   IF strpos(src,'execute statement using target_rows;')=0 THEN RAISE EXCEPTION 'RESTORE_SOURCE_DRIFT'; END IF;
   src:=replace(src,'execute statement using target_rows;', $r$perform set_config('app.archive_restore','on',true);
   execute statement using target_rows;$r$);
   src:=replace(src,'get diagnostics affected=row_count;', $r$get diagnostics affected=row_count;
   perform set_config('app.archive_restore','off',true);$r$);
  END IF;
  EXECUTE src;
 END LOOP;
END $$;

CREATE FUNCTION public.archive_capture(tid uuid, why text, only_student uuid DEFAULT NULL) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE n integer;
BEGIN
 INSERT INTO public.academic_archive(term_id,kind,actor,enrollment_id,student_id,class_id,payload)
 SELECT tid,why,auth.uid(),e.id,s.id,c.id,
 jsonb_build_object('name',concat_ws(' ',s.first_name,nullif(s.middle_name,''),s.last_name),
 'admission',s.admission_no,'class',c.name,'level',c.level_order,'year',y.name,'term',t.name,
 'attendance',coalesce((SELECT jsonb_agg(jsonb_build_array(a.attendance_date,m.attendance_status) ORDER BY a.attendance_date)
 FROM public.class_attendance_registers a JOIN public.student_attendance_entries m ON m.register_id=a.id
 WHERE a.term_id=tid AND a.class_id=e.class_id AND m.enrollment_id=e.id),'[]'::jsonb),
 'record',CASE WHEN r.id IS NOT NULL THEN public.build_report_snapshot(r.id) END)
 FROM public.terms t JOIN public.academic_years y ON y.id=t.academic_year_id
 JOIN public.enrollments e ON e.academic_year_id=y.id JOIN public.classes c ON c.id=e.class_id
 JOIN public.students s ON s.id=e.student_id
 LEFT JOIN public.student_reports r ON r.enrollment_id=e.id AND r.term_id=tid AND r.deleted_at IS NULL
 WHERE t.id=tid AND (only_student IS NULL OR s.id=only_student)
 AND ((e.active AND e.deleted_at IS NULL AND s.deleted_at IS NULL AND s.status='active' AND c.active AND c.deleted_at IS NULL)
 OR r.id IS NOT NULL OR EXISTS(SELECT FROM public.student_attendance_entries m JOIN public.class_attendance_registers a ON a.id=m.register_id WHERE m.enrollment_id=e.id AND a.term_id=tid));
 GET DIAGNOSTICS n=ROW_COUNT;
 RETURN n;
END $$;

CREATE FUNCTION public.archive_on_event() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE tid uuid; sid uuid; yr uuid; why text;
BEGIN
 IF current_setting('app.archive_restore',true)='on' THEN RETURN NEW; END IF;
 IF TG_TABLE_NAME='report_publications' THEN
  INSERT INTO public.academic_archive(term_id,kind,actor,enrollment_id,student_id,class_id,publication_id,payload)
  SELECT r.term_id,'Published',NEW.published_by,e.id,e.student_id,e.class_id,NEW.id,
   jsonb_build_object('level',c.level_order,'signature',CASE WHEN NEW.approval_method='principal_approved' THEN
   (SELECT signature_path FROM public.headteachers WHERE active AND deleted_at IS NULL AND employment_status='active'
    ORDER BY signature_updated_at DESC NULLS LAST LIMIT 1) END,
   'grading',(SELECT jsonb_agg(jsonb_build_array(g.min_mark,g.max_mark,g.grade,g.subject_id) ORDER BY g.display_order)
    FROM public.grading_scales g WHERE g.deleted_at IS NULL AND (g.class_id IS NULL OR g.class_id=e.class_id)
     AND (g.academic_year_id IS NULL OR g.academic_year_id=e.academic_year_id)))
  FROM public.student_reports r JOIN public.enrollments e ON e.id=r.enrollment_id JOIN public.classes c ON c.id=e.class_id WHERE r.id=NEW.report_id;
 ELSIF TG_TABLE_NAME='terms' THEN
  PERFORM public.archive_capture(OLD.id,'Term transition');
 ELSIF TG_TABLE_NAME='academic_years' THEN
  FOR tid IN SELECT id FROM public.terms WHERE academic_year_id=OLD.id AND deleted_at IS NULL AND start_date<=current_date LOOP
   PERFORM public.archive_capture(tid,'Year transition');
  END LOOP;
 ELSE
  IF TG_TABLE_NAME='students' THEN sid:=OLD.id;why:='Student status change';
  ELSE sid:=OLD.student_id;yr:=OLD.academic_year_id;why:='Enrolment change'; END IF;
  FOR tid IN SELECT DISTINCT t.id FROM public.terms t JOIN public.enrollments e ON e.academic_year_id=t.academic_year_id
    WHERE e.student_id=sid AND (yr IS NULL OR yr=e.academic_year_id) AND t.deleted_at IS NULL
    AND (t.is_active OR EXISTS(SELECT FROM public.student_reports r WHERE r.term_id=t.id AND r.enrollment_id=e.id))
  LOOP PERFORM public.archive_capture(tid,why,sid); END LOOP;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER archive_publication AFTER INSERT ON public.report_publications FOR EACH ROW EXECUTE FUNCTION public.archive_on_event();
CREATE TRIGGER archive_term BEFORE UPDATE ON public.terms FOR EACH ROW WHEN (OLD.is_active AND NOT NEW.is_active) EXECUTE FUNCTION public.archive_on_event();
CREATE TRIGGER archive_year BEFORE UPDATE ON public.academic_years FOR EACH ROW WHEN (OLD.is_active AND NOT NEW.is_active) EXECUTE FUNCTION public.archive_on_event();
CREATE TRIGGER archive_student BEFORE UPDATE ON public.students FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status OR OLD.deleted_at IS DISTINCT FROM NEW.deleted_at) EXECUTE FUNCTION public.archive_on_event();
CREATE TRIGGER archive_enrollment BEFORE UPDATE ON public.enrollments FOR EACH ROW WHEN ((OLD.active AND NOT NEW.active) OR OLD.class_id IS DISTINCT FROM NEW.class_id OR OLD.deleted_at IS DISTINCT FROM NEW.deleted_at OR OLD.promotion_applied_at IS DISTINCT FROM NEW.promotion_applied_at) EXECUTE FUNCTION public.archive_on_event();

CREATE FUNCTION public.archive_check(tid uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
WITH days AS MATERIALIZED (
 SELECT d::date dt FROM public.terms t CROSS JOIN LATERAL generate_series(t.start_date::timestamp,t.end_date::timestamp,interval '1 day') d
 WHERE t.id=tid AND extract(isodow FROM d)<=5 AND NOT EXISTS(SELECT FROM public.school_closures x
 WHERE x.term_id=t.id AND x.deleted_at IS NULL AND d::date BETWEEN x.start_date AND x.end_date)
), roster AS MATERIALIZED (
 SELECT e.id eid,e.class_id cid,c.name cls,coalesce(p.full_name,nullif(concat_ws(' ',tr.first_name,tr.last_name),''),'Unassigned') teacher,
 r.id rid,r.version,concat_ws(' ',s.first_name,s.last_name) learner,
 coalesce(r.status='published' AND EXISTS(SELECT FROM public.report_publications u JOIN public.report_revisions v ON v.id=u.revision_id AND v.report_id=u.report_id WHERE u.report_id=r.id AND u.revoked_at IS NULL AND v.snapshot IS NOT NULL),false) published,
 nullif(btrim(r.teacher_comment),'') IS NOT NULL commented,nullif(btrim(r.head_comment),'') IS NOT NULL head,
 (SELECT count(*) FROM days WHERE NOT EXISTS(SELECT FROM public.class_attendance_registers a JOIN public.student_attendance_entries m ON m.register_id=a.id
 WHERE a.term_id=tid AND a.class_id=c.id AND a.attendance_date=days.dt AND m.enrollment_id=e.id AND m.attendance_status IS NOT NULL)) absent_marks
 FROM public.terms t JOIN public.enrollments e ON t.academic_year_id=e.academic_year_id
 JOIN public.classes c ON c.id=e.class_id JOIN public.students s ON s.id=e.student_id
 LEFT JOIN public.profiles p ON p.id=c.class_teacher_id AND p.active
 LEFT JOIN public.teachers tr ON tr.id=c.class_teacher_record_id AND tr.active AND tr.deleted_at IS NULL
 LEFT JOIN public.student_reports r ON r.term_id=tid AND r.enrollment_id=e.id AND r.deleted_at IS NULL
 WHERE t.id=tid AND e.active AND c.active AND s.status='active' AND e.deleted_at IS NULL AND c.deleted_at IS NULL AND s.deleted_at IS NULL
), marks AS MATERIALIZED (
 SELECT a.eid,a.cls,a.learner,coalesce(p.full_name,a.teacher) owner,coalesce(sb.name,'Unassigned subject') subject,
 sb.id IS NOT NULL AND sr.total_score IS NOT NULL AND EXISTS(SELECT FROM public.assessment_components x WHERE x.scheme_id=sr.scheme_id)
 AND NOT EXISTS(SELECT FROM public.assessment_components x LEFT JOIN public.assessment_score_entries se ON se.subject_result_id=sr.id AND se.component_id=x.id
 WHERE x.scheme_id=sr.scheme_id AND x.required AND (se.raw_score IS NULL OR se.raw_score<0 OR se.raw_score>x.maximum_score)) ok
 FROM roster a LEFT JOIN public.class_subjects cs ON cs.class_id=a.cid AND cs.active
 LEFT JOIN public.subjects sb ON sb.id=cs.subject_id AND sb.active AND sb.deleted_at IS NULL
 LEFT JOIN public.profiles p ON p.id=cs.teacher_id AND p.active
 LEFT JOIN public.subject_results sr ON sr.report_id=a.rid AND sr.subject_id=cs.subject_id
), blockers AS (
 SELECT cls,learner,teacher,issue FROM roster CROSS JOIN LATERAL (VALUES
 ('Report not published',NOT published),('Class teacher remarks',NOT commented),('Attendance',absent_marks>0)) b(issue,missing) WHERE missing
 UNION ALL SELECT cls,learner,'Headteacher','Headteacher remarks' FROM roster WHERE NOT head
 UNION ALL SELECT cls,learner,owner,'SBA · '||subject FROM marks WHERE NOT ok
), summary AS (SELECT count(*) learners,count(*) FILTER(WHERE published) reports,count(*) FILTER(WHERE commented) comments,
 count(*) FILTER(WHERE head) heads,count(*) FILTER(WHERE absent_marks=0) attendance,coalesce(sum(absent_marks),0) gaps,
 (SELECT count(*) FROM days) days,(SELECT count(*) FROM marks) expected,(SELECT count(*) FROM marks WHERE ok) complete,
 (SELECT end_date<=current_date FROM public.terms WHERE id=tid) ended,
 (SELECT coalesce(scores_locked AND reports_locked AND attendance_locked,false) FROM public.academic_period_controls WHERE term_id=tid) locked,
 (SELECT max(recorded_at) FROM public.academic_archive WHERE term_id=tid AND kind='Closed') closed,
 md5(coalesce(string_agg(concat(eid,rid,version,cid,absent_marks),',' ORDER BY eid),'')) fingerprint FROM roster)
 SELECT to_jsonb(summary)||jsonb_build_object('ready',learners>0 AND days>0 AND NOT EXISTS(SELECT FROM blockers),
 'token',md5(to_jsonb(summary)::text),'issues',coalesce((SELECT jsonb_agg(g) FROM
 (SELECT cls,teacher,issue,count(*) n,string_agg(learner,', ' ORDER BY learner) learners FROM blockers GROUP BY cls,teacher,issue ORDER BY cls,issue) g),'[]'::jsonb)) FROM summary
$$;

CREATE FUNCTION public.archive_records(op text, args jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE who uuid:=auth.uid(); role_name text:=public.current_app_role()::text; lead_role boolean;
 tid uuid:=(args->>'term')::uuid; info jsonb; data jsonb; n integer; closed boolean:=op='close'; controls jsonb;
BEGIN
 IF who IS NULL OR role_name IS NULL OR role_name NOT IN ('system_admin','principal','class_teacher','subject_teacher')
 OR NOT EXISTS(SELECT FROM app.tenants WHERE id=app.current_tenant_id()) THEN RAISE insufficient_privilege; END IF;
 PERFORM public.require_sensitive_access();
 lead_role:=role_name IN ('system_admin','principal');
 IF op='terms' THEN
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id',t.id,'year',y.name,'term',t.name,'active',t.is_active AND y.is_active,
  'start',t.start_date,'end',t.end_date,'removed',t.deleted_at IS NOT NULL OR y.deleted_at IS NOT NULL)
  ORDER BY y.start_date DESC,t.sequence DESC),'[]'::jsonb) FROM public.terms t JOIN public.academic_years y ON y.id=t.academic_year_id);
 END IF;
 IF tid IS NULL OR NOT EXISTS(SELECT FROM public.terms WHERE id=tid) THEN RAISE invalid_parameter_value; END IF;
 IF op IN ('capture','close') THEN
  IF role_name<>'system_admin' OR public.is_academic_manager() IS NOT TRUE OR public.license_write_allowed() IS NOT TRUE
   OR NOT EXISTS(SELECT FROM public.terms t JOIN public.academic_years y ON y.id=t.academic_year_id WHERE t.id=tid AND t.deleted_at IS NULL AND y.deleted_at IS NULL AND t.start_date<=current_date)
   THEN RAISE insufficient_privilege; END IF;
  LOCK TABLE public.terms,public.academic_period_controls,public.student_reports,public.enrollments,public.classes,public.students,
    public.class_subjects,public.subjects,public.subject_results,public.assessment_components,public.assessment_score_entries,
    public.class_attendance_registers,public.student_attendance_entries,public.school_closures,public.report_publications,public.report_revisions IN SHARE ROW EXCLUSIVE MODE NOWAIT;
  info:=public.archive_check(tid);
  IF args->>'token' IS DISTINCT FROM info->>'token' OR (info->>'learners')::int=0 OR (closed AND
   ((info->>'ready')::boolean IS NOT TRUE OR (info->>'ended')::boolean IS NOT TRUE OR ((info->>'locked')::boolean AND info->>'closed' IS NOT NULL)))
   THEN RETURN jsonb_build_object('refresh',true); END IF;
  IF closed THEN
   SELECT to_jsonb(c) INTO controls FROM public.academic_period_controls c WHERE term_id=tid;
   PERFORM public.save_academic_period_control(coalesce(controls,'{}'::jsonb)||jsonb_build_object('term_id',tid,
    'scores_locked',true,'attendance_locked',true,'reports_locked',true,'lock_reason','Term closed and archived'));
  END IF;
  n:=public.archive_capture(tid,CASE WHEN closed THEN 'Final' ELSE 'Checkpoint' END);
  INSERT INTO public.academic_archive(term_id,kind,actor,payload) VALUES(tid,CASE WHEN closed THEN 'Closed' ELSE 'Archived' END,who,info-'issues');
  RETURN jsonb_build_object('saved',n);
 END IF;
 IF op NOT IN ('read','activity','preview','export','print','download') OR op IS NULL THEN RAISE invalid_parameter_value; END IF;
 IF op='activity' THEN
  IF NOT lead_role THEN RAISE insufficient_privilege; END IF;
  SELECT coalesce(jsonb_agg(q),'[]'::jsonb) INTO data FROM (SELECT a.kind,a.recorded_at,p.full_name,a.payload->>'learners' learners
  FROM public.academic_archive a LEFT JOIN public.profiles p ON p.id=a.actor WHERE a.term_id=tid AND (a.enrollment_id IS NULL OR a.kind IN ('Published','Student status change','Enrolment change','Term transition','Year transition'))
  ORDER BY a.recorded_at DESC LIMIT 500) q;
  RETURN data;
 END IF;
 INSERT INTO public.academic_archive(term_id,kind,actor,payload) VALUES(tid,op,who,jsonb_build_object('scope',left(args->>'scope',100)));
 IF op<>'read' THEN RETURN 'true'::jsonb; END IF;

 -- Keep historical revisions for leadership. Teachers see only current authorised scope.
 WITH records AS (
 SELECT u.id,coalesce(a.class_id,e.class_id) cid,e.student_id sid,u.published_at stamp,
 v.version,'Published' kind,v.snapshot doc,u.storage_path path,u.checksum,
 (u.revoked_at IS NOT NULL OR r.status<>'published' OR r.deleted_at IS NOT NULL) superseded,
 coalesce(a.payload,'{}'::jsonb)||jsonb_build_object('level',coalesce(a.payload->>'level',c.level_order::text),
 'name',v.snapshot#>>'{student,full_name}','class',v.snapshot#>>'{student,class_name}','admission',v.snapshot#>>'{student,admission_no}') meta
 FROM public.report_publications u JOIN public.report_revisions v ON v.id=u.revision_id AND v.report_id=u.report_id
 JOIN public.student_reports r ON r.id=u.report_id JOIN public.enrollments e ON e.id=r.enrollment_id JOIN public.classes c ON c.id=e.class_id
 LEFT JOIN public.academic_archive a ON a.publication_id=u.id
 WHERE r.term_id=tid AND v.snapshot IS NOT NULL
 UNION ALL
 SELECT a.id,a.class_id,a.student_id,a.recorded_at,NULL,a.kind,a.payload->'record',NULL,NULL,false,a.payload-'record'
 FROM public.academic_archive a WHERE a.term_id=tid AND a.enrollment_id IS NOT NULL AND a.publication_id IS NULL
 ), scoped AS (
 SELECT x.*,lead_role OR (role_name='class_teacher' AND (c.class_teacher_id=who OR EXISTS(
 SELECT FROM public.user_class_access z WHERE z.user_id=who AND z.class_id=x.cid AND z.subject_id IS NULL))) whole,
 (SELECT jsonb_agg(item) FROM jsonb_array_elements(coalesce(x.doc->'results','[]'::jsonb)) item WHERE
 EXISTS(SELECT FROM public.class_subjects b WHERE b.class_id=x.cid AND b.teacher_id=who AND b.active AND b.subject_id::text=item->>'subject_id')
 OR EXISTS(SELECT FROM public.user_class_access z WHERE z.user_id=who AND z.class_id=x.cid AND z.subject_id::text=item->>'subject_id')) mine
 FROM records x LEFT JOIN public.classes c ON c.id=x.cid WHERE lead_role OR (NOT x.superseded AND c.active AND c.deleted_at IS NULL AND x.kind IN ('Published','Final'))
 ), safe AS (
 SELECT id,sid,stamp,version,kind,superseded,
 CASE WHEN whole THEN meta ELSE meta-'attendance'-'signature'-'grading' END details,
 CASE WHEN whole THEN doc->'report' END report,CASE WHEN whole THEN doc->'school' END school,
 CASE WHEN whole THEN doc->'results' ELSE mine END results,CASE WHEN whole THEN path END file,
 CASE WHEN whole THEN checksum END checksum FROM scoped WHERE whole OR mine IS NOT NULL
 )
 SELECT coalesce(jsonb_agg(safe ORDER BY stamp DESC,id),'[]'::jsonb) INTO data FROM safe;
 RETURN jsonb_build_object('rows',data,'check',CASE WHEN lead_role THEN public.archive_check(tid) END,
 'documents',CASE WHEN lead_role THEN (SELECT coalesce(jsonb_agg(q),'[]'::jsonb) FROM
 (SELECT c.id,c.certificate_number,c.certificate_title,c.recipient_name,c.current_class_name,c.issue_date,c.pdf_storage_path,c.pdf_sha256,c.status
 FROM public.certificates c JOIN public.certificate_batches b ON b.id=c.batch_id WHERE b.term_id=tid AND c.issued_at IS NOT NULL AND c.recipient_kind::text='student') q) ELSE '[]'::jsonb END);
END $$;
REVOKE ALL ON FUNCTION public.archive_records(text,jsonb),public.archive_check(uuid),public.archive_capture(uuid,text,uuid),public.archive_on_event() FROM PUBLIC,edusentia_worker_runtime;
GRANT EXECUTE ON FUNCTION public.archive_records(text,jsonb) TO edusentia_worker_runtime;
INSERT INTO app.schema_migrations(version) VALUES('0118_archive_records');
