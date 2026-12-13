-- PostgreSQL 17 synthetic acceptance for the production protected subject-results trigger.
-- Run AFTER sba-postgres-integration-test.sql, in a separate SQL statement/transaction.
-- Exercises newly added subjects on already existing learner reports in TWO classes.
-- No real learners, school data, or production access is permitted here.

CREATE OR REPLACE FUNCTION public.sba_fixture_protect_report_child()
RETURNS trigger LANGUAGE plpgsql AS $guard$
BEGIN
  IF coalesce(current_setting('app.report_write',true),'') <> 'on' AND auth.uid() IS NOT NULL THEN
    RAISE EXCEPTION 'Report records must be changed through the report workflow'
      USING errcode='42501';
  END IF;
  RETURN NEW;
END
$guard$;
CREATE TRIGGER sba_fixture_protect_subject_results
  BEFORE INSERT OR UPDATE ON public.subject_results
  FOR EACH ROW EXECUTE FUNCTION public.sba_fixture_protect_report_child();

-- Add the missing teacher assignments for distinct class/subject combinations.
INSERT INTO public.class_subjects(class_id,subject_id,teacher_id) VALUES
 ('00000000-0000-4000-8000-000000000050',
  '00000000-0000-4000-8000-000000000061',
  '00000000-0000-4000-8000-000000000020'),
 ('00000000-0000-4000-8000-000000000051',
  '00000000-0000-4000-8000-000000000060',
  '00000000-0000-4000-8000-000000000020');

DO $test$
DECLARE
  tenant constant uuid:='00000000-0000-4000-8000-000000000010';
  teacher constant uuid:='00000000-0000-4000-8000-000000000020';
  principal constant uuid:='00000000-0000-4000-8000-000000000030';
  termid constant uuid:='00000000-0000-4000-8000-000000000080';
  schemeid constant uuid:='00000000-0000-4000-8000-000000000110';
  componentid constant uuid:='00000000-0000-4000-8000-000000000111';
  class_a constant uuid:='00000000-0000-4000-8000-000000000050';
  class_b constant uuid:='00000000-0000-4000-8000-000000000051';
  subject_a constant uuid:='00000000-0000-4000-8000-000000000061';
  subject_b constant uuid:='00000000-0000-4000-8000-000000000060';
  enrollment_a constant uuid:='00000000-0000-4000-8000-000000000101';
  enrollment_b constant uuid:='00000000-0000-4000-8000-000000000103';
  scopejson jsonb;
  preview jsonb;
  response jsonb;
  old_version int;
  rowid uuid;
  v_class uuid;
  v_subject uuid;
  v_enrollment uuid;
  v_request uuid;
  v_score numeric;
BEGIN
  -- Each pair deliberately represents an *existing* report and a *new* subject.
  FOR v_class,v_subject,v_enrollment,v_request,v_score IN
    SELECT * FROM (VALUES
      (class_a,subject_a,enrollment_a,'00000000-0000-4000-8000-0000000002a1'::uuid,17::numeric),
      (class_b,subject_b,enrollment_b,'00000000-0000-4000-8000-0000000002a2'::uuid,12::numeric)
    ) x(cl,sb,en,req,score)
  LOOP
    scopejson:=jsonb_build_object('term_id',termid,'class_id',v_class,'subject_id',v_subject);
    PERFORM app.set_request_context(tenant,principal,'system_admin',2::smallint);
    preview:=public.sba_workspace('preview_scope',scopejson);
    IF preview->>'scheme_id' IS DISTINCT FROM schemeid::text THEN
      RAISE EXCEPTION 'A tested class scope did not resolve the expected school scheme';
    END IF;
    response:=public.sba_workspace('configure',scopejson||jsonb_build_object(
      'enabled',true,'expected_scheme_id',schemeid,
      'expected_signature',preview->>'component_signature',
      'policy_note','Approved synthetic multi-class and multi-subject regression scope'));
    IF response->>'enabled'<>'true' THEN RAISE EXCEPTION 'Synthetic scope approval failed'; END IF;

    SELECT r.id,r.version INTO rowid,old_version
      FROM public.student_reports r
      WHERE r.enrollment_id=v_enrollment AND r.term_id=termid AND r.deleted_at IS NULL;
    IF rowid IS NULL OR EXISTS(SELECT 1 FROM public.subject_results sr
                              WHERE sr.report_id=rowid AND sr.subject_id=v_subject) THEN
      RAISE EXCEPTION 'Expected an existing report without this subject result';
    END IF;
    -- Fresh API requests have no report_write session bypass. This protected
    -- trigger must pass only when SBA sets its marker BEFORE inserting the child.
    PERFORM app.set_request_context(tenant,teacher,'subject_teacher',1::smallint);
    PERFORM set_config('app.report_write','off',true);
    PERFORM set_config('app.sba_canonical_write','off',true);
    response:=public.sba_workspace('save',scopejson||jsonb_build_object(
       'enrollment_id',v_enrollment,'expected_version',old_version,
       'request_id',v_request,'components',jsonb_build_array(
         jsonb_build_object('component_id',componentid,'raw_score',v_score))));
    IF response->>'saved' <> 'true' OR (response->>'report_version')::int<>old_version+1 THEN
      RAISE EXCEPTION 'Existing report subject SBA write was not saved';
    END IF;
    IF NOT EXISTS(SELECT 1 FROM public.assessment_score_entries e
       JOIN public.subject_results sr ON sr.id=e.subject_result_id
       WHERE sr.report_id=rowid AND sr.subject_id=v_subject
         AND e.component_id=componentid AND e.raw_score=v_score) THEN
      RAISE EXCEPTION 'New subject marks are missing after saved response';
    END IF;
    IF (SELECT count(*) FROM public.student_reports WHERE id=rowid)<>1 THEN
      RAISE EXCEPTION 'A second report was incorrectly created';
    END IF;
  END LOOP;
  -- Existing class B Science score must remain untouched by adding Mathematics.
  IF NOT EXISTS(SELECT 1 FROM public.assessment_score_entries se
    JOIN public.subject_results sr ON sr.id=se.subject_result_id
    JOIN public.student_reports r ON r.id=sr.report_id
    WHERE r.enrollment_id=enrollment_b
      AND sr.subject_id=subject_a AND se.component_id=componentid AND se.raw_score=7) THEN
    RAISE EXCEPTION 'Existing saved marks changed when another subject was added';
  END IF;
  RAISE NOTICE 'SBA guard acceptance passed: two classes, two new subject results, existing reports, preserved historic marks';
END
$test$;
