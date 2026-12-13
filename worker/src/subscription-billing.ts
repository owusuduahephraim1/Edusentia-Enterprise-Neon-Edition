// School subscription checkout, master control plane only.
// Never unlock a school licence from browser callbacks or payment notifications.
import type { Env, SessionContext, PlatformSessionContext } from "./types";
import { json, error, readJson, isAllowedAppOrigin } from "./http";
import { sha256Hex } from "./crypto";
import { decryptTotpSecret, verifyTotp } from "./mfa";
import { reconcileBillingLedger } from "./billing-reconciliation";

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REF=/^EDS-[0-9a-f-]{36}$/i;
const PERIODS=new Set(["academic_term","academic_year"]);
const PLANS=new Set(["starter","professional","enterprise"]);
// Only the exact, already-verified FEC tenant is eligible in the Frihands
// pilot. Do not derive this identity from an untrusted school code in a URL.
const FEC_PILOT_SCOPE="fec-starter-term-ghs2-v1";
const FEC_PILOT_TENANT="58778ba5-2de6-4c03-83ac-53eff96e2f8a";
const FEC_PILOT_CODE="FEC-000004";
const FEC_PILOT_PUBLIC_CODE="FEC26";
const FEC_PILOT_ORDER_KEY="00000000-0000-4000-8000-000000000028";
const fail=(message:string,code="billing_validation_error",status=422)=>Object.assign(new Error(message),{code,status});
const clean=(value:unknown,max=300)=>String(value??"").trim().slice(0,max);
// All collection modes fail closed. Live payment acceptance additionally needs
// an explicit approval flag, independent of the checkout feature flag.
const isReady=(env:Env)=>{
  const mode=String(env.PAYSTACK_MODE||"disabled");
  const key=String(env.PAYSTACK_SECRET_KEY||"");
  const signatureMode=String(env.PAYSTACK_WEBHOOK_SIGNING_MODE||"disabled");
  // Legacy Paystack webhooks use the existing API secret to authenticate the
  // X-Paystack-Signature HMAC-SHA512 header. Modern webhooks additionally
  // require the distinct whsec_ signing secret. Neither mode bypasses checkout
  // gating, a test/live-specific key or explicit live-payment approval.
  const signingReady=signatureMode==="legacy"||
    (signatureMode==="modern"&&/^whsec_[A-Za-z0-9_-]{8,}$/.test(String(env.PAYSTACK_WEBHOOK_SECRET||"")));
  const now=Date.now();
  const testExpiry=Date.parse(String(env.PAYSTACK_QA_TEST_CHECKOUT_EXPIRES_AT||""));
  // QA checkout auto-closes after its short protected rollout window even if
  // the owner forgets to redeploy the disabled Worker. Never permit open-ended
  // test checkout in any environment.
  const testWindow=Number.isFinite(testExpiry)&&testExpiry>now&&testExpiry<=now+48*60*60*1000;
  // A LIVE payment pilot is never an unbounded commercial launch. It
  // self-closes within 24 hours, even if no one manually revokes a flag.
  const livePilotExpiry=Date.parse(String(env.PAYSTACK_LIVE_PILOT_EXPIRES_AT||""));
  const livePilotWindow=Number.isFinite(livePilotExpiry)&&
    livePilotExpiry>now&&livePilotExpiry<=now+24*60*60*1000&&
    (env.PAYSTACK_LIVE_PILOT_SCOPE==="nis-enterprise-term-ghs2-v1"||
      env.PAYSTACK_LIVE_PILOT_SCOPE===FEC_PILOT_SCOPE);
  // Commercial checkout requires a separately deployed release decision.
  // The protected single-school run expires and cannot double as public approval.
  const commercial=env.PAYSTACK_LIVE_PILOT_SCOPE==="disabled"&&(
    (env.PAYSTACK_COMMERCIAL_RELEASE==="single-school-ghs-v1"&&
      /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(env.PAYSTACK_COMMERCIAL_TENANT||"")&&
      livePilotExpiry>now&&livePilotExpiry<=now+24*60*60*1000)||
    (env.PAYSTACK_COMMERCIAL_RELEASE==="public-ghs-v1"&&
      env.PAYSTACK_COMMERCIAL_PILOT_ACCEPTED==="true"&&!env.PAYSTACK_COMMERCIAL_TENANT&&!env.PAYSTACK_LIVE_PILOT_EXPIRES_AT&&
      /^[a-f0-9]{64}$/i.test(String(env.PAYSTACK_COMMERCIAL_PRICE_SHA256||"")))
  );
  const modeReady=(mode==="test"&&key.startsWith("sk_test_")&&testWindow)||
    (mode==="live"&&key.startsWith("sk_live_")&&env.PAYSTACK_LIVE_APPROVED==="true"&&livePilotWindow&&!env.PAYSTACK_COMMERCIAL_RELEASE)||
    (mode==="live"&&key.startsWith("sk_live_")&&env.PAYSTACK_LIVE_APPROVED==="true"&&commercial);
  return env.BILLING_CHECKOUT_ENABLED==="true"&&signingReady&&modeReady;
};

function paymentCallbackUrl(env:Env,request:Request){
  // Redirect destinations must be exact approved application origins, never
  // user-supplied URLs or Paystack metadata.
  const origin=String(request.headers.get("origin")||"");
  if(!isAllowedAppOrigin(env,origin))throw fail("Unrecognized checkout origin","origin_denied",403);
  const legacy=origin===String(env.APP_ORIGIN||"").trim();
  const base=legacy?String(env.APP_BASE_PATH||"").trim().replace(/\/+$/,""):"";
  if(base && (!base.startsWith("/")||base.includes("..")||base.includes("?")||base.includes("#")||base.startsWith("//")))
    throw fail("Payment callback configuration is invalid","billing_not_configured",503);
  return origin+base+"/payment-return.html";
}


