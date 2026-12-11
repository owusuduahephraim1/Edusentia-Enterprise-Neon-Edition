-- Synthetic master-level Basic/JHS and SHS review rehearsal.
-- Intentionally ROLLBACKS every inserted applicant, registration, tenant and audit
-- row. This is NOT a provisioner test, an authenticated HTTP MFA test, a payment
-- test or a production release. Never replace ROLLBACK with COMMIT.
begin;
do $qa$
declare
  actor uuid;
  basic_id uuid;
  shs_id uuid;
  denied_id uuid;
  basic_result jsonb;
  shs_result jsonb;
  basic_code text;
  shs_code text;
begin
  if current_database()<>'edusentia' or session_user<>'edusentia_owner'
    or current_setting('neon.branch_id',true)<>'br-cool-sun-be6i7z3v'
    or exists(select 1 from platform.tenant_control where tenant_code !~ '^QA_')
    or not exists(select 1 from app.schema_migrations
         where version='0025n_automatic_public_school_codes')
    or to_regclass('platform.school_public_code_reservations') is null
  then
    raise exception 'QA_REVIEW_SCOPE_DENIED' using errcode='42501';
  end if;
  select user_id into actor from platform.admins
    where active and role='platform_super_admin' and mfa_required
    order by created_at limit 1;
  if actor is null then raise exception 'QA_MFA_ADMIN_ABSENT'; end if;

  insert into platform.school_registrations
    (school_name,contact_name,contact_email,contact_phone,country,requested_plan_code,institution_type,status)
    values
    ('QA Approval Basic JHS Rehearsal','Synthetic Basic Reviewer','approval-basic@synthetic.invalid',
       '+233000000000','Ghana','starter','basic_jhs','pending')
    returning id into basic_id;
  insert into platform.registration_applicant_accounts
    (registration_id,email_normalized,verified_at,password_hash,password_salt)
    values(basic_id,'approval-basic@synthetic.invalid',now(),repeat('a',64),repeat('b',32));
  perform platform.configure_initial_license(basic_id,actor,
    'academic_year','QA-2026-2027',now(),now()+interval '180 days',14);
  select platform.approve_registration(basic_id,actor) into basic_result;
  if basic_result->>'status'<>'provisioning' then
    raise exception 'QA_BASIC_APPROVAL_NOT_QUEUED';
  end if;

  insert into platform.school_registrations
    (school_name,contact_name,contact_email,contact_phone,country,requested_plan_code,institution_type,status)
    values
    ('QA Approval SHS Rehearsal','Synthetic SHS Reviewer','approval-shs@synthetic.invalid',
       '+233000000000','Ghana','starter','senior_high','pending')
    returning id into shs_id;
  insert into platform.registration_applicant_accounts
    (registration_id,email_normalized,verified_at,password_hash,password_salt)
    values(shs_id,'approval-shs@synthetic.invalid',now(),repeat('c',64),repeat('d',32));
  perform platform.configure_initial_license(shs_id,actor,
    'academic_year','QA-2026-2027',now(),now()+interval '180 days',14);
  select platform.approve_registration(shs_id,actor) into shs_result;
  if shs_result->>'status'<>'provisioning' then
    raise exception 'QA_SHS_APPROVAL_NOT_QUEUED';
  end if;
  select tc.public_school_code into basic_code from platform.tenant_control tc
    where tc.tenant_id=(basic_result->>'tenant_id')::uuid;
  select tc.public_school_code into shs_code from platform.tenant_control tc
    where tc.tenant_id=(shs_result->>'tenant_id')::uuid;
  if basic_code is null or shs_code is null or basic_code=shs_code then
    raise exception 'QA_PUBLIC_CODE_ALLOCATION_FAILED';
  end if;
  if (select count(*) from platform.tenant_control tc
      where tc.tenant_id in ((basic_result->>'tenant_id')::uuid,(shs_result->>'tenant_id')::uuid)
        and tc.requires_paid_activation and tc.license_status='pending_activation'
        and tc.status='provisioning' and tc.database_state<>'isolated_ready')<>2 then
    raise exception 'QA_UNPAID_SCHOOL_CONTROL_NOT_RESTRICTED';
  end if;
  if (select count(*) from platform.provisioning_jobs
      where tenant_id in ((basic_result->>'tenant_id')::uuid,(shs_result->>'tenant_id')::uuid)
        and status='queued')<>2 then
    raise exception 'QA_PROVISIONING_JOB_MISSING';
  end if;

  insert into platform.school_registrations
    (school_name,contact_name,contact_email,contact_phone,country,requested_plan_code,institution_type,status)
    values('QA Denied School Rehearsal','Synthetic Denial Reviewer',
      'approval-denied@synthetic.invalid','+233000000000','Ghana',
      'starter','basic_jhs','pending')
    returning id into denied_id;
  perform platform.deny_registration(denied_id,actor,'Synthetic QA denial test');
  if (select status from platform.school_registrations where id=denied_id)<>'denied'
    or exists(select 1 from platform.tenant_control where registration_id=denied_id) then
    raise exception 'QA_DENIAL_BYPASSED';
  end if;
  raise notice 'QA_REVIEW_SQL_CONTRACTS_PASS_BASIC_SHS_DENIED_WITH_ROLLBACK';
end
$qa$;
rollback;
