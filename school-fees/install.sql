-- Staged tenant migration. Run inside a transaction after reviewing the target.
-- Fail before DDL if the operator cannot validate the target or the ledger.
-- Zero-row queries check column names and SELECT rights without reading pupils.
do $preflight$
declare
  target uuid:=current_setting('fees.expected_tenant')::uuid;
  required regprocedure;
begin
 if not pg_try_advisory_xact_lock(hashtextextended('school-momo-install:'||current_database(),0)) then
   raise exception 'School payment installation already running';
 end if;
 if not exists(select from app.tenants where id=target and status='active'
     and 'edusentia_'||lower(replace(code,'-','_'))=current_database())
    or (select count(*) from app.tenants where status='active')<>1
 then raise exception 'Wrong school'; end if;
 if current_user='edusentia_worker_runtime' or to_regrole('edusentia_worker_runtime') is null
   or not has_table_privilege('public.finance_fee_accounts','UPDATE')
   or not has_table_privilege('public.finance_fee_transactions','INSERT')
   or not has_table_privilege('public.finance_fee_allocations','INSERT')
   or not has_table_privilege('public.notifications','INSERT')
 then raise exception 'School payment installer permissions incomplete'; end if;
 perform tenant_id,user_id,role,status from app.tenant_memberships where false;
 perform id,active,role from public.profiles where false;
 perform id,status,deleted_at from public.students where false;
 perform student_id,auth_user_id from public.guardian_links where false;
 perform id from public.finance_fee_accounts where false;
 perform id,student_id,balance from public.finance_fee_account_balances where false;
 perform id,student_id,entry_type,credit_amount,debit_amount,payment_reference,
   receipt_no,transaction_date,payment_method,reversal_of_id,notes from public.finance_fee_transactions where false;
 perform transaction_id,account_id,amount from public.finance_fee_allocations where false;
 perform recipient_id,title,body,category,entity_type from public.notifications where false;
 foreach required in array array['auth.uid()'::regprocedure,'public.current_app_role()'::regprocedure,
   'public.finance_feature_enabled(text)'::regprocedure,'public.finance_generate_receipt_no()'::regprocedure,
   'public.finance_student_hold_status(uuid)'::regprocedure,
   coalesce(to_regprocedure('public.family_enqueue(uuid,text,text,uuid,text)'),
     to_regprocedure('public.family_enqueue(uuid,text,text,uuid,text,timestamp with time zone)'))]
 loop
   if required is null or not has_function_privilege(required,'EXECUTE')
      or (select pronargs-pronargdefaults>5 from pg_proc where oid=required)
   then raise exception 'Missing or inaccessible payment dependency'; end if;
 end loop;
end $preflight$;
-- Only a reviewed, empty, database-owner-provisioned namespace may be reused.
do $namespace$
declare ns oid:=to_regnamespace('school_momo');
begin
 if ns is null then
   if not has_database_privilege(current_database(),'CREATE') then
     raise exception 'Database owner must provision the isolated school_momo namespace first';
   end if;
   create schema school_momo;
   revoke all on schema school_momo from public;
   grant usage on schema school_momo to edusentia_worker_runtime;
 elsif current_user<>'edusentia_runtime'
   or not exists(select from pg_namespace n join pg_database d on d.datdba=n.nspowner
     where d.datname=current_database() and n.oid=ns)
   or not has_schema_privilege(ns,'CREATE') or not has_schema_privilege(ns,'USAGE')
   or not has_schema_privilege('edusentia_worker_runtime',ns,'USAGE')
   or has_schema_privilege('edusentia_worker_runtime',ns,'CREATE')
   or exists(select from pg_namespace n, lateral aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) a
      where n.oid=ns and a.grantee not in (n.nspowner,current_user::regrole::oid,'edusentia_worker_runtime'::regrole::oid))
   or exists(select from pg_depend where refclassid='pg_namespace'::regclass and refobjid=ns)
 then raise exception 'Existing school payment schema requires review'; end if;