function emailFor(ctx:SessionContext,env:Env){
  const email=clean(ctx.email,254).toLowerCase();
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw fail("Your administrator email address must be valid before checkout","invalid_checkout_email",422);
  // The isolated QA identity intentionally uses .test (RFC 2606), which
  // Paystack rejects during transaction initialization. Substitute only a
  // known synthetic *payment contact*, never the account/login identity.
  // No production domain or other school can enter this special case.
  if(env.PAYSTACK_MODE==="test"&&
    env.APP_ORIGIN==="https://edusentia-library-staging.pages.dev"&&
    ctx.tenantId==="10000000-0000-4000-8000-000000000001"&&
    email==="qa.admin@example.test"){
    const contact=clean(env.PAYSTACK_QA_TEST_CONTACT_EMAIL,254).toLowerCase();
    if(!/^edusentia-test\+[a-z0-9_-]{2,40}@example\.com$/.test(contact))
      throw fail("The synthetic QA payment contact has not been configured","billing_not_configured",503);
    return contact;
  }
  // Reserved testing domains may authenticate a QA user, but they cannot be
  // sent to a real payment provider as a billable customer identity.
  if(/\.(?:test|invalid|example)$/i.test(email.split("@")[1]||""))
    throw fail("Please set a valid billing email address before checkout","invalid_checkout_email",422);
  return email;
}
function requireSchoolMfa(ctx:SessionContext){if(ctx.role!=="system_admin")throw fail("Only the School System Administrator can purchase plans","forbidden",403);if(ctx.assuranceLevel<2)throw fail("Verify MFA before creating or verifying a payment","mfa_required",403);}

async function paystack(env:Env,path:string,options?:RequestInit){
  if(!env.PAYSTACK_SECRET_KEY)throw fail("Payment provider is not configured","billing_not_configured",503);
  const operation=path==="/transaction/initialize"?"initialize":path.startsWith("/transaction/verify/")?"verify":"other";
  let result:Response;
  try{
    // Paystack documents Cloudflare API filtering without an explicit User-Agent.
    result=await fetch("https://api.paystack.co"+path,{
      ...options,
      headers:{
        authorization:"Bearer "+env.PAYSTACK_SECRET_KEY,
        accept:"application/json",
        "user-agent":"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        ...(options?.body?{"content-type":"application/json"}:{})
      },
      // This Worker uses compatibility_date 2026-09-20. "error" needs a
      // newer opt-in flag; "manual" returns redirects without following them.
      redirect:"manual"
    });
  }catch{
    // Lost outbound responses are ambiguous. Never retry a checkout
    // automatically or mark its reference as terminally failed.
    console.warn(JSON.stringify({event:"paystack_transport_failure",operation}));
    throw fail("Paystack could not be reached. The checkout request was preserved for verification; do not retry until its payment status is checked.","payment_provider_transport_failure",502);
  }
  // Never follow a redirect when sending a Paystack Authorization header.
  // Explicit fail-closed policy matches the intended redirect:"error" behavior
  // without requiring the fetch_redirect_error compatibility flag.
  if(result.status>=300&&result.status<400){
    console.warn(JSON.stringify({event:"paystack_redirect_refused",operation,httpStatus:result.status}));
    throw fail("Payment provider returned an unexpected redirect. No payment was confirmed.","payment_provider_redirect_refused",502);
  }
  const payload:any=await result.json().catch(()=>({}));
  if(!result.ok||payload?.status!==true){
    // Log only the safe HTTP status, never provider response, secret or PII.
    console.warn(JSON.stringify({event:"paystack_api_rejected",operation,httpStatus:result.status}));
    throw fail("Paystack could not initialize or verify this transaction. The request is preserved for verification.","payment_provider_unavailable",502);
  }
  return payload.data;
}
async function confirmPaidOrder(env:Env,sql:any,reference:string){
  if(!REF.test(reference))throw fail("Invalid payment reference");
  const rows=await sql`select id,reference,amount_minor,currency,status from platform.billing_orders
    where reference=${reference} limit 1`;
  const o=rows[0] as any;
  if(!o)throw fail("Payment order was not found","order_not_found",404);
  if(["paid_awaiting_approval","activation_issued","active"].includes(o.status))return o;
  if(!["initiating","pending_payment","failed"].includes(o.status))throw fail("Payment order cannot be verified in its current state","invalid_order_state",409);
  const verification:any=await paystack(env,"/transaction/verify/"+encodeURIComponent(reference));
  // The externally verified transaction must belong to the same Paystack
  // merchant environment as the signed server-side request.
  if(env.PAYSTACK_MODE==="live"&&verification?.domain!=="live")
    throw fail("Provider transaction is not from the approved live environment","payment_domain_mismatch",409);
  if(String(verification?.status)!=="success")return o;
  if(verification.reference!==reference||Number(verification.amount)!==Number(o.amount_minor)||String(verification.currency).toUpperCase()!=="GHS"){
    await sql`insert into platform.billing_events(order_id,event_type,details)
      values(${o.id}::uuid,'payment_mismatch',${JSON.stringify({reference,providerStatus:verification.status})}::jsonb)`;
    throw fail("Verified payment details did not match the authorized order","payment_mismatch",409);
  }
  const updated=await sql`update platform.billing_orders set status='paid_awaiting_approval',
    verified_at=now(),provider_transaction_id=${String(verification.id||"")},
    provider_summary=${JSON.stringify({channel:clean(verification.channel,50),paidAt:clean(verification.paid_at,90)})}::jsonb,
    updated_at=now()
    where id=${o.id}::uuid and status in ('initiating','pending_payment','failed')
    returning id,status,verified_at`;
  if(updated.length){
    await sql`insert into platform.billing_events(order_id,event_type,details)
      values(${o.id}::uuid,'payment_verified',${JSON.stringify({reference,amountMinor:Number(o.amount_minor),currency:"GHS"})}::jsonb)`;
  }
  return (await sql`select id,reference,status,verified_at from platform.billing_orders where id=${o.id}::uuid`)[0];
}

