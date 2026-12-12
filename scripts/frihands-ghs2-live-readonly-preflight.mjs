// Owner-only, LIVE Paystack GET and production Neon SELECT. Never sends email,
// initializes a transaction, modifies a Worker, or performs database writes.
import {fileURLToPath} from "node:url";
import {ownerConnection,runPsql} from "./global-paid-license-invariant-gate.mjs";
import {verifyPaystackLiveNoCharge} from "./nipe-paystack-live-readonly-preflight.mjs";
import {auditDeployedPaystackBindings} from "./audit-production-paystack-worker-bindings.mjs";

export const FEC="58778ba5-2de6-4c03-83ac-53eff96e2f8a";
export const SCOPE="fec-starter-term-ghs2-v1";
export const PREPARE="CHECK_FRIHANDS_GH2_PREPARATION";
export const CHECK_SQL=[
 "SELECT jsonb_build_object(",
 " 'identity',current_database()='edusentia' and current_user='edusentia_owner'",
 " and current_setting('neon.branch_id',true)='br-billowing-sun-b5jctvmk',",
 " 'migration',(SELECT COUNT(*)=1 FROM app.schema_migrations",
 " WHERE version='0025p_paid_license_provisioning_invariant'),",
 " 'fec',(SELECT COUNT(*)=1 FROM platform.tenant_control WHERE",
 " tenant_id='"+FEC+"'::uuid AND tenant_code='FEC-000004' AND",
 " public_school_code='FEC26' AND status='active' AND",
 " plan_code='starter' AND license_period_type='academic_term'",
 " AND license_status='pending_activation' AND requires_paid_activation",
 " AND database_state='isolated_ready'),",
 " 'price',(SELECT COUNT(*)=1 FROM platform.billing_prices WHERE",
 " plan_code='starter' AND period_type='academic_term' AND",
 " amount_minor=200 AND currency='GHS' AND enabled),",
 " 'orders',(SELECT COUNT(*) FROM platform.billing_orders WHERE",
 " tenant_id='"+FEC+"'::uuid),",
 " 'authorizations',(SELECT COUNT(*) FROM platform.plan_authorizations WHERE",
 " tenant_id='"+FEC+"'::uuid),",
 " 'nipe',(SELECT COUNT(*)=1 FROM platform.tenant_control WHERE",
 " tenant_code='NIS-000001' AND status='active' AND",
 " license_status='active' AND requires_paid_activation=false",
 " AND database_state='isolated_ready'),",
 " 'unverified_active',(SELECT COUNT(*) FROM platform.tenant_control t",
 " WHERE t.requires_paid_activation AND t.license_status='active'",
 " AND NOT EXISTS(SELECT 1 FROM platform.billing_orders bo",
 " JOIN platform.plan_authorizations pa ON pa.id=bo.authorization_id",
 " WHERE bo.tenant_id=t.tenant_id AND bo.status='active'",
 " AND pa.tenant_id=t.tenant_id AND pa.status='used'",
 " AND pa.to_plan_code=t.plan_code AND",
 " pa.license_starts_at=t.license_started_at",
 " AND pa.license_expires_at=t.license_expires_at",
 " AND bo.plan_code=t.plan_code AND bo.period_type=t.license_period_type))",
 ")::text"
].join("\n");
function fail(code){throw Error(code);}
export function ownerReadOnlyScope(env){
 if(env.GITHUB_REPOSITORY!=="owusuduahephraim1/Edusentia-Enterprise-Neon-Edition"||
    env.GITHUB_ACTOR!=="owusuduahephraim1"||
    env.GITHUB_TRIGGERING_ACTOR!==env.GITHUB_ACTOR||
    env.GITHUB_REF!=="refs/heads/main"||
    env.GITHUB_EVENT_NAME!=="workflow_dispatch"||
    env.FRIHANDS_PILOT_ACTION!==PREPARE)
   fail("FEC_PILOT_PREPARATION_NOT_OWNER_APPROVED");
 return true;
}
export function inspectPilotDatabase(record){
 if(record?.identity!==true||record?.migration!==true||
    record?.fec!==true||record?.price!==true||record?.nipe!==true||
    Number(record.orders)!==0||Number(record.authorizations)!==0||
    Number(record.unverified_active)!==0)
   fail("FEC_PILOT_PRODUCTION_DATABASE_NOT_READY");
 return {fecReady:true,priceGhs2:true,noPreviousPayment:true,
   nipeProtected:true,universalLicenceGate:true};
}
export async function prepareReadOnly(env=process.env,{execute=runPsql,
  liveGet=verifyPaystackLiveNoCharge,workerGet=auditDeployedPaystackBindings}={}){
 ownerReadOnlyScope(env);
 const pg=ownerConnection({...env,OWNER_DATABASE_URL:env.OWNER_DATABASE_URL});
 let row;
 try{row=JSON.parse(execute(["-c",CHECK_SQL],pg));}
 catch{fail("FEC_PILOT_READ_ONLY_DATABASE_QUERY_FAILED");}
 const db=inspectPilotDatabase(row);
 const live=await liveGet({
   secret:env.PAYSTACK_LIVE_PILOT_SECRET_KEY,
   webhookSecret:env.PAYSTACK_LIVE_PILOT_WEBHOOK_SECRET
 });
 if(live.liveApiAuthenticatedByGet!==true||
    live.modernSigningSecretFormatPresent!==true)
   fail("FEC_PILOT_LIVE_PROVIDER_READONLY_NOT_READY");
 const deployed=await workerGet({
   token:env.CLOUDFLARE_API_TOKEN,
   accountId:env.CLOUDFLARE_ACCOUNT_ID
 });
 if(deployed.allPaymentSwitchesDisabled!==true||
    deployed.productionMode!=="disabled")
   fail("FEC_PILOT_PRODUCTION_CHECKOUT_ALREADY_ENABLED");
 return {ok:true,db,liveGetOnly:true,workerCheckoutDisabled:true,
   signedProviderDeliveryVerified:false,realPaymentAuthorized:false};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
 try{
  const result=await prepareReadOnly();
  console.log("FEC_GH2_LIVE_PREPARATION_READY");
  console.log("Production FEC26 and Nipe immutable checks passed.");
  console.log("Paystack Live merchant GET authenticated; dedicated signing secret format valid.");
  console.log("Production checkout remains DISABLED. NO payment, email, or cloud deployment.");
  console.log("Signed provider delivery and actual payment remain NOT VERIFIED.");
  if(process.env.GITHUB_STEP_SUMMARY){
    const {appendFileSync}=await import("node:fs");
    appendFileSync(process.env.GITHUB_STEP_SUMMARY,
      "### Frihands single GH₵2 live pilot: read-only preparedness\n"+
      "- FEC26 Starter Term eligibility, zero orders and Nipe protection: **PASS**\n"+
      "- Live Paystack GET merchant authentication: **PASS**\n"+
      "- Production Worker checkout disabled: **PASS**\n"+
      "- Signed provider-origin webhook and real-payment settlement: **NOT YET VERIFIED**\n"+
      "- Owner's separate explicit transaction approval: **REQUIRED**\n"+
      "- Payment initialized/charged: **NO**\n");
  }
 }catch(e){console.error(String(e?.message||"FEC_PILOT_READONLY_CHECK_FAILED").slice(0,170));process.exitCode=1;}
}
