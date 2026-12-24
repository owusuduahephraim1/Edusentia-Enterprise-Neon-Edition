-- Fresh, synthetic Neon test database only. Never run on a real school.
begin;
set local qa.synthetic='yes';
do $$begin
 if current_database()<>'edusentia_fqa_000001' or current_user<>'edusentia_owner'
 or to_regclass('public.students') is not null then raise exception 'Expected empty test school';end if;
end$$;
create role qa_school_hook nologin noinherit nocreatedb nocreaterole;
revoke all on database edusentia_fqa_000001 from public;
grant connect on database edusentia_fqa_000001 to qa_school_hook;
revoke create on schema public from public;

create schema app;
create schema auth;
create table app.tenants(id uuid,status text,code text);
create table students(id uuid,status text default 'active',deleted_at date);
create table guardian_links(student_id uuid,auth_user_id uuid);
create table finance_fee_accounts(id uuid primary key,student_id uuid,due numeric);
create table finance_fee_transactions(id uuid primary key default gen_random_uuid(),student_id uuid,entry_type text,credit_amount numeric,debit_amount numeric default 0,reversal_of_id uuid,payment_method text,payment_reference text,receipt_no text unique,transaction_date date,notes text);
create table finance_fee_allocations(transaction_id uuid references finance_fee_transactions,account_id uuid references finance_fee_accounts,amount numeric);
create view finance_fee_account_balances as select a.id,a.student_id,a.due-coalesce(sum(case when tx.debit_amount>0 then -x.amount else x.amount end),0) balance from finance_fee_accounts a left join finance_fee_allocations x on a.id=x.account_id left join finance_fee_transactions tx on tx.id=x.transaction_id group by a.id;
create function finance_generate_receipt_no() returns text language sql as $$ select gen_random_uuid()::text $$;
create function auth.uid() returns uuid language sql as $$ select current_setting('qa.uid')::uuid $$;
create function current_app_role() returns text language sql as $$ select current_setting('qa.role') $$;
create function finance_feature_enabled(text) returns boolean language sql as $$ select true $$;
-- Disposable school databases only. Never install on a real tenant.
do $$ begin
 if current_database() !~ '^edusentia_fqa_[0-9]{6}$' or current_setting('qa.synthetic',true) is distinct from 'yes'
 then raise exception 'Synthetic school required'; end if;
end $$;
create schema fee_test;
revoke all on schema fee_test from public;
create table fee_test.orders (
 ref text primary key, tenant uuid not null, payer uuid not null, destination text not null,
 amount bigint not null check(amount>0), lines jsonb not null, created timestamptz not null default now(),
 state text not null default 'pending' check(state in ('pending','posted','review','failed','expired')),
 provider_id text unique, receipts jsonb not null default '[]'
);
create table fee_test.events(ref text references fee_test.orders, at_time timestamptz default now(), event text not null);
create function fee_test.check_lines(t uuid, payer_id uuid, items jsonb) returns bigint
 language plpgsql set search_path=pg_catalog,public as $$
declare item record; n bigint:=0; avail numeric;
begin
 if not exists(select from app.tenants where id=t and status='active' and 'edusentia_'||lower(replace(code,'-','_'))=current_database())
   or jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items) not between 1 and 30
   or (select count(distinct (l->>'account')::uuid) from jsonb_array_elements(items) l)<>jsonb_array_length(items)
 then raise exception 'Invalid school or selection'; end if;
 for item in select * from jsonb_to_recordset(items) as l(student uuid,account uuid,pesewas bigint) order by student,account loop
   perform pg_advisory_xact_lock(hashtextextended('finance_student_'||item.student::text,0));
   perform 1 from public.finance_fee_accounts where id=item.account for update;
   select b.balance*100 into avail from public.finance_fee_account_balances b
     join public.students s on s.id=b.student_id and s.deleted_at is null and s.status='active'
     where b.id=item.account and b.student_id=item.student and exists(
       select from public.guardian_links g where g.auth_user_id=payer_id and g.student_id=b.student_id);
   if avail is null or item.pesewas is null or item.pesewas not between 1 and avail then
     raise exception 'Invalid child, account or balance';
   end if;
   n:=n+item.pesewas;
 end loop;
 return n;
end $$;

create function fee_test.reserve(t uuid, destination_code text, reference text, items jsonb)
 returns bigint language plpgsql security definer set search_path=pg_catalog,public as $$
