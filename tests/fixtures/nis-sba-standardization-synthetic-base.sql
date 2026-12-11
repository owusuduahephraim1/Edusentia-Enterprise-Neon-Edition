-- Disposable PostgreSQL 17 only. Exact NIS code/IDs are synthetic mirrors,
-- NOT exported production records. No real learner names are present.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE SCHEMA app;
CREATE SCHEMA auth;
CREATE ROLE edusentia_worker_runtime NOLOGIN;
CREATE TABLE app.tenants(id uuid PRIMARY KEY,code text NOT NULL);
CREATE OR REPLACE FUNCTION app.current_tenant_id() RETURNS uuid LANGUAGE sql STABLE
AS $$SELECT nullif(current_setting('test.tenant',true),'')::uuid$$;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE
AS $$SELECT nullif(current_setting('test.actor',true),'')::uuid$$;
CREATE OR REPLACE FUNCTION public.current_app_role() RETURNS text LANGUAGE sql STABLE
AS $$SELECT current_setting('test.role',true)$$;
CREATE OR REPLACE FUNCTION public.require_sensitive_access() RETURNS void LANGUAGE plpgsql
AS $$BEGIN IF coalesce(current_setting('test.assurance',true),'0')::int<2
THEN RAISE EXCEPTION 'MFA required' USING errcode='42501';END IF;END$$;
CREATE OR REPLACE FUNCTION public.license_write_allowed() RETURNS boolean
LANGUAGE sql STABLE AS $$SELECT true$$;
CREATE OR REPLACE FUNCTION public.safe_uuid(text) RETURNS uuid LANGUAGE plpgsql
AS $$BEGIN RETURN $1::uuid;EXCEPTION WHEN OTHERS THEN RETURN NULL;END$$;

CREATE TABLE public.academic_years(id uuid PRIMARY KEY,name text,deleted_at timestamptz);
CREATE TABLE public.terms(id uuid PRIMARY KEY,academic_year_id uuid,name text,deleted_at timestamptz);
CREATE TABLE public.classes(id uuid PRIMARY KEY,name text,active boolean,deleted_at timestamptz,level_order integer);
CREATE TABLE public.subjects(id uuid PRIMARY KEY,name text,active boolean,deleted_at timestamptz);
CREATE TABLE public.class_subjects(class_id uuid,subject_id uuid,active boolean);
CREATE TABLE public.enrollments(id uuid PRIMARY KEY,class_id uuid,academic_year_id uuid);
CREATE TABLE public.assessment_schemes(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),name text NOT NULL,
 academic_year_id uuid,term_id uuid,class_id uuid,subject_id uuid,
 active boolean NOT NULL DEFAULT true,deleted_at timestamptz,created_by uuid);
CREATE TABLE public.assessment_components(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),scheme_id uuid NOT NULL,
 name text,code text,maximum_score numeric,weight numeric,display_order integer,required boolean);
CREATE TABLE public.student_reports(
 id uuid PRIMARY KEY,enrollment_id uuid,term_id uuid,status text,deleted_at timestamptz);
CREATE TABLE public.subject_results(
 id uuid PRIMARY KEY,report_id uuid,subject_id uuid,scheme_id uuid,total_score numeric);
CREATE TABLE public.assessment_score_entries(
 id uuid PRIMARY KEY,subject_result_id uuid,component_id uuid,raw_score numeric,weighted_score numeric);
CREATE TABLE public.sba_entry_scopes(
 tenant_id uuid,term_id uuid,class_id uuid,subject_id uuid,
 scheme_id uuid,component_signature text,approved_by uuid,approved_at timestamptz DEFAULT now(),
 PRIMARY KEY(tenant_id,term_id,class_id,subject_id));
CREATE TABLE public.sba_score_submissions(
 tenant_id uuid,term_id uuid,class_id uuid,subject_id uuid,status text);
CREATE OR REPLACE FUNCTION public.resolve_assessment_scheme(
 cl uuid,sb uuid,yr uuid,tr uuid) RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT id FROM public.assessment_schemes WHERE active AND deleted_at IS NULL
 AND (class_id IS NULL OR class_id=cl) AND (subject_id IS NULL OR subject_id=sb)
 AND (academic_year_id IS NULL OR academic_year_id=yr) AND (term_id IS NULL OR term_id=tr)
 ORDER BY (class_id IS NOT NULL)::int DESC,(subject_id IS NOT NULL)::int DESC LIMIT 1
$$;

INSERT INTO app.tenants VALUES('00000000-0000-4000-8000-000000000010','NIS-000001');
INSERT INTO public.academic_years VALUES('accc7c8d-6402-40b6-84c8-e534e0e4dbd0','2026/2027',NULL);
INSERT INTO public.terms VALUES('76b04d5e-175d-40ef-90b3-9f55c8c4d0e6','accc7c8d-6402-40b6-84c8-e534e0e4dbd0','Term 1',NULL);
INSERT INTO public.classes VALUES
 ('20f45304-8b2e-407d-91fe-eb3a7f660fa4','Basic 3',true,NULL,7),
 ('00000000-0000-4000-8000-000000000084','Basic 4',true,NULL,8),
 ('00000000-0000-4000-8000-000000000085','Basic 5',true,NULL,9),
 ('00000000-0000-4000-8000-000000000086','Basic 6',true,NULL,10);
INSERT INTO public.subjects VALUES
 ('76951cf8-63d6-4b05-93d5-8d4746d6ca19','Computing (ICT)',true,NULL),
 ('00000000-0000-4000-8000-000000000091','English Language',true,NULL),
 ('00000000-0000-4000-8000-000000000092','Religious & Moral Education (RME)',true,NULL);
