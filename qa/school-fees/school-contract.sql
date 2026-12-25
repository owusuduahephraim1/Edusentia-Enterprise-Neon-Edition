-- Synthetic schema contract. No school rows or notification transports.
alter table finance_fee_transactions add created_at timestamptz default now();
alter table guardian_links add verified_at timestamptz default now(), add can_receive_notifications boolean default true;
alter table students add first_name text default 'Fixture', add last_name text default 'Learner', add middle_name text, add admission_no text, add profile_id uuid;
create table app.tenant_memberships(tenant_id uuid,user_id uuid,role text,status text);
create table profiles(id uuid primary key,active boolean,role text);
create table notifications(recipient_id uuid,title text,body text,category text,entity_type text);
create function app.current_tenant_id() returns uuid language sql as $$select nullif(current_setting('app.tenant_id',true),'')::uuid$$;
create table family_alerts(tenant_id uuid,recipient uuid,student_id uuid,source_id uuid,kind text,unique(recipient,source_id));
create function family_enqueue(child uuid,k text,info text,source uuid,rev text) returns void language sql as $$
 insert into family_alerts select app.current_tenant_id(),g.auth_user_id,child,source,k from guardian_links g
 join app.tenant_memberships m on m.user_id=g.auth_user_id and m.tenant_id=app.current_tenant_id() and m.status='active' and m.role='parent_guardian'
 where g.student_id=child and g.can_receive_notifications and g.verified_at<=now() on conflict do nothing
$$;
create table school_settings(school_name text,motto text,address text,phone text,email text,website text,logo_url text,tenant_code text,report_footer text,identifier_root text);
insert into school_settings(school_name,tenant_code) values('Fixture School','FQA-000001');
create sequence finance_receipt_seq;
create table finance_hold_policy(id integer,enabled boolean,minimum_outstanding numeric,grace_days integer,block_grade_details boolean,block_report_pdf boolean,block_transcript boolean,block_certificate boolean);
insert into finance_hold_policy values(1,true,0,0,true,true,true,false);
create table finance_hold_overrides(id uuid default gen_random_uuid(),student_id uuid,active boolean default true,starts_at timestamptz default now(),ends_at timestamptz,created_at timestamptz default now(),mode text,reason text);
create table terms(id integer primary key,name text,sequence integer,end_date date);
insert into terms values(1,'Term 1',1,current_date-2);
create table classes(id integer,name text);
insert into classes values(1,'Basic 3');
create table academic_years(id integer,name text,start_date date);
insert into academic_years values(1,'2026/2027',current_date-90);
create table finance_fee_schedules(id integer,due_date date);
create table finance_fee_invoices(id uuid,account_id uuid,invoice_no text,issued_at timestamptz,issued_amount numeric,description text);
alter table finance_fee_accounts rename column due to term_fee_amount;
alter table finance_fee_accounts add term_id integer default 1,add class_id integer default 1,add enrollment_id uuid,add schedule_id integer,add academic_year_id integer default 1,add created_at timestamptz default now();
-- The following view and functions mirror the read-only school definitions.
create view school_balance_contract as  SELECT a.id,
    a.student_id,
    a.enrollment_id,
    a.academic_year_id,
    a.term_id,
    a.class_id,
    a.schedule_id,
    a.term_fee_amount,
    COALESCE(s.due_date, t.end_date) AS due_date,
    COALESCE(sum(
        CASE
            WHEN tx.debit_amount > 0::numeric THEN al.amount
            ELSE 0::numeric
        END), 0::numeric)::numeric(14,2) AS debit_adjustments,
    COALESCE(sum(
        CASE
            WHEN tx.credit_amount > 0::numeric THEN al.amount
            ELSE 0::numeric
        END), 0::numeric)::numeric(14,2) AS credit_adjustments,
    COALESCE(sum(
        CASE
            WHEN tx.entry_type = 'payment'::text THEN al.amount
            WHEN tx.entry_type = 'payment_reversal'::text THEN - al.amount
            ELSE 0::numeric
        END), 0::numeric)::numeric(14,2) AS amount_paid,
    (a.term_fee_amount + COALESCE(sum(
        CASE
            WHEN tx.debit_amount > 0::numeric THEN al.amount
            ELSE - al.amount
        END), 0::numeric))::numeric(14,2) AS balance,
        CASE
            WHEN (a.term_fee_amount + COALESCE(sum(
            CASE
                WHEN tx.debit_amount > 0::numeric THEN al.amount
                ELSE - al.amount
            END), 0::numeric)) < 0::numeric THEN 'credit'::text
            WHEN (a.term_fee_amount + COALESCE(sum(
            CASE
                WHEN tx.debit_amount > 0::numeric THEN al.amount
                ELSE - al.amount
            END), 0::numeric)) = 0::numeric THEN 'fully_paid'::text
            WHEN COALESCE(sum(
            CASE
                WHEN tx.credit_amount > 0::numeric THEN al.amount
                ELSE 0::numeric
            END), 0::numeric) = 0::numeric THEN 'unpaid'::text
            ELSE 'partial_paid'::text
        END AS status,
    (a.term_fee_amount + COALESCE(sum(
        CASE
            WHEN tx.debit_amount > 0::numeric THEN al.amount
            ELSE - al.amount
        END), 0::numeric)) > 0::numeric AS balance_remaining,
    a.created_at
   FROM finance_fee_accounts a
     JOIN terms t ON t.id = a.term_id
     LEFT JOIN finance_fee_schedules s ON s.id = a.schedule_id
     LEFT JOIN finance_fee_allocations al ON al.account_id = a.id
     LEFT JOIN finance_fee_transactions tx ON tx.id = al.transaction_id
  GROUP BY a.id, s.due_date, t.end_date;
