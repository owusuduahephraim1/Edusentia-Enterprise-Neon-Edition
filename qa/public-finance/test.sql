create role edusentia_worker_runtime;
create role edusentia_runtime;
create schema platform;
create schema app;
create schema finance;
create table platform.school_registrations(id uuid primary key, status text, tenant_id uuid, requested_ownership text);
create table app.tenants(id uuid primary key,institution_type text);
create table finance.invoices(id int);
create table public.finance_hold_overrides(id int);
-- Minimal function contract for the unit test. The authenticated suite runs the real finance access function.
create function public.finance_require_access(text,boolean,text[]) returns text language sql as $$ select current_setting('app.role') $$;
create function public.finance_staff_capability(text) returns boolean language sql as $$select true$$;
create table school_test(id uuid default gen_random_uuid());
insert into school_test default values;
insert into app.tenants select id,'basic_jhs' from school_test;
insert into platform.school_registrations select id,'pending',null,'government' from school_test;
\ir ../../database/public-finance/master.sql
\ir ../../database/public-finance/tenant.sql
create function pg_temp.check_case() returns void language plpgsql as $$
declare s uuid:=(select id from school_test); a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); x jsonb; f jsonb; k text; eid uuid;
 v jsonb:='{"op":"list","year":2027}';
begin
 begin update platform.school_registrations set tenant_id=s;raise exception 'premature approval';exception when sqlstate '55000' then null;end;
 begin perform platform.review_ownership(s,b,'private','QA-00001');raise exception 'mismatch';exception when sqlstate '55000' then null;end;
 perform platform.review_ownership(s,b,'government','QA-00001');
 perform app.assign_verified_sector(s,'government',b,now());
 begin perform app.assign_verified_sector(s,'private',b,now());raise exception 'overwritten';exception when sqlstate '55000' then null;end;
 perform set_config('app.tenant_id',s::text,true),set_config('app.user_id',a::text,true),set_config('app.role','accountant',true),set_config('app.aal','1',true);
 begin perform app.public_finance(v);raise exception 'MFA';exception when insufficient_privilege then null;end;
 perform set_config('app.aal','2',true);
 begin insert into finance.invoices values(1);raise exception 'bill';exception when insufficient_privilege then null;end;
 begin insert into public.finance_hold_overrides values(1);raise exception 'hold';exception when insufficient_privilege then null;end;
 foreach k in array array['grant','budget','donation','collection','pta','expense','excess','returned'] loop
  perform set_config('app.role','accountant',true),set_config('app.user_id',a::text,true);
  f:=v||jsonb_build_object('op','record','kind',case when k in ('excess','returned') then 'expense' else k end,'fund',case when k='pta' then 'PTA' else 'General' end,'requestId',gen_random_uuid(),'amount','100.50','purpose','Synthetic project','reference','QA-'||k,'authority','QA-DOC-004');
  if k='pta' then begin perform app.public_finance(f-'authority');raise exception 'Missing approval';exception when check_violation then null;end;end if;
  x:=app.public_finance(f);
  assert x=app.public_finance(f);
  x:=x||v||jsonb_build_object('op','approve','note','QA evidence');
  perform set_config('app.role','principal',true);
  begin perform app.public_finance(x);raise exception 'self approval';exception when insufficient_privilege then null;end;
  perform set_config('app.user_id',b::text,true);
  if k='excess' then begin perform app.public_finance(x);raise exception 'overspend';exception when sqlstate '55000' then null;end;
  elsif k='returned' then perform app.public_finance(x||'{"op":"return"}');
  else perform app.public_finance(x);end if;
  if k='grant' then
   begin perform app.public_finance(x);raise exception 'Repeated approval';exception when sqlstate '55000' then null;end;
   perform app.public_finance(x||'{"op":"reconcile"}');end if;
 end loop;
 x:=app.public_finance(v);
 assert x->>'pending'='1' and x->>'total'='8' and x->>'unmatched'='3' and x#>>'{approved,pta}'='100.50';
 perform set_config('app.role','parent_guardian',true);
 begin perform app.public_finance(v);raise exception 'parent';exception when insufficient_privilege then null;end;
 perform set_config('app.role','accountant',true),set_config('app.tenant_id',gen_random_uuid()::text,true);
 begin perform app.public_finance(v);raise exception 'cross school';exception when insufficient_privilege then null;end;
end $$;
begin;
select pg_temp.check_case();
rollback;
select app.assign_verified_sector(id,'private',gen_random_uuid(),now()) from school_test;
insert into finance.invoices values(1);
insert into public.finance_hold_overrides values(1);
