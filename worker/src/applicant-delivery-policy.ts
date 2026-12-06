// Pure, inactive building blocks for a future durable applicant verification
// outbox. No network access, DB writes or feature-flag changes occur here.
// Do NOT wire into production until the owner-reviewed schema and webhook
// verification are installed and the protected Worker release is approved.
import { sha256Hex } from "./crypto";

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const APPLICANT_DELIVERY_MAX_ATTEMPTS=5;
export const APPLICANT_DELIVERY_MAX_AGE_MS=25*60*1000;
export const APPLICANT_VERIFICATION_TTL_MS=30*60*1000;

function validUuid(value:string){return UUID.test(String(value));}

// Both IDs are stored in the master outbox; the pepper never is. A future
// dispatcher must use this same token and idempotency key for EVERY attempt
// against the same outbox row, including ambiguous timeouts.
export async function deriveApplicantDeliveryToken(
  registrationId:string,deliveryId:string,pepper:string
):Promise<string>{
  if(!validUuid(registrationId)||!validUuid(deliveryId)||String(pepper).length<32)
    throw new Error("Applicant delivery token cannot be derived");
  return sha256Hex(`edusentia:applicant-outbox-token:v1:${registrationId.toLowerCase()}:${deliveryId.toLowerCase()}:${pepper}`);
}

export function applicantDeliveryIdempotencyKey(deliveryId:string):string{
  if(!validUuid(deliveryId))throw new Error("Invalid applicant outbox delivery id");
  return `edusentia-applicant-verification-v1-${deliveryId.toLowerCase()}`;
}

export type DeliveryOutcome="accepted"|"retry"|"terminal"|"ambiguous";
export function classifyApplicantProviderOutcome(
  status:number|null,providerCode=""
):DeliveryOutcome{
  // A network timeout, interrupted request, or dropped provider response
  // might still have been accepted. Replay only with the original key/body.
  if(status===null)return "ambiguous";
  if(!Number.isInteger(status)||status<100||status>599)return "terminal";
  if(status>=200&&status<300)return "accepted";
  if(status===408||status===425||status===429||status>=500)return "retry";
  // Suppressed, bounced, invalid sender, unauthorized key, payload or an
  // idempotency-key conflict must never be retried blindly.
  if(/suppressed|bounce|complain|blocked/i.test(providerCode))return "terminal";
  return "terminal";
}

export type RetryDecision={retry:boolean;delayMs:number;reason:"retry"|"exhausted"|"expired"|"invalid"};
export function nextApplicantDeliveryRetry(
  attempts:number,createdAtMs:number,nowMs:number
):RetryDecision{
  if(!Number.isInteger(attempts)||attempts<1||
      !Number.isFinite(createdAtMs)||!Number.isFinite(nowMs)||nowMs<createdAtMs)
    return {retry:false,delayMs:0,reason:"invalid"};
  if(attempts>=APPLICANT_DELIVERY_MAX_ATTEMPTS)
    return {retry:false,delayMs:0,reason:"exhausted"};
  // No automatic resend close to the single-use token's 30m expiration.
  const age=nowMs-createdAtMs;
  const delay=Math.min(90_000*2**(attempts-1),8*60*1000);
  if(age+delay>APPLICANT_DELIVERY_MAX_AGE_MS)
    return {retry:false,delayMs:0,reason:"expired"};
  return {retry:true,delayMs:delay,reason:"retry"};
}

// An accepted message is NEVER automatically reissued under a new delivery
// ID. Human-requested resend follows the existing CAPTCHA/cooldown limits.
export function mayDispatchApplicantDelivery(status:string):boolean{
  return status==="queued"||status==="retry";
}
