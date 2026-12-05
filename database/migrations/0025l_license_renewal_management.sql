begin;

-- Master-only licence renewal planning. Never touches isolated school records,
-- creates Paystack orders, generates a code, or alters an active licence.
-- Persistent drafts and explicit approvals are independent of issuance.
create table if not exists platform.license_renewal_proposals (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references app.tenants(id) on delete cascade,
  plan_code text not null references platform.license_plans(code),
  period_type text not null check (period_type in ('academic_term','academic_year')),
  period_label text not null check (length(btrim(period_label)) between 3 and 80),
  starts_at timestamptz not null,
  expires_at timestamptz not null,
  grace_days integer not null check (grace_days between 0 and 90),
  reason text not null check (length(btrim(reason)) between 10 and 500),
  status text not null default 'draft' check (status in ('draft','approved','issued','cancelled')),
  created_by uuid not null references authn.users(id),
  approved_by uuid references authn.users(id),
  approved_at timestamptz,
  cancelled_by uuid references authn.users(id),
  cancelled_at timestamptz,
  cancellation_reason text,
  authorization_id uuid unique references platform.plan_authorizations(id) on delete set null,
  issued_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (expires_at>starts_at),
  check (expires_at<=starts_at+interval '370 days'),
  check ((approved_by is null and approved_at is null) or (approved_by is not null and approved_at is not null)),
  check (status<>'issued' or (authorization_id is not null and issued_at is not null))
);
create unique index if not exists license_renewal_one_open_proposal_per_tenant
  on platform.license_renewal_proposals(tenant_id) where status in ('draft','approved');
create index if not exists license_renewal_tenant_updated_idx
  on platform.license_renewal_proposals(tenant_id,updated_at desc);

-- The master is trusted only after application authentication + AAL2.
-- These SECURITY DEFINER RPCs independently verify the active MFA-required
-- platform administrator and preserve the current school plan.
create or replace function platform.save_license_renewal_proposal(
  p_tenant_id uuid,p_actor uuid,p_plan_code text,p_period_type text,p_period_label text,
  p_starts_at timestamptz,p_expires_at timestamptz,p_grace_days integer,p_reason text
) returns jsonb
language plpgsql security definer
set search_path to 'pg_catalog','platform'
as $fn$
declare t platform.tenant_control%rowtype; old platform.license_renewal_proposals%rowtype;
        proposal_id uuid;
begin
  if not exists(select 1 from platform.admins where user_id=p_actor and active
      and role='platform_super_admin' and mfa_required) then
    raise exception 'unauthorised' using errcode='42501';
  end if;
  select * into t from platform.tenant_control where tenant_id=p_tenant_id for update;
  if not found or t.status<>'active' or t.database_state<>'isolated_ready'
      or t.license_status<>'active' then
    raise exception 'active_provisioned_school_required' using errcode='55000';
  end if;
  if lower(btrim(coalesce(p_plan_code,'')))<>t.plan_code then
    raise exception 'renewal_must_preserve_current_plan' using errcode='22023';
  end if;
  if p_period_type not in ('academic_term','academic_year')
      or length(btrim(coalesce(p_period_label,''))) not between 3 and 80
      or p_grace_days is null or p_grace_days not between 0 and 90
      or length(btrim(coalesce(p_reason,''))) not between 10 and 500
      or p_starts_at is null or p_expires_at is null
      or p_expires_at<=p_starts_at
      or p_expires_at>p_starts_at+interval '370 days'
      or p_expires_at<=now() then
    raise exception 'invalid_renewal_terms' using errcode='22023';
  end if;
  if p_starts_at<t.license_expires_at-interval '14 days'
      or p_starts_at>t.license_expires_at+interval '1 day' then
    raise exception 'renewal_must_continue_current_licence' using errcode='22023';
  end if;
  if exists(select 1 from platform.plan_authorizations
    where tenant_id=p_tenant_id and status in ('issued','redeemed_pending_activation')
      and expires_at>now()) then
    raise exception 'outstanding_authorization_requires_resolution' using errcode='55000';
  end if;
  select * into old from platform.license_renewal_proposals
    where tenant_id=p_tenant_id and status in ('draft','approved')
    for update;
  if found and old.status='approved' then
    raise exception 'approved_renewal_is_locked_cancel_before_replacing' using errcode='55000';
  end if;
  if found then
    update platform.license_renewal_proposals set plan_code=t.plan_code,
      period_type=p_period_type,period_label=btrim(p_period_label),starts_at=p_starts_at,
      expires_at=p_expires_at,grace_days=p_grace_days,reason=btrim(p_reason),
      updated_at=now() where id=old.id returning id into proposal_id;
  else
    insert into platform.license_renewal_proposals(
      tenant_id,plan_code,period_type,period_label,starts_at,expires_at,grace_days,
      reason,created_by
    ) values(p_tenant_id,t.plan_code,p_period_type,btrim(p_period_label),p_starts_at,
      p_expires_at,p_grace_days,btrim(p_reason),p_actor) returning id into proposal_id;
  end if;
  insert into platform.admin_audit_events(actor_user_id,action,target_type,target_id,details)
    values(p_actor,'platform.licence.renewal_draft_saved','licence_renewal',proposal_id::text,
      jsonb_build_object('tenant_code',t.tenant_code,'plan',t.plan_code,
        'starts_at',p_starts_at,'expires_at',p_expires_at,'grace_days',p_grace_days));
  return jsonb_build_object('ok',true,'proposalId',proposal_id,'status','draft');
