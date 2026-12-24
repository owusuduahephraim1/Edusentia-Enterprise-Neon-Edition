-- Each school owns its five groups. No fee or invoice is issued during installation.
insert into public.finance_fee_groups(code,name,sort_order,active) values
 ('std_basic_1_6','Basic 1–6',1,true),('std_basic_7_9','Basic 7–9',2,true),
 ('std_kg','Kindergarten 1–2',3,true),('std_nursery','Nursery 1–2',4,true),('std_creche','Crèche',5,true)
on conflict(code) do nothing;

create or replace function public.finance_range_code(label text) returns text
language sql immutable strict set search_path=pg_catalog as $$
 select case
 when n ~ '^(basic|b|primary|p|class|grade)0?[1-6]([a-z]+)?$' then 'std_basic_1_6'
 when n ~ '^((basic|b|grade|class)0?[7-9]|(jhs|jss|juniorhighschool|juniorhigh)0?[123])([a-z]+)?$' then 'std_basic_7_9'
 when n ~ '^(kindergarten(kg)?|kg)0?[12]([a-z]+)?$' then 'std_kg'
 when n ~ '^(nursery|nur|n)0?[12]([a-z]+)?$' then 'std_nursery'
 when n ~ '^creche([abcdn]|[1-9])?$' then 'std_creche'
 end from (select regexp_replace(translate(lower(label),'èé','ee'),'[ ._()/–-]+','','g') n) normalized
$$;

create or replace function public.finance_link_range() returns trigger
language plpgsql security definer set search_path=public,pg_catalog as $$
begin
 delete from public.finance_fee_group_classes m using public.finance_fee_groups g
 where m.fee_group_id=g.id and m.class_id=new.id and g.code in ('std_basic_1_6','std_basic_7_9','std_kg','std_nursery','std_creche');
 if new.active and new.deleted_at is null then
   insert into public.finance_fee_group_classes(fee_group_id,class_id,sort_order)
   select id,new.id,0 from public.finance_fee_groups where code=public.finance_range_code(new.name) on conflict do nothing;
 end if;
 return new;
end $$;
drop trigger if exists finance_link_range on public.classes;
create trigger finance_link_range after insert or update of name,active,deleted_at on public.classes
 for each row execute function public.finance_link_range();
insert into public.finance_fee_group_classes(fee_group_id,class_id,sort_order)
 select g.id,c.id,0 from public.classes c join public.finance_fee_groups g on g.code=public.finance_range_code(c.name)
 where c.active and c.deleted_at is null on conflict do nothing;

-- A student-term account is unique. Never move or replace an existing invoice.
create or replace function public.finance_new_range_enrolment() returns trigger
language plpgsql security definer set search_path=public,pg_catalog as $$
begin
 if not new.active or new.deleted_at is not null then return new; end if;
 perform pg_advisory_xact_lock(hashtextextended('finance_range_'||new.academic_year_id::text,0));
 insert into public.finance_fee_accounts(student_id,enrollment_id,academic_year_id,term_id,class_id,schedule_id,term_fee_amount)
 select new.student_id,new.id,new.academic_year_id,s.term_id,new.class_id,s.id,s.amount
 from public.finance_fee_schedules s join public.finance_fee_groups g on g.id=s.fee_group_id
 join public.finance_fee_group_classes m on m.fee_group_id=g.id and m.class_id=s.class_id
 join public.classes c on c.id=m.class_id and g.code=public.finance_range_code(c.name)
 join public.students st on st.id=new.student_id and st.deleted_at is null and st.status='active'
 where s.class_id=new.class_id and s.academic_year_id=new.academic_year_id and s.active and g.active and c.active and c.deleted_at is null
 on conflict(student_id,term_id) do nothing;
 return new;
end $$;
drop trigger if exists finance_new_range_enrolment on public.enrollments;
create trigger finance_new_range_enrolment after insert or update of active,deleted_at,class_id,academic_year_id,student_id
 on public.enrollments for each row execute function public.finance_new_range_enrolment();
revoke all on function public.finance_range_code(text),public.finance_link_range(),public.finance_new_range_enrolment() from public;

