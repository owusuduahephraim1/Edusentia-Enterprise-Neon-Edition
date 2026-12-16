-- Keep report access, grants and snapshot precedence on both schema generations.
DO $patch$
DECLARE src text; original text;
BEGIN
 SELECT pg_get_functiondef(oid),prosrc INTO STRICT src,original FROM pg_proc
 WHERE oid='public.get_report_grading_guide(uuid,uuid,uuid)'::regprocedure;
 IF md5(original)<>'32fbccddf27d744f501a09b16eb5d159' THEN RAISE EXCEPTION 'GUIDE_SOURCE_DRIFT'; END IF;
 src:=replace(src,'v_report.grading_scale_snapshot','(to_jsonb(v_report)->''grading_scale_snapshot'')');
 EXECUTE src;
END $patch$;
INSERT INTO app.schema_migrations(version) VALUES('0120_report_guide');
