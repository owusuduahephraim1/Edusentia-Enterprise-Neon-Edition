-- 0106: Prevent duplicate report numbers after report deletion or numbering gaps.
-- Applies independently inside each isolated school DB and the new-school template.
-- No existing report numbers, scores, revisions, enrollments or student records
-- are modified. A sequence provides concurrency-safe unique issuance.
BEGIN;

-- Prevent concurrent report inserts/renumbering while seeding the sequence.
LOCK TABLE public.student_reports IN SHARE ROW EXCLUSIVE MODE;

CREATE SEQUENCE IF NOT EXISTS public.student_report_number_serial_seq
  AS bigint INCREMENT BY 1 MINVALUE 1 MAXVALUE 999999
  START WITH 1 CACHE 1 NO CYCLE;

DO $seed$
DECLARE
  highest_issued bigint;
  sequence_last bigint;
  sequence_called boolean;
  next_number bigint;
BEGIN
  -- Include soft-deleted reports. Historical numbers must never be recycled.
  SELECT coalesce(max(
    substring(r.report_number::text FROM '-([0-9]{6,})$')::bigint
  ),0)
  INTO highest_issued
  FROM public.student_reports r
  WHERE r.report_number IS NOT NULL
    AND r.report_number::text ~ '-[0-9]{6,}$';

  SELECT last_value,is_called
  INTO sequence_last,sequence_called
  FROM public.student_report_number_serial_seq;

  next_number := greatest(
    highest_issued+1,
    sequence_last+CASE WHEN sequence_called THEN 1 ELSE 0 END,
    1
  );

  IF next_number>999999 THEN
    RAISE EXCEPTION 'Report number six-digit capacity exhausted; manual expansion required'
      USING errcode='54000';
  END IF;

  PERFORM setval('public.student_report_number_serial_seq'::regclass,next_number,false);
END
$seed$;

-- Preserve the existing certified function signature, owner/grants and report
-- number format. All existing save paths call this shared function, including
-- save_report_card() and bulk_generate_missing_reports().
CREATE OR REPLACE FUNCTION public.generate_report_number(target_report_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  prefix text;
  yname text;
  serial_number bigint;
BEGIN
  SELECT coalesce(report_number_prefix,'SCH')
    INTO prefix FROM public.school_settings LIMIT 1;

  SELECT regexp_replace(ay.name::text,'[^0-9A-Za-z]','','g')
    INTO yname
  FROM public.student_reports r
  JOIN public.terms t ON t.id=r.term_id
  JOIN public.academic_years ay ON ay.id=t.academic_year_id
  WHERE r.id=target_report_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cannot allocate a report number for a nonexistent report'
      USING errcode='P0002';
  END IF;

  serial_number := nextval('public.student_report_number_serial_seq'::regclass);

  -- Fail closed rather than truncate a seven-digit value with lpad().
  IF serial_number>999999 THEN
    RAISE EXCEPTION 'Report number capacity exhausted'
      USING errcode='54000';
  END IF;

  RETURN upper(coalesce(prefix,'SCH'))||'-'||
    coalesce(nullif(yname,''),to_char(current_date,'YYYY'))||'-'||
    lpad(serial_number::text,6,'0');
END
$function$;

INSERT INTO app.schema_migrations(version)
VALUES('0106_report_number_monotonic_sequence')
ON CONFLICT DO NOTHING;

COMMIT;
