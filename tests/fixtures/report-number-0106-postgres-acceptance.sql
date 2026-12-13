-- All statements run on a disposable, synthetic-only PostgreSQL service.
DO $qa$
DECLARE n text; ident uuid := '10000000-0000-4000-8000-000000000007';
BEGIN
  IF (SELECT count(*) FROM app.schema_migrations WHERE version='0106_report_number_monotonic_sequence')<>1 THEN
    RAISE EXCEPTION 'Migration not recorded';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_sequences WHERE schemaname='public'
    AND sequencename='student_report_number_serial_seq' AND cycle=false) THEN
    RAISE EXCEPTION 'Noncycling monotonic report sequence missing';
  END IF;
  IF EXISTS (
    (SELECT id,report_number,deleted_at,created_at FROM public.student_reports
      WHERE id IN(SELECT id FROM original_reports))
    EXCEPT
    (SELECT id,report_number,deleted_at,created_at FROM original_reports)
  ) THEN RAISE EXCEPTION 'Historic report records modified by migration'; END IF;
  INSERT INTO public.student_reports(id,term_id)
    VALUES(ident,'00000000-0000-4000-8000-000000000003');
  n:=public.generate_report_number(ident);
  IF n<>'SCH-20262027-000007' THEN
    RAISE EXCEPTION 'Expected next free report number 000007, got %',n;
  END IF;
  UPDATE public.student_reports SET report_number=n WHERE id=ident;
END $qa$;

-- Multiple unnumbered reports in the same bulk UPDATE must never reuse
-- the same number, unlike COUNT(*)+1 under a statement snapshot.
INSERT INTO public.student_reports(id,term_id)
 SELECT ('20000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,
 '00000000-0000-4000-8000-000000000003'::uuid
 FROM generate_series(1,35) g(i);
UPDATE public.student_reports r
 SET report_number=public.generate_report_number(r.id)
 WHERE r.id::text LIKE '20000000-0000-4000-8000-%' AND r.report_number IS NULL;
DO $qa$
DECLARE expected bigint;
BEGIN
  IF (SELECT count(*) FROM public.student_reports WHERE report_number IS NOT NULL)<>41 THEN
    RAISE EXCEPTION 'Bulk generator did not assign every report';
  END IF;
  IF (SELECT count(DISTINCT report_number) FROM public.student_reports)<>41 THEN
    RAISE EXCEPTION 'Duplicate report numbers were assigned';
  END IF;
  IF (SELECT max(substring(report_number from '-([0-9]{6})$')::bigint) FROM public.student_reports)<>42 THEN
    RAISE EXCEPTION 'Unexpected high-watermark after bulk issuance';
  END IF;
  UPDATE public.student_reports
    SET deleted_at=now()
    WHERE report_number='SCH-20262027-000042';
END $qa$;

-- Rerunning an additive idempotent migration must never recycle a
-- soft-deleted number. The subsequent test runs after migration rerun.
