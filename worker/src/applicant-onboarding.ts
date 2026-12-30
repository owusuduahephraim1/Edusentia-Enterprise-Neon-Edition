// Dedicated registration-scoped accounts. Never use these cookies or
// credentials as a tenant session, platform-admin session or licence grant.
import type { Env } from "./types";
import { cookieValue, error, json, readJson } from "./http";
import { passwordHash, randomToken, sha256Hex, verifyPassword } from "./crypto";
import { verifyTurnstile } from "./turnstile";

const COOKIE="__Host-edusentia_applicant_session";
const SESSION_SECONDS=8*60*60;
const ACCEPTED={ok:true,accepted:true,message:"If a pending application matches this email, a new verification message will be sent when permitted."};

function enabled(env:Env){return env.SCHOOL_APPLICANT_LOGIN_ENABLED==="true";}
// The public staging site uses test-only Turnstile. Its registration and
// resend endpoints therefore require a second, private, ephemeral QA key.
// Production (without TURNSTILE_TEST_MODE) never reads or needs this key.
const QA_ORIGIN="https://edusentia-library-staging.pages.dev";
function qaMutationAuthorized(env:Env,request:Request){
  if(env.TURNSTILE_TEST_MODE!=="true")return true;
  if(env.APP_ORIGIN!==QA_ORIGIN||env.BILLING_CHECKOUT_ENABLED!=="false"||
     env.PAYSTACK_MODE!=="disabled"||env.PAYSTACK_LIVE_APPROVED!=="false")return false;
  const stored=String(env.APPLICANT_QA_REGISTRATION_SECRET||"");
  const supplied=String(request.headers.get("x-edusentia-qa-authorization")||"");
  if(!/^[a-f0-9]{64}$/.test(stored)||!/^[a-f0-9]{64}$/.test(supplied))return false;
  let delta=0;
  for(let i=0;i<64;i++)delta|=stored.charCodeAt(i)^supplied.charCodeAt(i);
  return delta===0;
}
function qaRecipientAuthorized(env:Env,email:string){
  if(env.TURNSTILE_TEST_MODE!=="true")return true;
  return env.APP_ORIGIN===QA_ORIGIN &&
    String(env.APPLICANT_QA_OWNER_INBOX||"")==="info@edusentia.com" &&
    email==="info@edusentia.com";
}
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
function linkFor(env:Env,token:string){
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
    publicSchoolCode:row.public_school_code||null,
    readyToSignIn:row.status==="active"&&row.database_state==="isolated_ready",
    applicantOnly:true};
}

