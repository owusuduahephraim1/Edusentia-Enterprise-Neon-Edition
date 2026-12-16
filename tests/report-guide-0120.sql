CREATE SCHEMA auth;
CREATE SCHEMA app;
CREATE TABLE app.schema_migrations(version text PRIMARY KEY);
CREATE TABLE public.student_reports(id uuid,status text,deleted_at timestamptz);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS 'select gen_random_uuid()';
CREATE FUNCTION public.can_view_report(uuid) RETURNS boolean LANGUAGE sql AS 'select true';
CREATE FUNCTION public.resolve_report_grading_guide(uuid) RETURNS jsonb LANGUAGE sql AS 'select jsonb_build_object(''rows'',jsonb_build_array(1))';
CREATE OR REPLACE FUNCTION public.get_report_grading_guide(target_report_id uuid DEFAULT NULL::uuid, target_enrollment_id uuid DEFAULT NULL::uuid, target_term_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  v_report public.student_reports;
  v_class_id uuid;
  v_year_id uuid;
  v_snapshot jsonb;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
  if target_report_id is not null then
    if not public.can_view_report(target_report_id) then raise exception 'Access denied' using errcode='42501'; end if;
    select r.* into v_report from public.student_reports r where r.id=target_report_id and r.deleted_at is null;
    if v_report.id is null then raise exception 'Report not found'; end if;
    if v_report.status in ('submitted','class_reviewed','approved','published')
       and jsonb_typeof(v_report.grading_scale_snapshot)='object'
       and jsonb_array_length(coalesce(v_report.grading_scale_snapshot->'rows','[]'::jsonb))>0 then
      return v_report.grading_scale_snapshot;
    end if;
    return public.resolve_report_grading_guide(v_report.id);
  end if;
  if target_enrollment_id is null or target_term_id is null then
    raise exception 'Report, enrolment, or term scope is required';
  end if;
  select e.class_id,e.academic_year_id into v_class_id,v_year_id
  from public.enrollments e
  where e.id=target_enrollment_id and e.deleted_at is null;
  if v_class_id is null then raise exception 'Enrolment not found'; end if;
  if not public.can_create_report_for_class_term(v_class_id,target_term_id) then
    raise exception 'Access denied' using errcode='42501';
  end if;
  if not exists(
    select 1 from public.terms t
    where t.id=target_term_id and t.academic_year_id=v_year_id and t.deleted_at is null
  ) then raise exception 'Term and enrolment academic year do not match'; end if;
  return public.resolve_grading_guide(v_year_id,v_class_id);
end $function$
;
INSERT INTO student_reports VALUES('11111111-1111-4111-8111-111111111111','draft',null);
DO $$ BEGIN
 BEGIN PERFORM get_report_grading_guide('11111111-1111-4111-8111-111111111111'); RAISE EXCEPTION 'expected missing field';
 EXCEPTION WHEN undefined_column THEN NULL; END;
END $$;
-- MIGRATION
DO $$ BEGIN
 ASSERT get_report_grading_guide('11111111-1111-4111-8111-111111111111')->'rows'='[1]'::jsonb;
 UPDATE student_reports SET status='published';
 ASSERT get_report_grading_guide('11111111-1111-4111-8111-111111111111')->'rows'='[1]'::jsonb;
END $$;
ALTER TABLE student_reports ADD COLUMN grading_scale_snapshot jsonb DEFAULT '{"rows":[2]}';
DO $$ BEGIN
 ASSERT get_report_grading_guide('11111111-1111-4111-8111-111111111111')->'rows'='[2]'::jsonb;
END $$;
CREATE OR REPLACE FUNCTION public.can_view_report(uuid) RETURNS boolean LANGUAGE sql AS 'select false';
DO $$ BEGIN
 BEGIN PERFORM get_report_grading_guide('11111111-1111-4111-8111-111111111111'); RAISE EXCEPTION 'unexpected access';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