// A previously verified charge may subsequently be refunded or reversed.
// Before Super Admin issues or replaces a paid-code entitlement, re-query the
// provider rather than relying on an old 'paid_awaiting_approval' flag.
async function assertPaidOrderStillSettled(env:Env,sql:any,orderId:string){
  const rows=await sql`select reference,amount_minor,currency,status,verified_at
    from platform.billing_orders where id=${orderId}::uuid limit 1`;
  const order=rows[0] as any;
  if(!order)throw fail("Payment order was not found","order_not_found",404);
  if(!["paid_awaiting_approval","activation_issued"].includes(String(order.status))||!order.verified_at)
    throw fail("Only previously verified paid orders can receive licence codes","order_not_authorizable",409);
  const payment:any=await paystack(env,"/transaction/verify/"+encodeURIComponent(String(order.reference)));
  const matched=String(payment?.reference)===String(order.reference)
    &&Number(payment?.amount)===Number(order.amount_minor)
    &&String(payment?.currency||"").toUpperCase()===String(order.currency);
  if(!matched||(env.PAYSTACK_MODE==="live"&&payment?.domain!=="live")){
    await sql`insert into platform.billing_events(order_id,event_type,details)
      values(${orderId}::uuid,'approval_provider_mismatch',
      ${JSON.stringify({reference:String(order.reference)})}::jsonb)`;
    throw fail("Payment amount or reference no longer matches provider records","payment_mismatch",409);
  }
  if(String(payment.status)!=="success"){
    await sql`insert into platform.billing_events(order_id,event_type,details)
      values(${orderId}::uuid,'approval_provider_status_changed',
      ${JSON.stringify({providerStatus:clean(payment.status,50)})}::jsonb)`;
    throw fail("Payment is not currently settled; investigate any reversal, refund or dispute before issuing a licence code","payment_not_settled",409);
  }
}

// Paystack may send BOTH headers during migration. Use only the explicitly
// configured verification mode: legacy validates the raw-body X-Paystack-
// Signature with the merchant key; modern validates the timestamped
// Paystack-Signature with whsec_. Modern mode NEVER falls back to legacy.
async function verifyHmac(secret:string,message:string,digestHex:string){
  if(!/^[a-f0-9]{128}$/i.test(digestHex))return false;
  const bytes=new Uint8Array(digestHex.match(/../g)!.map(pair=>parseInt(pair,16)));
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-512"},false,["verify"]);
  return crypto.subtle.verify("HMAC",key,bytes,new TextEncoder().encode(message));
}
async function signatureValid(env:Env,body:string,headers:Headers){
  const mode=String(env.PAYSTACK_WEBHOOK_SIGNING_MODE||"disabled");
  if(mode==="legacy"){
    // During Paystack's dual-header migration, validate ONLY the configured
    // deprecated header with the known merchant key. An unconfigured modern
    // signing secret must never block a correctly signed legacy-mode event.
    return Boolean(env.PAYSTACK_SECRET_KEY)&&verifyHmac(
      String(env.PAYSTACK_SECRET_KEY),body,
      String(headers.get("x-paystack-signature")||"").trim()
    );
  }
  if(mode!=="modern")return false;
  const modern=String(headers.get("paystack-signature")||"").trim();
  if(modern){
    if(!/^whsec_[A-Za-z0-9_-]{8,}$/.test(String(env.PAYSTACK_WEBHOOK_SECRET||"")))return false;
    const fields=modern.split(",").map(x=>x.trim()),timestampFields=fields.filter(x=>x.startsWith("t="));
    if(timestampFields.length!==1||!/^[0-9]{10,13}$/.test(timestampFields[0].slice(2)))return false;
    const timestamp=Number(timestampFields[0].slice(2));
    if(!Number.isSafeInteger(timestamp)||Math.abs(Math.floor(Date.now()/1000)-timestamp)>300)return false;
    const signedMessage=String(timestamp)+"."+body;
    const signatures=fields.filter(x=>x.startsWith("v1=")).map(x=>x.slice(3)).slice(0,5);
    for(const entry of signatures){
      const colon=entry.indexOf(":"),keyId=entry.slice(0,colon),sig=entry.slice(colon+1);
      if(colon<0||!/^whk_[A-Za-z0-9_-]{4,100}$/.test(keyId))continue;
      if(await verifyHmac(String(env.PAYSTACK_WEBHOOK_SECRET),signedMessage,sig))return true;
    }
    return false;
  }
  // Modern signing is fail-closed, even if an attacker supplies a valid
  // deprecated signature alongside an absent/invalid modern signature.
  return false;
}

