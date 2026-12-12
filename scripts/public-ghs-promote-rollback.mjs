// A verified permanent public GHS candidate is promoted atomically to 100%.
// Unexpected traffic, health or metadata requires emergency restore of the
// exact pinned payment-off Worker. No checkout is initiated in this script.
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {ORIGINAL,latestServingVersion,promoteWithRollback}
 from "./fec-gh2-promote-rollback.mjs";
import {verifyControlledPilotPublicApi} from "./controlled-applicant-pilot.mjs";
import {attestProviderCandidate,HASH} from "./public-ghs-candidate-metadata.mjs";
const WORKER="edusentia-enterprise-neon-api";
const ID=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const ACTION="AUTHORIZE_PERMANENT_PUBLIC_GHS_LIVE_RELEASE";
function fail(code){throw Error("PUBLIC_GHS_PROMOTION_"+code);}
export function validateRelease(env){
 if(env.GITHUB_REPOSITORY!=="owusuduahephraim1/Edusentia-Enterprise-Neon-Edition"||
    env.GITHUB_ACTOR!=="owusuduahephraim1"||
    env.GITHUB_TRIGGERING_ACTOR!==env.GITHUB_ACTOR||
    env.GITHUB_EVENT_NAME!=="workflow_dispatch"||
    env.GITHUB_REF!=="refs/heads/main"||
    env.PUBLIC_GHS_ACTION!==ACTION||
    env.PUBLIC_GHS_PROVIDER_AUDIT_PASS!=="true"||
    env.PUBLIC_GHS_FINAL_FINANCE_ACCEPTANCE!=="true"||
    !ID.test(String(env.PUBLIC_GHS_CANDIDATE_VERSION||""))||
    env.PUBLIC_GHS_CANDIDATE_VERSION===ORIGINAL)
    fail("PROTECTED_OWNER_AND_PROVIDER_AUDIT_REQUIRED");
 return true;
}
async function cfGet(env){
 let response;
 try{
   response=await fetch("https://api.cloudflare.com/client/v4/accounts/"+
     env.CLOUDFLARE_ACCOUNT_ID+"/workers/scripts/"+WORKER+"/deployments",{
    method:"GET",redirect:"error",signal:AbortSignal.timeout(15000),
    headers:{authorization:"Bearer "+env.CLOUDFLARE_API_TOKEN,accept:"application/json"}
   });
 }catch{fail("CLOUDFLARE_UNAVAILABLE");}
 if(response?.status!==200)fail("CLOUDFLARE_RESPONSE_FAILED");
 const data=await response.json().catch(()=>null);
 if(data?.success!==true||!data.result)fail("CLOUDFLARE_DEPLOYMENTS_UNVERIFIED");
 return latestServingVersion(data.result);
}
function deployVersion(id,reason){
 execFileSync("npx",["--yes","wrangler@4.151.3","versions","deploy",
  id+"@100%","--name",WORKER,"--yes","--message",reason],{
  cwd:"candidate/worker",timeout:120000,
  stdio:["ignore","pipe","pipe"],env:process.env
 });
}
export async function promotePublic(env=process.env,{
 serving=()=>cfGet(env),
 deploy=deployVersion,
 smoke=()=>verifyControlledPilotPublicApi(),
 candidateAttest=()=>attestProviderCandidate(env),
 webhookGet=fetch
}={}){
 validateRelease(env);
 if(!/^[a-f0-9]{32}$/i.test(String(env.CLOUDFLARE_ACCOUNT_ID||""))||
   String(env.CLOUDFLARE_API_TOKEN||"").length<20)
   fail("CLOUDFLARE_AUTH_REQUIRED");
 const proof=await candidateAttest();
 if(!proof?.ok||proof.publicPricesPinned!==true||
   proof.original!==ORIGINAL||
   proof.candidate!==env.PUBLIC_GHS_CANDIDATE_VERSION)
   fail("INACTIVE_VERSION_NOT_ATTESTED");
 const report=await promoteWithRollback({
   candidate:env.PUBLIC_GHS_CANDIDATE_VERSION,
   original:ORIGINAL,serving,
   promote:async id=>deploy(id,"Owner-authorized public GHS subscriptions; exact SHA-256 prices"),
   rollback:async id=>deploy(id,"Emergency 100% original payment-off rollback from public GHS"),
   smoke,
   afterPromotion:async()=>{
     await candidateAttest();
     const r=await webhookGet("https://api.edusentia.com/api/billing/paystack/webhook",{
       method:"GET",redirect:"error",signal:AbortSignal.timeout(12000)
     });
     if(r.status!==405)fail("PUBLIC_WEBHOOK_ROUTE_NOT_RESTRICTED");
   }
 });
 return {ok:true,version:report.version,original:ORIGINAL,
   priceDigest:HASH,liveCheckoutEnabled:true,
   paymentInitiated:false,rollbackAvailable:true};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
 try{
   const x=await promotePublic();
   console.log("PUBLIC_GHS_LIVE_COMMERCIAL_WORKER_SERVING_100_PERCENT");
   console.log("Exact six owner-approved GHS prices SHA256: "+x.priceDigest);
   console.log("New public verified-applicant and billing Worker 100% serving. Original rollback pinned.");
   console.log("No Paystack charge or customer licence created by release workflow.");
 }catch(e){console.error("::error::"+String(e?.message||"NOT_RELEASED").slice(0,140));process.exitCode=1;}
}