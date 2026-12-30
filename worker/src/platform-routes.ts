// Reference-parity Platform Administration routes: master control plane + isolated tenant databases.
import type { Env } from "./types";
import { db } from "./db";
import { restrictedRenewalDb } from "./renewal-db";
import { readJson, json, error } from "./http";
import { passwordHash, randomToken, sha256Hex } from "./crypto";
import { authenticatePlatform, platformLogin, completePlatformMfa, logoutPlatform, setPlatformCookie, clearPlatformCookie } from "./platform-auth";
import { verifyTurnstile } from "./turnstile";
import { provisionIsolatedTenant } from "./provisioning";
import { tenantDb } from "./tenant-db";
import { beginMfaEnrollment, listMfaFactors, removeMfaFactor, verifyMfaEnrollment } from "./mfa-management";
import { deleteIsolatedTenant } from "./deletion";
import { inspectTenantRelease } from "./tenant-release";
import { handlePlatformPackageAction, handlePlatformPackageTransfer } from "./platform-package-service";
import { handleBillingWebhook, handlePlatformBilling } from "./subscription-billing";
import { handleApplicantOnboarding } from "./applicant-onboarding";
import { passwordResetEnabled, requestSchoolPasswordReset } from "./school-password-reset";

async function authed(request:Request,env:Env){
  const ctx=await authenticatePlatform(request,env);
  if(!ctx)throw Object.assign(new Error("Platform administrator authentication is required"),{code:"unauthenticated",status:401});
  if(ctx.role!=="platform_super_admin"||ctx.assuranceLevel<2)throw Object.assign(new Error("A verified Platform Super Administrator session is required"),{code:"forbidden",status:403});
  return ctx;
}
function uuidPath(path:string,pattern:RegExp){const m=path.match(pattern);return m?.[1]||"";}
function asIso(value:any){const d=new Date(String(value||""));if(Number.isNaN(d.getTime()))throw Object.assign(new Error("A valid date/time is required"),{code:"validation_error",status:422});return d.toISOString();}
async function adminSetupHash(env:Env,token:string){return sha256Hex(`edusentia:tenant-admin-setup:v2:${token}:${env.SESSION_PEPPER}`);}
async function licenseAuthorizationHash(env:Env,code:string){return sha256Hex(`edusentia:licence-authorization:v1:${String(code||"").trim().toUpperCase()}:${env.SESSION_PEPPER}`);}
function licenseAuthorizationCode(){
  const alphabet="ABCDEFGHJKLMNPQRSTUVWXYZ23456789",bytes=new Uint8Array(16);crypto.getRandomValues(bytes);
  const chars=Array.from(bytes,b=>alphabet[b%alphabet.length]).join("");
  return `EDU-${chars.slice(0,4)}-${chars.slice(4,8)}-${chars.slice(8,12)}-${chars.slice(12,16)}`;
}
function setupLink(env:Env,token:string){
  const base=String(env.APP_ORIGIN||"").replace(/\/+$/,""),path=String(env.APP_BASE_PATH||"").replace(/\/+$/,"");
  return `${base}${path}/admin-setup.html?token=${encodeURIComponent(token)}`;
}
async function tenantControl(sql:any,tenantId:string){
  const rows=await sql`select * from platform.tenant_control where tenant_id=${tenantId}::uuid limit 1`;
  const row=rows[0] as any;
  if(!row)throw Object.assign(new Error("Tenant was not found"),{code:"tenant_not_found",status:404});
  if(row.database_state!=="isolated_ready"||!row.database_name)throw Object.assign(new Error("The isolated school database is not ready"),{code:"tenant_database_not_ready",status:409});
  return row;
}
async function refreshTenantSnapshot(env:Env,master:any,tenantId:string){
  const t=await tenantControl(master,tenantId),tenantSql=tenantDb(env,String(t.database_name));
  const [healthRows,capacityRows,release]=await Promise.all([
    tenantSql`select app.platform_health_snapshot(${tenantId}::uuid) result`,
    tenantSql`select app.platform_capacity_snapshot(${tenantId}::uuid) result`,
    inspectTenantRelease(tenantSql)
  ]);
  const health=(healthRows[0] as any)?.result||{},capacity=(capacityRows[0] as any)?.result||{};
  const releaseHealthy=release.ready;
  const healthy=Boolean(health.ok)&&releaseHealthy;
  await master.transaction([
    master`update platform.tenant_control set
      student_capacity_base=${capacity.base_limit??null},student_capacity_limit=${capacity.effective_limit??null},
      student_active_count=${Number(capacity.active||0)},student_total_count=${Number(capacity.total||0)},
      student_capacity_status=${String(capacity.status||"unknown")},student_admissions_blocked=${Boolean(capacity.admissions_blocked)},
      student_capacity_checked_at=now(),last_health_status=${healthy?"healthy":"degraded"},last_health_checked_at=now(),
      schema_version=${String(health.schema_version||"")},runtime_version=${String(health.runtime_version||"")},
      release_status=${releaseHealthy?"current":"drifted"},release_checked_at=now(),updated_at=now()
      where tenant_id=${tenantId}::uuid`,
    master`insert into platform.tenant_health(tenant_id,healthy,services) values(
      ${tenantId}::uuid,${healthy},${JSON.stringify([{service:"database",healthy:Boolean(health.ok),database:t.database_name},{service:"release",healthy:releaseHealthy,schemaVersion:health.schema_version,runtimeVersion:health.runtime_version,compatibilitySchemaVersion:release.compatibilitySchemaVersion,certifiedCoreReady:release.certifiedCoreReady},{service:"storage",healthy:Boolean(env.OBJECTS)}])}::jsonb)`
  ]);
  return {tenant:t,health:{...health,healthy,releaseHealthy,compatibilitySchemaVersion:release.compatibilitySchemaVersion,certifiedCoreReady:release.certifiedCoreReady},capacity};
}

