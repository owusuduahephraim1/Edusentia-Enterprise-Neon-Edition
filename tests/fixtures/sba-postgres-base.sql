-- Synthetic PostgreSQL 17 foundation for 0100. Only in disposable CI.
-- Run after tests/fixtures/teacher-library-postgres-base.sql.
ALTER TABLE public.classes ADD COLUMN active boolean NOT NULL DEFAULT true;
ALTER TABLE public.classes ADD COLUMN class_teacher_id uuid;
ALTER TABLE public.subjects ADD COLUMN active boolean NOT NULL DEFAULT true;
ALTER TABLE public.subjects ADD COLUMN code text NOT NULL DEFAULT 'QA';

CREATE TABLE public.students(
  id uuid PRIMARY KEY,first_name text NOT NULL,middle_name text NOT NULL DEFAULT '',
  last_name text NOT NULL,admission_no text NOT NULL,status text NOT NULL DEFAULT 'active',
  deleted_at timestamptz
);
CREATE TABLE public.enrollments(
  id uuid PRIMARY KEY,student_id uuid NOT NULL REFERENCES public.students(id),
  academic_year_id uuid NOT NULL REFERENCES public.academic_years(id),
  class_id uuid NOT NULL REFERENCES public.classes(id),
  active boolean NOT NULL DEFAULT true,deleted_at timestamptz
);
CREATE TABLE public.assessment_schemes(
  id uuid PRIMARY KEY,name text NOT NULL,academic_year_id uuid,term_id uuid,class_id uuid,subject_id uuid,
  active boolean NOT NULL DEFAULT true,deleted_at timestamptz
);
CREATE TABLE public.assessment_components(
  id uuid PRIMARY KEY,scheme_id uuid NOT NULL REFERENCES public.assessment_schemes(id),
  name text NOT NULL,code text NOT NULL,maximum_score numeric NOT NULL,weight numeric NOT NULL,
  required boolean NOT NULL DEFAULT true,display_order integer NOT NULL DEFAULT 0
);
CREATE TABLE public.student_reports(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),enrollment_id uuid NOT NULL REFERENCES public.enrollments(id),
  term_id uuid NOT NULL REFERENCES public.terms(id),version integer NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'draft',deleted_at timestamptz,updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(enrollment_id,term_id)
);
CREATE TABLE public.subject_results(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),report_id uuid NOT NULL REFERENCES public.student_reports(id),
  subject_id uuid NOT NULL REFERENCES public.subjects(id),scheme_id uuid NOT NULL REFERENCES public.assessment_schemes(id),
  total_score numeric NOT NULL DEFAULT 0,grade text NOT NULL DEFAULT '',remark text NOT NULL DEFAULT '',
  teacher_initials text NOT NULL DEFAULT '',created_by uuid,updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(report_id,subject_id)
);
CREATE TABLE public.assessment_score_entries(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),subject_result_id uuid NOT NULL REFERENCES public.subject_results(id),
  component_id uuid NOT NULL REFERENCES public.assessment_components(id),
  raw_score numeric NOT NULL,weighted_score numeric NOT NULL DEFAULT 0,created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),UNIQUE(subject_result_id,component_id)
);
CREATE TABLE public.report_revisions(
  report_id uuid NOT NULL REFERENCES public.student_reports(id),version integer NOT NULL,
  snapshot jsonb NOT NULL,reason text NOT NULL DEFAULT '',actor_id uuid,
  PRIMARY KEY(report_id,version)
);
CREATE OR REPLACE FUNCTION public.is_official_subject_teacher_for_class(cl uuid,sb uuid,actor uuid)
RETURNS boolean LANGUAGE sql STABLE AS $f$
 SELECT EXISTS(SELECT 1 FROM public.class_subjects WHERE class_id=cl AND subject_id=sb
     AND teacher_id=actor AND active)
$f$;
CREATE OR REPLACE FUNCTION public.is_official_class_teacher_for_class(cl uuid,actor uuid)
RETURNS boolean LANGUAGE sql STABLE AS $f$
 SELECT EXISTS(SELECT 1 FROM public.classes WHERE id=cl AND class_teacher_id=actor AND active)
$f$;
CREATE OR REPLACE FUNCTION public.can_score_class_subject_scope(cl uuid,sb uuid,tr uuid)
RETURNS boolean LANGUAGE sql STABLE AS $f$
 SELECT public.is_official_subject_teacher_for_class(cl,sb,auth.uid()) OR
        public.is_official_class_teacher_for_class(cl,auth.uid())
$f$;
CREATE OR REPLACE FUNCTION public.can_score_class_subject_for_term(cl uuid,sb uuid,tr uuid)
RETURNS boolean LANGUAGE sql STABLE AS $f$
 SELECT public.can_score_class_subject_scope(cl,sb,tr)
$f$;
CREATE OR REPLACE FUNCTION public.resolve_assessment_scheme(cl uuid,sb uuid,yr uuid,tr uuid)
RETURNS uuid LANGUAGE sql STABLE AS $f$
 SELECT id FROM public.assessment_schemes WHERE active AND deleted_at IS NULL
   AND (class_id IS NULL OR class_id=cl) AND (subject_id IS NULL OR subject_id=sb)
   AND (academic_year_id IS NULL OR academic_year_id=yr) AND (term_id IS NULL OR term_id=tr)
 ORDER BY (class_id IS NOT NULL)::int DESC LIMIT 1