end
$fn$;

create or replace function platform.approve_license_renewal_proposal(
  p_proposal_id uuid,p_actor uuid
) returns jsonb
language plpgsql security definer
set search_path to 'pg_catalog','platform'
as $fn$
declare r platform.license_renewal_proposals%rowtype; t platform.tenant_control%rowtype;
begin
  if not exists(select 1 from platform.admins where user_id=p_actor and active
      and role='platform_super_admin' and mfa_required) then
    raise exception 'unauthorised' using errcode='42501';
  end if;
  select * into r from platform.license_renewal_proposals
    where id=p_proposal_id for update;
  if not found or r.status<>'draft' then
    raise exception 'draft_renewal_required' using errcode='55000';
  end if;
  select * into t from platform.tenant_control where tenant_id=r.tenant_id for update;
  if not found or t.status<>'active' or t.database_state<>'isolated_ready'
      or t.license_status<>'active' or t.plan_code<>r.plan_code
      or r.expires_at<=now()
      or r.starts_at<t.license_expires_at-interval '14 days'
      or r.starts_at>t.license_expires_at+interval '1 day' then
    raise exception 'renewal_terms_or_school_changed' using errcode='55000';
  end if;
  update platform.license_renewal_proposals set status='approved',
    approved_by=p_actor,approved_at=now(),updated_at=now() where id=r.id;
  insert into platform.admin_audit_events(actor_user_id,action,target_type,target_id,details)
    values(p_actor,'platform.licence.renewal_approved','licence_renewal',r.id::text,
      jsonb_build_object('tenant_code',t.tenant_code,'plan',r.plan_code,
        'starts_at',r.starts_at,'expires_at',r.expires_at,'grace_days',r.grace_days));
  return jsonb_build_object('ok',true,'proposalId',r.id,'status','approved');
end
$fn$;

create or replace function platform.cancel_license_renewal_proposal(
  p_proposal_id uuid,p_actor uuid,p_reason text
) returns jsonb
language plpgsql security definer
set search_path to 'pg_catalog','platform'
as $fn$
declare r platform.license_renewal_proposals%rowtype;
begin
  if not exists(select 1 from platform.admins where user_id=p_actor and active
      and role='platform_super_admin' and mfa_required) then
    raise exception 'unauthorised' using errcode='42501';
  end if;
  if length(btrim(coalesce(p_reason,'')))<8 then
    raise exception 'cancellation_reason_too_short' using errcode='22023';
  end if;
  select * into r from platform.license_renewal_proposals
    where id=p_proposal_id for update;
  if not found or r.status not in ('draft','approved') then
    raise exception 'only_unissued_renewal_can_be_cancelled' using errcode='55000';
  end if;
  update platform.license_renewal_proposals set status='cancelled',cancelled_by=p_actor,
    cancelled_at=now(),cancellation_reason=left(btrim(p_reason),500),updated_at=now()
    where id=r.id;
  insert into platform.admin_audit_events(actor_user_id,action,target_type,target_id,details)
    values(p_actor,'platform.licence.renewal_cancelled','licence_renewal',r.id::text,
      jsonb_build_object('reason',left(btrim(p_reason),500)));
  return jsonb_build_object('ok',true,'proposalId',r.id,'status','cancelled');
