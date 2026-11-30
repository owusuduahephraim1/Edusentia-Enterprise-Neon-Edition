-- Synthetic-only PostgreSQL 17 base schema for Teacher Library migration tests.
-- DO NOT install this minimal fixture in a school, production or shared database.
CREATE SCHEMA IF NOT EXISTS app;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
DO $role$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='edusentia_worker_runtime') THEN
    CREATE ROLE edusentia_worker_runtime NOLOGIN;
  END IF;
END $role$;

CREATE TABLE app.schema_migrations(version text PRIMARY KEY);
CREATE TABLE app.tenants(id uuid PRIMARY KEY,code text NOT NULL,name text NOT NULL);
CREATE TABLE public.profiles(id uuid PRIMARY KEY,full_name text NOT NULL);
CREATE TABLE public.academic_years(
  id uuid PRIMARY KEY,name text NOT NULL,is_active boolean NOT NULL DEFAULT true,
  start_date date NOT NULL,end_date date NOT NULL,deleted_at timestamptz
);
CREATE TABLE public.terms(
  id uuid PRIMARY KEY,academic_year_id uuid NOT NULL REFERENCES public.academic_years(id),
  name text NOT NULL,start_date date NOT NULL,end_date date NOT NULL,
  is_active boolean NOT NULL DEFAULT true,deleted_at timestamptz
);
CREATE TABLE public.classes(id uuid PRIMARY KEY,name text NOT NULL,deleted_at timestamptz);
CREATE TABLE public.subjects(id uuid PRIMARY KEY,name text NOT NULL,deleted_at timestamptz);
CREATE TABLE public.class_subjects(
  class_id uuid NOT NULL REFERENCES public.classes(id),
  subject_id uuid NOT NULL REFERENCES public.subjects(id),
  teacher_id uuid NOT NULL REFERENCES public.profiles(id),
  active boolean NOT NULL DEFAULT true,
  PRIMARY KEY(class_id,subject_id)
);
CREATE TABLE public.teachers(
  profile_id uuid PRIMARY KEY REFERENCES public.profiles(id),
  first_name text NOT NULL,last_name text NOT NULL,deleted_at timestamptz
);

CREATE OR REPLACE FUNCTION app.set_request_context(
  tenant_id uuid,actor_id uuid,app_role text,assurance_level smallint
) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  PERFORM set_config('test.tenant_id',tenant_id::text,true);
  PERFORM set_config('test.actor_id',actor_id::text,true);
  PERFORM set_config('test.role',app_role,true);
  PERFORM set_config('test.assurance',assurance_level::text,true);
END $f$;
CREATE OR REPLACE FUNCTION app.current_tenant_id() RETURNS uuid
LANGUAGE sql STABLE AS $f$
  SELECT nullif(current_setting('test.tenant_id',true),'')::uuid
$f$;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$
  SELECT nullif(current_setting('test.actor_id',true),'')::uuid
$f$;
CREATE OR REPLACE FUNCTION public.current_app_role() RETURNS text
LANGUAGE sql STABLE AS $f$
  SELECT nullif(current_setting('test.role',true),'')
$f$;
CREATE OR REPLACE FUNCTION public.license_write_allowed() RETURNS boolean
LANGUAGE sql STABLE AS $f$ SELECT true $f$;
CREATE OR REPLACE FUNCTION public.safe_uuid(value text) RETURNS uuid
LANGUAGE plpgsql IMMUTABLE AS $f$
BEGIN
  RETURN nullif(value,'')::uuid;
EXCEPTION WHEN invalid_text_representation THEN RETURN NULL;
END $f$;

-- Two QA principals and a synthetic teacher; never copy production pupils
-- or existing credential hashes into this local PostgreSQL container.
INSERT INTO app.tenants(id,code,name)
VALUES('00000000-0000-4000-8000-000000000010','QA_NIS','QA Synthetic School');
INSERT INTO public.profiles(id,full_name) VALUES
 ('00000000-0000-4000-8000-000000000020','QA Teacher'),
 ('00000000-0000-4000-8000-000000000030','QA Principal'),
 ('00000000-0000-4000-8000-000000000040','QA Unassigned Teacher');
INSERT INTO public.academic_years(id,name,start_date,end_date)
VALUES ('00000000-0000-4000-8000-000000000070','2026/2027','2026-09-01','2027-08-31');
INSERT INTO public.terms(id,academic_year_id,name,start_date,end_date)
VALUES ('00000000-0000-4000-8000-000000000080',
 '00000000-0000-4000-8000-000000000070','Term 1','2026-09-01','2026-12-18');
INSERT INTO public.classes(id,name) VALUES
 ('00000000-0000-4000-8000-000000000050','QA Basic 3'),
 ('00000000-0000-4000-8000-000000000051','QA Basic 4');
INSERT INTO public.subjects(id,name) VALUES
 ('00000000-0000-4000-8000-000000000060','QA Mathematics'),
 ('00000000-0000-4000-8000-000000000061','QA Science');
INSERT INTO public.class_subjects(class_id,subject_id,teacher_id) VALUES
 ('00000000-0000-4000-8000-000000000050',
  '00000000-0000-4000-8000-000000000060',
  '00000000-0000-4000-8000-000000000020'),
 ('00000000-0000-4000-8000-000000000051',
  '00000000-0000-4000-8000-000000000061',
  '00000000-0000-4000-8000-000000000020');
INSERT INTO public.teachers(profile_id,first_name,last_name)
VALUES ('00000000-0000-4000-8000-000000000020','QA','Teacher');