end $namespace$;
-- Only the independent operator can insert an approval. The school
-- runtime cannot author approvals or edit their evidence and expiry.
create table school_momo.approvals(
 revision bigint generated always as identity primary key,
 tenant uuid not null, destination text not null check(destination ~ '^ACCT_[A-Za-z0-9]+$'),
 wallet_digest text not null check(wallet_digest ~ '^[a-f0-9]{64}$'),
 personal_pilot boolean not null default false,
 tester uuid, school_signer uuid not null, reviewer uuid not null,
 school_evidence uuid not null unique, provider_evidence uuid not null unique,
 approved_at timestamptz not null default clock_timestamp(), expires_at timestamptz,
 check(reviewer<>school_signer and reviewer<>tester and school_signer<>tester),
 check(school_evidence<>provider_evidence),
 check(not personal_pilot or tester is not null),
 check((tester is null and expires_at is null) or
   (tester is not null and expires_at is not null and expires_at>approved_at and expires_at<=approved_at+interval '24 hours')),
 unique(destination)
);
create table school_momo.pilot_reviews(
 revision bigint primary key references school_momo.approvals,
 reviewer uuid not null, reviewed_at timestamptz not null default clock_timestamp()
);
create function school_momo.team_valid(p school_momo.approvals) returns boolean
 language sql stable set search_path=pg_catalog as $$
 select not exists(
   select from (values (p.tester,'parent_guardian'),(p.reviewer,'accountant'),(p.school_signer,'system_admin')) required(person,job)
   where not exists(select from app.tenant_memberships m join public.profiles f on f.id=m.user_id
    where m.tenant_id=p.tenant and m.user_id=required.person and m.status='active'
      and f.active and m.role::text=required.job and f.role::text=required.job)
 ) and exists(select from public.guardian_links g join public.students s on s.id=g.student_id
    where g.auth_user_id=p.tester and s.status='active' and s.deleted_at is null)
$$;
create function school_momo.review_valid(p school_momo.approvals) returns boolean
 language sql stable set search_path=pg_catalog as $$
 select not p.personal_pilot or (school_momo.team_valid(p) and
   exists(select from school_momo.pilot_reviews r where r.revision=p.revision and r.reviewer=p.reviewer))
$$;
create index on school_momo.approvals(tenant,revision desc);
create table school_momo.orders (
 approval_id bigint not null references school_momo.approvals,
 ref text primary key, tenant uuid not null, payer uuid not null, destination text not null,
 amount bigint not null check(amount>0), lines jsonb not null, created timestamptz not null default now(),
 state text not null default 'pending' check(state in ('pending','posted','review','failed','expired')),
 provider_id text unique, receipts jsonb not null default '[]'
);
-- In-app payment inbox. The worker restricts delivery by tenant, payer and MFA role.
create table school_momo.notices(
 ref text references school_momo.orders, event text not null, audience text check(audience in ('payer','finance')),
 at_time timestamptz not null default clock_timestamp(),primary key(ref,event,audience)
);
create index orders_history on school_momo.orders(tenant,created desc,ref desc);
create index payer_history on school_momo.orders(tenant,payer,created desc,ref desc);
create index pending_orders on school_momo.orders(tenant,created) where state='pending';
create table school_momo.events(ref text references school_momo.orders, at_time timestamptz default now(), event text not null);
create function school_momo.notify() returns trigger language plpgsql set search_path=pg_catalog as $$
begin
 if new.event<>'reserved' then
  insert into school_momo.notices(ref,event,audience) values(new.ref,new.event,'finance') on conflict do nothing;
  if new.event='posted' or new.event like 'refund %' then
   insert into school_momo.notices(ref,event,audience) values(new.ref,new.event,'payer') on conflict do nothing;
  end if;
 end if;
 return new;
end $$;
create trigger notify after insert on school_momo.events for each row execute function school_momo.notify();
create function school_momo.check_lines(t uuid, payer_id uuid, items jsonb) returns bigint
 language plpgsql set search_path=pg_catalog,public as $$
declare item record; n bigint:=0; avail numeric;
begin
 if not exists(select from app.tenant_memberships where tenant_id=t and user_id=payer_id and role='parent_guardian' and status='active')
   or not exists(select from app.tenants where id=t and status='active' and 'edusentia_'||lower(replace(code,'-','_'))=current_database())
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

create function school_momo.reserve(t uuid, destination_code text, reference text, items jsonb)
 returns bigint language plpgsql security definer set search_path=pg_catalog,public as $$
