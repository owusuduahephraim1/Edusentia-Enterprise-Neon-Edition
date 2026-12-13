-- Additive master-only tenant System Administrator password recovery.
-- The public route never reveals whether an institution or account exists.
begin;
create index if not exists tenant_admin_self_reset_rate_idx
 on platform.tenant_admin_handoff_tokens(tenant_id,created_at desc)
 where purpose='password_recovery' and created_by is null;

create or replace function platform.issue_self_service_admin_password_reset(
 p_identifier text,p_contact_email text,p_token_hash text
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,platform as $$
declare
 t platform.tenant_control%rowtype;
 v_identifier text:=upper(btrim(coalesce(p_identifier,'')));
 v_email text:=lower(btrim(coalesce(p_contact_email,'')));
 v_count integer;
begin
 if length(v_identifier) not between 3 and 254 or
    length(v_email) not between 5 and 254 or
    v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or
    p_token_hash !~ '^[0-9a-f]{64}$' then return null; end if;

 select count(*) into v_count
 from platform.tenant_control tc
 join platform.school_registrations sr on sr.id=tc.registration_id
 where tc.status='active' and tc.database_state='isolated_ready'
   and (upper(tc.tenant_code)=v_identifier
     or upper(coalesce(tc.public_school_code,''))=v_identifier
     or lower(tc.admin_email)=lower(v_identifier))
   and lower(btrim(sr.contact_email))=v_email
   and exists(
     select 1 from platform.login_directory d where d.tenant_id=tc.tenant_id
       and d.email_normalized=lower(btrim(tc.admin_email))
       and d.role_hint='system_admin' and d.active
   );
 -- An email shared by more than one school must be disambiguated.
 if v_count<>1 then return null; end if;

 select tc.* into t
 from platform.tenant_control tc
 join platform.school_registrations sr on sr.id=tc.registration_id
 where tc.status='active' and tc.database_state='isolated_ready'
   and (upper(tc.tenant_code)=v_identifier
     or upper(coalesce(tc.public_school_code,''))=v_identifier
     or lower(tc.admin_email)=lower(v_identifier))
   and lower(btrim(sr.contact_email))=v_email
   and exists(
     select 1 from platform.login_directory d where d.tenant_id=tc.tenant_id
       and d.email_normalized=lower(btrim(tc.admin_email))
       and d.role_hint='system_admin' and d.active
   )
 limit 1 for update of tc;
 if not found then return null; end if;

 -- An unconsumed owner-issued initial handoff must remain authoritative.
 if exists(select 1 from platform.tenant_admin_handoff_tokens h
   where h.tenant_id=t.tenant_id and h.purpose='initial_setup'
     and h.created_by is not null and h.used_at is null
     and h.expires_at>now()) then return null; end if;
 -- One active request per ten minutes and at most five per 24 hours.
 if exists(select 1 from platform.tenant_admin_handoff_tokens h
   where h.tenant_id=t.tenant_id and h.purpose='password_recovery'
     and h.created_by is null and h.used_at is null
     and h.created_at>now()-interval '10 minutes') or
    (select count(*) from platform.tenant_admin_handoff_tokens h
      where h.tenant_id=t.tenant_id and h.purpose='password_recovery'
        and h.created_by is null
        and h.created_at>now()-interval '24 hours')>=5 then
   return null;
 end if;
 update platform.tenant_admin_handoff_tokens h set used_at=now()
 where h.tenant_id=t.tenant_id and h.purpose='password_recovery'
   and h.created_by is null and h.used_at is null;
 insert into platform.tenant_admin_handoff_tokens(
   tenant_id,token_hash,purpose,admin_email,created_by,expires_at
 ) values(t.tenant_id,p_token_hash,'password_recovery',lower(btrim(t.admin_email)),null,
   now()+interval '30 minutes');
 return jsonb_build_object('school_name',t.school_name,
  'admin_email',lower(btrim(t.admin_email)),'tenant_code',t.tenant_code);
end $$;
revoke all on function platform.issue_self_service_admin_password_reset(
 text,text,text) from public;
grant execute on function platform.issue_self_service_admin_password_reset(
 text,text,text) to edusentia_worker_runtime;
insert into app.schema_migrations(version) values
 ('0025r_self_service_school_password_reset') on conflict do nothing;
commit;
