-- Separate physical school provisioning from verified commercial activation.
-- Reviewed 2026-12-12 after FEC-000004 was isolated_ready with an active
-- licence despite no matching paid order. Existing NIS-000001 remains untouched.
-- Apply only through the approved, direct-connection production migration gate.
BEGIN;

-- Apply to ANY eligible existing or future school, on an independently
-- verified master, never a tenant database. The protected workflow separately
-- pins the exact Neon project host and production branch before this SQL.
DO $scope$
BEGIN
  IF current_database()<>'edusentia'
     OR current_user NOT IN ('edusentia_owner','postgres')
     OR (SELECT count(*) FROM app.schema_migrations
       WHERE version IN ('0021_isolated_tenant_handoffs',
         '0025g_platform_subscription_billing','0025h_registration_contact_email'))<>3
  THEN
    RAISE EXCEPTION 'global_paid_invariant_master_prerequisites_required'
      USING ERRCODE='42501';
  END IF;
END
$scope$;

create or replace function platform.mark_isolated_tenant_ready(p_tenant_id uuid,p_actor uuid,p_database_name text,p_release_code text,p_release_manifest text)
returns jsonb language plpgsql security definer set search_path=platform,app,pg_catalog as $$
declare t platform.tenant_control%rowtype; v_next_license_status text;
begin
  if not exists(select 1 from platform.admins where user_id=p_actor and active and role='platform_super_admin' and mfa_required) then raise exception 'unauthorised' using errcode='42501'; end if;
  if p_database_name !~ '^edusentia_[a-z0-9_]{3,50}$' then raise exception 'invalid_tenant_database_name' using errcode='22023'; end if;
  select * into t from platform.tenant_control where tenant_id=p_tenant_id for update;
  if not found then raise exception 'tenant_not_found' using errcode='P0002'; end if;
  if t.status='denied' then raise exception 'denied_school_cannot_be_activated' using errcode='55000'; end if;
  -- Physical tenant readiness and commercial licence activation are separate.
  -- An approved paid school remains unpaid until an exact matching completed
  -- order and used authorization exist for its current plan and coverage.
  v_next_license_status:=case
    when not t.requires_paid_activation or exists(
    select 1 from platform.billing_orders bo
    join platform.plan_authorizations pa on pa.id=bo.authorization_id
    where bo.tenant_id=t.tenant_id and bo.status='active'
      and pa.tenant_id=t.tenant_id and pa.status='used'
      and pa.to_plan_code=t.plan_code
      and pa.license_starts_at=t.license_started_at
      and pa.license_expires_at=t.license_expires_at
      and bo.plan_code=t.plan_code
      and bo.period_type=t.license_period_type
  ) then 'active'
    else 'pending_activation'
  end;
  update platform.tenant_control set database_name=p_database_name,database_state='isolated_ready',status='active',license_status=v_next_license_status,runtime_version=p_release_code,schema_version='0020',release_status='current',release_manifest_sha256=coalesce(p_release_manifest,''),release_foundation_version='Edusentia-Enterprise-r42-v18-STABLE-20260919',release_source_schema_version=20,release_migration_count=20,release_worker_function_count=2,release_checked_at=now(),activated_at=coalesce(activated_at,now()),updated_at=now() where tenant_id=p_tenant_id;
  perform set_config('app.tenant_id',p_tenant_id::text,true);perform set_config('app.user_id',p_actor::text,true);perform set_config('app.role','platform_super_admin',true);perform set_config('app.aal','2',true);
  update app.tenants set status='active',updated_at=now() where id=p_tenant_id;
  update app.tenant_licenses set status=v_next_license_status,updated_at=now() where tenant_id=p_tenant_id;
  update platform.school_registrations set status='active',updated_at=now() where id=t.registration_id;
  update platform.provisioning_jobs set status='ready',stage='ready',completed_at=coalesce(completed_at,now()),updated_at=now() where tenant_id=p_tenant_id and status<>'cancelled';
  insert into platform.login_directory(email_normalized,tenant_id,tenant_code,database_name,role_hint,active)
  values(lower(t.admin_email),p_tenant_id,t.tenant_code,p_database_name,'system_admin',true)
  on conflict(email_normalized,tenant_id) do update set tenant_code=excluded.tenant_code,database_name=excluded.database_name,role_hint=excluded.role_hint,active=true,updated_at=now();
  insert into platform.tenant_events(tenant_id,registration_id,event_type,actor_id,details) values(p_tenant_id,t.registration_id,'isolated_tenant_ready',p_actor,jsonb_build_object('database_name',p_database_name,'release_code',p_release_code));
  insert into platform.admin_audit_events(actor_user_id,action,target_type,target_id,details) values(p_actor,'platform.tenant.isolated_ready','tenant',p_tenant_id::text,jsonb_build_object('database_name',p_database_name,'release_code',p_release_code));
  return jsonb_build_object('ok',true,'tenant_id',p_tenant_id,'tenant_code',t.tenant_code,'database_name',p_database_name,'admin_email',t.admin_email,'status','active');
end$$;


-- Reconcile premature active licences on all paid-gated tenants, without
-- modifying Nipe and other legacy tenants (requires_paid_activation=false).
-- Never treat a plan authorization without a matching active billing order as
-- paid activation evidence.
WITH unverified_paid AS (
  SELECT tc.tenant_id
  FROM platform.tenant_control tc
  WHERE tc.requires_paid_activation
    AND tc.license_status='active'
    AND NOT EXISTS (
      SELECT 1 FROM platform.billing_orders bo
      JOIN platform.plan_authorizations pa ON pa.id=bo.authorization_id
      WHERE bo.tenant_id=tc.tenant_id AND bo.status='active'
        AND pa.tenant_id=tc.tenant_id AND pa.status='used'
        AND pa.to_plan_code=tc.plan_code
        AND pa.license_starts_at=tc.license_started_at
        AND pa.license_expires_at=tc.license_expires_at
        AND bo.plan_code=tc.plan_code AND bo.period_type=tc.license_period_type
    )
)
UPDATE platform.tenant_control tc
SET license_status='pending_activation',updated_at=now()
FROM unverified_paid up
WHERE tc.tenant_id=up.tenant_id;

UPDATE app.tenant_licenses l
SET status='pending_activation',updated_at=now()
FROM platform.tenant_control tc
WHERE l.tenant_id=tc.tenant_id
  AND tc.requires_paid_activation
  AND tc.license_status='pending_activation'
  AND l.status='active';

INSERT INTO app.schema_migrations(version)
VALUES ('0025p_paid_license_provisioning_invariant')
ON CONFLICT DO NOTHING;

COMMIT;
