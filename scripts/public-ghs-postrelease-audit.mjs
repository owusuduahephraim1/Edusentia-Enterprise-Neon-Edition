// Permanent commercial checkout POST-RELEASE check; read-only only.
// Do not use the old pre-release payment-disabled audit against a live Worker.
// Scope: Cloudflare GET -> exact 100% serving approved version -> immutable
// public configuration; Neon SELECT; Paystack GET; anonymous API GET health.
// No payments, licence/code changes, email, secret values, or traffic changes.
import {fileURLToPath} from "node:url";
import {ownerConnection,runPsql} from "./global-paid-license-invariant-gate.mjs";
import {PRODUCTION_SQL,verifyProductionResult} from "./public-ghs-commercial-readiness.mjs";
import {scheduleFromOwnerInputs} from "./public-ghs-price-schedule.mjs";
import {TX_SQL,validateOrder,checkProviderEvidence,paystackGet}
 from "./public-ghs-provider-evidence.mjs";
import {attestCandidate} from "./public-ghs-candidate-metadata.mjs";
import {BASELINE_VERSION} from "./frihands-gh2-build-frozen-candidate.mjs";
import {verifyControlledPilotPublicApi} from "./controlled-applicant-pilot.mjs";

export const APPROVED_VERSION="b0182f8a-991f-440c-951c-79b1811ab51d";
const REPO="owusuduahephraim1/Edusentia-Enterprise-Neon-Edition";
const OWNER="owusuduahephraim1";
const WORKER="edusentia-enterprise-neon-api";
const CHECK="AUDIT_PUBLIC_GHS_POSTRELEASE_READONLY";
const UUID=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
function deny(code){throw Error("PUBLIC_GHS_POSTRELEASE_"+code);}
export function validateAuditScope(env){
 if(env.GITHUB_REPOSITORY!==REPO||
    env.GITHUB_ACTOR!==OWNER||
    env.GITHUB_TRIGGERING_ACTOR!==env.GITHUB_ACTOR||
    env.GITHUB_REF!=="refs/heads/main"||
    !["push","workflow_dispatch"].includes(env.GITHUB_EVENT_NAME)||
    env.PUBLIC_GHS_POSTRELEASE_ACTION!==CHECK)
   deny("OWNER_MAIN_READONLY_REQUIRED");
 return true;
}
export function resolveServing(history){
 const deployments=Array.isArray(history)?history:history?.deployments;
 if(!Array.isArray(deployments)||!deployments.length)deny("NO_DEPLOYMENT_METADATA");
 const dates=deployments.map(d=>Date.parse(d?.created_on));
 if(dates.some(x=>!Number.isFinite(x)))deny("DEPLOYMENT_DATES_INVALID");
 const latest=deployments.filter((_,i)=>dates[i]===Math.max(...dates));
 if(latest.length!==1||!UUID.test(String(latest[0]?.id||""))||
    latest[0].versions?.length!==1||
    Number(latest[0].versions[0].percentage)!==100||
    !UUID.test(String(latest[0].versions[0].version_id||"")))
   deny("SPLIT_OR_AMBIGUOUS_SERVING_WORKER");
 return {deploymentId:latest[0].id,versionId:latest[0].versions[0].version_id};
}
export async function attestPublicServing(env,{fetcher=fetch}={}){
 if(!/^[a-f0-9]{32}$/i.test(String(env.CLOUDFLARE_ACCOUNT_ID||""))||
    String(env.CLOUDFLARE_API_TOKEN||"").length<20)
   deny("CLOUDFLARE_READ_CREDS_MISSING");
 const base="https://api.cloudflare.com/client/v4/accounts/"+env.CLOUDFLARE_ACCOUNT_ID;
 const get=async path=>{
  let response;
  try{response=await fetcher(base+path,{
    method:"GET",redirect:"error",signal:AbortSignal.timeout(15000),
    headers:{Authorization:"Bearer "+env.CLOUDFLARE_API_TOKEN,Accept:"application/json"}
  });}catch{deny("CLOUDFLARE_GET_UNAVAILABLE");}
  if(response?.status!==200)deny("CLOUDFLARE_GET_HTTP_ERROR");
  const obj=await response.json().catch(()=>null);
  if(obj?.success!==true||obj.result==null)deny("CLOUDFLARE_GET_UNVERIFIED");
  return obj.result;
 };
 const path="/workers/scripts/"+WORKER+"/deployments";
 const start=resolveServing(await get(path));
 if(start.versionId!==APPROVED_VERSION)deny("UNRECOGNIZED_SERVING_COMMERCIAL_VERSION");
 const [version,baseline]=await Promise.all([
   get("/workers/workers/"+WORKER+"/versions/"+APPROVED_VERSION),
   get("/workers/workers/"+WORKER+"/versions/"+BASELINE_VERSION)
 ]);
 const approved=attestCandidate(version,baseline,{candidate:APPROVED_VERSION});
 if(!approved.ok||!approved.publicPricesPinned||!approved.secretsPreserved)
   deny("COMMERCIAL_CONFIG_NOT_ATTESTED");
 const end=resolveServing(await get(path));
 if(end.versionId!==start.versionId||end.deploymentId!==start.deploymentId)
   deny("SERVING_DEPLOYMENT_CHANGED_DURING_AUDIT");
 return {ok:true,versionId:APPROVED_VERSION,trafficPercentage:100,
  approvedPricePinned:true,originalRollback:BASELINE_VERSION,
  accessBindingsPreserved:true,readOnly:true};
}
export const RENEWAL_SQL=[
 "select coalesce(jsonb_agg(jsonb_build_object(",
 " 'code',tenant_code,'plan',plan_code,'status',license_status,",
 " 'expiry',license_expires_at,'graceDays',license_grace_days,",
 " 'isolated',database_state='isolated_ready') order by license_expires_at),'[]'::jsonb)::text",
 " from platform.tenant_control where tenant_code in ('FEC-000004','NIS-000001')"
].join(" ");
export function validateRenewals(rows,now=Date.now()){
 if(!Array.isArray(rows)||rows.length!==2||new Set(rows.map(r=>r.code)).size!==2||
    !["FEC-000004","NIS-000001"].every(code=>rows.some(r=>r.code===code)))
   deny("EXPECTED_SCHOOL_RENEWALS_MISSING");
 return rows.map(r=>{
  const exp=Date.parse(r.expiry);
  if(!Number.isFinite(exp)||!Number.isSafeInteger(Number(r.graceDays))||
     r.isolated!==true||r.status!=="active")
    deny("RENEWAL_SCOPE_INVALID");
  return {code:r.code,plan:r.plan,licenseStatus:r.status,
   expiresAt:new Date(exp).toISOString(),
   daysRemaining:Math.ceil((exp-now)/86400000),graceDays:Number(r.graceDays)};
 });
}
export async function runPostRelease(env=process.env,{
 query=runPsql,cloudflareAudit=attestPublicServing,
 providerGet=paystackGet,health=verifyControlledPilotPublicApi,
 now=Date.now
}={}){
 validateAuditScope(env);
 const con=ownerConnection({...env,OWNER_DATABASE_URL:env.OWNER_DATABASE_URL});
 const dbEnv={...con,PGOPTIONS:"-c default_transaction_read_only=on"};
 let snapshot,order,renewals;
 try{
  snapshot=JSON.parse(query(["-c",PRODUCTION_SQL],dbEnv));
  order=JSON.parse(query(["-c",TX_SQL],dbEnv));
  renewals=JSON.parse(query(["-c",RENEWAL_SQL],dbEnv));
 }catch{deny("PRODUCTION_MASTER_READ_FAILED");}
 const digest=verifyProductionResult(snapshot,scheduleFromOwnerInputs(env));
 validateOrder(order);
 const licences=validateRenewals(renewals,now());
 const worker=await cloudflareAudit(env);
 if(!worker.ok||worker.versionId!==APPROVED_VERSION||
    worker.trafficPercentage!==100||!worker.approvedPricePinned)
   deny("SERVING_WORKER_NOT_APPROVED");
 const provider=await checkProviderEvidence(order,env.PAYSTACK_LIVE_PILOT_SECRET_KEY,providerGet);
 if(!provider.payment||!provider.webhookDelivered)deny("PROVIDER_VERIFICATION_FAILED");
 if(provider.settlement==="provider_failed")deny("PAYOUT_FAILED_NEEDS_FINANCE_REVIEW");
 const api=await health(fetch,{attempts:1});
 if(!api.ok||!api.anonymousDenied)deny("POSTRELEASE_API_UNSAFE");
 return {ok:true,worker,priceDigest:digest,licences,
   paymentVerified:true,webhookDelivered:true,
   payoutStatus:provider.settlement,bankDepositCertified:false,
   noCustomerTransactionInitiated:true};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
 try{
  const result=await runPostRelease();
  console.log("PUBLIC_GHS_POSTRELEASE_SERVING_LIVE_100_PERCENT_VERIFIED");
  console.log("Commercial Worker version: "+result.worker.versionId);
  console.log("Approved six GHS prices digest: "+result.priceDigest);
  console.log("One existing FEC payment and genuine webhook delivered: PASS");
  console.log("Original FEC merchant payout: "+result.payoutStatus);
  console.log("Bank receipt independent proof: NOT ATTESTED");
  for(const x of result.licences){
   console.log("Renewal review: "+x.code+" active plan "+x.plan+
    ", expiry "+x.expiresAt.slice(0,10)+
    ", days remaining "+x.daysRemaining+", grace days "+x.graceDays);
  }
  console.log("No payment, code, database change, school email, or Worker deployment.");
  if(process.env.GITHUB_STEP_SUMMARY){
   const {appendFileSync}=await import("node:fs");
   appendFileSync(process.env.GITHUB_STEP_SUMMARY,
    "### Permanent public GHS post-release audit (GET/SELECT only)\n"+
    "- Commercial Worker 100% version: \`"+result.worker.versionId+"\` (verified)\n"+
    "- Six approved GHS prices: PASS\n"+
    "- Original FEC payment and genuine provider-origin webhook: PASS\n"+
    "- Merchant payout: **"+result.payoutStatus+"**; bank deposit: NOT ATTESTED\n"+
    "- License renewals: "+result.licences.map(v=>v.code+" "+v.expiresAt.slice(0,10)).join("; ")+"\n"+
    "- NO payment, licence, school, secret, or deployment mutation.\n");
  }
 }catch(e){
  console.error("::error::"+String(e?.message||"POSTRELEASE_UNVERIFIED").slice(0,145));
  process.exitCode=1;
 }
}