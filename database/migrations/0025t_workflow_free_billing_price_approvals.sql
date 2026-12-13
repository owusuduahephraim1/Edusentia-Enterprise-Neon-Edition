-- 0025t: authenticated, workflow-free future price approvals.
-- Master control plane ONLY. Initial installation does not alter a single active
-- tariff, order, school licence, Paystack binding or serving Worker version.
BEGIN;

CREATE TABLE IF NOT EXISTS platform.billing_price_schedule_state (
  singleton smallint PRIMARY KEY DEFAULT 1 CHECK (singleton=1),
  revision bigint NOT NULL DEFAULT 0 CHECK (revision>=0),
  approved_digest text,
  approved_by uuid REFERENCES authn.users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT billing_schedule_digest_chk CHECK (
    (revision=0 AND approved_digest IS NULL) OR
    (revision>0 AND approved_digest ~ '^[a-f0-9]{64}$')
  )
);
INSERT INTO platform.billing_price_schedule_state(singleton,revision)
VALUES(1,0) ON CONFLICT(singleton) DO NOTHING;

CREATE TABLE IF NOT EXISTS platform.billing_price_drafts (
  plan_code text NOT NULL REFERENCES platform.license_plans(code),
  period_type text NOT NULL CHECK(period_type IN ('academic_term','academic_year')),
  amount_minor integer NOT NULL CHECK(amount_minor BETWEEN 100 AND 100000000),
  enabled boolean NOT NULL,
  updated_by uuid NOT NULL REFERENCES authn.users(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(plan_code,period_type)
);

CREATE TABLE IF NOT EXISTS platform.billing_price_schedule_revisions (
  revision bigint PRIMARY KEY CHECK(revision>0),
  approved_digest text NOT NULL CHECK(approved_digest ~ '^[a-f0-9]{64}$'),
  approved_snapshot jsonb NOT NULL,
  approved_by uuid REFERENCES authn.users(id) ON DELETE SET NULL,
  reason text NOT NULL,
  approved_at timestamptz NOT NULL DEFAULT now()
);

-- Preview the exact six-item, strongly ordered schedule. The v2 digest also
-- commits the enabled/disabled decision, not just the six monetary amounts.
CREATE OR REPLACE FUNCTION platform.billing_price_draft_preview()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=pg_catalog,platform AS $function$
DECLARE
  v_count integer;
  v_available integer;
  v_valid boolean;
  v_json jsonb;
  v_canonical text;
BEGIN
  WITH keys(plan_code,period_type,sort) AS (
    VALUES
      ('starter','academic_term',1),('starter','academic_year',2),
      ('professional','academic_term',3),('professional','academic_year',4),
      ('enterprise','academic_term',5),('enterprise','academic_year',6)
  ), selected AS (
    SELECT k.sort,k.plan_code,k.period_type,
           COALESCE(d.amount_minor,p.amount_minor) AS amount_minor,
           COALESCE(d.enabled,p.enabled) AS enabled,
           (d.plan_code IS NOT NULL) AS pending,
           p.currency,lp.active AS plan_active
    FROM keys k
    LEFT JOIN platform.billing_prices p
      ON p.plan_code=k.plan_code AND p.period_type=k.period_type
    LEFT JOIN platform.billing_price_drafts d
      ON d.plan_code=k.plan_code AND d.period_type=k.period_type
    LEFT JOIN platform.license_plans lp ON lp.code=k.plan_code
  )
  SELECT COUNT(*)::integer,
         COUNT(*) FILTER(WHERE enabled IS TRUE)::integer,
         COALESCE(bool_and(
           amount_minor BETWEEN 100 AND 100000000
           AND currency='GHS'
           AND enabled IS NOT NULL AND plan_active IS TRUE
         ),false),
         jsonb_agg(jsonb_build_object(
           'planCode',plan_code,'periodType',period_type,
           'amountMinor',amount_minor,'enabled',enabled,'pending',pending
         ) ORDER BY sort),
         '['||string_agg(
            '["'||plan_code||'","'||period_type||'",'||
            COALESCE(amount_minor::text,'null')||','||
            CASE WHEN enabled IS TRUE THEN 'true'
                 WHEN enabled IS FALSE THEN 'false' ELSE 'null' END||']',
           ',' ORDER BY sort)||']'
  INTO v_count,v_available,v_valid,v_json,v_canonical FROM selected;

  RETURN jsonb_build_object(
    'valid',v_count=6 AND v_valid AND v_available>=1,
    'availableCount',v_available,
    'digest',encode(public.digest(convert_to(v_canonical,'UTF8'),'sha256'),'hex'),
    'items',COALESCE(v_json,'[]'::jsonb)
  );
END
$function$;

-- All price writes serialize with publication. The external HTTP API never
-- writes the active sale prices directly.
CREATE OR REPLACE FUNCTION platform.stage_billing_price(
  p_actor uuid,p_session uuid,p_plan text,p_period text,p_amount integer,p_enabled boolean
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,platform AS $function$
DECLARE v_revision bigint;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM platform.admin_sessions s
    JOIN platform.admins a ON a.user_id=s.user_id
    JOIN authn.users u ON u.id=s.user_id
    WHERE s.id=p_session AND s.user_id=p_actor
      AND s.assurance_level>=2 AND s.revoked_at IS NULL AND s.expires_at>now()
      AND a.active AND a.mfa_required AND a.role='platform_super_admin'
      AND u.disabled_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Current Platform Super Administrator MFA session required'
      USING errcode='42501';
  END IF;
  IF p_plan NOT IN ('starter','professional','enterprise')
     OR p_period NOT IN ('academic_term','academic_year')
     OR p_amount NOT BETWEEN 100 AND 100000000
     OR p_enabled IS NULL OR NOT EXISTS(
       SELECT 1 FROM platform.billing_prices p JOIN platform.license_plans lp
         ON lp.code=p.plan_code
       WHERE p.plan_code=p_plan AND p.period_type=p_period
         AND lp.active AND p.currency='GHS'
     ) THEN
    RAISE EXCEPTION 'Invalid plan, period or GHS amount' USING errcode='22023';
  END IF;
  SELECT revision INTO v_revision
    FROM platform.billing_price_schedule_state WHERE singleton=1 FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pricing approval registry is missing' USING errcode='55000';
  END IF;
  INSERT INTO platform.billing_price_drafts(
    plan_code,period_type,amount_minor,enabled,updated_by)
  VALUES(p_plan,p_period,p_amount,p_enabled,p_actor)
  ON CONFLICT(plan_code,period_type) DO UPDATE SET
    amount_minor=excluded.amount_minor,enabled=excluded.enabled,
    updated_by=excluded.updated_by,updated_at=now();
  INSERT INTO platform.admin_audit_events(
    actor_user_id,action,target_type,target_id,details)
  VALUES(p_actor,'platform.billing.price_draft_updated',
    'billing_price',p_plan||':'||p_period,
    jsonb_build_object('amountMinor',p_amount,'enabled',p_enabled,
                       'activeRevision',v_revision));
  RETURN jsonb_build_object('staged',true,'activeRevision',v_revision);
END
$function$;

-- Only the MFA-reverified Worker path calls this explicitly, and the database
-- independently checks the live session, expected revision and preview hash.
-- Every update, revision, audit event and draft cleanup commits atomically.
CREATE OR REPLACE FUNCTION platform.publish_billing_price_schedule(
  p_actor uuid,p_session uuid,p_expected_revision bigint,
  p_expected_digest text,p_reason text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,platform AS $function$
DECLARE
  v_state platform.billing_price_schedule_state%rowtype;
  v_preview jsonb;
  v_digest text;
  v_revision bigint;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM platform.admin_sessions s
    JOIN platform.admins a ON a.user_id=s.user_id
    JOIN authn.users u ON u.id=s.user_id
    WHERE s.id=p_session AND s.user_id=p_actor
      AND s.assurance_level>=2 AND s.revoked_at IS NULL AND s.expires_at>now()
      AND a.active AND a.mfa_required AND a.role='platform_super_admin'
      AND u.disabled_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Current Platform Super Administrator MFA session required'
      USING errcode='42501';
  END IF;
  IF length(btrim(COALESCE(p_reason,''))) NOT BETWEEN 30 AND 500
     OR p_expected_digest !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'A reviewed tariff digest and 30-500 character reason are required'
      USING errcode='22023';
  END IF;
  SELECT * INTO v_state FROM platform.billing_price_schedule_state
    WHERE singleton=1 FOR UPDATE;
  IF NOT FOUND OR v_state.revision IS DISTINCT FROM p_expected_revision THEN
    RAISE EXCEPTION 'Price approval changed. Refresh and review again.'
      USING errcode='40001';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM platform.billing_price_drafts) THEN
    RAISE EXCEPTION 'There are no draft prices to approve' USING errcode='55000';
  END IF;
  v_preview:=platform.billing_price_draft_preview();
  v_digest:=v_preview->>'digest';
  IF v_preview->>'valid'<>'true'
     OR v_digest IS DISTINCT FROM p_expected_digest
     OR v_digest IS NOT DISTINCT FROM v_state.approved_digest THEN
    RAISE EXCEPTION 'The six-price schedule changed, is invalid or was already approved'
      USING errcode='40001';
  END IF;
  UPDATE platform.billing_prices p
    SET amount_minor=d.amount_minor,enabled=d.enabled,
        updated_by=p_actor,updated_at=now()
    FROM platform.billing_price_drafts d
    WHERE p.plan_code=d.plan_code AND p.period_type=d.period_type;
  DELETE FROM platform.billing_price_drafts;
  -- Recompute against actual committed-in-transaction price rows.
  IF (platform.billing_price_draft_preview()->>'digest') IS DISTINCT FROM v_digest THEN
    RAISE EXCEPTION 'The final sale prices differ from the approved preview'
      USING errcode='40001';
  END IF;
  v_revision:=v_state.revision+1;
  UPDATE platform.billing_price_schedule_state SET
    revision=v_revision,approved_digest=v_digest,
    approved_by=p_actor,approved_at=now(),updated_at=now()
    WHERE singleton=1;
  INSERT INTO platform.billing_price_schedule_revisions(
    revision,approved_digest,approved_snapshot,approved_by,reason)
  VALUES(v_revision,v_digest,v_preview->'items',p_actor,btrim(p_reason));
  INSERT INTO platform.admin_audit_events(
    actor_user_id,action,target_type,target_id,details)
  VALUES(p_actor,'platform.billing.price_schedule_approved',
    'billing_schedule',v_revision::text,
    jsonb_build_object('revision',v_revision,'digest',v_digest,
      'availableCount',(v_preview->>'availableCount')::integer,'reason',btrim(p_reason)));
  RETURN jsonb_build_object(
    'approved',true,'revision',v_revision,'digest',v_digest,
    'availableCount',(v_preview->>'availableCount')::integer);
END
$function$;

REVOKE ALL ON platform.billing_price_schedule_state FROM PUBLIC;
REVOKE ALL ON platform.billing_price_drafts FROM PUBLIC;
REVOKE ALL ON platform.billing_price_schedule_revisions FROM PUBLIC;
REVOKE INSERT,UPDATE,DELETE ON platform.billing_prices FROM edusentia_worker_runtime;
GRANT SELECT ON platform.billing_prices TO edusentia_worker_runtime;
GRANT SELECT ON platform.billing_price_schedule_state TO edusentia_worker_runtime;
GRANT SELECT ON platform.billing_price_drafts TO edusentia_worker_runtime;
GRANT SELECT ON platform.billing_price_schedule_revisions TO edusentia_worker_runtime;
REVOKE ALL ON FUNCTION platform.billing_price_draft_preview() FROM PUBLIC;
REVOKE ALL ON FUNCTION platform.stage_billing_price(uuid,uuid,text,text,integer,boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION platform.publish_billing_price_schedule(uuid,uuid,bigint,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform.billing_price_draft_preview() TO edusentia_worker_runtime;
GRANT EXECUTE ON FUNCTION platform.stage_billing_price(uuid,uuid,text,text,integer,boolean) TO edusentia_worker_runtime;
GRANT EXECUTE ON FUNCTION platform.publish_billing_price_schedule(uuid,uuid,bigint,text,text) TO edusentia_worker_runtime;

INSERT INTO app.schema_migrations(version) VALUES
 ('0025t_workflow_free_billing_price_approvals')
ON CONFLICT DO NOTHING;
COMMIT;