end
$fn$;

create or replace function platform.issue_approved_license_renewal(
  p_proposal_id uuid,p_actor uuid,p_code_hash text,p_code_hint text,p_valid_until timestamptz
) returns jsonb
language plpgsql security definer
set search_path to 'pg_catalog','platform'
as $fn$
declare r platform.license_renewal_proposals%rowtype; t platform.tenant_control%rowtype;
        auth_id uuid;
begin
  if not exists(select 1 from platform.admins where user_id=p_actor and active
      and role='platform_super_admin' and mfa_required) then
    raise exception 'unauthorised' using errcode='42501';
  end if;
  select * into r from platform.license_renewal_proposals
    where id=p_proposal_id for update;
  if not found or r.status<>'approved' or r.approved_at is null then
    raise exception 'approved_renewal_required' using errcode='55000';
  end if;
  select * into t from platform.tenant_control where tenant_id=r.tenant_id for update;
  if not found or t.status<>'active' or t.license_status<>'active'
      or t.database_state<>'isolated_ready' or t.plan_code<>r.plan_code
      or r.expires_at<=now()
      or r.starts_at<t.license_expires_at-interval '14 days'
      or r.starts_at>t.license_expires_at+interval '1 day' then
    raise exception 'approved_renewal_no_longer_matches_school' using errcode='55000';
  end if;
  -- Issuing is intentionally separate from draft and approval. The one-time
  -- code expires in 72h, so it cannot be created weeks ahead of activation.
  if now()<r.starts_at-interval '48 hours' or now()>r.expires_at then
    raise exception 'renewal_code_only_within_48h_of_start' using errcode='55000';
  end if;
  if p_valid_until<=now() or p_valid_until>now()+interval '72 hours 1 minute'
      or p_valid_until<=r.starts_at+interval '1 hour'
      or p_code_hash !~ '^[0-9a-f]{64}$'
      or p_code_hint !~ '^[A-Z2-9]{4}$' then
    raise exception 'invalid_renewal_code_expiry_or_hash' using errcode='22023';
  end if;
  perform platform.issue_plan_authorization(
    r.tenant_id,p_actor,r.plan_code,r.period_type,r.period_label,
    r.starts_at,r.expires_at,r.grace_days,p_code_hash,p_code_hint,p_valid_until,r.reason
  );
  select id into auth_id from platform.plan_authorizations
    where code_hash=p_code_hash and tenant_id=r.tenant_id;
  if auth_id is null then raise exception 'renewal_authorization_not_recorded'; end if;
  update platform.license_renewal_proposals set status='issued',
    issued_at=now(),authorization_id=auth_id,updated_at=now() where id=r.id;
  insert into platform.admin_audit_events(actor_user_id,action,target_type,target_id,details)
    values(p_actor,'platform.licence.renewal_code_issued','licence_renewal',r.id::text,
      jsonb_build_object('tenant_code',t.tenant_code,'authorization_id',auth_id,
        'code_hint',p_code_hint,'expires_at',p_valid_until));
  return jsonb_build_object('ok',true,'proposalId',r.id,
    'authorizationId',auth_id,'codeHint',p_code_hint,'validUntil',p_valid_until);
end
$fn$;

revoke all on platform.license_renewal_proposals from public;
grant select on platform.license_renewal_proposals to edusentia_worker_runtime;
revoke all on function platform.save_license_renewal_proposal(uuid,uuid,text,text,text,timestamptz,timestamptz,integer,text) from public;
revoke all on function platform.approve_license_renewal_proposal(uuid,uuid) from public;
revoke all on function platform.cancel_license_renewal_proposal(uuid,uuid,text) from public;
revoke all on function platform.issue_approved_license_renewal(uuid,uuid,text,text,timestamptz) from public;
grant execute on function platform.save_license_renewal_proposal(uuid,uuid,text,text,text,timestamptz,timestamptz,integer,text) to edusentia_worker_runtime;
grant execute on function platform.approve_license_renewal_proposal(uuid,uuid) to edusentia_worker_runtime;
grant execute on function platform.cancel_license_renewal_proposal(uuid,uuid,text) to edusentia_worker_runtime;
grant execute on function platform.issue_approved_license_renewal(uuid,uuid,text,text,timestamptz) to edusentia_worker_runtime;

insert into app.schema_migrations(version)
  values('0025l_license_renewal_management') on conflict do nothing;
commit;