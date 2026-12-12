// Owner-protected post-pilot or emergency return to the known checkout-off
// Worker. Never touches Paystack, the financial ledger, Neon, or R2.
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {ORIGINAL,WORKER,latestServingVersion} from "./fec-gh2-promote-rollback.mjs";
import {verifyControlledPilotPublicApi} from "./controlled-applicant-pilot.mjs";
const ROOT="https://api.cloudflare.com/client/v4/accounts/";
export const CLOSE_CONFIRM="RESTORE_FEC26_ORIGINAL_PAYMENT_OFF_WORKER";
const UUID=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
function refuse(code){throw Error("FEC_CLOSE_"+code);}
export function validateCloseOwner(env){
 if(env.GITHUB_REPOSITORY!=="owusuduahephraim1/Edusentia-Enterprise-Neon-Edition"||
    env.GITHUB_ACTOR!=="owusuduahephraim1"||
    env.GITHUB_TRIGGERING_ACTOR!==env.GITHUB_ACTOR||
    env.GITHUB_REF!=="refs/heads/main"||
    env.GITHUB_EVENT_NAME!=="workflow_dispatch"||
    env.FEC_CLOSE_CONFIRMATION!==CLOSE_CONFIRM)refuse("OWNER_MAIN_APPROVAL_REQUIRED");
 return true;
}
export function validateCurrentFecPilot(version){
 const values=new Map();
 if(!UUID.test(version?.id)||version.id===ORIGINAL||
    !Array.isArray(version?.bindings))refuse("UNEXPECTED_VERSION_IDENTITY");
 for(const x of version.bindings)if(x?.type==="plain_text")values.set(x.name,x.text);
 for(const [key,value] of Object.entries({
   BILLING_CHECKOUT_ENABLED:"true",PAYSTACK_MODE:"live",
   PAYSTACK_LIVE_APPROVED:"true",
   PAYSTACK_LIVE_PILOT_SCOPE:"fec-starter-term-ghs2-v1",
   SCHOOL_APPLICANT_LOGIN_ENABLED:"true",
   SCHOOL_ACCESS_GATE_ENABLED:"true"
 })){
  if(values.get(key)!==value)refuse("UNAUTHORIZED_OR_WRONG_ACTIVE_SCOPE_"+key);
 }
 return true;
}
export async function closePaymentWindow({current,version,restore,health}){
 const live=await current();
 if(live===ORIGINAL){
  await health();
  return {ok:true,original:true,changed:false,transactionInitiated:false};
 }
 if(!UUID.test(live))refuse("UNVERIFIED_SERVING_VERSION");
 const info=await version(live);
 validateCurrentFecPilot(info);
 await restore(ORIGINAL);
 if(await current()!==ORIGINAL)refuse("RESTORE_NOT_SERVING_CRITICAL");
 await health();
 if(await current()!==ORIGINAL)refuse("POSTRESTORE_SERVING_DRIFT");
 return {ok:true,original:true,changed:true,transactionInitiated:false};
}
async function cf(env,path){
 let r;
 try{r=await fetch(ROOT+env.CLOUDFLARE_ACCOUNT_ID+path,{
  method:"GET",redirect:"error",
  headers:{Authorization:"Bearer "+env.CLOUDFLARE_API_TOKEN,Accept:"application/json"},
  signal:AbortSignal.timeout(15000)
 });}catch{refuse("CLOUDFLARE_READ_FAILED");}
 if(r?.status!==200)refuse("CLOUDFLARE_READ_HTTP_FAILURE");
 const obj=await r.json().catch(()=>null);
 if(obj?.success!==true||!obj.result)refuse("CLOUDFLARE_READ_UNVERIFIED");
 return obj.result;
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
 try{
  validateCloseOwner(process.env);
  if(!/^[a-f0-9]{32}$/i.test(String(process.env.CLOUDFLARE_ACCOUNT_ID||""))||
     String(process.env.CLOUDFLARE_API_TOKEN||"").length<20)
     refuse("CLOUDFLARE_PROTECTED_CREDS_REQUIRED");
  const result=await closePaymentWindow({
   current:async()=>latestServingVersion(await cf(process.env,"/workers/scripts/"+WORKER+"/deployments")),
   version:async id=>cf(process.env,"/workers/workers/"+WORKER+"/versions/"+id),
   restore:async id=>{
    execFileSync("npx",["--yes","wrangler@4.151.3","versions","deploy",
      id+"@100%","--name",WORKER,"--yes",
      "--message","Owner-approved FEC26 GH2 pilot closed; restore original payment-off Worker"],{
        cwd:"worker",timeout:120000,stdio:["ignore","pipe","pipe"]
    });
   },
   health:async()=>verifyControlledPilotPublicApi()
  });
  console.log("FEC_GH2_PAYMENT_WINDOW_CLOSED");
  console.log("Original checkout-disabled Worker verified 100%: "+ORIGINAL);
  console.log("Provider transactions, licences, Nipe and Frihands records untouched.");
  if(process.env.GITHUB_STEP_SUMMARY){
   const {appendFileSync}=await import("node:fs");
   appendFileSync(process.env.GITHUB_STEP_SUMMARY,
      "### FEC26 one-payment pilot closed\n"+
      "- Original payment-off Worker: \`"+ORIGINAL+"\` 100% traffic.\n"+
      "- Public API and anonymous applicant-session denial verified.\n"+
      "- No provider charge, Neon write, licence action or Nipe changes.\n"+
      "- Payment reconciliation and licence redemption require separate evidence.\n");
  }
 }catch(e){
   console.error("::error::"+String(e?.message||"FEC_PAYMENT_WINDOW_CLOSE_UNVERIFIED").slice(0,160));
   process.exitCode=1;
 }
}
