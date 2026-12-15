-- Disposable PG17 only. Use the real preview query with the existing weekday clock.
BEGIN;
CREATE OR REPLACE FUNCTION public.smart_reminder_preview() RETURNS jsonb
LANGUAGE sql STABLE AS $$ SELECT public.smart_reminder_preview_weekday_test() $$;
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

 session1 constant uuid:='00000000-0000-4000-8000-000000000001';
 worker1 constant uuid:='00000000-0000-4000-8000-000000000901';
 worker2 constant uuid:='00000000-0000-4000-8000-000000000902';
 digest1 constant text:=repeat('a',64);
 digest2 constant text:=repeat('b',64);
 dev1 constant text:=repeat('c',64);
 dev2 constant text:=repeat('d',64);
 start_time time:=((now() AT TIME ZONE 'Africa/Accra')::time+interval '1 hour')::time;
 end_time time:=((now() AT TIME ZONE 'Africa/Accra')::time+interval '2 hours')::time;
 job uuid;
 next_job uuid;
 proof jsonb;
 result boolean;

BEGIN
 PERFORM app.set_request_context(tenant,teacher,'class_teacher',1::smallint);
 -- An active request identity without an active profile resolves to NULL on Neon.
 PERFORM set_config('test.role','',true);
 IF public.current_app_role() IS NOT NULL THEN RAISE EXCEPTION 'null role fixture invalid'; END IF;
 IF public.smart_reminder_preview()<>'[]'::jsonb THEN RAISE EXCEPTION 'missing role received reminders'; END IF;
 BEGIN
  PERFORM public.smart_push_enroll(session1,digest1,repeat('x',80),dev1);
  RAISE EXCEPTION 'missing role enrolled';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM public.smart_push_preferences(session1);
  RAISE EXCEPTION 'missing role read preferences';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM public.smart_push_set_preferences(session1,true,true,start_time,end_time);
  RAISE EXCEPTION 'missing role wrote preferences';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM public.smart_push_revoke(session1);
  RAISE EXCEPTION 'missing role revoked device';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM app.set_request_context(tenant,teacher,'class_teacher',1::smallint);
 PERFORM public.smart_push_enroll(session1,digest1,repeat('x',80),dev1);
 PERFORM public.smart_push_set_preferences(session1,true,true,start_time,end_time);

  INSERT INTO public.class_attendance_registers(term_id,class_id,attendance_date)
    VALUES(termid,classid,test_day) RETURNING id INTO attendance_register_id;
  INSERT INTO public.student_attendance_entries(register_id,enrollment_id,attendance_status)
    VALUES(attendance_register_id,'00000000-0000-4000-8000-000000000101','present');

  PERFORM public.smart_push_set_preferences(session1,true,true,time '00:00',time '00:00');
  IF EXISTS(SELECT FROM public.smart_push_claim_due(worker1,8)) THEN RAISE EXCEPTION 'Quiet hours bypass'; END IF;
  PERFORM public.smart_push_set_preferences(session1,true,true,start_time,end_time);
  SELECT job_id INTO STRICT job FROM public.smart_push_claim_due(worker1,8);
  IF public.smart_push_revalidate(job,worker1)->>'category' IS DISTINCT FROM 'attendance' THEN RAISE EXCEPTION 'Missing partial register claim'; END IF;
  INSERT INTO public.student_attendance_entries(register_id,enrollment_id,attendance_status)
    VALUES(attendance_register_id,'00000000-0000-4000-8000-000000000102','late');
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(public.smart_reminder_preview_weekday_test()) q
     WHERE q->>'kind'='attendance') THEN
    RAISE EXCEPTION 'Fully saved attendance register still produces a reminder';
  END IF;

  IF public.smart_push_revalidate(job,worker1) IS NOT NULL THEN RAISE EXCEPTION 'Completed register still deliverable'; END IF;
  INSERT INTO public.student_reports(enrollment_id,term_id)
    VALUES('00000000-0000-4000-8000-000000000101',termid)
    RETURNING id INTO rid;
  INSERT INTO public.subject_results(report_id,subject_id,scheme_id)
    VALUES(rid,subjectid,'00000000-0000-4000-8000-000000000110')
    RETURNING id INTO srid;
  PERFORM set_config('app.sba_canonical_write','on',true);
  INSERT INTO public.assessment_score_entries(subject_result_id,component_id,raw_score,updated_at)
    VALUES(srid,'00000000-0000-4000-8000-000000000111',8,now()-interval '25 hours');
  PERFORM set_config('app.sba_canonical_write','off',true);
  items:=public.smart_reminder_preview_weekday_test();
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(items) q
      WHERE q->>'kind'='sba' AND q->>'view'='sba_scores') THEN
    RAISE EXCEPTION 'Partially saved SBA not detected: %',items;
  END IF;

  SELECT job_id INTO STRICT next_job FROM public.smart_push_claim_due(worker2,8);
  IF public.smart_push_revalidate(next_job,worker2)->>'category' IS DISTINCT FROM 'sba' THEN RAISE EXCEPTION 'Missing overdue SBA claim'; END IF;
  IF EXISTS(SELECT FROM public.smart_push_claim_due(worker1,8)) THEN RAISE EXCEPTION 'Duplicate claim'; END IF;
  -- A queued reminder must become unsendable immediately on opt-out.
  -- Roll back just the test revocation so the submission check below remains independent.
  BEGIN
    PERFORM app.set_request_context(tenant,teacher,'class_teacher',1::smallint);
    PERFORM public.smart_push_revoke(session1);
    IF EXISTS(SELECT FROM public.smart_push_devices WHERE session_id=session1 AND
      (revoked_at IS NULL OR sealed_token<>'REVOKED')) THEN
      RAISE EXCEPTION 'Grant rollback did not clear device credentials';
    END IF;
    IF public.smart_push_revalidate(next_job,worker2) IS NOT NULL THEN
      RAISE EXCEPTION 'Revoked grant still deliverable';
    END IF;
    RAISE SQLSTATE 'ZQ001';
  EXCEPTION WHEN SQLSTATE 'ZQ001' THEN NULL;
  END;
  IF public.smart_push_revalidate(next_job,worker2)->>'category' IS DISTINCT FROM 'sba' THEN
    RAISE EXCEPTION 'Synthetic transaction did not restore pre-revoke state';
  END IF;
  INSERT INTO public.sba_score_submissions(
    tenant_id,term_id,class_id,subject_id,scheme_id,status
  ) VALUES(
    tenant,termid,classid,subjectid,'00000000-0000-4000-8000-000000000110','submitted'
  );

  IF public.smart_push_revalidate(next_job,worker2) IS NOT NULL THEN RAISE EXCEPTION 'Submitted SBA still deliverable'; END IF;
END
$test$;
ROLLBACK;
