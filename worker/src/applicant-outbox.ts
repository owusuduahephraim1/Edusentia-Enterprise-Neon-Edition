// Verified applicant email outbox. This is inactive unless the separate
// APPLICANT_VERIFICATION_OUTBOX_ENABLED server flag is explicitly enabled.
// A Master-only owner migration, QA certification and protected release are
// required FIRST. Never automatically enable it from applicant-login config.
import type { Env } from "./types";
import { deriveApplicantDeliveryToken,applicantDeliveryIdempotencyKey,
  classifyApplicantProviderOutcome,nextApplicantDeliveryRetry } from "./applicant-delivery-policy";
import { sha256Hex } from "./crypto";

const MAX_BATCH=5;
const DELIVERY_LEASE_SECONDS=30;
type LinkBuilder=(token:string)=>string;
type Claim={id:string;registration_id:string;attempts:number;created_at:string;lease_token:string};

export function applicantOutboxEnabled(env:Env):boolean{
  return env.APPLICANT_VERIFICATION_OUTBOX_ENABLED==="true";
}

export async function applicantOutboxInstalled(sql:any):Promise<boolean>{
  const rows=await sql`select
    to_regclass('platform.applicant_verification_deliveries') is not null as delivery_table,
    exists(select 1 from app.schema_migrations
      where version='0025n_applicant_verification_outbox') as migration_recorded,
    to_regclass('platform.applicant_verification_webhook_events') is not null as webhook_table,
    exists(select 1 from information_schema.columns
      where table_schema='platform' and table_name='registration_applicant_accounts'
        and column_name='verification_delivery_id') as account_link`;
  const r=rows[0] as any;
  return r?.delivery_table===true&&r?.webhook_table===true&&r?.migration_recorded===true&&r?.account_link===true;
}

export async function deliveryVerificationDigest(env:Env,registrationId:string,deliveryId:string){
  const token=await deriveApplicantDeliveryToken(registrationId,deliveryId,env.SESSION_PEPPER);
  const digest=await sha256Hex(`edusentia:applicant-verify:v1:${token}:${env.SESSION_PEPPER}`);
  return {token,digest};
}

// One SQL command and one row lock: prevents duplicate human resend claims,
// never rotates a token while the previous provider request is in flight.
// A queued or retry delivery is intentionally reused (generic 202 to caller),
// preserving its original idempotency identity rather than changing the token.
export async function enqueueApplicantResend(
  env:Env,sql:any,email:string,registrationId:string,deliveryId:string,digest:string
):Promise<boolean>{
  // Recover an abandoned, expired delivery before attempting any new token.
  // A current unexpired sender lease is never cancelled by a public caller.
  await sql`update platform.applicant_verification_deliveries
    set status='expired',lease_until=null,lease_token=null,updated_at=now()
    where registration_id=${registrationId}::uuid
      and status in ('queued','retry','sending')
      and created_at<now()-interval '30 minutes'
      and (status<>'sending' or lease_until<now())`;
  const rows=await sql`
    with eligible as (
      select a.registration_id
        from platform.registration_applicant_accounts a
        join platform.school_registrations r on r.id=a.registration_id
       where a.email_normalized=${email} and a.registration_id=${registrationId}::uuid
         and a.verified_at is null
         and a.password_hash is null and a.email_suppressed_at is null and r.status='pending'
         and (a.verification_send_count<5
           or a.verification_sent_at<now()-interval '24 hours')
         and (a.verification_sent_at is null
           or a.verification_sent_at<now()-interval '90 seconds')
         and not exists (
           select 1 from platform.applicant_verification_deliveries d
           where d.registration_id=a.registration_id
             and d.status in ('queued','retry','sending')
         )
       order by a.created_at desc limit 1
       for update of a skip locked
    ), inserted as (
      insert into platform.applicant_verification_deliveries(id,registration_id)
      select ${deliveryId}::uuid,registration_id from eligible
      on conflict do nothing
      returning id,registration_id
    ), updated as (
      update platform.registration_applicant_accounts a
         set verification_token_hash=${digest},
             verification_expires_at=now()+interval '30 minutes',
             verification_sent_at=now(),
             verification_send_count=case when verification_sent_at is null
               or verification_sent_at<now()-interval '24 hours'
               then 1 else verification_send_count+1 end,
             verification_delivery_id=inserted.id,updated_at=now()
        from inserted
       where a.registration_id=inserted.registration_id
       returning a.registration_id
    )
    select registration_id from updated`;
  return rows.length>0;
}

