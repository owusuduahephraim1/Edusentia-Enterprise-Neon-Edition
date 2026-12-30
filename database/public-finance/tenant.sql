begin;
-- Isolated school database. No backfill from mutable profile settings.
create table if not exists app.verified_sector(
 tenant_id uuid primary key references app.tenants(id), ownership text not null check(ownership in ('government','private')),
 reviewer uuid not null, verified_at timestamptz not null
);
create table if not exists app.public_funds(
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null references app.tenants(id),
 request_id uuid not null, kind text not null check(kind in ('grant','donation','collection','pta','budget','expense')),
 fiscal_year int not null check(fiscal_year between 2000 and 2100),
 fund text not null check(fund in ('Capitation','Free SHS','Feeding','Infrastructure','General','Sponsorship','PTA')),
 amount numeric(14,2) not null check(amount>0), purpose text not null check(length(purpose) between 3 and 160),
 reference text not null check(length(reference) between 3 and 90), authority text not null,
 recorded_by uuid not null, recorded_at timestamptz not null default now(),
 state text not null default 'pending' check(state in ('pending','approved','returned')),
 reviewed_by uuid, reviewed_at timestamptz, decision_note text,
 reconciled_by uuid, reconciled_at timestamptz, bank_reference text,
 unique(tenant_id,request_id), check((kind='pta')=(fund='PTA')),
 check(kind not in ('collection','pta') or length(authority)>=6),
 check(reviewed_by<>recorded_by)
);
create unique index if not exists public_fund_evidence on app.public_funds(tenant_id,lower(reference)) where state<>'returned';
create index if not exists public_fund_period on app.public_funds(tenant_id,fiscal_year,recorded_at desc);
revoke all on app.verified_sector,app.public_funds from public,edusentia_worker_runtime;
alter table app.public_funds enable row level security;
create or replace function app.assign_verified_sector(school uuid,sector text,reviewer uuid,verified timestamptz)
returns void language plpgsql security definer set search_path=pg_catalog,app as $$
begin
 if (select count(*) from app.tenants)<>1 or not exists(select 1 from app.tenants where id=school) then raise exception 'Invalid school';end if;
 insert into app.verified_sector values(school,sector,reviewer,verified) on conflict do nothing;
 if not exists(select from app.verified_sector where tenant_id=school and ownership=sector and verified_at=verified and verified_sector.reviewer=$3) then raise exception 'Ownership already verified' using errcode='55000';end if;
end $$;
revoke all on function app.assign_verified_sector(uuid,text,uuid,timestamptz) from public;
grant execute on function app.assign_verified_sector(uuid,text,uuid,timestamptz) to edusentia_runtime,edusentia_worker_runtime;

create or replace function app.block_public_fees() returns trigger language plpgsql security definer set search_path=pg_catalog,app as $$
begin
 if exists(select from app.verified_sector where ownership='government') then
  raise exception 'Student billing and holds are disabled for public schools' using errcode='42501';
 end if;
 return new;
end $$;
do $$ declare rel regclass; begin
 for rel in select c.oid::regclass from pg_class c join pg_namespace n on n.oid=c.relnamespace
 where c.relkind in ('r','p') and ((n.nspname='public' and c.relname ~ '^finance_(fee_|hold_)')
 or (n.nspname='finance' and c.relname ~ '^(invoices$|payments$|fee_|hold_)')
 or (n.nspname='school_momo' and c.relname='orders')) loop
 execute format('drop trigger if exists public_fee_guard on %s',rel);
 execute format('create trigger public_fee_guard before insert or update on %s for each row execute function app.block_public_fees()',rel);
 end loop;
end $$;

