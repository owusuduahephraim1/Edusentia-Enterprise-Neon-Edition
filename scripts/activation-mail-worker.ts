import type {Env} from "./types";
import {sha256Hex} from "./crypto";
const utf=new TextEncoder(),business="info@edusentia.com";
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const compact=(s:unknown)=>String(s??"").replace(/[<>\x00-\x1f\x7f]/g," ").trim().slice(0,150);
const hex=(buf:Uint8Array)=>Array.from(buf,b=>b.toString(16).padStart(2,"0")).join("");
async function key(env:Env,hash:string){
 if(!env.SESSION_PEPPER||!/^[0-9a-f]{64}$/.test(hash))throw Error("Activation key unavailable");
 const seed=await crypto.subtle.importKey("raw",utf.encode(env.SESSION_PEPPER),"HKDF",false,["deriveKey"]);
 return crypto.subtle.deriveKey({name:"HKDF",salt:utf.encode(hash),info:utf.encode("edusentia/activation-mail/v1"),hash:"SHA-256"},
   seed,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
}
export async function sealActivation(env:Env,code:string,hash:string,order:string){
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const sealed=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:utf.encode(order.toLowerCase())},await key(env,hash),utf.encode(code));
 return hex(iv)+hex(new Uint8Array(sealed));
}
async function message(env:Env,j:any){
 if(!/^[a-f0-9]{102}$/.test(j.envelope)||!uuid.test(j.orderId)||!/^\S+@\S+\.\S+$/.test(j.recipient)||/[<>,;\s]/.test(j.recipient))throw Error("Invalid delivery");
 const bytes=Uint8Array.from((j.envelope as string).match(/../g)!,b=>parseInt(b,16));
 const clear=await crypto.subtle.decrypt({name:"AES-GCM",iv:bytes.slice(0,12),additionalData:utf.encode(j.orderId)},await key(env,j.hash),bytes.slice(12));
 const code=new TextDecoder().decode(clear);
 if(!/^EDU(-[A-HJ-NP-Z2-9]{4}){4}$/.test(code)||await sha256Hex("edusentia:licence-authorization:v1:"+code+":"+env.SESSION_PEPPER)!==j.hash)throw Error("Code mismatch");
 const stamp=(s:string)=>new Date(s).toISOString().slice(0,16).replace("T"," ")+" GMT";
 const school=compact(j.school),plan=compact(j.plan).replaceAll("_"," "),period=compact(j.period);
 const lines=["Dear School Administrator,","","Your payment has been verified and the Super Administrator has issued your one-time activation code.",
  "","School: "+school,"School code: "+compact(j.schoolCode),"Plan: "+plan,"Academic period: "+period,
  "Coverage starts: "+stamp(j.starts),"Code expires: "+stamp(j.expires),"","Activation code: "+code,"",
  "Sign in at https://app.edusentia.com/ and enter this code in the licence activation screen. Use it only once, after coverage begins and before the code expires.",
  "Keep this code private. If you did not request it, contact "+business+".","","Edusentia Enterprise","Developed by Nana K IT Solutions Consult."];
 const esc=(s:string)=>s.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
 return {from:"Edusentia Enterprise <"+business+">",to:[j.recipient],reply_to:business,
 subject:"Your Edusentia Enterprise activation code",text:lines.join("\n"),
 html:'<div style="max-width:560px;margin:auto;font:16px/1.55 Arial,sans-serif;color:#173457"><h2 style="background:#103669;color:#fff;padding:18px">Edusentia Enterprise</h2>'+
 lines.map(line=>line.startsWith("Activation code:")?'<p style="background:#edf6ff;padding:16px;font-weight:bold">'+esc(line)+'</p>':esc(line)+"<br>").join("")+
 '<p><a style="background:#064ea5;color:white;padding:12px 18px;border-radius:8px" href="https://app.edusentia.com/">Open Edusentia</a></p></div>'};
}
// Never log or return the provider response, plaintext, ciphertext or address.
export async function dispatchActivation(env:Env,sql:any,order:string|null=null,provider:typeof fetch=fetch){
 if(env.PLATFORM_EMAIL_NOTIFICATIONS_ENABLED!=="true"||!env.RESEND_API_KEY||env.PAYSTACK_MODE!=="live")return;
 for(let i=0;i<(order?1:4);i++){
  const claim=crypto.randomUUID();
  const [row]=await sql`select platform.activation_mail_claim(${claim}::uuid,${order}::uuid) job`;
  const job=row?.job;if(!job)return;
  let event="retry",id:string|null=null;
  const headers={authorization:"Bearer "+env.RESEND_API_KEY};
  const options={redirect:"manual" as const,signal:AbortSignal.timeout(8000)};
  try{
   if(job.provider){
    if(!uuid.test(job.provider))throw Error("Invalid provider identifier");
    const res=await provider("https://api.resend.com/emails/"+job.provider,{...options,headers});
    if(res.ok){
     const state=await res.json() as any;
     event=state.id===job.provider&&["delivered","bounced","complained","suppressed","failed","opened","clicked"].includes(state.last_event)
       ?(["opened","clicked"].includes(state.last_event)?"delivered":state.last_event):"checking";
    }else event=[401,403,404].includes(res.status)?"status_unavailable":"checking";
   }else{
    event="integrity_error";
    const body=JSON.stringify(await message(env,job));
    event="retry";
    const res=await provider("https://api.resend.com/emails",{...options,method:"POST",headers:{...headers,
      "content-type":"application/json","idempotency-key":"edusentia-activation-"+job.id},body});
    if(res.ok){
      const data=await res.json() as any;
      if(uuid.test(data?.id)){id=data.id;event="accepted";}
    }else if(res.status<500&&![408,409,425,429].includes(res.status))event="provider_rejected";
   }
  }catch{if(job.provider)event="checking";}
  await sql`select platform.activation_mail_finish(${job.id}::uuid,${claim}::uuid,${event},${id}::uuid)`;
  if(event==="retry"||event==="provider_rejected")return;
 }
}
export async function attemptActivation(env:Env,sql:any,order:string){
 try{await dispatchActivation(env,sql,order);}catch{/* Durable job remains available for the scheduler. */}
}
