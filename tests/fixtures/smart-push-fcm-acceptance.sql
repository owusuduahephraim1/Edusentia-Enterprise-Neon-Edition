-- All mutations here are disposable PostgreSQL 17 synthetic acceptance.
DO $qa$
DECLARE
 tenant constant uuid:='00000000-0000-4000-8000-000000000010';
 teacher constant uuid:='00000000-0000-4000-8000-000000000020';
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
 PERFORM public.smart_push_enroll(session1,digest1,repeat('x',80),dev1);
 PERFORM public.smart_push_set_preferences(session1,true,true,start_time,end_time);
 SELECT job_id INTO job FROM public.smart_push_claim_due(worker1,8) LIMIT 1;
 IF job IS NULL THEN
  RAISE EXCEPTION 'Due task should create exactly one claimed job';
 END IF;
 SELECT job_id INTO next_job FROM public.smart_push_claim_due(worker2,8) LIMIT 1;
 IF next_job IS NOT NULL THEN
  RAISE EXCEPTION 'Concurrent claim bypassed active lease';
 END IF;
 proof:=public.smart_push_revalidate(job,worker1);
 IF proof IS NULL OR proof->>'category'<>'attendance'
    OR proof->>'deviceDigest'<>dev1
    OR proof->>'tenantId'<>tenant::text
    OR proof->>'sealedToken'<>repeat('x',80) THEN
  RAISE EXCEPTION 'Fresh authorization or sealed target lookup failed';
 END IF;
 IF public.smart_push_revalidate(job,worker2) IS NOT NULL THEN
  RAISE EXCEPTION 'Wrong worker can revalidate another claim';
 END IF;
 result:=public.smart_push_complete(job,worker2,true);
 IF result THEN RAISE EXCEPTION 'Wrong worker completed another claim'; END IF;
 result:=public.smart_push_complete(job,worker1,true);
 IF NOT result THEN RAISE EXCEPTION 'Correct worker failed to complete'; END IF;
 result:=public.smart_push_complete(job,worker1,true);
 IF result THEN RAISE EXCEPTION 'Completed job was not idempotent'; END IF;
 SELECT job_id INTO next_job FROM public.smart_push_claim_due(worker1,8) LIMIT 1;
 IF next_job IS NOT NULL THEN
  RAISE EXCEPTION 'Completed task was dispatched twice on same day';
 END IF;
 PERFORM app.set_request_context(tenant,teacher,'class_teacher',1::smallint);
 PERFORM public.smart_push_enroll(session1,repeat('e',64),repeat('w',80),dev1);
 IF NOT EXISTS(SELECT FROM public.smart_push_deliveries WHERE id=job AND sent_at IS NOT NULL)
    OR EXISTS(SELECT FROM public.smart_push_claim_due(worker1,8)) THEN
    RAISE EXCEPTION 'Firebase rotation lost daily delivery history';
 END IF;
 -- Quiet hours suppress otherwise-due work on a freshly enrolled device.
 PERFORM public.smart_push_enroll(session1,digest2,repeat('y',80),dev2);
 PERFORM public.smart_push_set_preferences(session1,true,true,time '00:00',time '00:00');
 SELECT job_id INTO next_job FROM public.smart_push_claim_due(worker1,8) LIMIT 1;
 IF next_job IS NOT NULL THEN
  RAISE EXCEPTION 'All-day quiet hours failed to suppress claims';
 END IF;
 PERFORM public.smart_push_set_preferences(session1,true,true,start_time,end_time);
 -- An ordinary browser session expires after hours, but an opted-in native
 -- device must still receive reminders in the background on later days.
 -- Explicit revocation, role loss and grant expiration remain fatal.
 UPDATE authn.sessions SET expires_at=now()-interval '1 hour' WHERE id=session1;
 SELECT job_id INTO next_job FROM public.smart_push_claim_due(worker1,8) LIMIT 1;
 IF next_job IS NULL THEN RAISE EXCEPTION 'Expired browser session incorrectly blocked background delivery'; END IF;
 proof:=public.smart_push_revalidate(next_job,worker1);
 IF proof IS NULL THEN RAISE EXCEPTION 'Expired browser session invalidated explicit device grant'; END IF;
 -- Current session invalidation must block a previously claimed push.
 UPDATE authn.sessions SET revoked_at=now() WHERE id=session1;
 proof:=public.smart_push_revalidate(next_job,worker1);
 IF proof IS NOT NULL THEN
  RAISE EXCEPTION 'Revoked school session still authorized delivery';
 END IF;
 -- Claims cannot be issued to a revoked session or a role-less teacher.
 IF EXISTS(SELECT 1 FROM public.smart_push_claim_due(worker1,8)) THEN
  RAISE EXCEPTION 'Revoked session still receives new queue claims';
 END IF;
 result:=public.smart_push_complete(next_job,worker1,false,true);
 IF NOT result THEN RAISE EXCEPTION 'Revoked task cannot be terminally cancelled'; END IF;
 UPDATE authn.sessions SET revoked_at=NULL WHERE id=session1;
 UPDATE app.tenant_memberships SET role='principal' WHERE tenant_id=tenant AND user_id=teacher;
 IF EXISTS(SELECT 1 FROM public.smart_push_claim_due(worker1,8)) THEN
  RAISE EXCEPTION 'Role reassignment failed to block reminders';
 END IF;
 UPDATE app.tenant_memberships SET role='class_teacher',status='inactive'
  WHERE tenant_id=tenant AND user_id=teacher;
 IF EXISTS(SELECT 1 FROM public.smart_push_claim_due(worker1,8)) THEN
  RAISE EXCEPTION 'Disabled teacher membership still receives reminders';
 END IF;
 -- Device consent expires independently and must never auto-renew silently.
 UPDATE app.tenant_memberships SET role='class_teacher',status='active'
  WHERE tenant_id=tenant AND user_id=teacher;
 UPDATE public.smart_push_devices SET grant_expires_at=now()-interval '1 second'
  WHERE tenant_id=tenant AND user_id=teacher;
 IF EXISTS(SELECT 1 FROM public.smart_push_claim_due(worker1,8)) THEN
  RAISE EXCEPTION 'Expired device consent still generated push claims';
 END IF;
 IF has_table_privilege('edusentia_worker_runtime','public.smart_push_deliveries','SELECT') THEN
  RAISE EXCEPTION 'Worker has direct delivery-log SELECT privileges';
 END IF;
 IF NOT has_function_privilege('edusentia_worker_runtime','public.smart_push_claim_due(uuid,integer)','EXECUTE')
    OR NOT has_function_privilege('edusentia_worker_runtime','public.smart_push_revalidate(uuid,uuid)','EXECUTE')
    OR NOT has_function_privilege('edusentia_worker_runtime','public.smart_push_complete(uuid,uuid,boolean,boolean)','EXECUTE') THEN
   RAISE EXCEPTION 'Protected sender RPCs not granted';
 END IF;
END $qa$;
