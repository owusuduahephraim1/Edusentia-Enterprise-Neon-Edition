-- Central platform only. No backfill and no code in metadata, audits or links.
BEGIN;
SET LOCAL lock_timeout='4s';
CREATE TABLE platform.activation_mail (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL, auth_id uuid NOT NULL,
 tenant_id uuid NOT NULL, actor uuid NOT NULL, seq smallint NOT NULL CHECK(seq BETWEEN 0 AND 3),
 recipient text, envelope text, state text NOT NULL CHECK(state IN
 ('pending','sending','sent','delivered','failed','held','cancelled')),
 attempts integer NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(), due timestamptz DEFAULT now(),
 claim uuid, provider_id uuid, detail text, UNIQUE(auth_id,seq)
);
CREATE INDEX activation_mail_due ON platform.activation_mail(due) WHERE due IS NOT NULL;
CREATE INDEX activation_mail_order ON platform.activation_mail(order_id,created_at DESC);
ALTER TABLE platform.activation_mail ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON platform.activation_mail FROM PUBLIC,edusentia_worker_runtime,edusentia_runtime;

-- A settled order must point to the exact unused authorization. The address
-- is never supplied by the client or inferred from a school's name.
CREATE VIEW platform.activation_mail_target AS
 SELECT o.id order_id,o.tenant_id,a.id auth_id,a.code_hash,a.issued_by,
 t.school_name,t.tenant_code,a.to_plan_code plan,a.license_period_label period,
 a.license_starts_at starts,a.expires_at valid_until,
 CASE WHEN r.status='active' AND u.verified_at IS NOT NULL
   AND u.email_normalized=lower(btrim(r.contact_email))
   AND u.email_normalized=lower(btrim(t.admin_email))
   AND u.email_normalized=lower(btrim(o.contact_email))
   AND length(u.email_normalized)<=254
   AND u.email_normalized ~ '^[^[:space:]@,;<>]+@[^[:space:]@,;<>]+[.][a-z]{2,}$'
   AND u.email_normalized !~ '@[a-z]{3}[0-9]{6}[.]app$'
 THEN u.email_normalized END recipient
 FROM platform.billing_orders o JOIN platform.tenant_control t ON t.tenant_id=o.tenant_id
 JOIN platform.plan_authorizations a ON a.id=o.authorization_id AND a.tenant_id=t.tenant_id
 LEFT JOIN platform.school_registrations r ON r.id=t.registration_id AND r.tenant_id=t.tenant_id
 LEFT JOIN platform.registration_applicant_accounts u ON u.registration_id=r.id
 WHERE o.status='activation_issued' AND o.verified_at IS NOT NULL AND o.provider_transaction_id IS NOT NULL
   AND o.authorized_by=a.issued_by AND o.plan_code=a.to_plan_code AND o.period_type=a.license_period_type
   AND t.status IN ('active','suspended') AND t.database_state='isolated_ready' AND a.status='issued'
   AND a.used_at IS NULL AND a.revoked_at IS NULL AND a.redeemed_at IS NULL
   AND a.expires_at>now() AND a.license_expires_at>now();
REVOKE ALL ON platform.activation_mail_target FROM PUBLIC,edusentia_worker_runtime,edusentia_runtime;