export async function handleApplicantOnboarding(
  request:Request,env:Env,sql:any,requestId:string
):Promise<Response|null>{
  const path=new URL(request.url).pathname,method=request.method.toUpperCase();
  const applicantRoute=path.startsWith("/api/public/applicant/");
  if(!enabled(env)){
    // Test Turnstile is intentionally permissive. Never let the legacy
    // unverified registration route accept public synthetic applicants.
    if(env.TURNSTILE_TEST_MODE==="true"&&path==="/api/public/school-registration")
      return error("applicant_qa_disabled","Staging registration is not enabled",503,requestId);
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

  if(method==="POST"&&path==="/api/public/school-registration"){
    if(!qaMutationAuthorized(env,request))
      return error("applicant_qa_restricted","Staging QA registration requires protected authorization",403,requestId);
    if(!env.RESEND_API_KEY||!env.EMAIL_FROM)
      return error("applicant_email_unavailable","School registration email verification is not configured",503,requestId);
    const b=await readJson<any>(request);
    await verifyTurnstile(env,String(b.turnstileToken||""),request,"school_registration");
    const school=String(b.schoolName||"").trim().slice(0,200),
      contact=String(b.contactName||"").trim().slice(0,160),
      email=normalizedEmail(b.contactEmail),
      phone=String(b.contactPhone||"").trim().slice(0,60),
      country=String(b.country||"").trim().slice(0,100),
      institutionType=String(b.institutionType||"basic_jhs").trim().toLowerCase();
    if(!qaRecipientAuthorized(env,email))
      return error("applicant_qa_recipient_restricted","Staging verification is limited to the authorized QA inbox",403,requestId);
    if(!["government","private"].includes(b.ownership))return error("invalid_ownership","Select public or private ownership",422,requestId);
    if(school.length<2||contact.length<2||!validEmail(email)||
       !["basic_jhs","senior_high"].includes(institutionType))
      return error("invalid_registration","Enter valid school and contact details",422,requestId);
    const id=crypto.randomUUID(),token=randomToken(32),hash=await verificationHash(env,token);
    // Reject an unusable or untrusted email destination BEFORE inserting a
    // pending registration that would otherwise block a retry for this email.
    linkFor(env,token);
    try{
      await sql.transaction([
        sql`insert into platform.school_registrations
          (id,school_name,contact_name,contact_email,contact_phone,country,requested_plan_code,institution_type,requested_ownership,status)
          values(${id}::uuid,${school},${contact},${email},${phone},${country},'starter',${institutionType},${b.ownership},'pending')`,
        sql`insert into platform.registration_applicant_accounts
          (registration_id,email_normalized,verification_token_hash,verification_expires_at,verification_sent_at,verification_send_count)
          values(${id}::uuid,${email},${hash},now()+interval '30 minutes',now(),1)`
      ]);
    }catch(e:any){
      if(String(e?.code||"")==="23505")
        return error("registration_already_open","A registration is already open for this contact email",409,requestId);
      throw e;
    }
    // The verification secret exists only in the inbox. Never return it to a client.
    await sendVerification(env,email,school,token,id);
    return json({ok:true,registration:{id,status:"pending",requested_plan_code:"starter",institution_type:institutionType},
      emailVerificationRequired:true,message:"Check the registered email to verify ownership and create your password."},201);
  }

  if(method==="POST"&&path==="/api/public/applicant/resend"){
    if(!qaMutationAuthorized(env,request))
      return error("applicant_qa_restricted","Staging QA resend requires protected authorization",403,requestId);
    const b=await readJson<any>(request);
    await verifyTurnstile(env,String(b.turnstileToken||""),request,"applicant_resend");
    const email=normalizedEmail(b.email),reference=String(b.registrationId||"").trim();
    if(!qaRecipientAuthorized(env,email))return json(ACCEPTED,202);
    if(!validEmail(email)||(reference&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(reference)))
      return json(ACCEPTED,202);
    // Never disclose whether an application exists. Reject missing provider
    // configuration before querying registrations, regardless of email.
    if(!env.RESEND_API_KEY||!env.EMAIL_FROM)
      return error("applicant_email_unavailable","Applicant verification email is not configured",503,requestId);
    linkFor(env,randomToken(32));
    // Existing pending applicants: a five-send limit and 90s cooldown, with
    // recovery after 24h instead of permanent resend lockout.
    const found=await sql`select a.registration_id,r.school_name
       from platform.registration_applicant_accounts a
       join platform.school_registrations r on r.id=a.registration_id
       where a.email_normalized=${email} and a.verified_at is null and r.status='pending'
         and (${reference}='' or a.registration_id::text=${reference})
         and (a.verification_send_count<5 or a.verification_sent_at<now()-interval '24 hours')
         and (a.verification_sent_at is null or a.verification_sent_at<now()-interval '90 seconds')
       order by a.created_at desc limit 2`;
    if(found.length===1){
      const row=found[0] as any,token=randomToken(32),hash=await verificationHash(env,token);
      const updated=await sql`update platform.registration_applicant_accounts
         set verification_token_hash=${hash},verification_expires_at=now()+interval '30 minutes',
             verification_sent_at=now(),
             verification_send_count=case when verification_sent_at<now()-interval '24 hours'
               then 1 else verification_send_count+1 end,updated_at=now()
         where registration_id=${row.registration_id}::uuid and verified_at is null
           and (verification_send_count<5 or verification_sent_at<now()-interval '24 hours')
           and (verification_sent_at is null or verification_sent_at<now()-interval '90 seconds')
         returning registration_id`;
      if(updated[0]){
        try{await sendVerification(env,email,String(row.school_name),token,String(row.registration_id));}
        catch{console.warn(JSON.stringify({event:"applicant.verification_send_failed"}));}
      }
    }else if(found.length===0){
      // Exactly one existing PENDING legacy registration can start email setup.
      // It cannot approve, provision, or access the school. Send ONLY to its
      // stored contact email and never return a verification token publicly.
      const legacy=await sql`select r.id as registration_id,r.school_name
        from platform.school_registrations r
        where r.status='pending' and lower(btrim(r.contact_email))=${email}
          and (${reference}='' or r.id::text=${reference})
          and not exists(select 1 from platform.registration_applicant_accounts a where a.registration_id=r.id)
        order by r.created_at desc limit 2`;
      if(legacy.length===1){
        const row=legacy[0] as any,token=randomToken(32),hash=await verificationHash(env,token);
        // Atomic INSERT..SELECT prevents approval/denial and claim races.
        const inserted=await sql`insert into platform.registration_applicant_accounts
          (registration_id,email_normalized,verification_token_hash,verification_expires_at,
           verification_sent_at,verification_send_count)
          select r.id,lower(btrim(r.contact_email)),${hash},now()+interval '30 minutes',now(),1
          from platform.school_registrations r
          where r.id=${row.registration_id}::uuid and r.status='pending'
            and lower(btrim(r.contact_email))=${email}
          on conflict (registration_id) do nothing returning registration_id`;
        if(inserted[0]){
          try{await sendVerification(env,email,String(row.school_name),token,String(row.registration_id));}
          catch{console.warn(JSON.stringify({event:"applicant.verification_send_failed"}));}
        }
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
    // The QA master predates migration 0025n; read optional school-code metadata
    // via JSON so pending applicants can sign in without upgrading live schemas.
    const rows=await sql`select a.*,r.school_name,r.status,tc.tenant_code,(to_jsonb(tc)->>'public_school_code') as public_school_code,tc.database_state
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
    const rows=await sql`select a.registration_id,r.school_name,r.status,tc.tenant_code,(to_jsonb(tc)->>'public_school_code') as public_school_code,tc.database_state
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