declare n bigint; uid uuid:=auth.uid(); pilot school_momo.approvals%rowtype;
begin
 if uid is null or public.current_app_role()::text is distinct from 'parent_guardian'
   or not coalesce(public.finance_feature_enabled('finance_fees'),false)
   or not coalesce(public.finance_feature_enabled('finance_statements'),false)
 then raise insufficient_privilege; end if;
 perform pg_advisory_xact_lock(hashtextextended('wallet:'||t::text,0));
 perform 1 from school_momo.activation where tenant=t and destination=destination_code and enabled for update;
 if not found then raise insufficient_privilege;end if;
 n:=school_momo.check_lines(t,uid,items);
 select * into pilot from school_momo.approvals where tenant=t order by revision desc limit 1;
 if not found or not school_momo.review_valid(pilot) or pilot.destination<>destination_code or (pilot.tester is not null and
    (pilot.tester<>uid or n not between 100 and 500
    or clock_timestamp()>=pilot.expires_at or exists(select from school_momo.orders where approval_id=pilot.revision)))
 then raise insufficient_privilege; end if;
 update school_momo.orders set state='expired' where tenant=t and state='pending' and created<now()-interval '30 minutes';
 if exists(select from school_momo.orders o cross join jsonb_array_elements(o.lines) x
    join jsonb_array_elements(items) y on (x->>'account')::uuid=(y->>'account')::uuid where o.state='pending')
 then raise exception 'Payment pending for this account'; end if;
 insert into school_momo.orders(ref,tenant,payer,destination,amount,lines,approval_id) values(reference,t,uid,destination_code,n,items,pilot.revision);
 insert into school_momo.events(ref,event) values(reference,'reserved');
 return n;
end $$;

-- Called only by the Worker after independent provider verification.
create function school_momo.finalize(reference text,t uuid,dest text,value_minor bigint,provider text,method text)
 returns text language plpgsql security definer set search_path=pg_catalog,public as $$
declare o school_momo.orders%rowtype; tx uuid; item record; receipt text; issued jsonb:='[]';
begin
 perform pg_advisory_xact_lock(hashtextextended('wallet:'||t::text,0));
 select * into strict o from school_momo.orders where ref=reference for update;
 if (o.tenant,o.destination,o.amount) is distinct from (t,dest,value_minor)
   or nullif(provider,'') is null or method is null or method<>'mobile_money' then raise insufficient_privilege; end if;
 if o.provider_id is not null and o.provider_id<>provider then raise insufficient_privilege; end if;
 if o.state in ('posted','review') then return o.state; end if;
 -- The provider has no browser session. Scope trigger lookups to the locked
 -- order without adopting a guardian or administrator identity.
 perform set_config('app.tenant_id',o.tenant::text,true);
 if not coalesce(public.finance_feature_enabled('finance_fees'),false) or o.state<>'pending' or o.created<clock_timestamp()-interval '30 minutes'
    or exists(select from school_momo.approvals where tenant=t and
       (revision>coalesce(o.approval_id,0) or (revision=o.approval_id and expires_at<=clock_timestamp())))
    or exists(select from school_momo.approvals p where p.revision=o.approval_id and not school_momo.review_valid(p))
    or (o.approval_id is not null and not exists(select from school_momo.activation where tenant=t and destination=dest and enabled))
 then
    update school_momo.orders set state='review',provider_id=provider where ref=reference;
    insert into school_momo.events(ref,event) values(reference,'late or suspended charge'); return 'review';
 end if;
 begin
   if school_momo.check_lines(t,o.payer,o.lines)<>o.amount then raise exception 'Selection changed'; end if;
 exception when raise_exception then
   update school_momo.orders set state='review',provider_id=provider where ref=reference;
   insert into school_momo.events(ref,event) values(reference,'balance or link changed'); return 'review';
 end;
 for item in select * from jsonb_to_recordset(o.lines) as l(student uuid,account uuid,pesewas bigint) order by student,account loop
   receipt:=public.finance_generate_receipt_no();
   insert into public.finance_fee_transactions(student_id,entry_type,credit_amount,payment_method,payment_reference,receipt_no,transaction_date,notes)
   values(item.student,'payment',item.pesewas/100.0,method,reference,receipt,current_date,'Online school fees') returning id into tx;
   insert into public.finance_fee_allocations(transaction_id,account_id,amount) values(tx,item.account,item.pesewas/100.0);
   -- The normal family_event trigger skips anonymous callback transactions.
   if auth.uid() is null then
    perform public.family_enqueue(item.student,'payment','A fee payment was recorded. Check your statement for details.',tx,'received');
   end if;
   -- Re-evaluate using the existing policy. Never update manual holds.
   perform public.finance_student_hold_status(item.student);
   issued:=issued||jsonb_build_array(jsonb_build_object('account',item.account,'receipt',receipt,'pesewas',item.pesewas));
 end loop;
 update school_momo.orders set state='posted',provider_id=provider,receipts=issued where ref=reference;
 if public.finance_feature_enabled('notifications') then
   insert into public.notifications(recipient_id,title,body,category,entity_type)
   select distinct p.id,'MoMo payment received','A school fee payment was posted. Open Accounts Overview to reconcile it.','payment','fee_payment'
   from public.profiles p join app.tenant_memberships m on p.id=m.user_id
   where p.active and p.role::text='accountant' and m.tenant_id=o.tenant and m.status='active' and m.role='accountant';
 end if;
 insert into school_momo.events(ref,event) values(reference,'posted');
 return 'posted';
