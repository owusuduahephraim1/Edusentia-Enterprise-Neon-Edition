-- Master control plane, additive public identifiers for newly approved schools.
-- Internal tenant_code (ABC-000001), database names, routing, licences,
-- historical admissions and existing school records remain unchanged.
-- Public identities are allocated at the exact approved tenant INSERT.
begin;

create table if not exists platform.school_public_code_reservations (
  public_code text primary key
    check (public_code ~ '^[A-Z]{3}[0-9]{2}(-[0-9]{2,6})?$'),
  tenant_id uuid not null unique,
  registration_id uuid not null unique,
  canonical_tenant_code text not null
    check (canonical_tenant_code ~ '^[A-Z]{3}-[0-9]{6}$'),
  registered_year integer not null check (registered_year between 2000 and 9999),
  original_school_name text not null check (length(btrim(original_school_name)) >= 2),
  reserved_at timestamptz not null default now()
);

alter table platform.tenant_control
  add column if not exists public_school_code text;
create unique index if not exists platform_tenant_control_public_code_uidx
  on platform.tenant_control(public_school_code)
  where public_school_code is not null;

-- Preserve public aliases even after an old tenant is permanently deleted.
-- No cascading foreign key from the reservation to the school is intentional.
create or replace function platform.prevent_public_code_reassignment()
returns trigger language plpgsql security definer
set search_path = platform, pg_catalog as $guard$
begin
  raise exception 'public_school_code_is_permanent' using errcode='42501';
end
$guard$;

drop trigger if exists school_public_code_immutable on platform.school_public_code_reservations;
create trigger school_public_code_immutable before update or delete
on platform.school_public_code_reservations for each row
execute function platform.prevent_public_code_reassignment();

-- This runs only for registrations that actually pass the existing protected
-- Platform Super Admin approval. It does not change pending applicant records.
create or replace function platform.allocate_public_school_code_on_insert()
returns trigger language plpgsql security definer
set search_path = platform, pg_catalog as $allocate$
declare
  reg platform.school_registrations%rowtype;
  prefix text;
  base_code text;
  candidate text;
  previous_code text;
  existing_tenant uuid;
  year_of_registration integer;
  number integer;
begin
  if new.registration_id is null then
    if new.public_school_code is not null then
      raise exception 'public_school_code_requires_school_registration' using errcode='22023';
    end if;
    return new;
  end if;

  -- Prevent caller-supplied codes: the platform always chooses the value.
  if new.public_school_code is not null then
    raise exception 'public_school_code_is_automatic' using errcode='42501';
  end if;

  select * into reg from platform.school_registrations
  where id=new.registration_id;
  if not found then
    raise exception 'school_registration_missing_for_public_code' using errcode='P0002';
  end if;
  if btrim(reg.school_name)<>btrim(new.school_name) then
    raise exception 'public_code_registration_school_mismatch' using errcode='22023';
  end if;

  -- Ghanaian calendar year of original submitted registration, NOT approval,
  -- not the academic year, and not student admission date.
  year_of_registration:=extract(year from reg.created_at at time zone 'Africa/Accra')::integer;
  if year_of_registration<2000 or year_of_registration>9999 then
    raise exception 'public_code_registration_year_invalid' using errcode='22023';
  end if;

  prefix:=platform.school_prefix(reg.school_name);
  base_code:=prefix||lpad((year_of_registration%100)::text,2,'0');

  -- Serialize reservations for this acronym/year, avoiding races in parallel
  -- protected school approvals. Unique PK is the final enforcement.
  perform pg_advisory_xact_lock(hashtext('edusentia-school-public-code'),hashtext(base_code));

  select public_code,tenant_id into previous_code,existing_tenant
    from platform.school_public_code_reservations
   where registration_id=reg.id;
  if previous_code is not null then
    if existing_tenant<>new.tenant_id then
      raise exception 'registration_public_code_already_reserved' using errcode='23505';
    end if;
    new.public_school_code:=previous_code;
    return new;
  end if;

  for number in 1..999999 loop
    candidate:=case when number=1 then base_code
      else base_code||'-'||lpad(number::text,2,'0') end;
    exit when not exists(
      select 1 from platform.school_public_code_reservations where public_code=candidate
    );
    candidate:=null;
  end loop;
  if candidate is null then
    raise exception 'school_public_code_exhausted' using errcode='54000';
  end if;

  insert into platform.school_public_code_reservations (
    public_code, tenant_id, registration_id, canonical_tenant_code,
    registered_year, original_school_name
  ) values (
    candidate,new.tenant_id,reg.id,new.tenant_code,
    year_of_registration,reg.school_name
  );
  new.public_school_code:=candidate;
  return new;
end
$allocate$;

drop trigger if exists tenant_public_code_insert on platform.tenant_control;
create trigger tenant_public_code_insert
before insert on platform.tenant_control for each row
execute function platform.allocate_public_school_code_on_insert();

create or replace function platform.protect_public_school_code_column()
returns trigger language plpgsql security definer
set search_path=platform,pg_catalog as $protect$
begin
  if new.public_school_code is distinct from old.public_school_code then
    raise exception 'public_school_code_is_immutable' using errcode='42501';
  end if;
  return new;
end
$protect$;

drop trigger if exists tenant_public_code_update_protection on platform.tenant_control;
create trigger tenant_public_code_update_protection
before update on platform.tenant_control for each row
execute function platform.protect_public_school_code_column();

revoke all on platform.school_public_code_reservations from public;
revoke all on platform.school_public_code_reservations from edusentia_worker_runtime;
grant select on platform.school_public_code_reservations to edusentia_worker_runtime;
revoke all on function platform.prevent_public_code_reassignment() from public;
revoke all on function platform.allocate_public_school_code_on_insert() from public;
revoke all on function platform.protect_public_school_code_column() from public;

insert into app.schema_migrations(version)
values ('0025n_automatic_public_school_codes')
on conflict do nothing;
commit;