CREATE FUNCTION platform.activation_mail_queue(p_actor uuid,p_order uuid,p_hash text,p_envelope text,p_previous uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE target record; prior platform.activation_mail%ROWTYPE; job platform.activation_mail%ROWTYPE;
BEGIN
 IF NOT EXISTS(SELECT FROM platform.admins WHERE user_id=p_actor AND active AND role='platform_super_admin' AND mfa_required)
 THEN RAISE EXCEPTION 'administrator_required' USING errcode='42501'; END IF;
 PERFORM 1 FROM platform.billing_orders WHERE id=p_order FOR UPDATE;
 SELECT * INTO target FROM platform.activation_mail_target WHERE order_id=p_order;
 IF NOT FOUND THEN RAISE EXCEPTION 'verified_unused_authorization_required' USING errcode='55000'; END IF;
 IF p_previous IS NULL THEN
   IF target.issued_by IS DISTINCT FROM p_actor OR p_hash IS DISTINCT FROM target.code_hash OR
     p_envelope IS NULL OR p_envelope !~ '^[0-9a-f]{102}$' THEN RAISE EXCEPTION 'invalid_activation_envelope'; END IF;
 ELSE
   SELECT * INTO prior FROM platform.activation_mail WHERE auth_id=target.auth_id ORDER BY seq DESC LIMIT 1 FOR UPDATE;
   IF NOT FOUND OR prior.id<>p_previous OR prior.state NOT IN ('sent','delivered','failed')
      OR prior.seq>=3 OR prior.created_at>now()-interval '2 minutes' OR prior.envelope IS NULL
      OR target.recipient IS NULL OR prior.recipient IS DISTINCT FROM target.recipient
      OR prior.detail IN ('bounced','complained','suppressed')
   THEN RAISE EXCEPTION 'resend_not_available' USING errcode='55000'; END IF;
   p_envelope:=prior.envelope;
 END IF;
 INSERT INTO platform.activation_mail(order_id,auth_id,tenant_id,actor,seq,recipient,envelope,state,detail,due)
 VALUES(p_order,target.auth_id,target.tenant_id,p_actor,coalesce(prior.seq+1,0),target.recipient,
   CASE WHEN target.recipient IS NOT NULL THEN p_envelope END,
   CASE WHEN target.recipient IS NULL THEN 'held' ELSE 'pending' END,
   CASE WHEN target.recipient IS NULL THEN 'verify_registered_address' END,
   CASE WHEN target.recipient IS NOT NULL THEN now() END)
 ON CONFLICT(auth_id,seq) DO NOTHING RETURNING * INTO job;
 IF NOT FOUND THEN RETURN 'already_queued'; END IF;
 INSERT INTO platform.admin_audit_events(actor_user_id,action,target_type,target_id,details)
 VALUES(p_actor,CASE WHEN p_previous IS NULL THEN 'activation.email.queued' ELSE 'activation.email.resend' END,
 'billing_order',p_order::text,jsonb_build_object('authorization',target.auth_id,'job',job.id,'state',job.state));
 RETURN job.state;
END $$;

CREATE FUNCTION platform.activation_mail_history(p_order uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',j.id,'status',j.state,'at',j.created_at,'updated',j.updated_at,
 'attempts',j.attempts,'detail',j.detail,'resend',j.seq>0,'current',o.authorization_id=j.auth_id,
 'canResend',coalesce(t.recipient=j.recipient AND j.seq<3 AND j.state IN ('sent','delivered','failed')
 AND j.envelope IS NOT NULL AND coalesce(j.detail,'') NOT IN ('bounced','complained','suppressed')
 AND j.created_at<=now()-interval '2 minutes' AND NOT EXISTS(SELECT FROM platform.activation_mail x WHERE x.auth_id=j.auth_id AND x.seq>j.seq),false))
 ORDER BY j.created_at DESC,j.seq DESC),'[]'::jsonb)
 FROM platform.activation_mail j JOIN platform.billing_orders o ON o.id=j.order_id
 LEFT JOIN platform.activation_mail_target t ON t.auth_id=j.auth_id AND t.order_id=j.order_id
 WHERE j.order_id=p_order
$$;

