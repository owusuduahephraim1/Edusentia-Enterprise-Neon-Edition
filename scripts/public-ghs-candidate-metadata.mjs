// Verify the inactive public commercial candidate's exact bindings before
// touching traffic. Reads Cloudflare version descriptors only, no secrets.
import {fileURLToPath} from "node:url";
import {BASELINE_VERSION} from "./frihands-gh2-build-frozen-candidate.mjs";
export const HASH="68cb40f8fc1521b1492dfa27195cded447256d7194e844c164753aa604f96b5a";
const UUID=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const WORKER="edusentia-enterprise-neon-api";
function stop(code){throw Error("PUBLIC_GHS_METADATA_"+code);}
export function attestCandidate(version,baseline,{candidate}={}){
 if(!UUID.test(String(candidate))||candidate===BASELINE_VERSION||
    version?.id!==candidate||baseline?.id!==BASELINE_VERSION||
    !Array.isArray(version?.bindings)||!Array.isArray(baseline?.bindings))
   stop("VERSION_IDENTITY_UNVERIFIED");
 const makeMap=b=>{
  const m=new Map();
  for(const x of b){
   if(!x?.name||!x?.type||m.has(x.name))stop("AMBIGUOUS_BINDINGS");
   m.set(x.name,x);
  }
  return m;
 };
 const map=makeMap(version.bindings),old=makeMap(baseline.bindings);
 const plain=(name)=>{
  const item=map.get(name);
  if(item?.type!=="plain_text")stop("MISSING_PLAIN_"+name);
  return item.text;
 };
 const required={
  SCHOOL_APPLICANT_LOGIN_ENABLED:"true",SCHOOL_ACCESS_GATE_ENABLED:"true",
  BILLING_CHECKOUT_ENABLED:"true",PAYSTACK_MODE:"live",
  PAYSTACK_LIVE_APPROVED:"true",PAYSTACK_LIVE_PILOT_SCOPE:"disabled",
  PAYSTACK_LIVE_PILOT_EXPIRES_AT:"",
  PAYSTACK_COMMERCIAL_RELEASE:"public-ghs-v1",
  PAYSTACK_COMMERCIAL_PILOT_ACCEPTED:"true",
  PAYSTACK_COMMERCIAL_PRICE_SHA256:HASH,
  PAYSTACK_WEBHOOK_SIGNING_MODE:"modern",
  PAYSTACK_WEBHOOK_DIAGNOSTIC_ENABLED:"false",
  PAYSTACK_WEBHOOK_DIAGNOSTIC_EXPIRES_AT:""
 };
 for(const [key,value] of Object.entries(required))
   if(plain(key)!==value)stop("UNAUTHORIZED_FLAG_"+key);
 for(const forbidden of ["PAYSTACK_COMMERCIAL_TENANT","TURNSTILE_TEST_MODE",
   "APPLICANT_QA_REGISTRATION_SECRET","PAYSTACK_QA_TEST_CHECKOUT_EXPIRES_AT"]){
   if(map.has(forbidden))stop("UNEXPECTED_QA_OR_SINGLE_TENANT_BINDING_"+forbidden);
 }
 const keys=b=>[...b.values()].filter(x=>x.type==="secret_text")
  .map(x=>x.name).sort();
 const a=keys(map),b=keys(old);
 if(JSON.stringify(a)!==JSON.stringify(b))stop("ORIGINAL_SECRET_INVENTORY_DRIFT");
 for(const name of ["DATABASE_URL","PROVISIONER_DATABASE_URL","SESSION_PEPPER",
   "RESEND_API_KEY","EMAIL_FROM","TURNSTILE_SECRET","PAYSTACK_SECRET_KEY",
   "PAYSTACK_WEBHOOK_SECRET"]){
   if(map.get(name)?.type!=="secret_text")stop("PROTECTED_SECRET_MISSING_"+name);
 }
 for(const name of ["OBJECTS","AI"]){
   if(JSON.stringify(map.get(name))!==JSON.stringify(old.get(name)))
     stop("NONPAYMENT_RESOURCE_CHANGED_"+name);
 }
 const r2=map.get("OBJECTS");
 if(r2?.type!=="r2_bucket"||r2.bucket_name!=="edusentia-enterprise-neon")
   stop("R2_BUCKET_CHANGED");
 for(const name of ["APP_ORIGIN","ADDITIONAL_APP_ORIGINS","APP_BASE_PATH",
   "APPLICANT_SETUP_URL","SESSION_COOKIE_NAME","TENANT_TEMPLATE_DATABASE"]){
   if(plain(name)!==old.get(name)?.text)stop("NONPAYMENT_SETTING_CHANGED_"+name);
 }
 return {ok:true,candidate,original:BASELINE_VERSION,commercial:true,
   secretsPreserved:true,publicPricesPinned:true,externalChargeInitiated:false};
}
export async function attestProviderCandidate(env=process.env,{fetcher=fetch}={}){
 const candidate=env.PUBLIC_GHS_CANDIDATE_VERSION;
 if(!UUID.test(String(candidate))||
    !/^[a-f0-9]{32}$/i.test(String(env.CLOUDFLARE_ACCOUNT_ID||""))||
    String(env.CLOUDFLARE_API_TOKEN||"").length<20)
    stop("PROTECTED_METADATA_ACCESS_REQUIRED");
 const get=async id=>{
  let res;
  try{res=await fetcher("https://api.cloudflare.com/client/v4/accounts/"+
   env.CLOUDFLARE_ACCOUNT_ID+"/workers/workers/"+WORKER+"/versions/"+id,{
    method:"GET",redirect:"error",
    headers:{authorization:"Bearer "+env.CLOUDFLARE_API_TOKEN,accept:"application/json"},
    signal:AbortSignal.timeout(15000)
   });}catch{stop("CLOUDFLARE_FETCH_FAILED");}
  if(res?.status!==200)stop("CLOUDFLARE_GET_FAILED");
  const payload=await res.json().catch(()=>null);
  if(payload?.success!==true||!payload.result)stop("VERSION_RESPONSE_MALFORMED");
  return payload.result;
 };
 const [version,baseline]=await Promise.all([get(candidate),get(BASELINE_VERSION)]);
 return attestCandidate(version,baseline,{candidate});
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
 try{
  const r=await attestProviderCandidate();
  console.log("PUBLIC_GHS_INACTIVE_VERSION_METADATA_VERIFIED");
  console.log("All six approved prices pinned; all preserved secrets and resources matched.");
  console.log("Candidate is inactive. No transaction or production traffic change.");
 }catch(e){console.error("::error::"+String(e?.message||"FAILED").slice(0,145));process.exitCode=1;}
}