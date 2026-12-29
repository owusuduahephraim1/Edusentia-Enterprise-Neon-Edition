-- Simulate a profile created before school-type enforcement in a disposable database.
do $$
begin
 if current_database() !~ '^edusentia_lifecycle_(basic|shs)_[0-9_]+$' then raise exception 'Expected disposable database';end if;
end $$;
begin;
alter table app.tenants disable trigger enforce_school_type;
update app.tenants set settings=jsonb_set(coalesce(settings,'{}'),'{ghana_standards}',
 '{"revision":7,"schemaVersion":1,"ownership":"private","levels":["JHS","SHS"],"curriculumBindings":[{"level":"JHS"},{"level":"SHS"}],"assessmentPolicies":[{"level":"JHS"},{"level":"SHS"}],"cassPilot":{"enabled":true}}');
alter table app.tenants enable trigger enforce_school_type;
commit;
\ir ../../database/reference-compat/0130_school_type_boundary.sql
\ir ../../database/reference-compat/0130_school_type_boundary.sql
do $$
declare p jsonb; kind text; expected text;
begin
 select institution_type,settings->'ghana_standards' into strict kind,p from app.tenants;
 expected:=case when kind='basic_jhs' then 'JHS' else 'SHS' end;
 if p->'levels' is distinct from jsonb_build_array(expected)
 or p->'curriculumBindings' is distinct from jsonb_build_array(jsonb_build_object('level',expected))
 or p->'assessmentPolicies' is distinct from p->'curriculumBindings'
 or (p->>'revision')::int is distinct from 8
 or (p#>>'{cassPilot,enabled}')::boolean is distinct from (expected='SHS')
 or (select count(*) from app.school_type_profile_archive where original_profile->'levels'='["JHS","SHS"]'::jsonb)<>1
 then raise exception 'Profile migration failed for %',kind;end if;
 begin
  update app.tenants set settings=jsonb_set(settings,'{ghana_standards,levels}','["JHS","SHS"]');
  raise exception 'Combined levels accepted';
 exception when check_violation then null;end;
 raise info 'PASS registered type %, legacy profile cleanup and repeat installation',kind;
end $$;
