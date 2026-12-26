-- Run within the isolated-school installer transaction. Retain existing component
-- identities for report editors, signed approvals and published result snapshots.
LOCK TABLE public.assessment_schemes, public.assessment_components, public.sba_entry_scopes,
 public.subject_results IN SHARE ROW EXCLUSIVE MODE;

CREATE FUNCTION public.term_sba_standard_0131(sid uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_array(code::text,maximum_score,weight,display_order,required)
   ORDER BY display_order) =
   '[["TEST1",20,10,1,true],["TEST2",20,10,2,true],["GROUP",40,20,3,true],["PROJECT",20,10,4,true],["EXAM",100,50,5,true]]'::jsonb,false)
 FROM public.assessment_components WHERE scheme_id=sid
$$;
REVOKE ALL ON FUNCTION public.term_sba_standard_0131(uuid) FROM PUBLIC;

DO $seed$
DECLARE sid uuid; prefix text; item record;
BEGIN
 PERFORM set_config('app.change_reason','Universal term SBA 50:50 default',true);
 SELECT split_part(code,'-',1) INTO prefix FROM app.tenants;
 -- Only retire the unused two-column fallback. Never alter a referenced definition.
 UPDATE public.assessment_schemes s SET active=false
 WHERE active AND deleted_at IS NULL AND term_id IS NULL AND academic_year_id IS NULL
 AND class_id IS NULL AND subject_id IS NULL
 AND (SELECT array_agg(code::text ORDER BY code::text) FROM public.assessment_components WHERE scheme_id=s.id)=ARRAY['CA','EXAM']
 AND NOT EXISTS(SELECT FROM public.subject_results WHERE scheme_id=s.id)
 AND NOT EXISTS(SELECT FROM public.sba_entry_scopes WHERE scheme_id=s.id);

 FOR item IN
   SELECT NULL::uuid tid,NULL::uuid yr,'Edusentia SBA 50:50 Five-Component Default' AS label
   WHERE NOT EXISTS(SELECT FROM public.assessment_schemes WHERE active AND deleted_at IS NULL
     AND academic_year_id IS NULL AND term_id IS NULL AND class_id IS NULL AND subject_id IS NULL)
   UNION ALL
   SELECT t.id,t.academic_year_id,coalesce(prefix,'School')||' SBA Pilot'
   FROM public.terms t
   WHERE t.deleted_at IS NULL AND EXISTS(SELECT FROM public.assessment_schemes s
     WHERE s.term_id=t.id AND s.active AND s.deleted_at IS NULL)
   AND NOT EXISTS(SELECT FROM public.assessment_schemes s WHERE s.term_id=t.id AND s.deleted_at IS NULL
     AND ((s.class_id IS NULL AND s.subject_id IS NULL) OR (s.active AND NOT public.term_sba_standard_0131(s.id))))
   AND NOT EXISTS(SELECT FROM public.sba_entry_scopes a JOIN public.assessment_schemes s ON s.id=a.scheme_id
     WHERE a.term_id=t.id AND s.term_id IS DISTINCT FROM t.id)
   AND NOT EXISTS(SELECT FROM public.subject_results r JOIN public.student_reports p ON p.id=r.report_id
     JOIN public.assessment_schemes s ON s.id=r.scheme_id WHERE p.term_id=t.id AND s.term_id IS DISTINCT FROM t.id)
 LOOP
   INSERT INTO public.assessment_schemes(name,term_id,academic_year_id,active)
   VALUES(item.label,item.tid,item.yr,true) RETURNING id INTO sid;
   INSERT INTO public.assessment_components(scheme_id,name,code,maximum_score,weight,display_order,required) VALUES
   (sid,'Class Test 1','TEST1',20,10,1,true),(sid,'Class Test 2','TEST2',20,10,2,true),
   (sid,'Group Work','GROUP',40,20,3,true),(sid,'Project Work','PROJECT',20,10,4,true),
   (sid,'End-of-Term Examination','EXAM',100,50,5,true);
 END LOOP;
 -- Retain scoped identities only where an approval or result depends on them.
 UPDATE public.assessment_schemes s SET active=false WHERE active AND deleted_at IS NULL
 AND (class_id IS NOT NULL OR subject_id IS NOT NULL) AND public.term_sba_standard_0131(s.id)
 AND EXISTS(SELECT FROM public.assessment_schemes u WHERE u.term_id=s.term_id AND u.active AND u.deleted_at IS NULL
   AND u.class_id IS NULL AND u.subject_id IS NULL AND public.term_sba_standard_0131(u.id))
 AND NOT EXISTS(SELECT FROM public.subject_results WHERE scheme_id=s.id)
 AND NOT EXISTS(SELECT FROM public.sba_entry_scopes WHERE scheme_id=s.id);
