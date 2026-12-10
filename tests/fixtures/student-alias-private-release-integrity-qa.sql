\set ON_ERROR_STOP on
-- Disposable LOCAL PostgreSQL only. No real Neon tenant, user, or student data.
create role edusentia_owner nologin bypassrls;
create role edusentia_runtime nologin;
create role edusentia_worker_runtime nologin;
grant usage,create on schema public to edusentia_owner;
create schema app authorization edusentia_owner;
grant usage on schema app to edusentia_runtime;
set role edusentia_owner;
create table app.schema_migrations(version text primary key);
insert into app.schema_migrations(version) values
 ('0102_permanent_student_public_aliases'),
 ('0103_student_public_alias_backup_restore');
create table public.school_settings(
  tenant_code text primary key,
  public_school_code text
);
create table public.enrollments(
  student_id uuid not null,
  deleted_at timestamptz
);
create table public.student_public_alias_sequences(
  class_prefix text primary key,
  last_number bigint not null
);
create table public.student_public_aliases(
  student_id uuid primary key,
  public_admission_no text not null unique,
  school_code text not null,
  class_prefix text not null,
  serial_no bigint not null,
  unique(school_code,class_prefix,serial_no)
);
alter table public.student_public_aliases enable row level security;
alter table public.student_public_aliases force row level security;
alter table public.student_public_alias_sequences enable row level security;
alter table public.student_public_alias_sequences force row level security;
revoke all on public.student_public_aliases from public,edusentia_runtime,edusentia_worker_runtime;
revoke all on public.student_public_alias_sequences from public,edusentia_runtime,edusentia_worker_runtime;

-- Exercise the exact production migration file under the isolated installer role.
\i database/reference-compat/0104_student_public_alias_release_integrity.sql

do $qa$
begin
 if not has_function_privilege('edusentia_runtime',
      'app.verify_student_public_alias_release_integrity(text,text)','EXECUTE')
   or has_function_privilege('edusentia_worker_runtime',
      'app.verify_student_public_alias_release_integrity(text,text)','EXECUTE')
   or has_table_privilege('edusentia_runtime','public.student_public_aliases','SELECT')
 then raise exception 'FAIL: private attestation ACL or direct table read permission';end if;
 if (select count(*) from app.schema_migrations
       where version='0104_student_public_alias_release_integrity')<>1
 then raise exception 'FAIL: migration attestation missing';end if;
end $qa$;

-- Historical school: zero public aliases and permanent canonical code only.
insert into public.school_settings(tenant_code,public_school_code)
 values('NIS-000001',null);
do $qa$
begin
 if app.verify_student_public_alias_release_integrity('NIS-000001',null) is not true
   or app.verify_student_public_alias_release_integrity('NIS-000001','NIS26') is not false
 then raise exception 'FAIL: historic school identity boundary';end if;
end $qa$;

delete from public.school_settings;
insert into public.school_settings(tenant_code,public_school_code)
 values('WWM-000001','WWM26');
insert into public.enrollments(student_id,deleted_at)
 values ('11111111-1111-4111-8111-111111111111',null);
insert into public.student_public_alias_sequences(class_prefix,last_number)
 values('BS',4);
insert into public.student_public_aliases
 (student_id,public_admission_no,school_code,class_prefix,serial_no)
 values('11111111-1111-4111-8111-111111111111','WWM26-STU-BS4','WWM26','BS',4);
do $qa$
begin
 if app.verify_student_public_alias_release_integrity('WWM-000001','WWM26') is not true
    or app.verify_student_public_alias_release_integrity('WWM-000001','OTHER') is not false
    or app.verify_student_public_alias_release_integrity('NIS-000001','WWM26') is not false
 then raise exception 'FAIL: active new-school alias and control-plane binding';end if;
end $qa$;

update public.student_public_alias_sequences set last_number=3 where class_prefix='BS';
do $qa$
begin
 if app.verify_student_public_alias_release_integrity('WWM-000001','WWM26') is not false
 then raise exception 'FAIL: rewound alias allocator was accepted';end if;
end $qa$;
update public.student_public_alias_sequences set last_number=4 where class_prefix='BS';

update public.student_public_aliases set public_admission_no='WWM26-STU-BS5';
do $qa$
begin
 if app.verify_student_public_alias_release_integrity('WWM-000001','WWM26') is not false
 then raise exception 'FAIL: malformed alias string was accepted';end if;
end $qa$;
update public.student_public_aliases set public_admission_no='WWM26-STU-BS4';

update public.student_public_aliases set school_code='OTHER';
do $qa$
begin
 if app.verify_student_public_alias_release_integrity('WWM-000001','WWM26') is not false
 then raise exception 'FAIL: mismatched issued school identity was accepted';end if;
end $qa$;
update public.student_public_aliases set school_code='WWM26';

insert into public.enrollments(student_id,deleted_at)
 values('22222222-2222-4222-8222-222222222222',null);
do $qa$
begin
 if app.verify_student_public_alias_release_integrity('WWM-000001','WWM26') is not false
 then raise exception 'FAIL: missing active enrolment alias was accepted';end if;
end $qa$;
delete from public.enrollments
 where student_id='22222222-2222-4222-8222-222222222222';
do $qa$
begin
 if app.verify_student_public_alias_release_integrity('WWM-000001','WWM26') is not true
 then raise exception 'FAIL: valid alias release was rejected after negative controls';end if;
end $qa$;
reset role;
select 'PASS: isolated private student alias attestation, ACLs and negative controls' as result;