async function claimById(sql:any,id:string):Promise<Claim|null>{
  const leaseToken=crypto.randomUUID();
  const rows=await sql`
    with candidate as (
      select d.id from platform.applicant_verification_deliveries d
      join platform.registration_applicant_accounts a on
        a.registration_id=d.registration_id and a.verification_delivery_id=d.id
      join platform.school_registrations r on r.id=d.registration_id
      where d.id=${id}::uuid and a.verified_at is null
        and a.password_hash is null and a.email_suppressed_at is null and r.status='pending'
        and a.verification_expires_at>now()+interval '15 seconds'
        and d.attempts<5
        and ( (d.status in ('queued','retry') and d.next_attempt_at<=now())
           or (d.status='sending' and d.lease_until<now()) )
      for update of d skip locked limit 1
    )
    update platform.applicant_verification_deliveries d
       set status='sending',attempts=d.attempts+1,
           lease_until=now()+interval '30 seconds',
           lease_token=${leaseToken}::uuid,updated_at=now()
      from candidate c where d.id=c.id
      returning d.id,d.registration_id,d.attempts,d.created_at,d.lease_token`;
  return rows[0] as Claim||null;
}

async function finalize(sql:any,claim:Claim,status:string,delayMs:number,
  providerId:string|null=null,terminalCode:string|null=null){
  // Guard on the exact lease token. If another worker recovered an expired
  // claim, its new lease cannot be overwritten by the older attempt.
  const rows=await sql`update platform.applicant_verification_deliveries
    set status=${status},lease_until=null,lease_token=null,
        next_attempt_at=now()+(${delayMs}::bigint*interval '1 millisecond'),
        provider_email_id=coalesce(${providerId},provider_email_id),
        accepted_at=case when ${status}='accepted' then now() else accepted_at end,
        terminal_code=${terminalCode},updated_at=now()
    where id=${claim.id}::uuid and status='sending'
      and lease_token=${claim.lease_token}::uuid
    returning id`;
  return rows.length===1;
}

// Resend may deliver a terminal webhook before the API's 201 response is
// persisted. Reconcile that authenticated early event once the provider
// message ID is known, rather than allowing a bounced address to be resent.
async function reconcileEarlyProviderEvent(sql:any,claim:Claim,providerId:string){
  await sql`with prior_event as (
    select event_type from platform.applicant_verification_webhook_events
    where provider_email_id=${providerId}
      and event_type in ('email.bounced','email.complained','email.suppressed','email.failed')
    order by received_at desc limit 1
  ), affected as (
    update platform.applicant_verification_deliveries d
       set status=case when e.event_type='email.failed' then 'failed' else 'suppressed' end,
           terminal_code=e.event_type,updated_at=now()
      from prior_event e
     where d.id=${claim.id}::uuid and d.provider_email_id=${providerId}
       and d.status='accepted'
    returning d.id,d.registration_id,d.terminal_code
  ), suppressed_accounts as (
    update platform.registration_applicant_accounts a
       set email_suppressed_at=now(),email_suppression_reason=affected.terminal_code,
           updated_at=now()
      from affected
     where affected.terminal_code<>'email.failed'
       and a.registration_id=affected.registration_id
       and a.verification_delivery_id=affected.id
       and a.verified_at is null
    returning a.registration_id
  ) select (select count(*) from suppressed_accounts) as suppressed`;
}

