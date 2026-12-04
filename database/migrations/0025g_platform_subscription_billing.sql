begin;

-- Master control-plane billing, deliberately disabled until authorized prices
-- and Paystack secrets are configured. No changes to isolated school records.
create table if not exists platform.billing_prices (
  plan_code text not null references platform.license_plans(code),
  period_type text not null check (period_type in ('academic_term','academic_year')),
  amount_minor integer not null check (amount_minor > 0),
  currency text not null default 'GHS' check (currency='GHS'),
  enabled boolean not null default false,
  updated_by uuid references authn.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (plan_code,period_type)
);

create table if not exists platform.billing_orders (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references app.tenants(id) on delete cascade,
  -- The school administrator is authenticated in an isolated school database.
  -- Preserve their UUID for audit without a cross-database foreign key.
  requested_by uuid,
  request_key uuid not null,
  reference text not null unique check (reference ~ '^EDS-[a-f0-9-]{36}$'),
  plan_code text not null references platform.license_plans(code),
  period_type text not null check (period_type in ('academic_term','academic_year')),
  amount_minor integer not null check (amount_minor > 0),
  currency text not null default 'GHS' check (currency='GHS'),
  contact_email text not null,
  status text not null default 'initiating'
    check (status in ('initiating','pending_payment','paid_awaiting_approval','activation_issued','active','failed','cancelled','refunded','disputed')),
  checkout_url text not null default '',
  provider_transaction_id text not null default '',
  verified_at timestamptz,
  authorization_id uuid references platform.plan_authorizations(id) on delete set null,
  authorized_by uuid references authn.users(id) on delete set null,
  authorized_at timestamptz,
  provider_summary jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id,request_key)
);
create index if not exists billing_orders_tenant_created_idx
  on platform.billing_orders (tenant_id,created_at desc);
create index if not exists billing_orders_status_created_idx
  on platform.billing_orders (status,created_at desc);

create table if not exists platform.billing_events (
  id bigint generated always as identity primary key,
  order_id uuid not null references platform.billing_orders(id) on delete cascade,
  event_type text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists billing_events_order_idx
  on platform.billing_events (order_id,created_at desc);

-- Atomically binds an existing secure licensing authorization to a VERIFIED paid
-- order. Does not mark features active: tenant redemption still does that.
create or replace function platform.issue_paid_order_authorization(
  p_order_id uuid,
  p_actor uuid,
  p_code_hash text,
  p_code_hint text,
  p_period_label text,
  p_starts_at timestamptz,
  p_expires_at timestamptz,
  p_grace_days integer,
  p_reason text
) returns jsonb language plpgsql security invoker as $$
declare o platform.billing_orders%rowtype;
        issued jsonb;
        auth_id uuid;
begin
  select * into o from platform.billing_orders where id=p_order_id for update;
  if not found then raise exception 'billing_order_not_found' using errcode='P0002'; end if;
  if o.status<>'paid_awaiting_approval' or o.verified_at is null then
    raise exception 'payment_must_be_verified_before_authorization' using errcode='55000';
  end if;
  if p_starts_at is null or p_expires_at<=p_starts_at
     or length(trim(coalesce(p_period_label,'')))<3
     or length(trim(coalesce(p_reason,'')))<5 then
    raise exception 'invalid_license_period_or_reason' using errcode='22023';
  end if;
  select platform.issue_plan_authorization(
    o.tenant_id,p_actor,o.plan_code,o.period_type,
    p_period_label,p_starts_at,p_expires_at,p_grace_days,p_code_hash,p_code_hint,
    now()+interval '72 hours',p_reason
  ) into issued;
  select id into auth_id from platform.plan_authorizations where code_hash=p_code_hash;
  if auth_id is null then raise exception 'authorization_was_not_recorded'; end if;
  update platform.billing_orders set status='activation_issued', authorization_id=auth_id,
    authorized_by=p_actor,authorized_at=now(),updated_at=now()
  where id=p_order_id;
  insert into platform.billing_events(order_id,event_type,details)
  values(p_order_id,'authorization_issued',jsonb_build_object('authorization_id',auth_id,'actor_id',p_actor));
  return jsonb_build_object('ok',true,'orderId',p_order_id,'authorizationId',auth_id,'codeHint',p_code_hint);
end;
$$;

grant select,insert,update on platform.billing_prices,platform.billing_orders
  to edusentia_worker_runtime;
grant select,insert on platform.billing_events to edusentia_worker_runtime;
grant usage,select on all sequences in schema platform to edusentia_worker_runtime;
grant execute on function platform.issue_paid_order_authorization(uuid,uuid,text,text,text,timestamptz,timestamptz,integer,text)
  to edusentia_worker_runtime;

insert into app.schema_migrations(version)
values ('0025g_platform_subscription_billing') on conflict do nothing;

-- Additive master-only migration: retain the certified 0025 compatibility line.
update app.release_identity set schema_version='0025'
where edition='Edusentia Enterprise Neon Edition';
commit;