declare n bigint; uid uuid:=auth.uid();
begin
 if uid is null or public.current_app_role()::text is distinct from 'parent_guardian'
   or not coalesce(public.finance_feature_enabled('finance_fees'),false)
   or not coalesce(public.finance_feature_enabled('finance_statements'),false)
 then raise insufficient_privilege; end if;
 perform 1 from fee_test.activation where tenant=t and destination=destination_code and enabled for share;
 if not found then raise insufficient_privilege;end if;
 n:=fee_test.check_lines(t,uid,items);
 update fee_test.orders set state='expired' where state='pending' and created<now()-interval '30 minutes';
 if exists(select from fee_test.orders o cross join jsonb_array_elements(o.lines) x
    join jsonb_array_elements(items) y on (x->>'account')::uuid=(y->>'account')::uuid where o.state='pending')
 then raise exception 'Payment pending for this account'; end if;
 insert into fee_test.orders(ref,tenant,payer,destination,amount,lines) values(reference,t,uid,destination_code,n,items);
 insert into fee_test.events(ref,event) values(reference,'reserved');
 return n;
end $$;

-- Called only by the Worker after independent provider verification.
create function fee_test.finalize(reference text,t uuid,dest text,value_minor bigint,provider text,method text)
 returns text language plpgsql security definer set search_path=pg_catalog,public as $$
declare o fee_test.orders%rowtype; tx uuid; item record; receipt text; issued jsonb:='[]';
begin
 select * into strict o from fee_test.orders where ref=reference for update;
 if (o.tenant,o.destination,o.amount) is distinct from (t,dest,value_minor)
   or nullif(provider,'') is null or method is null or method not in ('card','mobile_money') then raise insufficient_privilege; end if;
 if o.provider_id is not null and o.provider_id<>provider then raise insufficient_privilege; end if;
 if o.state in ('posted','review') then return o.state; end if;
 if o.state<>'pending' or o.created<now()-interval '30 minutes' then
    update fee_test.orders set state='review',provider_id=provider where ref=reference;
    insert into fee_test.events(ref,event) values(reference,'late charge'); return 'review';
 end if;
 begin
   if fee_test.check_lines(t,o.payer,o.lines)<>o.amount then raise exception 'Selection changed'; end if;
 exception when raise_exception then
   update fee_test.orders set state='review',provider_id=provider where ref=reference;
   insert into fee_test.events(ref,event) values(reference,'balance or link changed'); return 'review';
 end;
 for item in select * from jsonb_to_recordset(o.lines) as l(student uuid,account uuid,pesewas bigint) order by student,account loop
   receipt:=public.finance_generate_receipt_no();
   insert into public.finance_fee_transactions(student_id,entry_type,credit_amount,payment_method,payment_reference,receipt_no,transaction_date,notes)
   values(item.student,'payment',item.pesewas/100.0,method,reference,receipt,current_date,'TEST school fees') returning id into tx;
   insert into public.finance_fee_allocations(transaction_id,account_id,amount) values(tx,item.account,item.pesewas/100.0);
   issued:=issued||jsonb_build_array(jsonb_build_object('account',item.account,'receipt',receipt,'pesewas',item.pesewas));
 end loop;
 update fee_test.orders set state='posted',provider_id=provider,receipts=issued where ref=reference;
 insert into fee_test.events(ref,event) values(reference,'posted');
 return 'posted';
end $$;
revoke all on all functions in schema fee_test from public;
revoke all on all tables in schema fee_test from public;




-- Local opt-in is bound to the exact externally approved test destination.
create table fee_test.activation(
 tenant uuid primary key, destination text not null, enabled boolean not null,
 actor uuid not null, changed_at timestamptz not null default now()
);
create table fee_test.activation_audit(like fee_test.activation including defaults);
create function fee_test.opt_in(t uuid,dest text,on_off boolean)
 returns void language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if public.current_app_role()::text is distinct from 'system_admin' or auth.uid() is null
    or not exists(select from app.tenants where id=t and status='active' and 'edusentia_'||lower(replace(code,'-','_'))=current_database())
 then raise insufficient_privilege;end if;
 insert into fee_test.activation values(t,dest,on_off,auth.uid(),now())
 on conflict(tenant) do update set destination=excluded.destination,enabled=excluded.enabled,actor=excluded.actor,changed_at=excluded.changed_at;
 insert into fee_test.activation_audit values(t,dest,on_off,auth.uid(),now());
end $$;
revoke all on function fee_test.opt_in(uuid,text,boolean) from public;



