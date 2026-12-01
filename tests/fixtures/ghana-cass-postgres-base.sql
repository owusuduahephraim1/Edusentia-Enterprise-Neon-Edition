-- Disposable PostgreSQL 17 CASS test foundation. NEVER install in a school DB.
create schema app;
create schema auth;
create role edusentia_worker_runtime nologin;

create table app.tenants (id uuid primary key,code text not null);
create table app.schema_migrations (version text primary key);
create table public.students(id uuid primary key,deleted_at timestamptz);
create table public.school_settings (
 id uuid primary key, institution_type text not null,
 created_at timestamptz not null default now()
);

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
 p_tenant uuid,p_actor uuid,p_role text,p_aal smallint)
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

insert into app.tenants(id,code) values
 ('00000000-0000-4000-8000-000000000001','SCHOOL_A'),
 ('00000000-0000-4000-8000-000000000002','SCHOOL_B');
insert into public.students(id) values
 ('00000000-0000-4000-8000-000000000010');
insert into public.school_settings(id,institution_type) values
 ('00000000-0000-4000-8000-000000000020','senior_high');