end $$;
create function school_momo.confirm_review(t uuid,target_revision bigint) returns void
 language plpgsql security definer set search_path=pg_catalog as $$
declare p school_momo.approvals%rowtype;
begin
 perform pg_advisory_xact_lock(hashtextextended('wallet:'||t::text,0));
 select * into p from school_momo.approvals where tenant=t order by revision desc limit 1;
 if not found or p.revision is distinct from target_revision or not p.personal_pilot
    or p.reviewer is distinct from auth.uid() or public.current_app_role()::text is distinct from 'accountant'
    or p.expires_at<=clock_timestamp() or not school_momo.team_valid(p)
    or not exists(select from app.tenants where id=t and status='active')
    or exists(select from school_momo.orders where approval_id=p.revision)
 then raise insufficient_privilege;end if;
 insert into school_momo.pilot_reviews(revision,reviewer) values(p.revision,auth.uid()) on conflict do nothing;
end $$;
revoke all on all functions in schema school_momo from public;
revoke all on all tables in schema school_momo from public;
grant execute on function school_momo.confirm_review(uuid,bigint) to edusentia_worker_runtime;
grant execute on function school_momo.reserve(uuid,text,text,jsonb),school_momo.finalize(text,uuid,text,bigint,text,text) to edusentia_worker_runtime;
grant select on school_momo.notices,school_momo.orders to edusentia_worker_runtime;

-- Local opt-in is bound to the exact externally approved destination.
create table school_momo.activation(
 tenant uuid primary key, destination text not null, enabled boolean not null,
 actor uuid not null, changed_at timestamptz not null default now()
);
create table school_momo.activation_audit(like school_momo.activation including defaults);
create function school_momo.opt_in(t uuid,dest text,on_off boolean)
 returns void language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if public.current_app_role()::text is distinct from 'system_admin' or auth.uid() is null
    or not exists(select from app.tenants where id=t and status='active' and 'edusentia_'||lower(replace(code,'-','_'))=current_database())
 then raise insufficient_privilege;end if;
 perform pg_advisory_xact_lock(hashtextextended('wallet:'||t::text,0));
 if on_off and not exists(select from (select * from school_momo.approvals where tenant=t order by revision desc limit 1) p
   where p.destination=dest and school_momo.review_valid(p::school_momo.approvals) and p.school_signer=auth.uid() and (p.tester is null
   or (p.expires_at>clock_timestamp() and not exists(select from school_momo.orders where approval_id=p.revision))))
   then raise insufficient_privilege;end if;
 insert into school_momo.activation values(t,dest,on_off,auth.uid(),clock_timestamp())
 on conflict(tenant) do update set destination=excluded.destination,enabled=excluded.enabled,actor=excluded.actor,changed_at=excluded.changed_at;
 if not on_off then update school_momo.orders set state='expired' where tenant=t and state='pending';end if;
 insert into school_momo.activation_audit values(t,dest,on_off,auth.uid(),now());
