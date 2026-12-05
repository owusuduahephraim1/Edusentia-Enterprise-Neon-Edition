begin;

-- Follow-up to the immutable, already-installed production 0025l release.
-- Existing Cloudflare Worker DATABASE_URL authenticates as edusentia_runtime,
-- which does not inherit edusentia_worker_runtime's EXECUTE privileges.
-- Grant ONLY four audited SECURITY DEFINER RPCs and read-only table access.
-- Must run as production schema owner; never modify 0025l in-place.
do $guard$
declare n integer;
begin
  if current_user<>'edusentia_owner' and current_user<>'postgres' then
    raise exception 'master_renewal_runtime_grants_require_owner' using errcode='42501';
  end if;
  if current_database() is null
     or not exists(select 1 from app.schema_migrations where version='0025l_license_renewal_management')
     or to_regclass('platform.license_renewal_proposals') is null then
    raise exception 'installed_0025l_required' using errcode='55000';
  end if;
  select count(*) into n from pg_proc p join pg_namespace ns on ns.oid=p.pronamespace
    where ns.nspname='platform' and p.proname in (
      'save_license_renewal_proposal','approve_license_renewal_proposal',
      'cancel_license_renewal_proposal','issue_approved_license_renewal'
    ) and p.prosecdef and pg_get_userbyid(p.proowner)=current_user;
  if n<>4 then
    raise exception 'missing_owner_definer_renewal_functions' using errcode='55000';
  end if;
end
$guard$;

grant select on platform.license_renewal_proposals to edusentia_runtime;

grant execute on function platform.save_license_renewal_proposal(
  uuid,uuid,text,text,text,timestamptz,timestamptz,integer,text
) to edusentia_runtime;
grant execute on function platform.approve_license_renewal_proposal(
  uuid,uuid
) to edusentia_runtime;
grant execute on function platform.cancel_license_renewal_proposal(
  uuid,uuid,text
) to edusentia_runtime;
grant execute on function platform.issue_approved_license_renewal(
  uuid,uuid,text,text,timestamptz
) to edusentia_runtime;

-- No direct INSERT, UPDATE, DELETE, TRUNCATE, no PUBLIC privileges, no bypass
-- for role impersonation. Every RPC rechecks platform_super_admin + AAL2
-- via the existing authenticated Worker route.
insert into app.schema_migrations(version)
  values('0025m_license_renewal_runtime_grants') on conflict do nothing;

commit;