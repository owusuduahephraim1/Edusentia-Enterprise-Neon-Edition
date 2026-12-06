// Dedicated registration-scoped accounts. Never use these cookies or
// credentials as a tenant session, platform-admin session or licence grant.
import type { Env } from "./types";
import { cookieValue, error, json, readJson } from "./http";
import { passwordHash, randomToken, sha256Hex, verifyPassword } from "./crypto";
import { verifyTurnstile } from "./turnstile";
import { applicantOutboxEnabled,applicantOutboxInstalled,deliveryVerificationDigest,
  enqueueApplicantResend,attemptApplicantDelivery } from "./applicant-outbox";

const COOKIE="__Host-edusentia_applicant_session";
const SESSION_SECONDS=8*60*60;
const ACCEPTED={ok:true,accepted:true,message:"If a pending application matches this email, a new verification message will be sent when permitted."};

function enabled(env:Env){return env.SCHOOL_APPLICANT_LOGIN_ENABLED==="true";}
function normalizedEmail(raw:unknown){return String(raw||"").trim().toLowerCase().slice(0,254);}
function validEmail(email:string){return email.length<=254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);}
function validToken(token:string){return /^[0-9a-f]{64}$/i.test(token);}
function validPassword(password:string){
  return password.length>=12 && password.length<=256 &&
    /[A-Za-z]/.test(password) && /[0-9]/.test(password);
}
function fail(code:string,message:string,status:number){return Object.assign(new Error(message),{code,status});}
function clearedCookie(){return `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0`;}
function sessionCookie(token:string){return `${COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${SESSION_SECONDS}`;}
async function verificationHash(env:Env,token:string){
  return sha256Hex(`edusentia:applicant-verify:v1:${token}:${env.SESSION_PEPPER}`);
}
async function sessionHash(env:Env,token:string){
  return sha256Hex(`edusentia:applicant-session:v1:${token}:${env.SESSION_PEPPER}`);
}
export function linkFor(env:Env,token:string){
  // CORS's legacy APP_ORIGIN may point to GitHub Pages, while verified school
  // applicants must receive their links on the actual production app domain.
  // Require an explicit HTTPS setup page in the configured allowed-origin list.
  const configured=String(env.APPLICANT_SETUP_URL||"").trim();
  let url:URL;
  try{url=new URL(configured);}catch{
    throw fail("applicant_configuration_error","Applicant verification is unavailable",503);
  }
  const approvedOrigins=[
    String(env.APP_ORIGIN||""),
    ...String(env.ADDITIONAL_APP_ORIGINS||"").split(",")
  ].map(s=>s.trim()).filter(Boolean).flatMap(value=>{
    try{
      const candidate=new URL(value);
      return candidate.protocol==="https:"&&candidate.username===""&&candidate.password===""?
        [candidate.origin]:[];
    }catch{return [];}
  });
  if(url.protocol!=="https:"||url.username||url.password||url.search||url.hash||
      url.pathname!=="/applicant-setup.html"||!approvedOrigins.includes(url.origin)){
    throw fail("applicant_configuration_error","Applicant verification is unavailable",503);
  }
  url.searchParams.set("token",token);
  return url.toString();
}
async function sendVerification(env:Env,email:string,school:string,token:string,registrationId:string){
  if(!env.RESEND_API_KEY||!env.EMAIL_FROM)
    throw fail("applicant_email_unavailable","Applicant verification email is not configured",503);
  const url=linkFor(env,token);
  let response:Response;
  try{
    response=await fetch("https://api.resend.com/emails",{
      method:"POST",
      headers:{"authorization":`Bearer ${env.RESEND_API_KEY}`,"content-type":"application/json",
        "idempotency-key":`edusentia-applicant-${registrationId}-${token.slice(0,16)}`},
      body:JSON.stringify({from:env.EMAIL_FROM,to:[email],
        subject:"Verify your Edusentia school application",
        text:`A school application was submitted for ${school}.\n\nTo verify this email and create your password, open this single-use link within 30 minutes:\n${url}\n\nIf you did not register, you can ignore this message. This link does not activate a school licence.`}),
      signal:AbortSignal.timeout(10000)
    });
  }catch{throw fail("applicant_email_unavailable","Verification email delivery is temporarily unavailable",503);}
  if(!response.ok)throw fail("applicant_email_unavailable","Verification email delivery is temporarily unavailable",503);
}
function statusPayload(row:any){
  return {registrationId:row.registration_id,schoolName:row.school_name,
    status:row.status,tenantCode:row.tenant_code||null,
    readyToSignIn:row.status==="active"&&row.database_state==="isolated_ready",
    applicantOnly:true};
}

