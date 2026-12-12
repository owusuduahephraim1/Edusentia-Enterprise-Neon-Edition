-- Synthetic-only acceptance of durable, commit-aligned notifications.
\set ON_ERROR_STOP on
insert into platform.school_registrations(id,school_name,contact_email,status) values
('11111111-1111-4111-8111-111111111111','School Alpha','admin@alpha.example.test','pending'),
('22222222-2222-4222-8222-222222222222','School Beta','admin@beta.example.test','pending');
insert into platform.registration_applicant_accounts(registration_id) values
('11111111-1111-4111-8111-111111111111'),
('22222222-2222-4222-8222-222222222222');
-- Incomplete email verification cannot queue any message.
update platform.registration_applicant_accounts set verified_at=now()
 where registration_id='11111111-1111-4111-8111-111111111111';
do $$begin
 if (select count(*) from platform.system_email_outbox)<>0 then
  raise exception 'UNVERIFIED_PASSWORD_MUST_NOT_NOTIFY'; end if;
end$$;
update platform.registration_applicant_accounts
set password_hash='synthetic-hash' where registration_id='11111111-1111-4111-8111-111111111111';
update platform.registration_applicant_accounts
set verified_at=now(),password_hash='synthetic-hash'
where registration_id='22222222-2222-4222-8222-222222222222';
do $$begin
 if (select count(*) from platform.system_email_outbox)<>2 then
  raise exception 'VERIFICATION_TRANSITIONS_MISSING_OR_DUPLICATE'; end if;
end$$;
-- UPDATE of verified_at after previously marking verified (without password)
-- correctly emits the owner + school notice only on the transition.
-- For fixture Alpha, reset verified_at in a single transaction to simulate
-- an initially incomplete identity; no real customer data exists.
update platform.registration_applicant_accounts
set verified_at=null where registration_id='11111111-1111-4111-8111-111111111111';
update platform.registration_applicant_accounts
set verified_at=now() where registration_id='11111111-1111-4111-8111-111111111111';
update platform.school_registrations set status='provisioning'
where id='11111111-1111-4111-8111-111111111111';
update platform.school_registrations set status='denied'
where id='22222222-2222-4222-8222-222222222222';
do $$begin
 if (select count(*) from platform.system_email_outbox
     where event_type='registration_verified')<>4 or
    (select count(*) from platform.system_email_outbox
     where event_type='registration_approved')<>1 or
    (select count(*) from platform.system_email_outbox
     where event_type='registration_denied')<>1 then
  raise exception 'REGISTRATION_DECISION_IDEMPOTENCY_FAILURE'; end if;
end$$;
-- Duplicate status writes are not duplicate email events.
update platform.school_registrations set status='denied'
where id='22222222-2222-4222-8222-222222222222';
insert into platform.tenant_control(
 tenant_id,tenant_code,school_name,admin_email,status,
 requires_paid_activation,plan_code,license_status,license_started_at,
 license_expires_at,license_period_type,license_period_label)
values ('33333333-3333-4333-8333-333333333333','ABC-000001',
 'School Alpha','admin@alpha.example.test','active',
 true,'starter','pending_activation','2026-12-12T00:00:00Z',
 '2027-04-12T23:59:59Z','academic_term','Term 1');
insert into platform.billing_orders(id,tenant_id,reference,plan_code,period_type,
 amount_minor,currency,status,verified_at)
values('44444444-4444-4444-8444-444444444444',
 '33333333-3333-4333-8333-333333333333',
 'EDS-44444444-4444-4444-8444-444444444444','starter',
 'academic_term',200,'GHS','pending_payment',null);
-- Browser redirect/unverified status does not count as payment.
do $$begin
 if (select count(*) from platform.system_email_outbox
  where event_type='payment_verified')<>0 then
  raise exception 'UNVERIFIED_PAYMENT_NOTIFICATION'; end if;
end$$;
update platform.billing_orders set status='paid_awaiting_approval',verified_at=now()
 where id='44444444-4444-4444-8444-444444444444';
do $$begin
 if (select count(*) from platform.system_email_outbox
  where event_type='payment_verified')<>2 then
  raise exception 'PAYMENT_SHOULD_NOTIFY_OWNER_AND_SCHOOL_ONCE'; end if;