END $seed$;

-- Preserve the deployed certified writer and its manager check, validation, audit
-- and component update ordering. Never grant callers access to the inner writer.
DO $copy$
BEGIN
 IF (SELECT md5(prosrc) FROM pg_proc WHERE oid='public.save_assessment_scheme(jsonb)'::regprocedure)
    <> '994190ebef3af7078ba434d35de0f188' THEN RAISE EXCEPTION 'SCHEME_WRITER_DRIFT'; END IF;
 EXECUTE replace(pg_get_functiondef('public.save_assessment_scheme(jsonb)'::regprocedure),
    'FUNCTION public.save_assessment_scheme(', 'FUNCTION public.save_assessment_scheme_core_0131(');
END $copy$;
REVOKE ALL ON FUNCTION public.save_assessment_scheme_core_0131(jsonb) FROM PUBLIC,edusentia_worker_runtime;

CREATE OR REPLACE FUNCTION public.save_assessment_scheme(payload jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $save$
DECLARE tid uuid:=public.safe_uuid(payload->>'term_id'); yr uuid:=public.safe_uuid(payload->>'academic_year_id');
 sid uuid:=public.safe_uuid(payload->>'id'); result jsonb; saved uuid;
BEGIN
 IF public.is_academic_manager() IS NOT TRUE THEN RAISE EXCEPTION 'Access denied' USING errcode='42501'; END IF;
 IF tid IS NULL OR yr IS NULL OR nullif(payload->>'class_id','') IS NOT NULL OR nullif(payload->>'subject_id','') IS NOT NULL
 THEN RAISE EXCEPTION 'Select one academic year and term for all classes and subjects'; END IF;
 PERFORM FROM public.terms WHERE id=tid AND academic_year_id=yr AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Check the academic year and term'; END IF;
 IF sid IS NOT NULL AND NOT EXISTS(SELECT FROM public.assessment_schemes WHERE id=sid AND term_id=tid AND academic_year_id=yr
   AND class_id IS NULL AND subject_id IS NULL AND deleted_at IS NULL)
 THEN RAISE EXCEPTION 'Only the existing universal term scheme can be edited'; END IF;
 IF EXISTS(SELECT FROM public.assessment_schemes WHERE term_id=tid AND class_id IS NULL AND subject_id IS NULL
   AND deleted_at IS NULL AND id IS DISTINCT FROM sid)
 THEN RAISE EXCEPTION 'This term already has a scheme. Edit the existing scheme.'; END IF;
 IF EXISTS(SELECT FROM public.assessment_schemes s WHERE s.term_id=tid AND s.active AND s.deleted_at IS NULL
      AND NOT public.term_sba_standard_0131(s.id))
 THEN RAISE EXCEPTION 'Review conflicting assessment schemes before changing this term'; END IF;
 IF EXISTS(SELECT FROM public.sba_entry_scopes WHERE term_id=tid)
    OR EXISTS(SELECT FROM public.subject_results r JOIN public.student_reports p ON p.id=r.report_id WHERE p.term_id=tid) THEN
   IF sid IS NULL OR (payload->>'active')::boolean IS NOT TRUE THEN
     RAISE EXCEPTION 'Existing SBA approvals or results protect this term from replacement or deactivation';
   END IF;
 END IF;
 result:=public.save_assessment_scheme_core_0131(payload);
 SELECT id INTO STRICT saved FROM public.assessment_schemes WHERE term_id=tid AND deleted_at IS NULL
    AND class_id IS NULL AND subject_id IS NULL;
 IF NOT public.term_sba_standard_0131(saved) THEN RAISE EXCEPTION 'Use TEST1 10, TEST2 10, GROUP 20, PROJECT 10 and EXAM 50'; END IF;
 RETURN result;
END $save$;
REVOKE ALL ON FUNCTION public.save_assessment_scheme(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_assessment_scheme(jsonb) TO edusentia_worker_runtime;
INSERT INTO app.schema_migrations(version) VALUES('0131_term_sba');
