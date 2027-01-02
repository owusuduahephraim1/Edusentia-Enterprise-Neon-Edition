-- The original parameter names are part of the RPC interface. Qualify the
-- two history filters instead. Preserve the function owner, grants and guards.
do $migration$
declare
  fn regprocedure := 'public.neon_identity_delete_auth_user(uuid,uuid,uuid,text)'::regprocedure;
  body text;
  ddl text;
begin
  select prosrc,pg_get_functiondef(oid) into strict body,ddl from pg_proc where oid=fn and prosecdef;
  if position('where audit_event.actor_id=$3' in body)>0 and position('where service_event.actor_id=$3' in body)>0 then
    return;
  end if;
  if md5(body)<>'de9dcaf8bdfb0e141b6ae551bc848612' then raise exception 'UNKNOWN_DELETE_ROUTINE'; end if;
  ddl:=replace(ddl,'update audit.events','update audit.events as audit_event');
  ddl:=replace(ddl,'update services.events','update services.events as service_event');
  ddl:=regexp_replace(ddl,'where actor_id=target_user_id;', 'where audit_event.actor_id=$3;');
  ddl:=replace(ddl,'where actor_id=target_user_id;', 'where service_event.actor_id=$3;');
  -- Remove sealed device registrations in the same transaction. A history
  -- restriction rolls the operation back, including notification changes.
  ddl:=replace(ddl,'delete from authn.users where id=target_user_id;',
    'delete from public.smart_push_devices d where d.tenant_id=$2 and d.user_id=$3;
  begin
    delete from authn.users where id=target_user_id;
  exception when restrict_violation or foreign_key_violation then
    raise exception ''School history requires this account. Deactivate the login instead.'' using errcode=''23503'';
  end;');
  if position('where audit_event.actor_id=$3' in ddl)=0 or position('where service_event.actor_id=$3' in ddl)=0 or
     position('d.tenant_id=$2 and d.user_id=$3' in ddl)=0 then raise exception 'DELETE_PATCH_MISMATCH'; end if;
  execute ddl;
end $migration$;
insert into app.schema_migrations(version) values ('account_access_delete_v1') on conflict do nothing;
