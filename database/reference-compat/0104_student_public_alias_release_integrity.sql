-- Internal, read-only release integrity attestation for immutable student aliases.
-- The deployment runtime must NOT receive direct access to private alias rows.
-- This function discloses a single Boolean and runs as the installer/owner role.
-- Install only after 0102 and 0103; no student, school or allocator data writes.
begin;

create or replace function app.verify_student_public_alias_release_integrity(
  expected_tenant_code text,
  expected_public_code text
) returns boolean
language sql stable security definer
set search_path=pg_catalog
as $attest$
  select
    -- Every certificate must be bound to the master-approved canonical school.
    (select count(*)=1 from public.school_settings ss
      where ss.tenant_code=expected_tenant_code
        and ss.public_school_code is not distinct from expected_public_code)
    and expected_tenant_code ~ '^[A-Z]{3}-[0-9]{6}$'
    and (expected_public_code is null
      or expected_public_code ~ '^[A-Z]{3}[0-9]{2}(-[0-9]{2,6})?$')
    and (select count(*)=3 from app.schema_migrations
      where version in (
        '0102_permanent_student_public_aliases',
        '0103_student_public_alias_backup_restore',
        '0104_student_public_alias_release_integrity'
      ))
    -- A forced-RLS table with a non-BYPASSRLS owner could otherwise make
    -- NOT EXISTS pass vacuously by hiding every issued alias. Fail closed.
    and (select r.rolbypassrls from pg_catalog.pg_class c
      join pg_catalog.pg_roles r on r.oid=c.relowner
      where c.oid='public.student_public_aliases'::regclass)
    and (select r.rolbypassrls from pg_catalog.pg_class c
      join pg_catalog.pg_roles r on r.oid=c.relowner
      where c.oid='public.student_public_alias_sequences'::regclass)
    and not exists (
      select 1
      from public.student_public_aliases a
      left join public.student_public_alias_sequences s
        on s.class_prefix=a.class_prefix
      left join public.school_settings ss
        on ss.public_school_code=a.school_code
      where s.class_prefix is null
        or s.last_number<a.serial_no
        or ss.tenant_code is null
        or ss.tenant_code is distinct from expected_tenant_code
        or a.school_code is distinct from expected_public_code
        or a.public_admission_no is distinct from
          (a.school_code||'-STU-'||a.class_prefix||a.serial_no::text)
    )
    -- New-school enrollments must not lack their permanent public code.
    -- Historical schools with no public code remain completely untouched.
    and (expected_public_code is null or not exists (
      select 1 from public.enrollments e
      where e.deleted_at is null and not exists (
        select 1 from public.student_public_aliases a
        where a.student_id=e.student_id
      )
    ));
$attest$;

revoke all on function app.verify_student_public_alias_release_integrity(text,text)
  from public;
grant execute on function app.verify_student_public_alias_release_integrity(text,text)
  to edusentia_runtime;

insert into app.schema_migrations(version)
values ('0104_student_public_alias_release_integrity')
on conflict do nothing;

commit;
