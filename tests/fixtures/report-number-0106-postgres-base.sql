-- Synthetic PostgreSQL 17 fixture reproducing the Nipe #3 report-number gap.
CREATE SCHEMA app;
CREATE TABLE app.schema_migrations(version text primary key);
CREATE TABLE public.school_settings(id uuid primary key,report_number_prefix text);
CREATE TABLE public.academic_years(id uuid primary key,name text not null);
CREATE TABLE public.terms(id uuid primary key,academic_year_id uuid not null);
CREATE TABLE public.student_reports(
 id uuid primary key,term_id uuid not null,
 report_number text unique,deleted_at timestamptz,created_at timestamptz default now()
);
INSERT INTO public.school_settings(id,report_number_prefix)
 VALUES('00000000-0000-4000-8000-000000000001','SCH');
INSERT INTO public.academic_years(id,name)
 VALUES('00000000-0000-4000-8000-000000000002','2026/2027');
INSERT INTO public.terms(id,academic_year_id)
 VALUES('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000002');
-- Five reports with historical numbers 1,2,4,5,6. The old COUNT+1
-- allocator tried 000006 again, failing the report_number unique constraint.
INSERT INTO public.student_reports(id,term_id,report_number)
 SELECT ('10000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,
   '00000000-0000-4000-8000-000000000003'::uuid,
   'SCH-20262027-'||lpad(i::text,6,'0')
 FROM generate_series(1,6) i WHERE i<>3;
CREATE TEMP TABLE original_reports AS
 SELECT id,report_number,deleted_at,created_at FROM public.student_reports;