alter view finance_fee_account_balances rename to simple_fixture_balances;
alter view school_balance_contract rename to finance_fee_account_balances;
create or replace function finance_generate_receipt_no() returns text language plpgsql as $$
declare root text; n bigint;
begin
  select coalesce(
    nullif(upper(split_part(coalesce(tenant_code,''),'-',1)),''),
    nullif(regexp_replace(upper(coalesce(identifier_root,'')),'[^A-Z].*$','','g'),''),
    'SCH'
  ) into root
  from public.school_settings
  limit 1;
  n:=nextval('public.finance_receipt_seq');
  return root||'-RCP-'||extract(year from current_date)::int||'-'||lpad(n::text,6,'0');
end $$;
create function finance_student_outstanding(target_student_id uuid) returns numeric language sql as $$
 select coalesce(sum(greatest(balance,0)),0)::numeric from public.finance_fee_account_balances where student_id=target_student_id
$$;
create function finance_student_hold_status(target_student_id uuid) returns jsonb language plpgsql as $$
declare p public.finance_hold_policy%rowtype; o public.finance_hold_overrides%rowtype; overdue numeric:=0; total_due numeric:=0; automatic boolean:=false; locked boolean:=false; reason text:='';
begin
  total_due:=public.finance_student_outstanding(target_student_id);
  select * into p from public.finance_hold_policy where id=1;
  if not public.finance_feature_enabled('financial_holds') then
    return jsonb_build_object('locked',false,'automatic',false,'outstanding',total_due,'reason','','block_grade_details',false,'block_report_pdf',false,'block_transcript',false,'block_certificate',false);
  end if;
  select coalesce(sum(greatest(b.balance,0)),0) into overdue
  from public.finance_fee_account_balances b
  where b.student_id=target_student_id and greatest(b.balance,0)>0
    and coalesce(b.due_date,current_date)+(coalesce(p.grace_days,0)||' days')::interval<now();
  automatic:=coalesce(p.enabled,false) and overdue>coalesce(p.minimum_outstanding,0);
  select * into o from public.finance_hold_overrides x where x.student_id=target_student_id and x.active and x.starts_at<=now() and (x.ends_at is null or x.ends_at>now()) order by x.created_at desc limit 1;
  if o.id is not null then locked:=o.mode='force_lock'; reason:=o.reason;
  else locked:=automatic; if automatic then reason:='Outstanding school fees require financial clearance.'; end if; end if;
  return jsonb_build_object('locked',locked,'automatic',automatic,'outstanding',total_due,'overdue',overdue,'reason',reason,
    'block_grade_details',locked and coalesce(p.block_grade_details,true),'block_report_pdf',locked and coalesce(p.block_report_pdf,true),
    'block_transcript',locked and coalesce(p.block_transcript,false),'block_certificate',locked and coalesce(p.block_certificate,false));
end $$;
create function finance_student_statement(target_student_id uuid) returns jsonb language plpgsql as $$
declare r text:=public.current_app_role()::text; allowed boolean:=false;
begin
  if r in ('accountant','system_admin') then
    perform public.finance_require_access('finance_statements',false,array['accountant','system_admin']); allowed:=true;
  elsif r='parent_guardian' then
    allowed:=exists(select 1 from public.guardian_links where auth_user_id=auth.uid() and student_id=target_student_id);
  elsif r='student' then
    allowed:=exists(select 1 from public.students where id=target_student_id and profile_id=auth.uid() and deleted_at is null);
  end if;
  if not allowed then raise exception 'Access denied' using errcode='42501'; end if;
  return jsonb_build_object(
    'school',coalesce((select jsonb_build_object('school_name',school_name,'motto',motto,'address',address,'phone',phone,'email',email,'website',website,'logo_url',logo_url,'tenant_code',tenant_code,'report_footer',report_footer) from public.school_settings limit 1),'{}'::jsonb),
    'student',(select jsonb_build_object('id',s.id,'admission_no',s.admission_no,'full_name',concat_ws(' ',s.first_name,nullif(s.middle_name,''),s.last_name)) from public.students s where s.id=target_student_id),
    'outstanding',public.finance_student_outstanding(target_student_id),
    'hold',public.finance_student_hold_status(target_student_id),
    'accounts',coalesce((select jsonb_agg(jsonb_build_object(
      'id',b.id,
      'invoice_id',i.id,'invoice_no',i.invoice_no,'invoice_issued_at',i.issued_at,'invoice_amount',i.issued_amount,'invoice_description',i.description,
      'academic_year_id',b.academic_year_id,'academic_year_name',y.name,
      'term_id',b.term_id,'term_name',t.name,'class_id',b.class_id,'class_name',c.name,
      'term_fee',b.term_fee_amount,'due_date',b.due_date,'paid',b.amount_paid,'balance',b.balance,'status',b.status,'balance_remaining',b.balance_remaining
    ) order by y.start_date,t.sequence)
    from public.finance_fee_account_balances b
    join public.academic_years y on y.id=b.academic_year_id
    join public.terms t on t.id=b.term_id
    join public.classes c on c.id=b.class_id
    left join public.finance_fee_invoices i on i.account_id=b.id
    where b.student_id=target_student_id),'[]'::jsonb),
    'payments',coalesce((select jsonb_agg(jsonb_build_object('id',x.id,'receipt_no',x.receipt_no,'amount',x.credit_amount,'method',x.payment_method,'reference',x.payment_reference,'transaction_date',x.transaction_date,'notes',x.notes,'reversed',exists(select 1 from public.finance_fee_transactions r2 where r2.reversal_of_id=x.id)) order by x.transaction_date desc,x.created_at desc) from public.finance_fee_transactions x where x.student_id=target_student_id and x.entry_type='payment'),'[]'::jsonb)
  );
end
$$;

