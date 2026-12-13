-- Synthetic acceptance for password-only recovery, no customer data.
\set ON_ERROR_STOP on
insert into platform.school_registrations values
('11111111-1111-4111-8111-111111111111','admin@alpha.example.test'),
('22222222-2222-4222-8222-222222222222','admin@beta.example.test'),
('33333333-3333-4333-8333-333333333333','primary@gamma.example.test');
insert into platform.tenant_control values
('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111',
 'ABC-000001','ABC26-000001','School Alpha','admin@alpha.example.test','isolated_ready','active'),
('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','22222222-2222-4222-8222-222222222222',
 'BEE-000002',null,'School Beta','admin@beta.example.test','isolated_ready','active'),
('cccccccc-cccc-4ccc-8ccc-cccccccccccc','33333333-3333-4333-8333-333333333333',
 'GAM-000003',null,'School Gamma','admin@gamma.example.test','isolated_ready','active');
insert into platform.login_directory values
('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','admin@alpha.example.test','system_admin',true),
('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','admin@beta.example.test','system_admin',true),
('cccccccc-cccc-4ccc-8ccc-cccccccccccc','admin@gamma.example.test','system_admin',true);
-- Forged email or school identity must never produce a token.
do $test$ begin
 if platform.issue_self_service_admin_password_reset(
  'ABC-000001','outsider@example.test',repeat('a',64)) is not null then
   raise exception 'FORGED_CONTACT_ISSUED_RESET';end if;
 if platform.issue_self_service_admin_password_reset(
  'ABC-000001','admin@alpha.example.test','short') is not null then
   raise exception 'SHORT_RESET_TOKEN_ACCEPTED';end if;
 if exists(select 1 from platform.tenant_admin_handoff_tokens) then
   raise exception 'INVALID_REQUEST_INSERTED_TOKEN';end if;
end $test$;
-- Correct contact and code or public school code can issue ONLY one link.
do $test$ declare r jsonb; begin
 r:=platform.issue_self_service_admin_password_reset(
   'ABC26-000001','admin@alpha.example.test',repeat('1',64));
 if r->>'admin_email'<>'admin@alpha.example.test' then
   raise exception 'VALID_ADMIN_NOT_TARGETED';end if;
 if platform.issue_self_service_admin_password_reset(
   'ABC-000001','admin@alpha.example.test',repeat('2',64)) is not null then
   raise exception 'RATE_LIMIT_BYPASS';end if;
 if (select count(*) from platform.tenant_admin_handoff_tokens
  where tenant_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')<>1 then
   raise exception 'DUPLICATE_RESET_ISSUED';end if;
 if not exists(select 1 from platform.tenant_admin_handoff_tokens
  where tenant_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    and created_by is null and purpose='password_recovery'
    and expires_at between now()+interval '29 minutes' and now()+interval '31 minutes') then
   raise exception 'RESET_EXPIRY_MUST_BE_30_MINUTES';end if;
end $test$;
-- An unconsumed owner-issued setup token may not be overwritten.
insert into platform.tenant_admin_handoff_tokens(
 tenant_id,token_hash,purpose,admin_email,created_by,expires_at)
values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',repeat('3',64),
 'initial_setup','admin@beta.example.test',
 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',now()+interval '20 minutes');
do $test$ begin
 if platform.issue_self_service_admin_password_reset(
   'BEE-000002','admin@beta.example.test',repeat('4',64)) is not null then
   raise exception 'OWNER_SETUP_HANDOFF_WAS_OVERRIDDEN';end if;
 if (select used_at from platform.tenant_admin_handoff_tokens
    where token_hash=repeat('3',64)) is not null then
   raise exception 'OWNER_SETUP_HANDOFF_WAS_CONSUMED';end if;
end $test$;
-- A historical registration contact must not be required for a current
-- administrator to recover their account, and cannot redirect a reset.
do $test$ begin
 if platform.issue_self_service_admin_password_reset(
   'GAM-000003','primary@gamma.example.test',repeat('e',64)) is not null then
   raise exception 'HISTORICAL_CONTACT_SHOULD_NOT_RESET_ADMIN';end if;
end $test$;
-- A different tenant remains independent.
do $test$ begin
 if platform.issue_self_service_admin_password_reset(
   'GAM-000003','admin@gamma.example.test',repeat('5',64)) is null then
  raise exception 'OTHER_TENANT_CANNOT_RESET';end if;
 if not exists(select 1 from platform.tenant_admin_handoff_tokens where
    tenant_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc' and
    admin_email='admin@gamma.example.test') then
   raise exception 'PASSWORD_RESET_REDIRECTED_TO_CONTACT';end if;
 if has_function_privilege('public',
   'platform.issue_self_service_admin_password_reset(text,text,text)','EXECUTE') then
   raise exception 'PASSWORD_RESET_FUNCTION_PUBLIC';end if;
 if not has_function_privilege('edusentia_worker_runtime',
   'platform.issue_self_service_admin_password_reset(text,text,text)','EXECUTE') then
   raise exception 'PASSWORD_RESET_WORKER_PRIVILEGE_MISSING';end if;
 if not exists(select 1 from app.schema_migrations where
   version='0025r_self_service_school_password_reset') then
   raise exception 'MIGRATION_MARKER_MISSING';end if;
end $test$;
-- A newly registered future tenant after schema migration inherits
-- exactly the same reset protections without school-specific changes.
insert into platform.school_registrations values
('dddddddd-dddd-4ddd-8ddd-dddddddddddd','original@new.example.test');
insert into platform.tenant_control values
('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','dddddddd-dddd-4ddd-8ddd-dddddddddddd',
 'NEW-000099','NEW26-000099','Future School','admin@new.example.test','isolated_ready','active');
insert into platform.login_directory values
('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','admin@new.example.test','system_admin',true);
do $test$ begin
 if platform.issue_self_service_admin_password_reset(
   'NEW26-000099','admin@new.example.test',repeat('6',64)) is null then
   raise exception 'FUTURE_TENANT_RESET_NOT_AVAILABLE';end if;
 if (select admin_email from platform.tenant_admin_handoff_tokens
   where token_hash=repeat('6',64))<>'admin@new.example.test' then
   raise exception 'FUTURE_TENANT_RECIPIENT_WRONG';end if;
end $test$;
select 'SCHOOL_ADMIN_RESET_SYNTHETIC_ACCEPTANCE_PASSED';
