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
 operation text:=coalesce(payload->>'operation','save');
 source_term uuid:=public.safe_uuid(payload->>'original_term_id');
 source public.finance_fee_schedules%rowtype;
 affected uuid[];
 cleared integer;

begin
 perform public.finance_require_access('finance_fees',true);
 perform public.finance_require_capability('fee_config');
 if operation not in ('save','move','delete') or (operation='save' and payload->>'id' is not null and rid is null) then
   raise exception 'Invalid fee operation';
 end if;
 if y is null or tm is null or (operation<>'delete' and amt<0) or (g is null and c is null) then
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
 -- Serialize changes with range creation and new enrolment. Only retire
 -- schedules for the exact range shown in the confirmation.
 if operation in ('delete','move') then
   select * into source from public.finance_fee_schedules
     where id=rid and academic_year_id=y and term_id=source_term and fee_group_id=g for update;
   if not found or (operation='delete' and tm<>source_term) or (operation='move' and tm=source_term)
      or source.amount is distinct from (payload->>'original_amount')::numeric
      or source.active is distinct from (payload->>'original_active')::boolean
      or source.description is distinct from (payload->>'original_description')
      or source.due_date is distinct from public.safe_date(payload->>'original_due_date') then
     raise exception 'The original fee has changed. Refresh Term Fee Settings and try again.';
   end if;
   perform 1 from public.finance_fee_schedules where academic_year_id=y and term_id=source_term and fee_group_id=g for update;
   select array_agg(id) into affected from public.finance_fee_schedules
     where academic_year_id=y and term_id=source_term and fee_group_id=g;
   if exists(select from public.finance_fee_schedules s where s.id=any(affected)
      and (s.active,s.amount,s.description,s.due_date) is distinct from
          (source.active,source.amount,source.description,source.due_date)) then
     raise exception 'The range contains different class fees. Review the class fees before continuing.';
   end if;
   perform 1 from public.finance_fee_accounts where schedule_id=any(affected) order by id for update;
   if exists(select from public.finance_fee_accounts a join public.finance_fee_allocations al on al.account_id=a.id
             where a.schedule_id=any(affected)) then
     raise exception 'This fee has posted payments or adjustments. Keep the original fee and use a ledger adjustment.';
   end if;
   if operation='move' and exists(
      select from public.finance_fee_accounts a join public.finance_fee_group_classes m on m.class_id=a.class_id
      where m.fee_group_id=g and a.term_id=tm and (a.schedule_id is not null or a.term_fee_amount<>0
        or exists(select from public.finance_fee_allocations al where al.account_id=a.id))) then
     raise exception 'The selected term already has fee accounts for this range. Review Term Fee Settings.';
   end if;
   -- The existing invoice trigger updates unposted amounts. Never delete
   -- invoice identities, change invoice terms or transfer a receipt.
   update public.finance_fee_accounts set term_fee_amount=0,schedule_id=null where schedule_id=any(affected);
   get diagnostics cleared=row_count;
   delete from public.finance_fee_schedules where id=any(affected);
   if operation='delete' then
     return jsonb_build_object('deleted',true,'classes_removed',cardinality(affected),'accounts_cleared',cleared);
   end if;
   -- A move uses the full create path. Any error rolls back both sides.
   rid:=null;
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
revoke all on function public.finance_save_fee_schedule(jsonb) from public;
grant execute on function public.finance_save_fee_schedule(jsonb) to edusentia_worker_runtime;
insert into app.schema_migrations(version) values('0129_fee_corrections') on conflict do nothing;
