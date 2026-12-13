-- End-to-end synthetic tariff draft, concurrency guard, ACL and history test.
DO $test$
DECLARE
 actor constant uuid:='90000000-0000-4000-8000-000000000001';
 sess constant uuid:='90000000-0000-4000-8000-000000000002';
 v jsonb; d text; blocked boolean; d2 text; result jsonb;
BEGIN
 SELECT platform.billing_price_draft_preview() INTO v;
 IF v->>'valid'<>'true' OR jsonb_array_length(v->'items')<>6 THEN
  RAISE EXCEPTION 'Expected initial valid six-quote schedule'; END IF;
 IF (SELECT revision FROM platform.billing_price_schedule_state WHERE singleton=1)<>0
 OR (SELECT amount_minor FROM platform.billing_orders WHERE reference='EDS-SYNTHETIC')<>200
 THEN RAISE EXCEPTION 'Migration changed existing prices or paid orders'; END IF;

 -- Unauthenticated or expired step-up sessions must not stage.
 blocked:=false;
 BEGIN PERFORM platform.stage_billing_price(actor,gen_random_uuid(),'starter','academic_term',355,true);
 EXCEPTION WHEN insufficient_privilege THEN blocked:=true; END;
 IF NOT blocked THEN RAISE EXCEPTION 'Unverified session could stage prices'; END IF;
 PERFORM platform.stage_billing_price(actor,sess,'starter','academic_term',355,true);
 IF (SELECT amount_minor FROM platform.billing_prices
     WHERE plan_code='starter' AND period_type='academic_term')<>200 THEN
  RAISE EXCEPTION 'Draft edit changed public checkout price'; END IF;
 v:=platform.billing_price_draft_preview();d:=v->>'digest';
 IF v->>'valid'<>'true' OR d IS NULL THEN RAISE EXCEPTION 'Draft preview invalid'; END IF;
 blocked:=false;
 BEGIN PERFORM platform.publish_billing_price_schedule(actor,sess,0,'0'::text||repeat('a',63),repeat('Approved business tariff changes. ',2));
 EXCEPTION WHEN serialization_failure THEN blocked:=true; END;
 IF NOT blocked THEN RAISE EXCEPTION 'Approval accepted an incorrect preview hash'; END IF;

 result:=platform.publish_billing_price_schedule(actor,sess,0,d,
   'Business-approved Starter term tariff revision following customer notice.');
 IF result->>'approved'<>'true' OR (result->>'revision')::int<>1
 OR (SELECT amount_minor FROM platform.billing_prices
     WHERE plan_code='starter' AND period_type='academic_term')<>355 THEN
  RAISE EXCEPTION 'New price schedule was not atomically activated'; END IF;
 IF (SELECT count(*) FROM platform.billing_price_drafts)<>0 OR
    (SELECT count(*) FROM platform.billing_price_schedule_revisions)<>1 OR
    (SELECT amount_minor FROM platform.billing_orders WHERE reference='EDS-SYNTHETIC')<>200 THEN
  RAISE EXCEPTION 'Drafts, audit history or prior payments corrupted'; END IF;

 -- A stale editor cannot republish using a previous revision or proposal.
 PERFORM platform.stage_billing_price(actor,sess,'professional','academic_year',2100,false);
 v:=platform.billing_price_draft_preview();d:=v->>'digest';
 blocked:=false;
 BEGIN PERFORM platform.publish_billing_price_schedule(actor,sess,0,d,
   'Previously approved version must not be allowed to bypass revision checks.');
 EXCEPTION WHEN serialization_failure THEN blocked:=true; END;
 IF NOT blocked THEN RAISE EXCEPTION 'Expected-version CAS is missing'; END IF;
 PERFORM platform.stage_billing_price(actor,sess,'professional','academic_year',2200,false);
 blocked:=false;
 BEGIN PERFORM platform.publish_billing_price_schedule(actor,sess,1,d,
   'This stale preview should be rejected without changing any active prices.');
 EXCEPTION WHEN serialization_failure THEN blocked:=true; END;
 IF NOT blocked THEN RAISE EXCEPTION 'A changed draft could be approved using an old hash'; END IF;
 v:=platform.billing_price_draft_preview();d2:=v->>'digest';
 result:=platform.publish_billing_price_schedule(actor,sess,1,d2,
   'Approved second tariff revision disables the Professional yearly option.');
 IF (result->>'revision')::int<>2
    OR (SELECT enabled FROM platform.billing_prices WHERE plan_code='professional'
      AND period_type='academic_year') THEN
  RAISE EXCEPTION 'Availability decision was not versioned'; END IF;
 IF (SELECT count(*) FROM platform.billing_price_schedule_revisions)<>2
 OR (SELECT count(*) FROM platform.admin_audit_events
      WHERE action='platform.billing.price_schedule_approved')<>2 THEN
  RAISE EXCEPTION 'Version or approved audit ledger is missing'; END IF;
 IF (SELECT amount_minor FROM platform.billing_orders WHERE reference='EDS-SYNTHETIC')<>200 THEN
  RAISE EXCEPTION 'Existing paid order was retroactively repriced'; END IF;
 RAISE NOTICE 'WORKFLOW_FREE_PRICE_SCHEDULE_SYNTHETIC_ACCEPTED';
END
$test$;
-- The live runtime role may read registered approvals but cannot mutate them.
DO $acl$
BEGIN
  IF has_table_privilege('edusentia_worker_runtime','platform.billing_prices','UPDATE')
   OR has_table_privilege('edusentia_worker_runtime','platform.billing_price_drafts','INSERT')
   OR has_table_privilege('edusentia_worker_runtime','platform.billing_price_schedule_state','UPDATE')
   OR NOT has_function_privilege('edusentia_worker_runtime',
      'platform.publish_billing_price_schedule(uuid,uuid,bigint,text,text)','EXECUTE')
  THEN
    RAISE EXCEPTION 'Production pricing ACL is too broad or publish RPC is missing';
  END IF;
  RAISE NOTICE 'WORKFLOW_FREE_PRICE_ACL_ACCEPTED';
END
$acl$;
