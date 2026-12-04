begin;
-- Master control plane only. Preview and editable prices, NOT purchasable.
-- The live price enablement gate also requires independently verified
-- fulfilment readiness (storage quota enforcement or SMS provider).
create table if not exists platform.billing_addon_prices(
  code text primary key check(code in ('storage_5gb','sms_100')),
  name text not null,
  description text not null default '',
  amount_minor integer not null check(amount_minor>=100),
  currency text not null default 'GHS' check(currency='GHS'),
  enabled boolean not null default false,
  fulfilment_ready boolean not null default false,
  updated_by uuid references authn.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint addon_sale_requires_fulfilment check(not enabled or fulfilment_ready)
);
insert into platform.billing_addon_prices(code,name,description,amount_minor,enabled,fulfilment_ready)
values
 ('storage_5gb','Additional 5 GB storage','Proposed extra storage quota; requires quota enforcement and R2 accounting before sale.',4000,false,false),
 ('sms_100','100 SMS notification credits','Proposed SMS credits; requires a contracted Ghana messaging provider and credit ledger before sale.',3000,false,false)
on conflict(code) do nothing;
insert into app.schema_migrations(version) values ('0025i_platform_billing_addons')
  on conflict do nothing;
commit;
