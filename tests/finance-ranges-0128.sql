begin;
create role edusentia_worker_runtime;
create schema app;
create schema auth;
create table app.schema_migrations(version text primary key);
create table classes(id uuid primary key default gen_random_uuid(),name text,level_order int,active boolean default true,deleted_at timestamp);
create table academic_years(id uuid,name text,start_date date);
create table terms(id uuid,academic_year_id uuid,name text,sequence int,deleted_at timestamp);
create table students(id uuid primary key default gen_random_uuid(),first_name text,middle_name text,last_name text,admission_no text,deleted_at timestamp,status text default 'active');
create table enrollments(id uuid default gen_random_uuid(),student_id uuid,academic_year_id uuid,class_id uuid,active boolean default true,deleted_at timestamp);
create table finance_fee_groups(id uuid default gen_random_uuid(),code text unique,name text,sort_order int,active boolean);
create table finance_fee_group_classes(fee_group_id uuid,class_id uuid unique,sort_order int);
create table finance_fee_schedules(id uuid default gen_random_uuid(),academic_year_id uuid,term_id uuid,class_id uuid,fee_group_id uuid,amount numeric,due_date date,description text,active boolean,created_by uuid,updated_at timestamp,unique(academic_year_id,term_id,class_id));
create table finance_fee_accounts(id uuid default gen_random_uuid(),student_id uuid,enrollment_id uuid,academic_year_id uuid,term_id uuid,class_id uuid,schedule_id uuid,term_fee_amount numeric,unique(student_id,term_id));
create view finance_fee_account_balances as select *,0 debit_adjustments,0 amount_paid,term_fee_amount balance,'unpaid'::text status from finance_fee_accounts;
create table finance_fee_allocations(account_id uuid,transaction_id uuid);
create table finance_fee_transactions(id uuid,payment_method text,entry_type text,created_at timestamp);
create table finance_hold_policy(id int);
create table accounts_office_staff(full_name text,deleted_at timestamp);
create function auth.uid() returns uuid language sql as $$ select gen_random_uuid() $$;
create function current_app_role() returns text language sql as $$ select 'accountant'::text $$;
create function finance_student_hold_status(uuid) returns jsonb language sql as $$ select '{}'::jsonb $$;
create function finance_require_access(text,boolean) returns void language plpgsql as $$ begin return; end $$;
create function finance_require_capability(text) returns void language plpgsql as $$ begin if current_setting('test.permit')<>'yes' then raise insufficient_privilege; end if; end $$;
create function safe_uuid(text) returns uuid language sql as $$ select $1::uuid $$;
create function safe_date(text) returns date language sql as $$ select $1::date $$;
CREATE OR REPLACE FUNCTION public.finance_sync_fee_accounts(target_schedule_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare s public.finance_fee_schedules%rowtype; affected_count int:=0;
begin
 select * into s from public.finance_fee_schedules where id=target_schedule_id and active;
 if s.id is null then raise exception 'Fee schedule was not found'; end if;

 insert into public.finance_fee_accounts(student_id,enrollment_id,academic_year_id,term_id,class_id,schedule_id,term_fee_amount)
 select e.student_id,e.id,e.academic_year_id,s.term_id,e.class_id,s.id,s.amount
 from public.enrollments e
 join public.students st on st.id=e.student_id
 where e.academic_year_id=s.academic_year_id
   and e.class_id=s.class_id
   and e.active and e.deleted_at is null
   and st.deleted_at is null and st.status='active'
 on conflict(student_id,term_id) do update
 set enrollment_id=excluded.enrollment_id,
     academic_year_id=excluded.academic_year_id,
     class_id=excluded.class_id,
     schedule_id=excluded.schedule_id,
     term_fee_amount=excluded.term_fee_amount
 where not exists(
   select 1 from public.finance_fee_allocations al
   where al.account_id=finance_fee_accounts.id
 );
 get diagnostics affected_count=row_count;
 return affected_count;
end $function$
;
insert into classes(name,level_order) select 'Basic '||i,i from generate_series(1,9)i;
-- MIGRATION
insert into classes(name) values('Primary 1B'),('JHS 1A'),('Kindergarten KG1'),('KG 2'),('Nursery 1'),('Nursery 2'),('Crèche'),('Basic 10'),('SHS 1');
do $$
declare y uuid:=gen_random_uuid(); t uuid:=gen_random_uuid(); g uuid; c uuid; v uuid; p jsonb; x jsonb; a uuid;
begin
 insert into academic_years values(y,'test',current_date);
 insert into terms values(t,y,'T1',1,null);
 assert (select count(*) from finance_fee_group_classes)=16;
 insert into students(id) select id from classes;
 insert into enrollments(student_id,academic_year_id,class_id) select id,y,id from classes;
 x:=finance_accounts_console(y,t,null);
 assert jsonb_array_length(x->'fee_groups')=5;
 assert (x#>'{fee_groups,0,students_by_year}'->>y::text)::int=7;
 select id into g from finance_fee_groups where code='std_basic_1_6';
 p:=jsonb_build_object('academic_year_id',y,'term_id',t,'fee_group_id',g,'amount',1000,'class_ids',(select jsonb_agg(class_id) from finance_fee_group_classes where fee_group_id=g));
 set local test.permit='no';
 begin perform finance_save_fee_schedule(p); raise exception 'allowed'; exception when insufficient_privilege then null; end;
 set local test.permit='yes';
 begin perform finance_save_fee_schedule(p-'class_ids'); assert false; exception when raise_exception then assert sqlerrm like 'Class membership%'; end;
 x:=finance_save_fee_schedule(p);
 assert (x->>'accounts_synchronized')::int=7;
 assert (select count(*) from finance_fee_accounts)=7 and (select sum(term_fee_amount) from finance_fee_accounts)=7000;
 assert (finance_accounts_console(y,t,null)#>>'{metrics,expected}')::numeric=7000;
 begin perform finance_save_fee_schedule(p); assert false; exception when raise_exception then assert sqlerrm like 'This range%'; end;
 select id into c from classes where name='Basic 2';
 insert into students default values returning id into v;
 insert into enrollments(student_id,academic_year_id,class_id) values(v,y,c);
 update enrollments set active=true where student_id=v;
 assert (select count(*) from finance_fee_accounts)=8;
 select id into a from finance_fee_accounts where student_id=v;
 insert into finance_fee_allocations values(a,gen_random_uuid());
 p:=p||jsonb_build_object('id',(select id from finance_fee_schedules where class_id=c));
 begin perform finance_save_fee_schedule(p||'{"amount":1200}'::jsonb); assert false; exception when raise_exception then assert sqlerrm like '%posted transactions%'; end;
 assert (select sum(term_fee_amount) from finance_fee_accounts)=8000;
 perform finance_save_fee_schedule(p);
 assert (select count(*) from finance_fee_accounts)=8;
end $$;
rollback;
