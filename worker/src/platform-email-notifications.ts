// Durable platform email dispatch: intentionally separate from tenant features.
import type {Env} from "./types";
import {db} from "./db";
const BUSINESS="info@edusentia.com";
export type SystemEmailJob={
 id:string,event_type:string,recipient_role:"platform_admin"|"school_admin",
 recipient_email:string,school_name:string,payload:Record<string,unknown>
};
function compact(value:unknown,max=150){
 return String(value??"").replace(/[\r\n\t\u0000-\u001f\u007f]+/g," ")
   .replace(/[<>]/g,"").trim().slice(0,max);
}
function emailValid(value:unknown){
 const s=String(value||"");
 return s.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
}
export function renderSystemEmail(job:SystemEmailJob){
 if(!/^[a-f0-9-]{36}$/i.test(String(job.id))||
    !emailValid(job.recipient_email)||
    (job.recipient_role==="platform_admin"&&job.recipient_email!==BUSINESS))
   throw Error("INVALID_EMAIL_NOTIFICATION_RECIPIENT");
 const n=compact(job.school_name,120)||"your institution";
 const d=job.payload||{},recipient=job.recipient_role;
 const money=Number(d.amountMinor);
 const amount=Number.isSafeInteger(money)&&money>0&&money<=100000000
   ? "GH₵"+(money/100).toFixed(2) : "a verified payment";
 const plan=compact(d.plan,60).replaceAll("_"," ");
 const academic=compact(d.period,60).replaceAll("_"," ");
 const ref=compact(d.referenceHint,8);
 let subject:string,body:string;
 switch(job.event_type){
 case "registration_verified":
  if(recipient==="platform_admin"){
   subject="New verified school application | Edusentia";
   body="A school application has completed email verification.\n\nSchool: "+n+
    "\nStatus: Awaiting Platform Super Administrator review.\n\n"+
    "Sign in to the Edusentia Platform Administration workspace to review.";
  }else{
   subject="Your school application is verified | Edusentia";
   body="Email verification for "+n+" was successful.\n\n"+
    "Your application is awaiting Platform Super Administrator review. "+
    "This does not activate a school account or subscription.";
  }
  break;
 case "registration_approved":
  if(recipient!=="school_admin")throw Error("NOTIFICATION_RECIPIENT_ROLE_MISMATCH");
  subject="School application approved | Edusentia";
  body="The registration of "+n+" has been approved.\n\n"+
   "The school workspace may still be under preparation. School services "+
   "become accessible only after provisioning, security setup and licence activation.";
  break;
 case "registration_denied":
  if(recipient!=="school_admin")throw Error("NOTIFICATION_RECIPIENT_ROLE_MISMATCH");
  subject="School registration decision | Edusentia";
  body="Your application for "+n+" was not approved at this time.\n\n"+
   "Please contact "+BUSINESS+" if you need clarification or want to "+
   "discuss a new application. No payment or licence was activated by this notice.";
  break;
 case "payment_verified":
  subject=recipient==="platform_admin"?
   "Verified school payment requiring review | Edusentia":
   "Your school payment is verified | Edusentia";
  body="A payment for "+n+" was independently verified through Paystack Live.\n\n"+
   "Amount: "+amount+"\nPlan: "+plan+"\nPeriod: "+academic+
   "\nReference ending: "+ref+"\n\n"+
   (recipient==="platform_admin"
    ?"Review the order in Platform Super Administrator Billing and authorize "+
      "the correct licence only after all protected checks."
    :"Payment verification is complete. A Platform Super Administrator must "+
      "still approve the licence before a one-time activation code can be redeemed.");
  break;
 case "license_activated":
  if(recipient!=="school_admin")throw Error("NOTIFICATION_RECIPIENT_ROLE_MISMATCH");
  subject="School licence activated | Edusentia";
  body="The subscription for "+n+" is now active.\n\nPlan: "+plan+
   "\nAcademic period: "+academic+"\nExpiry date (GMT): "+compact(d.expiresAt,20)+
   "\n\nSign in to your school's Edusentia workspace to review your licence.";
  break;
 default:throw Error("NOTIFICATION_EVENT_NOT_SUPPORTED");
 }
 return {to:job.recipient_email,subject,
   text:body+"\n\nEdusentia Enterprise Neon Edition\n"+BUSINESS};
}
export function enabled(env:Pick<Env,"PLATFORM_EMAIL_NOTIFICATIONS_ENABLED"|"RESEND_API_KEY"|"EMAIL_FROM">){
 return env.PLATFORM_EMAIL_NOTIFICATIONS_ENABLED==="true"&&
   !!env.RESEND_API_KEY&&!!env.EMAIL_FROM;
}
export async function dispatchPlatformEmails(env:Env,{
 sql=db(env),provider=fetch,workerId=crypto.randomUUID()
}:{sql?:any,provider?:typeof fetch,workerId?:string}={}){
 if(!enabled(env))return {disabled:true,accepted:0,failed:0,claimed:0};
 const jobs=await sql`select id,event_type,recipient_role,recipient_email,school_name,payload
   from platform.claim_system_email_jobs(${workerId}::uuid,20)`;
 let accepted=0,failed=0;
 for(const j of jobs as SystemEmailJob[]){
  let ok=false,errorCode="provider_unavailable";
  try{
   const message=renderSystemEmail(j);
   const response=await provider("https://api.resend.com/emails",{
    // The frozen Worker uses compatibility_date 2026-09-20, before
   // fetch_redirect_error is available by default. "error" rejects before
   // contacting Resend. "manual" prevents redirect-following and the
   // existing 2xx-only success gate rejects every redirect response.
   method:"POST",redirect:"manual",signal:AbortSignal.timeout(12000),
    headers:{"authorization":"Bearer "+env.RESEND_API_KEY,
      "content-type":"application/json",
      "idempotency-key":"edusentia-platform-email-"+j.id},
    body:JSON.stringify({from:env.EMAIL_FROM,to:[message.to],
      reply_to:BUSINESS,subject:message.subject,text:message.text})
   });
   ok=response.status>=200&&response.status<300;
   errorCode=ok?"":"provider_http_"+response.status;
  }catch{errorCode="provider_transport_uncertain";}
  // Timed-out sends may have been accepted. Reuse exactly the same provider
  // idempotency key; never repeat a payment or licence operation.
  const done=await sql`select platform.finish_system_email_job(
    ${j.id}::uuid,${workerId}::uuid,${ok},${errorCode}) finished`;
  if((done[0] as any)?.finished!==true)
    throw Error("PLATFORM_EMAIL_JOB_LOCK_CHANGED");
  if(ok)accepted++;else failed++;
 }
 const result={disabled:false,accepted,failed,claimed:jobs.length};
 // No recipients, school names, payloads or provider bodies in logs.
 console.log(JSON.stringify({service:"platform-email-dispatch",...result}));
 return result;
}