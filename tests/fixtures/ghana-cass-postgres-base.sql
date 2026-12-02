-- Disposable PostgreSQL 17 CASS test foundation. NEVER install in a school DB.
create schema app;
create schema auth;
create role edusentia_worker_runtime nologin;
create role ghana_qa_unprivileged nologin;

create table app.tenants (id uuid primary key,code text not null,settings jsonb not null default '{}'::jsonb);
create table app.schema_migrations (version text primary key);
create table public.students(id uuid primary key,deleted_at timestamptz);
create table public.school_settings (
 id uuid primary key, institution_type text not null,
 created_at timestamptz not null default now()
);

-- Mirrors the real Neon audit function signature and minimum runtime grants.
create schema audit;
create table audit.events (
 id bigint generated always as identity primary key,
 tenant_id uuid references app.tenants(id),
 actor_id uuid,
 action text not null,
 metadata jsonb not null default '{}'::jsonb
);
create or replace function audit.record_auth_event(
 p_tenant uuid,p_actor uuid,p_action text,p_metadata jsonb)
returns void language sql security definer
set search_path=audit,pg_catalog as $audit$
 insert into audit.events(tenant_id,actor_id,action,metadata)
 values(p_tenant,p_actor,p_action,coalesce(p_metadata,'{}'::jsonb))
$audit$;
revoke all on function audit.record_auth_event(uuid,uuid,text,jsonb) from public;
grant usage on schema audit to edusentia_worker_runtime;
grant execute on function audit.record_auth_event(uuid,uuid,text,jsonb)
 to edusentia_worker_runtime;

-- Synthetic-only academic structure used by the read-only 0095 candidate index.
-- Matches certified Supabase academic column relationships, not real school data.
create table public.academic_years (
 id uuid primary key,name text not null,start_date date,deleted_at timestamptz);
create table public.terms (
 id uuid primary key,academic_year_id uuid not null references public.academic_years(id),
 name text not null,sequence smallint not null,deleted_at timestamptz);
create table public.classes(
 id uuid primary key,name text not null,deleted_at timestamptz);
create table public.enrollments(
 id uuid primary key,student_id uuid not null references public.students(id),
 academic_year_id uuid not null references public.academic_years(id),
 class_id uuid not null references public.classes(id),deleted_at timestamptz);
create table public.student_reports(
 id uuid primary key,enrollment_id uuid not null references public.enrollments(id),
 term_id uuid not null references public.terms(id),
 status text not null,deleted_at timestamptz);
create table public.subjects(
 id uuid primary key,code text not null,name text not null);
create table public.assessment_schemes(id uuid primary key);
create table public.subject_results(
 id uuid primary key,report_id uuid not null references public.student_reports(id),
 subject_id uuid not null references public.subjects(id),
 scheme_id uuid references public.assessment_schemes(id));
create table public.assessment_components(
 id uuid primary key,scheme_id uuid not null references public.assessment_schemes(id));
create table public.assessment_score_entries(
 id uuid primary key,subject_result_id uuid not null references public.subject_results(id));

create or replace function app.current_tenant_id() returns uuid
language sql stable as $$
 select nullif(current_setting('test.tenant',true),'')::uuid
$$;
create or replace function app.current_user_id() returns uuid
language sql stable as $$
 select nullif(current_setting('test.actor',true),'')::uuid
$$;
create or replace function app.current_aal() returns smallint
language sql stable as $$
 select coalesce(nullif(current_setting('test.aal',true),'')::smallint,0)
$$;
create or replace function auth.uid() returns uuid
language sql stable as $$ select app.current_user_id() $$;
create or replace function public.current_app_role() returns text
language sql stable as $$ select nullif(current_setting('test.role',true),'') $$;
create or replace function public.license_read_allowed() returns boolean
language sql stable as $$ select true $$;
create or replace function public.license_write_allowed() returns boolean
language sql stable as $$ select true $$;
create or replace function public.require_license_feature(p text) returns void
language plpgsql stable as $$
begin
 if p<>'core_records' then raise exception 'Unexpected license feature'; end if;
end;
$$;
create or replace function public.require_sensitive_access() returns void
language plpgsql stable as $$
begin
 if app.current_aal()<2 then
   raise exception 'MFA required' using errcode='42501';
 end if;
