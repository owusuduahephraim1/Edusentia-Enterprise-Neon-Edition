-- Apply inside one transaction as the school fee ledger owner, after install.sql.
do $$begin
 if not exists(select from app.tenants where id=current_setting('fees.expected_tenant')::uuid and status='active'
 and 'edusentia_'||lower(replace(code,'-','_'))=current_database())
 or current_user='edusentia_worker_runtime' or to_regclass('school_momo.order_binding') is null
 then raise exception 'Incorrect fee ledger';end if;
end $$;
create table school_momo.settlement_checks(
 ref text primary key references school_momo.orders, state text not null check(state in ('waiting','failed','review')),
 checked_at timestamptz not null default clock_timestamp()
);
revoke all on school_momo.settlement_checks from public,edusentia_worker_runtime;
grant select on school_momo.settlement_checks to edusentia_worker_runtime;
create function school_momo.record_check(t uuid,r text,s text) returns void
 language plpgsql security definer set search_path=pg_catalog as $$
begin
 perform 1 from school_momo.orders where tenant=t and ref=r and state='posted' for update;
 if not found then raise insufficient_privilege;end if;
 if exists(select from school_momo.cases where ref=r and kind='settlement') then return;end if;
 insert into school_momo.settlement_checks(ref,state) values(r,s)
 on conflict(ref) do update set state=excluded.state,checked_at=clock_timestamp()
 where school_momo.settlement_checks.checked_at<transaction_timestamp();
end $$;
revoke all on function school_momo.record_check(uuid,text,text) from public;
grant execute on function school_momo.record_check(uuid,text,text) to edusentia_worker_runtime;
create function school_momo.settlement_notice() returns trigger
 language plpgsql security definer set search_path=pg_catalog as $$
declare label text; t uuid; receipt text;
begin
 if tg_table_name='cases' then
  if new.kind<>'settlement' or new.status<>'matched' or new.result<>'matched' then return new;end if;
  label:='Settlement confirmed';
 else
  if new.state='waiting' or (tg_op='UPDATE' and old.state=new.state) then return new;end if;
  label:=case when new.state='failed' then 'Settlement failed' else 'Settlement under review' end;
 end if;
 select tenant,receipts->0->>'receipt' into strict t,receipt from school_momo.orders where ref=new.ref;
 if not public.finance_feature_enabled('notifications') then return new;end if;
 insert into public.notifications(recipient_id,title,body,category,entity_type)
 select distinct p.id,label,'School fee receipt '||coalesce(receipt,right(new.ref,8))||'. See Online payments in Accounts overview or School Payment Settings.','payment','fee_payment'
 from public.profiles p join app.tenant_memberships m on p.id=m.user_id
 where p.active and m.tenant_id=t and m.status='active' and p.role::text=m.role::text and p.role::text in ('accountant','system_admin');
 return new;
end $$;
revoke all on function school_momo.settlement_notice() from public;
create trigger settlement_matched after insert on school_momo.cases for each row
 when(new.kind='settlement') execute function school_momo.settlement_notice();
create trigger settlement_attention after insert or update on school_momo.settlement_checks for each row execute function school_momo.settlement_notice();
do $$begin
 if has_table_privilege('edusentia_worker_runtime','school_momo.settlement_checks','INSERT,UPDATE,DELETE,TRUNCATE')
 then raise exception 'Unsafe check permissions';end if;
end $$;
