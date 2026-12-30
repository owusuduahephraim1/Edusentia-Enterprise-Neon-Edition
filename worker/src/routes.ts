import type { Env, SessionContext } from "./types";
import { financeSector, isStudentBilling } from "./public-finance";
import { db, tenantTx } from "./db";
import { readJson, json, error } from "./http";
import { authenticate, login, completeMfa, logout, setCookie, clearCookie } from "./auth";
import { platformLogin } from "./platform-auth";
import { verifyTurnstile } from "./turnstile";
import { platformRoute } from "./platform-routes";
import { tenantDb } from "./tenant-db";
import { sha256Hex } from "./crypto";
import { beginMfaEnrollment, listMfaFactors, removeMfaFactor, verifyMfaEnrollment } from "./mfa-management";
import { invokeCertifiedRpc } from "./certified-rpc";
import { handleLegacyIdentityFunction } from "./identity-admin";
import { handleTenantAuthRecovery } from "./recovery-compat";
import { backupDownloadGateway, handleBackupTransfer, handleScheduledBackupCompat } from "./backup-service";
import { cancelRestore, executeRestore, handleRestoreTransfer, prepareRestore } from "./restore-service";
import { handlePublicIdCardVerification } from "./public-id-verification";
import { handlePublicDocumentVerification } from "./public-document-verification";
import { handleTeachingLibrary } from "./teaching-library";
import { handleSbaScores } from "./sba-scores";
import { handleGhanaStandards } from "./ghana-standards";
import { schoolAccessForSession, restrictedRouteAllowed } from "./school-access";
import { licenseActivationWindowFailure } from "./license-activation-window";
import { handleSchoolBilling } from "./subscription-billing";

// Authentication and authorization routes fail closed before tenant data access. Users, Reports, and Operations include the 0061 Neon production parity repairs.
// Class Teacher workspace parity: bootstrap exposes certified role-scoped academic arrays and permissions.
// Protected uploads use tenant-scoped R2 keys; teacher and Principal photographs preserve certified staff-relative path contracts with session-scoped authorization.
function requireRole(ctx:SessionContext, roles:string[]){if(!roles.includes(ctx.role))throw Object.assign(new Error("You do not have permission for this operation"),{code:"forbidden",status:403});}
async function authed(request:Request,env:Env){const ctx=await authenticate(request,env);if(!ctx)throw Object.assign(new Error("Authentication is required"),{code:"unauthenticated",status:401});return ctx;}
async function requiredPasswordChange(sql:any,ctx:SessionContext){
  const [rows]=await tenantTx<any[]>(sql,ctx,txn=>[
    txn`select public.required_password_change_state() must_change_password`
  ]);
  const row=(rows[0] as any)?.[0]??(rows[0] as any);
  return row?.must_change_password===true;
}
const STUDENT_CAPACITY_MUTATIONS=new Set([
  "save_student",
  "bulk_import_students",
  "archive_student",
  "restore_student",
  "admissions_enroll_application",
  "alumni_create_from_student"
]);
async function syncMasterStudentCapacity(master:any,tenantSql:any,ctx:SessionContext,operation:string){
  if(!STUDENT_CAPACITY_MUTATIONS.has(operation))return;
  try{
    const rows=await tenantSql`select app.platform_capacity_snapshot(${ctx.tenantId}::uuid) result`;
    const capacity=(rows[0] as any)?.result||{};
    await master`update platform.tenant_control set
      student_capacity_base=${capacity.base_limit??null},
      student_capacity_limit=${capacity.effective_limit??null},
      student_active_count=${Number(capacity.active||0)},
      student_total_count=${Number(capacity.total||0)},
      student_capacity_status=${String(capacity.status||"unknown")},
      student_admissions_blocked=${Boolean(capacity.admissions_blocked)},
      student_capacity_checked_at=now(),
      updated_at=now()
      where tenant_id=${ctx.tenantId}::uuid`;
  }catch(error){
    console.warn(JSON.stringify({level:"warn",event:"student_capacity_sync_failed",tenantId:ctx.tenantId,operation,message:String((error as any)?.message||error)}));
  }
}
function uploadContentType(filename:string,value:unknown){
  const supplied=String(value||"").split(";")[0].trim().toLowerCase();
  if(supplied&&supplied!=="application/octet-stream")return supplied;
  const name=String(filename||"").toLowerCase();
  if(name.endsWith(".png"))return "image/png";
  if(/\.(jpe?g)$/i.test(name))return "image/jpeg";
  if(name.endsWith(".webp"))return "image/webp";
  if(name.endsWith(".gif"))return "image/gif";
  if(name.endsWith(".pdf"))return "application/pdf";
  if(name.endsWith(".csv"))return "text/csv";
  if(name.endsWith(".docx"))return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  if(name.endsWith(".xlsx"))return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  return supplied||"application/octet-stream";
}