export async function attemptApplicantDelivery(
  env:Env,sql:any,deliveryId:string,makeLink:LinkBuilder
):Promise<"accepted"|"retry"|"terminal"|"skipped">{
  if(!applicantOutboxEnabled(env))return "skipped";
  const claim=await claimById(sql,deliveryId);
  if(!claim)return "skipped";
  const retry=(outcome:"ambiguous"|"retry")=>{
    const next=nextApplicantDeliveryRetry(Number(claim.attempts),
      new Date(claim.created_at).getTime(),Date.now());
    return next.retry?{status:"retry",delayMs:next.delayMs,outcome:"retry" as const}:
      {status:"failed",delayMs:0,outcome:"terminal" as const};
  };
  try{
    const rows=await sql`select a.email_normalized,r.school_name
      from platform.registration_applicant_accounts a
      join platform.school_registrations r on r.id=a.registration_id
      where a.registration_id=${claim.registration_id}::uuid
        and a.verification_delivery_id=${claim.id}::uuid
        and a.verified_at is null and a.password_hash is null
        and r.status='pending' and a.verification_expires_at>now()`;
    if(!rows[0]){
      await finalize(sql,claim,"cancelled",0);
      return "skipped";
    }
    const row=rows[0] as any;
    let url:string;
    try{
      const token=await deriveApplicantDeliveryToken(claim.registration_id,claim.id,env.SESSION_PEPPER);
      url=makeLink(token);
    }catch{
      await finalize(sql,claim,"failed",0,null,"invalid_link_configuration");
      return "terminal";
    }
    if(!env.RESEND_API_KEY||!env.EMAIL_FROM){
      await finalize(sql,claim,"failed",0,null,"provider_unconfigured");
      return "terminal";
    }
    const message={
      from:env.EMAIL_FROM,to:[String(row.email_normalized)],
      subject:"Verify your Edusentia school application",
      text:`A school application was submitted for ${String(row.school_name)}.\n\nTo verify this email and create your password, open this single-use link within 30 minutes:\n${url}\n\nIf you did not register, you can ignore this message. This link does not activate a school licence.`
    };
    let status:number|null=null;
    let providerId:string|null=null;
    try{
      const response=await fetch("https://api.resend.com/emails",{
        method:"POST",
        headers:{"authorization":`Bearer ${env.RESEND_API_KEY}`,
          "content-type":"application/json",
          "idempotency-key":applicantDeliveryIdempotencyKey(claim.id)},
        body:JSON.stringify(message),signal:AbortSignal.timeout(10000)
      });
      status=response.status;
      if(response.ok){
        // A 2xx with no validated provider ID remains ambiguous. It may have
        // been accepted, so retry with the exact same key and message body.
        const payload:any=await response.json().catch(()=>null);
        providerId=typeof payload?.id==="string"&&payload.id.length<160?payload.id:null;
        if(!providerId)status=null;
      }
    }catch{status=null;}
    const outcome=classifyApplicantProviderOutcome(status);
    if(outcome==="accepted"){
      const persisted=await finalize(sql,claim,"accepted",0,providerId);
      if(persisted&&providerId){
        // A replay/late webhook is safe: unique event IDs remain immutable.
        await reconcileEarlyProviderEvent(sql,claim,providerId).catch(()=>{
          console.warn(JSON.stringify({event:"applicant.delivery_webhook_reconcile_pending"}));
        });
      }
      return "accepted";
    }
    if(outcome==="terminal"){
      await finalize(sql,claim,"failed",0,null,"provider_rejected");
      return "terminal";
    }
    const next=retry(outcome);
    await finalize(sql,claim,next.status,next.delayMs,null,
      next.status==="failed"?"delivery_attempt_limit":null);
    return next.outcome;
  }catch{
    // Database write failures and missing link configuration must not cause
    // token or email addresses to be written to logs.
    const next=retry("ambiguous");
    await finalize(sql,claim,next.status,next.delayMs,null,
      next.status==="failed"?"delivery_attempt_limit":null).catch(()=>{});
    return next.outcome;
  }
}

// Scheduler only claims due rows. Concurrency is serialized in claimById;
// no new token is generated and no unverified school is provisioned.
export async function dispatchDueApplicantDeliveries(env:Env,sql:any,makeLink:LinkBuilder){
  if(!applicantOutboxEnabled(env))return {enabled:false,processed:0};
  if(!await applicantOutboxInstalled(sql))
    throw new Error("Applicant outbox schema is not installed; dispatch disabled");
  // Bounded expiry cleanup also prevents permanently stuck queued rows from
  // blocking a fresh, CAPTCHA-approved resend after token expiration.
  await sql`with old as (
    select id from platform.applicant_verification_deliveries
    where status in ('queued','retry','sending')
      and created_at<now()-interval '30 minutes'
      and (status<>'sending' or lease_until<now())
    order by created_at limit 100
    for update skip locked
  )
  update platform.applicant_verification_deliveries d
    set status='expired',lease_until=null,lease_token=null,updated_at=now()
    from old where d.id=old.id`;
  const due=await sql`select id
    from platform.applicant_verification_deliveries
    where attempts<5
      and ((status in ('queued','retry') and next_attempt_at<=now())
        or (status='sending' and lease_until<now()))
    order by next_attempt_at,created_at limit ${MAX_BATCH}`;
  let accepted=0,retry=0,terminal=0;
  for(const d of due as any[]){
    const status=await attemptApplicantDelivery(env,sql,String(d.id),makeLink);
    if(status==="accepted")accepted++;
    if(status==="retry")retry++;
    if(status==="terminal")terminal++;
  }
  return {enabled:true,processed:accepted+retry+terminal,accepted,retry,terminal};
}