export async function handleBillingWebhook(request:Request,env:Env,sql:any,requestId:string):Promise<Response|null>{
  if(new URL(request.url).pathname!=="/api/billing/paystack/webhook")return null;
  if(request.method!=="POST")return error("method_not_allowed","POST required",405,requestId);
  // Temporary LIVE webhook-origin diagnostic, deliberately separate from
  // merchant activation. This accepts ONLY a timestamped, whsec_-signed
  // provider ping with a short expiry, while every payment switch remains
  // disabled. No database read/write, transaction verification or checkout.
  // A synthetic HMAC does not prove a Paystack-originated delivery; corroborate
  // with Paystack's own event log and the serving Worker's audit log.
  if(env.PAYSTACK_WEBHOOK_DIAGNOSTIC_ENABLED==="true"){
    const expiresAt=Date.parse(String(env.PAYSTACK_WEBHOOK_DIAGNOSTIC_EXPIRES_AT||""));
    const validWindow=Number.isFinite(expiresAt)&&
      expiresAt>Date.now()&&expiresAt<=Date.now()+6*60*60*1000;
    const modeIsDisabled=env.PAYSTACK_MODE==="disabled"&&
      env.BILLING_CHECKOUT_ENABLED!=="true"&&
      env.PAYSTACK_LIVE_APPROVED!=="true";
    const whsecReady=env.PAYSTACK_WEBHOOK_SIGNING_MODE==="modern"&&
      /^whsec_[A-Za-z0-9_-]{8,}$/.test(String(env.PAYSTACK_WEBHOOK_SECRET||""));
    if(!validWindow||!modeIsDisabled||!whsecReady)
      return error("billing_not_configured","Payment provider is not configured",503,requestId);
    if(!/^application\/json(?:\s*;|\s*$)/i.test(String(request.headers.get("content-type")||"")))
      return error("unsupported_media_type","JSON content type required",415,requestId);
    const probeBody=await request.text();
    if(probeBody.length>2048)
      return error("payload_too_large","Webhook ping exceeds safe limit",413,requestId);
    if(!await signatureValid(env,probeBody,request.headers))
      return error("invalid_signature","Webhook authorization failed",403,requestId);
    let probeEvent:any;
    try{probeEvent=JSON.parse(probeBody);}
    catch{return error("invalid_webhook_payload","JSON object required",400,requestId);}
    if(!probeEvent||typeof probeEvent!=="object"||Array.isArray(probeEvent)||
       probeEvent.event!=="ping")
      return error("billing_not_configured","Payment events remain disabled",503,requestId);
    // Safe operational audit marker only. Never log body, credentials or sender.
    console.info(JSON.stringify({event:"paystack_signed_ping_verified",requestId}));
    return json({ok:true,ping:true,checkoutEnabled:false,paymentProcessed:false});
  }
  // Webhooks are allowed when checkout is later paused so already-initialized
  // orders can settle. They are NEVER accepted in a disabled/wrong-key
  // provider environment. A valid HMAC alone cannot override this gate.
  const providerMode=String(env.PAYSTACK_MODE||"disabled");
  const providerKey=String(env.PAYSTACK_SECRET_KEY||"");
  const signingMode=String(env.PAYSTACK_WEBHOOK_SIGNING_MODE||"disabled");
  const modeValid=(providerMode==="test"&&providerKey.startsWith("sk_test_"))||
    (providerMode==="live"&&providerKey.startsWith("sk_live_")&&env.PAYSTACK_LIVE_APPROVED==="true");
  const signingValid=signingMode==="legacy"||
    (signingMode==="modern"&&/^whsec_[A-Za-z0-9_-]{8,}$/.test(String(env.PAYSTACK_WEBHOOK_SECRET||"")));
  if(!modeValid||!signingValid)
    return error("billing_not_configured","Payment provider is not configured",503,requestId);
  const raw=await request.text();
  if(raw.length>100_000)return error("payload_too_large","Webhook is too large",413,requestId);
  if(!await signatureValid(env,raw,request.headers))
    return error("invalid_signature","Webhook authorization failed",403,requestId);
  // Paystack's signature authenticates the raw bytes; it does not guarantee
  // well-formed JSON. Fail closed with a client error rather than a generic
  // Worker exception, and never reach provider verification for bad payloads.
  let event:any;
  try{event=JSON.parse(raw);}
  catch{return error("invalid_webhook_payload","Webhook payload must be valid JSON",400,requestId);}
  if(!event||typeof event!=="object"||Array.isArray(event))
    return error("invalid_webhook_payload","Webhook payload must be a JSON object",400,requestId);
  if(event.event!=="charge.success")return json({ok:true,ignored:true});
  const reference=clean(event?.data?.reference,120);
  if(!REF.test(reference))return json({ok:true,ignored:true});
  // Signature is necessary but not sufficient. Verify amount, currency and
  // final status against Paystack server-side before recording a paid order.
  await confirmPaidOrder(env,sql,reference);
  return json({ok:true});
}

