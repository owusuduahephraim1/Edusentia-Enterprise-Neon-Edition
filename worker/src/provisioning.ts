// Isolated school provisioning uses the locked Neon tenant template.
import { neon } from "@neondatabase/serverless";
import type { Env } from "./types";
import { db } from "./db";
import { tenantDatabaseName, tenantDb, validateDatabaseName } from "./tenant-db";
import { inspectTenantRelease, TENANT_RUNTIME_VERSION } from "./tenant-release";

function ident(value:string){
  const v=validateDatabaseName(value);
  return '"'+v.replaceAll('"','""')+'"';
}
function templateIdent(env:Env){
  const value=String(env.TENANT_TEMPLATE_DATABASE||"edusentia_tenant_template");
  if(!/^edusentia_[a-z0-9_]{3,50}$/.test(value))throw Object.assign(new Error("Tenant template database is not configured safely"),{code:"tenant_template_invalid",status:500});
  return '"'+value.replaceAll('"','""')+'"';
}
async function raw(sql:any,text:string){return sql.query(text,[]);}

// Transfer only a verified applicant's existing scrypt hash. Never disclose,
// re-send, or rehash their plaintext password. MFA still runs on first tenant login.
// Reject missing/unverified applicant credentials BEFORE changing the master
// provisioning job or invoking CREATE DATABASE. This is read-only in the
// master, and deliberately does not grant any school access.
async function verifiedApplicantBeforeProvisioning(master:any,t:any){
  if(!t.registration_id)throw Object.assign(
    new Error("Verified applicant registration is required"),
    {code:"applicant_not_verified",status:409});
  const rows=await master`select a.email_normalized,a.password_hash,a.password_salt,a.credential_transferred_at
    from platform.registration_applicant_accounts a
    where a.registration_id=${String(t.registration_id)}::uuid
      and a.verified_at is not null and a.password_hash is not null and a.password_salt is not null limit 1`;
  const a=rows[0] as any;
  if(!a||String(a.email_normalized)!==String(t.admin_email||"").toLowerCase())
    throw Object.assign(
      new Error("Verified applicant credentials are required before school activation"),
      {code:"applicant_not_verified",status:409});
  return a;
}

// Transfer only a verified applicant's existing scrypt hash. Never disclose,
// re-send, or rehash their plaintext password. MFA still runs on first tenant
// login. The verified account snapshot is read before any database creation.
async function transferApplicantPassword(env:Env,master:any,tenantSql:any,t:any,applicant:any){
  if(env.SCHOOL_APPLICANT_LOGIN_ENABLED!=="true")return false;
  if(!applicant)throw Object.assign(new Error("Verified applicant is required"),
    {code:"applicant_not_verified",status:409});
  // Re-running a health check must NEVER reset an administrator password.
  if(applicant.credential_transferred_at)return false;
  await tenantSql`select authn.platform_set_initial_password_by_email(
    ${String(t.tenant_id)}::uuid,${String(applicant.email_normalized)},
    ${String(applicant.password_hash)},${String(applicant.password_salt)}
  ) result`;
  await master`update platform.registration_applicant_accounts
    set credential_transferred_at=now(),updated_at=now()
    where registration_id=${String(t.registration_id)}::uuid
      and credential_transferred_at is null and verified_at is not null`;
  return true;
}

