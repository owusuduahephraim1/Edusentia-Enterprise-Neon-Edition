begin;
create schema app;
create table app.schema_migrations(version text primary key);
create function finance_require_access(text,boolean,text[]) returns void language plpgsql as $$
begin if current_setting('qa.permit')<>'yes' then raise insufficient_privilege; end if; end $$;
create table academic_years(id uuid,name text,deleted_at date,is_active boolean,start_date date);
create table terms(id uuid,academic_year_id uuid,name text,deleted_at date,is_active boolean,sequence int);
create table classes(id uuid,name text,level_order int,active boolean default true,deleted_at date);
create table students(id uuid,first_name text,middle_name text,last_name text,admission_no text,guardian_name text,guardian_phone text,guardian_email text,deleted_at date,status text default 'active');
create table enrollments(student_id uuid,academic_year_id uuid,class_id uuid,active boolean default true,updated_at timestamp,deleted_at date);
create table guardian_links(student_id uuid,guardian_id uuid,can_receive_notifications boolean default true);
create table student_guardians(id uuid,full_name text,phone text,email text);
create table finance_fee_account_balances(id uuid,student_id uuid,academic_year_id uuid,term_id uuid,class_id uuid,term_fee_amount numeric,amount_paid numeric,balance numeric);
create table finance_guardian_contact_events(guardian_key text,created_at timestamp,channel text);
-- MIGRATION
do $$
declare y uuid:=gen_random_uuid(); t uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); c2 uuid:=gen_random_uuid();
 a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); d uuid:=gen_random_uuid(); e uuid:=gen_random_uuid();
 g uuid:=gen_random_uuid(); g2 uuid:=gen_random_uuid(); x jsonb;
begin
 insert into academic_years values(y,'year',null,true,current_date);
 insert into terms values(t,y,'term',null,true,1);
 insert into classes values(c,'A',1),(c2,'B',2);
 insert into students(id,first_name,guardian_phone) values(a,'Ada',null),(b,'Bea','stale'),(d,'Dee',null),(e,'Eve','0123456789');
 insert into enrollments values(a,y,c,true),(a,y,c2,false),(b,y,c,true),(d,y,c2,true),(e,y,c2,true),(gen_random_uuid(),y,c,false);
 insert into student_guardians values(g,'Parent A','0200000000',null),(g2,'Parent B',null,'b@example.invalid');
 insert into guardian_links values(a,g,true),(b,g,true),(a,g2,false);
 insert into finance_fee_account_balances values(gen_random_uuid(),a,y,t,c,200,50,150),(gen_random_uuid(),b,y,t,c,100,0,100);
 set local qa.permit='no';
 begin perform finance_guardian_follow_up();assert false;exception when insufficient_privilege then null;end;
 set local qa.permit='yes';
 x:=finance_guardian_follow_up(y,t,null,'all');
 assert x#>>'{metrics,guardians}'='3' and x#>>'{metrics,children}'='3';
 assert (x#>>'{metrics,outstanding}')::numeric=250 and x#>>'{metrics,missing_phone}'='1';
 assert x#>>'{metrics,missing_guardian_contact}'='1' and jsonb_array_length(x->'missing_students')=1;
 assert x#>>'{missing_students,0,student_id}'=d::text and x::text not like '%stale%';
 assert x#>>'{rows,0,child_count}'='2';
 x:=finance_guardian_follow_up(y,t,c,'all','parent b');
 assert x#>>'{rows,0,reminders_allowed}'='false' and x#>>'{metrics,children}'='1';
 assert x#>>'{metrics,missing_guardian_contact}'='0' and x->'missing_students'='[]'::jsonb;
 x:=finance_guardian_follow_up(y,t,c2,'outstanding');
 assert x->'rows'='[]'::jsonb and x#>>'{metrics,missing_guardian_contact}'='1';
 insert into guardian_links values(d,g2);
 x:=finance_guardian_follow_up(y,t,c2,'outstanding');
 assert x->'rows'='[]'::jsonb and x#>>'{metrics,missing_guardian_contact}'='0';
end $$;
rollback;