export async function platformRoute(request:Request,env:Env,requestId:string):Promise<Response|null>{
  const url=new URL(request.url),p=url.pathname,method=request.method.toUpperCase(),sql=db(env);
  const billingWebhook=await handleBillingWebhook(request,env,sql,requestId);if(billingWebhook)return billingWebhook;
  const packageTransfer=await handlePlatformPackageTransfer(request,env);if(packageTransfer)return packageTransfer;
  const applicant=await handleApplicantOnboarding(request,env,sql,requestId);if(applicant)return applicant;

  if(method==="POST"&&p==="/api/public/school-registration"){
    const b=await readJson<any>(request);
    await verifyTurnstile(env,String(b.turnstileToken||""),request,"school_registration");
    const school=String(b.schoolName||"").trim().slice(0,200),name=String(b.contactName||"").trim().slice(0,160),email=String(b.contactEmail||"").trim().toLowerCase().slice(0,254);
    const phone=String(b.contactPhone||"").trim().slice(0,60),country=String(b.country||"").trim().slice(0,100),institutionType=String(b.institutionType||"basic_jhs").trim().toLowerCase();
    const allowed=new Set(["basic_jhs","senior_high"]);
    if(!["government","private"].includes(b.ownership))return error("invalid_ownership","Select public or private ownership",422,requestId);
    if(school.length<2||name.length<2||!/^\S+@\S+\.\S+$/.test(email)||!allowed.has(institutionType))return error("invalid_registration","Enter valid school and contact details",422,requestId);
    try{
      const rows=await sql`insert into platform.school_registrations(school_name,contact_name,contact_email,contact_phone,country,requested_plan_code,institution_type,requested_ownership,status) values(${school},${name},${email},${phone},${country},'starter',${institutionType},${b.ownership},'pending') returning id,status,created_at,requested_plan_code,institution_type`;
      return json({ok:true,registration:rows[0]},201);
    }catch(e:any){
      if(String(e?.code||"")==="23505")return error("registration_already_open","A registration is already open for this contact email",409,requestId);
      throw e;
    }
  }

  const schoolCode=p.match(/^\/api\/public\/schools\/([A-Za-z]{3}-\d{6}|[A-Za-z]{3}\d{2}(?:-\d{2,6})?)$/)?.[1]?.toUpperCase();
  if(method==="GET"&&schoolCode){
    let canonicalCode=schoolCode;
    if(/^[A-Z]{3}[0-9]{2}(?:-[0-9]{2,6})?$/.test(schoolCode)){
      const aliases=await sql`select tenant_code from platform.tenant_control
        where public_school_code=${schoolCode}
          and status='active' and database_state='isolated_ready' limit 1`;
      canonicalCode=String((aliases[0] as any)?.tenant_code||schoolCode);
    }
    const rows=await sql`select * from platform.resolve_public_school(${canonicalCode})`;
    if(!rows[0])return error("school_not_found","School workspace was not found",404,requestId);
    return json({ok:true,school:{...rows[0],public_school_code:schoolCode===canonicalCode?null:schoolCode}});
  }

  if(method==="GET"&&p==="/api/public/password-reset-capability")
    return json({ok:true,passwordResetEmailEnabled:passwordResetEnabled(env)});

  if(method==="POST"&&p==="/api/public/access-recovery"){
    const b=await readJson<any>(request);
    await verifyTurnstile(env,String(b.turnstileToken||""),request,"access_recovery");
    const identifier=String(b.identifier||"").trim(),contactEmail=String(b.contactEmail||"").trim().toLowerCase(),recoveryType=String(b.recoveryType||"mfa").trim();
    if(identifier.length<3||!/^\S+@\S+\.\S+$/.test(contactEmail)||!["password","mfa","both"].includes(recoveryType))return error("invalid_recovery_request","Enter the school code or administrator email and the registered school administrator email",422,requestId);
    if(recoveryType==="password"&&passwordResetEnabled(env))
      return json(await requestSchoolPasswordReset(env,sql,identifier,contactEmail),202);
    await sql`select platform.submit_access_recovery(${identifier},${contactEmail},${recoveryType})`;
    return json({ok:true,accepted:true,message:"If the submitted details match the registered school record, the protected request is now awaiting Platform Administrator review."},202);
  }

  if(method==="POST"&&p==="/api/public/admin-setup/inspect"){
    const b=await readJson<any>(request),token=String(b.token||"").trim();
    if(!token||token.length>1024)return error("invalid_setup_token","The administrator setup link is invalid",400,requestId);
    const hash=await adminSetupHash(env,token),rows=await sql`select * from platform.inspect_tenant_admin_handoff(${hash})`,row=rows[0] as any;
    if(!row)return error("setup_token_invalid_or_expired","This administrator setup link is invalid or has expired",410,requestId);
    return json({ok:true,setup:{tenantCode:row.tenant_code,schoolName:row.school_name,adminEmail:row.admin_email,purpose:row.purpose,expiresAt:row.expires_at}});
  }

  if(method==="POST"&&p==="/api/public/admin-setup/complete"){
    const b=await readJson<any>(request),token=String(b.token||"").trim(),password=String(b.password||"");
    await verifyTurnstile(env,String(b.turnstileToken||""),request,"admin_setup");
    if(!token||token.length>1024)return error("invalid_setup_token","The administrator setup link is invalid",400,requestId);
    if(password.length<12)return error("weak_password","Administrator password must contain at least 12 characters",422,requestId);
    const hash=await adminSetupHash(env,token),rows=await sql`select * from platform.inspect_tenant_admin_handoff(${hash})`,handoff=rows[0] as any;
    if(!handoff)return error("setup_token_invalid_or_expired","This administrator setup link is invalid or has expired",410,requestId);
    const credential=await passwordHash(password),tenantSql=tenantDb(env,String(handoff.database_name));
    // Consume first, atomically in the master DB. A parallel replay can NEVER
    // overwrite the password after the first successful token consumption.
    const consumed=await sql`select platform.consume_tenant_admin_handoff(${hash}) result`;
    const result=(consumed[0] as any)?.result;
    if(!result||String(result.tenant_id)!==String(handoff.tenant_id)||
      String(result.admin_email).toLowerCase()!==String(handoff.admin_email).toLowerCase())
      throw Object.assign(new Error("Password setup token is no longer valid"),{code:"setup_token_invalid_or_expired",status:410});
    await tenantSql`select authn.platform_set_initial_password_by_email(${handoff.tenant_id}::uuid,${String(handoff.admin_email)},${credential.hash},${credential.salt})`;
    await tenantSql`update authn.login_challenges set used_at=coalesce(used_at,now())
      where tenant_id=${handoff.tenant_id}::uuid and used_at is null
      and user_id in (select u.id from authn.users u where lower(u.email)=lower(${String(handoff.admin_email)}))`;
    return json(result);
  }

  if(method==="POST"&&p==="/api/platform/bootstrap/initialize"){
    const supplied=request.headers.get("x-bootstrap-secret")||"",expected=env.PLATFORM_BOOTSTRAP_SECRET||env.BOOTSTRAP_ADMIN_SECRET||"";
    if(!expected||supplied!==expected)return error("bootstrap_denied","Platform bootstrap authorization failed",403,requestId);
    const b=await readJson<any>(request),password=String(b.password||"");
    if(password.length<12)return error("weak_password","Platform administrator password must contain at least 12 characters",422,requestId);
    const credential=await passwordHash(password);
    const rows=await sql`select platform.bootstrap_first_super_admin(${String(b.email||"").trim().toLowerCase()},${String(b.displayName||"").trim()},${credential.hash},${credential.salt}) result`;
    return json({ok:true,result:(rows[0] as any)?.result},201);
  }

  if(method==="POST"&&p==="/api/platform/auth/login"){
    const b=await readJson<any>(request);await verifyTurnstile(env,String(b.turnstileToken||""),request,"platform_login");return json(await platformLogin(env,b.email,b.password));
  }
  if(method==="POST"&&p==="/api/platform/auth/mfa/complete"){
    const b=await readJson<any>(request),result=await completePlatformMfa(env,b.challengeToken,b.code);const r=json({...result.session,recoveryCodes:result.recoveryCodes,sessionToken:result.token});r.headers.append("set-cookie",setPlatformCookie(env,result.token));return r;
  }
  if(method==="POST"&&p==="/api/platform/auth/logout"){
    await logoutPlatform(request,env);const r=json({ok:true});r.headers.append("set-cookie",clearPlatformCookie(env));return r;
  }
  if(method==="GET"&&p==="/api/platform/session"){
    const ctx=await authenticatePlatform(request,env);if(!ctx)return json({authenticated:false});
    return json({authenticated:true,user:{id:ctx.userId,email:ctx.email,displayName:ctx.displayName},platform:{role:ctx.role,roleLabel:"Platform Super Administrator"},session:{id:ctx.sessionId,assuranceLevel:ctx.assuranceLevel}});
  }

  if(method==="POST"&&(p==="/api/compat/functions/platform-package-manager"||p==="/api/compat/functions/platform-package-gateway")){
    const ctx=await authed(request,env),body=await readJson<Record<string,unknown>>(request);
    return json(await handlePlatformPackageAction(env,sql,ctx,body,url.origin));
  }

  if(!p.startsWith("/api/platform/"))return null;
  const ctx=await authed(request,env);
  // AAL2 Platform Super Administrator only. The source-of-truth email audit
  // never grants payment, registration or licence mutation privileges.
  if(p==="/api/platform/notifications/email"&&method==="GET"){
    if(env.PLATFORM_EMAIL_NOTIFICATIONS_ENABLED!=="true")
      return error("notification_service_disabled","System emails are not enabled",503,requestId);
    const jobs=await sql`select id,event_type,recipient_role,recipient_email,
      school_name,status,attempts,manual_retries,next_attempt_at,
      accepted_at,last_error_code,created_at
      from platform.system_email_outbox
      order by created_at desc limit 100`;
    return json({ok:true,jobs});
  }
  const retryJob=p.match(/^\/api\/platform\/notifications\/email\/([0-9a-f-]{36})\/retry$/i);
  if(method==="POST"&&retryJob){
    if(env.PLATFORM_EMAIL_NOTIFICATIONS_ENABLED!=="true")
      return error("notification_service_disabled","System emails are not enabled",503,requestId);
    const rows=await sql`select platform.retry_system_email_job(
      ${retryJob[1]}::uuid,${ctx.userId}::uuid) retried`;
    if((rows[0] as any)?.retried!==true)
      return error("email_not_retryable","Only exhausted email deliveries can be retried",409,requestId);
    return json({ok:true,retried:true});
  }

  const billingAdmin=await handlePlatformBilling(request,env,sql,ctx,requestId);
  if(billingAdmin)return billingAdmin;

  if(method==="POST"&&p==="/api/platform/packages/action"){
    const body=await readJson<Record<string,unknown>>(request);
    return json(await handlePlatformPackageAction(env,sql,ctx,body,url.origin));
  }
  if(method==="GET"&&p==="/api/platform/packages/status"){
    return json(await handlePlatformPackageAction(env,sql,ctx,{action:"status"},url.origin));
  }

  if(method==="GET"&&p==="/api/platform/mfa/factors"){
    return json({ok:true,factors:await listMfaFactors(sql,ctx.userId)});
  }
  if(method==="POST"&&p==="/api/platform/mfa/enroll"){
    const b=await readJson<any>(request);
    const enrollment=await beginMfaEnrollment(env,sql,ctx.userId,ctx.email,"Edusentia Platform Administration",String(b.friendlyName||""));
    await sql`insert into platform.admin_audit_events(actor_user_id,action,target_type,target_id,details)
      values(${ctx.userId}::uuid,'platform.mfa.enrollment_started','platform_admin',${ctx.userId},${JSON.stringify({friendlyName:"pending"})}::jsonb)`;
    return json({ok:true,enrollment},201);
  }
  const platformMfaFactor=p.match(/^\/api\/platform\/mfa\/factors\/([0-9a-f-]{36})\/(verify|remove)$/i);
  if(method==="POST"&&platformMfaFactor){
    const [,factorId,action]=platformMfaFactor,b=await readJson<any>(request);
    if(action==="verify"){
      const result=await verifyMfaEnrollment(env,sql,ctx.userId,factorId,String(b.code||""));
      await sql`insert into platform.admin_audit_events(actor_user_id,action,target_type,target_id,details)
        values(${ctx.userId}::uuid,'platform.mfa.factor_verified','mfa_factor',${factorId},'{}'::jsonb)`;
      return json(result);
    }
    const result=await removeMfaFactor(sql,ctx.userId,factorId);
    await sql`insert into platform.admin_audit_events(actor_user_id,action,target_type,target_id,details)
      values(${ctx.userId}::uuid,'platform.mfa.factor_removed','mfa_factor',${factorId},${JSON.stringify({verified:true})}::jsonb)`;
    return json(result);
  }


  if(method==="GET"&&p==="/api/platform/overview"){
    const [registrations,tenants,plans,jobs,events,health,audit,recovery,authorizations,deletions,releaseRows]=await Promise.all([
      sql`select * from platform.school_registrations order by created_at desc limit 200`,
      sql`select * from platform.tenant_control order by created_at desc limit 500`,
      sql`select * from platform.license_plans order by sort_order,code`,
      sql`select * from platform.provisioning_jobs order by created_at desc limit 250`,
      sql`select * from platform.tenant_events order by created_at desc limit 150`,
      sql`select * from platform.tenant_health order by checked_at desc limit 150`,
      sql`select * from platform.admin_audit_events order by created_at desc limit 150`,
      sql`select * from platform.access_recovery_requests where status in('pending','processing') order by requested_at desc limit 200`,
      sql`select * from platform.plan_authorizations order by issued_at desc limit 200`,
      sql`select * from platform.school_deletion_jobs order by created_at desc limit 100`,
      sql`select platform.release_gate() result`
    ]);
    const summary={
      pendingRegistrations:registrations.filter((r:any)=>r.status==="pending").length,
      activeTenants:tenants.filter((t:any)=>t.status==="active").length,
      provisioningTenants:tenants.filter((t:any)=>t.status==="provisioning").length,
      failedJobs:jobs.filter((j:any)=>j.status==="failed").length,
      suspendedTenants:tenants.filter((t:any)=>t.status==="suspended").length,
      capacityAttention:tenants.filter((t:any)=>["near_limit","at_limit","over_limit"].includes(String(t.student_capacity_status||""))).length,
      pendingRecovery:recovery.length
    };
    return json({ok:true,summary,registrations,tenants,plans,jobs,events,tenantHealth:health,auditEvents:audit,recoveryRequests:recovery,planAuthorizations:authorizations,deletionJobs:deletions,releaseGate:(releaseRows[0] as any)?.result||null,checkedAt:new Date().toISOString()});
  }

  // Master-only licence renewal preparation. AAL2 Platform Super Admin only.
  if(method==="GET"&&p==="/api/platform/license-renewals"){
    const renewalSql=await restrictedRenewalDb(env);
    const proposals=await renewalSql`select p.id,p.tenant_id,p.plan_code,p.period_type,p.period_label,
      p.starts_at,p.expires_at,p.grace_days,p.reason,p.status,p.created_at,p.updated_at,
      p.approved_at,p.issued_at,p.authorization_id,
      t.tenant_code,t.school_name,t.license_expires_at as current_expires_at,
      a.status as authorization_status,a.expires_at as code_valid_until
      from platform.license_renewal_proposals p
      join platform.tenant_control t on t.tenant_id=p.tenant_id
      left join platform.plan_authorizations a on a.id=p.authorization_id
      order by p.updated_at desc limit 250`;
    return json({ok:true,proposals});
  }
  if(method==="POST"&&p==="/api/platform/license-renewals"){
    const renewalSql=await restrictedRenewalDb(env);
    const b=await readJson<any>(request);
    const days=Number(b.graceDays);
    if(!Number.isInteger(days)||days<0||days>90)
      return error("invalid_grace_days","Select an explicit grace period from 0 to 90 days",422,requestId);
    const tenantId=String(b.tenantId||"");
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tenantId))
      return error("invalid_tenant","A valid existing school is required",422,requestId);
    const rows=await renewalSql`select platform.save_license_renewal_proposal(
      ${tenantId}::uuid,${ctx.userId}::uuid,
      ${String(b.planCode||"")},${String(b.periodType||"")},${String(b.periodLabel||"")},
      ${asIso(b.startsAt)}::timestamptz,${asIso(b.expiresAt)}::timestamptz,
      ${days}::integer,${String(b.reason||"")}
    ) result`;
    return json((rows[0] as any)?.result||{ok:false});
  }
  const renewalAction=p.match(/^\/api\/platform\/license-renewals\/([0-9a-f-]{36})\/(approve|cancel|issue)$/i);
  if(method==="POST"&&renewalAction){
    const renewalSql=await restrictedRenewalDb(env);
    const [,proposalId,action]=renewalAction;
    if(action==="approve"){
      const rows=await renewalSql`select platform.approve_license_renewal_proposal(
        ${proposalId}::uuid,${ctx.userId}::uuid
      ) result`;
      return json((rows[0] as any)?.result||{ok:false});
    }
    if(action==="cancel"){
      const b=await readJson<any>(request);
      const rows=await renewalSql`select platform.cancel_license_renewal_proposal(
        ${proposalId}::uuid,${ctx.userId}::uuid,${String(b.reason||"")}
      ) result`;
      return json((rows[0] as any)?.result||{ok:false});
    }
    // Code generation is separate from planning and approval, and the SQL RPC
    // refuses issuance outside the 48-hour window before coverage starts.
    const code=licenseAuthorizationCode();
    const hash=await licenseAuthorizationHash(env,code);
    const validUntil=new Date(Date.now()+72*60*60*1000).toISOString();
    const rows=await renewalSql`select platform.issue_approved_license_renewal(
      ${proposalId}::uuid,${ctx.userId}::uuid,${hash},${code.slice(-4)},
      ${validUntil}::timestamptz
    ) result`;
    return json({...((rows[0] as any)?.result||{}),authorizationCode:code});
  }

  let id=uuidPath(p,/^\/api\/platform\/registrations\/([0-9a-f-]{36})\/license$/i);
  if(method==="POST"&&id){
    const b=await readJson<any>(request),rows=await sql`select platform.configure_initial_license(${id}::uuid,${ctx.userId}::uuid,${String(b.periodType||"")},${String(b.periodLabel||"")},${asIso(b.startsAt)}::timestamptz,${asIso(b.expiresAt)}::timestamptz,${Number(b.graceDays??14)}::integer) result`;
    return json((rows[0] as any)?.result||{ok:true});
  }
  id=uuidPath(p,/^\/api\/platform\/registrations\/([0-9a-f-]{36})\/approve$/i);
  if(method==="POST"&&id){
    if(env.SCHOOL_APPLICANT_LOGIN_ENABLED==="true"){
      const verified=await sql`select 1 as ok from platform.registration_applicant_accounts
        where registration_id=${id}::uuid and verified_at is not null
          and password_hash is not null and password_salt is not null limit 1`;
      if(!verified[0])return error("applicant_not_verified","School approval requires the applicant's verified email and password setup",409,requestId);
    }
    const review=await readJson<any>(request);
    const [,rows]=await sql.transaction(tx=>[
      tx`select platform.review_ownership(${id}::uuid,${ctx.userId}::uuid,${String(review?.ownership||"")},${String(review?.reference||"")})`,
      tx`select platform.approve_registration(${id}::uuid,${ctx.userId}::uuid) result`
    ]);
    const approved=(rows[0] as any)?.result||{ok:true};
    // The public alias is minted atomically by the database's protected
    // tenant-insert trigger; the existing canonical code remains authoritative
    // for routing, provisioning and historical records.
    if(approved.tenant_id){
      const aliases=await sql`select public_school_code from platform.tenant_control
        where tenant_id=${String(approved.tenant_id)}::uuid limit 1`;
      return json({...approved,public_school_code:(aliases[0] as any)?.public_school_code||null});
    }
    return json(approved);
  }
  id=uuidPath(p,/^\/api\/platform\/registrations\/([0-9a-f-]{36})\/deny$/i);
  if(method==="POST"&&id){const b=await readJson<any>(request),rows=await sql`select platform.deny_registration(${id}::uuid,${ctx.userId}::uuid,${String(b.reason||"")}) result`;return json((rows[0] as any)?.result||{ok:true});}

  id=uuidPath(p,/^\/api\/platform\/registrations\/([0-9a-f-]{36})\/delete$/i);
  if(method==="POST"&&id){
    const b=await readJson<any>(request);
    const rows=await sql`
      select r.id,r.school_name,r.status,r.tenant_id,tc.tenant_code
        from platform.school_registrations r
        left join platform.tenant_control tc on tc.tenant_id=r.tenant_id
       where r.id=${id}::uuid
       limit 1`;
    const registration=rows[0] as any;
    if(!registration)return error("registration_not_found","School registration was not found",404,requestId);
    if(!["denied","rejected","cancelled"].includes(String(registration.status||""))){
      return error("registration_not_deletable","Only denied or cancelled school registrations can be permanently deleted",409,requestId);
    }
    const confirmation=String(b.confirmation||""),reason=String(b.reason||"");
    if(registration.tenant_id){
      const expected=String(registration.tenant_code||"");
      if(!expected||confirmation!==expected)return error("deletion_confirmation_mismatch","Deletion confirmation does not match the school code",422,requestId);
      return json(await deleteIsolatedTenant(env,String(registration.tenant_id),ctx.userId,`DELETE ${expected}`,reason));
    }
    const deleted=await sql`select platform.delete_denied_registration(${id}::uuid,${ctx.userId}::uuid,${confirmation},${reason}) result`;
    return json((deleted[0] as any)?.result||{ok:true,deleted:true});
  }

  id=uuidPath(p,/^\/api\/platform\/tenants\/([0-9a-f-]{36})\/provision$/i);
  if(method==="POST"&&id){
    const b=await readJson<any>(request),action=String(b.action||"complete");if(action==="resume")await sql`select platform.resume_provisioning(${id}::uuid,${ctx.userId}::uuid)`;return json(await provisionIsolatedTenant(env,id,ctx.userId));
  }
  id=uuidPath(p,/^\/api\/platform\/tenants\/([0-9a-f-]{36})\/status$/i);
  if(method==="POST"&&id){const b=await readJson<any>(request),rows=await sql`select platform.set_tenant_status(${id}::uuid,${ctx.userId}::uuid,${String(b.status||"")}) result`;return json((rows[0] as any)?.result||{ok:true});}

  id=uuidPath(p,/^\/api\/platform\/tenants\/([0-9a-f-]{36})\/capacity\/refresh$/i);
  if(method==="POST"&&id){return json(await refreshTenantSnapshot(env,sql,id));}

  id=uuidPath(p,/^\/api\/platform\/tenants\/([0-9a-f-]{36})\/capacity$/i);
  if(method==="POST"&&id){
    const b=await readJson<any>(request),limit=b.limit===null||b.limit===undefined||String(b.limit).trim()===""?null:Number(b.limit),reason=String(b.reason||"").trim();
    if(reason.length<5)return error("capacity_reason_required","Provide a reason for the capacity authorization",422,requestId);
    const t=await tenantControl(sql,id),tenantSql=tenantDb(env,String(t.database_name)),rows=await tenantSql`select app.platform_set_student_capacity(${id}::uuid,${limit}::integer) result`,capacity=(rows[0] as any)?.result||{};
    await sql`update platform.tenant_control set student_capacity_reason=${reason.slice(0,500)},student_capacity_base=${capacity.base_limit??null},student_capacity_limit=${capacity.effective_limit??null},student_active_count=${Number(capacity.active||0)},student_total_count=${Number(capacity.total||0)},student_capacity_status=${String(capacity.status||"unknown")},student_admissions_blocked=${Boolean(capacity.admissions_blocked)},student_capacity_checked_at=now(),updated_at=now() where tenant_id=${id}::uuid`;
    await sql`insert into platform.admin_audit_events(actor_user_id,action,target_type,target_id,details) values(${ctx.userId}::uuid,'platform.tenant.capacity_override','tenant',${id},${JSON.stringify({limit,reason:reason.slice(0,500)})}::jsonb)`;
    return json(capacity);
  }

  id=uuidPath(p,/^\/api\/platform\/tenants\/([0-9a-f-]{36})\/license$/i);
  if(method==="POST"&&id){
    const b=await readJson<any>(request),tenant=await tenantControl(sql,id);
    // Same-plan renewals must not bypass the separately approved proposal.
    if(String(b.planCode||"").trim().toLowerCase()===String(tenant.plan_code||"").trim().toLowerCase())
      return error("renewal_approval_required","Prepare and approve a renewal before generating a one-time code",409,requestId);
    const code=licenseAuthorizationCode(),hash=await licenseAuthorizationHash(env,code),validUntil=new Date(Date.now()+72*60*60*1000).toISOString();
    const rows=await sql`select platform.issue_plan_authorization(
      ${id}::uuid,${ctx.userId}::uuid,${String(b.planCode||"")},${String(b.periodType||"")},${String(b.periodLabel||"")},
      ${asIso(b.startsAt)}::timestamptz,${asIso(b.expiresAt)}::timestamptz,${Number(b.graceDays??14)}::integer,
      ${hash},${code.slice(-4)},${validUntil}::timestamptz,${String(b.reason||"Platform licence authorization")}
    ) result`;
    return json({...((rows[0] as any)?.result||{}),authorizationCode:code,codeHint:code.slice(-4)});
  }

  const authMatch=p.match(/^\/api\/platform\/tenants\/([0-9a-f-]{36})\/license-authorizations\/([0-9a-f-]{36})\/(revoke|delete)$/i);
  if(method==="POST"&&authMatch){
    const [,tenantId,authorizationId,action]=authMatch,b=await readJson<any>(request);
    const rows=action==="revoke"
      ?await sql`select platform.revoke_plan_authorization(${authorizationId}::uuid,${tenantId}::uuid,${ctx.userId}::uuid,${String(b.reason||"")}) result`
      :await sql`select platform.delete_revoked_plan_authorization(${authorizationId}::uuid,${tenantId}::uuid,${ctx.userId}::uuid,${String(b.confirmation||"")}) result`;
    return json((rows[0] as any)?.result||{ok:true});
  }

  id=uuidPath(p,/^\/api\/platform\/tenants\/([0-9a-f-]{36})\/admin-setup-link$/i);
  if(method==="POST"&&id){
    const token=randomToken(32),hash=await adminSetupHash(env,token),expiresAt=new Date(Date.now()+30*60*1000).toISOString();
    const rows=await sql`select platform.issue_tenant_admin_handoff(${id}::uuid,${ctx.userId}::uuid,${hash},'initial_setup',${expiresAt}::timestamptz,null) result`;
    return json({...((rows[0] as any)?.result||{}),setupLink:setupLink(env,token)});
  }

  const recoveryMatch=p.match(/^\/api\/platform\/recovery\/([0-9a-f-]{36})\/(resolve|deny)$/i);
  if(method==="POST"&&recoveryMatch){
    const [,requestIdValue,action]=recoveryMatch,b=await readJson<any>(request);
    if(action==="deny"){
      const rows=await sql`select platform.deny_access_recovery(${requestIdValue}::uuid,${ctx.userId}::uuid,${String(b.reason||"")}) result`;return json((rows[0] as any)?.result||{ok:true});
    }
    const mode=String(b.mode||"mfa"),claimedRows=await sql`select platform.claim_access_recovery(${requestIdValue}::uuid,${ctx.userId}::uuid,${mode}) result`,claim=(claimedRows[0] as any)?.result||{};
    const tenantSql=tenantDb(env,String(claim.database_name));
    if(mode==="mfa"||mode==="both")await tenantSql`select authn.platform_reset_mfa_by_email(${claim.tenant_id}::uuid,${String(claim.admin_email)})`;
    if(mode==="password"||mode==="both"){
      const token=randomToken(32),hash=await adminSetupHash(env,token),expiresAt=new Date(Date.now()+30*60*1000).toISOString(),purpose=mode==="both"?"password_and_mfa_recovery":"password_recovery";
      await sql`select platform.issue_tenant_admin_handoff(${claim.tenant_id}::uuid,${ctx.userId}::uuid,${hash},${purpose},${expiresAt}::timestamptz,${requestIdValue}::uuid)`;
      return json({ok:true,status:"processing",mode,tenantId:claim.tenant_id,adminEmail:claim.admin_email,setupLink:setupLink(env,token),expiresAt});
    }
    const completed=await sql`select platform.complete_access_recovery(${requestIdValue}::uuid,${ctx.userId}::uuid,${mode}) result`;
    return json((completed[0] as any)?.result||{ok:true});
  }

  id=uuidPath(p,/^\/api\/platform\/tenants\/([0-9a-f-]{36})\/delete$/i);
  if(method==="POST"&&id){
    const b=await readJson<any>(request);
    return json(await deleteIsolatedTenant(env,id,ctx.userId,String(b.confirmation||""),String(b.reason||"")));
  }

  id=uuidPath(p,/^\/api\/platform\/tenants\/([0-9a-f-]{36})\/health$/i);
  if(method==="POST"&&id){return json(await refreshTenantSnapshot(env,sql,id));}

  if(method==="POST"&&p==="/api/platform/release-gate"){
    const rows=await sql`select platform.record_release_gate() result`;return json((rows[0] as any)?.result||{ok:false});
  }

  return error("not_found","Platform endpoint not found",404,requestId);
}