export async function route(request:Request,env:Env,requestId:string):Promise<Response>{
  const url=new URL(request.url), p=url.pathname, method=request.method.toUpperCase();
  // Public card verification must happen before tenant authentication.
  // Only a valid, unguessable card UUID can query a read-only certified status.
  const publicCard=await handlePublicIdCardVerification(request,env,requestId);
  if(publicCard)return publicCard;
  const publicDocument=await handlePublicDocumentVerification(request,env,requestId);
  if(publicDocument)return publicDocument;
  const platformResponse=await platformRoute(request,env,requestId);if(platformResponse)return platformResponse;
  const backupTransfer=await handleBackupTransfer(request,env);if(backupTransfer)return backupTransfer;
  const restoreTransfer=await handleRestoreTransfer(request,env);if(restoreTransfer)return restoreTransfer;
  if(method==="GET"&&p==="/api/health"){
    const sql=db(env);let database=false;try{const r=await sql`select 1 as ok`;database=Number((r[0] as any)?.ok)===1;}catch{}
    return json({ok:database,service:"edusentia-neon-api",version:env.PRODUCT_VERSION||"dev",database,storage:Boolean(env.OBJECTS),requestId},database?200:503);
  }
  if(method==="POST"&&p==="/api/bootstrap/initialize"){
    const supplied=request.headers.get("x-bootstrap-secret")||"";
    if(!env.BOOTSTRAP_ADMIN_SECRET || supplied!==env.BOOTSTRAP_ADMIN_SECRET) return error("bootstrap_denied","Bootstrap authorization failed",403,requestId);
    const body=await readJson<any>(request);
    if(String(body.password||"").length<12) return error("weak_password","Initial administrator password must contain at least 12 characters",422,requestId);
    const { passwordHash } = await import("./crypto");
    const credential=await passwordHash(String(body.password));
    const sql=db(env);
    const rows=await sql`select authn.bootstrap_first_admin(${String(body.tenantCode||"").trim().toUpperCase()},${String(body.tenantName||"").trim()},${String(body.institutionType||"basic_jhs")},${String(body.email||"").trim().toLowerCase()},${String(body.displayName||"").trim()},${credential.hash},${credential.salt}) as result`;
    return json({ok:true,result:(rows[0] as any)?.result},201);
  }
  if(method==="POST"&&p==="/api/auth/login"){
    const body=await readJson<any>(request);
    await verifyTurnstile(env,String(body.turnstileToken||""),request);

    const email=String(body.email||"").trim().toLowerCase();
    const tenantCode=String(body.tenantCode||"").trim().toUpperCase();

    // The public sign-in is shared by the installed Android/Windows shells and
    // the browser. With no explicit school code, a registered Platform Super
    // Administrator must enter the master control plane rather than being sent
    // through an isolated tenant login route. An explicit school code always
    // keeps the request on the tenant path.
    if(email&&!tenantCode){
      const master=db(env);
      const platformRows=await master`select role from platform.lookup_admin_login(${email}) limit 1`;
      if(String((platformRows[0] as any)?.role||"")==="platform_super_admin"){
        const result=await platformLogin(env,email,body.password);
        return json({...result,authScope:"platform"});
      }
    }

    const result=await login(env,email,body.password,tenantCode);
    if(!("session" in result)) return json({...result,authScope:"tenant"});
    const r=json({...result.session,authScope:"tenant"});r.headers.append("set-cookie",setCookie(env,result.token));return r;
  }
  if(method==="POST"&&p==="/api/auth/mfa/complete"){
    const body=await readJson<any>(request);
    const result=await completeMfa(env,body.challengeToken,body.code);
    const r=json({...result.session,recoveryCodes:result.recoveryCodes});
    r.headers.append("set-cookie",setCookie(env,result.token));
    return r;
  }
  if(method==="POST"&&p==="/api/auth/logout"){
    await logout(request,env);const r=json({ok:true});r.headers.append("set-cookie",clearCookie(env));return r;
  }
  if(method==="GET"&&p==="/api/session"){
    const ctx=await authenticate(request,env);if(!ctx)return json({authenticated:false});
    const access=env.SCHOOL_ACCESS_GATE_ENABLED==="true"?{access:await schoolAccessForSession(env,ctx)}:{};
    return json({authenticated:true,user:{id:ctx.userId,email:ctx.email,displayName:ctx.displayName},membership:{tenantId:ctx.tenantId,tenantCode:ctx.tenantCode,tenantName:ctx.tenantName,role:ctx.role,roleLabel:ctx.role.replaceAll('_',' ')},session:{id:ctx.sessionId,assuranceLevel:ctx.assuranceLevel},...access});
  }
  const ctx=await authed(request,env),sql=tenantDb(env,ctx.databaseName),master=db(env);
  const passwordChangeRequired=await requiredPasswordChange(sql,ctx);
  const legacyIdentity=p.match(/^\/api\/compat\/functions\/(admin-user-management|directory-user-management)$/);
  const identityBody=method==="POST"&&legacyIdentity?await readJson<any>(request):null;
  // A user who must replace their initial password must be allowed to do so
  // even when the school has not yet redeemed its paid licence. This does
  // not grant access to any other identity-management operation.
  const allowOwnRequiredPasswordChange=Boolean(passwordChangeRequired&&
    method==="POST"&&legacyIdentity?.[1]==="admin-user-management"&&
    String(identityBody?.action||"")==="complete_own_required_password_change");
  if(passwordChangeRequired&&!allowOwnRequiredPasswordChange&&!(method==="GET"&&p==="/api/bootstrap")){
    return error("password_change_required","Replace the temporary password before continuing",428,requestId);
  }
  // Evaluate the licence gate BEFORE handling legacy identity functions.
  // Without this ordering, user management could bypass the paid activation
  // restriction despite the normal business-RPC gate below it.
  // Remains disabled by default in production until the release gates pass.
  if(env.SCHOOL_ACCESS_GATE_ENABLED==="true"&&!allowOwnRequiredPasswordChange){
    const access=await schoolAccessForSession(env,ctx);
    if(!restrictedRouteAllowed(method,p,ctx.role,access)){
      return error("school_access_restricted",
        "School operations are restricted. An approved administrator can review or renew the licence in Upgrade Plan.",
        403,requestId);
    }
  }
  // Registration is verified outside school settings. Keep subscription billing separate.
  const sector=await financeSector(master,ctx,p);
  if(sector==="government" && isStudentBilling(p))
    return error("public_school","Student fees and financial holds are unavailable at public schools",403,requestId);
  if(p==="/api/public-funds"&&method==="POST"){
    requireRole(ctx,["accountant","accounts_office","system_admin","principal"]);
    if(sector!=="government"||ctx.assuranceLevel<2)return error("forbidden","Verified public school and MFA required",403,requestId);
    const input=await readJson<any>(request);
    if(!input||typeof input!=="object"||Array.isArray(input)||JSON.stringify(input).length>2500)
      return error("validation_error","Check the fund record",422,requestId);
    const [rows]=await tenantTx<any[]>(sql,ctx,txn=>[txn`select app.public_finance(${JSON.stringify(input)}::jsonb) result`]);
    return json({ok:true,result:rows[0].result});
  }
  if(method==="POST"&&legacyIdentity){
    return json(await handleLegacyIdentityFunction(legacyIdentity[1],env,sql,ctx,identityBody));
  }
  const billingResponse=await handleSchoolBilling(request,env,master,ctx,requestId);
  if(billingResponse)return billingResponse;
  if(sector && method==="POST" && p.startsWith("/api/ghana/")){
    const update=await readJson<any>(request.clone());
    if(update?.profile&&update.profile.ownership!==sector)return error("ownership_locked","Use verified school ownership",422,requestId);
  }
  const ghanaResponse=await handleGhanaStandards(request,sql,ctx,requestId);
  if(ghanaResponse)return ghanaResponse;
  const teachingLibraryResponse=await handleTeachingLibrary(request,env,sql,ctx,requestId);
  if(teachingLibraryResponse)return teachingLibraryResponse;
  const sbaResponse=await handleSbaScores(request,sql,ctx,requestId);
  if(sbaResponse)return sbaResponse;
  if(method==="POST"&&p==="/api/compat/functions/tenant-auth-recovery"){
    const body=await readJson<Record<string,unknown>>(request);
    return json(await handleTenantAuthRecovery(env,sql,ctx,body));
  }
  if(method==="POST"&&p==="/api/compat/functions/scheduled-backup"){
    const body=await readJson<Record<string,unknown>>(request);
    const action=String(body.action||"create");
    if(action==="prepare_restore_import")return json(await prepareRestore(env,sql,ctx,body,url.origin),201);
    if(action==="execute_restore_import")return json(await executeRestore(env,sql,ctx,body));
    if(action==="cancel_restore_import")return json(await cancelRestore(env,sql,ctx,body));
    return json(await handleScheduledBackupCompat(env,sql,ctx,body));
  }
  if(method==="POST"&&p==="/api/compat/functions/backup-download-gateway"){
    const body=await readJson<Record<string,unknown>>(request);
    return json(await backupDownloadGateway(env,sql,ctx,body,url.origin));
  }
  if(method==="GET"&&p==="/api/security/mfa/factors"){
    requireRole(ctx,["system_admin"]);
    if(ctx.assuranceLevel<2)return error("mfa_required","A verified MFA session is required",403,requestId);
    return json({ok:true,factors:await listMfaFactors(sql,ctx.userId)});
  }
  if(method==="POST"&&p==="/api/security/mfa/enroll"){
    requireRole(ctx,["system_admin"]);
    if(ctx.assuranceLevel<2)return error("mfa_required","A verified MFA session is required",403,requestId);
    const b=await readJson<any>(request);
    const enrollment=await beginMfaEnrollment(env,sql,ctx.userId,ctx.email,ctx.tenantName,String(b.friendlyName||""));
    await sql`select audit.record_auth_event(${ctx.tenantId}::uuid,${ctx.userId}::uuid,'auth.mfa.enrollment_started',${JSON.stringify({scope:"tenant"})}::jsonb)`;
    return json({ok:true,enrollment},201);
  }
  const tenantMfaFactor=p.match(/^\/api\/security\/mfa\/factors\/([0-9a-f-]{36})\/(verify|remove)$/i);
  if(method==="POST"&&tenantMfaFactor){
    requireRole(ctx,["system_admin"]);
    if(ctx.assuranceLevel<2)return error("mfa_required","A verified MFA session is required",403,requestId);
    const [,factorId,action]=tenantMfaFactor,b=await readJson<any>(request);
    if(action==="verify"){
      const result=await verifyMfaEnrollment(env,sql,ctx.userId,factorId,String(b.code||""));
      await sql`select audit.record_auth_event(${ctx.tenantId}::uuid,${ctx.userId}::uuid,'auth.mfa.factor_verified',${JSON.stringify({scope:"tenant"})}::jsonb)`;
      return json(result);
    }
    const result=await removeMfaFactor(sql,ctx.userId,factorId);
    await sql`select audit.record_auth_event(${ctx.tenantId}::uuid,${ctx.userId}::uuid,'auth.mfa.factor_removed',${JSON.stringify({scope:"tenant"})}::jsonb)`;
    return json(result);
  }

  if(method==="GET"&&p==="/api/academics/shs"){
    requireRole(ctx,["system_admin","principal"]);
    const [rows]=await tenantTx<any[]>(sql,ctx,txn=>[txn`select public.neon_shs_academic_console() result`]);
    return json({ok:true,result:(rows[0] as any)?.result||{}});
  }
  if(method==="POST"&&p==="/api/academics/shs/insert"){
    requireRole(ctx,["system_admin","principal"]);
    const b=await readJson<any>(request);
    const entity=String(b.entity||"").trim().toLowerCase();
    const payload=b.payload&&typeof b.payload==="object"&&!Array.isArray(b.payload)?b.payload:{};
    if(!["programme","level","mapping","enrollment"].includes(entity))return error("validation_error","Unsupported Senior High academic entity",422,requestId);
    const [rows]=await tenantTx<any[]>(sql,ctx,txn=>[txn`select public.neon_shs_academic_insert(${entity},${JSON.stringify(payload)}::jsonb) result`]);
    return json({ok:true,result:(rows[0] as any)?.result||null},201);
  }
  if(method==="POST"&&p==="/api/academics/shs/remove"){
    requireRole(ctx,["system_admin","principal"]);
    if(ctx.assuranceLevel<2)return error("mfa_required","A verified MFA session is required to remove Senior High academic records",403,requestId);
    const b=await readJson<any>(request);
    const entity=String(b.entity||"").trim().toLowerCase(),id=String(b.id||"").trim();
    if(!["programme","level","mapping","enrollment"].includes(entity))return error("validation_error","Unsupported Senior High academic entity",422,requestId);
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))return error("validation_error","A valid record ID is required",422,requestId);
    const [rows]=await tenantTx<any[]>(sql,ctx,txn=>[txn`select public.neon_shs_academic_remove(${entity},${id}::uuid) result`]);
    if((rows[0] as any)?.result!==true)return error("mutation_not_applied","The requested Senior High academic record was not removed",409,requestId);
    return json({ok:true,result:true});
  }

  const financeGuardianRpcMatch=p.match(/^\/api\/compat\/finance-guardian-rpc\/(finance_(?:log_guardian_contact|guardian_follow_up|guardian_contact_history|clear_guardian_contact_history))$/);
  if(method==="POST"&&financeGuardianRpcMatch){
    requireRole(ctx,["accountant","accounts_office"]);
    if(ctx.assuranceLevel<2)return error("mfa_required","A verified MFA session is required for parent and guardian fee follow-up",403,requestId);
    const operation=financeGuardianRpcMatch[1],body=await readJson<any>(request),args=body?.args&&typeof body.args==="object"&&!Array.isArray(body.args)?body.args:{};
    let rows:any[];
    if(operation==="finance_log_guardian_contact"){
      const payload=args.payload&&typeof args.payload==="object"&&!Array.isArray(args.payload)?args.payload:{};
      [rows]=await tenantTx<any[]>(sql,ctx,txn=>[txn`select public.finance_log_guardian_contact(${JSON.stringify(payload)}::jsonb) result`]);
    }else if(operation==="finance_guardian_follow_up"){
      [rows]=await tenantTx<any[]>(sql,ctx,txn=>[txn`
        select public.finance_guardian_follow_up(
          ${args.target_academic_year_id||null}::uuid,
          ${args.target_term_id||null}::uuid,
          ${args.target_class_id||null}::uuid,
          ${String(args.status_filter||"outstanding")},
          ${args.search_text==null?null:String(args.search_text)}
        ) result`
      ]);
    }else if(operation==="finance_guardian_contact_history"){
      [rows]=await tenantTx<any[]>(sql,ctx,txn=>[txn`
        select public.finance_guardian_contact_history(
          ${args.target_academic_year_id||null}::uuid,
          ${args.target_term_id||null}::uuid,
          ${args.search_text==null?null:String(args.search_text)},
          ${Math.max(1,Number(args.page_number||1))}::integer,
          ${Math.min(200,Math.max(1,Number(args.page_size||100)))}::integer
        ) result`
      ]);
    }else{
      [rows]=await tenantTx<any[]>(sql,ctx,txn=>[txn`select public.finance_clear_guardian_contact_history() result`]);
    }
    return json({ok:true,operation,result:(rows[0] as any)?.result??null});
  }

  const certifiedRpcMatch=p.match(/^\/api\/compat\/rpc\/([a-z0-9_]+)$/);
  if(method==="POST"&&certifiedRpcMatch){
    const operation=certifiedRpcMatch[1],destructiveMutation=/^(archive_|delete_|remove_)/.test(operation);
    if(destructiveMutation&&["system_admin","admin"].includes(String(ctx.role))&&ctx.assuranceLevel<2)return error("mfa_required","A verified MFA session is required for remove and delete operations",403,requestId);
    const body=await readJson<any>(request);
    const result:any=await invokeCertifiedRpc(sql,ctx,operation,body?.args??{});
    if(sector==="government"&&/^get_my_student_portal(_v2)?$/.test(operation)&&result){
      delete result.fee_statement;delete result.financial_hold;
    }
    if(destructiveMutation&&result===false)return error("mutation_not_applied","The requested remove or delete operation did not complete",409,requestId);
    await syncMasterStudentCapacity(master,sql,ctx,operation);
    return json({ok:true,operation,result});
  }

  if(method==="POST"&&p==="/api/license/activate"){
    requireRole(ctx,["system_admin"]);
    if(ctx.assuranceLevel<2)return error("mfa_required","A verified MFA session is required to activate a licence",403,requestId);
    const b=await readJson<any>(request),code=String(b.code||"").trim().toUpperCase();
    if(!/^EDU-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(code))return error("invalid_license_code","Enter a valid Edusentia licence authorization code",422,requestId);
    const hash=await sha256Hex(`edusentia:licence-authorization:v1:${code}:${env.SESSION_PEPPER}`);
    const claimedRows=await master`select platform.claim_plan_authorization(${ctx.tenantId}::uuid,${hash},${ctx.userId}) result`,claim=(claimedRows[0] as any)?.result||{};
    try{
      // A one-time code can be issued 48h before coverage starts, but it must
      // not replace the current licence until that coverage is actually valid.
      // The claim is released by the catch below, so the code stays usable
      // after its approved start without a new authorization or payment.
      const windowFailure=licenseActivationWindowFailure(claim.starts_at,claim.expires_at);
      if(windowFailure){
        const reason=windowFailure==="not_started"
          ?"This licence starts in the future. Redeem it on or after the approved coverage start date."
          :windowFailure==="expired"
            ?"The approved licence coverage has expired; request an updated authorization."
            :"This licence authorization has an invalid coverage window.";
        throw Object.assign(new Error(reason),{
          code:windowFailure==="not_started"?"license_not_yet_valid":"invalid_license_coverage",
          status:409
        });
      }
      const appliedRows=await sql`select app.platform_apply_license(
        ${ctx.tenantId}::uuid,${ctx.userId}::uuid,${String(claim.plan_code)},
        ${claim.starts_at}::timestamptz,${claim.expires_at}::timestamptz,${Number(claim.grace_days||0)}::integer,
        ${String(claim.period_type)},${String(claim.period_label)}
      ) result`;
      const completedRows=await master`select platform.complete_plan_authorization(${claim.authorization_id}::uuid,${ctx.tenantId}::uuid,${ctx.userId}) result`;
      // Paid purchase state is reconciled after the existing secure licence
      // activation succeeds. A billing-read failure must not undo activation.
      try{await master`update platform.billing_orders set status='active',updated_at=now()
        where authorization_id=${claim.authorization_id}::uuid and status='activation_issued'`;}
      catch(e){console.warn(JSON.stringify({event:'billing_activation_reconciliation_deferred',authorizationId:claim.authorization_id,message:String((e as any)?.message||e)}));}
      return json({ok:true,license:(appliedRows[0] as any)?.result,authorization:(completedRows[0] as any)?.result});
    }catch(e:any){
      await master`select platform.release_plan_authorization_claim(${claim.authorization_id}::uuid,${ctx.tenantId}::uuid,${String(e?.message||e).slice(0,500)})`;
      throw e;
    }
  }
  if(method==="GET"&&p==="/api/license/status"){
    requireRole(ctx,["system_admin","principal","accountant"]);
    const [rows]=await tenantTx<any[]>(sql,ctx,txn=>[txn`
      select lp.code plan_code,lp.name plan_name,tl.status,tl.starts_at,tl.expires_at,tl.feature_overrides,tl.limits_override,lp.feature_flags,lp.limits
      from app.tenant_licenses tl left join platform.license_plans lp on lp.id=tl.plan_id
      where tl.tenant_id=${ctx.tenantId}::uuid limit 1`]);
    return json({license:rows[0]||null});
  }
  if(method==="GET"&&p==="/api/admin/guardian-account-records"){
    requireRole(ctx,["system_admin"]);
    if(ctx.assuranceLevel<2)return error("mfa_required","A verified MFA session is required to manage guardian accounts",403,requestId);
    const [rows]=await tenantTx<any[]>(sql,ctx,txn=>[
      txn`select public.neon_guardian_account_records() records`
    ]);
    return json({rows:(rows[0] as any)?.records||[]});
  }
  if(method==="POST"&&p==="/api/settings/report-publication"){
    requireRole(ctx,["system_admin"]);
    if(ctx.assuranceLevel<2)return error("mfa_required","A verified MFA session is required to change report publication policy",403,requestId);
    const body=await readJson<any>(request);
    const approvalMode=String(body?.approval_mode||"").trim();
    if(approvalMode!=="optional"&&approvalMode!=="mandatory")return error("validation_error","Choose optional or mandatory Principal approval",422,requestId);
    const [updated]=await tenantTx<any[]>(sql,ctx,txn=>[
      txn`update app.tenants set settings=jsonb_set(coalesce(settings,'{}'::jsonb),'{report_principal_approval_mode}',to_jsonb(${approvalMode}::text),true),updated_at=now() where id=${ctx.tenantId}::uuid returning id,code,name,institution_type,settings,updated_at`,
      txn`select audit.record_auth_event(${ctx.tenantId}::uuid,${ctx.userId}::uuid,'report.publication_policy.updated',${JSON.stringify({approval_mode:approvalMode})}::jsonb)`
    ]);
    return json({ok:true,approval_mode:approvalMode,tenant:updated[0]||null});
  }
  if(method==="POST"&&p==="/api/settings/school"){
    requireRole(ctx,["system_admin"]);
    if(ctx.assuranceLevel<2)return error("mfa_required","A verified MFA session is required to change school settings",403,requestId);
    const b=await readJson<any>(request);
    const clean=(value:unknown,max=500)=>String(value??"").trim().slice(0,max);
    const webAddress=(value:unknown,max=500)=>{const raw=clean(value,max);return raw&&!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)?`https://${raw}`:raw;};
    const name=clean(b.name,200);
    if(!name)return error("validation_error","School name is required",422,requestId);
    const brandingRequested=["primary_colour","accent_colour","report_body_font","report_body_font_size"].some(key=>b[key]!==undefined);
    if(brandingRequested){
      const [featureRows]=await tenantTx<any[]>(sql,ctx,txn=>[txn`select public.license_feature_enabled('custom_branding') enabled`]);
      if((featureRows[0] as any)?.enabled!==true)return error("feature_not_available","Custom branding is not available on the current school plan",403,requestId);
    }
    const allowed={
      motto:clean(b.motto,240),address:clean(b.address,500),phone:clean(b.phone,80),email:clean(b.email,254),
      website:webAddress(b.website,500),head_name:clean(b.head_name,200),report_number_prefix:clean(b.report_number_prefix,30),
      user_email_domain:clean(b.user_email_domain,180),timezone:clean(b.timezone,80)||"Africa/Accra",
      verification_base_url:webAddress(b.verification_base_url,500),primary_colour:clean(b.primary_colour,20),
      accent_colour:clean(b.accent_colour,20),report_body_font:clean(b.report_body_font,80),
      report_body_font_size:Math.min(24,Math.max(8,Number(b.report_body_font_size||11)))
    };
    const [updated]=await tenantTx<any[]>(sql,ctx,txn=>[
      txn`update app.tenants set name=${name},settings=coalesce(settings,'{}'::jsonb)||${JSON.stringify(allowed)}::jsonb,updated_at=now() where id=${ctx.tenantId}::uuid returning id,code,name,institution_type,settings,updated_at`,
      txn`select audit.record_auth_event(${ctx.tenantId}::uuid,${ctx.userId}::uuid,'tenant.settings.updated',${JSON.stringify({scope:"school_identity"})}::jsonb)`
    ]);
    return json({ok:true,tenant:updated[0]||null});
  }
  if(method==="GET"&&p==="/api/bootstrap"){
    const sbaAcademicRole=["system_admin","principal","class_teacher","subject_teacher"].includes(ctx.role);
    const [tenant,metrics,licenseRows,permissionRows,certifiedBootstrapRows,sbaSettingsRows]=await tenantTx<any[]>(sql,ctx,txn=>[
      txn`select t.id,t.code,t.name,t.institution_type,coalesce(t.settings,'{}'::jsonb) settings
        from app.tenants t
        where t.id=${ctx.tenantId}::uuid`,
      txn`select
        (select count(*)::int from app.students where tenant_id=${ctx.tenantId}::uuid and archived_at is null) students,
        (select count(*)::int from app.staff where tenant_id=${ctx.tenantId}::uuid and archived_at is null) staff,
        (select count(*)::int from academics.classes where tenant_id=${ctx.tenantId}::uuid and archived_at is null) classes,
        (select count(*)::int from academics.subjects where tenant_id=${ctx.tenantId}::uuid and archived_at is null) subjects,
        (select count(*)::int from academics.attendance_entries where tenant_id=${ctx.tenantId}::uuid and attendance_date=current_date) attendance_today,
        (select count(*)::int from academics.student_reports where tenant_id=${ctx.tenantId}::uuid and status in ('draft','submitted','class_reviewed')) pending_reports`,
      txn`select
        tl.status,tl.starts_at,tl.expires_at,
        coalesce(lp.code,'') plan_code,coalesce(lp.name,'') plan_name,
        coalesce(lp.feature_flags,'{}'::jsonb)||coalesce(tl.feature_overrides,'{}'::jsonb) feature_flags,
        coalesce(lp.limits,'{}'::jsonb)||coalesce(tl.limits_override,'{}'::jsonb) limits
        from app.tenant_licenses tl
        left join platform.license_plans lp on lp.id=tl.plan_id
        where tl.tenant_id=${ctx.tenantId}::uuid
        order by tl.updated_at desc limit 1`,
      txn`select coalesce(jsonb_object_agg(permission_code,true),'{}'::jsonb) permissions
        from app.role_permissions where role=${ctx.role}`,
      txn`select public.get_bootstrap_data() result`,
      sbaAcademicRole?txn`select public.sba_workspace('context','{}'::jsonb) result`:
        txn`select '{"enabled":false,"scopes":[]}'::jsonb result`
    ]);
    // Expose certified blueprint permission aliases while retaining Neon-native dotted permissions.\n    // Blueprint System Administrator permission inheritance is intentional and regression-tested.\n    // School-logo parity is reconciled during every isolated-tenant upgrade.\n    // Class-scoped student admission numbering is reconciled through 0049x.\n    // Permanent audit reset parity is reconciled through 0049y.
    const certifiedBootstrap=((certifiedBootstrapRows[0] as any)?.result||{}) as any;
    const rawPermissions={...((permissionRows[0] as any)?.permissions||{})};
    const certifiedPermissions={...((certifiedBootstrap?.permissions&&typeof certifiedBootstrap.permissions==="object")?certifiedBootstrap.permissions:{})};
    const isSystemAdmin=ctx.role==="system_admin";
    const permissions={
      ...rawPermissions,
      ...certifiedPermissions,
      manage_academics:isSystemAdmin||Boolean(certifiedPermissions.manage_academics)||Boolean(rawPermissions["academics.write"]),
      manage_teachers:isSystemAdmin||Boolean(certifiedPermissions.manage_teachers)||Boolean(rawPermissions["staff.write"]),
      manage_headteachers:isSystemAdmin||Boolean(certifiedPermissions.manage_headteachers)||Boolean(rawPermissions["admin.tenant"]),
      manage_users:isSystemAdmin||Boolean(certifiedPermissions.manage_users)||Boolean(rawPermissions["admin.users"]),
      view_audit:isSystemAdmin||Boolean(certifiedPermissions.view_audit)||Boolean(rawPermissions["admin.tenant"])
    };
    const tenantRow=(tenant[0]||null) as any;
    const canonicalLogo=String(certifiedBootstrap?.school?.logo_url||tenantRow?.settings?.logo_url||"assets/school-logo.png").trim()||"assets/school-logo.png";
    const tenantPayload=tenantRow?{...tenantRow,verified_ownership:sector,settings:{...(tenantRow.settings||{}),logo_url:canonicalLogo}}:null;
    const licenseRow=(licenseRows[0]||{}) as any;
    const now=Date.now(),expires=licenseRow.expires_at?Date.parse(String(licenseRow.expires_at)):NaN;
    const license={
      status:String(licenseRow.status||"unknown"),
      read_allowed:String(licenseRow.status||"").toLowerCase()!=="revoked",
      write_allowed:String(licenseRow.status||"").toLowerCase()==="active" && (!Number.isFinite(expires)||expires>=now),
      starts_at:licenseRow.starts_at||null,expires_at:licenseRow.expires_at||null,
      plan:{code:licenseRow.plan_code||"",name:licenseRow.plan_name||"",feature_flags:licenseRow.feature_flags||{},limits:licenseRow.limits||{}}
    };
    return json({
      tenant:tenantPayload,metrics:metrics[0]||{},
      profile:certifiedBootstrap?.profile?{...certifiedBootstrap.profile,must_change_password:(passwordChangeRequired||certifiedBootstrap.profile.must_change_password===true)}:null,
      academic_years:Array.isArray(certifiedBootstrap?.academic_years)?certifiedBootstrap.academic_years:[],
      terms:Array.isArray(certifiedBootstrap?.terms)?certifiedBootstrap.terms:[],
      classes:Array.isArray(certifiedBootstrap?.classes)?certifiedBootstrap.classes:[],
      subjects:Array.isArray(certifiedBootstrap?.subjects)?certifiedBootstrap.subjects:[],
      permissions,
      license,
      // Invoke the restricted definer RPC, not REVOKE-protected tables directly.
      sba_entry_enabled:(sbaSettingsRows[0] as any)?.result?.enabled===true,
      sba_entry_scopes:Array.isArray((sbaSettingsRows[0] as any)?.result?.scopes)?
        (sbaSettingsRows[0] as any).result.scopes:[],
      capabilities:{role:ctx.role,assuranceLevel:ctx.assuranceLevel}
    });
  }
  if(method==="GET"&&p==="/api/students"){
    const q=(url.searchParams.get("q")||"").trim(),limit=Math.min(100,Math.max(1,Number(url.searchParams.get("limit")||25))),offset=Math.max(0,Number(url.searchParams.get("offset")||0));
    const [rows]=await tenantTx<any[]>(sql,ctx,txn=>[txn`select id,student_no,first_name,middle_name,last_name,gender,date_of_birth,status,created_at from app.students where tenant_id=${ctx.tenantId}::uuid and archived_at is null and (${q}='' or search_text ilike ${'%'+q+'%'}) order by last_name,first_name limit ${limit} offset ${offset}`]);
    return json({rows,limit,offset});
  }
  if(method==="POST"&&p==="/api/students"){
    requireRole(ctx,["system_admin","principal","academic_admin","records_officer"]);const b=await readJson<any>(request);
    const capacityRows=await sql`select app.platform_capacity_snapshot(${ctx.tenantId}::uuid) result`,capacity=(capacityRows[0] as any)?.result||{};
    if(capacity.admissions_blocked)return error("student_capacity_reached","Student admission is blocked because the licensed capacity has been reached",409,requestId);
    if(!b.firstName||!b.lastName||!b.studentNo) return error("validation_error","Student number, first name and last name are required",422,requestId);
    const [rows]=await tenantTx<any[]>(sql,ctx,txn=>[txn`insert into app.students(tenant_id,student_no,first_name,middle_name,last_name,gender,date_of_birth,status,created_by) values(${ctx.tenantId}::uuid,${String(b.studentNo).trim()},${String(b.firstName).trim()},${String(b.middleName||'').trim()},${String(b.lastName).trim()},${String(b.gender||'unspecified')},${b.dateOfBirth||null},'active',${ctx.userId}::uuid) returning *`]);
    return json({student:rows[0]},201);
  }
  if(method==="GET"&&p==="/api/staff"){
    const [rows]=await tenantTx<any[]>(sql,ctx,txn=>[txn`select id,staff_no,full_name,email,phone,job_title,staff_type,active from app.staff where tenant_id=${ctx.tenantId}::uuid and archived_at is null order by full_name limit 100`]);
    return json({rows});
  }
  if(method==="GET"&&p==="/api/finance/summary"){
    requireRole(ctx,["system_admin","principal","accountant"]);
    const [rows]=await tenantTx<any[]>(sql,ctx,txn=>[txn`select
      coalesce((select sum(amount_due-amount_paid) from finance.invoices where tenant_id=${ctx.tenantId}::uuid and status<>'void'),0)::numeric as outstanding,
      coalesce((select sum(amount) from finance.payments where tenant_id=${ctx.tenantId}::uuid and received_at::date=current_date and reversed_at is null),0)::numeric as received_today,
      (select count(*)::int from finance.invoices where tenant_id=${ctx.tenantId}::uuid and status='overdue') overdue_invoices`]);
    return json(rows[0]||{});
  }

  if(method==="GET"&&p==="/api/finance/invoices"){
    requireRole(ctx,["system_admin","principal","accountant"]);
    const limit=Math.min(200,Math.max(1,Number(url.searchParams.get("limit")||100)));
    const offset=Math.max(0,Number(url.searchParams.get("offset")||0));
    const [rows]=await tenantTx<any[]>(sql,ctx,txn=>[txn`select
      i.id,i.invoice_no,i.student_id,i.term_id,i.amount_due,i.amount_paid,i.status,i.due_date,i.created_at,
      concat_ws(' ',s.first_name,nullif(s.middle_name,''),s.last_name) student_name,
      t.name term_name
      from finance.invoices i
      left join app.students s on s.id=i.student_id and s.tenant_id=i.tenant_id
      left join academics.terms t on t.id=i.term_id and t.tenant_id=i.tenant_id
      where i.tenant_id=${ctx.tenantId}::uuid
      order by i.created_at desc,i.invoice_no desc
      limit ${limit} offset ${offset}`]);
    return json({rows,limit,offset});
  }
  if(method==="GET"&&p==="/api/finance/payments"){
    requireRole(ctx,["system_admin","principal","accountant"]);
    const limit=Math.min(200,Math.max(1,Number(url.searchParams.get("limit")||100)));
    const offset=Math.max(0,Number(url.searchParams.get("offset")||0));
    const [rows]=await tenantTx<any[]>(sql,ctx,txn=>[txn`select
      pmt.id,pmt.receipt_no,pmt.student_id,pmt.invoice_id,pmt.amount,pmt.method,pmt.reference,pmt.received_at,pmt.reversed_at,pmt.reversal_reason,
      concat_ws(' ',s.first_name,nullif(s.middle_name,''),s.last_name) student_name,
      i.invoice_no
      from finance.payments pmt
      left join app.students s on s.id=pmt.student_id and s.tenant_id=pmt.tenant_id
      left join finance.invoices i on i.id=pmt.invoice_id and i.tenant_id=pmt.tenant_id
      where pmt.tenant_id=${ctx.tenantId}::uuid
      order by pmt.received_at desc,pmt.receipt_no desc
      limit ${limit} offset ${offset}`]);
    return json({rows,limit,offset});
  }

  if(method==="GET"&&p==="/api/operations/overview"){
    requireRole(ctx,["system_admin","principal"]);
    const [counts,admissions,attendance,discipline,welfare,health,hostel,payroll,communications,documents,continuity]=await tenantTx<any[]>(sql,ctx,txn=>[
      txn`select
        (select count(*)::int from app.admissions_applications where tenant_id=${ctx.tenantId}::uuid) admissions,
        (select count(*)::int from academics.attendance_registers where tenant_id=${ctx.tenantId}::uuid) attendance_registers,
        (select count(*)::int from services.discipline_incidents where tenant_id=${ctx.tenantId}::uuid) discipline_incidents,
        (select count(*)::int from services.welfare_cases where tenant_id=${ctx.tenantId}::uuid) welfare_cases,
        (select count(*)::int from services.health_visits where tenant_id=${ctx.tenantId}::uuid) health_visits,
        (select count(*)::int from services.hostel_allocations where tenant_id=${ctx.tenantId}::uuid) hostel_allocations,
        (select count(*)::int from finance.payroll_runs where tenant_id=${ctx.tenantId}::uuid) payroll_runs,
        (select count(*)::int from services.communication_campaigns where tenant_id=${ctx.tenantId}::uuid) communication_campaigns,
        (select count(*)::int from documents.certificate_batches where tenant_id=${ctx.tenantId}::uuid) certificate_batches,
        (select count(*)::int from ops.import_batches where tenant_id=${ctx.tenantId}::uuid) import_batches`,
      txn`select a.id,a.application_no,concat_ws(' ',a.first_name,nullif(a.middle_name,''),a.last_name) applicant_name,a.status,a.submitted_at,c.name applying_class
        from app.admissions_applications a left join academics.classes c on c.id=a.applying_class_id and c.tenant_id=a.tenant_id
        where a.tenant_id=${ctx.tenantId}::uuid order by a.created_at desc limit 20`,
      txn`select r.id,r.attendance_date,r.status,c.name class_name,t.name term_name,
        (select count(*)::int from academics.attendance_entries e where e.register_id=r.id and e.tenant_id=r.tenant_id) entry_count
        from academics.attendance_registers r
        left join academics.classes c on c.id=r.class_id and c.tenant_id=r.tenant_id
        left join academics.terms t on t.id=r.term_id and t.tenant_id=r.tenant_id
        where r.tenant_id=${ctx.tenantId}::uuid order by r.attendance_date desc,r.created_at desc limit 20`,
      txn`select d.id,d.incident_date,d.category,d.severity,d.summary,d.status,
        concat_ws(' ',s.first_name,nullif(s.middle_name,''),s.last_name) student_name
        from services.discipline_incidents d left join app.students s on s.id=d.student_id and s.tenant_id=d.tenant_id
        where d.tenant_id=${ctx.tenantId}::uuid order by d.incident_date desc,d.created_at desc limit 20`,
      txn`select w.id,w.case_type,w.priority,w.summary,w.status,w.opened_at,w.closed_at,
        concat_ws(' ',s.first_name,nullif(s.middle_name,''),s.last_name) student_name
        from services.welfare_cases w left join app.students s on s.id=w.student_id and s.tenant_id=w.tenant_id
        where w.tenant_id=${ctx.tenantId}::uuid order by w.opened_at desc limit 20`,
      txn`select h.id,h.visited_at,h.complaint,h.assessment,h.disposition,
        concat_ws(' ',s.first_name,nullif(s.middle_name,''),s.last_name) student_name
        from services.health_visits h left join app.students s on s.id=h.student_id and s.tenant_id=h.tenant_id
        where h.tenant_id=${ctx.tenantId}::uuid order by h.visited_at desc limit 20`,
      txn`select h.id,h.starts_on,h.ends_on,h.status,
        concat_ws(' ',s.first_name,nullif(s.middle_name,''),s.last_name) student_name
        from services.hostel_allocations h left join app.students s on s.id=h.student_id and s.tenant_id=h.tenant_id
        where h.tenant_id=${ctx.tenantId}::uuid order by h.starts_on desc limit 20`,
      txn`select p.id,p.period_start,p.period_end,p.status,p.created_at,
        (select count(*)::int from finance.payroll_entries e where e.payroll_run_id=p.id and e.tenant_id=p.tenant_id) entry_count,
        coalesce((select sum(e.net_amount) from finance.payroll_entries e where e.payroll_run_id=p.id and e.tenant_id=p.tenant_id),0)::numeric total_net
        from finance.payroll_runs p where p.tenant_id=${ctx.tenantId}::uuid order by p.period_end desc,p.created_at desc limit 20`,
      txn`select id,name,channel,audience,subject,status,scheduled_at,published_at,created_at
        from services.communication_campaigns where tenant_id=${ctx.tenantId}::uuid order by created_at desc limit 20`,
      txn`select b.id,b.batch_no,b.certificate_type,b.status,b.submitted_at,b.reviewed_at
        from documents.certificate_batches b where b.tenant_id=${ctx.tenantId}::uuid order by coalesce(b.reviewed_at,b.submitted_at) desc nulls last limit 20`,
      txn`select id,import_type,file_name,status,row_count,success_count,error_count,created_at,completed_at
        from ops.import_batches where tenant_id=${ctx.tenantId}::uuid order by created_at desc limit 20`
    ]);
    return json({counts:counts[0]||{},admissions,attendance,discipline,welfare,health,hostel,payroll,communications,documents,continuity});
  }

  const reportPdfUpload=p.match(/^\/api\/reports\/([0-9a-f-]{36})\/pdf\/upload-url$/i);
  if(method==="POST"&&reportPdfUpload){
    const reportId=reportPdfUpload[1];
    const [allowedRows]=await tenantTx<any[]>(sql,ctx,txn=>[txn`select public.can_manage_report_pdf(${reportId}::uuid) allowed`]);
    if(!(allowedRows[0] as any)?.allowed)return error("forbidden","You are not authorized to manage the official report PDF",403,requestId);
    const b=await readJson<any>(request);
    const name=String(b.filename||"report.pdf").replace(/[^a-zA-Z0-9._-]/g,"_").slice(0,120);
    const type=String(b.contentType||"application/pdf").split(";")[0].trim().toLowerCase();
    const size=Number(b.size||0);
    if(type!=="application/pdf")return error("invalid_content_type","Official report files must be PDF",415,requestId);
    if(size<=0||size>20*1024*1024)return error("invalid_file_size","Report PDF size must be between 1 byte and 20 MB",422,requestId);
    const key=`tenants/${ctx.tenantId}/report-pdfs/${reportId}/${crypto.randomUUID()}-${name}`;
    try{
      const [preparedRows]=await tenantTx<any[]>(sql,ctx,txn=>[txn`select public.prepare_object_upload(${key},${name},'application/pdf',${size}::bigint) metadata`]);
      if(!(preparedRows[0] as any)?.metadata)throw new Error("Upload metadata was not created");
    }catch(cause){
      console.error(JSON.stringify({level:"error",requestId,code:"upload_prepare_failed",message:String((cause as any)?.message||cause)}));
      throw Object.assign(new Error("The report PDF upload could not be prepared. Please retry."),{code:"upload_prepare_failed",status:503});
    }
    return json({objectKey:key,uploadUrl:`/api/files/upload?key=${encodeURIComponent(key)}`,method:"PUT",expiresInSeconds:900});
  }

  const reportPdfDownload=p.match(/^\/api\/reports\/([0-9a-f-]{36})\/pdf\/download$/i);
  if(method==="GET"&&reportPdfDownload){
    const reportId=reportPdfDownload[1];
    const [descriptorRows]=await tenantTx<any[]>(sql,ctx,txn=>[txn`select public.get_report_pdf_descriptor(${reportId}::uuid) descriptor`]);
    const descriptor=(descriptorRows[0] as any)?.descriptor||{};
    const key=String(descriptor.storage_path||"");
    if(!key)return error("not_found","Official report PDF is not registered",404,requestId);
    if(!key.startsWith(`tenants/${ctx.tenantId}/report-pdfs/${reportId}/`))return error("forbidden","Invalid report PDF scope",403,requestId);
    const [metaRows]=await tenantTx<any[]>(sql,ctx,txn=>[txn`select public.get_object_upload_metadata(${key},'active') metadata`]);
    const meta=(metaRows[0] as any)?.metadata as any;if(!meta)return error("not_found","Official report PDF object is not available",404,requestId);
    const obj=await env.OBJECTS.get(key);if(!obj)return error("not_found","Official report PDF object is not available",404,requestId);
    const h=new Headers();obj.writeHttpMetadata(h);
    h.set("content-type","application/pdf");
    h.set("content-disposition",`attachment; filename*=UTF-8''${encodeURIComponent(String(meta.original_name||"report.pdf"))}`);
    h.set("cache-control","private, no-store");
    h.set("x-content-type-options","nosniff");
    return new Response(obj.body,{headers:h});
  }

  const reportPdfDelete=p.match(/^\/api\/reports\/([0-9a-f-]{36})\/pdf\/object$/i);
  if(method==="DELETE"&&reportPdfDelete){
    const reportId=reportPdfDelete[1],key=url.searchParams.get("key")||"";
    if(!key.startsWith(`tenants/${ctx.tenantId}/report-pdfs/${reportId}/`))return error("forbidden","Invalid report PDF scope",403,requestId);
    const [allowedRows]=await tenantTx<any[]>(sql,ctx,txn=>[txn`select public.can_delete_report_pdf_object(${reportId}::uuid,${key}) allowed`]);
    if(!(allowedRows[0] as any)?.allowed)return error("forbidden","This report PDF object cannot be deleted",403,requestId);
    const [metaRows]=await tenantTx<any[]>(sql,ctx,txn=>[txn`select public.get_object_upload_metadata(${key},'active') metadata`]);
    const meta=(metaRows[0] as any)?.metadata as any;if(!meta)return error("not_found","Report PDF object was not found",404,requestId);
    await env.OBJECTS.delete(key);
    const [transitionRows]=await tenantTx<any[]>(sql,ctx,txn=>[txn`select public.transition_object_upload(${meta.id}::uuid,'active','deleted') changed`]);
    if(!(transitionRows[0] as any)?.changed)throw Object.assign(new Error("Report PDF metadata could not be retired"),{code:"upload_metadata_transition_failed",status:503});
    return json({ok:true,objectKey:key});
  }
  if(method==="POST"&&p==="/api/files/upload-url"){
    const b=await readJson<any>(request),kind=String(b.kind||"document").replace(/[^a-z0-9_-]/gi,"_").slice(0,40),name=String(b.filename||"file").replace(/[^a-zA-Z0-9._-]/g,"_").slice(0,120),type=uploadContentType(String(b.filename||"file"),b.contentType);
    if(kind==="report-pdfs")return error("forbidden","Use the report PDF upload endpoint",403,requestId);
    const size=Number(b.size||0);if(size<=0||size>20*1024*1024)return error("invalid_file_size","File size must be between 1 byte and 20 MB",422,requestId);
    const allowed=["image/","application/pdf","text/csv","application/vnd.openxmlformats-officedocument"];
    if(!allowed.some(x=>type.startsWith(x)))return error("invalid_content_type","This file type is not allowed",422,requestId);
    const rawSubfolder=String(b.subfolder||"").trim();
    let subfolder="",referencePath="";
    if(rawSubfolder){
      if(kind==="report-card-templates"){
        if(!["early_years","basic_1_6","basic_7_9"].includes(rawSubfolder))return error("invalid_upload_scope","Invalid report-card template class range",422,requestId);
        subfolder=`/${rawSubfolder}`;
      }else if(kind==="staff-photos"){
        if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(rawSubfolder))return error("invalid_upload_scope","Invalid teacher photograph scope",422,requestId);
        if(!/^image\/(jpeg|png|webp)$/i.test(type))return error("invalid_content_type","Teacher photographs must be JPEG, PNG, or WebP images",415,requestId);
        if(size>8*1024*1024)return error("invalid_file_size","Teacher photographs must be 8 MB or smaller",422,requestId);
        const [allowedRows]=await tenantTx<any[]>(sql,ctx,txn=>[
          txn`select public.neon_authorize_teacher_photo_upload(${rawSubfolder}::uuid) allowed`
        ]);
        if((allowedRows[0] as any)?.allowed!==true)return error("forbidden","You are not authorized to upload this teacher photograph",403,requestId);
        subfolder=`/${rawSubfolder}`;
      }else if(kind==="principal-photos"){
        if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(rawSubfolder))return error("invalid_upload_scope","Invalid Principal photograph scope",422,requestId);
        if(!/^image\/(jpeg|png|webp)$/i.test(type))return error("invalid_content_type","Principal photographs must be JPEG, PNG, or WebP images",415,requestId);
        if(size>8*1024*1024)return error("invalid_file_size","Principal photographs must be 8 MB or smaller",422,requestId);
        const [allowedRows]=await tenantTx<any[]>(sql,ctx,txn=>[
          txn`select public.neon_authorize_headteacher_photo_upload(${rawSubfolder}::uuid) allowed`
        ]);
        if((allowedRows[0] as any)?.allowed!==true)return error("forbidden","You are not authorized to upload this Principal photograph",403,requestId);
        subfolder=`/${rawSubfolder}`;
      }else if(kind==="student-photos"){
        if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(rawSubfolder))return error("invalid_upload_scope","Invalid student photograph scope",422,requestId);
        if(!/^image\/(jpeg|png|webp)$/i.test(type))return error("invalid_content_type","Student photographs must be JPEG, PNG, or WebP images",415,requestId);
        if(size>8*1024*1024)return error("invalid_file_size","Student photographs must be 8 MB or smaller",422,requestId);
        const [allowedRows]=await tenantTx<any[]>(sql,ctx,txn=>[
          txn`select public.neon_authorize_student_photo_upload(${rawSubfolder}::uuid) allowed`
        ]);
        if((allowedRows[0] as any)?.allowed!==true)return error("forbidden","You are not authorized to upload this student photograph",403,requestId);
        subfolder=`/${rawSubfolder}`;
      }else return error("invalid_upload_scope","This upload type does not support subfolders",422,requestId);
    }else if(kind==="staff-photos"){
      return error("invalid_upload_scope","A teacher identifier is required for staff photographs",422,requestId);
    }else if(kind==="student-photos"){
      return error("invalid_upload_scope","A student identifier is required for student photographs",422,requestId);
    }else if(kind==="principal-photos"){
      return error("invalid_upload_scope","A Principal identifier is required for Principal photographs",422,requestId);
    }
    const objectName=`${crypto.randomUUID()}-${name}`;
    const key=kind==="principal-photos"
      ?`tenants/${ctx.tenantId}/staff-photos${subfolder}/${objectName}`
      :`tenants/${ctx.tenantId}/${kind}${subfolder}/${objectName}`;
    if(kind==="staff-photos"||kind==="student-photos")referencePath=`${rawSubfolder}/${objectName}`;
    if(kind==="principal-photos")referencePath=`${rawSubfolder}/${objectName}`;
    try{
      const [preparedRows]=await tenantTx<any[]>(sql,ctx,txn=>[txn`select public.prepare_object_upload(${key},${name},${type},${size}::bigint) metadata`]);
      if(!(preparedRows[0] as any)?.metadata)throw new Error("Upload metadata was not created");
    }catch(cause){
      console.error(JSON.stringify({level:"error",requestId,code:"upload_prepare_failed",message:String((cause as any)?.message||cause)}));
      throw Object.assign(new Error("The upload could not be prepared. Please retry."),{code:"upload_prepare_failed",status:503});
    }
    // R2 native binding does not expose public credentials. Upload is proxied by the Worker in the dedicated PUT route.
    return json({objectKey:key,referencePath:referencePath||undefined,uploadUrl:`/api/files/upload?key=${encodeURIComponent(key)}`,method:"PUT",expiresInSeconds:900,contentType:type});
  }
  if(method==="PUT"&&p==="/api/files/upload"){
    const key=url.searchParams.get("key")||"";if(!key.startsWith(`tenants/${ctx.tenantId}/`))return error("forbidden","Invalid object scope",403,requestId);
    let metadata:any;
    try{
      const [metaRows]=await tenantTx<any[]>(sql,ctx,txn=>[txn`select public.get_object_upload_metadata(${key},'pending') metadata`]);
      metadata=(metaRows[0] as any)?.metadata||null;
    }catch(cause){
      console.error(JSON.stringify({level:"error",requestId,code:"upload_authorization_lookup_failed",message:String((cause as any)?.message||cause)}));
      throw Object.assign(new Error("The upload authorization could not be verified. Please retry."),{code:"upload_authorization_lookup_failed",status:503});
    }
    if(!metadata)return error("not_found","Upload authorization was not found",404,requestId);
    const expectedSize=Number(metadata.size_bytes);
    const expectedType=String(metadata.content_type).toLowerCase();
    const receivedType=String(request.headers.get("content-type")||"").split(";")[0].trim().toLowerCase();
    if(receivedType!==expectedType)return error("invalid_content_type","Upload content type does not match authorization",415,requestId);
    const bytes=await request.arrayBuffer();
    if(bytes.byteLength!==expectedSize)return error("invalid_file_size","Upload size does not match authorization",413,requestId);
    try{
      await env.OBJECTS.put(key,bytes,{httpMetadata:{contentType:expectedType}});
    }catch(cause){
      await tenantTx<any[]>(sql,ctx,txn=>[txn`select public.transition_object_upload(${metadata.id}::uuid,'pending','quarantined') changed`]).catch(()=>{});
      console.error(JSON.stringify({level:"error",requestId,code:"object_storage_write_failed",message:String((cause as any)?.message||cause)}));
      throw Object.assign(new Error("Object storage is temporarily unavailable. Please retry the upload."),{code:"object_storage_write_failed",status:503});
    }
    try{
      const [transitionRows]=await tenantTx<any[]>(sql,ctx,txn=>[txn`select public.transition_object_upload(${metadata.id}::uuid,'pending','active') changed`]);
      if(!(transitionRows[0] as any)?.changed)throw new Error("Upload metadata was not finalized");
    }catch(cause){
      await env.OBJECTS.delete(key).catch(()=>{});
      console.error(JSON.stringify({level:"error",requestId,code:"upload_finalize_failed",message:String((cause as any)?.message||cause)}));
      throw Object.assign(new Error("The upload could not be finalized. Please retry."),{code:"upload_finalize_failed",status:503});
    }
    return json({ok:true,objectKey:key,size:bytes.byteLength,contentType:expectedType});
  }
  if(method==="GET"&&p==="/api/files/staff-photo"){
    const photoPath=String(url.searchParams.get("path")||"").trim();
    const match=photoPath.match(/^([0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\/([A-Za-z0-9._-]{1,220})$/i);
    if(!match)return error("invalid_photo_path","Invalid teacher photograph path",422,requestId);
    const teacherId=match[1];
    const [descriptorRows]=await tenantTx<any[]>(sql,ctx,txn=>[
      txn`select public.neon_teacher_photo_descriptor(${teacherId}::uuid) descriptor`
    ]);
    const descriptor=(descriptorRows[0] as any)?.descriptor||{};
    if(String(descriptor.photo_url||"")!==photoPath)return error("not_found","Teacher photograph is not available",404,requestId);
    const key=`tenants/${ctx.tenantId}/staff-photos/${photoPath}`;
    const [metaRows]=await tenantTx<any[]>(sql,ctx,txn=>[txn`select public.get_object_upload_metadata(${key},'active') metadata`]);
    const metadata=(metaRows[0] as any)?.metadata as any;
    if(!metadata)return error("not_found","Teacher photograph is not available",404,requestId);
    const contentType=String(metadata.content_type||"").toLowerCase();
    if(!contentType.startsWith("image/"))return error("invalid_content_type","Stored teacher photograph is not an image",415,requestId);
    const obj=await env.OBJECTS.get(key);if(!obj)return error("not_found","Teacher photograph is not available",404,requestId);
    const h=new Headers();obj.writeHttpMetadata(h);
    h.set("content-type",contentType);
    h.set("content-disposition","inline");
    h.set("cache-control","private, no-store");
    h.set("x-content-type-options","nosniff");
    return new Response(obj.body,{headers:h});
  }
  if(method==="GET"&&p==="/api/files/principal-photo"){
    const principalId=String(url.searchParams.get("id")||"").trim();
    const photoPath=String(url.searchParams.get("path")||"").trim();
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(principalId))return error("invalid_principal_id","Invalid Principal photograph owner",422,requestId);
    if(!photoPath||photoPath.includes("..")||photoPath.startsWith("/"))return error("invalid_photo_path","Invalid Principal photograph path",422,requestId);
    const [descriptorRows]=await tenantTx<any[]>(sql,ctx,txn=>[
      txn`select public.neon_headteacher_photo_descriptor(${principalId}::uuid) descriptor`
    ]);
    const descriptor=(descriptorRows[0] as any)?.descriptor||{};
    if(String(descriptor.photo_url||"")!==photoPath)return error("not_found","Principal photograph is not available",404,requestId);
    const legacyPrefix=`tenants/${ctx.tenantId}/staff-photos/`;
    let key="";
    if(photoPath.startsWith(legacyPrefix)){
      key=photoPath;
    }else{
      const match=photoPath.match(/^([0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\/([A-Za-z0-9._-]{1,220})$/i);
      if(!match||match[1].toLowerCase()!==principalId.toLowerCase())return error("invalid_photo_path","Invalid Principal photograph path",422,requestId);
      key=`tenants/${ctx.tenantId}/staff-photos/${photoPath}`;
    }
    const [metaRows]=await tenantTx<any[]>(sql,ctx,txn=>[txn`select public.get_object_upload_metadata(${key},'active') metadata`]);
    const metadata=(metaRows[0] as any)?.metadata as any;
    if(!metadata)return error("not_found","Principal photograph is not available",404,requestId);
    const contentType=String(metadata.content_type||"").toLowerCase();
    if(!contentType.startsWith("image/"))return error("invalid_content_type","Stored Principal photograph is not an image",415,requestId);
    const obj=await env.OBJECTS.get(key);if(!obj)return error("not_found","Principal photograph is not available",404,requestId);
    const h=new Headers();obj.writeHttpMetadata(h);
    h.set("content-type",contentType);
    h.set("content-disposition","inline");
    h.set("cache-control","private, no-store");
    h.set("x-content-type-options","nosniff");
    return new Response(obj.body,{headers:h});
  }
  if(method==="GET"&&p==="/api/files/student-photo"){
    const studentId=String(url.searchParams.get("id")||"").trim();
    const photoPath=String(url.searchParams.get("path")||"").trim();
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(studentId))return error("invalid_student_id","Invalid student photograph owner",422,requestId);
    if(!photoPath||photoPath.includes("..")||photoPath.startsWith("/"))return error("invalid_photo_path","Invalid student photograph path",422,requestId);
    const [descriptorRows]=await tenantTx<any[]>(sql,ctx,txn=>[
      txn`select public.neon_student_photo_descriptor(${studentId}::uuid) descriptor`
    ]);
    const descriptor=(descriptorRows[0] as any)?.descriptor||{};
    if(String(descriptor.photo_url||"")!==photoPath)return error("not_found","Student photograph is not available",404,requestId);
    const legacyPrefix=`tenants/${ctx.tenantId}/student-photos/`;
    let key="";
    if(photoPath.startsWith(legacyPrefix)){
      key=photoPath;
    }else{
      const match=photoPath.match(/^([0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\/([A-Za-z0-9._-]{1,220})$/i);
      if(!match||match[1].toLowerCase()!==studentId.toLowerCase())return error("invalid_photo_path","Invalid student photograph path",422,requestId);
      key=`tenants/${ctx.tenantId}/student-photos/${photoPath}`;
    }
    const [metaRows]=await tenantTx<any[]>(sql,ctx,txn=>[txn`select public.get_object_upload_metadata(${key},'active') metadata`]);
    const metadata=(metaRows[0] as any)?.metadata as any;
    if(!metadata)return error("not_found","Student photograph is not available",404,requestId);
    const contentType=String(metadata.content_type||"").toLowerCase();
    if(!contentType.startsWith("image/"))return error("invalid_content_type","Stored student photograph is not an image",415,requestId);
    const obj=await env.OBJECTS.get(key);if(!obj)return error("not_found","Student photograph is not available",404,requestId);
    const h=new Headers();obj.writeHttpMetadata(h);
    h.set("content-type",contentType);
    h.set("content-disposition","inline");
    h.set("cache-control","private, no-store");
    h.set("x-content-type-options","nosniff");
    return new Response(obj.body,{headers:h});
  }
  if(method==="GET"&&p==="/api/files/download"){
    const key=url.searchParams.get("key")||"";
    if(!key.startsWith(`tenants/${ctx.tenantId}/`))return error("forbidden","Invalid object scope",403,requestId);
    if(key.startsWith(`tenants/${ctx.tenantId}/report-pdfs/`))return error("forbidden","Use the guarded report PDF download endpoint",403,requestId);
    const [metaRows]=await tenantTx<any[]>(sql,ctx,txn=>[txn`select public.get_object_upload_metadata(${key},'active') metadata`]);
    const metadata=(metaRows[0] as any)?.metadata as any;
    if(!metadata)return error("not_found","File not found",404,requestId);
    const obj=await env.OBJECTS.get(key);if(!obj)return error("not_found","File not found",404,requestId);
    const h=new Headers();obj.writeHttpMetadata(h);h.set("content-type",String(metadata.content_type));h.set("content-disposition",`attachment; filename*=UTF-8''${encodeURIComponent(String(metadata.original_name))}`);h.set("cache-control","private, no-store");return new Response(obj.body,{headers:h});
  }
  return error("not_found","Endpoint not found",404,requestId);
}
