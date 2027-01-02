-- Disposable database only. Reproduce the previous routine with synthetic identities.
create schema auth; create schema authn; create schema app; create schema audit; create schema services;
create table authn.users(id uuid primary key, disabled_at timestamptz, raw_app_meta_data jsonb);
create table public.profiles(id uuid primary key references authn.users on delete cascade,role text,active boolean);
create table public.accounts_office_staff(profile_id uuid);
create table public.guardian_links(auth_user_id uuid references public.profiles on delete set null);
create table app.tenant_memberships(user_id uuid references authn.users on delete cascade,tenant_id uuid,role text,status text);
create table audit.events(tenant_id uuid,actor_id uuid references authn.users,action text,metadata jsonb);
create table services.events(actor_id uuid references authn.users,metadata jsonb);
create table public.audit_log(actor_id uuid references public.profiles on delete set null);
create table public.smart_push_devices(user_id uuid,tenant_id uuid);
create table app.schema_migrations(version text primary key);
create function auth.uid() returns uuid language sql as $$select current_setting('test.actor')::uuid$$;
create function app.current_tenant_id() returns uuid language sql as $$select current_setting('test.tenant')::uuid$$;
create function public.current_app_role_for(text) returns text language sql as $$select $1$$;
create function public.is_system_admin() returns boolean language sql as $$select current_setting('test.role')='system_admin'$$;
create function public.require_sensitive_access() returns void language plpgsql as $$begin if current_setting('test.mfa')<>'2' then raise insufficient_privilege; end if;end$$;
create function audit.record_auth_event(uuid,uuid,text,jsonb) returns void language sql as $$insert into audit.events values($1,$2,$3,$4)$$;
CREATE OR REPLACE FUNCTION public.protect_profile_historical_identity()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
begin
  if coalesce(current_setting('app.allow_historical_profile_delete',true),'')='on' then
    return old;
  end if;
  if exists(select 1 from public.audit_log a where a.actor_id=old.id) then
    raise exception 'This account has historical audit activity and cannot be permanently deleted. Deactivate the account instead.' using errcode='23503';
  end if;
  return old;
end
$function$
;
create trigger profiles_preserve_historical_identity before delete on public.profiles for each row execute function public.protect_profile_historical_identity();
CREATE OR REPLACE FUNCTION public.neon_identity_delete_auth_user(actor_id uuid, tenant_id uuid, target_user_id uuid, reason_text text DEFAULT ''::text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'authn', 'app', 'audit', 'pg_catalog'
AS $function$
declare
  target_role text;
  target_active boolean;
  other_admins integer;
  has_profile boolean;
  has_membership boolean;
  is_accounts_office boolean;
begin
  if actor_id is null or actor_id<>auth.uid() or not public.is_system_admin() then
    raise exception 'Access denied' using errcode='42501';
  end if;
  perform public.require_sensitive_access();
  if tenant_id is null or tenant_id is distinct from app.current_tenant_id() then
    raise exception 'Tenant context mismatch' using errcode='42501';
  end if;
  if target_user_id=actor_id then
    raise exception 'You cannot delete your current account' using errcode='22023';
  end if;

  select
    coalesce(public.current_app_role_for(p.role)::text,m.role,u.raw_app_meta_data->>'role'),
    coalesce(p.active,m.status='active',u.disabled_at is null),
    p.id is not null,
    m.user_id is not null,
    exists(select 1 from public.accounts_office_staff a where a.profile_id=u.id)
  into target_role,target_active,has_profile,has_membership,is_accounts_office
  from authn.users u
  left join public.profiles p on p.id=u.id
  left join app.tenant_memberships m on m.user_id=u.id and m.tenant_id=$2
  where u.id=target_user_id
  limit 1;

  if not found then
    raise exception 'Authentication account was not found' using errcode='P0002';
  end if;
  if not coalesce(has_profile,false) and not coalesce(has_membership,false) and target_role is distinct from 'principal' then
    raise exception 'User account is not linked to this school' using errcode='42501';
  end if;

  if coalesce(is_accounts_office,false) or target_role='accountant' then
    raise exception 'Accounts Office Staff accounts must be archived, not permanently deleted' using errcode='23514';
  end if;

  if target_active and target_role='system_admin' then
    select count(*)::integer into other_admins
    from public.profiles p
    where p.active and public.current_app_role_for(p.role)::text='system_admin' and p.id<>target_user_id;
    if coalesce(other_admins,0)<1 then
      raise exception 'At least one active School System Administrator must remain' using errcode='23514';
    end if;
  end if;

  perform audit.record_auth_event(
    tenant_id,actor_id,'auth.user.delete',
    jsonb_build_object(
      'target_user_id',target_user_id,
      'reason',coalesce(reason_text,''),
      'orphaned_profile',not coalesce(has_profile,false)
    )
  );

  -- Preserve historical events while detaching the deleted identity from actor FKs.
  -- The current administrator remains attributed to the deletion audit event.
  update audit.events
     set actor_id=null,
         metadata=metadata || jsonb_build_object('actor_identity_removed',true)
   where actor_id=target_user_id;

  update services.events
     set actor_id=null,
         metadata=metadata || jsonb_build_object('actor_identity_removed',true)
   where actor_id=target_user_id;

  delete from authn.users where id=target_user_id;
  if not found then
    raise exception 'Authentication account was not found' using errcode='P0002';
  end if;
  return true;
end
$function$
;
create table public.teachers(profile_id uuid references public.profiles on delete set null);
create table public.class_attendance_registers(marked_by uuid not null references public.profiles on delete restrict);
create table authn.sessions(user_id uuid references authn.users on delete cascade);