export async function handleSchoolBilling(request:Request,env:Env,sql:any,ctx:SessionContext,requestId:string):Promise<Response|null>{
  const url=new URL(request.url),p=url.pathname,method=request.method;
  if(!p.startsWith("/api/billing/")||p==="/api/billing/paystack/webhook")return null;
  if(ctx.role!=="system_admin")return error("forbidden","School administrator access is required",403,requestId);

  const commercial=env.PAYSTACK_MODE==="live"&&!!env.PAYSTACK_COMMERCIAL_RELEASE;
  const single= commercial&&env.PAYSTACK_COMMERCIAL_RELEASE==="single-school-ghs-v1";
  const allowedSchool=!single||env.PAYSTACK_COMMERCIAL_TENANT===ctx.tenantId;
  const fecPilot=env.PAYSTACK_MODE==="live"&&!commercial&&
    env.PAYSTACK_LIVE_PILOT_SCOPE===FEC_PILOT_SCOPE;
  if(method==="GET"&&p==="/api/billing/catalog"){
    const prices=await sql`select p.plan_code,lp.name as plan_name,p.period_type,p.amount_minor,p.currency,p.enabled
      from platform.billing_prices p join platform.license_plans lp on lp.code=p.plan_code
      where lp.active=true order by lp.sort_order,p.period_type`;
    const currentRows=await sql`select plan_code,tenant_code,public_school_code,
       status,database_state,license_status,requires_paid_activation
       from platform.tenant_control where tenant_id=${ctx.tenantId}::uuid limit 1`;
    const current=currentRows[0] as any;
    const fecAuthorized=fecPilot&&ctx.tenantId===FEC_PILOT_TENANT&&
      current?.tenant_code===FEC_PILOT_CODE&&
      current?.public_school_code===FEC_PILOT_PUBLIC_CODE&&
      current?.plan_code==="starter"&&
      current?.status==="active"&&current?.database_state==="isolated_ready"&&
      current?.requires_paid_activation===true&&
      current?.license_status==="pending_activation";
    const nipeAuthorized=env.PAYSTACK_LIVE_PILOT_SCOPE==="nis-enterprise-term-ghs2-v1"&&
      current?.tenant_code==="NIS-000001";
    const approvedPublicPrices=!commercial||
      env.PAYSTACK_COMMERCIAL_RELEASE!=="public-ghs-v1"||
      await approvedCommercialPrices(env,sql);
    const checkoutReady=isReady(env)&&approvedPublicPrices&&allowedSchool&&(commercial||
      env.PAYSTACK_MODE!=="live"||nipeAuthorized||fecAuthorized);
    if(!approvedPublicPrices){
      for(const quote of prices as any[]){
        quote.enabled=false;
        quote.amount_minor=null;
      }
    }
    // Do not advertise the other five plan/period quotes during one Starter
    // term pilot. The server independently enforces the same selection.
    if(fecPilot){
      for(const quote of prices as any[]){
        if(!fecAuthorized||quote.plan_code!=="starter"||
           quote.period_type!=="academic_term"){
          quote.enabled=false;
          quote.amount_minor=null;
        }
      }
    }
    const addOns=await sql`select code,name,description,amount_minor,currency,enabled,fulfilment_ready
      from platform.billing_addon_prices order by code`;
    const orders=await sql`select o.id,o.reference,o.plan_code,o.period_type,o.amount_minor,o.currency,o.status,
      o.created_at,o.verified_at,a.status as activation_status
      from platform.billing_orders o
      left join platform.plan_authorizations a on a.id=o.authorization_id
      where o.tenant_id=${ctx.tenantId}::uuid order by o.created_at desc limit 15`;
    return json({ok:true,checkoutReady,paymentMode:checkoutReady?env.PAYSTACK_MODE:"disabled",currentPlanCode:String((currentRows[0] as any)?.plan_code||''),prices,addOns,orders});
  }

  if(method==="POST"&&p==="/api/billing/checkout"){
    requireSchoolMfa(ctx);
    if(!isReady(env))return error("billing_not_configured","Online checkout is not enabled by the platform",503,requestId);
    const b=await readJson<any>(request);
    const planCode=clean(b.planCode,32).toLowerCase(),periodType=clean(b.periodType,32);
    const submittedKey=clean(b.requestKey,64);
    if(!PLANS.has(planCode)||!PERIODS.has(periodType)||!UUID.test(submittedKey))
      return error("invalid_purchase_selection","Choose a valid plan, period and purchase request",422,requestId);
    if(!allowedSchool)return error("commercial_scope_denied","This school is outside the approved rollout",403,requestId);
    const pilot=env.PAYSTACK_MODE==="live"&&!commercial;
    // Reject cross-tenant FEC requests BEFORE any database writes or Paystack
    // network calls. Tenant code and payment entitlement are rechecked below.
    if(fecPilot&&ctx.tenantId!==FEC_PILOT_TENANT)
      return error("live_pilot_scope_denied","This school is outside the approved live pilot",403,requestId);
    // The fixed per-tenant idempotency key enforces AT MOST ONE persisted
    // payment request under the master database's unique(tenant_id,request_key).
    // Concurrent browser requests cannot create two different pilot orders.
    const requestKey=pilot?(fecPilot?FEC_PILOT_ORDER_KEY:
      "00000000-0000-4000-8000-000000000026"):submittedKey;
    const orderKey=single?"00000000-0000-4000-8000-000000000027":requestKey;
    if(pilot){
      if(fecPilot){
        if(planCode!=="starter"||periodType!=="academic_term")
          return error("live_pilot_scope_denied","The Frihands live pilot permits Starter Academic Term only",403,requestId);
        const tenant=await sql`select tenant_code,public_school_code,plan_code,
          license_status,requires_paid_activation,database_state
          from platform.tenant_control where tenant_id=${ctx.tenantId}::uuid
            and status='active' limit 1`;
        const state=tenant[0] as any;
        if(state?.tenant_code!==FEC_PILOT_CODE||
           state?.public_school_code!==FEC_PILOT_PUBLIC_CODE||
           state?.plan_code!=="starter"||
           state?.license_status!=="pending_activation"||
           state?.requires_paid_activation!==true||
           state?.database_state!=="isolated_ready")
          return error("live_pilot_scope_denied","Frihands tenant or unpaid licence state did not match the approved pilot",403,requestId);
      }else{
        if(planCode!=="enterprise"||periodType!=="academic_term")
          return error("live_pilot_scope_denied","The live pilot is limited to Enterprise Academic Term",403,requestId);
        const tenant=await sql`select tenant_code from platform.tenant_control
          where tenant_id=${ctx.tenantId}::uuid and status='active' limit 1`;
        if(String((tenant[0] as any)?.tenant_code||"")!=="NIS-000001")
          return error("live_pilot_scope_denied","Live checkout is restricted to the approved school",403,requestId);
      }
    }
    if(commercial){
      const tenant=await sql`select status,database_state from platform.tenant_control
        where tenant_id=${ctx.tenantId}::uuid limit 1`;
      if(tenant.length!==1||(tenant[0] as any).status!=="active"||
         (tenant[0] as any).database_state!=="isolated_ready")
        return error("commercial_tenant_not_ready","School must complete protected onboarding before checkout",403,requestId);
      if(env.PAYSTACK_COMMERCIAL_RELEASE==="public-ghs-v1"&&
         !await approvedCommercialPrices(env,sql))
        return error("commercial_price_schedule_unapproved","Public prices require owner re-approval before checkout",409,requestId);
    }
    const quoted=await sql`select p.amount_minor,p.currency from platform.billing_prices p
      join platform.license_plans lp on lp.code=p.plan_code
      where p.plan_code=${planCode} and p.period_type=${periodType}
      and p.enabled=true and lp.active=true
      and lp.sort_order >= (
        select current_plan.sort_order from platform.tenant_control tc
        join platform.license_plans current_plan on current_plan.code=tc.plan_code
        where tc.tenant_id=${ctx.tenantId}::uuid and tc.status='active' limit 1
      ) limit 1`;
    if(!quoted[0])return error("price_not_authorized","This plan and licence period cannot currently be purchased",409,requestId);
    const amount=Number((quoted[0] as any).amount_minor),currency=String((quoted[0] as any).currency||"");
    if(pilot&&(amount!==200||currency!=="GHS"))
      return error("live_pilot_price_mismatch","The live pilot requires exactly GH₵2.00",409,requestId);
    if(commercial&&(currency!=="GHS"||!Number.isSafeInteger(amount)||
        amount<100||amount>100000000))
      return error("commercial_price_mismatch","This price requires a new release approval",409,requestId);
    const contact=emailFor(ctx,env);
    const old=await sql`select * from platform.billing_orders
      where tenant_id=${ctx.tenantId}::uuid and request_key=${orderKey}::uuid limit 1`;
    if(old[0]){
      const o=old[0] as any;
      if(commercial&&(Number(o.amount_minor)!==amount||o.currency!==currency))
        return error("idempotency_conflict","This purchase request belongs to a different price",409,requestId);
      if(o.plan_code!==planCode||o.period_type!==periodType)
        return error("idempotency_conflict","This purchase request already belongs to a different plan",409,requestId);
      return json({ok:true,orderId:o.id,reference:o.reference,status:o.status,
        checkoutUrl:o.status==="pending_payment"?o.checkout_url:"",
        requiresVerification:o.status==="initiating"||o.status==="failed"});
    }
    const count=await sql`select count(*)::integer as n from platform.billing_orders
      where tenant_id=${ctx.tenantId}::uuid and created_at>now()-interval '1 hour'`;
    if(pilot){
      const anyPrior=await sql`select count(*)::integer as n from platform.billing_orders
        where tenant_id=${ctx.tenantId}::uuid`;
      if(Number((anyPrior[0] as any)?.n||0)!==0)
        return error("live_pilot_already_attempted","Only one live pilot checkout is authorized for this school. Reconcile the existing order.",409,requestId);
    }
    if(Number((count[0] as any)?.n||0)>=6)return error("checkout_limit","Too many checkout requests. Try again later.",429,requestId);
    const reference="EDS-"+crypto.randomUUID();
    const inserted=await sql`insert into platform.billing_orders
      (tenant_id,requested_by,request_key,reference,plan_code,period_type,amount_minor,currency,contact_email)
      values (${ctx.tenantId}::uuid,${ctx.userId}::uuid,${orderKey}::uuid,
        ${reference},${planCode},${periodType},${amount},'GHS',${contact})
      on conflict (tenant_id,request_key) do nothing returning id`;
    if(!inserted[0])return error("checkout_conflict","This checkout request is already being prepared. Refresh your purchase status.",409,requestId);
    const id=String((inserted[0] as any).id);
    let providerInitialized=false;
    try{
      const data:any=await paystack(env,"/transaction/initialize",{method:"POST",body:JSON.stringify({
        email:contact,amount,currency:"GHS",reference,callback_url:paymentCallbackUrl(env,request),
        metadata:{edusentia_order_id:id,edusentia_tenant_id:ctx.tenantId,license_period_type:periodType,plan_code:planCode}
      })});
      providerInitialized=true;
      const target=new URL(String(data?.authorization_url||""));
      if(target.protocol!=="https:"||target.hostname!=="checkout.paystack.com")
        throw fail("Payment provider returned an invalid checkout URL","payment_provider_unavailable",502);
      await sql`update platform.billing_orders set checkout_url=${target.toString()},
        status='pending_payment',updated_at=now() where id=${id}::uuid and status='initiating'`;
      await sql`insert into platform.billing_events(order_id,event_type) values(${id}::uuid,'checkout_initialized')`;
      return json({ok:true,orderId:id,reference,checkoutUrl:target.toString(),status:"pending_payment"},201);
    }catch(e){
      // Network errors are ambiguous: Paystack might have initialized a
      // charge before the response was lost. Preserve the original reference
      // for independent server verification and webhook reconciliation.
      // Never mark an uncertain payment terminal or retry with a new reference.
      try{await sql`insert into platform.billing_events(order_id,event_type,details)
        values(${id}::uuid,'checkout_initialization_uncertain',
          ${JSON.stringify({providerInitialized,errorCategory:(e as any)?.code==="payment_provider_transport_failure"?"transport":(e as any)?.code==="payment_provider_unavailable"?"provider_rejected":"other"})}::jsonb)`;}
      catch{console.warn(JSON.stringify({event:"billing_checkout_recovery_audit_deferred",orderId:id}));}
      throw e;
    }
  }

  if(method==="POST"&&p==="/api/billing/verify"){
    requireSchoolMfa(ctx);
    const b=await readJson<any>(request),reference=clean(b.reference,120);
    if(!REF.test(reference))return error("invalid_reference","Enter a valid payment reference",422,requestId);
    const owned=await sql`select 1 from platform.billing_orders where reference=${reference} and tenant_id=${ctx.tenantId}::uuid`;
    if(!owned.length)return error("order_not_found","Payment order was not found",404,requestId);
    const order=await confirmPaidOrder(env,sql,reference);
    return json({ok:true,order});
  }
  return error("not_found","Billing endpoint was not found",404,requestId);
}

