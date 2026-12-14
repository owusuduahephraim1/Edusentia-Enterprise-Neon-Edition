-- Disposable PG17 acceptance fixture only. No real school credentials,
-- learner records, cloud connections, actual device tokens or sends.
CREATE SCHEMA authn;
ALTER TABLE app.tenants ADD COLUMN status text NOT NULL DEFAULT 'active';
CREATE TABLE authn.users(id uuid PRIMARY KEY,disabled_at timestamptz);
CREATE TABLE authn.sessions(
 id uuid PRIMARY KEY,user_id uuid NOT NULL,tenant_id uuid NOT NULL,
 role text NOT NULL,assurance_level smallint NOT NULL DEFAULT 1,
 expires_at timestamptz NOT NULL,revoked_at timestamptz
);
CREATE TABLE app.tenant_memberships(
 tenant_id uuid NOT NULL,user_id uuid NOT NULL,role text NOT NULL,
 status text NOT NULL,PRIMARY KEY(tenant_id,user_id)
);
INSERT INTO authn.users(id) VALUES
 ('00000000-0000-4000-8000-000000000020'),
 ('00000000-0000-4000-8000-000000000040');
INSERT INTO authn.sessions(id,user_id,tenant_id,role,expires_at) VALUES
 ('00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000020',
  '00000000-0000-4000-8000-000000000010','class_teacher',now()+interval '4 hours'),
 ('00000000-0000-4000-8000-000000000002',
  '00000000-0000-4000-8000-000000000040',
  '00000000-0000-4000-8000-000000000010','subject_teacher',now()+interval '4 hours');
INSERT INTO app.tenant_memberships(tenant_id,user_id,role,status) VALUES
 ('00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000020','class_teacher','active'),
 ('00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000040','subject_teacher','active');

-- Deterministic, tiny stand-in for the separately tested production
-- smart_reminder_preview(). The same function contract is called by queue RPCs.
CREATE FUNCTION public.smart_reminder_preview() RETURNS jsonb
LANGUAGE sql STABLE AS $f$
 SELECT CASE WHEN auth.uid()='00000000-0000-4000-8000-000000000020'::uuid
      AND public.current_app_role()='class_teacher'
      AND app.current_tenant_id()='00000000-0000-4000-8000-000000000010'::uuid
    THEN jsonb_build_array(jsonb_build_object(
      'kind','attendance','due',true,
      'reminderKey','attendance:00000000-0000-4000-8000-000000000050:synthetic'),
      jsonb_build_object(
      'kind','attendance','due',true,
      'reminderKey','attendance:00000000-0000-4000-8000-000000000051:synthetic'))
    ELSE '[]'::jsonb END
$f$;