INSERT INTO public.class_subjects VALUES
 ('20f45304-8b2e-407d-91fe-eb3a7f660fa4','76951cf8-63d6-4b05-93d5-8d4746d6ca19',true),
 ('20f45304-8b2e-407d-91fe-eb3a7f660fa4','00000000-0000-4000-8000-000000000091',true),
 ('00000000-0000-4000-8000-000000000084','76951cf8-63d6-4b05-93d5-8d4746d6ca19',true),
 ('00000000-0000-4000-8000-000000000085','00000000-0000-4000-8000-000000000092',true),
 ('00000000-0000-4000-8000-000000000086','76951cf8-63d6-4b05-93d5-8d4746d6ca19',true);
INSERT INTO public.enrollments VALUES
 ('00000000-0000-4000-8000-0000000000e1','20f45304-8b2e-407d-91fe-eb3a7f660fa4','accc7c8d-6402-40b6-84c8-e534e0e4dbd0'),
 ('00000000-0000-4000-8000-0000000000e4','00000000-0000-4000-8000-000000000086','accc7c8d-6402-40b6-84c8-e534e0e4dbd0');
INSERT INTO public.assessment_schemes(id,name) VALUES
 ('00000000-0000-4000-8000-0000000000b1','Synthetic legacy school global 50/50');
INSERT INTO public.assessment_schemes(
 id,name,academic_year_id,term_id,class_id,subject_id,active)
 VALUES('4609e4b5-fdfa-4e52-a04b-b421cf7059c9','Synthetic NIS Basic 3 Computing',
 'accc7c8d-6402-40b6-84c8-e534e0e4dbd0',
 '76b04d5e-175d-40ef-90b3-9f55c8c4d0e6',
 '20f45304-8b2e-407d-91fe-eb3a7f660fa4',
 '76951cf8-63d6-4b05-93d5-8d4746d6ca19',true);
INSERT INTO public.assessment_components(scheme_id,name,code,maximum_score,weight,display_order,required)
VALUES
 ('00000000-0000-4000-8000-0000000000b1','Continuous Assessment','CA',50,50,1,true),
 ('00000000-0000-4000-8000-0000000000b1','Exam','EXAM',50,50,2,true),
 ('4609e4b5-fdfa-4e52-a04b-b421cf7059c9','Class Test 1','TEST1',20,10,1,true),
 ('4609e4b5-fdfa-4e52-a04b-b421cf7059c9','Class Test 2','TEST2',20,10,2,true),
 ('4609e4b5-fdfa-4e52-a04b-b421cf7059c9','Group Work','GROUP',40,20,3,true),
 ('4609e4b5-fdfa-4e52-a04b-b421cf7059c9','Project Work','PROJECT',20,10,4,true),
 ('4609e4b5-fdfa-4e52-a04b-b421cf7059c9','End-of-Term Examination','EXAM',100,50,5,true);
INSERT INTO public.student_reports VALUES
 ('00000000-0000-4000-8000-0000000000f1','00000000-0000-4000-8000-0000000000e1','76b04d5e-175d-40ef-90b3-9f55c8c4d0e6','draft',NULL),
 ('00000000-0000-4000-8000-0000000000f4','00000000-0000-4000-8000-0000000000e4','76b04d5e-175d-40ef-90b3-9f55c8c4d0e6','approved',NULL);
INSERT INTO public.subject_results VALUES
 ('00000000-0000-4000-8000-0000000000a1','00000000-0000-4000-8000-0000000000f1','00000000-0000-4000-8000-000000000091','00000000-0000-4000-8000-0000000000b1',0);
INSERT INTO public.assessment_score_entries VALUES
 ('00000000-0000-4000-8000-0000000000a2','00000000-0000-4000-8000-0000000000a1',
 (SELECT id FROM public.assessment_components WHERE scheme_id='00000000-0000-4000-8000-0000000000b1'::uuid AND code='CA'),0,0);
INSERT INTO public.sba_entry_scopes(
 tenant_id,term_id,class_id,subject_id,scheme_id,component_signature,approved_by)
 SELECT '00000000-0000-4000-8000-000000000010'::uuid,
 '76b04d5e-175d-40ef-90b3-9f55c8c4d0e6'::uuid,
 cs.class_id,cs.subject_id,
 (SELECT public.resolve_assessment_scheme(cs.class_id,cs.subject_id,
   'accc7c8d-6402-40b6-84c8-e534e0e4dbd0'::uuid,
   '76b04d5e-175d-40ef-90b3-9f55c8c4d0e6'::uuid)),
 (SELECT md5(coalesce(jsonb_agg(jsonb_build_array(ac.id,ac.code::text,
    ac.maximum_score,ac.weight,ac.required) ORDER BY ac.display_order,ac.id)::text,'[]'))
  FROM public.assessment_components ac
  WHERE ac.scheme_id=public.resolve_assessment_scheme(cs.class_id,cs.subject_id,
   'accc7c8d-6402-40b6-84c8-e534e0e4dbd0'::uuid,
   '76b04d5e-175d-40ef-90b3-9f55c8c4d0e6'::uuid)),
 '00000000-0000-4000-8000-000000000020'::uuid
 FROM public.class_subjects cs;
SELECT set_config('test.tenant','00000000-0000-4000-8000-000000000010',false);
SELECT set_config('test.actor','00000000-0000-4000-8000-000000000020',false);
SELECT set_config('test.role','system_admin',false);
SELECT set_config('test.assurance','2',false);
