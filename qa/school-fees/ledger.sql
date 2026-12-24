-- Disposable school databases only. Never install on a real tenant.
do $$ begin
 if current_database() !~ '^edusentia_fqa_[0-9]{6}$' or current_setting('qa.synthetic',true) is distinct from 'yes'
 then raise exception 'Synthetic school required'; end if;
end $$;
create schema fee_test;
revoke all on schema fee_test from public;
-- Only the independent QA control plane can insert an approval. The school
-- runtime cannot author approvals or edit their evidence and expiry.
create table fee_test.pilot_approvals(
 revision bigint generated always as identity primary key,
 tenant uuid not null, destination text not null check(destination ~ '^ACCT_[A-Za-z0-9]+$'),
 tester uuid not null, school_signer uuid not null, reviewer uuid not null,
 school_evidence uuid not null unique, provider_evidence uuid not null unique,
 approved_at timestamptz not null default clock_timestamp(), expires_at timestamptz not null,
 check(reviewer<>school_signer and reviewer<>tester and school_signer<>tester),
 check(school_evidence<>provider_evidence),
 check(expires_at>approved_at and expires_at<=approved_at+interval '24 hours')
);
create index on fee_test.pilot_approvals(tenant,revision desc);
create table fee_test.orders (
 pilot_revision bigint unique references fee_test.pilot_approvals,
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
declare n bigint; uid uuid:=auth.uid(); pilot fee_test.pilot_approvals%rowtype;
begin
 if uid is null or public.current_app_role()::text is distinct from 'parent_guardian'
   or not coalesce(public.finance_feature_enabled('finance_fees'),false)
   or not coalesce(public.finance_feature_enabled('finance_statements'),false)
 then raise insufficient_privilege; end if;
 perform pg_advisory_xact_lock(hashtextextended('wallet:'||t::text,0));
 perform 1 from fee_test.activation where tenant=t and destination=destination_code and enabled for update;
 if not found then raise insufficient_privilege;end if;
 n:=fee_test.check_lines(t,uid,items);
 select * into pilot from fee_test.pilot_approvals where tenant=t order by revision desc limit 1;
 if found and (pilot.tester<>uid or pilot.destination<>destination_code or n not between 100 and 500
    or clock_timestamp()>=pilot.expires_at or exists(select from fee_test.orders where pilot_revision=pilot.revision))
 then raise insufficient_privilege; end if;
 update fee_test.orders set state='expired' where state='pending' and created<now()-interval '30 minutes';
 if exists(select from fee_test.orders o cross join jsonb_array_elements(o.lines) x
    join jsonb_array_elements(items) y on (x->>'account')::uuid=(y->>'account')::uuid where o.state='pending')
 then raise exception 'Payment pending for this account'; end if;
 insert into fee_test.orders(ref,tenant,payer,destination,amount,lines,pilot_revision) values(reference,t,uid,destination_code,n,items,pilot.revision);
 insert into fee_test.events(ref,event) values(reference,'reserved');
 return n;
end $$;

-- Called only by the Worker after independent provider verification.
create function fee_test.finalize(reference text,t uuid,dest text,value_minor bigint,provider text,method text)
 returns text language plpgsql security definer set search_path=pg_catalog,public as $$
declare o fee_test.orders%rowtype; tx uuid; item record; receipt text; issued jsonb:='[]';
begin
 perform pg_advisory_xact_lock(hashtextextended('wallet:'||t::text,0));
 select * into strict o from fee_test.orders where ref=reference for update;
 if (o.tenant,o.destination,o.amount) is distinct from (t,dest,value_minor)
   or nullif(provider,'') is null or method is null or method<>'mobile_money' then raise insufficient_privilege; end if;
 if o.provider_id is not null and o.provider_id<>provider then raise insufficient_privilege; end if;
 if o.state in ('posted','review') then return o.state; end if;
 if o.state<>'pending' or o.created<clock_timestamp()-interval '30 minutes'
    or exists(select from fee_test.pilot_approvals where tenant=t and
       (revision>coalesce(o.pilot_revision,0) or (revision=o.pilot_revision and expires_at<=clock_timestamp())))
    or (o.pilot_revision is not null and not exists(select from fee_test.activation where tenant=t and destination=dest and enabled))
 then
    update fee_test.orders set state='review',provider_id=provider where ref=reference;
    insert into fee_test.events(ref,event) values(reference,'late or suspended charge'); return 'review';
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
grant usage on schema fee_test to edusentia_worker_runtime;
grant execute on function fee_test.reserve(uuid,text,text,jsonb),fee_test.finalize(text,uuid,text,bigint,text,text) to edusentia_worker_runtime;
grant select on fee_test.orders to edusentia_worker_runtime;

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
 perform pg_advisory_xact_lock(hashtextextended('wallet:'||t::text,0));
 if on_off and exists(select from (select * from fee_test.pilot_approvals where tenant=t order by revision desc limit 1) p
   where p.destination<>dest or p.expires_at<=clock_timestamp() or p.reviewer=auth.uid() or p.school_signer<>auth.uid()
   or exists(select from fee_test.orders where pilot_revision=p.revision)) then raise insufficient_privilege;end if;
 insert into fee_test.activation values(t,dest,on_off,auth.uid(),clock_timestamp())
 on conflict(tenant) do update set destination=excluded.destination,enabled=excluded.enabled,actor=excluded.actor,changed_at=excluded.changed_at;
 insert into fee_test.activation_audit values(t,dest,on_off,auth.uid(),now());
end $$;
revoke all on function fee_test.opt_in(uuid,text,boolean) from public;
grant execute on function fee_test.opt_in(uuid,text,boolean) to edusentia_worker_runtime;
grant select on fee_test.activation to edusentia_worker_runtime;

-- Approval changes close the previous checkout window. No reassignment of funds.
create function fee_test.pause_for_pilot() returns trigger language plpgsql set search_path=pg_catalog,public as $$
begin
 perform pg_advisory_xact_lock(hashtextextended('wallet:'||new.tenant::text,0));
 if new.approved_at>clock_timestamp() or new.expires_at<=clock_timestamp()
   or not exists(select from app.tenants where id=new.tenant and status='active'
    and 'edusentia_'||lower(replace(code,'-','_'))=current_database())
 then raise insufficient_privilege;end if;
 update fee_test.activation set enabled=false,actor=new.reviewer,changed_at=clock_timestamp() where tenant=new.tenant;
 insert into fee_test.activation_audit select * from fee_test.activation where tenant=new.tenant;
 return new;
end $$;
create trigger pause_wallet before insert on fee_test.pilot_approvals for each row execute function fee_test.pause_for_pilot();
revoke all on function fee_test.pause_for_pilot() from public;
create view fee_test.pilot_status as
 select p.tenant,p.destination,p.tester,p.expires_at,p.revision,
   (p.approved_at<=clock_timestamp() and p.expires_at>clock_timestamp()
    and not exists(select from fee_test.orders o where o.pilot_revision=p.revision)) as available
 from (select distinct on(tenant) * from fee_test.pilot_approvals order by tenant,revision desc) p;
grant select on fee_test.pilot_status to edusentia_worker_runtime;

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
grant execute on function fee_test.observe(text,uuid,text,text,text,text,text,bigint) to edusentia_worker_runtime;
grant select on fee_test.cases to edusentia_worker_runtime;