end $$;
revoke all on function school_momo.opt_in(uuid,text,boolean) from public;
grant execute on function school_momo.opt_in(uuid,text,boolean) to edusentia_worker_runtime;
grant select on school_momo.activation to edusentia_worker_runtime;

-- Approval changes close the previous checkout window. No reassignment of funds.
create function school_momo.pause_for_pilot() returns trigger language plpgsql set search_path=pg_catalog,public as $$
begin
 perform pg_advisory_xact_lock(hashtextextended('wallet:'||new.tenant::text,0));
 if (new.personal_pilot and new.tester is not null and not school_momo.team_valid(new::school_momo.approvals))
   or exists(select from school_momo.approvals where tenant=new.tenant and revision>=new.revision) or new.approved_at>clock_timestamp() or new.expires_at<=clock_timestamp()
   or not exists(select from app.tenants where id=new.tenant and status='active'
    and 'edusentia_'||lower(replace(code,'-','_'))=current_database())
 then raise insufficient_privilege;end if;
 update school_momo.activation set enabled=false,actor=new.reviewer,changed_at=clock_timestamp() where tenant=new.tenant;
 update school_momo.orders set state='expired' where tenant=new.tenant and state='pending';
 insert into school_momo.activation_audit select * from school_momo.activation where tenant=new.tenant;
 return new;
end $$;
create trigger pause_wallet before insert on school_momo.approvals for each row execute function school_momo.pause_for_pilot();
revoke all on function school_momo.pause_for_pilot() from public;
create view school_momo.destination_status as
 select p.tenant,p.destination,p.wallet_digest,p.personal_pilot,p.tester,p.expires_at,p.revision,p.reviewer,
   exists(select from school_momo.pilot_reviews r where r.revision=p.revision and r.reviewer=p.reviewer) as reviewed,
   (p.tester is null or p.expires_at>clock_timestamp()
    and not exists(select from school_momo.orders o where o.approval_id=p.revision)) as available
 from (select distinct on(tenant) * from school_momo.approvals order by tenant,revision desc) p;
grant select on school_momo.destination_status to edusentia_worker_runtime;

-- Verify callbacks against the original approval, including after rotation.
-- Never grant the runtime access to the underlying evidence.
create view school_momo.order_binding as
 select o.ref,o.tenant,p.wallet_digest,p.personal_pilot
 from school_momo.orders o join school_momo.approvals p
 on p.revision=o.approval_id and p.tenant=o.tenant and p.destination=o.destination
 and (p.tester is null or p.tester=o.payer);
grant select on school_momo.order_binding to edusentia_worker_runtime;

-- Separate payout evidence from tuition. Only verified, attributable refunds
-- reopen an account. Preserve all original receipt and allocation rows.
create function school_momo.fail(reference text,t uuid,dest text) returns text language plpgsql security definer set search_path=pg_catalog as $$
declare result text;
begin
 update school_momo.orders set state='failed' where tenant=t and ref=reference and destination=dest and state='pending' returning state into result;
 if found then insert into school_momo.events(ref,event) values(reference,'failed');
 else select state into strict result from school_momo.orders where tenant=t and ref=reference and destination=dest;end if;
 return result;
end $$;
revoke all on function school_momo.fail(text,uuid,text) from public;
grant execute on function school_momo.fail(text,uuid,text) to edusentia_worker_runtime;
create table school_momo.cases(
 kind text not null check(kind in ('refund','dispute','settlement')),
 external_id text not null, ref text references school_momo.orders not null,
 status text not null, amount bigint not null check(amount>0), result text not null,
 updated_at timestamptz not null default now(),primary key(kind,external_id,ref)
);
create unique index single_refund_dispute on school_momo.cases(kind,external_id) where kind<>'settlement';
create unique index single_settlement on school_momo.cases(ref) where kind='settlement';
create function school_momo.observe(reference text,t uuid,dest text,provider text,k text,eid text,stage text,n bigint)
 returns text language plpgsql security definer set search_path=pg_catalog,public as $$
declare o school_momo.orders%rowtype; prior school_momo.cases%rowtype; result_state text;
 item record; tx uuid; original_payment uuid; refund bigint; used bigint;
