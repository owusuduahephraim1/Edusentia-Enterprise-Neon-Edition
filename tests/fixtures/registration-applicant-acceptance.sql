\set ON_ERROR_STOP on
do $test$
declare
  v_registration uuid:='33333333-3333-4333-8333-333333333333';
  v_second uuid:='44444444-4444-4444-8444-444444444444';
  v_failed boolean:=false;
begin
  if not exists(select 1 from app.schema_migrations where version='0025j_registration_applicant_identity')
    then raise exception 'Applicant schema migration not recorded'; end if;
  if not has_table_privilege('edusentia_worker_runtime','platform.registration_applicant_accounts','select,insert,update')
    then raise exception 'Worker cannot manage applicant account tokens'; end if;
  if has_table_privilege('edusentia_worker_runtime','platform.registration_applicant_accounts','delete')
    then raise exception 'Worker must not have applicant account delete permission'; end if;
  insert into platform.school_registrations values (v_registration,'Synthetic Basic School');
  insert into platform.registration_applicant_accounts
    (registration_id,email_normalized,verification_token_hash,verification_expires_at)
    values(v_registration,'synthetic.qa@example.test','test-hash-one',now()+interval '30 minutes');

  begin
    update platform.registration_applicant_accounts set password_hash='hash',password_salt='salt'
      where registration_id=v_registration;
  exception when check_violation then v_failed:=true; end;
  if not v_failed then raise exception 'Password allowed without email verification'; end if;

  update platform.registration_applicant_accounts
    set verified_at=now(),password_hash='hash',password_salt='salt',
        verification_token_hash=null,verification_expires_at=null
    where registration_id=v_registration;
  if not exists(select 1 from platform.registration_applicant_accounts
      where registration_id=v_registration and verified_at is not null and password_hash='hash')
    then raise exception 'Verified credential was not persisted'; end if;

  insert into platform.school_registrations values (v_second,'Second Synthetic School');
  insert into platform.registration_applicant_accounts
    (registration_id,email_normalized,verification_token_hash,verification_expires_at)
    values(v_second,'second.qa@example.test','test-hash-two',now()+interval '30 minutes');

  delete from platform.school_registrations where id=v_second;
  if exists(select 1 from platform.registration_applicant_accounts where registration_id=v_second)
    then raise exception 'Applicant not deleted with its registration'; end if;
  raise notice 'PASS: applicant verification, hashed credential preconditions, privileges and cascade cleanup';
end $test$;