CREATE OR REPLACE FUNCTION public.finance_accounts_console(target_academic_year_id uuid DEFAULT NULL::uuid, target_term_id uuid DEFAULT NULL::uuid, target_class_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
begin
 perform public.finance_require_access('finance_fees',false);
 return jsonb_build_object(
  'metrics',jsonb_build_object(
    'expected',coalesce((select sum(b.term_fee_amount+greatest(b.debit_adjustments,0)) from public.finance_fee_account_balances b where (target_academic_year_id is null or b.academic_year_id=target_academic_year_id) and (target_term_id is null or b.term_id=target_term_id) and (target_class_id is null or b.class_id=target_class_id)),0),
    'collected',coalesce((select sum(b.amount_paid) from public.finance_fee_account_balances b where (target_academic_year_id is null or b.academic_year_id=target_academic_year_id) and (target_term_id is null or b.term_id=target_term_id) and (target_class_id is null or b.class_id=target_class_id)),0),
    'outstanding',coalesce((select sum(greatest(b.balance,0)) from public.finance_fee_account_balances b where (target_academic_year_id is null or b.academic_year_id=target_academic_year_id) and (target_term_id is null or b.term_id=target_term_id) and (target_class_id is null or b.class_id=target_class_id)),0),
    'fully_paid',(select count(*) from public.finance_fee_account_balances b where b.status in ('fully_paid','credit') and (target_academic_year_id is null or b.academic_year_id=target_academic_year_id) and (target_term_id is null or b.term_id=target_term_id) and (target_class_id is null or b.class_id=target_class_id)),
    'partial_paid',(select count(*) from public.finance_fee_account_balances b where b.status='partial_paid' and (target_academic_year_id is null or b.academic_year_id=target_academic_year_id) and (target_term_id is null or b.term_id=target_term_id) and (target_class_id is null or b.class_id=target_class_id)),
    'unpaid',(select count(*) from public.finance_fee_account_balances b where b.status='unpaid' and (target_academic_year_id is null or b.academic_year_id=target_academic_year_id) and (target_term_id is null or b.term_id=target_term_id) and (target_class_id is null or b.class_id=target_class_id))
  ),
  'fee_groups',coalesce((
    select jsonb_agg(jsonb_build_object(
      'id',g.id,'code',g.code,'name',g.name,'sort_order',g.sort_order,'active',g.active,
      'students_by_year',coalesce((select jsonb_object_agg(q.y,q.total) from (
        select e.academic_year_id y,count(distinct e.student_id) total from public.finance_fee_group_classes m
        join public.enrollments e on e.class_id=m.class_id and e.active and e.deleted_at is null
        join public.students st on st.id=e.student_id and st.deleted_at is null and st.status='active'
        where m.fee_group_id=g.id group by e.academic_year_id
      ) q),'{}'::jsonb),
      'classes',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'level_order',c.level_order) order by m.sort_order,c.level_order,c.name)
                          from public.finance_fee_group_classes m join public.classes c on c.id=m.class_id
                          where m.fee_group_id=g.id),'[]'::jsonb)
    ) order by g.sort_order,g.name)
    from public.finance_fee_groups g where g.active
  ),'[]'::jsonb),
  'schedules',coalesce((
    select jsonb_agg(to_jsonb(q)-'year_start'-'term_sequence'-'sort_order' order by q.year_start desc,q.term_sequence,q.sort_order,q.display_name)
    from (
      select (array_agg(s.id order by c.level_order,c.name))[1] id,
             s.academic_year_id,s.term_id,s.fee_group_id,g.name fee_group_name,
             null::uuid class_id,g.name display_name,g.name class_name,
             string_agg(c.name,', ' order by c.level_order,c.name) member_classes,
             s.amount,s.due_date,s.description,bool_and(s.active) active,
             y.name academic_year_name,t.name term_name,y.start_date year_start,t.sequence term_sequence,g.sort_order
      from public.finance_fee_schedules s
      join public.finance_fee_groups g on g.id=s.fee_group_id
      join public.classes c on c.id=s.class_id
      join public.academic_years y on y.id=s.academic_year_id
      join public.terms t on t.id=s.term_id
      where s.fee_group_id is not null
      group by s.academic_year_id,s.term_id,s.fee_group_id,g.name,g.sort_order,s.amount,s.due_date,s.description,y.name,t.name,y.start_date,t.sequence
      union all
      select s.id,s.academic_year_id,s.term_id,null::uuid,null::text,c.id,c.name,c.name,c.name,s.amount,s.due_date,s.description,s.active,y.name,t.name,y.start_date,t.sequence,c.level_order
      from public.finance_fee_schedules s
      join public.classes c on c.id=s.class_id
      join public.academic_years y on y.id=s.academic_year_id
      join public.terms t on t.id=s.term_id
      where s.fee_group_id is null
    ) q
  ),'[]'::jsonb),
  'statements',coalesce((select jsonb_agg(jsonb_build_object('account_id',b.id,'student_id',st.id,'student',concat_ws(' ',st.first_name,nullif(st.middle_name,''),st.last_name),'admission_no',st.admission_no,'class_id',c.id,'class_name',c.name,'academic_year_id',y.id,'academic_year_name',y.name,'term_id',t.id,'term_name',t.name,'due',b.term_fee_amount,'paid',b.amount_paid,'balance',b.balance,'status',b.status,'method',(select x.payment_method from public.finance_fee_transactions x join public.finance_fee_allocations a on a.transaction_id=x.id where a.account_id=b.id and x.entry_type='payment' order by x.created_at desc limit 1),'hold',public.finance_student_hold_status(st.id)) order by c.level_order,st.last_name,st.first_name) from public.finance_fee_account_balances b join public.students st on st.id=b.student_id join public.classes c on c.id=b.class_id join public.academic_years y on y.id=b.academic_year_id join public.terms t on t.id=b.term_id where (target_academic_year_id is null or b.academic_year_id=target_academic_year_id) and (target_term_id is null or b.term_id=target_term_id) and (target_class_id is null or b.class_id=target_class_id)),'[]'::jsonb),
  'hold_policy',(select to_jsonb(p) from public.finance_hold_policy p where id=1),
  'staff',case when public.current_app_role()='system_admin' then coalesce((select jsonb_agg(to_jsonb(a) order by lower(a.full_name)) from public.accounts_office_staff a where a.deleted_at is null),'[]'::jsonb) else '[]'::jsonb end
 );
