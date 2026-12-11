begin;

-- Fix 0025g in a new, auditable master-only migration; never edit an
-- already installed migration or relax plan_authorizations table privileges.
do $guard$
begin
  if current_database()<>'edusentia'
     or current_user not in ('edusentia_owner','postgres') then
    raise exception 'paid_code_reissue_fix_requires_master_owner' using errcode='42501';
  end if;
  if not exists(select 1 from app.schema_migrations
      where version='0025g_platform_subscription_billing')
     or to_regprocedure('platform.reissue_paid_order_authorization(uuid,uuid,text,text,text)') is null then
    raise exception 'existing_paid_billing_function_required' using errcode='55000';
  end if;
end
$guard$;

create or replace function platform.reissue_paid_order_authorization(
  p_order_id uuid,
  p_actor uuid,
  p_code_hash text,
  p_code_hint text,
  p_reason text
) returns jsonb language plpgsql security invoker as $$
declare o platform.billing_orders%rowtype;
        previous_code platform.plan_authorizations%rowtype;
        issued jsonb;
        new_auth_id uuid;
begin
  if length(trim(coalesce(p_reason,'')))<10 then
    raise exception 'reissue_reason_at_least_ten_characters_required' using errcode='22023';
  end if;
  select * into o from platform.billing_orders where id=p_order_id for update;
  if not found then raise exception 'billing_order_not_found' using errcode='P0002'; end if;
  if o.status<>'activation_issued' or o.verified_at is null or o.authorization_id is null then
    raise exception 'only_verified_unredeemed_paid_orders_can_reissue' using errcode='55000';
  end if;
  -- The billing order row lock above serializes all reissues for this order.
  -- The privileged revoke_plan_authorization RPC acquires the authorization
  -- row lock and rechecks its status. This read requires only SELECT and
  -- preserves the Worker role's prohibition on direct authorization writes.
  select * into previous_code from platform.plan_authorizations
    where id=o.authorization_id and tenant_id=o.tenant_id;
  if not found or previous_code.status not in('issued','expired') then
    raise exception 'already_used_revoked_or_claimed_codes_cannot_be_reissued' using errcode='55000';
  end if;
  if (select count(*) from platform.billing_events
      where order_id=o.id and event_type='authorization_reissued'
      and created_at>now()-interval '24 hours')>=3 then
    raise exception 'code_reissue_limit_reached' using errcode='55000';
  end if;
  if previous_code.status='issued' then
    perform platform.revoke_plan_authorization(
      previous_code.id,o.tenant_id,p_actor,'Paid order code replacement: '||p_reason
    );
  end if;
  select platform.issue_plan_authorization(
    o.tenant_id,p_actor,o.plan_code,o.period_type,
    previous_code.license_period_label,previous_code.license_starts_at,
    previous_code.license_expires_at,previous_code.license_grace_days,
    p_code_hash,p_code_hint,now()+interval '72 hours',p_reason
  ) into issued;
  select id into new_auth_id from platform.plan_authorizations
    where code_hash=p_code_hash and tenant_id=o.tenant_id;
  if new_auth_id is null then raise exception 'replacement_authorization_not_recorded'; end if;
  update platform.billing_orders set authorization_id=new_auth_id,
    authorized_by=p_actor,authorized_at=now(),updated_at=now()
    where id=o.id;
  insert into platform.billing_events(order_id,event_type,details)
    values(o.id,'authorization_reissued',jsonb_build_object(
      'previous_authorization_id',previous_code.id,
      'new_authorization_id',new_auth_id,
      'actor_id',p_actor,'reason',left(p_reason,300)
    ));
  return jsonb_build_object('ok',true,'orderId',o.id,
    'authorizationId',new_auth_id,'codeHint',p_code_hint);
end;
$$;

-- Restrict invocation to the authenticated Worker identities. Do not grant
-- direct UPDATE on plan_authorizations or bypass the existing MFA-backed route.
revoke all on function platform.reissue_paid_order_authorization(uuid,uuid,text,text,text) from public;
grant execute on function platform.reissue_paid_order_authorization(uuid,uuid,text,text,text)
  to edusentia_worker_runtime,edusentia_runtime;

insert into app.schema_migrations(version)
  values('0025o_paid_license_reissue_runtime_privilege_fix') on conflict do nothing;

commit;