end$$;
-- Activation must never notify before single-use paid authorization is used.
insert into platform.plan_authorizations(id,tenant_id,to_plan_code,status,
 license_starts_at,license_expires_at)
values('55555555-5555-4555-8555-555555555555',
 '33333333-3333-4333-8333-333333333333','starter','issued',
 '2026-12-12T00:00:00Z','2027-04-12T23:59:59Z');
update platform.billing_orders set authorization_id=
 '55555555-5555-4555-8555-555555555555'
 where id='44444444-4444-4444-8444-444444444444';
do $$begin
 if (select count(*) from platform.system_email_outbox
  where event_type='license_activated')<>0 then
   raise exception 'PREMATURE_ACTIVATION_EMAIL'; end if;
end$$;
update platform.plan_authorizations set status='used'
where id='55555555-5555-4555-8555-555555555555';
update platform.tenant_control set license_status='active'
where tenant_id='33333333-3333-4333-8333-333333333333';
update platform.billing_orders set status='active'
where id='44444444-4444-4444-8444-444444444444';
do $$begin
 if (select count(*) from platform.system_email_outbox
   where event_type='license_activated')<>1 or
    (select count(*) from platform.system_email_outbox)<>9 then
  raise exception 'PAID_ACTIVATION_EMAIL_INVARIANT_FAILED'; end if;
 if exists(select 1 from platform.system_email_outbox
    where recipient_role='platform_admin'
    and recipient_email<>'info@edusentia.com') then
  raise exception 'OWNER_EMAIL_DESTINATION_DRIFT'; end if;
end$$;
-- Only job claim/completion RPC, no worker DML access.
do $$begin
 if has_table_privilege('edusentia_worker_runtime',
  'platform.system_email_outbox','INSERT')
  or has_table_privilege('edusentia_runtime',
  'platform.system_email_outbox','UPDATE') then
   raise exception 'WORKER_HAS_UNSAFE_DIRECT_EMAIL_WRITE'; end if;
 if not has_function_privilege('edusentia_runtime',
  'platform.claim_system_email_jobs(uuid,integer)','EXECUTE') then
   raise exception 'RUNTIME_CLAIM_MISSING'; end if;
end$$;
create temporary table claimed_jobs as
 select * from platform.claim_system_email_jobs(
  '66666666-6666-4666-8666-666666666666',5);
do $$begin
 if (select count(*) from claimed_jobs)<>5 then
  raise exception 'CLAIM_COUNT_UNSAFE'; end if;
end$$;
-- A separate cron can claim only unclaimed jobs.
create temporary table second_jobs as
 select * from platform.claim_system_email_jobs(
  '77777777-7777-4777-8777-777777777777',20);
do $$begin
 if (select count(*) from second_jobs)<>4 then
  raise exception 'CLAIM_LOCK_SEPARATION_FAILED'; end if;
end$$;
select platform.finish_system_email_job(
 (select id from claimed_jobs limit 1),
 '66666666-6666-4666-8666-666666666666',true,'');
-- Same id may not be completed twice with the same lock.
do $$begin
 if exists(select 1 from platform.system_email_outbox
     where status='accepted' and accepted_at is null) then
    raise exception 'PROVIDER_ACCEPTANCE_NOT_RECORDED'; end if;
end$$;
insert into platform.admins(user_id,active,role,mfa_required)
 values('88888888-8888-4888-8888-888888888888',true,
 'platform_super_admin',true);
update platform.system_email_outbox set status='dead',attempts=8,locked_by=null
 where id=(select id from second_jobs limit 1);
select platform.retry_system_email_job(
 (select id from second_jobs limit 1),
 '88888888-8888-4888-8888-888888888888');
do $$begin
 if (select count(*) from platform.admin_audit_events
    where action='platform.system_email.retry')<>1 then
  raise exception 'MANUAL_RETRY_NOT_AUDITED'; end if;
 if (select count(*) from platform.system_email_outbox)<>9 then
  raise exception 'RETRY_DUPLICATED_NOTIFICATION'; end if;
end$$;
select 'PLATFORM_EMAIL_SQL_ACCEPTANCE_PASSED' as result;
