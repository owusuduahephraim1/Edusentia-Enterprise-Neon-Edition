begin;

-- Grandfather existing school subscriptions, require verified paid activation
-- for NEW approved registrations. No existing tenant row is modified.
alter table platform.tenant_control add column if not exists requires_paid_activation boolean not null default false;

-- Prepared only. Requires verified registered-email ownership before automatic
-- self-service password setup is enabled. No existing tenant emails are changed.
CREATE OR REPLACE FUNCTION platform.approve_registration(p_registration_id uuid, p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'platform', 'app', 'authn', 'pg_catalog'
AS $function$
declare r platform.school_registrations%rowtype; v_tenant uuid:=gen_random_uuid(); v_code text; v_slug text; v_domain text; v_admin_email text; v_plan uuid; v_limit integer;
begin
  if not exists(select 1 from platform.admins where user_id=p_actor and active and role='platform_super_admin' and mfa_required) then raise exception 'unauthorised' using errcode='42501'; end if;
  select * into r from platform.school_registrations where id=p_registration_id for update;if not found then raise exception 'registration_not_found' using errcode='P0002'; end if;
  if r.tenant_id is not null then return jsonb_build_object('ok',true,'tenant_id',r.tenant_id,'already_approved',true); end if;
  if r.status<>'pending' then raise exception 'registration_not_pending' using errcode='55000'; end if;
  if r.initial_license_configured_at is null or r.initial_license_starts_at is null or r.initial_license_expires_at is null then raise exception 'initial_license_required' using errcode='55000'; end if;
  select id,nullif(limits->>'max_students','')::integer into v_plan,v_limit from platform.license_plans where code='starter' and active limit 1;
  if v_plan is null then raise exception 'starter_plan_unavailable' using errcode='55000'; end if;
  v_code:=platform.next_tenant_code(r.school_name);v_slug:=left(platform.slugify(r.school_name),48)||'-'||right(v_code,6);v_domain:=lower(regexp_replace(v_code,'[^A-Za-z0-9]','','g'))||'.app';-- Preserve the administrator's registered email instead of inventing a new
  -- school-local email address. Setup remains token-gated after approval.
  v_admin_email:=lower(trim(r.contact_email));
  if v_admin_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+
  perform set_config('app.tenant_id',v_tenant::text,true);perform set_config('app.user_id',p_actor::text,true);perform set_config('app.role','platform_super_admin',true);perform set_config('app.aal','2',true);
  insert into app.tenants(id,code,name,institution_type,status) values(v_tenant,v_code,r.school_name,r.institution_type,'provisioning');
  insert into app.school_settings(tenant_id,legal_name,short_name) values(v_tenant,r.school_name,r.school_name);
  insert into app.tenant_licenses(tenant_id,plan_id,status,starts_at,expires_at) values(v_tenant,v_plan,'pending_activation',r.initial_license_starts_at,r.initial_license_expires_at);
  insert into platform.tenant_control(tenant_id,registration_id,tenant_code,school_name,slug,institution_type,admin_email,login_domain,status,plan_code,requires_paid_activation,license_status,license_period_type,license_period_label,license_started_at,license_expires_at,license_grace_days,license_grace_ends_at,student_capacity_base,student_capacity_limit,schema_version)
  values(v_tenant,r.id,v_code,r.school_name,v_slug,r.institution_type,v_admin_email,v_domain,'provisioning','starter',true,'pending_activation',r.initial_license_period_type,r.initial_license_period_label,r.initial_license_starts_at,r.initial_license_expires_at,greatest(0,least(90,coalesce(r.initial_license_grace_days,14))),r.initial_license_expires_at+make_interval(days=>greatest(0,least(90,coalesce(r.initial_license_grace_days,14)))),v_limit,v_limit,'0018');
  update platform.school_registrations set status='provisioning',tenant_id=v_tenant,requested_plan_code='starter',reviewed_at=now(),reviewed_by=p_actor,updated_at=now() where id=r.id;
  insert into platform.provisioning_jobs(tenant_id,idempotency_key,status,stage,blueprint_version) values(v_tenant,'tenant:'||v_tenant::text||':neon-v1.0.0','queued','queued','neon-v1.0.0');
  insert into platform.tenant_events(tenant_id,registration_id,event_type,actor_id,details) values(v_tenant,r.id,'registration_approved',p_actor,jsonb_build_object('plan_code','starter'));
  insert into platform.admin_audit_events(actor_user_id,action,target_type,target_id,details) values(p_actor,'platform.registration.approved','tenant',v_tenant::text,jsonb_build_object('registration_id',r.id,'tenant_code',v_code));
  return jsonb_build_object('ok',true,'tenant_id',v_tenant,'tenant_code',v_code,'admin_email',v_admin_email,'status','provisioning');
end$function$
 then
    raise exception 'invalid_school_admin_contact_email' using errcode='22023';
  end if;
  if exists(select 1 from platform.admins a join authn.users u on u.id=a.user_id
    where lower(u.email)=v_admin_email and a.active) then
    raise exception 'platform_admin_email_cannot_be_school_contact' using errcode='22023';
  end if;
  perform set_config('app.tenant_id',v_tenant::text,true);perform set_config('app.user_id',p_actor::text,true);perform set_config('app.role','platform_super_admin',true);perform set_config('app.aal','2',true);
  insert into app.tenants(id,code,name,institution_type,status) values(v_tenant,v_code,r.school_name,r.institution_type,'provisioning');
  insert into app.school_settings(tenant_id,legal_name,short_name) values(v_tenant,r.school_name,r.school_name);
  insert into app.tenant_licenses(tenant_id,plan_id,status,starts_at,expires_at) values(v_tenant,v_plan,'pending_activation',r.initial_license_starts_at,r.initial_license_expires_at);
  insert into platform.tenant_control(tenant_id,registration_id,tenant_code,school_name,slug,institution_type,admin_email,login_domain,status,plan_code,license_status,license_period_type,license_period_label,license_started_at,license_expires_at,license_grace_days,license_grace_ends_at,student_capacity_base,student_capacity_limit,schema_version)
  values(v_tenant,r.id,v_code,r.school_name,v_slug,r.institution_type,v_admin_email,v_domain,'provisioning','starter','pending_activation',r.initial_license_period_type,r.initial_license_period_label,r.initial_license_starts_at,r.initial_license_expires_at,greatest(0,least(90,coalesce(r.initial_license_grace_days,14))),r.initial_license_expires_at+make_interval(days=>greatest(0,least(90,coalesce(r.initial_license_grace_days,14)))),v_limit,v_limit,'0018');
  update platform.school_registrations set status='provisioning',tenant_id=v_tenant,requested_plan_code='starter',reviewed_at=now(),reviewed_by=p_actor,updated_at=now() where id=r.id;
  insert into platform.provisioning_jobs(tenant_id,idempotency_key,status,stage,blueprint_version) values(v_tenant,'tenant:'||v_tenant::text||':neon-v1.0.0','queued','queued','neon-v1.0.0');
  insert into platform.tenant_events(tenant_id,registration_id,event_type,actor_id,details) values(v_tenant,r.id,'registration_approved',p_actor,jsonb_build_object('plan_code','starter'));
  insert into platform.admin_audit_events(actor_user_id,action,target_type,target_id,details) values(p_actor,'platform.registration.approved','tenant',v_tenant::text,jsonb_build_object('registration_id',r.id,'tenant_code',v_code));
  return jsonb_build_object('ok',true,'tenant_id',v_tenant,'tenant_code',v_code,'admin_email',v_admin_email,'status','provisioning');
end$function$;

insert into app.schema_migrations(version) values ('0025h_registration_contact_email') on conflict do nothing;
commit;
