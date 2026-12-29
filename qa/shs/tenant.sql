begin;
select id as tenant_id, institution_type as model from app.tenants \gset
select id as admin_id from authn.users where email like 'admin@%.synthetic.invalid' \gset
set local role edusentia_worker_runtime;
select app.set_request_context(:'tenant_id'::uuid,:'admin_id'::uuid,'system_admin',2::smallint);
select set_config('qa.model',:'model',true);
do $$
declare console jsonb;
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
 end if;
end $$;
rollback;
