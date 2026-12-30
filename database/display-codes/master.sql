-- One atomic migration. Pin the registration and original Ghana registration year.
do $master$
declare
 t platform.tenant_control%rowtype;
 reg platform.school_registrations%rowtype;
 short text; y int; src text; fn regprocedure; old_hash text;
begin
 lock table platform.tenant_control in access exclusive mode;
 select * into strict t from platform.tenant_control where tenant_code='NIS-000001' and database_name='edusentia_nis_000001' and school_name='Nipe International School';
 select * into strict reg from platform.school_registrations where id=t.registration_id and tenant_id=t.tenant_id and status='active';
 y:=extract(year from reg.created_at at time zone 'Africa/Accra');
 short:=platform.school_prefix(reg.school_name)||right(y::text,2);
 if short is distinct from 'NIS26' or t.public_school_code is not null or y<>2026 or
 not exists(select from pg_trigger where tgrelid='platform.tenant_control'::regclass and tgname='tenant_public_code_update_protection' and tgenabled='O')
 then raise exception 'Unexpected legacy school identity';end if;
 perform pg_advisory_xact_lock(hashtext('edusentia-school-public-code'),hashtext(short));
 insert into platform.school_public_code_reservations(public_code,tenant_id,registration_id,canonical_tenant_code,registered_year,original_school_name)
 values(short,t.tenant_id,reg.id,t.tenant_code,y,reg.school_name);
 -- The exclusive table lock protects this one-time null-to-reserved transition.
 alter table platform.tenant_control disable trigger tenant_public_code_update_protection;
 update platform.tenant_control set public_school_code=short where tenant_id=t.tenant_id and public_school_code is null;
 if not found then raise exception 'School assignment failed';end if;
 alter table platform.tenant_control enable trigger tenant_public_code_update_protection;
 -- Project the alias into outbound messages only. Do not change payment keys.
 for fn,old_hash in select * from (values
 ('platform.queue_paid_activation_email()'::regprocedure,'551f31428edb89724855c3fb636ba476'),
 ('platform.queue_paid_order_email()'::regprocedure,'7e7a7d3e2906e472b1942ff869f0dd58'),
 ('platform.activation_mail_claim(uuid,uuid)'::regprocedure,'e1a5316ec73ee381438eb35a8d527b13')) f loop
 if (select md5(prosrc) from pg_proc where oid=fn)<>old_hash then raise exception 'Review email definition drift';end if;
 src:=pg_get_functiondef(fn);
 src:=replace(src,'''tenantCode'',t.tenant_code','''tenantCode'',coalesce((select tc.public_school_code from platform.tenant_control tc where tc.tenant_id=new.tenant_id),t.tenant_code)');
 src:=replace(src,'''schoolCode'',t.tenant_code','''schoolCode'',coalesce((select tc.public_school_code from platform.tenant_control tc where tc.tenant_id=j.tenant_id),t.tenant_code)');
 if position('coalesce((select tc.public_school_code' in src)=0 then raise exception 'Display field missing';end if;
 execute src;
 end loop;
end$master$;