CREATE FUNCTION platform.activation_mail_claim(p_claim uuid,p_order uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE j platform.activation_mail%ROWTYPE; t record;
BEGIN
 -- Bound retries even after a crash. Never replay outside the provider deduplication window.
 UPDATE platform.activation_mail SET envelope=NULL,claim=NULL,due=NULL,updated_at=now(),
   state=CASE WHEN state IN ('pending','sending') THEN 'cancelled' ELSE state END
 WHERE envelope IS NOT NULL AND NOT EXISTS(SELECT FROM platform.activation_mail_target v
  WHERE v.auth_id=activation_mail.auth_id AND v.order_id=activation_mail.order_id AND v.recipient=activation_mail.recipient);
 UPDATE platform.activation_mail SET state='failed',claim=NULL,due=NULL,detail='retry_limit',updated_at=now()
 WHERE state IN ('pending','sending') AND due<=now() AND (attempts>=5 OR created_at<=now()-interval '20 hours');
 SELECT * INTO j FROM platform.activation_mail
 WHERE due<=now() AND (p_order IS NULL OR order_id=p_order) AND state IN ('pending','sending','sent')
 ORDER BY (state='sent'),due LIMIT 1 FOR UPDATE SKIP LOCKED;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO t FROM platform.activation_mail_target
 WHERE auth_id=j.auth_id AND order_id=j.order_id AND tenant_id=j.tenant_id AND recipient=j.recipient;
 IF NOT FOUND THEN RETURN NULL; END IF;
 UPDATE platform.activation_mail SET claim=p_claim,due=now()+interval '3 minutes',updated_at=now(),
  state=CASE WHEN j.state='sent' THEN 'sent' ELSE 'sending' END,
  attempts=attempts+CASE WHEN j.state='sent' THEN 0 ELSE 1 END WHERE id=j.id;
 IF j.state='sent' THEN RETURN jsonb_build_object('id',j.id,'provider',j.provider_id); END IF;
 RETURN jsonb_build_object('id',j.id,'envelope',j.envelope,'hash',t.code_hash,'recipient',j.recipient,
   'school',t.school_name,'schoolCode',t.tenant_code,'plan',t.plan,'period',t.period,
   'starts',t.starts,'expires',t.valid_until,'orderId',j.order_id);
END $$;

CREATE FUNCTION platform.activation_mail_finish(p_job uuid,p_claim uuid,p_event text,p_provider uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE j platform.activation_mail%ROWTYPE; next_state text; retry_at timestamptz;
BEGIN
 SELECT * INTO j FROM platform.activation_mail WHERE id=p_job AND claim=p_claim FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 IF j.state='sent' THEN
  IF p_event='delivered' THEN next_state:='delivered';
  ELSIF p_event IN ('bounced','complained','suppressed','failed') THEN next_state:='failed';
  ELSE next_state:='sent';
   IF p_event<>'status_unavailable' AND j.created_at>now()-interval '24 hours' THEN retry_at:=now()+interval '15 minutes'; END IF;
  END IF;
 ELSIF p_event='accepted' AND p_provider IS NOT NULL THEN next_state:='sent';retry_at:=now()+interval '2 minutes';
 ELSIF p_event='retry' AND j.attempts<5 THEN next_state:='pending';retry_at:=now()+interval '2 minutes'*power(2,j.attempts-1);
 ELSE next_state:='failed'; END IF;
 UPDATE platform.activation_mail SET state=next_state,claim=NULL,updated_at=now(),due=retry_at,
 provider_id=coalesce(provider_id,p_provider),detail=CASE WHEN p_event IN
 ('retry','bounced','complained','suppressed','failed','status_unavailable','provider_rejected','integrity_error') THEN p_event END WHERE id=j.id;
 RETURN true;
END $$;

CREATE FUNCTION platform.activation_mail_retire() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 UPDATE platform.activation_mail SET envelope=NULL,claim=NULL,due=NULL,updated_at=now(),
 state=CASE WHEN state IN ('pending','sending') THEN 'cancelled' ELSE state END
 WHERE auth_id=OLD.id AND envelope IS NOT NULL;
 RETURN NEW;
END $$;
CREATE TRIGGER activation_mail_retire AFTER UPDATE OF status ON platform.plan_authorizations
 FOR EACH ROW WHEN (NEW.status<>'issued' AND OLD.status='issued') EXECUTE FUNCTION platform.activation_mail_retire();
REVOKE ALL ON FUNCTION platform.activation_mail_retire() FROM PUBLIC,edusentia_worker_runtime,edusentia_runtime;
REVOKE ALL ON FUNCTION platform.activation_mail_queue(uuid,uuid,text,text,uuid),platform.activation_mail_history(uuid),
 platform.activation_mail_claim(uuid,uuid),platform.activation_mail_finish(uuid,uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform.activation_mail_queue(uuid,uuid,text,text,uuid),platform.activation_mail_history(uuid),
 platform.activation_mail_claim(uuid,uuid),platform.activation_mail_finish(uuid,uuid,text,uuid) TO edusentia_worker_runtime,edusentia_runtime;
INSERT INTO app.schema_migrations(version) VALUES('0025u_activation_mail');
COMMIT;
