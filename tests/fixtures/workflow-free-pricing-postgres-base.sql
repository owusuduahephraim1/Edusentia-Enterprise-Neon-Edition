-- Disposable PostgreSQL 17 only; no live school, Paystack or customer data.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE SCHEMA app;
CREATE SCHEMA authn;
CREATE SCHEMA platform;
CREATE ROLE edusentia_worker_runtime NOLOGIN;
GRANT USAGE ON SCHEMA platform TO edusentia_worker_runtime;
CREATE TABLE app.schema_migrations(version text PRIMARY KEY);
CREATE TABLE authn.users(
 id uuid PRIMARY KEY,disabled_at timestamptz
);
CREATE TABLE platform.admins(
 user_id uuid PRIMARY KEY REFERENCES authn.users(id),active boolean NOT NULL,
 mfa_required boolean NOT NULL,role text NOT NULL
);
CREATE TABLE platform.admin_sessions(
 id uuid PRIMARY KEY,user_id uuid NOT NULL REFERENCES authn.users(id),
 assurance_level smallint NOT NULL,revoked_at timestamptz,expires_at timestamptz NOT NULL
);
CREATE TABLE platform.license_plans(
 code text PRIMARY KEY,name text NOT NULL,active boolean NOT NULL
);
CREATE TABLE platform.billing_prices(
 plan_code text NOT NULL REFERENCES platform.license_plans(code),
 period_type text NOT NULL CHECK(period_type IN ('academic_term','academic_year')),
 amount_minor integer NOT NULL,currency text NOT NULL DEFAULT 'GHS',
 enabled boolean NOT NULL,updated_by uuid,updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(plan_code,period_type)
);
CREATE TABLE platform.admin_audit_events(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 actor_user_id uuid,action text NOT NULL,target_type text NOT NULL,
 target_id text NOT NULL,details jsonb,created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE platform.billing_orders(
 id uuid PRIMARY KEY,reference text NOT NULL,amount_minor integer NOT NULL,
 status text NOT NULL
);
GRANT SELECT,INSERT,UPDATE ON platform.billing_prices TO edusentia_worker_runtime;
INSERT INTO authn.users(id) VALUES('90000000-0000-4000-8000-000000000001');
INSERT INTO platform.admins(user_id,active,mfa_required,role)
 VALUES('90000000-0000-4000-8000-000000000001',true,true,'platform_super_admin');
INSERT INTO platform.admin_sessions(id,user_id,assurance_level,expires_at)
 VALUES('90000000-0000-4000-8000-000000000002',
 '90000000-0000-4000-8000-000000000001',2,now()+interval '4 hours');
INSERT INTO platform.license_plans(code,name,active) VALUES
 ('starter','Starter',true),('professional','Professional',true),
 ('enterprise','Enterprise',true);
INSERT INTO platform.billing_prices(plan_code,period_type,amount_minor,currency,enabled)
 VALUES
 ('starter','academic_term',200,'GHS',true),
 ('starter','academic_year',500,'GHS',true),
 ('professional','academic_term',200,'GHS',true),
 ('professional','academic_year',1000,'GHS',true),
 ('enterprise','academic_term',200,'GHS',true),
 ('enterprise','academic_year',2000,'GHS',true);
INSERT INTO platform.billing_orders(id,reference,amount_minor,status)
 VALUES('90000000-0000-4000-8000-000000000003','EDS-SYNTHETIC',200,'active');
INSERT INTO app.schema_migrations(version)
 VALUES('0025g_platform_subscription_billing');
