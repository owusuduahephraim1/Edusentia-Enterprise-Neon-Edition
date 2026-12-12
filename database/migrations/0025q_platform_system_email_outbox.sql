-- Additive master-only email outbox. No existing tenant, payment, registration
-- or licence data is changed, and no email is sent by this migration.
begin;
create table if not exists platform.system_email_outbox (
 id uuid primary key default gen_random_uuid(),
 event_key text not null unique,
 event_type text not null check (event_type in
   ('registration_verified','registration_approved','registration_denied',
    'payment_verified','license_activated')),
 recipient_role text not null check (recipient_role in ('platform_admin','school_admin')),
 recipient_email text not null,
 school_name text not null,
 payload jsonb not null default '{}'::jsonb,
 status text not null default 'pending' check(status in ('pending','sending','accepted','dead')),
 attempts integer not null default 0 check(attempts between 0 and 8),
 next_attempt_at timestamptz not null default now(),
 locked_by uuid,
 locked_at timestamptz,
 manual_retries integer not null default 0 check(manual_retries between 0 and 3),
 accepted_at timestamptz,
 last_error_code text not null default '',
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists system_email_outbox_pending_idx
  on platform.system_email_outbox(next_attempt_at,created_at)
  where status in ('pending','sending');

-- Called only by protected database triggers, never directly by clients.
create or replace function platform.enqueue_system_email(
 p_event_key text,p_event_type text,p_role text,p_email text,
 p_school text,p_payload jsonb default '{}'::jsonb
) returns void language plpgsql security definer
set search_path=pg_catalog,platform as $$
declare v_email text:=lower(btrim(coalesce(p_email,'')));
begin
 if length(p_event_key) not between 10 and 180 or
    p_event_type not in ('registration_verified','registration_approved',
      'registration_denied','payment_verified','license_activated') or
    p_role not in ('platform_admin','school_admin') or
    v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or
    length(v_email)>254 or
    (p_role='platform_admin' and v_email<>'info@edusentia.com')
 then return; end if;
 insert into platform.system_email_outbox(
  event_key,event_type,recipient_role,recipient_email,school_name,payload)
 values(p_event_key,p_event_type,p_role,v_email,
  left(btrim(coalesce(p_school,'')),200),
  coalesce(p_payload,'{}'::jsonb))
 on conflict(event_key) do nothing;
end; $$;
revoke all on function platform.enqueue_system_email(text,text,text,text,text,jsonb) from public;

-- All notifications are derived from committed master state transitions.
-- The owner notification is queued only after the applicant verifies email.
create or replace function platform.queue_applicant_verification_email()
returns trigger language plpgsql security definer
set search_path=pg_catalog,platform as $$
declare r record;
begin
 if old.verified_at is null and new.verified_at is not null and
   new.password_hash is not null then
   select id,school_name,contact_email into r from platform.school_registrations
   where id=new.registration_id and status='pending';
   if found then
     perform platform.enqueue_system_email(
      'registration:'||new.registration_id||':verified:owner',
      'registration_verified','platform_admin','info@edusentia.com',
      r.school_name,jsonb_build_object('registrationId',r.id::text));
     perform platform.enqueue_system_email(
      'registration:'||new.registration_id||':verified:school',
      'registration_verified','school_admin',r.contact_email,
      r.school_name,jsonb_build_object('registrationId',r.id::text));
   end if;
 end if;
 return new;
end; $$;
revoke all on function platform.queue_applicant_verification_email() from public;
drop trigger if exists system_applicant_email_verified on platform.registration_applicant_accounts;
create trigger system_applicant_email_verified
 after update of verified_at,password_hash on platform.registration_applicant_accounts
 for each row execute function platform.queue_applicant_verification_email();

create or replace function platform.queue_registration_decision_email()
returns trigger language plpgsql security definer
set search_path=pg_catalog,platform as $$
declare verified boolean;
begin
 if old.status is not distinct from new.status then return new; end if;
 if new.status not in ('provisioning','denied','rejected') then return new; end if;
 select exists(select 1 from platform.registration_applicant_accounts a
  where a.registration_id=new.id and a.verified_at is not null)
 into verified;
 if not verified then return new; end if;
 if new.status='provisioning' then
   perform platform.enqueue_system_email(
     'registration:'||new.id||':approved:school',
     'registration_approved','school_admin',new.contact_email,
     new.school_name,jsonb_build_object('registrationId',new.id::text));
 else
   perform platform.enqueue_system_email(
     'registration:'||new.id||':denied:school',
     'registration_denied','school_admin',new.contact_email,
     new.school_name,jsonb_build_object('registrationId',new.id::text));
 end if;
 return new;
end; $$;
revoke all on function platform.queue_registration_decision_email() from public;
drop trigger if exists system_registration_decision_email on platform.school_registrations;
create trigger system_registration_decision_email
 after update of status on platform.school_registrations
 for each row execute function platform.queue_registration_decision_email();

create or replace function platform.queue_paid_order_email()
returns trigger language plpgsql security definer
set search_path=pg_catalog,platform as $$
declare t record; v_payload jsonb;
begin
 if new.status='paid_awaiting_approval' and
    old.status is distinct from new.status and
    new.verified_at is not null then
  select tenant_code,school_name,admin_email,status
    into t from platform.tenant_control where tenant_id=new.tenant_id;
  if not found or t.status not in ('active','provisioning') then return new; end if;
  v_payload=jsonb_build_object('tenantCode',t.tenant_code,
    'amountMinor',new.amount_minor,'currency',new.currency,
    'plan',new.plan_code,'period',new.period_type,
    'referenceHint',right(new.reference,8));
  perform platform.enqueue_system_email(
    'order:'||new.id||':verified:owner','payment_verified',
    'platform_admin','info@edusentia.com',t.school_name,v_payload);
  perform platform.enqueue_system_email(
    'order:'||new.id||':verified:school','payment_verified',
    'school_admin',t.admin_email,t.school_name,v_payload);
 end if;
 return new;
end; $$;
revoke all on function platform.queue_paid_order_email() from public;
drop trigger if exists system_verified_payment_email on platform.billing_orders;
create trigger system_verified_payment_email
 after update of status on platform.billing_orders
 for each row execute function platform.queue_paid_order_email();

-- Activation is completed by the school route in this order:
-- tenant licence apply -> master authorization marked used -> billing order
-- status 'active'. Therefore observe the LAST committed billing transition,
-- not a potentially earlier tenant_control change.
create or replace function platform.queue_paid_activation_email()
returns trigger language plpgsql security definer
set search_path=pg_catalog,platform as $$
declare t record;
begin
 if new.status<>'active' or old.status is not distinct from new.status or
    new.verified_at is null or new.authorization_id is null
 then return new; end if;
 select tc.tenant_code,tc.school_name,tc.admin_email,
   tc.plan_code,tc.license_period_label,tc.license_expires_at
 into t
 from platform.tenant_control tc
 join platform.plan_authorizations a on a.id=new.authorization_id
 where tc.tenant_id=new.tenant_id and tc.requires_paid_activation=true
   and tc.license_status='active'
   and a.tenant_id=tc.tenant_id and a.status='used'
   and a.to_plan_code=tc.plan_code
   and a.license_starts_at=tc.license_started_at
   and a.license_expires_at=tc.license_expires_at
   and new.plan_code=tc.plan_code
   and new.period_type=tc.license_period_type
 limit 1;
 if found then
   perform platform.enqueue_system_email(
    'order:'||new.id||':activation:school',
    'license_activated','school_admin',t.admin_email,t.school_name,
    jsonb_build_object('tenantCode',t.tenant_code,
      'plan',t.plan_code,'period',t.license_period_label,
      'expiresAt',to_char(t.license_expires_at at time zone 'UTC','YYYY-MM-DD')));
 end if;
 return new;
end; $$;
revoke all on function platform.queue_paid_activation_email() from public;
drop trigger if exists system_paid_activation_email on platform.billing_orders;
create trigger system_paid_activation_email
 after update of status on platform.billing_orders
 for each row execute function platform.queue_paid_activation_email();

-- Concurrent cron invocations claim distinct rows. Timed-out in-flight rows
-- are reclaimable after 15 minutes with the SAME Resend idempotency key.
create or replace function platform.claim_system_email_jobs(p_worker uuid,p_limit integer default 20)
returns table(id uuid,event_type text,recipient_role text,recipient_email text,
 school_name text,payload jsonb)
language sql security definer set search_path=pg_catalog,platform as $$
 with due as (
   select j.id from platform.system_email_outbox j
   where ((j.status='pending' and j.next_attempt_at<=now())
      or (j.status='sending' and j.locked_at<now()-interval '15 minutes'))
     and j.attempts<8
   order by j.created_at,j.id
   for update skip locked
   limit least(greatest(coalesce(p_limit,20),1),20)
 ),
 claimed as (
   update platform.system_email_outbox j
   set status='sending',attempts=attempts+1,locked_by=p_worker,
       locked_at=now(),updated_at=now()
   where j.id in (select due.id from due)
   returning j.id,j.event_type,j.recipient_role,j.recipient_email,j.school_name,j.payload
 )
 select * from claimed
$$;
revoke all on function platform.claim_system_email_jobs(uuid,integer) from public;

create or replace function platform.finish_system_email_job(
 p_id uuid,p_worker uuid,p_accepted boolean,p_error text default '')
returns boolean language plpgsql security definer
set search_path=pg_catalog,platform as $$
declare updated integer;
begin
 update platform.system_email_outbox
 set status=case when p_accepted then 'accepted'
       when attempts>=8 then 'dead' else 'pending' end,
     accepted_at=case when p_accepted then now() else accepted_at end,
     next_attempt_at=case when p_accepted then next_attempt_at
       else now()+make_interval(secs=>least(3600,30*power(2,least(attempts,7))::integer)) end,
     last_error_code=case when p_accepted then '' else left(
       regexp_replace(coalesce(p_error,'provider_unavailable'),'[^a-zA-Z0-9_]','','g'),60) end,
     locked_by=null,locked_at=null,updated_at=now()
 where id=p_id and status='sending' and locked_by=p_worker;
 get diagnostics updated=row_count;
 return updated=1;
end; $$;
revoke all on function platform.finish_system_email_job(uuid,uuid,boolean,text) from public;

-- Manual retry is for exhausted deliveries only and requires an active,
-- MFA-registered Platform Super Administrator. It never replays a business
-- event or issues a payment/authorization; provider key remains unchanged.
create or replace function platform.retry_system_email_job(p_id uuid,p_actor uuid)
returns boolean language plpgsql security definer
set search_path=pg_catalog,platform,authn as $$
declare updated integer;
begin
 if not exists(select 1 from platform.admins
   where user_id=p_actor and active=true and
     role='platform_super_admin' and mfa_required=true)
 then raise exception 'system_email_admin_required' using errcode='42501'; end if;
 update platform.system_email_outbox
 set status='pending',attempts=0,manual_retries=manual_retries+1,
     next_attempt_at=now(),last_error_code='',updated_at=now()
 where id=p_id and status='dead' and manual_retries<3;
 get diagnostics updated=row_count;
 if updated=1 then
  insert into platform.admin_audit_events(actor_user_id,action,target_type,target_id,details)
   values(p_actor,'platform.system_email.retry','email_job',p_id::text,
   jsonb_build_object('job_id',p_id::text));
 end if;
 return updated=1;
end; $$;
revoke all on function platform.retry_system_email_job(uuid,uuid) from public;

-- Grant only execute on two queue functions to serving and restricted runtime;
-- do NOT grant blanket INSERT/UPDATE on the durable outbox table.
do $$
declare role_name text;
begin
 for role_name in select unnest(array['edusentia_runtime','edusentia_worker_runtime']) loop
  if to_regrole(role_name) is not null then
    execute format('grant execute on function platform.claim_system_email_jobs(uuid,integer) to %I',role_name);
    execute format('grant execute on function platform.finish_system_email_job(uuid,uuid,boolean,text) to %I',role_name);
    execute format('grant execute on function platform.retry_system_email_job(uuid,uuid) to %I',role_name);
    execute format('grant select on platform.system_email_outbox to %I',role_name);
  end if;
 end loop;
end $$;

insert into app.schema_migrations(version)
 values('0025q_platform_system_email_outbox') on conflict do nothing;
commit;
