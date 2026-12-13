-- Synthetic PostgreSQL 17 acceptance: all classes and subjects, not a NIS-only pilot.
-- Never imports production learner data. Run after NIS synthetic foundation + universal 0105.
DO $accept$
DECLARE
 v_nis uuid:='00000000-0000-4000-8000-000000000010';
 v_basic3 uuid:='20f45304-8b2e-407d-91fe-eb3a7f660fa4';
 v_basic4 uuid:='00000000-0000-4000-8000-000000000084';
 v_basic5 uuid:='00000000-0000-4000-8000-000000000085';
 v_sci uuid:='00000000-0000-4000-8000-000000000093';
 v_creative uuid:='00000000-0000-4000-8000-000000000094';
 v_term1 uuid:='76b04d5e-175d-40ef-90b3-9f55c8c4d0e6';
 v_term2 uuid:='00000000-0000-4000-8000-000000000095';
 p jsonb; proposed jsonb; res jsonb; before_scores text; after_scores text;
 counts integer; denied boolean; changed integer;
BEGIN
 PERFORM set_config('test.tenant',v_nis::text,true);
 PERFORM set_config('test.actor','00000000-0000-4000-8000-000000000020',true);
 PERFORM set_config('test.role','system_admin',true);
 PERFORM set_config('test.assurance','2',true);
 INSERT INTO public.subjects(id,name,active,deleted_at)
 VALUES(v_sci,'Science',true,NULL),(v_creative,'Creative Arts',true,NULL);
 INSERT INTO public.class_subjects(class_id,subject_id,active)
 VALUES(v_basic3,v_sci,true),(v_basic3,v_creative,true),
       (v_basic4,v_sci,true),(v_basic5,v_creative,true);
 INSERT INTO public.terms(id,academic_year_id,name,deleted_at)
 VALUES(v_term2,'accc7c8d-6402-40b6-84c8-e534e0e4dbd0'::uuid,'Term 2',NULL);

 SELECT md5(
  coalesce((SELECT string_agg(to_jsonb(x)::text,'|' ORDER BY x.id::text)
            FROM public.subject_results x),'') ||':'||
  coalesce((SELECT string_agg(to_jsonb(x)::text,'|' ORDER BY x.id::text)
            FROM public.assessment_score_entries x),'') ||':'||
  coalesce((SELECT string_agg(to_jsonb(x)::text,'|' ORDER BY x.id::text)
            FROM public.student_reports x),'')
 ) INTO before_scores;

 p:=public.sba_standardize_school_scopes(jsonb_build_object('action','preview','term_id',v_term1));
 IF p->>'term_name'<>'Term 1' OR jsonb_array_length(p->'scopes')<9 THEN
   RAISE EXCEPTION 'Universal review missed assigned class-subjects: %',p;
 END IF;
 SELECT count(*) INTO counts FROM jsonb_array_elements(p->'scopes') sc
 WHERE sc->>'status'='eligible'
 AND (sc->>'class_id')::uuid=v_basic3
 AND (sc->>'subject_id')::uuid IN (v_sci,v_creative);
 IF counts<>2 THEN
   RAISE EXCEPTION 'Science and Creative Arts not eligible for Basic 3: %',p;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p->'scopes') sc
    WHERE sc->>'status'='blocked_saved_results' AND sc->>'subject_name'='English Language')
 OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p->'scopes') sc
    WHERE sc->>'status'='blocked_locked_reports') THEN
   RAISE EXCEPTION 'Existing scores / locked reports were not protected';
 END IF;

 proposed:=jsonb_build_object(
  'action','apply','term_id',v_term1,
  'selected_scopes',jsonb_build_array(
    jsonb_build_object('class_id',v_basic3,'subject_id',v_sci),
    jsonb_build_object('class_id',v_basic3,'subject_id',v_creative),
    jsonb_build_object('class_id',v_basic4,'subject_id',v_sci)),
  'expected_fingerprint',p->>'fingerprint',
  'policy_note','Synthetic school leader approves five-column 50:50 SBA for Science, Creative Arts and additional classes.',
  'confirm','APPROVE FIVE-COMPONENT SBA');

 PERFORM set_config('test.assurance','1',true);
 denied:=false;
 BEGIN PERFORM public.sba_standardize_school_scopes(proposed);
 EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Unverified MFA was permitted to apply'; END IF;
 PERFORM set_config('test.assurance','2',true);
 PERFORM set_config('test.role','class_teacher',true);
 denied:=false;
 BEGIN PERFORM public.sba_standardize_school_scopes(proposed);
 EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Teacher was permitted to approve school-wide policy'; END IF;
 PERFORM set_config('test.role','system_admin',true);
 denied:=false;
 BEGIN PERFORM public.sba_standardize_school_scopes(
    proposed||jsonb_build_object('expected_fingerprint',repeat('0',32)));
 EXCEPTION WHEN OTHERS THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Stale fingerprint was accepted'; END IF;
 IF EXISTS(SELECT 1 FROM public.sba_universal_standard_audit) THEN
   RAISE EXCEPTION 'Rejected preview changed DB'; END IF;
 res:=public.sba_standardize_school_scopes(proposed);
 IF res->>'changes_applied'<>'true' OR (res->>'changed_scopes')::integer<>3 THEN
   RAISE EXCEPTION 'Approval failed for three school scopes: %',res;
 END IF;
 IF (SELECT count(*) FROM public.sba_universal_standard_audit)<>3 THEN
   RAISE EXCEPTION 'One audit entry per approved class-subject is required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.sba_entry_scopes sc
   JOIN public.assessment_components c ON c.scheme_id=sc.scheme_id
   WHERE sc.tenant_id=v_nis AND sc.term_id=v_term1 AND sc.class_id=v_basic3
      AND sc.subject_id=v_sci GROUP BY sc.scheme_id HAVING count(*)=5 AND sum(c.weight)=100) THEN
   RAISE EXCEPTION 'Basic 3 Science did not receive proper five columns'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.sba_entry_scopes sc
   JOIN public.assessment_components c ON c.scheme_id=sc.scheme_id
   WHERE sc.tenant_id=v_nis AND sc.term_id=v_term1 AND sc.class_id=v_basic3
      AND sc.subject_id=v_creative GROUP BY sc.scheme_id HAVING count(*)=5 AND sum(c.weight)=100) THEN
   RAISE EXCEPTION 'Basic 3 Creative Arts did not receive proper five columns'; END IF;
 denied:=false;
 BEGIN PERFORM public.sba_standardize_school_scopes(proposed);
 EXCEPTION WHEN OTHERS THEN denied:=true; END;
 IF NOT denied THEN RAISE EXCEPTION 'Stale repeated approval was accepted'; END IF;

 -- A different term and class must use the same dynamic logic.
 p:=public.sba_standardize_school_scopes(jsonb_build_object('action','preview','term_id',v_term2));
 proposed:=jsonb_build_object(
  'action','apply','term_id',v_term2,
  'selected_scopes',jsonb_build_array(
      jsonb_build_object('class_id',v_basic5,'subject_id',v_creative)),
  'expected_fingerprint',p->>'fingerprint',
  'policy_note','School leader approves the five-component 50:50 standard for Basic 5 Creative Arts in another academic term.',
  'confirm','APPROVE FIVE-COMPONENT SBA');
 res:=public.sba_standardize_school_scopes(proposed);
 IF (res->>'changed_scopes')::integer<>1 THEN
   RAISE EXCEPTION 'Other term/class was not supported'; END IF;
 IF (SELECT count(*) FROM public.sba_universal_standard_audit)<>4 THEN
   RAISE EXCEPTION 'Term-scoped policy history missing'; END IF;

 SELECT md5(
  coalesce((SELECT string_agg(to_jsonb(x)::text,'|' ORDER BY x.id::text)
            FROM public.subject_results x),'') ||':'||
  coalesce((SELECT string_agg(to_jsonb(x)::text,'|' ORDER BY x.id::text)
            FROM public.assessment_score_entries x),'') ||':'||
  coalesce((SELECT string_agg(to_jsonb(x)::text,'|' ORDER BY x.id::text)
            FROM public.student_reports x),'')
 ) INTO after_scores;
 IF before_scores IS DISTINCT FROM after_scores OR
    NOT EXISTS(SELECT 1 FROM public.assessment_score_entries WHERE raw_score=0) THEN
   RAISE EXCEPTION 'Historic scores, including zero, or report cards changed'; END IF;

 -- Change the single tenant identity: school-specific UUIDs/codes must not be hardcoded.
 UPDATE app.tenants SET code='FEC-000004' WHERE id=v_nis;
 p:=public.sba_standardize_school_scopes(jsonb_build_object('action','preview','term_id',v_term2));
 IF jsonb_array_length(p->'scopes')<9 THEN
   RAISE EXCEPTION 'Tenant-neutral rollout failed on future FEC-style school'; END IF;
 RAISE NOTICE 'SBA_UNIVERSAL_SCIENCE_CREATIVE_ARTS_CLASSES_TERMS_AND_TENANTS_ACCEPTED';
END
$accept$;
