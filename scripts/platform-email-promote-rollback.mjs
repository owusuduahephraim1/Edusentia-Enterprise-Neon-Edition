// Owner-protected email-only Worker promotion. Never roll back payments to
// checkout-disabled version; original must remain the previously approved
// 100% public commerce release.
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {latestServingVersion,promoteWithRollback,WORKER} from "./fec-gh2-promote-rollback.mjs";
import {APPROVED_VERSION as CURRENT_PUBLIC_LIVE} from "./public-ghs-postrelease-audit.mjs";
import {attestEmailCandidate} from "./platform-email-live-metadata.mjs";
import {verifyControlledPilotPublicApi} from "./controlled-applicant-pilot.mjs";
const ID=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const ACTION="AUTHORIZE_PLATFORM_EMAIL_PRODUCTION_RELEASE";
function deny(code){throw Error("PLATFORM_EMAIL_PROMOTION_"+code);}
export function validateEmailRelease(env){
 if(env.GITHUB_REPOSITORY!=="owusuduahephraim1/Edusentia-Enterprise-Neon-Edition"||
    env.GITHUB_ACTOR!=="owusuduahephraim1"||
    env.GITHUB_TRIGGERING_ACTOR!==env.GITHUB_ACTOR||
    env.GITHUB_REF!=="refs/heads/main"||
    env.GITHUB_EVENT_NAME!=="workflow_dispatch"||
    env.PLATFORM_EMAIL_RELEASE_ACTION!==ACTION||
    env.PLATFORM_EMAIL_DB_MIGRATION_PASSED!=="true"||
    env.PLATFORM_EMAIL_COMMERCIAL_PREFLIGHT_PASSED!=="true"||
    !ID.test(String(env.PLATFORM_EMAIL_CANDIDATE_VERSION||""))||
    env.PLATFORM_EMAIL_CANDIDATE_VERSION===CURRENT_PUBLIC_LIVE)
   deny("OWNER_PROTECTED_EMAIL_ONLY_RELEASE_REQUIRED");
 return true;
}
async function serving(env){
 let response;
 try{response=await fetch("https://api.cloudflare.com/client/v4/accounts/"+
   env.CLOUDFLARE_ACCOUNT_ID+"/workers/scripts/"+WORKER+"/deployments",{
    method:"GET",redirect:"error",signal:AbortSignal.timeout(15000),
    headers:{Authorization:"Bearer "+env.CLOUDFLARE_API_TOKEN,Accept:"application/json"}
   });}catch{deny("CLOUDFLARE_GET_UNAVAILABLE");}
 if(response?.status!==200)deny("CLOUDFLARE_HTTP_FAILED");
 const body=await response.json().catch(()=>null);
 if(body?.success!==true||!body.result)deny("CLOUDFLARE_INVALID");
 return latestServingVersion(body.result);
}
function deploy(id,reason){
 execFileSync("npx",["--yes","wrangler@4.151.3","versions","deploy",
   id+"@100%","--name",WORKER,"--yes","--message",reason],{
   cwd:"candidate/worker",timeout:120000,
   stdio:["ignore","pipe","pipe"],env:process.env
 });
}
async function nonPaymentRoutes(request=fetch){
 const w=await request("https://api.edusentia.com/api/billing/paystack/webhook",{
  method:"GET",redirect:"error",signal:AbortSignal.timeout(12000)
 });
 if(w.status!==405)deny("PAYSTACK_WEBHOOK_RESTRICTION_DRIFT");
 const p=await request("https://api.edusentia.com/api/platform/notifications/email",{
  method:"GET",redirect:"error",signal:AbortSignal.timeout(12000)
 });
 if(p.status!==401&&p.status!==403)
   deny("NOTIFICATION_HISTORY_PUBLIC_ACCESS_UNSAFE");
}
export async function promoteEmailOnly(env=process.env,{
 getServing=()=>serving(env),deployVersion=deploy,
 attest=(afterPromotion=false)=>attestEmailCandidate(env,{afterPromotion}),
 smoke=()=>verifyControlledPilotPublicApi(),
 negative=nonPaymentRoutes
}={}){
 validateEmailRelease(env);
 await attest(false);
 const report=await promoteWithRollback({
   candidate:env.PLATFORM_EMAIL_CANDIDATE_VERSION,
   original:CURRENT_PUBLIC_LIVE,
   serving:getServing,
   promote:async id=>deployVersion(id,"Owner-approved school email notifications; commercial checkout preserved"),
   rollback:async id=>deployVersion(id,"Emergency restore permanent Paystack Live without new email notifications"),
   smoke,
   afterPromotion:async()=>{
     await attest(true);
     await negative();
   }
 });
 return {ok:true,version:report.version,
   original:CURRENT_PUBLIC_LIVE,billingLivePreserved:true,
   notificationsEnabled:true,paymentInitiated:false,rollbackAvailable:true};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
 try{
  const r=await promoteEmailOnly();
  console.log("PLATFORM_EMAIL_PRODUCTION_WORKER_SERVING_100_PERCENT");
  console.log("Live Paystack public billing retained, no charge initiated; previous commerce version retained for email-only rollback.");
  console.log("Protected registration/payment/licence email dispatch enabled for FUTURE committed events.");
 }catch(e){console.error("::error::"+String(e?.message||"EMAIL_RELEASE_NOT_ACCEPTED").slice(0,145));process.exitCode=1;}
}