end;
$$;
create or replace function public.can_view_student_history(p uuid) returns boolean
language sql stable as $$
 select p is not null and public.current_app_role() in ('system_admin','principal')
   and exists(select 1 from public.students where id=p)
$$;
create or replace function public.ghana_shs_profile_enabled() returns boolean
language sql stable as $$ select false $$;
create or replace function public.safe_uuid(value text) returns uuid
language plpgsql immutable as $$
begin
 return nullif(value,'')::uuid;
exception when invalid_text_representation then return null;
end;
$$;
create or replace function app.set_test_session(
 p_tenant uuid,p_actor uuid,p_role text,p_aal integer)
returns void language plpgsql as $$
begin
 perform set_config('test.tenant',p_tenant::text,true);
 perform set_config('test.actor',p_actor::text,true);
 perform set_config('test.role',p_role,true);
 perform set_config('test.aal',p_aal::text,true);
end;
$$;
create or replace function public.ghana_qa_assert(ok boolean,why text)
returns void language plpgsql as $$
begin
 if not coalesce(ok,false) then raise exception 'QA FAILED: %',why;end if;
end;
$$;

insert into app.tenants(id,code,settings) values
 ('00000000-0000-4000-8000-000000000001','SCHOOL_A',
  jsonb_build_object('ghana_standards',jsonb_build_object(
    'cassPilot',jsonb_build_object(
      'enabled',true,
      'policyReference','QA-SCHOOL-PRIVACY-POLICY-2027',
      'approvalReference','QA-SCHOOL-BOARD-DECISION-2027'))));
-- A second tenant belongs in a different isolated school database; the
-- nonexistent SCHOOL_B UUID is used to prove requests are rejected.
insert into public.students(id) values
 ('00000000-0000-4000-8000-000000000010');
insert into public.school_settings(id,institution_type) values
 ('00000000-0000-4000-8000-000000000020','senior_high');


-- Archived-form historical report and current-form report, both fake.
insert into public.academic_years(id,name,start_date)
values
('00000000-0000-4000-8000-000000000050','2024/2025','2024-09-01'),
('00000000-0000-4000-8000-000000000051','2025/2026','2025-09-01');
insert into public.terms(id,academic_year_id,name,sequence) values
('00000000-0000-4000-8000-000000000052','00000000-0000-4000-8000-000000000050','Term 1',1),
('00000000-0000-4000-8000-000000000053','00000000-0000-4000-8000-000000000051','Term 1',1);
insert into public.classes(id,name)
values('00000000-0000-4000-8000-000000000054','SHS Form 1');
insert into public.enrollments(id,student_id,academic_year_id,class_id)
values
('00000000-0000-4000-8000-000000000055','00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000050','00000000-0000-4000-8000-000000000054'),
('00000000-0000-4000-8000-000000000056','00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000051','00000000-0000-4000-8000-000000000054');
insert into public.student_reports(id,enrollment_id,term_id,status) values
('00000000-0000-4000-8000-000000000057','00000000-0000-4000-8000-000000000055','00000000-0000-4000-8000-000000000052','published'),
('00000000-0000-4000-8000-000000000058','00000000-0000-4000-8000-000000000056','00000000-0000-4000-8000-000000000053','draft');
insert into public.subjects(id,code,name)
values('00000000-0000-4000-8000-000000000059','ENG','English Language');
insert into public.assessment_schemes(id)
values('00000000-0000-4000-8000-000000000060');
insert into public.subject_results(id,report_id,subject_id,scheme_id)
values('00000000-0000-4000-8000-000000000061','00000000-0000-4000-8000-000000000057','00000000-0000-4000-8000-000000000059','00000000-0000-4000-8000-000000000060');
insert into public.assessment_components(id,scheme_id)
values
('00000000-0000-4000-8000-000000000062','00000000-0000-4000-8000-000000000060'),
('00000000-0000-4000-8000-000000000063','00000000-0000-4000-8000-000000000060');
insert into public.assessment_score_entries(id,subject_result_id)
values('00000000-0000-4000-8000-000000000064','00000000-0000-4000-8000-000000000061');
