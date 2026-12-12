// Read-only, owner-dispatched commercial pricing acceptance.
// Never initializes a transaction, updates a price, emails a school,
// issues a licence, promotes a Worker or modifies Neon.
import {fileURLToPath} from "node:url";
import {ownerConnection,runPsql} from "./global-paid-license-invariant-gate.mjs";
import {verifyPaystackLiveNoCharge} from "./nipe-paystack-live-readonly-preflight.mjs";
import {auditDeployedPaystackBindings} from "./audit-production-paystack-worker-bindings.mjs";
import {scheduleFromOwnerInputs,compareOwnerAndLive,COMMERCIAL_CONFIRM} from "./public-ghs-price-schedule.mjs";

const REQUIRED_OWNER="owusuduahephraim1";
const EXPECTED_BRANCH="br-billowing-sun-b5jctvmk";
const FEC="58778ba5-2de6-4c03-83ac-53eff96e2f8a";
function reject(code){throw Error("COMMERCIAL_GHS_"+code);}
export const PRODUCTION_SQL=`SELECT jsonb_build_object(
  'identity',current_database()='edusentia' AND current_user='edusentia_owner'
    AND current_setting('neon.branch_id',true)='${EXPECTED_BRANCH}',
  'prices',COALESCE((SELECT jsonb_agg(jsonb_build_object(
    'plan_code',p.plan_code,'period_type',p.period_type,'amount_minor',p.amount_minor,
    'currency',p.currency,'enabled',p.enabled) ORDER BY p.plan_code,p.period_type)
    FROM platform.billing_prices p JOIN platform.license_plans lp
      ON lp.code=p.plan_code WHERE lp.active), '[]'::jsonb),
  'fec', (SELECT COUNT(*)=1 FROM platform.tenant_control t
    JOIN platform.billing_orders o ON o.tenant_id=t.tenant_id
    JOIN platform.plan_authorizations a ON a.id=o.authorization_id AND a.tenant_id=t.tenant_id
    WHERE t.tenant_id='${FEC}'::uuid AND t.tenant_code='FEC-000004'
      AND t.license_status='active' AND t.database_state='isolated_ready'
      AND t.requires_paid_activation AND o.status='active'
      AND o.amount_minor=200 AND o.currency='GHS' AND a.status='used'),
  'nipe', (SELECT COUNT(*)=1 FROM platform.tenant_control
    WHERE tenant_code='NIS-000001' AND plan_code='professional'
      AND license_status='active' AND status='active'
      AND database_state='isolated_ready' AND NOT requires_paid_activation),
  'unverified_paid_licences', (SELECT COUNT(*) FROM platform.tenant_control t
    WHERE t.requires_paid_activation AND t.license_status='active'
      AND NOT EXISTS(SELECT 1 FROM platform.billing_orders o
        JOIN platform.plan_authorizations a ON a.id=o.authorization_id
        WHERE o.tenant_id=t.tenant_id AND a.tenant_id=t.tenant_id
          AND o.status='active' AND a.status='used'
          AND a.to_plan_code=t.plan_code AND a.license_starts_at=t.license_started_at
          AND a.license_expires_at=t.license_expires_at))
)::text;`;
export function verifyDispatch(env){
 if(env.GITHUB_REPOSITORY!=="owusuduahephraim1/Edusentia-Enterprise-Neon-Edition"||
    env.GITHUB_ACTOR!==REQUIRED_OWNER||
    env.GITHUB_TRIGGERING_ACTOR!==env.GITHUB_ACTOR||
    env.GITHUB_EVENT_NAME!=="workflow_dispatch"||
    env.GITHUB_REF!=="refs/heads/main"||
    env.COMMERCIAL_GHS_CONFIRMATION!==COMMERCIAL_CONFIRM)
   reject("OWNER_PROTECTED_DISPATCH_REQUIRED");
 return scheduleFromOwnerInputs(env);
}
export function verifyProductionResult(value,ownerPrices){
 if(value?.identity!==true||value?.nipe!==true||value?.fec!==true||
    Number(value?.unverified_paid_licences)!==0)
   reject("PAID_LICENSE_OR_PRODUCTION_IDENTITY_NOT_VERIFIED");
 try{return compareOwnerAndLive(ownerPrices,value.prices);}
 catch{reject("EXPLICIT_OWNER_PRICES_DIFFER_FROM_PRODUCTION");}
}
export async function checkPublicReadiness(env=process.env,{
 query=runPsql,
 liveGet=verifyPaystackLiveNoCharge,
 workerGet=auditDeployedPaystackBindings
}={}){
 const prices=verifyDispatch(env);
 const conn=ownerConnection({...env,OWNER_DATABASE_URL:env.OWNER_DATABASE_URL});
 let record;
 try{record=JSON.parse(query(["-c",PRODUCTION_SQL],{
    ...conn,PGOPTIONS:"-c default_transaction_read_only=on"
 }));}catch{reject("READONLY_MASTER_CHECK_FAILED");}
 const digest=verifyProductionResult(record,prices);
 const live=await liveGet({
   secret:env.PAYSTACK_LIVE_PILOT_SECRET_KEY,
   webhookSecret:env.PAYSTACK_LIVE_PILOT_WEBHOOK_SECRET
 });
 if(live.liveApiAuthenticatedByGet!==true||
    live.modernSigningSecretFormatPresent!==true)
   reject("LIVE_MERCHANT_GET_AUTH_NOT_VERIFIED");
 const worker=await workerGet({
   token:env.CLOUDFLARE_API_TOKEN,
   accountId:env.CLOUDFLARE_ACCOUNT_ID
 });
 if(worker.allPaymentSwitchesDisabled!==true||
    worker.productionMode!=="disabled")
   reject("CURRENT_WORKER_NOT_PAYMENT_OFF_BASELINE");
 return {ok:true,digest,sourcePriceCount:6,cloudflarePaymentOff:true,
   productionPaymentChanged:false,providerWebhookDeliveryProven:false};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
 try{
  const r=await checkPublicReadiness();
  console.log("PUBLIC_GHS_PRICE_READONLY_OWNER_ATTESTED");
  console.log("Explicit six-price approval fingerprint: "+r.digest);
  console.log("Frihands and Nipe licence invariants verified; current Worker checkout OFF.");
  console.log("NO deployment, transaction, customer email or database write. Webhook origin and settlement acceptance still separate.");
  if(process.env.GITHUB_STEP_SUMMARY){
   const {appendFileSync}=await import("node:fs");
   appendFileSync(process.env.GITHUB_STEP_SUMMARY,
    "### Public GHS commercial readiness (READ ONLY)\n"+
    "- Six exact owner-entered prices match master ledger. SHA-256: \`"+r.digest+"\`\n"+
    "- FEC26 successful paid activation and Nipe protection: PASS\n"+
    "- Live merchant GET and Cloudflare payment-OFF baseline: PASS\n"+
    "- NO commercial Worker deployed; NO charge or ledger changes.\n"+
    "- Independent provider-origin webhook, settlement, receipts and refund/dispute readiness: STILL REQUIRED.\n");
  }
 }catch(e){console.error("::error::"+String(e?.message||"PUBLIC_GHS_PREFLIGHT_FAILED").slice(0,150));process.exitCode=1;}
}