create or replace function app.public_finance(payload jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,app as $$
declare
 school uuid:=current_setting('app.tenant_id',true)::uuid;
 actor uuid:=current_setting('app.user_id',true)::uuid;
 staff text:=current_setting('app.role',true);
 op text:=payload->>'op'; y int:=(payload->>'year')::int;
 rowdata app.public_funds%rowtype; item uuid; available numeric; allocated numeric;
 note text:=trim(coalesce(payload->>'note','')); result jsonb;
begin
 if actor is null or school is null or coalesce(staff,'') not in ('accountant','accounts_office','principal','system_admin')
 or coalesce(current_setting('app.aal',true)::int,0)<2
 or not exists(select from app.verified_sector where tenant_id=school and ownership='government') then
 raise exception 'Verified public school staff and MFA required' using errcode='42501';end if;
 -- Enforce the same directory, plan, finance permission and write checks as private accounting.
 if public.finance_require_access('finance_fees',op is distinct from 'list',array['accountant','principal','system_admin'])
    is distinct from (case when staff='accounts_office' then 'accountant' else staff end) then
   raise exception 'Finance role mismatch' using errcode='42501';
 end if;
 if y is null or y not between 2000 and 2100 or length(payload::text)>2500 then raise exception 'Invalid period or record' using errcode='22023';end if;
 if op='list' then
  select jsonb_build_object('total',count(*),'pending',count(*) filter(where state='pending'),
   'unmatched',count(*) filter(where state='approved' and kind not in ('budget','pta') and reconciled_at is null),
   'approved',coalesce((select jsonb_object_agg(kind,value) from
    (select kind,sum(amount) value from app.public_funds where tenant_id=school and fiscal_year=y and state='approved' group by kind) a),'{}'::jsonb))
    into result from app.public_funds where tenant_id=school and fiscal_year=y;
  return result||jsonb_build_object('rows',coalesce((select jsonb_agg(to_jsonb(f)-'tenant_id'-'request_id'||jsonb_build_object('mine',recorded_by=actor) order by recorded_at desc,id) from
   (select * from app.public_funds where tenant_id=school and fiscal_year=y order by recorded_at desc,id limit 50 offset greatest(0,coalesce((payload->>'offset')::int,0))) f),'[]'::jsonb));
 end if;
 perform pg_advisory_xact_lock(hashtextextended(school::text||':'||y,0));
 if op='record' then
  if staff not in ('accountant','accounts_office') then raise exception 'Accounts staff only' using errcode='42501';end if;
  if not coalesce(public.finance_staff_capability(case when payload->>'kind' in ('budget','expense') then 'fee_config' else 'fee_collect' end),false) then
    raise exception 'Your finance assignment does not permit this record' using errcode='42501';
  end if;
  if coalesce(payload->>'amount','') !~ '^[0-9]{1,12}([.][0-9]{1,2})?$' or length(coalesce(payload->>'authority',''))>120 or
   not (payload ?& array['requestId','kind','fund','reference','purpose']) then raise exception 'Invalid record details' using errcode='22023';end if;
  if payload->>'fund'='Free SHS' and not exists(select from app.tenants where id=school and institution_type='senior_high') then raise exception 'SHS funding is unavailable for Basic schools' using errcode='22023';end if;
  insert into app.public_funds(tenant_id,request_id,kind,fiscal_year,fund,amount,purpose,reference,authority,recorded_by)
   values(school,(payload->>'requestId')::uuid,payload->>'kind',y,payload->>'fund',(payload->>'amount')::numeric,
    trim(payload->>'purpose'),trim(payload->>'reference'),trim(coalesce(payload->>'authority','')),actor)
   on conflict(tenant_id,request_id) do nothing returning id into item;
  if item is null then
   select id into item from app.public_funds where tenant_id=school and request_id=(payload->>'requestId')::uuid and recorded_by=actor
    and fiscal_year=y and kind=payload->>'kind' and amount=(payload->>'amount')::numeric and fund=payload->>'fund'
    and purpose=trim(payload->>'purpose') and reference=trim(payload->>'reference') and authority=trim(coalesce(payload->>'authority',''));
   if item is null then raise exception 'Conflicting retry' using errcode='55000';end if;
  end if;
  return jsonb_build_object('id',item);
 end if;
 select * into rowdata from app.public_funds where tenant_id=school and fiscal_year=y and id=(payload->>'id')::uuid for update;
 if not found or rowdata.recorded_by=actor or staff not in ('principal','system_admin') then raise exception 'Independent school review required' using errcode='42501';end if;
 if length(note) not between 4 and 120 then raise exception 'Provide review evidence' using errcode='22023';end if;
 if op in ('approve','return') and rowdata.state='pending' then
  if op='approve' and rowdata.kind='expense' then
   select coalesce(sum(case when kind in ('grant','collection','donation') then amount when kind='expense' then -amount else 0 end),0),
    coalesce(sum(case when kind='budget' then amount when kind='expense' then -amount else 0 end),0)
    into available,allocated from app.public_funds where tenant_id=school and fiscal_year=y and fund=rowdata.fund and state='approved';
   if rowdata.amount>least(available,allocated) then raise exception 'Expense exceeds available cash or approved budget for this fund' using errcode='55000';end if;
  end if;
  update app.public_funds set state=case when op='approve' then 'approved' else 'returned' end,
   reviewed_by=actor,reviewed_at=now(),decision_note=note where id=rowdata.id;
 elsif op='reconcile' and rowdata.state='approved' and rowdata.kind not in ('pta','budget') and rowdata.reconciled_at is null then
  update app.public_funds set reconciled_at=now(),reconciled_by=actor,bank_reference=note where id=rowdata.id;
 else raise exception 'Record already processed or invalid action' using errcode='55000';end if;
 return jsonb_build_object('id',rowdata.id);
end $$;
revoke all on function app.public_finance(jsonb) from public;
grant execute on function app.public_finance(jsonb) to edusentia_worker_runtime,edusentia_runtime;
commit;
