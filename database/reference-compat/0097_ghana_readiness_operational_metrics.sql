-- Ghana Standards: certified school-only aggregate readiness, no learner rows.
-- The old academics/app foundation is not the operational Supabase-parity
-- school schema. Keep the Worker away from direct pupil/teacher SELECT grants.
-- Each Edusentia school uses its own isolated Neon database.
begin;

create or replace function public.ghana_operational_readiness_counts()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'pg_catalog','public','app'
as $ghana_operational_counts$
declare
  v_tenant uuid := app.current_tenant_id();
  v_role text := public.current_app_role();
begin
  if v_role not in ('system_admin','principal') then
    raise exception 'Only school leadership can read Ghana school metrics'
      using errcode='42501';
  end if;
  if v_tenant is null or
     (select count(*) from app.tenants) <> 1 or
     not exists (select 1 from app.tenants t where t.id=v_tenant) then
    raise exception 'Ghana readiness requires one verified isolated school'
      using errcode='42501';
  end if;

  -- Exactly the active nondeleted school data from the certified public schema.
  -- Do not include names, roll numbers, grades, identifiers or medical records.
  return jsonb_build_object(
    'students',(select count(*)::int from public.students s
      where s.deleted_at is null and s.status='active'),
    'teachers',(select count(*)::int from public.teachers t
      where t.deleted_at is null and t.active is true),
    'classes',(select count(*)::int from public.classes c
      where c.deleted_at is null and c.active is true),
    'assessment_schemes',(select count(*)::int from public.assessment_schemes a
      where a.deleted_at is null and a.active is true),
    'grading_scales',(select count(*)::int from public.grading_scales g
      where g.deleted_at is null),
    'subjects',(select count(*)::int from public.subjects s
      where s.deleted_at is null and s.active is true),
    'active_years',(select count(*)::int from public.academic_years y
      where y.deleted_at is null and y.is_active is true),
    'active_terms',(select count(*)::int from public.terms t
      where t.deleted_at is null and t.is_active is true)
  );
end;
$ghana_operational_counts$;

revoke all on function public.ghana_operational_readiness_counts() from public;
grant execute on function public.ghana_operational_readiness_counts()
  to edusentia_worker_runtime;

insert into app.schema_migrations(version)
values ('0097_ghana_readiness_operational_metrics')
on conflict do nothing;

commit;