function authorizationCode(){
  const alphabet="ABCDEFGHJKLMNPQRSTUVWXYZ23456789",bytes=new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const s=Array.from(bytes,b=>alphabet[b%alphabet.length]).join("");
  return "EDU-"+[s.slice(0,4),s.slice(4,8),s.slice(8,12),s.slice(12,16)].join("-");
}

// Both paid SQL routines issue a 72-hour code. Redemption requires active
// coverage. Keep expired or disjoint windows out of the issuance RPCs.
function paidWindowError(start:number,end:number,now=Date.now()){
  if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start||end<=now)
    return "The approved coverage period is invalid or has ended. Review it before issuing a code.";
  if(start>=now+72*60*60*1000)
    return "This code would expire before it can be redeemed. Issue it on "+new Date(start).toISOString().slice(0,10)+" UTC or within 72 hours before coverage starts. No further payment is needed.";
  return null;
}

export async function handlePlatformBilling(request:Request,env:Env,sql:any,ctx:PlatformSessionContext,requestId:string):Promise<Response|null>{
  const path=new URL(request.url).pathname,method=request.method;
  if(!path.startsWith("/api/platform/billing/"))return null;
  if(method==="GET"&&path==="/api/platform/billing/overview"){
    const [prices,orders,addOns]=await Promise.all([
      sql`select p.*,lp.name as plan_name from platform.billing_prices p
        join platform.license_plans lp on lp.code=p.plan_code order by lp.sort_order,p.period_type`,
      sql`select o.id,o.tenant_id,t.school_name,t.tenant_code,o.reference,o.plan_code,o.period_type,
        o.amount_minor,o.currency,o.status,o.created_at,o.verified_at,o.authorized_at,
        a.status as activation_status,
        (t.requires_paid_activation is true and not exists (
          select 1 from platform.billing_orders prior
          where prior.tenant_id=o.tenant_id and prior.status='active'
        )) as initial_paid_coverage from platform.billing_orders o
        left join platform.tenant_control t on t.tenant_id=o.tenant_id
        left join platform.plan_authorizations a on a.id=o.authorization_id
        order by o.created_at desc limit 200`,
      sql`select code,name,description,amount_minor,currency,enabled,fulfilment_ready,updated_at
        from platform.billing_addon_prices order by code`
    ]);
    const [draftPrices,activeState,pricingPreview]=await Promise.all([
      sql`select plan_code,period_type,amount_minor,enabled,updated_at
            from platform.billing_price_drafts order by plan_code,period_type`,
      sql`select revision,approved_digest,approved_at
            from platform.billing_price_schedule_state where singleton=1`,
      sql`select platform.billing_price_draft_preview() as preview`
    ]);
    return json({ok:true,checkoutReady:isReady(env),paymentMode:isReady(env)?env.PAYSTACK_MODE:"disabled",
      prices,addOns,orders,draftPrices,
      pricingControl:{revision:Number((activeState[0] as any)?.revision||0),
        digest:String((activeState[0] as any)?.approved_digest||""),
        approvedAt:(activeState[0] as any)?.approved_at||null,
        preview:(pricingPreview[0] as any)?.preview||null}});
  }
  // Read-only master-ledger consistency report for Platform Super Admin.
  // The source does not substitute for provider refunds/disputes or bank settlement.
  if(method==="GET"&&path==="/api/platform/billing/reconciliation"){
    const records=await sql`select o.id,o.reference,o.status,o.amount_minor,o.currency,
       o.verified_at,o.provider_transaction_id,o.authorization_id,o.authorized_at,
       o.created_at,o.plan_code,o.period_type,
       a.status as authorization_status,a.to_plan_code as authorized_plan,
       a.license_period_type as authorized_period
       from platform.billing_orders o
       left join platform.plan_authorizations a on a.id=o.authorization_id
       order by o.created_at desc limit 500`;
    return json({ok:true,report:reconcileBillingLedger(records as any[])});
  }
  // The editable form stages a quote only. It never changes the six active
  // prices or invalidates public checkout while the owner is still reviewing.
  if(method==="POST"&&path==="/api/platform/billing/prices"){
    const b=await readJson<any>(request),plan=clean(b.planCode,32),
      period=clean(b.periodType,32),amount=Number(b.amountMinor);
    if(!PLANS.has(plan)||!PERIODS.has(period)||!Number.isSafeInteger(amount)||
       amount<100||amount>100_000_000||typeof b.enabled!=="boolean")
      return error("invalid_price","Select a valid plan, period and GHS price (GH₵1 to GH₵1,000,000)",422,requestId);
    const rows=await sql`select platform.stage_billing_price(
      ${ctx.userId}::uuid,${ctx.sessionId}::uuid,${plan},${period},
      ${amount}::integer,${b.enabled}::boolean) as result`;
    return json({ok:true,staged:true,result:(rows[0] as any)?.result});
  }
  // Each approval requires the CURRENT verified platform session and a fresh
  // authenticator code. Never accept a browser-supplied digest without the DB
  // comparing it against its locked, current six-price snapshot.
  if(method==="POST"&&path==="/api/platform/billing/prices/activate"){
    const b=await readJson<any>(request),code=clean(b.mfaCode,12),
      reason=clean(b.reason,510),expectedDigest=clean(b.expectedDigest,64);
    const expectedRevision=Number(b.expectedRevision);
    if(b.confirm!=="APPROVE LIVE GHS PRICES"||
      !/^\\d{6}$/.test(code)||!Number.isSafeInteger(expectedRevision)||
      expectedRevision<0||! /^[a-f0-9]{64}$/.test(expectedDigest)||
      reason.length<30||reason.length>500)
      return error("price_approval_invalid","Review the current schedule, supply a 30-character reason and confirm with a fresh 6-digit MFA code",422,requestId);
    const factors=await sql`select secret_ciphertext from authn.mfa_totp_factors
      where user_id=${ctx.userId}::uuid and verified_at is not null
        and disabled_at is null order by verified_at desc limit 1`;
    if(!factors[0]||
       !await verifyTotp(await decryptTotpSecret(env,String((factors[0] as any).secret_ciphertext)),code))
      return error("price_approval_mfa_denied","The authenticator code is incorrect or expired",403,requestId);
    // First dynamically approved revision must start from the exact originally
    // owner-pinned public GHS price schedule. An unexpected baseline requires
    // protected incident review, not silent replacement of the release lock.
    const state=await sql`select revision from platform.billing_price_schedule_state where singleton=1`;
    if(Number((state[0] as any)?.revision||0)===0&&
       !await approvedCommercialPrices(env,sql))
      return error("price_baseline_unverified","Existing commercial prices differ from the protected release. Changes remain drafts.",409,requestId);
    const result=await sql`select platform.publish_billing_price_schedule(
      ${ctx.userId}::uuid,${ctx.sessionId}::uuid,${expectedRevision}::bigint,
      ${expectedDigest},${reason}) as approval`;
    return json({ok:true,approval:(result[0] as any)?.approval});
  }
  // Pricing changes do not enable a feature without a verified fulfilment service.
  if(method==="POST"&&path==="/api/platform/billing/addons"){
    const b=await readJson<any>(request),code=clean(b.code,40),amount=Number(b.amountMinor),enabled=b.enabled===true;
    if(!["storage_5gb","sms_100"].includes(code)||!Number.isSafeInteger(amount)||amount<100||amount>100_000_000)
      return error("invalid_addon_price","Select a configured add-on and a valid GHS amount",422,requestId);
    const existing=await sql`select fulfilment_ready from platform.billing_addon_prices where code=${code} limit 1`;
    if(!existing.length)return error("addon_not_found","Add-on was not configured",404,requestId);
    if(enabled&&(existing[0] as any).fulfilment_ready!==true)
      return error("addon_fulfilment_unavailable","Storage or messaging fulfilment must be verified before add-on sales can be enabled",409,requestId);
    const updated=await sql`update platform.billing_addon_prices
       set amount_minor=${amount},enabled=${enabled},updated_by=${ctx.userId}::uuid,updated_at=now()
       where code=${code} returning code,name,amount_minor,currency,enabled,fulfilment_ready`;
    await sql`insert into platform.admin_audit_events(actor_user_id,action,target_type,target_id,details)
       values(${ctx.userId}::uuid,'platform.billing.addon_price_updated','billing_addon',${code},
       ${JSON.stringify({amount,enabled})}::jsonb)`;
    return json({ok:true,addOn:updated[0]});
  }
  const match=path.match(/^\/api\/platform\/billing\/orders\/([0-9a-f-]{36})\/authorize$/i);
  if(method==="POST"&&match){
    const orderId=match[1],b=await readJson<any>(request);
    const label=clean(b.periodLabel,100),reason=clean(b.reason,500),start=new Date(String(b.startsAt||"")),end=new Date(String(b.expiresAt||"")),grace=Number(b.graceDays??14);
    if(!label||!Number.isFinite(start.getTime())||!Number.isFinite(end.getTime())||end<=start||!Number.isInteger(grace)||grace<0||grace>90||reason.length<5)
      return error("invalid_licence_period","Enter an authorized academic period, dates and reason",422,requestId);
    const windowError=paidWindowError(start.getTime(),end.getTime());
    if(windowError)return error("unredeemable_licence_window",windowError,409,requestId);
    await assertPaidOrderStillSettled(env,sql,orderId);
    const code=authorizationCode(),hash=await sha256Hex("edusentia:licence-authorization:v1:"+code+":"+env.SESSION_PEPPER);
    const rows=await sql`select platform.issue_paid_order_authorization(
      ${orderId}::uuid,${ctx.userId}::uuid,${hash},${code.slice(-4)},${label},
      ${start.toISOString()}::timestamptz,${end.toISOString()}::timestamptz,
      ${grace}::integer,${reason}
    ) result`;
    return json({...(rows[0] as any)?.result,authorizationCode:code});
  }
  const reconcile=path.match(/^\/api\/platform\/billing\/orders\/([0-9a-f-]{36})\/reconcile$/i);
  if(method==="POST"&&reconcile){
    const rows=await sql`select reference from platform.billing_orders
      where id=${reconcile[1]}::uuid limit 1`;
    if(!rows[0])return error("order_not_found","Payment order was not found",404,requestId);
    const order=await confirmPaidOrder(env,sql,String((rows[0] as any).reference));
    return json({ok:true,order});
  }
  const replacement=path.match(/^\/api\/platform\/billing\/orders\/([0-9a-f-]{36})\/reissue$/i);
  if(method==="POST"&&replacement){
    const b=await readJson<any>(request),reason=clean(b.reason,300);
    if(reason.length<10)return error("reissue_reason_required","Explain why this paid licence code needs replacing (minimum 10 characters)",422,requestId);
    const coverage=await sql`select a.license_starts_at,a.license_expires_at
      from platform.billing_orders o join platform.plan_authorizations a
        on a.id=o.authorization_id and a.tenant_id=o.tenant_id
      where o.id=${replacement[1]}::uuid and o.status='activation_issued'
        and a.status in ('issued','expired')`;
    if(coverage.length!==1)return error("order_not_reissuable","No unused paid authorization was found.",409,requestId);
    const period=coverage[0] as any;
    const windowError=paidWindowError(Date.parse(String(period.license_starts_at)),Date.parse(String(period.license_expires_at)));
    if(windowError)return error("unredeemable_licence_window",windowError,409,requestId);
    await assertPaidOrderStillSettled(env,sql,replacement[1]);
    const code=authorizationCode();
    const hash=await sha256Hex("edusentia:licence-authorization:v1:"+code+":"+env.SESSION_PEPPER);
    const rows=await sql`select platform.reissue_paid_order_authorization(
      ${replacement[1]}::uuid,${ctx.userId}::uuid,${hash},${code.slice(-4)},${reason}
    ) result`;
    return json({...(rows[0] as any)?.result,authorizationCode:code});
  }
  return error("not_found","Billing administration endpoint was not found",404,requestId);
}

