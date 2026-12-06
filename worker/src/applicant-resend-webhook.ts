// Signed, replay-protected Resend events. Unreachable unless the dedicated
// applicant outbox feature is independently enabled and the signing secret
// has been installed as an encrypted Cloudflare Secret.
import type { Env } from "./types";
import { applicantOutboxEnabled, applicantOutboxInstalled } from "./applicant-outbox";
import { db } from "./db";

const EVENT_TYPES=new Set(["email.bounced","email.complained","email.suppressed","email.failed"]);
const MAX_BODY=64*1024;
const MAX_CLOCK_SKEW_SECONDS=300;

function exactBuffer(bytes:Uint8Array):ArrayBuffer{
  // WebCrypto in Workers expects an ArrayBuffer, not the wider
  // ArrayBufferLike (which can include SharedArrayBuffer).
  const buffer=new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}
function decodeBase64(value:string):Uint8Array|null{
  try{
    const decoded=atob(value);
    return Uint8Array.from(decoded,c=>c.charCodeAt(0));
  }catch{return null;}
}

// No JSON re-serialization: HMAC covers the original UTF-8 payload bytes.
// Svix signs: message-id + "." + timestamp + "." + raw-payload. Verify
// all advertised v1 signatures to support provider key rotation safely.
export async function verifyResendSignature(
  headers:Headers,rawBody:string,secret:string,nowMs=Date.now()
):Promise<boolean>{
  if(!/^whsec_[A-Za-z0-9+/_=-]{24,}$/.test(secret))return false;
  const id=headers.get("svix-id")||"",
    ts=headers.get("svix-timestamp")||"",
    signatures=headers.get("svix-signature")||"";
  if(!/^[a-zA-Z0-9_.-]{1,180}$/.test(id)||!/^[0-9]{10}$/.test(ts))
    return false;
  if(rawBody.length===0||new TextEncoder().encode(rawBody).length>MAX_BODY)return false;
  if(Math.abs(nowMs/1000-Number(ts))>MAX_CLOCK_SKEW_SECONDS)return false;
  const keyBytes=decodeBase64(secret.slice(6));
  if(!keyBytes||keyBytes.length<24)return false;
  const content=new TextEncoder().encode(`${id}.${ts}.${rawBody}`);
  const key=await crypto.subtle.importKey("raw",exactBuffer(keyBytes),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
  for(const part of signatures.trim().split(/\s+/).slice(0,8)){
    if(!part.startsWith("v1,"))continue;
    const signature=decodeBase64(part.slice(3));
    if(!signature||signature.length!==32)continue;
    if(await crypto.subtle.verify("HMAC",key,exactBuffer(signature),exactBuffer(content)))return true;
  }
  return false;
}

export async function handleApplicantResendWebhook(
  request:Request,env:Env
):Promise<Response>{
  if(!applicantOutboxEnabled(env)||!env.RESEND_WEBHOOK_SECRET)
    return new Response(null,{status:503});
  if(request.method!=="POST")return new Response(null,{status:405});
  const raw=await request.text();
  if(new TextEncoder().encode(raw).length>MAX_BODY)
    return new Response(null,{status:413});
  if(!await verifyResendSignature(request.headers,raw,env.RESEND_WEBHOOK_SECRET))
    return new Response(null,{status:401});

  let body:any;
  try{body=JSON.parse(raw);}catch{return new Response(null,{status:400});}
  const kind=String(body?.type||"");
  if(!EVENT_TYPES.has(kind))return new Response(null,{status:204});
  const providerId=String(body?.data?.email_id||"");
  const eventId=String(request.headers.get("svix-id")||"");
  if(providerId.length<1||providerId.length>160)
    return new Response(null,{status:400});
  const sql=db(env);
  if(!await applicantOutboxInstalled(sql))
    return new Response(null,{status:503});
  // Single statement: a replayed svix-id inserts nothing, and therefore
  // cannot cause a second state change. No recipient or body is stored.
  await sql`with event as (
    insert into platform.applicant_verification_webhook_events
      (event_id,provider_email_id,event_type)
    values (${eventId},${providerId},${kind})
    on conflict do nothing
    returning event_id
  ), affected as (
    update platform.applicant_verification_deliveries d
       set status=case when ${kind}='email.failed' then 'failed' else 'suppressed' end,
           terminal_code=${kind},updated_at=now(),lease_until=null,lease_token=null
      from event
     where d.provider_email_id=${providerId}
       and d.status in ('accepted','queued','retry','sending')
    returning d.id,d.registration_id
  ), suppressed_accounts as (
    update platform.registration_applicant_accounts a
       set email_suppressed_at=now(),email_suppression_reason=${kind},updated_at=now()
      from affected
     where ${kind}<>'email.failed'
       and a.registration_id=affected.registration_id
       and a.verification_delivery_id=affected.id
       and a.verified_at is null
    returning a.registration_id
  )
  select (select count(*) from event) as recorded,
    (select count(*) from suppressed_accounts) as suppressed`;
  return new Response(null,{status:204});
}
