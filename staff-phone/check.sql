DO $$
DECLARE t uuid:=gen_random_uuid(); u uuid:=gen_random_uuid(); sid uuid:=gen_random_uuid(); w uuid:=gen_random_uuid(); j uuid; r text;
 clock_time time:=(now() AT TIME ZONE 'Africa/Accra')::time;
BEGIN
 PERFORM set_config('test.tenant',t::text,true),set_config('test.uid',u::text,true);
 INSERT INTO authn.users(id) VALUES(u);
 FOREACH r IN ARRAY ARRAY['system_admin','principal','accountant'] LOOP
  PERFORM set_config('test.role',r,true);
  INSERT INTO app.tenant_memberships VALUES(t,u,r,'active',true);
  INSERT INTO authn.sessions VALUES(sid,t,u,r,2,NULL,now()+interval '1 hour');
  PERFORM smart_push_enroll(sid,repeat('a',64),repeat('x',60),repeat('b',64));
  ASSERT smart_push_preferences(sid)->>'registeredDeviceCount'='1';
  INSERT INTO notifications(recipient_id,title) VALUES (u,'Payment'),(gen_random_uuid(),'Payment'),(u,'Report');
  ASSERT NOT EXISTS (SELECT FROM staff_phone_claim(w));
  ASSERT staff_phone_preferences(sid,clock_time-interval '1 hour',clock_time+interval '1 hour','["payment"]')=1;
  ASSERT NOT EXISTS (SELECT FROM staff_phone_claim(w));
  ASSERT staff_phone_preferences(sid,clock_time+interval '1 hour',clock_time+interval '2 hours','["payment"]')=1;
  PERFORM set_config('test.tenant',gen_random_uuid()::text,true);
  ASSERT staff_phone_preferences(sid,'21:00','06:00','["report"]')=0;
  PERFORM set_config('test.tenant',t::text,true);
  SELECT job_id INTO STRICT j FROM staff_phone_claim(w);
  ASSERT staff_phone_proof(j,w)->>'category'='staff';
  ASSERT staff_phone_proof(j,gen_random_uuid()) IS NULL;
  UPDATE authn.sessions SET revoked_at=now();
  ASSERT staff_phone_proof(j,w) IS NULL;
  UPDATE authn.sessions SET revoked_at=NULL;
  UPDATE notifications SET read_at=now();
  ASSERT staff_phone_proof(j,w) IS NULL;
  PERFORM staff_phone_complete(j,w,true);
  UPDATE notifications SET read_at=NULL;
  ASSERT NOT EXISTS (SELECT FROM staff_phone_claim(w));
  ASSERT smart_push_revoke(sid,NULL)=1;
  DELETE FROM notifications; DELETE FROM authn.sessions; DELETE FROM app.tenant_memberships;
 END LOOP;
END $$;