-- Separate payout evidence from tuition. Only verified, attributable refunds
-- reopen an account. Preserve all original receipt and allocation rows.
create table fee_test.cases(
 kind text not null check(kind in ('refund','dispute','settlement')),
 external_id text not null, ref text references fee_test.orders not null,
 status text not null, amount bigint not null check(amount>0), result text not null,
 updated_at timestamptz not null default now(),primary key(kind,external_id,ref)
);
create unique index single_refund_dispute on fee_test.cases(kind,external_id) where kind<>'settlement';
create unique index single_settlement on fee_test.cases(ref) where kind='settlement';
create function fee_test.observe(reference text,t uuid,dest text,provider text,k text,eid text,stage text,n bigint)
 returns text language plpgsql security definer set search_path=pg_catalog,public as $$
declare o fee_test.orders%rowtype; prior fee_test.cases%rowtype; result_state text;
 item record; tx uuid; refund bigint; used bigint;
begin
 select * into strict o from fee_test.orders where ref=reference for update;
 if o.state<>'posted' or (o.tenant,o.destination,o.provider_id) is distinct from (t,dest,provider)
   or provider is null or eid !~ '^[1-9][0-9]*$' or n not between 1 and o.amount
   or (k='settlement' and (n<>o.amount or stage<>'matched')) then raise insufficient_privilege;end if;
 select * into prior from fee_test.cases where kind=k and external_id=eid and ref=reference for update;
 if found then
   if prior.amount<>n then raise exception 'Provider amount changed';end if;
   if prior.status=stage or prior.status in ('processed','matched','resolved','archived') then return prior.result;end if;
 end if;
 result_state:=case when k='settlement' then 'matched'
   when k='dispute' then 'review' when stage='failed' then 'failed' else 'pending' end;
 if k='refund' and stage='processed' then
   select coalesce(sum(amount),0) into used from fee_test.cases where ref=reference and kind='refund' and status='processed';
   if used+n>o.amount or (jsonb_array_length(o.lines)>1 and n<>o.amount)
     or exists(select from fee_test.cases where ref=reference and kind='dispute')
     or exists(select from public.finance_fee_transactions p join public.finance_fee_transactions r on r.reversal_of_id=p.id
               where p.payment_reference=reference and p.entry_type='payment') then
     result_state:='review';
   else
     for item in select * from jsonb_to_recordset(o.lines) as l(student uuid,account uuid,pesewas bigint) order by student,account loop
       perform pg_advisory_xact_lock(hashtextextended('finance_student_'||item.student::text,0));
       refund:=case when jsonb_array_length(o.lines)=1 then n else item.pesewas end;
       if not exists(select from public.finance_fee_transactions p join public.finance_fee_allocations a on a.transaction_id=p.id
          where p.payment_reference=reference and p.entry_type='payment' and p.student_id=item.student
          and a.account_id=item.account and a.amount*100=item.pesewas) then raise exception 'Check original allocation';end if;
       insert into public.finance_fee_transactions(student_id,entry_type,debit_amount,payment_reference,transaction_date,notes)
         values(item.student,'refund',refund/100.0,reference,current_date,'TEST verified refund '||eid) returning id into tx;
       insert into public.finance_fee_allocations(transaction_id,account_id,amount) values(tx,item.account,refund/100.0);
     end loop;
     result_state:='applied';
   end if;
 end if;
 insert into fee_test.cases(kind,external_id,ref,status,amount,result) values(k,eid,reference,stage,n,result_state)
 on conflict(kind,external_id,ref) do update set status=excluded.status,result=excluded.result,updated_at=now();
 insert into fee_test.events(ref,event) values(reference,concat_ws(' ',k,eid,stage,result_state));
 return result_state;
end $$;
revoke all on function fee_test.observe(text,uuid,text,text,text,text,text,bigint) from public;



create function fee_test.post_verified(r text,t uuid,dest text,n bigint,external_id text,channel text)
 returns text language plpgsql security definer set search_path=pg_catalog,fee_test as $$
declare result text;
begin
 if current_database()<>'edusentia_fqa_000001' or r !~ '^SFTEST-FQA-000001-[a-f0-9]{32}$'
 or external_id !~ '^[1-9][0-9]{0,15}$' or n<>100 or channel<>'mobile_money' then raise insufficient_privilege;end if;
 if not exists(select from fee_test.orders where ref=r) then return 'unregistered';end if;
 if not exists(select from fee_test.activation where tenant=t and destination=dest and enabled) then raise insufficient_privilege;end if;
 result:=fee_test.finalize(r,t,dest,n,external_id,channel);
 insert into fee_test.events(ref,event) values(r,'verified webhook '||result);
 return result;
end$$;
revoke all on function fee_test.post_verified(text,uuid,text,bigint,text,text) from public;
grant usage on schema fee_test to qa_school_hook;
grant execute on function fee_test.post_verified(text,uuid,text,bigint,text,text) to qa_school_hook;
insert into app.tenants values(gen_random_uuid(),'active','FQA-000001');
commit;
