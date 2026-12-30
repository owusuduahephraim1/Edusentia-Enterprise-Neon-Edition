-- Apply once to the empty template and the original school. Keep old backup
-- identity and admission numbers independent from the public sign-in alias.
do $school$
declare fn regprocedure:='app.configure_student_public_school_code(text,text)'::regprocedure;src text;
begin
 if (select md5(prosrc) from pg_proc where oid=fn)<>'90444e5844985f9cdc2f8369079c740e' then raise exception 'Review school setup drift';end if;
 src:=replace(pg_get_functiondef(fn),'if v_previous is null then update public.school_settings',
 $patch$update app.tenants set settings=jsonb_set(coalesce(settings,'{}'::jsonb),'{display_school_code}',to_jsonb(short_code),true)
 where code=canonical_code and (settings->>'display_school_code' is null or settings->>'display_school_code'=short_code);
 if not found then raise exception 'Public code does not match local school';end if;
 if v_previous is null and exists(select from public.enrollments where deleted_at is null) then
   return true;
 end if;
 if v_previous is null then update public.school_settings$patch$);
 if position('display_school_code' in src)=0 then raise exception 'Missing setup point';end if;
 execute src;
 if exists(select from app.tenants) then
  if (select count(*) from app.tenants)<>1 or not exists(select from app.tenants where code='NIS-000001' and name='Nipe International School') or not exists(select from public.enrollments where deleted_at is null) then raise exception 'Not original school';end if;
  perform app.configure_student_public_school_code('NIS-000001','NIS26');
  if exists(select from public.school_settings where public_school_code is not null) then raise exception 'Legacy identity changed';end if;
 elsif exists(select from public.students) then raise exception 'Template not empty';end if;
end$school$;
