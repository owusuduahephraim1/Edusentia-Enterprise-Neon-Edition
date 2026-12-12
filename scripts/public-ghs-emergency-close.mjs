// Owner-protected emergency stop for permanent public GHS billing.
// Reverts Cloudflare traffic to the immutable original payment-off version.
// Never reverses settled payments, refunds a payer, or touches school licences.
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {ORIGINAL,latestServingVersion} from "./fec-gh2-promote-rollback.mjs";
import {attestProviderCandidate} from "./public-ghs-candidate-metadata.mjs";
import {verifyControlledPilotPublicApi} from "./controlled-applicant-pilot.mjs";
const WORKER="edusentia-enterprise-neon-api";
const ACTION="RESTORE_PUBLIC_GHS_ORIGINAL_PAYMENT_OFF_WORKER";
function stop(code){throw Error("PUBLIC_GHS_EMERGENCY_CLOSE_"+code);}
export function assertOwner(env){
 if(env.GITHUB_REPOSITORY!=="owusuduahephraim1/Edusentia-Enterprise-Neon-Edition"||
   env.GITHUB_ACTOR!=="owusuduahephraim1"||
   env.GITHUB_TRIGGERING_ACTOR!==env.GITHUB_ACTOR||
   env.GITHUB_EVENT_NAME!=="workflow_dispatch"||
   env.GITHUB_REF!=="refs/heads/main"||
   env.PUBLIC_GHS_CLOSE_ACTION!==ACTION)
   stop("PROTECTED_OWNER_REQUIRED");
 return true;
}
async function cf(env,suffix){
 let response;
 try{
   response=await fetch("https://api.cloudflare.com/client/v4/accounts/"+
     env.CLOUDFLARE_ACCOUNT_ID+suffix,{
     method:"GET",redirect:"error",signal:AbortSignal.timeout(15000),
     headers:{authorization:"Bearer "+env.CLOUDFLARE_API_TOKEN,accept:"application/json"}
   });
 }catch{stop("CLOUDFLARE_READ_UNAVAILABLE");}
 if(response?.status!==200)stop("CLOUDFLARE_HTTP_FAILED");
 const obj=await response.json().catch(()=>null);
 if(obj?.success!==true||!obj.result)stop("UNTRUSTED_METADATA");
 return obj.result;
}
function deploy(id){
 execFileSync("npx",["--yes","wrangler@4.151.3","versions","deploy",
   id+"@100%","--name",WORKER,"--yes",
   "--message","Owner-protected emergency restore original payment-off Worker"],{
   cwd:"worker",stdio:["ignore","pipe","pipe"],timeout:120000,env:process.env
 });
}
export async function closePublic(env=process.env,{
 serving=async()=>latestServingVersion(await cf(env,"/workers/scripts/"+WORKER+"/deployments")),
 candidateAttest=async()=>attestProviderCandidate({...env,
   PUBLIC_GHS_CANDIDATE_VERSION:await serving()}),
 restore=deploy,health=()=>verifyControlledPilotPublicApi()
}={}){
 assertOwner(env);
 if(!/^[a-f0-9]{32}$/i.test(String(env.CLOUDFLARE_ACCOUNT_ID||""))||
    String(env.CLOUDFLARE_API_TOKEN||"").length<20)
   stop("CLOUDFLARE_SECRET_MISSING");
 const before=await serving();
 if(before===ORIGINAL){
   await health();
   return {ok:true,alreadyClosed:true,paymentChanged:false,licenceChanged:false};
 }
 const attested=await candidateAttest();
 if(!attested?.ok||attested.candidate!==before||
   !attested.publicPricesPinned||attested.original!==ORIGINAL)
   stop("ACTIVE_VERSION_NOT_APPROVED_COMMERCIAL_WORKER");
 await restore(ORIGINAL);
 if(await serving()!==ORIGINAL)stop("POST_RESTORE_TRAFFIC_WRONG");
 await health();
 if(await serving()!==ORIGINAL)stop("POST_HEALTH_TRAFFIC_DRIFT");
 return {ok:true,alreadyClosed:false,paymentChanged:false,licenceChanged:false};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
 try{
   await closePublic();
   console.log("PUBLIC_GHS_PAYMENT_COLLECTION_CLOSED_ORIGINAL_100_PERCENT");
   console.log("Customer payments and existing licences preserved; verified API health.");
 }catch(e){console.error("::error::"+String(e?.message||"ROLLBACK_UNVERIFIED").slice(0,140));process.exitCode=1;}
}