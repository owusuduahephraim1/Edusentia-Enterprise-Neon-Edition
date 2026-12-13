-- No real learners, mark changes, devices or notification delivery.
DO $test$
DECLARE
  tenant constant uuid:='00000000-0000-4000-8000-000000000010';
  teacher constant uuid:='00000000-0000-4000-8000-000000000020';
  unassigned constant uuid:='00000000-0000-4000-8000-000000000040';
  principal constant uuid:='00000000-0000-4000-8000-000000000030';
  classid constant uuid:='00000000-0000-4000-8000-000000000050';
  subjectid constant uuid:='00000000-0000-4000-8000-000000000060';
  termid constant uuid:='00000000-0000-4000-8000-000000000080';
  scid uuid;
  rid uuid;
  srid uuid;
  items jsonb;
  before_marks text;
  after_marks text;
BEGIN
  SELECT md5(coalesce(string_agg(to_jsonb(e)::text,'|' ORDER BY e.id::text),'')) INTO before_marks
    FROM public.student_attendance_entries e;
  PERFORM app.set_request_context(tenant,unassigned,'subject_teacher',1::smallint);
  items:=public.smart_reminder_preview();
  IF jsonb_array_length(items)<>0 THEN
    RAISE EXCEPTION 'Unassigned teacher received another class reminders: %',items;
  END IF;
  PERFORM app.set_request_context(tenant,principal,'principal',2::smallint);
  IF jsonb_array_length(public.smart_reminder_preview())<>0 THEN
    RAISE EXCEPTION 'Principal was allowed teacher-only reminders';
  END IF;
  PERFORM app.set_request_context(tenant,teacher,'class_teacher',1::smallint);
  items:=public.smart_reminder_preview();
  IF extract(isodow FROM current_date)::int BETWEEN 1 AND 5
     AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(items) q WHERE q->>'kind'='attendance') THEN
    RAISE EXCEPTION 'A valid weekday unmarked register must be pending';
  END IF;
  INSERT INTO public.school_closures(term_id,start_date,end_date)
    VALUES(termid,current_date,current_date) RETURNING id INTO scid;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(public.smart_reminder_preview()) q
     WHERE q->>'kind'='attendance') THEN
    RAISE EXCEPTION 'School holiday produced a class teacher attendance reminder';
  END IF;
  DELETE FROM public.school_closures WHERE id=scid;

  -- One saved score among five required components is incomplete.
  INSERT INTO public.student_reports(enrollment_id,term_id)
    VALUES('00000000-0000-4000-8000-000000000101',termid)
    RETURNING id INTO rid;
  INSERT INTO public.subject_results(report_id,subject_id,scheme_id)
    VALUES(rid,subjectid,'00000000-0000-4000-8000-000000000110')
    RETURNING id INTO srid;
  PERFORM set_config('app.sba_canonical_write','on',true);
  INSERT INTO public.assessment_score_entries(subject_result_id,component_id,raw_score)
    VALUES(srid,'00000000-0000-4000-8000-000000000111',8);
  PERFORM set_config('app.sba_canonical_write','off',true);
  items:=public.smart_reminder_preview();
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(items) q
      WHERE q->>'kind'='sba' AND q->>'view'='sba_scores') THEN
    RAISE EXCEPTION 'Partially saved SBA not detected: %',items;
  END IF;
  PERFORM app.set_request_context(tenant,unassigned,'subject_teacher',1::smallint);
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(public.smart_reminder_preview()) q
      WHERE q->>'kind'='sba') THEN
    RAISE EXCEPTION 'Unassigned teacher saw another teacher SBA work';
  END IF;
  PERFORM app.set_request_context(tenant,teacher,'subject_teacher',1::smallint);
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(public.smart_reminder_preview()) q
      WHERE q->>'kind'='sba') THEN
    RAISE EXCEPTION 'Assigned subject teacher did not see incomplete SBA';
  END IF;
  INSERT INTO public.sba_score_submissions(
    tenant_id,term_id,class_id,subject_id,scheme_id,status
  ) VALUES(
    tenant,termid,classid,subjectid,'00000000-0000-4000-8000-000000000110','submitted'
  );
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(public.smart_reminder_preview()) q
      WHERE q->>'kind'='sba') THEN
    RAISE EXCEPTION 'Submitted SBA batch produced an incomplete-entry alert';
  END IF;
  SELECT md5(coalesce(string_agg(to_jsonb(e)::text,'|' ORDER BY e.id::text),'')) INTO after_marks
    FROM public.student_attendance_entries e;
  IF before_marks<>after_marks THEN
    RAISE EXCEPTION 'Read-only reminder test altered the attendance record';
  END IF;
END
$test$;