end $function$
;

CREATE OR REPLACE FUNCTION public.finance_save_fee_schedule(payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
 rid uuid:=public.safe_uuid(payload->>'id');
 y uuid:=public.safe_uuid(payload->>'academic_year_id');
 tm uuid:=public.safe_uuid(payload->>'term_id');
 c uuid:=public.safe_uuid(payload->>'class_id');
 g uuid:=public.safe_uuid(payload->>'fee_group_id');
 amt numeric:=coalesce((payload->>'amount')::numeric,-1);
 due_date_value date:=public.safe_date(payload->>'due_date');
 description_value text:=coalesce(nullif(btrim(payload->>'description'),''),'Term fee');
 active_value boolean:=coalesce((payload->>'active')::boolean,true);
 r public.finance_fee_schedules%rowtype;
 class_record record;
 existing_allocations int;
 synced int:=0;
 synced_one int:=0;
 configured_count int:=0;
begin
 perform public.finance_require_access('finance_fees',true);
 perform public.finance_require_capability('fee_config');
 if y is null or tm is null or amt<0 or (g is null and c is null) then
   raise exception 'Academic year, term, fee group/class and valid fee amount are required';
 end if;
 if not exists(select 1 from public.terms t where t.id=tm and t.academic_year_id=y and t.deleted_at is null) then
   raise exception 'The selected term does not belong to the academic year';
 end if;

 perform pg_advisory_xact_lock(hashtextextended('finance_range_'||y::text,0));
 if c is not null or g is null or not exists(select from public.finance_fee_groups
   where id=g and code in ('std_basic_1_6','std_basic_7_9','std_kg','std_nursery','std_creche')) then
   raise exception 'Choose a standard fee class range';
 end if;
 if rid is not null and not exists(select from public.finance_fee_schedules
    where id=rid and term_id=tm and academic_year_id=y and fee_group_id=g) then
   raise exception 'Refresh Term Fee Settings before editing this fee';
 end if;
 if exists(select from public.finance_fee_schedules s where s.term_id=tm and s.academic_year_id=y
    and (s.fee_group_id=g or exists(select from public.finance_fee_group_classes m where m.fee_group_id=g and m.class_id=s.class_id))
    and (rid is null or s.fee_group_id is distinct from g)) then
   raise exception 'This range overlaps a configured fee. Refresh and edit the existing fee instead.';
 end if;
 perform 1 from public.finance_fee_group_classes m where m.fee_group_id=g for share;
 if (select jsonb_agg(m.class_id order by m.class_id) from public.finance_fee_group_classes m where m.fee_group_id=g)
   is distinct from (select jsonb_agg(v::uuid order by v::uuid) from jsonb_array_elements_text(payload->'class_ids') v) then
   raise exception 'Class membership changed. Refresh the fee preview before saving.';
 end if;
 if exists(select from public.finance_fee_accounts a join public.enrollments e on e.student_id=a.student_id and e.academic_year_id=y
    join public.finance_fee_group_classes m on m.class_id=e.class_id and m.fee_group_id=g
    where e.active and e.deleted_at is null and a.term_id=tm and a.class_id<>e.class_id) then
   raise exception 'Review existing term accounts for transferred students before saving this range.';
 end if;
 if g is not null then
   if not exists(select 1 from public.finance_fee_groups x where x.id=g and x.active) then
     raise exception 'The selected fee group is unavailable';
   end if;
   if not exists(
     select 1 from public.finance_fee_group_classes m
     join public.classes x on x.id=m.class_id
     where m.fee_group_id=g and x.active and x.deleted_at is null
   ) then raise exception 'The selected fee group has no active classes'; end if;

   for class_record in
     select x.id as class_id,x.name
     from public.finance_fee_group_classes m
     join public.classes x on x.id=m.class_id
     where m.fee_group_id=g and x.active and x.deleted_at is null
     order by m.sort_order,x.level_order,x.name
   loop
     select count(*) into existing_allocations
     from public.finance_fee_accounts a
     join public.finance_fee_allocations al on al.account_id=a.id
     where a.academic_year_id=y and a.term_id=tm and a.class_id=class_record.class_id;
     if existing_allocations>0 and exists(
       select 1 from public.finance_fee_schedules x
       where x.academic_year_id=y and x.term_id=tm and x.class_id=class_record.class_id and x.amount<>amt
     ) then
       raise exception 'The fee for % already has posted transactions. Keep the original fee and use an adjustment instead.',class_record.name;
     end if;
   end loop;

   for class_record in
     select x.id as class_id
     from public.finance_fee_group_classes m
     join public.classes x on x.id=m.class_id
     where m.fee_group_id=g and x.active and x.deleted_at is null
     order by m.sort_order,x.level_order,x.name
   loop
     insert into public.finance_fee_schedules(academic_year_id,term_id,class_id,fee_group_id,amount,due_date,description,active,created_by)
     values(y,tm,class_record.class_id,g,amt,due_date_value,description_value,active_value,auth.uid())
     on conflict(academic_year_id,term_id,class_id) do update
       set fee_group_id=excluded.fee_group_id,
           amount=excluded.amount,
           due_date=excluded.due_date,
           description=excluded.description,
           active=excluded.active,
           updated_at=now()
     returning * into r;
     configured_count:=configured_count+1;
     if r.active then
       synced_one:=public.finance_sync_fee_accounts(r.id);
       synced:=synced+synced_one;
     end if;
   end loop;

   return jsonb_build_object(
     'fee_group_id',g,
     'classes_configured',configured_count,
     'accounts_synchronized',synced,
     'academic_year_id',y,
     'term_id',tm,
     'amount',amt,
     'due_date',due_date_value,
     'description',description_value,
     'active',active_value
   );
 end if;

end $function$;
revoke all on function public.finance_accounts_console(uuid,uuid,uuid),public.finance_save_fee_schedule(jsonb) from public;
grant execute on function public.finance_accounts_console(uuid,uuid,uuid),public.finance_save_fee_schedule(jsonb) to edusentia_worker_runtime;
insert into app.schema_migrations(version) values('0128_finance_ranges') on conflict do nothing;
