// Self-service password recovery reuses the protected administrator handoff
// token verifier and credential setter; it never resets MFA or licences.
import type {Env} from "./types";
import {randomToken,sha256Hex} from "./crypto";
const ACCEPTED={
 ok:true,accepted:true,
 message:"If the school and registered administrator email match an eligible account, a single-use password reset link will be emailed. The link expires in 30 minutes."
};
export function passwordResetEnabled(env:Env){
 return env.SCHOOL_ADMIN_SELF_SERVICE_RESET_ENABLED==="true" &&
   env.TURNSTILE_TEST_MODE!=="true";
}
export function adminPasswordResetLink(env:Env,token:string){
 const configured=new URL(String(env.APPLICANT_SETUP_URL||""));
 const approved=[env.APP_ORIGIN,
   ...String(env.ADDITIONAL_APP_ORIGINS||"").split(",")].map(s=>String(s||"").trim());
 if(configured.protocol!=="https:"||configured.username||configured.password||
    configured.pathname!=="/applicant-setup.html"||
    configured.search||configured.hash||
    !approved.includes(configured.origin))
   throw Error("ADMIN_RESET_CANONICAL_ORIGIN_NOT_CONFIGURED");
 configured.pathname="/admin-setup.html";
 configured.searchParams.set("token",token);
 return configured.toString();
}
function validEmail(s:string){
 return s.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
}
export async function requestSchoolPasswordReset(
 env:Env,sql:any,identifier:string,contactEmail:string,
 provider:typeof fetch=fetch
){
 if(!passwordResetEnabled(env))
   throw Object.assign(new Error("Email password recovery is not enabled"),
     {code:"self_service_reset_disabled",status:503});
 if(!env.RESEND_API_KEY||!env.EMAIL_FROM||!env.SESSION_PEPPER)
   throw Object.assign(new Error("Email password recovery is unavailable"),
     {code:"password_reset_unavailable",status:503});
 const email=String(contactEmail||"").trim().toLowerCase();
 const key=String(identifier||"").trim();
 if(!validEmail(email)||key.length<3||key.length>254)
   return ACCEPTED;
 const token=randomToken(32);
 const hash=await sha256Hex("edusentia:tenant-admin-setup:v2:"+
   token+":"+env.SESSION_PEPPER);
 // Check the canonical sender URL before issuing a credential token.
 const link=adminPasswordResetLink(env,token);
 const rows=await sql`select platform.issue_self_service_admin_password_reset(
   ${key},${email},${hash}) result`;
 const target=rows[0]?.result;
 if(!target)return ACCEPTED; // Never reveal identity or delivery outcome.
 let delivered=false;
 try{
  const response=await provider("https://api.resend.com/emails",{
   method:"POST",redirect:"error",signal:AbortSignal.timeout(12000),
   headers:{"authorization":"Bearer "+env.RESEND_API_KEY,
    "content-type":"application/json",
    "idempotency-key":"edusentia-admin-reset-"+hash.slice(0,32)},
   body:JSON.stringify({
    from:env.EMAIL_FROM,to:[String(target.admin_email)],
    reply_to:"info@edusentia.com",
    subject:"Reset your Edusentia school administrator password",
    text:"A password reset was requested for "+String(target.school_name)+
      ".\n\nTo verify this email and create a new password, open this single-use link within 30 minutes:\n"+
      link+"\n\nIf you did not request this change, ignore this message. Your password remains unchanged. "+
      "The link never resets authenticator MFA or activates a school licence."
   })
  });
  delivered=response.status>=200&&response.status<300;
 }catch{delivered=false;}
 if(!delivered){
  // Fail closed after provider rejection or an ambiguous transport error.
  await sql`update platform.tenant_admin_handoff_tokens
    set used_at=coalesce(used_at,now())
    where token_hash=${hash} and created_by is null and used_at is null`;
 }
 return ACCEPTED;
}
