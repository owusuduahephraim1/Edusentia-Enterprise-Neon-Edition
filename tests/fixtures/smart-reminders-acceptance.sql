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
  second_report_id uuid;
  second_result_id uuid;
  attendance_register_id uuid;
  items jsonb;
  before_marks text;
  after_marks text;
  test_day date := current_date + ((8-extract(isodow FROM current_date)::int)%7);
BEGIN
  SELECT md5(coalesce(string_agg(to_jsonb(e)::text,'|' ORDER BY e.id::text),'')) INTO before_marks
    FROM public.student_attendance_entries e;
  PERFORM app.set_request_context(tenant,unassigned,'subject_teacher',1::smallint);
  items:=public.smart_reminder_preview_weekday_test();
  IF jsonb_array_length(items)<>0 THEN
    RAISE EXCEPTION 'Unassigned teacher received another class reminders: %',items;
  END IF;
  PERFORM app.set_request_context(tenant,principal,'principal',2::smallint);
  IF jsonb_array_length(public.smart_reminder_preview_weekday_test())<>0 THEN
    RAISE EXCEPTION 'Principal was allowed teacher-only reminders';
  END IF;
  PERFORM app.set_request_context(tenant,teacher,'class_teacher',1::smallint);
  items:=public.smart_reminder_preview_weekday_test();
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(items) q
      WHERE q->>'kind'='attendance' AND q->>'title'='Attendance register not marked'
        AND q->>'due'='true') THEN
    RAISE EXCEPTION 'A valid weekday unmarked register must be due after 15:00';
  END IF;
  INSERT INTO public.academic_period_controls(term_id,attendance_locked) VALUES(termid,true)
    ON CONFLICT(term_id) DO UPDATE SET attendance_locked=true;
  IF EXISTS(SELECT FROM jsonb_array_elements(public.smart_reminder_preview_weekday_test()) q WHERE q->>'kind'='attendance') THEN
    RAISE EXCEPTION 'Locked attendance leaked';
  END IF;
  UPDATE public.academic_period_controls SET attendance_locked=false,attendance_deadline=now() WHERE term_id=termid;
  IF EXISTS(SELECT FROM jsonb_array_elements(public.smart_reminder_preview_weekday_test()) q WHERE q->>'kind'='attendance') THEN
    RAISE EXCEPTION 'Expired attendance leaked';
  END IF;
  UPDATE public.academic_period_controls SET attendance_deadline=null WHERE term_id=termid;
  -- Deterministic Saturday must not produce attendance tasks even while
  -- a real weekday would have an outstanding class register.
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(public.smart_reminder_preview_weekend_test()) q
      WHERE q->>'kind'='attendance') THEN
    RAISE EXCEPTION 'Non-teaching Saturday created an attendance task';
  END IF;
  INSERT INTO public.school_closures(term_id,start_date,end_date)
    VALUES(termid,test_day,test_day) RETURNING id INTO scid;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(public.smart_reminder_preview_weekday_test()) q
     WHERE q->>'kind'='attendance') THEN
    RAISE EXCEPTION 'School holiday produced a class teacher attendance reminder';
  END IF;
  DELETE FROM public.school_closures WHERE id=scid;
  -- In an eligible weekday, genuinely saved attendance must clear the task.
  INSERT INTO public.class_attendance_registers(term_id,class_id,attendance_date)
    VALUES(termid,classid,test_day) RETURNING id INTO attendance_register_id;
  INSERT INTO public.student_attendance_entries(register_id,enrollment_id,attendance_status)
    VALUES(attendance_register_id,'00000000-0000-4000-8000-000000000101','present');
  -- A partially recorded attendance register still needs attention. Never
  -- infer that the second learner is absent, and never invent a mark.
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(public.smart_reminder_preview_weekday_test()) q
      WHERE q->>'kind'='attendance'
        AND q->>'title'='Incomplete attendance register'
        AND (q->>'missingCount')::int=1) THEN
    RAISE EXCEPTION 'Partially marked attendance failed to trigger reminder';
  END IF;
  INSERT INTO public.student_attendance_entries(register_id,enrollment_id,attendance_status)
    VALUES(attendance_register_id,'00000000-0000-4000-8000-000000000102','late');
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(public.smart_reminder_preview_weekday_test()) q
     WHERE q->>'kind'='attendance') THEN
    RAISE EXCEPTION 'Fully saved attendance register still produces a reminder';
  END IF;
  DELETE FROM public.student_attendance_entries WHERE register_id=attendance_register_id;
  DELETE FROM public.class_attendance_registers WHERE id=attendance_register_id;

  -- One saved score among five required components is incomplete.
  INSERT INTO public.student_reports(enrollment_id,term_id)
    VALUES('00000000-0000-4000-8000-000000000101',termid)
    RETURNING id INTO rid;
  INSERT INTO public.subject_results(report_id,subject_id,scheme_id)
    VALUES(rid,subjectid,'00000000-0000-4000-8000-000000000110')
    RETURNING id INTO srid;
  UPDATE public.academic_period_controls SET score_entry_deadline=now()+interval '23 hours' WHERE term_id=termid;
  IF NOT EXISTS(SELECT FROM jsonb_array_elements(public.smart_reminder_preview_weekday_test()) q WHERE q->>'kind'='sba' AND q->>'due'='true') THEN
    RAISE EXCEPTION 'Unstarted SBA near deadline missing';
  END IF;
  UPDATE public.academic_period_controls SET score_entry_deadline=null WHERE term_id=termid;
  PERFORM set_config('app.sba_canonical_write','on',true);
  INSERT INTO public.assessment_score_entries(subject_result_id,component_id,raw_score)
    VALUES(srid,'00000000-0000-4000-8000-000000000111',8);
  PERFORM set_config('app.sba_canonical_write','off',true);
  items:=public.smart_reminder_preview_weekday_test();
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(items) q
      WHERE q->>'kind'='sba' AND q->>'view'='sba_scores') THEN
    RAISE EXCEPTION 'Partially saved SBA not detected: %',items;
  END IF;
  INSERT INTO public.academic_period_controls(term_id,score_entry_deadline)
    VALUES(termid,now()+interval '1 hour')
    ON CONFLICT(term_id) DO UPDATE SET score_entry_deadline=excluded.score_entry_deadline;
  IF NOT EXISTS(SELECT FROM jsonb_array_elements(public.smart_reminder_preview_weekday_test()) q
      WHERE q->>'kind'='sba' AND q->>'due'='true') THEN
    RAISE EXCEPTION 'Missing near-deadline SBA';
  END IF;
  UPDATE public.academic_period_controls SET scores_locked=true WHERE term_id=termid;
  IF EXISTS(SELECT FROM jsonb_array_elements(public.smart_reminder_preview_weekday_test()) q WHERE q->>'kind'='sba') THEN
    RAISE EXCEPTION 'Locked SBA leaked';
  END IF;
  UPDATE public.academic_period_controls SET scores_locked=false,score_entry_deadline=now()-interval '1 minute' WHERE term_id=termid;
  IF EXISTS(SELECT FROM jsonb_array_elements(public.smart_reminder_preview_weekday_test()) q WHERE q->>'kind'='sba') THEN
    RAISE EXCEPTION 'Expired SBA leaked';
  END IF;
  UPDATE public.academic_period_controls SET score_entry_deadline=null WHERE term_id=termid;
  -- A foreign enabled tenant with the same class/subject identifiers MUST
  -- not double-count this active tenant's task.
  IF (SELECT count(*) FROM jsonb_array_elements(items) q
      WHERE q->>'kind'='sba')<>1 THEN
    RAISE EXCEPTION 'Tenant scope isolation failed, duplicate SBA tasks: %',items;
  END IF;
  PERFORM app.set_request_context(tenant,unassigned,'subject_teacher',1::smallint);
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(public.smart_reminder_preview_weekday_test()) q
      WHERE q->>'kind'='sba') THEN
    RAISE EXCEPTION 'Unassigned teacher saw another teacher SBA work';
  END IF;
  PERFORM app.set_request_context(tenant,teacher,'subject_teacher',1::smallint);
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(public.smart_reminder_preview_weekday_test()) q
      WHERE q->>'kind'='sba') THEN
    RAISE EXCEPTION 'Assigned subject teacher did not see incomplete SBA';
  END IF;
  -- Complete every canonical component for all active enrolled learners;
  -- the task must disappear even before the scope is submitted.
  INSERT INTO public.student_reports(enrollment_id,term_id)
    VALUES('00000000-0000-4000-8000-000000000102',termid)
    RETURNING id INTO second_report_id;
  INSERT INTO public.subject_results(report_id,subject_id,scheme_id)
    VALUES(second_report_id,subjectid,'00000000-0000-4000-8000-000000000110')
    RETURNING id INTO second_result_id;
  PERFORM set_config('app.sba_canonical_write','on',true);
  INSERT INTO public.assessment_score_entries(subject_result_id,component_id,raw_score)
    SELECT srid,id,1 FROM public.assessment_components
     WHERE scheme_id='00000000-0000-4000-8000-000000000110'
       AND id<>'00000000-0000-4000-8000-000000000111';
  INSERT INTO public.assessment_score_entries(subject_result_id,component_id,raw_score)
    SELECT second_result_id,id,0 FROM public.assessment_components
     WHERE scheme_id='00000000-0000-4000-8000-000000000110';
  PERFORM set_config('app.sba_canonical_write','off',true);
  -- An optional sixth component is not a required outstanding mark.
  INSERT INTO public.assessment_components(
    id,scheme_id,name,code,maximum_score,weight,display_order,required
  ) VALUES(
    '00000000-0000-4000-8000-000000000116',
    '00000000-0000-4000-8000-000000000110',
    'Optional enrichment','OPTIONAL',10,0,6,false
  );
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(public.smart_reminder_preview_weekday_test()) q
      WHERE q->>'kind'='sba') THEN
    RAISE EXCEPTION 'Complete required SBA components still produce an overdue reminder';
  END IF;
  -- Reopen just one missing component in disposable synthetic data so the
  -- submitted-state suppression can be independently tested.
  PERFORM set_config('app.sba_canonical_write','on',true);
  DELETE FROM public.assessment_score_entries
   WHERE subject_result_id=second_result_id
     AND component_id='00000000-0000-4000-8000-000000000115';
  PERFORM set_config('app.sba_canonical_write','off',true);
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(public.smart_reminder_preview_weekday_test()) q
      WHERE q->>'kind'='sba') THEN
    RAISE EXCEPTION 'Synthetic incomplete SBA was not restored';
  END IF;
  INSERT INTO public.sba_score_submissions(
    tenant_id,term_id,class_id,subject_id,scheme_id,status
  ) VALUES(
    tenant,termid,classid,subjectid,'00000000-0000-4000-8000-000000000110','submitted'
  );
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(public.smart_reminder_preview_weekday_test()) q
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
