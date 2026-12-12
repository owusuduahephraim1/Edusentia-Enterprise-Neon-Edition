// Cloudflare version-bound metadata parity for the protected email-only release.
import {fileURLToPath} from "node:url";
import {APPROVED_VERSION as PREVIOUS_LIVE} from "./public-ghs-postrelease-audit.mjs";
import {attestCandidate} from "./public-ghs-candidate-metadata.mjs";
import {BASELINE_VERSION} from "./frihands-gh2-build-frozen-candidate.mjs";
import {resolveServing} from "./public-ghs-postrelease-audit.mjs";
const WORKER="edusentia-enterprise-neon-api";
const ID=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
function deny(code){throw Error("PLATFORM_EMAIL_METADATA_"+code);}
export function compareEmailOnly(previous,newVersion,baseline,candidateId){
 if(!ID.test(String(candidateId||""))||
   candidateId===PREVIOUS_LIVE||candidateId===BASELINE_VERSION||
   previous?.id!==PREVIOUS_LIVE||newVersion?.id!==candidateId)
   deny("VERSION_SCOPE_INVALID");
 const certified=attestCandidate(newVersion,baseline,{candidate:candidateId});
 if(certified.ok!==true||certified.publicPricesPinned!==true)
   deny("PUBLIC_COMMERCIAL_CONFIG_NOT_CERTIFIED");
 const toMap=arr=>{
  if(!Array.isArray(arr))deny("BINDINGS_UNAVAILABLE");
  const map=new Map();
  for(const v of arr){
   if(!v?.name||map.has(v.name)||!v.type)deny("DUPLICATE_BINDINGS");
   map.set(v.name,v);
  }
  return map;
 };
 const before=toMap(previous.bindings),after=toMap(newVersion.bindings);
 const flag="PLATFORM_EMAIL_NOTIFICATIONS_ENABLED";
 const old=before.get(flag);
 if(old&&(old.type!=="plain_text"||old.text!=="false"))
   deny("PREEXISTING_EMAIL_FLAG_UNEXPECTED");
 const active=after.get(flag);
 if(active?.type!=="plain_text"||active.text!=="true")
   deny("EMAIL_FLAG_NOT_ENABLED_ON_CANDIDATE");
 const removedKeys=[...before.keys()].filter(k=>k!==flag&&!after.has(k));
 const addedKeys=[...after.keys()].filter(k=>k!==flag&&!before.has(k));
 if(removedKeys.length||addedKeys.length)deny("BINDING_INVENTORY_CHANGED");
 for(const [key,value] of before.entries()){
  if(key===flag)continue;
  // All merchant flags, app/tenant identities and secret descriptors
  // must match the currently serving 100% commercial version exactly.
  if(JSON.stringify(value)!==JSON.stringify(after.get(key)))
   deny("LIVE_PAYMENT_OR_OTHER_RESOURCE_DRIFT_"+key);
 }
 for(const name of ["DATABASE_URL","PROVISIONER_DATABASE_URL",
   "SESSION_PEPPER","RESEND_API_KEY","EMAIL_FROM",
   "PAYSTACK_SECRET_KEY","PAYSTACK_WEBHOOK_SECRET"]){
  if(after.get(name)?.type!=="secret_text")
   deny("PROTECTED_SECRET_BINDING_MISSING_"+name);
 }
 return {ok:true,candidate:candidateId,previous:PREVIOUS_LIVE,
  billingUntouched:true,approvedPricesPreserved:true,secretInventoryPreserved:true,
  notificationOptIn:true,rollbackTarget:PREVIOUS_LIVE};
}
export async function attestEmailCandidate(env=process.env,{fetcher=fetch,afterPromotion=false}={}){
 const candidate=env.PLATFORM_EMAIL_CANDIDATE_VERSION;
 if(!ID.test(String(candidate||""))||
    !/^[a-f0-9]{32}$/i.test(String(env.CLOUDFLARE_ACCOUNT_ID||""))||
    String(env.CLOUDFLARE_API_TOKEN||"").length<20)
  deny("PROTECTED_READ_CREDENTIALS_MISSING");
 const root="https://api.cloudflare.com/client/v4/accounts/"+env.CLOUDFLARE_ACCOUNT_ID;
 const get=async path=>{
  let response;
  try{response=await fetcher(root+path,{
   method:"GET",redirect:"error",signal:AbortSignal.timeout(15000),
   headers:{Authorization:"Bearer "+env.CLOUDFLARE_API_TOKEN,Accept:"application/json"}
  });}catch{deny("CLOUDFLARE_READ_UNAVAILABLE");}
  if(response?.status!==200)deny("CLOUDFLARE_HTTP_FAILED");
  const data=await response.json().catch(()=>null);
  if(data?.success!==true||data.result==null)deny("CLOUDFLARE_METADATA_INVALID");
  return data.result;
 };
 const deployments="/workers/scripts/"+WORKER+"/deployments";
 const first=resolveServing(await get(deployments));
 if(first.versionId!==(afterPromotion?candidate:PREVIOUS_LIVE))
   deny("SERVING_VERSION_CHANGED");
 const ver=id=>"/workers/workers/"+WORKER+"/versions/"+id;
 const [prev,next,base]=await Promise.all([
  get(ver(PREVIOUS_LIVE)),get(ver(candidate)),get(ver(BASELINE_VERSION))
 ]);
 const report=compareEmailOnly(prev,next,base,candidate);
 const second=resolveServing(await get(deployments));
 if(second.versionId!==first.versionId||second.deploymentId!==first.deploymentId)
   deny("CONCURRENT_DEPLOYMENT_CHANGED");
 return report;
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
 try{
  const x=await attestEmailCandidate(process.env,{
   afterPromotion:process.env.PLATFORM_EMAIL_AFTER_PROMOTION==="true"
  });
  console.log("PLATFORM_EMAIL_CANDIDATE_PARITY_VERIFIED");
  console.log("Existing permanent Paystack Live flags, tariff SHA and protected secret names unchanged.");
  console.log("Rollback retains existing commercial billing version "+x.rollbackTarget);
 }catch(e){console.error("::error::"+String(e?.message||"ATTESTATION_FAILED").slice(0,135));process.exitCode=1;}
}
