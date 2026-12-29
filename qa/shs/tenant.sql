begin;
select id as tenant_id, institution_type as model from app.tenants \gset
select id as admin_id from authn.users where email like 'admin@%.synthetic.invalid' \gset
insert into public.students(admission_no,first_name,last_name,gender) values ('QA-01','Demo','Learner','Female');
insert into public.subjects(code,name) values ('QASCI','QA Science');
insert into public.academic_years(name) values ('QA Year');
set local role edusentia_worker_runtime;
select app.set_request_context(:'tenant_id'::uuid,:'admin_id'::uuid,'system_admin',2::smallint);
select set_config('qa.model',:'model',true);
do $$
declare console jsonb; p uuid; l uuid; m uuid; e uuid; x jsonb; errors int:=0;
begin
 if current_setting('qa.model')='basic_jhs' then
   begin
    perform public.neon_shs_academic_console();
    raise exception 'Basic incorrectly granted SHS';
   exception when insufficient_privilege then if sqlerrm not like 'Senior High programme management%' then raise; end if; raise info 'Basic blocked %',sqlerrm;end;
 else
   console:=public.neon_shs_academic_console();
   if console is null or not (console ?& array['programmes','levels','mappings','enrollments']) then raise exception 'Missing console';end if;
   raise info 'PASS synthetic SHS console, subjects %, years %',jsonb_array_length(console->'subjects'),jsonb_array_length(console->'years');
 p:=(neon_shs_academic_insert('programme','{"code":"SCI","name":"General Science","duration_years":3}')->>'id')::uuid;
 l:=(neon_shs_academic_insert('level',jsonb_build_object('programme_id',p,'name','Form 1','code','F1','level_order',1))->>'id')::uuid;
 raise info 'PASS programme and level created';
 foreach x in array array[null::jsonb,to_jsonb(l)] loop
  begin
   m:=(neon_shs_academic_insert('mapping',jsonb_build_object('programme_id',p,'level_id',x,'subject_id',(select r->>'id' from jsonb_array_elements(console->'subjects') r where r->>'code'='QASCI'),'subject_category','elective'))->>'id')::uuid;
   if jsonb_array_length(neon_shs_academic_console()->'mappings')<>1 or not neon_shs_academic_remove('mapping',m) then raise exception 'mapping missing';end if;
   raise info 'PASS mapping with level %',x is not null;
  exception when others then errors:=errors+1;raise warning 'mapping level % % %',x is not null,sqlstate,sqlerrm;end;
  begin
   e:=(neon_shs_academic_insert('enrollment',jsonb_build_object('programme_id',p,'level_id',x,'student_id',(select r->>'id' from jsonb_array_elements(console->'students') r where r->>'admission_no'='QA-01'),'academic_year_id',(select r->>'id' from jsonb_array_elements(console->'years') r where r->>'name'='QA Year')))->>'id')::uuid;
   if jsonb_array_length(neon_shs_academic_console()->'enrollments')<>1 or not neon_shs_academic_remove('enrollment',e) then raise exception 'enrollment missing';end if;
   raise info 'PASS enrollment with level %',x is not null;
  exception when others then errors:=errors+1;raise warning 'enrollment level % % %',x is not null,sqlstate,sqlerrm;end;
 end loop;
 if not neon_shs_academic_remove('level',l) or not neon_shs_academic_remove('programme',p) then raise exception 'cleanup failed';end if;
 if errors>0 then raise exception '% failed workflows',errors;end if;
 end if;
end $$;
rollback;
