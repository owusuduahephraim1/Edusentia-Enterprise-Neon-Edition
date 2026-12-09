\set ON_ERROR_STOP on
-- Disposable PostgreSQL only. No production/QA Neon connection, payments,
-- applicant login, real school records or permanently exposed credentials.
create schema app;
create schema platform;
create role edusentia_worker_runtime nologin noinherit;
create table app.schema_migrations(version text primary key);
create table platform.school_registrations(
  id uuid primary key,school_name text not null,created_at timestamptz not null
);
create table platform.tenant_control(
  tenant_id uuid primary key,registration_id uuid unique
    references platform.school_registrations(id),
  tenant_code text not null unique, school_name text not null
);
-- Mirror the existing immutable school-prefix function's documented
-- three-word rule without initializing the full production control plane.
create function platform.school_prefix(input_school_name text)
returns text language plpgsql immutable as $$
declare cleaned text:=upper(btrim(regexp_replace(coalesce(input_school_name,''),'[^A-Za-z]+',' ','g')));
words text[]; result text;
begin
  if cleaned='' then raise exception 'school_name_required'; end if;
  words:=regexp_split_to_array(cleaned,E'\\s+');
  if cardinality(words)>=3 then result:=left(words[1],1)||left(words[2],1)||left(words[3],1);
  elsif cardinality(words)=2 then result:=left(words[1],2)||left(words[2],1);
  else result:=left(words[1],3); end if;
  result:=left(result||'XXX',3);
  if result !~ '^[A-Z]{3}$' then raise exception 'invalid_school_prefix'; end if;
  return result;
end
$$;

\i database/migrations/0025n_automatic_public_school_codes.sql

do $test$
declare
  registered uuid[]:=array[
    '10000000-0000-4000-8000-000000000001'::uuid,
    '10000000-0000-4000-8000-000000000002'::uuid,
    '10000000-0000-4000-8000-000000000003'::uuid,
    '10000000-0000-4000-8000-000000000004'::uuid,
    '10000000-0000-4000-8000-000000000005'::uuid
  ];
  tenants uuid[]:=array[
    '20000000-0000-4000-8000-000000000001'::uuid,
    '20000000-0000-4000-8000-000000000002'::uuid,
    '20000000-0000-4000-8000-000000000003'::uuid,
    '20000000-0000-4000-8000-000000000004'::uuid,
    '20000000-0000-4000-8000-000000000005'::uuid
  ];
  short_code text;
  preserved text;
  i int;
begin
  -- Different names, same year: NIS26 and WWM26.
  -- Same acronym and same year: WWM26-02, then -03.
  -- New year: WWM27. Approval time is deliberately unrelated.
  insert into platform.school_registrations(id,school_name,created_at) values
    (registered[1],'Nipe International School','2026-10-13T09:00:00Z'),
    (registered[2],'Wood World Mission','2026-12-09T10:00:00Z'),
    (registered[3],'Wood World Mission','2026-12-09T11:00:00Z'),
    (registered[4],'Wood World Mission','2027-01-03T08:00:00Z'),
    (registered[5],'Wood World Mission','2026-12-31T23:59:59Z');

  if exists(select 1 from platform.school_public_code_reservations) then
    raise exception 'pending school registration unexpectedly reserved public code';
  end if;

  for i in 1..4 loop
    insert into platform.tenant_control(tenant_id,registration_id,tenant_code,school_name)
    values(tenants[i],registered[i],
      case when i=1 then 'NIS-000001' else 'WWM-'||lpad(i::text,6,'0') end,
      case when i=1 then 'Nipe International School' else 'Wood World Mission' end);
  end loop;

  select public_school_code,tenant_code into short_code,preserved
    from platform.tenant_control where tenant_id=tenants[1];
  if short_code<>'NIS26' or preserved<>'NIS-000001' then
    raise exception 'Nipe code regression % %',short_code,preserved;
  end if;

  select public_school_code into short_code
    from platform.tenant_control where tenant_id=tenants[2];
  if short_code<>'WWM26' then raise exception 'Wood World Mission 2026 should be WWM26; got %',short_code; end if;

  select public_school_code into short_code
    from platform.tenant_control where tenant_id=tenants[3];
  if short_code<>'WWM26-02' then raise exception 'acronym/year collision not isolated: %',short_code; end if;

  select public_school_code into short_code
    from platform.tenant_control where tenant_id=tenants[4];
  if short_code<>'WWM27' then raise exception 'new registration year not applied: %',short_code; end if;

  begin
    update platform.tenant_control set public_school_code='HACK26'
      where tenant_id=tenants[2];
    raise exception 'invalid alias update wrongly allowed';
  exception when sqlstate '42501' then null;
  end;
  begin
    delete from platform.school_public_code_reservations where public_code='WWM26';
    raise exception 'reserved alias deleted and could be reassigned';
  exception when sqlstate '42501' then null;
  end;
  begin
    insert into platform.tenant_control(tenant_id,registration_id,tenant_code,school_name,public_school_code)
    values('20000000-0000-4000-8000-000000000009',registered[5],'WWM-000009','Wood World Mission','BAD26');
    raise exception 'client-provided short code accepted';
  exception when sqlstate '42501' then null;
  end;
  begin
    insert into platform.tenant_control(tenant_id,registration_id,tenant_code,school_name)
    values('20000000-0000-4000-8000-000000000008',registered[5],'WWM-000008','Mismatched School Name');
    raise exception 'registration-school tampering allowed';
  exception when sqlstate '22023' then null;
  end;

  -- Canonical deletion does not free the reserved public alias.
  delete from platform.tenant_control where tenant_id=tenants[2];
  if not exists(select 1 from platform.school_public_code_reservations where public_code='WWM26') then
    raise exception 'deleted historical public code was reused';
  end if;
  insert into platform.tenant_control(tenant_id,registration_id,tenant_code,school_name)
  values(tenants[5],registered[5],'WWM-000005','Wood World Mission');
  select public_school_code into short_code from platform.tenant_control where tenant_id=tenants[5];
  if short_code<>'WWM26-03' then raise exception 'permanent reservation broke: %',short_code; end if;

  -- A synthetic/integration tenant without approved school registration must
  -- remain unassigned instead of falsely pretending to be public WWM26.
  insert into platform.tenant_control(tenant_id,registration_id,tenant_code,school_name)
  values('20000000-0000-4000-8000-000000000006',null,'QA_-000006','Synthetic QA');
  if exists(select 1 from platform.tenant_control
    where tenant_id='20000000-0000-4000-8000-000000000006' and public_school_code is not null) then
    raise exception 'unregistered synthetic tenant received public school alias';
  end if;
  if has_table_privilege('edusentia_worker_runtime','platform.school_public_code_reservations','INSERT') or
     has_table_privilege('edusentia_worker_runtime','platform.school_public_code_reservations','DELETE') then
    raise exception 'worker allowed to write protected reservation table directly';
  end if;
  if (select count(*) from platform.school_public_code_reservations)<>5 then
    raise exception 'reserved alias count mismatch';
  end if;
  if (select count(*) from app.schema_migrations where version='0025n_automatic_public_school_codes')<>1 then
    raise exception 'migration identity not installed';
  end if;
end
$test$;
select 'PASS: NIS26, WWM26, WWM26-02, WWM27, WWM26-03; protected immutable allocation' result;
