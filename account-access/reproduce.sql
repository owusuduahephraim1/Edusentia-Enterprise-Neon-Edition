do $$
declare a uuid:=gen_random_uuid(); t uuid:=gen_random_uuid(); u uuid:=gen_random_uuid();
begin
 perform set_config('test.actor',a::text,true),set_config('test.tenant',t::text,true),set_config('test.role','system_admin',true),set_config('test.mfa','2',true);
 insert into authn.users(id) values(a),(u);
 insert into profiles values(a,'system_admin',true),(u,'class_teacher',true);
 begin
  perform public.neon_identity_delete_auth_user(a,t,u);
  raise exception 'Expected ambiguous reference';
 exception when ambiguous_column then
  if sqlerrm not like '%actor_id%' then raise; end if;
 end;
end$$;