begin
 select * into strict o from school_momo.orders where ref=reference for update;
 if o.state<>'posted' or (o.tenant,o.destination,o.provider_id) is distinct from (t,dest,provider)
   or provider is null or eid !~ '^[1-9][0-9]*$' or n not between 1 and o.amount
   or (k='settlement' and (n<>o.amount or stage<>'matched')) then raise insufficient_privilege;end if;
 select * into prior from school_momo.cases where kind=k and external_id=eid and ref=reference for update;
 if found then
   if prior.amount<>n then raise exception 'Provider amount changed';end if;
   if prior.status=stage or prior.status in ('processed','matched','resolved','archived') then return prior.result;end if;
 end if;
 result_state:=case when k='settlement' then 'matched'
   when k='dispute' then 'review' when stage='failed' then 'failed' else 'pending' end;
 if k='refund' and stage='processed' then
   select coalesce(sum(amount),0) into used from school_momo.cases where ref=reference and kind='refund' and status='processed';
   if used+n>o.amount or (jsonb_array_length(o.lines)>1 and n<>o.amount)
     or exists(select from school_momo.cases where ref=reference and kind='dispute')
     or exists(select from public.finance_fee_transactions p join public.finance_fee_transactions r on r.reversal_of_id=p.id
               where p.payment_reference=reference and p.entry_type='payment') then
     result_state:='review';
   else
     for item in select * from jsonb_to_recordset(o.lines) as l(student uuid,account uuid,pesewas bigint) order by student,account loop
       perform pg_advisory_xact_lock(hashtextextended('finance_student_'||item.student::text,0));
       refund:=case when jsonb_array_length(o.lines)=1 then n else item.pesewas end;
       select p.id into strict original_payment from public.finance_fee_transactions p join public.finance_fee_allocations a on a.transaction_id=p.id
          where p.payment_reference=reference and p.entry_type='payment' and p.student_id=item.student
          and a.account_id=item.account and a.amount*100=item.pesewas and p.credit_amount*100=item.pesewas;
       -- Full refunds must invalidate the original receipt and reduce amount_paid.
       if used=0 and refund=item.pesewas then
        insert into public.finance_fee_transactions(student_id,entry_type,debit_amount,payment_reference,transaction_date,notes,reversal_of_id)
         values(item.student,'payment_reversal',refund/100.0,reference,current_date,'Verified refund '||eid,original_payment) returning id into tx;
       else
        insert into public.finance_fee_transactions(student_id,entry_type,debit_amount,payment_reference,transaction_date,notes)
         values(item.student,'refund',refund/100.0,reference,current_date,'Verified refund '||eid) returning id into tx;
       end if;
       insert into public.finance_fee_allocations(transaction_id,account_id,amount) values(tx,item.account,refund/100.0);
       perform public.finance_student_hold_status(item.student);
     end loop;
     result_state:='applied';
   end if;
 end if;
 insert into school_momo.cases(kind,external_id,ref,status,amount,result) values(k,eid,reference,stage,n,result_state)
 on conflict(kind,external_id,ref) do update set status=excluded.status,result=excluded.result,updated_at=now();
 insert into school_momo.events(ref,event) values(reference,concat_ws(' ',k,eid,stage,result_state));
 return result_state;
end $$;
revoke all on function school_momo.observe(text,uuid,text,text,text,text,text,bigint) from public;
grant execute on function school_momo.observe(text,uuid,text,text,text,text,text,bigint) to edusentia_worker_runtime;
grant select on school_momo.cases to edusentia_worker_runtime;


-- Read-only projection over an already authorised RPC result. Partial refunds
-- are debits, so the legacy view gets balance right but still reports gross paid.
-- A one-step full reversal is already included in paid and must not be deducted twice.
create index applied_school_refunds on school_momo.cases(ref)
 where kind='refund' and status='processed' and result='applied';
create function school_momo.net_report(t uuid, body jsonb)
 returns jsonb language plpgsql stable strict security invoker set search_path=pg_catalog as $$
declare
 section text; entries jsonb; reductions jsonb; changed numeric; total numeric; debits numeric;
