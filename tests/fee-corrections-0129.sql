-- Runs in the uncommitted 0128 fixture, including an allocated account.
do $$
declare
 y uuid; t uuid; t2 uuid:=gen_random_uuid(); t3 uuid:=gen_random_uuid(); g uuid; old_id uuid;
 p jsonb; src jsonb; result jsonb; blocked jsonb;
begin
 select academic_year_id,term_id,fee_group_id,id into y,t,g,old_id from finance_fee_schedules limit 1;
 insert into terms values(t2,y,'T2',2,null),(t3,y,'T3',3,null);
 p:=jsonb_build_object('academic_year_id',y,'fee_group_id',g,'amount',1000,'class_ids',(select jsonb_agg(class_id) from finance_fee_group_classes where fee_group_id=g));
 blocked:=p||jsonb_build_object('term_id',t,'original_term_id',t,'original_amount',1000,'original_active',true,'original_description','Term fee','id',old_id,'operation','delete');
 begin perform finance_save_fee_schedule(blocked); assert false; exception when raise_exception then assert sqlerrm like '%posted payments%'; end;
 begin perform finance_save_fee_schedule(blocked||jsonb_build_object('operation','move','term_id',t2)); assert false; exception when raise_exception then assert sqlerrm like '%posted payments%'; end;
 perform finance_save_fee_schedule(p||jsonb_build_object('term_id',t2,'active',false));
 src:=blocked||jsonb_build_object('term_id',t2,'original_term_id',t2,'original_active',false,'id',(select id from finance_fee_schedules where term_id=t2 limit 1));
 set local test.permit='no';
 begin perform finance_save_fee_schedule(src); assert false; exception when insufficient_privilege then null; end;
 set local test.permit='yes';
 begin perform finance_save_fee_schedule(src||'{"original_amount":50}'::jsonb); assert false; exception when raise_exception then assert sqlerrm like '%original fee%'; end;
 begin perform finance_save_fee_schedule(src||jsonb_build_object('operation','move','term_id',t)); assert false; exception when raise_exception then assert sqlerrm like '%already has fee accounts%'; end;
 begin perform finance_save_fee_schedule(src||jsonb_build_object('operation','move','term_id',t3,'class_ids','[]'::jsonb)); assert false; exception when raise_exception then assert sqlerrm like 'Class membership%'; end;
 assert (select count(*) from finance_fee_schedules where term_id=t2)=7;
 result:=finance_save_fee_schedule(src||jsonb_build_object('operation','move','term_id',t3,'active',true));
 assert (result->>'accounts_synchronized')::int=8;
 assert not exists(select from finance_fee_schedules where term_id=t2);
 src:=src||jsonb_build_object('term_id',t3,'original_term_id',t3,'original_active',true,'id',(select id from finance_fee_schedules where term_id=t3 limit 1));
 result:=finance_save_fee_schedule(src-'amount');
 assert (result->>'classes_removed')::int=7 and (result->>'accounts_cleared')::int=8;
 assert not exists(select from finance_fee_schedules where term_id=t3);
 assert (select count(*) from finance_fee_accounts where term_id=t3 and schedule_id is null and term_fee_amount=0)=8;
 assert (select sum(term_fee_amount) from finance_fee_accounts)=8000;
 begin perform finance_save_fee_schedule(src); assert false; exception when raise_exception then assert sqlerrm like '%original fee%'; end;
 perform finance_save_fee_schedule(p||jsonb_build_object('term_id',t3));
 assert (select count(*) from finance_fee_accounts where term_id=t3 and term_fee_amount=1000)=8;
end $$;
rollback;
