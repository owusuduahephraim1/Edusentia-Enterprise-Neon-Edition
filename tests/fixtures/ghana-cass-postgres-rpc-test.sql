-- Real PostgreSQL 17, synthetic IDs only. Verifies SQL logic and access guards.
do $ghana_cass_qa$
declare
  v_tenant uuid:='00000000-0000-4000-8000-000000000001';
  v_tenant_b uuid:='00000000-0000-4000-8000-000000000002';
  v_student uuid:='00000000-0000-4000-8000-000000000010';
  v_admin uuid:='00000000-0000-4000-8000-000000000030';
  v_principal uuid:='00000000-0000-4000-8000-000000000040';
  v_data jsonb:=jsonb_build_object(
     'form_level',1,'period_code','F1S1','subject_code','ENG',
     'evidence_kind','local_assessment','evidence_status','present',
     'reference_label','QA local assessment register page 12',
     'notes','Synthetic-only test observation');
  v_create jsonb;
  v_id uuid;
  v_response jsonb;
  v_rev int;
  v_transfer_id uuid;
  v_transfer jsonb;
begin
  -- Explicit school privacy activation is a prerequisite even for MFA.
  perform app.set_test_session(v_tenant,v_admin,'system_admin',2);
  update app.tenants set settings=jsonb_set(
    settings,'{ghana_standards,cassPilot,enabled}','false'::jsonb,true)
  where id=v_tenant;
  begin
    perform public.ghana_cass_evidence_action('create',
      jsonb_build_object('student_id',v_student,'exam_year',2027,'data',v_data));
    raise exception 'QA FAILED: disabled school CASS pilot permitted a write';
  exception when sqlstate '42501' then null;
  end;
  update app.tenants set settings=jsonb_set(
    settings,'{ghana_standards,cassPilot,enabled}','true'::jsonb,true)
  where id=v_tenant;
  update app.tenants set settings=jsonb_set(
    settings,'{ghana_standards,cassPilot,policyReference}','"short"'::jsonb,true)
  where id=v_tenant;
  begin
    perform public.ghana_cass_evidence_list(v_student,2027);
    raise exception 'QA FAILED: school with no documented retention policy could read CASS';
  exception when sqlstate '42501' then null;
  end;
  update app.tenants set settings=jsonb_set(
    settings,'{ghana_standards,cassPilot,policyReference}',
    '"QA-SCHOOL-PRIVACY-POLICY-2027"'::jsonb,true)
  where id=v_tenant;

  perform app.set_test_session(v_tenant,v_admin,'system_admin',1);
  begin
    perform public.ghana_cass_evidence_action('create',
      jsonb_build_object('student_id',v_student,'exam_year',2027,'data',v_data));
    raise exception 'QA FAILED: unverified MFA was allowed';
  exception when sqlstate '42501' then null;
  end;

  perform app.set_test_session(v_tenant,v_principal,'principal',2);
  begin
    perform public.ghana_cass_evidence_action('create',
      jsonb_build_object('student_id',v_student,'exam_year',2027,'data',v_data));
    raise exception 'QA FAILED: principal was allowed to create administrator evidence';
  exception when sqlstate '42501' then null;
  end;

  perform app.set_test_session(v_tenant,v_admin,'system_admin',2);
  begin
    perform public.ghana_cass_evidence_action('create',
      jsonb_build_object('student_id',v_student,'exam_year',2028,'data',v_data));
    raise exception 'QA FAILED: unsupported cohort allowed';
  exception when sqlstate '22023' then null;
  end;

  v_create:=public.ghana_cass_evidence_action('create',
    jsonb_build_object('student_id',v_student,'exam_year',2027,'data',v_data));
  v_id:=(v_create->>'id')::uuid;
  v_rev:=(v_create->>'revision')::int;
  perform public.ghana_qa_assert(v_rev=1,'new case starts at revision 1');
  perform public.ghana_qa_assert(v_create->>'official_eligibility'='not_determined',
    'creates may not attest WAEC eligibility');
  perform public.ghana_qa_assert(
    (select count(*) from public.ghana_cass_evidence_events
     where evidence_id=v_id and event_type='create')=1,
    'create history event persisted');

  begin
    perform public.ghana_cass_evidence_action('create',
      jsonb_build_object('student_id',v_student,'exam_year',2027,'data',v_data));
    raise exception 'QA FAILED: duplicate evidence key accepted';
  exception when unique_violation then null;
  end;

  v_response:=public.ghana_cass_evidence_action('submit',
    jsonb_build_object('id',v_id,'expected_revision',v_rev));
  v_rev:=(v_response->>'revision')::int;
  perform public.ghana_qa_assert(v_rev=2,'submission increments revision');

  perform app.set_test_session(v_tenant,v_admin,'system_admin',2);
  begin
    perform public.ghana_cass_evidence_action('review',
      jsonb_build_object('id',v_id,'expected_revision',v_rev));
    raise exception 'QA FAILED: administrator approved their evidence';
  exception when sqlstate '42501' then null;
  end;

  perform app.set_test_session(v_tenant,v_principal,'principal',2);
  v_response:=public.ghana_cass_evidence_action('review',
    jsonb_build_object('id',v_id,'expected_revision',v_rev));
  v_rev:=(v_response->>'revision')::int;
  perform public.ghana_qa_assert(v_response->>'review_state'='school_reviewed',
    'principal must explicitly approve submitted evidence');
  perform public.ghana_qa_assert(v_response->>'waec_portal_verified'='false',
    'local principal approval must not imply WAEC portal verification');

  perform app.set_test_session(v_tenant,v_admin,'system_admin',2);
  begin
    perform public.ghana_cass_evidence_action('revise',
      jsonb_build_object('id',v_id,'expected_revision',v_rev,
        'reason','Try to overwrite approved evidence','data',v_data));
    raise exception 'QA FAILED: reviewed evidence was overwritten by administrator';
  exception when sqlstate '42501' then null;
  end;

  perform app.set_test_session(v_tenant,v_principal,'principal',2);
  v_response:=public.ghana_cass_evidence_action('return',
    jsonb_build_object('id',v_id,'expected_revision',v_rev,
      'reason','The school document must be checked again.'));
  v_rev:=(v_response->>'revision')::int;
  perform public.ghana_qa_assert(v_response->>'review_state'='returned',
    'principal can return reviewed evidence with a correction reason');

  perform app.set_test_session(v_tenant,v_admin,'system_admin',2);
  begin
    perform public.ghana_cass_evidence_action('revise',
      jsonb_build_object('id',v_id,'expected_revision',v_rev-1,
       'reason','Correcting the internal record title.',
       'data',v_data));
    raise exception 'QA FAILED: stale version bypassed update lock';
  exception when sqlstate '40001' then null;
  end;

  begin
    perform public.ghana_cass_evidence_action('revise',
      jsonb_build_object('id',v_id,'expected_revision',v_rev,'data',v_data));
    raise exception 'QA FAILED: correction reason was optional';
  exception when sqlstate '22023' then null;
  end;

  v_response:=public.ghana_cass_evidence_action('revise',
    jsonb_build_object('id',v_id,'expected_revision',v_rev,
     'reason','Corrected the local document reference.',
     'data',v_data||jsonb_build_object(
       'reference_label','QA local assessment register page 13')));
  v_rev:=(v_response->>'revision')::int;
  perform public.ghana_qa_assert(v_response->>'review_state'='draft',
     'corrected evidence returns to draft before independent review');
  perform public.ghana_qa_assert(
    (select count(*) from public.ghana_cass_evidence_events
      where evidence_id=v_id and event_type='revise'
      and length(reason)>=10)=1,'correction history includes a reason');

  v_response:=public.ghana_cass_evidence_action('submit',
     jsonb_build_object('id',v_id,'expected_revision',v_rev));
  v_rev:=(v_response->>'revision')::int;

  perform app.set_test_session(v_tenant,v_principal,'principal',2);
  v_response:=public.ghana_cass_evidence_action('review',
    jsonb_build_object('id',v_id,'expected_revision',v_rev));
  perform public.ghana_qa_assert(v_response->>'review_state'='school_reviewed',
     'revised evidence requires another principal review');
  perform public.ghana_qa_assert(
    (select count(*) from public.ghana_cass_evidence_events
     where evidence_id=v_id)=7,
     'create, submit, review, return, revise, submit, review all retained');

  v_response:=public.ghana_cass_evidence_list(v_student,2027);
  perform public.ghana_qa_assert(jsonb_array_length(v_response->'records')=1,
     'listed school evidence appears for correct tenant');
  perform public.ghana_qa_assert(v_response->>'waec_portal_verified'='false'
    and v_response->>'official_eligibility'='not_determined',
    'local register never certifies official portal or examination eligibility');
  perform public.ghana_qa_assert(
    (v_response#>>'{records,0,event_count}')::int=7,
    'review ledger count appears without exposing event snapshots');

  -- A previous-school code may be corrected only through return and revision.
  perform app.set_test_session(v_tenant,v_admin,'system_admin',2);
  v_transfer:=public.ghana_cass_evidence_action('create',
    jsonb_build_object('student_id',v_student,'exam_year',2027,
      'data',v_data||jsonb_build_object(
        'period_code','F1S2','evidence_kind','previous_school_cass',
        'source_school_code','OLD_SCHOOL')));
  v_transfer_id:=(v_transfer->>'id')::uuid;
  v_transfer:=public.ghana_cass_evidence_action('submit',
    jsonb_build_object('id',v_transfer_id,
      'expected_revision',(v_transfer->>'revision')::int));
  perform app.set_test_session(v_tenant,v_principal,'principal',2);
  v_transfer:=public.ghana_cass_evidence_action('review',
    jsonb_build_object('id',v_transfer_id,
      'expected_revision',(v_transfer->>'revision')::int));
  v_transfer:=public.ghana_cass_evidence_action('return',
    jsonb_build_object('id',v_transfer_id,
      'expected_revision',(v_transfer->>'revision')::int,
      'reason','Correction of previous-school reference code.'));
  perform app.set_test_session(v_tenant,v_admin,'system_admin',2);
  v_transfer:=public.ghana_cass_evidence_action('revise',
    jsonb_build_object('id',v_transfer_id,
      'expected_revision',(v_transfer->>'revision')::int,
      'reason','Updated the verified previous-school code.',
      'data',v_data||jsonb_build_object('source_school_code','NEW_SCHOOL')));
  perform public.ghana_qa_assert(
    (select source_school_code from public.ghana_cass_evidence_items
      where id=v_transfer_id)='NEW_SCHOOL',
    'previous-school provenance can be corrected after Principal return');
  perform public.ghana_qa_assert(
    (select count(*) from public.ghana_cass_evidence_events
      where evidence_id=v_transfer_id and event_type='revise'
        and previous_snapshot->>'source_school_code'='OLD_SCHOOL'
        and next_snapshot->>'source_school_code'='NEW_SCHOOL')=1,
    'old and new previous-school codes are in the append-only audit');

  perform app.set_test_session(v_tenant_b,v_principal,'principal',2);
  begin
    perform public.ghana_cass_evidence_list(v_student,2027);
    raise exception 'QA FAILED: unknown school context accessed CASS';
  exception when sqlstate '42501' then null;
  end;
  begin
    perform public.ghana_cass_evidence_action('create',
      jsonb_build_object('student_id',v_student,'exam_year',2027,'data',v_data));
    raise exception 'QA FAILED: unknown school context wrote CASS';
  exception when sqlstate '42501' then null;
  end;

  perform app.set_test_session(v_tenant,v_principal,'principal',1);
  begin
    perform public.ghana_cass_evidence_list(v_student,2027);
    raise exception 'QA FAILED: CASS list accessible without MFA';
  exception when sqlstate '42501' then null;
  end;

  perform app.set_test_session(v_tenant,v_principal,'principal',2);
  begin
    update public.ghana_cass_evidence_events set reason='tampered'
    where evidence_id=v_id;
    raise exception 'QA FAILED: append-only audit allowed an update';
  exception when sqlstate '42501' then null;
  end;
end;
$ghana_cass_qa$;

do $acl$
begin
  perform public.ghana_qa_assert(
    not has_table_privilege('edusentia_worker_runtime',
      'public.ghana_cass_evidence_items','SELECT'),
    'Worker role must not SELECT evidence table directly');
  perform public.ghana_qa_assert(
    not has_table_privilege('edusentia_worker_runtime',
      'public.ghana_cass_evidence_events','SELECT'),
    'Worker role must not SELECT audit log directly');
  perform public.ghana_qa_assert(
    has_function_privilege('edusentia_worker_runtime',
      'public.ghana_cass_evidence_list(uuid,integer)','EXECUTE'),
    'Worker role must have restricted list RPC');
  perform public.ghana_qa_assert(
    has_function_privilege('edusentia_worker_runtime',
      'public.ghana_cass_evidence_action(text,jsonb)','EXECUTE'),
    'Worker role must have restricted evidence action RPC');
  perform public.ghana_qa_assert(
    (select rowsecurity from pg_tables
      where schemaname='public' and tablename='ghana_cass_evidence_items'),
    'Evidence table RLS is required');
end;
$acl$;
