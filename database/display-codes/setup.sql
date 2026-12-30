-- Administrator handoff inspection presents the registered alias. Consumption
-- and protected password operations continue to use the original tenant UUID.
do $setup$
declare fn regprocedure:='platform.inspect_tenant_admin_handoff(text)'::regprocedure;src text;
begin
 if (select md5(prosrc) from pg_proc where oid=fn)<>'73921f9d58e86354274b201dccd4fc86' then raise exception 'Review setup display query';end if;
 src:=replace(pg_get_functiondef(fn),'select h.tenant_id,tc.tenant_code,tc.school_name','select h.tenant_id,coalesce(tc.public_school_code,tc.tenant_code),tc.school_name');
 if position('coalesce(tc.public_school_code,tc.tenant_code)' in src)=0 then raise exception 'Missing setup display field';end if;
 execute src;
end$setup$;
