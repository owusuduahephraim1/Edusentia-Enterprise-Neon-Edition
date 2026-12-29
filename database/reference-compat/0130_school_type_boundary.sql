begin;
-- Only profile metadata is reconciled. Academic history remains in its original tables.
create table if not exists app.school_type_profile_archive(
 tenant_id uuid primary key references app.tenants(id), original_profile jsonb not null,
 archived_at timestamptz not null default now()
);
revoke all on app.school_type_profile_archive from public,edusentia_worker_runtime,edusentia_runtime;
alter table app.school_type_profile_archive enable row level security;
create or replace function app.school_type_profile(kind text,profile jsonb)
returns jsonb language plpgsql immutable set search_path=pg_catalog as $$
declare result jsonb:=profile; k text; items jsonb;
begin
 if profile is null then return null;end if;
 foreach k in array array['levels','curriculumBindings','assessmentPolicies'] loop
  if not profile ? k then continue;end if;
  select coalesce(jsonb_agg(item order by n),'[]'::jsonb) into items
  from jsonb_array_elements(case when jsonb_typeof(profile->k)='array' then profile->k else '[]'::jsonb end) with ordinality as a(item,n)
  where (case when k='levels' then item#>>'{}' else item->>'level' end)
   =any(case when kind='senior_high' then array['SHS'] else array['NURSERY','KG','PRIMARY','JHS'] end);
  result:=jsonb_set(result,array[k],items);
 end loop;
 if kind<>'senior_high' and profile#>>'{cassPilot,enabled}'='true' then
  result:=jsonb_set(result,'{cassPilot,enabled}','false');
 end if;
 return result;
end $$;
lock table app.tenants in share row exclusive mode;
insert into app.school_type_profile_archive(tenant_id,original_profile)
 select id,settings->'ghana_standards' from app.tenants
 where settings->'ghana_standards' is distinct from app.school_type_profile(institution_type,settings->'ghana_standards')
 on conflict(tenant_id) do nothing;
update app.tenants set settings=jsonb_set(settings,'{ghana_standards}',
 app.school_type_profile(institution_type,settings->'ghana_standards') ||
 jsonb_build_object('revision',coalesce((settings#>>'{ghana_standards,revision}')::int,0)+1)),updated_at=now()
 where settings->'ghana_standards' is distinct from app.school_type_profile(institution_type,settings->'ghana_standards');
create or replace function app.check_school_type_profile() returns trigger
language plpgsql security definer set search_path=pg_catalog,app as $$
begin
 if new.institution_type is null or new.institution_type not in ('basic_jhs','senior_high')
 or new.settings->'ghana_standards' is distinct from app.school_type_profile(new.institution_type,new.settings->'ghana_standards') then
   raise exception 'School levels must match the registered school type' using errcode='23514';
 end if;
 return new;
end $$;
drop trigger if exists enforce_school_type on app.tenants;
create trigger enforce_school_type before insert or update of settings,institution_type on app.tenants
 for each row execute function app.check_school_type_profile();
insert into app.schema_migrations(version) values('0130_school_type_boundary') on conflict do nothing;
commit;
