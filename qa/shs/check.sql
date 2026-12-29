begin;
set local qa.role='system_admin';
set local qa.write='yes';
do $$
declare other uuid; p uuid; l uuid; m uuid; e uuid; x jsonb; errors int:=0;
begin
 begin
  perform neon_shs_academic_console();raise exception 'Basic school unexpectedly admitted';
 exception when insufficient_privilege then raise notice 'PASS Basic school excluded';end;
 update app.tenants set settings='{"ghana_standards":{"schemaVersion":1,"ownership":"private","levels":["JHS","SHS"]}}';
 begin
  perform neon_shs_academic_console();raise exception 'Legacy profile elevated Basic school';
 exception when insufficient_privilege then raise notice 'PASS stale SHS selection ignored';end;
 update app.tenants set settings='{}',institution_type='senior_high';
 update school_settings set institution_type='senior_high';
 perform set_config('qa.role','class_teacher',true);
 begin
  perform neon_shs_academic_console();raise exception 'teacher admitted';
 exception when insufficient_privilege then raise notice 'PASS teacher excluded';end;
 perform set_config('qa.role','principal',true);
 perform neon_shs_academic_console();raise notice 'PASS principal console';
 perform set_config('qa.role','system_admin',true);
 perform set_config('qa.write','no',true);
 begin
  perform neon_shs_academic_insert('programme','{}');raise exception 'read-only write';
 exception when insufficient_privilege then raise notice 'PASS read-only write denied';end;
 perform set_config('qa.write','yes',true);
 p:=(neon_shs_academic_insert('programme','{"code":"SCI","name":"General Science","duration_years":3}')->>'id')::uuid;
 l:=(neon_shs_academic_insert('level',jsonb_build_object('programme_id',p,'name','Form 1','code','F1','level_order',1))->>'id')::uuid;
 raise notice 'PASS programme and level created';
 other:=(neon_shs_academic_insert('programme','{"code":"BUS","name":"Business"}')->>'id')::uuid;
 begin
  perform neon_shs_academic_insert('mapping',jsonb_build_object('programme_id',other,'level_id',l,'subject_id',(select id from subjects),'subject_category','core'));
  raise exception 'wrong programme mapping accepted';
 exception when invalid_parameter_value then if sqlerrm not like '%level does not belong%' then raise;end if;end;
 begin
  perform neon_shs_academic_insert('enrollment',jsonb_build_object('programme_id',other,'level_id',l,'student_id',(select id from students),'academic_year_id',(select id from academic_years)));
  raise exception 'wrong programme enrollment accepted';
 exception when invalid_parameter_value then if sqlerrm not like '%level does not belong%' then raise;end if;end;
 raise notice 'PASS cross-programme level rejected for both operations';
 foreach x in array array[null::jsonb,to_jsonb(l)] loop
  begin
   m:=(neon_shs_academic_insert('mapping',jsonb_build_object('programme_id',p,'level_id',x,'subject_id',(select id from subjects),'subject_category','elective'))->>'id')::uuid;
   if jsonb_array_length(neon_shs_academic_console()->'mappings')<>1 or not neon_shs_academic_remove('mapping',m) then raise exception 'mapping missing';end if;
   raise notice 'PASS mapping with level %',x is not null;
  exception when others then errors:=errors+1;raise warning 'mapping level % % %',x is not null,sqlstate,sqlerrm;end;
  begin
   e:=(neon_shs_academic_insert('enrollment',jsonb_build_object('programme_id',p,'level_id',x,'student_id',(select id from students),'academic_year_id',(select id from academic_years)))->>'id')::uuid;
   if jsonb_array_length(neon_shs_academic_console()->'enrollments')<>1 or not neon_shs_academic_remove('enrollment',e) then raise exception 'enrollment missing';end if;
   raise notice 'PASS enrollment with level %',x is not null;
  exception when others then errors:=errors+1;raise warning 'enrollment level % % %',x is not null,sqlstate,sqlerrm;end;
 end loop;
 if not neon_shs_academic_remove('level',l) or not neon_shs_academic_remove('programme',p) then raise exception 'cleanup failed';end if;
 if errors>0 then raise exception '% failed workflows',errors;end if;
end $$;
rollback;