// Every production price is authorized either by the original owner-pinned
// Worker hash (revision 0) or by a complete immutable MFA-approved SQL revision.
// Draft edits never affect checkout, and a mutable "enabled" bit cannot bypass
// the approved amount or enabled/disabled tuple lock.
const COMMERCIAL_PRICE_KEYS=[
  "starter:academic_term","starter:academic_year",
  "professional:academic_term","professional:academic_year",
  "enterprise:academic_term","enterprise:academic_year"
];
async function approvedCommercialPrices(env:Env,sql:any){
  const releases=await sql`select revision,approved_digest
     from platform.billing_price_schedule_state where singleton=1`;
  const release=releases[0] as any;
  if(!release)return false;
  const revision=Number(release.revision);
  if(!Number.isSafeInteger(revision)||revision<0)return false;
  const dynamic=revision>0;
  const expected=String(dynamic?release.approved_digest:env.PAYSTACK_COMMERCIAL_PRICE_SHA256||"").toLowerCase();
  if(!/^[a-f0-9]{64}$/.test(expected))return false;
  const rows=await sql`select p.plan_code,p.period_type,p.amount_minor,p.currency,p.enabled
    from platform.billing_prices p join platform.license_plans lp on lp.code=p.plan_code
    where lp.active=true`;
  if(!Array.isArray(rows)||rows.length!==6)return false;
  const found=new Map<string,any>();
  for(const p of rows as any[]){
    const key=String(p.plan_code)+":"+String(p.period_type);
    if(!COMMERCIAL_PRICE_KEYS.includes(key)||found.has(key)||
       typeof p.enabled!=="boolean"||(!dynamic&&p.enabled!==true)||
       p.currency!=="GHS"||!Number.isSafeInteger(Number(p.amount_minor))||
       Number(p.amount_minor)<100||Number(p.amount_minor)>100000000)
      return false;
    found.set(key,p);
  }
  if(found.size!==6||!([...found.values()].some(p=>p.enabled===true)))return false;
  const canonical=COMMERCIAL_PRICE_KEYS.map(key=>{
    const [plan,period]=key.split(":"),p=found.get(key);
    return dynamic?[plan,period,Number(p.amount_minor),p.enabled]:
      [plan,period,Number(p.amount_minor)];
  });
  return (await sha256Hex(JSON.stringify(canonical)))===expected;
}
// END_PUBLIC_COMMERCIAL_PRICE_GATE
