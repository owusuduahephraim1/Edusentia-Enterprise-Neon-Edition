begin;
create role edusentia_worker_runtime;
create schema app;
create table app.schema_migrations(version text primary key);
create table classes(id uuid,name text,level_order int,active boolean,deleted_at timestamp);
create table academic_years(id uuid,deleted_at timestamp);
create table terms(id uuid,academic_year_id uuid,deleted_at timestamp);
create table students(id uuid,first_name text,middle_name text,last_name text,admission_no text,deleted_at timestamp,status text);
create table enrollments(student_id uuid,academic_year_id uuid,class_id uuid,active boolean,deleted_at timestamp);
create table finance_fee_account_balances(id uuid,student_id uuid,academic_year_id uuid,term_id uuid,class_id uuid,term_fee_amount numeric,amount_paid numeric,balance numeric,status text);
create function current_app_role() returns text language sql as $$ select current_setting('test.role') $$;
create function finance_require_access(text,boolean,text[]) returns void language plpgsql as $$
begin if not(current_app_role()=any($3)) then raise insufficient_privilege; end if; end $$;
create function finance_staff_capability(text) returns boolean language sql as $$ select true $$;
create function finance_feature_enabled(text) returns boolean language sql as $$ select true $$;
create function finance_student_outstanding(uuid) returns numeric language sql as $$ select 0 $$;
-- MIGRATION
do $$
declare y uuid:=gen_random_uuid(); t uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); r jsonb;
begin
 set local test.role='accountant';
 assert finance_session_capabilities()->'finance_classes'='[]'::jsonb;
 insert into classes values(c,'Basic 1',1,true,null),(other,'Inactive',2,false,null),(gen_random_uuid(),'Archived',3,true,now());
 assert finance_session_capabilities()->'finance_classes'=jsonb_build_array(jsonb_build_object('id',c,'name','Basic 1'));
 insert into academic_years values(y,null);
 insert into terms values(t,y,null);
 insert into students values(s,'Test','','Learner','001',null,'active'),(other,'Other','','Learner','002',null,'active');
 insert into enrollments values(s,y,c,true,null),(other,y,other,true,null),(other,y,c,false,null),(other,y,c,true,now());
 r:=finance_payment_candidates(y,t,c)->'students';
 assert jsonb_array_length(r)=1 and r#>>'{0,status}'='not_configured';
 insert into finance_fee_account_balances values(gen_random_uuid(),s,y,t,c,200,100,100,'partial_paid');
 assert finance_payment_candidates(y,t,c)#>>'{students,0,balance}'='100';
 begin perform finance_payment_candidates(other,t,c); raise exception 'period allowed'; exception when raise_exception then if sqlerrm not like 'Choose an active%' then raise; end if; end;
 set local test.role='parent_guardian';
 begin perform finance_session_capabilities(); raise exception 'role allowed'; exception when insufficient_privilege then null; end;
 begin perform finance_payment_candidates(y,t,c); raise exception 'role allowed'; exception when insufficient_privilege then null; end;
end $$;
rollback;
