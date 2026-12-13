INSERT INTO public.student_reports(id,term_id)
 VALUES('30000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000003');
UPDATE public.student_reports
 SET report_number=public.generate_report_number(id)
 WHERE id='30000000-0000-4000-8000-000000000001';
DO $qa$
BEGIN
  IF NOT EXISTS(
    SELECT 1 FROM public.student_reports
    WHERE id='30000000-0000-4000-8000-000000000001'
      AND report_number='SCH-20262027-000043'
  ) THEN RAISE EXCEPTION 'Migration rerun recycled or skipped historical max'; END IF;
  IF NOT EXISTS(
    SELECT 1 FROM public.student_reports
    WHERE report_number='SCH-20262027-000042' AND deleted_at IS NOT NULL
  ) THEN RAISE EXCEPTION 'Historical deleted report was changed'; END IF;
  IF (SELECT count(*) FROM app.schema_migrations
    WHERE version='0106_report_number_monotonic_sequence')<>1 THEN
    RAISE EXCEPTION 'Duplicate migration registry entry'; END IF;
END $qa$;
SELECT 'PASS: historical gap, new SBA draft, multirow issuance, soft deletes and migration rerun' AS result;