begin
 if jsonb_typeof(body->'children')='array' then
   return jsonb_set(body,'{children}',coalesce((
     select jsonb_agg(case when jsonb_typeof(child->'statement')='object'
       then jsonb_set(child,'{statement}',school_momo.net_report(t,child->'statement'))
       else child end order by pos)
     from jsonb_array_elements(body->'children') with ordinality x(child,pos)
   ),'[]'::jsonb));
 end if;
 section:=case when body?'statements' then 'statements' else 'accounts' end;
 if jsonb_typeof(body->section) is distinct from 'array' then return body; end if;
 -- Only a single-child, single-account order can have an applied partial refund.
 -- The original receipt uniquely identifies a child even on sibling orders.
 select jsonb_object_agg(receipt,jsonb_build_object('account',account,'ref',ref,'amount',amount,'debit',debit))
 into reductions from (
   select o.ref,r->>'account' account,r->>'receipt' receipt,
     sum(case when c.amount=o.amount then 0 else c.amount end)/100.0 amount,
     sum(case when c.amount=o.amount then (r->>'pesewas')::bigint else c.amount end)/100.0 debit
   from school_momo.cases c join school_momo.orders o on o.ref=c.ref
   cross join lateral jsonb_array_elements(o.receipts) r
   where o.tenant=t and o.state='posted'
     and c.kind='refund' and c.status='processed' and c.result='applied'
     and exists(select from jsonb_array_elements(body->section) a
       where coalesce(a->>'account_id',a->>'id')=r->>'account')
   group by o.ref,r
 ) applied;
 if reductions is null then return body; end if;
 if jsonb_typeof(body->'payments')='array' then
   select jsonb_agg(case when adj->>'ref'=p->>'reference' and (adj->>'amount')::numeric>0 and p->>'reversed'='false'
     then p||jsonb_build_object('gross_amount',p->'amount','refunded',adj->'amount',
       'amount',(p->>'amount')::numeric-(adj->>'amount')::numeric,
       'reversed',(p->>'amount')::numeric=(adj->>'amount')::numeric)
     else p end order by pos) into entries
   from jsonb_array_elements(body->'payments') with ordinality x(p,pos)
   cross join lateral (select reductions->(p->>'receipt_no') adj) m;
   body:=jsonb_set(body,'{payments}',coalesce(entries,'[]'::jsonb));
 end if;
 with offsets as (
   select value->>'account' account,sum((value->>'amount')::numeric) refund,sum((value->>'debit')::numeric) debit from jsonb_each(reductions) group by 1
 ), projected as (
   select a,pos,refund,debit,(a->>'paid')::numeric-refund net
   from jsonb_array_elements(body->section) with ordinality x(a,pos)
   left join offsets on account=coalesce(a->>'account_id',a->>'id')
 )
 select jsonb_agg(case when refund is null then a else a||jsonb_build_object('paid',net,
    'status',case when net=0 and (a->>'balance')::numeric>0 then 'unpaid' else a->>'status' end) end order by pos),
    sum(refund),sum(debit),count(*) filter(where net=0 and (a->>'balance')::numeric>0 and a->>'status'='partial_paid')
 into entries,total,debits,changed from projected;
 body:=jsonb_set(body,array[section],entries);
 if section='statements' and body?'metrics' then
   body:=jsonb_set(body,'{metrics}',(body->'metrics')||jsonb_build_object(
     'collected',(body#>>'{metrics,collected}')::numeric-total,
     'expected',(body#>>'{metrics,expected}')::numeric-debits,
     'partial_paid',(body#>>'{metrics,partial_paid}')::numeric-changed,
     'unpaid',(body#>>'{metrics,unpaid}')::numeric+changed));
 end if;
 return body;
end $$;
revoke all on function school_momo.net_report(uuid,jsonb) from public;
grant execute on function school_momo.net_report(uuid,jsonb) to edusentia_worker_runtime;

-- Refuse inherited write grants or an active route on a fresh installation.
do $postflight$
begin
 if exists(select from school_momo.approvals) or exists(select from school_momo.activation)
   or exists(select from school_momo.orders)
   or has_schema_privilege('edusentia_worker_runtime','school_momo','CREATE')
   or has_table_privilege('edusentia_worker_runtime','school_momo.approvals','SELECT')
   or exists(select from pg_class c where c.relnamespace='school_momo'::regnamespace
     and relkind in ('r','v') and has_table_privilege('edusentia_worker_runtime',c.oid,'INSERT,UPDATE,DELETE,TRUNCATE'))
 then raise exception 'Unsafe school payment installation'; end if;
end $postflight$;
