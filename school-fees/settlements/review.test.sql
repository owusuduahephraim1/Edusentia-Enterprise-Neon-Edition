-- Scratch PostgreSQL only. Never use a connection to a tenant.
begin;
do $$begin if current_database()<>'edusentia_qa_000001' then raise exception 'expected QA';end if;end $$;
create role edusentia_worker_runtime;
create schema school_momo;
create schema app;
create schema auth;
set local fees.expected_tenant='00000000-0000-4000-8000-000000000001';
set local test.person='00000000-0000-4000-8000-000000000002';
set local test.job='system_admin';
create function auth.uid() returns uuid language sql as $$select current_setting('test.person')::uuid$$;
create function public.current_app_role() returns text language sql as $$select current_setting('test.job')$$;
create table app.tenants as select current_setting('fees.expected_tenant')::uuid id,'QA-000001' code,'active' status;
create table school_momo.orders(ref text primary key,tenant uuid,state text,amount bigint,provider_id text,destination text);
insert into school_momo.orders select 'demo',id,'posted',100,'73','wallet' from app.tenants;
create view school_momo.order_binding as select * from school_momo.orders;
create table school_momo.cases(ref text,kind text,external_id text);
create table school_momo.settlement_checks(ref text);
create function school_momo.institution_team(uuid,uuid,uuid) returns boolean language sql as $$select $2<>$3$$;
create function school_momo.observe(text,uuid,text,text,text,text,text,bigint) returns text language sql as $$
 insert into school_momo.cases values($1,$5,$6);select 'matched'::text$$;
\ir review.sql
do $$
declare t uuid:=current_setting('fees.expected_tenant'); k uuid; h text:=repeat('a',64);
begin
 perform school_momo.review_payout(t,'demo','submit',null,'91','73','wallet',98,h);
 select id into strict k from school_momo.payout_reviews;
 begin
  perform school_momo.review_payout(t,'demo','submit',null,'91','73','wallet',98,h);
  raise exception 'duplicate accepted';
 exception when insufficient_privilege then null;end;
 perform set_config('test.job','accountant',true);
 begin
  perform school_momo.review_payout(t,'demo','approve',k,'91','73','wallet',98,h);
  raise exception 'self approval';
 exception when insufficient_privilege then null;end;
 perform set_config('test.person','00000000-0000-4000-8000-000000000003',true);
 begin
  perform school_momo.review_payout(t,'demo','approve',k,'91','73','wallet',98,repeat('b',64));
  raise exception 'wrong receipt';
 exception when insufficient_privilege then null;end;
 update school_momo.payout_reviews set submitted=now()-interval '49 hours';
 begin
  perform school_momo.review_payout(t,'demo','approve',k,'91','73','wallet',98,h);
  raise exception 'expired';
 exception when insufficient_privilege then null;end;
 if exists(select from school_momo.cases) then raise exception 'premature match';end if;
 update school_momo.payout_reviews set submitted=now();
 perform school_momo.review_payout(t,'demo','approve',k,'91','73','wallet',98,h);
 if (select count(*) from school_momo.cases)<>1 or not exists(select from school_momo.payout_reviews where decision='approved' and signer<>reviewer)
 then raise exception 'approval missing';end if;
end $$;
rollback;
