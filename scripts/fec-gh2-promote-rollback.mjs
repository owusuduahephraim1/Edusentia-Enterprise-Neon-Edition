// A production promotion must restore and re-attest the original version if
// any promotion/postpromotion operation fails. Dependency-injected for CI tests.
// This script does NOT initiate or authorize payment and never logs secrets.
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {verifyControlledPilotPublicApi} from "./controlled-applicant-pilot.mjs";
const ID=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
export const ORIGINAL="80d5bb58-0f65-4818-8832-0a0c962b24ca";
export const WORKER="edusentia-enterprise-neon-api";
export const CONFIRM="AUTHORIZE_FEC26_GH2_ONE_PAYMENT_WINDOW";
function fail(code){throw Error(code);}
export function validateDispatch(env=process.env){
 if(env.GITHUB_REPOSITORY!=="owusuduahephraim1/Edusentia-Enterprise-Neon-Edition"||
    env.GITHUB_ACTOR!=="owusuduahephraim1"||
    env.GITHUB_TRIGGERING_ACTOR!==env.GITHUB_ACTOR||
    env.GITHUB_REF!=="refs/heads/main"||
    env.GITHUB_EVENT_NAME!=="workflow_dispatch"||
    env.FEC_GH2_CONFIRMATION!==CONFIRM||
    !/^\d+$/.test(String(env.GITHUB_RUN_ID||"")))
    fail("FEC_PAYMENT_WINDOW_OWNER_AUTHORIZATION_REQUIRED");
 if(!ID.test(env.FEC_CANDIDATE_VERSION||"")||
    env.FEC_CANDIDATE_VERSION===ORIGINAL)
    fail("FEC_PAYMENT_WINDOW_CANDIDATE_ID_UNSAFE");
 return true;
}
export function latestServingVersion(records){
 const a=Array.isArray(records)?records:records?.deployments;
 if(!Array.isArray(a)||!a.length)fail("FEC_RELEASE_MISSING_DEPLOYMENTS");
 const max=Math.max(...a.map(v=>Date.parse(v.created_on)));
 if(!Number.isFinite(max))fail("FEC_RELEASE_BAD_DEPLOYMENT_TIMESTAMPS");
 const active=a.filter(x=>Date.parse(x.created_on)===max);
 if(active.length!==1||!ID.test(String(active[0].id))||
    active[0].versions?.length!==1||
    Number(active[0].versions[0]?.percentage)!==100)
    fail("FEC_RELEASE_UNEXPECTED_TRAFFIC_SPLIT");
 return active[0].versions[0].version_id;
}
export async function promoteWithRollback({candidate,original=ORIGINAL,
  serving,promote,rollback,smoke,afterPromotion}){
 if(!ID.test(candidate)||candidate===original||!ID.test(original))
   fail("FEC_RELEASE_VERSION_ID_UNSAFE");
 if(await serving()!==original)fail("FEC_RELEASE_SERVING_CHANGED_BEFORE_PROMOTION");
 let attempted=false;
 try{
  attempted=true; // Set BEFORE issuing a Cloudflare traffic-changing request.
  await promote(candidate);
  if(await serving()!==candidate)fail("FEC_RELEASE_PROMOTED_VERSION_NOT_SERVING");
  await smoke();
  await afterPromotion(candidate);
  if(await serving()!==candidate)fail("FEC_RELEASE_TRAFFIC_CHANGED_DURING_ACCEPTANCE");
  return {ok:true,version:candidate,original,rollbackAvailable:true,
    paymentInitiated:false};
 }catch{
  if(!attempted)fail("FEC_RELEASE_REFUSED_WITHOUT_TRAFFIC_CHANGE");
  try{
   await rollback(original);
   if(await serving()!==original)fail("FEC_RELEASE_ROLLBACK_NOT_SERVING");
   await smoke();
  }catch{fail("FEC_RELEASE_ROLLBACK_UNVERIFIED_MANUAL_INTERVENTION_REQUIRED");}
  fail("FEC_RELEASE_FAILED_ORIGINAL_100PCT_ROLLBACK_VERIFIED");
 }
}
function deploy(id,msg){
 execFileSync("npx",["--yes","wrangler@4.151.3","versions","deploy",
   id+"@100%","--name",WORKER,"--yes","--message",msg],{
   cwd:"candidate/worker",timeout:120000,
   stdio:["ignore","pipe","pipe"],env:process.env
 });
}
async function getServing(env){
 let r;
 try{r=await fetch("https://api.cloudflare.com/client/v4/accounts/"+
  env.CLOUDFLARE_ACCOUNT_ID+"/workers/scripts/"+WORKER+"/deployments",{
   method:"GET",redirect:"error",
   headers:{Authorization:"Bearer "+env.CLOUDFLARE_API_TOKEN,Accept:"application/json"},
   signal:AbortSignal.timeout(15000)
 });}catch{fail("FEC_RELEASE_CLOUDFLARE_FETCH_FAILED");}
 if(r?.status!==200)fail("FEC_RELEASE_CLOUDFLARE_HTTP_FAILURE");
 let data;try{data=await r.json()}catch{fail("FEC_RELEASE_CLOUDFLARE_MALFORMED");}
 if(data?.success!==true||!data?.result)fail("FEC_RELEASE_CLOUDFLARE_NOT_VERIFIED");
 return latestServingVersion(data.result);
}
async function verifySignedNonPayment(env){
 // This is a synthetic nonpayment diagnostic, not a provider-origin event.
 // Avoid attempting it when the worker does not explicitly expose the
 // nonpayment ping endpoint. Failure will trigger 100% original rollback.
 const {createHmac}=await import("node:crypto");
 const body=JSON.stringify({event:"ping",data:{diagnostic:"fec-owner-ci-nonpayment"}});
 const now=Math.floor(Date.now()/1000);
 const digest=createHmac("sha512",env.PAYSTACK_LIVE_PILOT_WEBHOOK_SECRET)
  .update(String(now)+"."+body).digest("hex");
 let response;
 try{response=await fetch("https://api.edusentia.com/api/billing/paystack/webhook",{
  method:"POST",redirect:"error",signal:AbortSignal.timeout(12000),
  headers:{"Content-Type":"application/json",
   "Paystack-Signature":"t="+now+",v1=whk_nipe_safe_probe:"+digest},body
 });}catch{fail("FEC_RELEASE_NONPAYMENT_DIAGNOSTIC_UNREACHABLE");}
 if(response?.status!==200)fail("FEC_RELEASE_NONPAYMENT_DIAGNOSTIC_HTTP_FAILED");
 const result=await response.json().catch(()=>null);
 if(result?.ok!==true||result?.ignored!==true)
   fail("FEC_RELEASE_NONPAYMENT_DIAGNOSTIC_NOT_IGNORED");
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
 try{
  validateDispatch();
  if(!/^[0-9a-f]{32}$/i.test(String(process.env.CLOUDFLARE_ACCOUNT_ID||""))||
     !process.env.CLOUDFLARE_API_TOKEN||
     !process.env.PAYSTACK_LIVE_PILOT_WEBHOOK_SECRET)
    fail("FEC_RELEASE_PROTECTED_CREDS_MISSING");
  const verify=async()=>verifyControlledPilotPublicApi();
  const result=await promoteWithRollback({
    candidate:process.env.FEC_CANDIDATE_VERSION,
    serving:()=>getServing(process.env),
    promote:async id=>deploy(id,"Owner-approved single FEC26 GH2 one-hour payment window"),
    rollback:async id=>deploy(id,"Emergency restore original FEC26 payment-off Worker"),
    smoke:verify,
    afterPromotion:async()=>verifySignedNonPayment(process.env)
  });
  console.log("FEC_GH2_PAYMENT_WINDOW_SERVING");
  console.log("New 100% payment-limited serving version: "+result.version);
  console.log("Pinned previous payment-off version: "+result.original);
  console.log("Health, anonymous session denial, synthetic nonpayment HMAC passed.");
  console.log("No real Paystack transaction or payment order initiated by this workflow.");
 }catch(e){
   console.error("::error::"+String(e?.message||"FEC_RELEASE_NOT_ACCEPTED").slice(0,150));
   process.exitCode=1;
 }
}