$f$;
CREATE OR REPLACE FUNCTION public.can_create_report_for_class_term(cl uuid,tr uuid)
RETURNS boolean LANGUAGE sql STABLE AS $f$
 SELECT EXISTS(SELECT 1 FROM public.class_subjects WHERE class_id=cl AND teacher_id=auth.uid())
$f$;
CREATE OR REPLACE FUNCTION public.can_score_subject(rid uuid,sid uuid)
RETURNS boolean LANGUAGE sql STABLE AS $f$
 SELECT EXISTS(SELECT 1 FROM public.student_reports r
  JOIN public.enrollments e ON e.id=r.enrollment_id
  JOIN public.class_subjects cs ON cs.class_id=e.class_id AND cs.subject_id=sid AND cs.teacher_id=auth.uid()
  WHERE r.id=rid AND r.status IN ('draft','returned'))
$f$;
CREATE OR REPLACE FUNCTION public.require_sensitive_access()
RETURNS void LANGUAGE plpgsql AS $f$ BEGIN
 IF coalesce(current_setting('test.assurance',true),'0')::int<2 THEN
   RAISE EXCEPTION 'MFA required' USING errcode='42501';
 END IF;
END $f$;
CREATE OR REPLACE FUNCTION public.save_report_card(payload jsonb,expected_version integer DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql AS $f$
DECLARE rid uuid;
BEGIN
 SELECT id INTO rid FROM public.student_reports
 WHERE enrollment_id=(payload->>'enrollment_id')::uuid AND term_id=(payload->>'term_id')::uuid;
 IF rid IS NULL THEN
   INSERT INTO public.student_reports(enrollment_id,term_id)
   VALUES((payload->>'enrollment_id')::uuid,(payload->>'term_id')::uuid)
   RETURNING id INTO rid;
 END IF;
 RETURN jsonb_build_object('report_id',rid);
END $f$;
CREATE OR REPLACE FUNCTION public.build_report_snapshot(rid uuid)
RETURNS jsonb LANGUAGE sql STABLE AS $f$
 SELECT jsonb_build_object('report_id',rid,'score_rows',
   (SELECT count(*) FROM public.assessment_score_entries e
     JOIN public.subject_results sr ON sr.id=e.subject_result_id WHERE sr.report_id=rid))
$f$;
CREATE OR REPLACE FUNCTION public.refresh_subject_result(srid uuid)
RETURNS void LANGUAGE plpgsql AS $f$
DECLARE value numeric;
BEGIN
 SELECT coalesce(sum(weighted_score),0) INTO value
   FROM public.assessment_score_entries WHERE subject_result_id=srid;
 UPDATE public.subject_results SET total_score=round(value,2),
   grade=CASE WHEN value>=80 THEN 'A' WHEN value>=70 THEN 'B' ELSE 'C' END,
   updated_at=now() WHERE id=srid;
END $f$;
CREATE OR REPLACE FUNCTION public.sba_fixture_prepare()
RETURNS trigger LANGUAGE plpgsql AS $f$
DECLARE maximum numeric; weight numeric;
BEGIN
 SELECT maximum_score,c.weight INTO maximum,weight FROM public.assessment_components c
 WHERE c.id=new.component_id;
 IF new.raw_score<0 OR new.raw_score>maximum THEN RAISE EXCEPTION 'Invalid mark';END IF;
 new.weighted_score:=round(new.raw_score/maximum*weight,2);
 RETURN new;
END $f$;
CREATE OR REPLACE FUNCTION public.sba_fixture_refresh()
RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN
 PERFORM public.refresh_subject_result(COALESCE(new.subject_result_id,old.subject_result_id));
 RETURN COALESCE(new,old);
END $f$;
CREATE TRIGGER sba_fixture_score_prepare BEFORE INSERT OR UPDATE ON public.assessment_score_entries
 FOR EACH ROW EXECUTE FUNCTION public.sba_fixture_prepare();
CREATE TRIGGER sba_fixture_score_refresh AFTER INSERT OR UPDATE OR DELETE ON public.assessment_score_entries
 FOR EACH ROW EXECUTE FUNCTION public.sba_fixture_refresh();

INSERT INTO public.students(id,first_name,last_name,admission_no) VALUES
 ('00000000-0000-4000-8000-000000000091','Synthetic','Learner One','QA-001'),
 ('00000000-0000-4000-8000-000000000092','Synthetic','Learner Two','QA-002');
INSERT INTO public.enrollments(id,student_id,academic_year_id,class_id) VALUES
 ('00000000-0000-4000-8000-000000000101',
  '00000000-0000-4000-8000-000000000091',
  '00000000-0000-4000-8000-000000000070',
  '00000000-0000-4000-8000-000000000050'),
 ('00000000-0000-4000-8000-000000000102',
  '00000000-0000-4000-8000-000000000092',
  '00000000-0000-4000-8000-000000000070',
  '00000000-0000-4000-8000-000000000050');
INSERT INTO public.assessment_schemes(id,name)
VALUES('00000000-0000-4000-8000-000000000110','QA 50:50 Scheme');
INSERT INTO public.assessment_components(id,scheme_id,name,code,maximum_score,weight,display_order)
SELECT ('00000000-0000-4000-8000-00000000011'||x.n)::uuid,
  '00000000-0000-4000-8000-000000000110',x.name,x.code,x.max_score,x.weight,x.n
FROM (VALUES
 (1,'Test 1','TEST1',20,10),
 (2,'Test 2','TEST2',20,10),
 (3,'Group Work','GROUP',40,20),
 (4,'Project Work','PROJECT',20,10),
 (5,'Exam','EXAM',100,50)
) x(n,name,code,max_score,weight);
