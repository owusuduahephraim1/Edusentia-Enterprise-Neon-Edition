-- Disposable PG17 synthetic data only. No real device token or production school record.
DO $qa$
DECLARE
  tenant1 constant uuid:='00000000-0000-4000-8000-000000000010';
  tenant2 constant uuid:='00000000-0000-4000-8000-000000000099';
  teacher constant uuid:='00000000-0000-4000-8000-000000000020';
  outsider constant uuid:='00000000-0000-4000-8000-000000000040';
  admin constant uuid:='00000000-0000-4000-8000-000000000030';
  session1 constant uuid:='00000000-0000-4000-8000-000000000001';
  session2 constant uuid:='00000000-0000-4000-8000-000000000002';
  tok constant text:='aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  dev constant text:='bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
  ciphertext constant text:='v1.'||'X'||'';
  result jsonb;
  changed integer;
BEGIN
  PERFORM app.set_request_context(tenant1,teacher,'class_teacher',1::smallint);
  result:=public.smart_push_enroll(session1,tok,repeat('z',65),dev);
  IF result->>'registered'<>'true' OR result->>'deliveryEnabled'<>'false'
     THEN RAISE EXCEPTION 'enrollment expected disabled delivery'; END IF;
  IF (SELECT count(*) FROM public.smart_push_devices WHERE tenant_id=tenant1 AND revoked_at IS NULL)<>1
     THEN RAISE EXCEPTION 'one enrollment expected'; END IF;
  result:=public.smart_push_preferences(session1);
  IF (result->>'registeredDeviceCount')::int<>1
     THEN RAISE EXCEPTION 'owner cannot read own enrolled device count'; END IF;
  IF result::text LIKE '%'||tok||'%' OR result::text LIKE '%zzzzzzz%'
     THEN RAISE EXCEPTION 'preferences leaked device token'; END IF;
  changed:=public.smart_push_set_preferences(session1,false,true,time '21:30',time '06:15');
  IF changed<>1 THEN RAISE EXCEPTION 'teacher preference update failed'; END IF;
  result:=public.smart_push_preferences(session1);
  IF result->>'attendanceEnabled'<>'false' OR result->>'sbaEnabled'<>'true'
    OR result->>'quietStart'<>'21:30' OR result->>'quietEnd'<>'06:15' THEN
    RAISE EXCEPTION 'teacher notification preferences not saved correctly: %',result;
  END IF;
  -- A different tenant must not count or revoke the first tenant's device,
  -- even when actor and session identifiers are identical.
  PERFORM app.set_request_context(tenant2,teacher,'class_teacher',1::smallint);
  IF (public.smart_push_preferences(session1)->>'registeredDeviceCount')::int<>0
    THEN RAISE EXCEPTION 'cross-tenant device inventory leaked'; END IF;
  changed:=public.smart_push_revoke(session1,tok);
  IF changed<>0 THEN RAISE EXCEPTION 'cross-tenant device revoked'; END IF;
  -- Another identity in the same school must not revoke this teacher.
  PERFORM app.set_request_context(tenant1,outsider,'subject_teacher',1::smallint);
  changed:=public.smart_push_revoke(session1,tok);
  IF changed<>0 THEN RAISE EXCEPTION 'cross-user device revoked'; END IF;
  -- Explicit nonteacher and empty context must be forbidden.
  PERFORM app.set_request_context(tenant1,admin,'principal',2::smallint);
  BEGIN
    PERFORM public.smart_push_enroll(session1,tok,repeat('z',65),dev);
    RAISE EXCEPTION 'principal enrollment should fail';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  -- A newly authorized session may replace only its own device assignment.
  PERFORM app.set_request_context(tenant1,teacher,'class_teacher',1::smallint);
  result:=public.smart_push_enroll(session2,tok,repeat('w',65),dev);
  IF (public.smart_push_preferences(session1)->>'registeredDeviceCount')::int<>0
    OR (public.smart_push_preferences(session2)->>'registeredDeviceCount')::int<>1
    THEN RAISE EXCEPTION 'stale session survived re-enrollment'; END IF;
  result:=public.smart_push_preferences(session2);
  IF result->>'attendanceEnabled'<>'false' OR result->>'sbaEnabled'<>'true'
    OR result->>'quietStart'<>'21:30' OR result->>'quietEnd'<>'06:15' THEN
    RAISE EXCEPTION 'Firebase token rotation discarded the same teachers notification choices: %',result;
  END IF;
  changed:=public.smart_push_revoke(session1,NULL);
  IF changed<>0 THEN RAISE EXCEPTION 'stale session revoked new session device'; END IF;
  changed:=public.smart_push_revoke(session2,NULL);
  IF changed<>1 THEN RAISE EXCEPTION 'own session revocation failed'; END IF;
  IF (SELECT sealed_token FROM public.smart_push_devices WHERE tenant_id=tenant1 AND token_digest=tok)<>'REVOKED'
    THEN RAISE EXCEPTION 'revocation retained encrypted token bytes'; END IF;
  IF (public.smart_push_preferences(session2)->>'registeredDeviceCount')::int<>0
    THEN RAISE EXCEPTION 'revoked enrollment remains active'; END IF;
  -- A grant can expire without an explicit revoke. It must not be counted
  -- as enrolled or modified through a stale preference request.
  result:=public.smart_push_enroll(session2,tok,repeat('q',65),dev);
  UPDATE public.smart_push_devices SET grant_expires_at=now()-interval '1 second'
    WHERE tenant_id=tenant1 AND user_id=teacher AND revoked_at IS NULL;
  IF (public.smart_push_preferences(session2)->>'registeredDeviceCount')::int<>0 THEN
    RAISE EXCEPTION 'Expired device grant remains enabled in preferences';
  END IF;
  changed:=public.smart_push_set_preferences(session2,true,true,time '20:00',time '06:00');
  IF changed<>0 THEN RAISE EXCEPTION 'Expired device grant accepted preference change'; END IF;
  result:=public.smart_push_enroll(session2,tok,repeat('q',65),dev);
  IF (public.smart_push_preferences(session2)->>'registeredDeviceCount')::int<>1 THEN
    RAISE EXCEPTION 'Fresh explicit opt-in did not renew expired grant'; END IF;
END $qa$;
-- No runtime table SELECT, INSERT or UPDATE: RPC-only access.
DO $acl$
BEGIN
  IF has_table_privilege('edusentia_worker_runtime','public.smart_push_devices','SELECT') OR
     has_table_privilege('edusentia_worker_runtime','public.smart_push_devices','INSERT') OR
     has_table_privilege('edusentia_worker_runtime','public.smart_push_devices','UPDATE') THEN
    RAISE EXCEPTION 'Worker has direct smart push devices table access';
  END IF;
  IF NOT has_function_privilege('edusentia_worker_runtime','public.smart_push_set_preferences(uuid,boolean,boolean,time,time)','EXECUTE') OR
     NOT has_function_privilege('edusentia_worker_runtime','public.smart_push_enroll(uuid,text,text,text)','EXECUTE')
    OR NOT has_function_privilege('edusentia_worker_runtime','public.smart_push_revoke(uuid,text)','EXECUTE')
    OR NOT has_function_privilege('edusentia_worker_runtime','public.smart_push_preferences(uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'Worker RPC grant is missing';
  END IF;
END $acl$;