export async function provisionIsolatedTenant(env:Env,tenantId:string,actorId:string){
  if(!env.PROVISIONER_DATABASE_URL)throw Object.assign(new Error("Tenant provisioner is not configured"),{code:"provisioner_not_configured",status:503});
  const master=db(env);
  const rows=await master`
    select tc.tenant_id,tc.registration_id,tc.tenant_code,tc.school_name,tc.institution_type,tc.admin_email,tc.status,
           tc.database_name,tc.database_state,tc.public_school_code,tc.plan_code,tc.license_started_at,tc.license_expires_at,
           r.contact_name,r.requested_ownership,r.verified_ownership,r.ownership_verified_by,r.ownership_verified_at
      from platform.tenant_control tc
      join platform.school_registrations r on r.id=tc.registration_id
     where tc.tenant_id=${tenantId}::uuid
     limit 1`;
  const t=rows[0] as any;
  if(!t)throw Object.assign(new Error("Tenant was not found"),{code:"tenant_not_found",status:404});
  if(t.status==="denied")throw Object.assign(new Error("Denied schools cannot be provisioned"),{code:"tenant_denied",status:409});
  // Fail closed before provisioning_job/database_state mutations or Neon
  // CREATE DATABASE, not after a partial school has already been created.
  const applicant=env.SCHOOL_APPLICANT_LOGIN_ENABLED==="true"
    ?await verifiedApplicantBeforeProvisioning(master,t):null;
  // The master-approved short school code is the only source of truth.
  // This is a no-op for legacy schools such as Nipe, which have no alias.
  if(t.requested_ownership && t.requested_ownership!==t.verified_ownership)
    throw Object.assign(Error("Ownership verification is incomplete"),{status:409});
  const configurePublicStudentCode=async(tenantSql:any)=>{
    if(t.verified_ownership)await tenantSql`select app.assign_verified_sector(${tenantId}::uuid,${t.verified_ownership},${t.ownership_verified_by}::uuid,${t.ownership_verified_at}::timestamptz)`;
    if(!t.public_school_code)return;
    await tenantSql`select app.configure_student_public_school_code(
      ${String(t.tenant_code)},${String(t.public_school_code)}
    ) result`;
  };
  if(t.database_state==="isolated_ready"&&t.database_name){
    const tenantSql=tenantDb(env,String(t.database_name));
    const [healthRows,release]=await Promise.all([
      tenantSql`select app.platform_health_snapshot(${tenantId}::uuid) result`,
      inspectTenantRelease(tenantSql)
    ]);
    if(!release.ready)throw Object.assign(new Error("Tenant certified release verification failed"),{code:"tenant_release_invalid",status:503});
    await configurePublicStudentCode(tenantSql);
    await transferApplicantPassword(env,master,tenantSql,t,applicant);
    return {ok:true,alreadyReady:true,databaseName:t.database_name,health:(healthRows[0] as any)?.result,release};
  }

  const databaseName=tenantDatabaseName(String(t.tenant_code)),provisioner=neon(env.PROVISIONER_DATABASE_URL);
  try{
    await master`update platform.provisioning_jobs set status='running',stage='database_create',attempts=attempts+1,started_at=coalesce(started_at,now()),updated_at=now(),last_error='' where tenant_id=${tenantId}::uuid and status<>'cancelled'`;
    await master`update platform.tenant_control set database_name=${databaseName},database_state='creating',updated_at=now() where tenant_id=${tenantId}::uuid`;

    const exists=await provisioner`select 1 as ok from pg_database where datname=${databaseName}`;
    if(!exists[0]){
      await raw(provisioner,`create database ${ident(databaseName)} template ${templateIdent(env)}`);
    }
    await raw(provisioner,`revoke connect on database ${ident(databaseName)} from public`);
    await raw(provisioner,`grant connect on database ${ident(databaseName)} to edusentia_worker_runtime`);
    await raw(provisioner,`grant connect on database ${ident(databaseName)} to edusentia_runtime`);

    await master`update platform.provisioning_jobs set stage='tenant_initialize',updated_at=now() where tenant_id=${tenantId}::uuid and status='running'`;
    const tenantSql=tenantDb(env,databaseName);
    const initialized=await tenantSql`select app.platform_initialize_tenant(
      ${tenantId}::uuid,${String(t.tenant_code)},${String(t.school_name)},${String(t.institution_type)},
      ${String(t.admin_email)},${String(t.contact_name||"System Administrator")},${String(t.plan_code||"starter")},
      ${t.license_started_at}::timestamptz,${t.license_expires_at}::timestamptz
    ) result`;
    await configurePublicStudentCode(tenantSql);
    await transferApplicantPassword(env,master,tenantSql,t,applicant);
    const [healthRows,release]=await Promise.all([
      tenantSql`select app.platform_health_snapshot(${tenantId}::uuid) result`,
      inspectTenantRelease(tenantSql)
    ]);
    const health=(healthRows[0] as any)?.result||{};
    if(!release.ready)throw new Error("Tenant certified release verification failed");

    await master`update platform.provisioning_jobs set stage='release_verify',updated_at=now() where tenant_id=${tenantId}::uuid and status='running'`;
    const ready=await master`select platform.mark_isolated_tenant_ready(
      ${tenantId}::uuid,${actorId}::uuid,${databaseName},${TENANT_RUNTIME_VERSION},''
    ) result`;

    return {ok:true,databaseName,initialized:(initialized[0] as any)?.result,health,release,control:(ready[0] as any)?.result};
  }catch(e:any){
    await master`update platform.provisioning_jobs set status='failed',stage='failed',last_error=${String(e?.message||e).slice(0,1000)},updated_at=now() where tenant_id=${tenantId}::uuid and status<>'cancelled'`;
    await master`update platform.tenant_control set database_state='failed',release_status='unhealthy',updated_at=now() where tenant_id=${tenantId}::uuid`;
    throw e;
  }
}