export async function handleApplicantOnboarding(
  request:Request,env:Env,sql:any,requestId:string
):Promise<Response|null>{
  const path=new URL(request.url).pathname,method=request.method.toUpperCase();
  const applicantRoute=path.startsWith("/api/public/applicant/");
  if(!enabled(env)){
    if(applicantRoute)return error("applicant_login_disabled","Applicant account setup is not yet enabled",503,requestId);
    return null;
  }
  // Do not permit self-onboarding to bypass commercial authorization.
  // Flagging applicant login on without the server-enforced school licence
  // gate is a configuration error, never an implicit free school activation.
  if(env.SCHOOL_ACCESS_GATE_ENABLED!=="true")
    return (applicantRoute||path==="/api/public/school-registration")
      ?error("applicant_access_gate_required","Verified applicant onboarding requires the protected school licence gate",503,requestId)
      :null;
  // A login flag alone must never enable a flow without durable delivery state.
  if((applicantRoute||path==="/api/public/school-registration") &&
      !applicantOutboxEnabled(env))
    return error("applicant_delivery_not_ready","Verified applicant email recovery is not enabled",503,requestId);

  if(method==="POST"&&path==="/api/public/school-registration"){
    if(!env.RESEND_API_KEY||!env.EMAIL_FROM||!env.RESEND_WEBHOOK_SECRET)
      return error("applicant_email_unavailable","School registration email verification is not fully configured",503,requestId);
    const b=await readJson<any>(request);
    await verifyTurnstile(env,String(b.turnstileToken||""),request,"school_registration");
    const school=String(b.schoolName||"").trim().slice(0,200),
      contact=String(b.contactName||"").trim().slice(0,160),
      email=normalizedEmail(b.contactEmail),
      phone=String(b.contactPhone||"").trim().slice(0,60),
      country=String(b.country||"").trim().slice(0,100),
      institutionType=String(b.institutionType||"basic_jhs").trim().toLowerCase();
    if(school.length<2||contact.length<2||!validEmail(email)||
       !["basic_jhs","senior_high"].includes(institutionType))
      return error("invalid_registration","Enter valid school and contact details",422,requestId);
    if(!await applicantOutboxInstalled(sql))
      return error("applicant_delivery_not_ready","Applicant email recovery schema is not certified",503,requestId);
    const id=crypto.randomUUID(),deliveryId=crypto.randomUUID();
    const {token,digest}=await deliveryVerificationDigest(env,id,deliveryId);
    // Link and secret policy validation MUST precede any master DB insert.
    linkFor(env,token);
    try{
      await sql.transaction([
        sql`insert into platform.school_registrations
          (id,school_name,contact_name,contact_email,contact_phone,country,requested_plan_code,institution_type,status)
          values(${id}::uuid,${school},${contact},${email},${phone},${country},'starter',${institutionType},'pending')`,
        sql`insert into platform.applicant_verification_deliveries(id,registration_id,status)
          values(${deliveryId}::uuid,${id}::uuid,'queued')`,
        sql`insert into platform.registration_applicant_accounts
          (registration_id,email_normalized,verification_token_hash,verification_expires_at,
            verification_sent_at,verification_send_count,verification_delivery_id)
          values(${id}::uuid,${email},${digest},now()+interval '30 minutes',now(),1,${deliveryId}::uuid)`
      ]);
    }catch(e:any){
      if(String(e?.code||"")==="23505")
        return error("registration_already_open","A registration is already open for this contact email",409,requestId);
      throw e;
    }
    // Dispatch is best effort. A provider outage does not orphan the verified
    // applicant: the same outbox delivery is replayed by the scheduler.
    await attemptApplicantDelivery(env,sql,deliveryId,token=>linkFor(env,token))
      .catch(()=>{console.warn(JSON.stringify({event:"applicant.delivery_queued"}));});
    return json({ok:true,registration:{id,status:"pending",requested_plan_code:"starter",institution_type:institutionType},
      emailVerificationRequired:true,message:"Verification email has been queued. Check your inbox; delivery can be retried safely if temporarily unavailable."},201);
  }

  if(method==="POST"&&path==="/api/public/applicant/resend"){
    const b=await readJson<any>(request);
    await verifyTurnstile(env,String(b.turnstileToken||""),request,"applicant_resend");
    const email=normalizedEmail(b.email);
    if(!validEmail(email))return json(ACCEPTED,202);
    if(!await applicantOutboxInstalled(sql))return json(ACCEPTED,202);
    // The public response is deliberately generic. A queued/inflight retry
    // keeps the original token. Only a qualified human resend creates a new
    // delivery, with independent 90-second/5-per-day counters.
    const found=await sql`select a.registration_id
      from platform.registration_applicant_accounts a
      join platform.school_registrations r on r.id=a.registration_id
      where a.email_normalized=${email} and a.verified_at is null
        and a.password_hash is null and a.email_suppressed_at is null and r.status='pending'
      order by a.created_at desc limit 1`;
    if(found[0]){
      const registrationId=String((found[0] as any).registration_id);
      const deliveryId=crypto.randomUUID();
      const {token,digest}=await deliveryVerificationDigest(env,registrationId,deliveryId);
      linkFor(env,token);
      const enqueued=await enqueueApplicantResend(env,sql,email,registrationId,deliveryId,digest);
      if(enqueued){
        await attemptApplicantDelivery(env,sql,deliveryId,token=>linkFor(env,token))
          .catch(()=>{console.warn(JSON.stringify({event:"applicant.delivery_queued"}));});
      }
    }
    return json(ACCEPTED,202);
  }

  if(method==="POST"&&path==="/api/public/applicant/inspect"){
    const b=await readJson<any>(request),token=String(b.token||"").trim();
    if(!validToken(token))return error("verification_link_invalid","This verification link is invalid or expired",410,requestId);
    const hash=await verificationHash(env,token);
    const rows=await sql`select r.school_name,a.email_normalized,a.verification_expires_at
      from platform.registration_applicant_accounts a
      join platform.school_registrations r on r.id=a.registration_id
      where a.verification_token_hash=${hash} and a.verification_expires_at>now()
        and a.verified_at is null and a.password_hash is null limit 1`;
    if(!rows[0])return error("verification_link_invalid","This verification link is invalid or expired",410,requestId);
    const row=rows[0] as any;
    return json({ok:true,schoolName:row.school_name,email:row.email_normalized,expiresAt:row.verification_expires_at});
  }

  if(method==="POST"&&path==="/api/public/applicant/complete"){
    const b=await readJson<any>(request),token=String(b.token||"").trim(),password=String(b.password||"");
    await verifyTurnstile(env,String(b.turnstileToken||""),request,"applicant_setup");
    if(!validToken(token))return error("verification_link_invalid","This verification link is invalid or expired",410,requestId);
    if(!validPassword(password))return error("weak_password","Use at least 12 characters with letters and numbers",422,requestId);
    const hash=await verificationHash(env,token),credential=await passwordHash(password);
    const rows=await sql`update platform.registration_applicant_accounts
      set verified_at=now(),password_hash=${credential.hash},password_salt=${credential.salt},
          verification_token_hash=null,verification_expires_at=null,updated_at=now()
      where verification_token_hash=${hash} and verification_expires_at>now()
        and verified_at is null and password_hash is null
      returning registration_id,email_normalized`;
    if(!rows[0])return error("verification_link_invalid","This verification link is invalid or expired",410,requestId);
    return json({ok:true,emailVerified:true,passwordCreated:true,applicantOnly:true});
  }

  if(method==="POST"&&path==="/api/public/applicant/login"){
    const b=await readJson<any>(request),email=normalizedEmail(b.email),
      password=String(b.password||""),requestedId=String(b.registrationId||"").trim();
    await verifyTurnstile(env,String(b.turnstileToken||""),request,"applicant_login");
    if(!validEmail(email)||!password||password.length>256||
       (requestedId&&!/^[0-9a-f-]{36}$/i.test(requestedId)))
      return error("invalid_credentials","The email or password is incorrect",401,requestId);
    const rows=await sql`select a.*,r.school_name,r.status,tc.tenant_code,tc.database_state
      from platform.registration_applicant_accounts a
      join platform.school_registrations r on r.id=a.registration_id
      left join platform.tenant_control tc on tc.registration_id=r.id
      where a.email_normalized=${email} and
        (${requestedId}='' or a.registration_id::text=${requestedId})
      order by a.created_at desc limit 3`;
    if(rows.length>1)return error("application_selection_required","This email has multiple applications. Enter the application reference.",409,requestId);
    const a=rows[0] as any;
    if(!a||!a.verified_at||!a.password_hash||!a.password_salt)
      return error("invalid_credentials","The email or password is incorrect",401,requestId);
    if(a.locked_until&&new Date(a.locked_until).getTime()>Date.now())
      return error("login_temporarily_locked","Too many attempts. Try again later.",429,requestId);
    const matched=await verifyPassword(password,String(a.password_salt),String(a.password_hash));
    if(!matched){
      await sql`update platform.registration_applicant_accounts set
        failed_login_attempts=least(failed_login_attempts+1,20),
        locked_until=case when failed_login_attempts>=4 then now()+interval '15 minutes' else locked_until end,
        updated_at=now() where registration_id=${a.registration_id}::uuid`;
      return error("invalid_credentials","The email or password is incorrect",401,requestId);
    }
    const token=randomToken(32),hash=await sessionHash(env,token);
    await sql`update platform.registration_applicant_accounts set
      session_token_hash=${hash},session_expires_at=now()+interval '8 hours',
      failed_login_attempts=0,locked_until=null,updated_at=now()
      where registration_id=${a.registration_id}::uuid`;
    return json({ok:true,session:statusPayload(a)},200,{"set-cookie":sessionCookie(token)});
  }

  if(method==="GET"&&path==="/api/public/applicant/session"){
    const token=cookieValue(request,COOKIE);
    if(!validToken(token))return error("applicant_unauthenticated","Applicant sign-in is required",401,requestId);
    const hash=await sessionHash(env,token);
    const rows=await sql`select a.registration_id,r.school_name,r.status,tc.tenant_code,tc.database_state
      from platform.registration_applicant_accounts a
      join platform.school_registrations r on r.id=a.registration_id
      left join platform.tenant_control tc on tc.registration_id=r.id
      where a.session_token_hash=${hash} and a.session_expires_at>now()
        and a.verified_at is not null and a.password_hash is not null limit 1`;
    if(!rows[0])return error("applicant_unauthenticated","Applicant sign-in is required",401,requestId);
    return json({ok:true,session:statusPayload(rows[0])});
  }

  if(method==="POST"&&path==="/api/public/applicant/logout"){
    const token=cookieValue(request,COOKIE);
    if(validToken(token)){
      const hash=await sessionHash(env,token);
      await sql`update platform.registration_applicant_accounts
         set session_token_hash=null,session_expires_at=null,updated_at=now()
         where session_token_hash=${hash}`;
    }
    return json({ok:true},200,{"set-cookie":clearedCookie()});
  }

  if(applicantRoute)return error("not_found","Applicant route was not found",404,requestId);
  return null;
}
