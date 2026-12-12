// Validate the exact ZERO-traffic FEC pilot Cloudflare version before
// an owner-protected deployment. Never read secret values, only descriptors.
import {fileURLToPath} from "node:url";
import {BASELINE_VERSION} from "./frihands-gh2-build-frozen-candidate.mjs";
const UUID=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const FEC_SCOPE="fec-starter-term-ghs2-v1";
function stop(code){throw Error("FEC_CANDIDATE_"+code);}
export function validateLiveBindings(version,{candidate,secretInventory,now=Date.now()}={}){
 if(!UUID.test(candidate)||candidate===BASELINE_VERSION||version?.id!==candidate||
   !Array.isArray(version.bindings))stop("IDENTITY_UNSAFE");
 const map=new Map();
 for(const entry of version.bindings){
  if(!entry?.name||map.has(entry.name))stop("DUPLICATE_BINDING");
  map.set(entry.name,entry);
 }
 const plain=(name)=>{
  const x=map.get(name);
  if(x?.type!=="plain_text")stop("PLAIN_BINDING_MISSING_"+name);
  return x.text;
 };
 for(const [key,value] of Object.entries({
   PAYSTACK_MODE:"live",
   BILLING_CHECKOUT_ENABLED:"true",
   PAYSTACK_LIVE_APPROVED:"true",
   PAYSTACK_LIVE_PILOT_SCOPE:FEC_SCOPE,
   PAYSTACK_WEBHOOK_SIGNING_MODE:"modern",
   PAYSTACK_WEBHOOK_DIAGNOSTIC_ENABLED:"false",
   SCHOOL_ACCESS_GATE_ENABLED:"true",
   SCHOOL_APPLICANT_LOGIN_ENABLED:"true"
 })){
  if(plain(key)!==value)stop("WRONG_RELEASE_BINDING_"+key);
 }
 if(map.has("PAYSTACK_COMMERCIAL_RELEASE")||map.has("PAYSTACK_COMMERCIAL_TENANT"))
   stop("PUBLIC_COMMERCIAL_SCOPE_NOT_APPROVED");
 const expires=Date.parse(plain("PAYSTACK_LIVE_PILOT_EXPIRES_AT"));
 if(!Number.isFinite(expires)||expires<=now||expires>now+60*60*1000+120000)
   stop("WINDOW_EXPIRY_UNSAFE");
 const r2=map.get("OBJECTS");
 if(r2?.type!=="r2_bucket"||r2.bucket_name!=="edusentia-enterprise-neon")
   stop("R2_IDENTITY_DRIFT");
 const secrets=new Set();
 if(!Array.isArray(secretInventory))stop("SECRET_INVENTORY_UNAVAILABLE");
 for(const item of secretInventory){
   if(item?.type!=="secret_text"||typeof item.name!=="string"||secrets.has(item.name))
     stop("SECRET_INVENTORY_INVALID");
   secrets.add(item.name);
 }
 for(const name of ["DATABASE_URL","PROVISIONER_DATABASE_URL","SESSION_PEPPER",
   "RESEND_API_KEY","TURNSTILE_SECRET","PAYSTACK_SECRET_KEY","PAYSTACK_WEBHOOK_SECRET"]){
   if(!secrets.has(name))stop("REQUIRED_SECRET_MISSING_"+name);
 }
 return {ok:true,candidate,expires,scope:FEC_SCOPE};
}
export async function inspectCandidate(env=process.env,{fetcher=fetch}={}){
 const candidate=env.FEC_CANDIDATE_VERSION;
 if(!UUID.test(candidate)||!env.CLOUDFLARE_ACCOUNT_ID||!env.CLOUDFLARE_API_TOKEN)
    stop("PROTECTED_READ_CREDENTIALS_MISSING");
 const root="https://api.cloudflare.com/client/v4/accounts/"+env.CLOUDFLARE_ACCOUNT_ID;
 const get=async suffix=>{
   let r;
   try{r=await fetcher(root+suffix,{method:"GET",redirect:"error",
      headers:{Authorization:"Bearer "+env.CLOUDFLARE_API_TOKEN,Accept:"application/json"},
      signal:AbortSignal.timeout(15000)});}
   catch{stop("PROTECTED_METADATA_FETCH_FAILED");}
   if(r?.status!==200)stop("PROTECTED_METADATA_HTTP_FAILED");
   const payload=await r.json().catch(()=>null);
   if(payload?.success!==true||!payload.result)stop("PROTECTED_METADATA_RESPONSE_INVALID");
   return payload.result;
 };
 const [version,secretInventory]=await Promise.all([
    get("/workers/workers/edusentia-enterprise-neon-api/versions/"+candidate),
    get("/workers/scripts/edusentia-enterprise-neon-api/secrets")]);
 return validateLiveBindings(version,{candidate,secretInventory});
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
 try{
  const x=await inspectCandidate();
  console.log("FEC_GH2_INACTIVE_VERSION_ATTESTED");
  console.log("Only FEC Starter Term 200-pesewa checkout authorized in verified application code. Short window expiry: "+new Date(x.expires).toISOString());
 }catch(e){console.error("::error::"+String(e?.message||"FEC_CANDIDATE_REFUSED").slice(0,150));process.exitCode=1;}
}
