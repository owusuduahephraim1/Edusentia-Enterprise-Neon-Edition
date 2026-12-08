/**
 * Owner-gated setup for Nipe's RECOVERY-ONLY Cloudflare R2 bucket.
 * Uses the same EXISTING Cloudflare account as the live school bucket.
 *
 * This script NEVER reads, writes, deletes or lists R2 school objects, and
 * never edits/deletes the live bucket. It only inspects a live bucket to
 * attest account identity, creates a separate recovery bucket if authorized,
 * and verifies its r2.dev managed domain is disabled.
 *
 * Do not put the Cloudflare API token into GitHub files or chat.
 */
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";

const LIVE="edusentia-enterprise-neon";
const RECOVERY="edusentia-nipe-real-recovery-20261208";
const APPROVAL="CREATE-PRIVATE-NIPE-RECOVERY-BUCKET-ONLY";
export class R2RecoveryBucketRefusal extends Error{
 constructor(code){super(code);this.name="R2RecoveryBucketRefusal";this.code=code;}
}
const refuse=code=>{throw new R2RecoveryBucketRefusal(code);};
const safeJson=async r=>{
 try{return await r.json();}catch{refuse("NIS_R2_CLOUDFLARE_RESPONSE_INVALID");}
};
export async function provisionNipeRecoveryBucket({
 env=process.env,fetcher=fetch
}={}){
 const account=env.CLOUDFLARE_ACCOUNT_ID,token=env.CLOUDFLARE_API_TOKEN;
 if(typeof account!=="string"||!/^[a-f0-9]{32}$/i.test(account)||
    typeof token!=="string"||token.length<20)
  refuse("NIS_R2_PRIVATE_ACCOUNT_CREDENTIALS_REQUIRED");
 if(env.NIS_R2_BUCKET_SETUP_APPROVAL!==APPROVAL)
  refuse("NIS_R2_BUCKET_CREATION_OWNER_APPROVAL_REQUIRED");
 const root="https://api.cloudflare.com/client/v4/accounts/"+account+"/r2/buckets";
 const headers={Authorization:"Bearer "+token,"Content-Type":"application/json"};
 const api=async(method,url,body)=>{
  let response;
  try{response=await fetcher(url,{
    method,headers,
    ...(body?{body:JSON.stringify(body)}:{})
  });}catch{refuse("NIS_R2_CLOUDFLARE_NETWORK_FAILED");}
  if(!response||typeof response.status!=="number")refuse("NIS_R2_API_RESPONSE_UNAVAILABLE");
  return {status:response.status,result:await safeJson(response)};
 };
 const current=await api("GET",root+"/"+LIVE);
 if(current.status!==200||current.result?.success!==true||
    current.result?.result?.name!==LIVE)
  refuse("NIS_R2_LIVE_ACCOUNT_IDENTITY_NOT_VERIFIED");
 const existing=await api("GET",root+"/"+RECOVERY);
 let createdThisRun=false;
 if(existing.status===200){
  // Idempotent read-only check of the EXACT requested bucket.
  // Never create, overwrite, or change a bucket that already exists.
  if(existing.result?.success!==true||
     existing.result?.result?.name!==RECOVERY)
   refuse("NIS_R2_EXISTING_RECOVERY_BUCKET_IDENTITY_MISMATCH");
 }else if(existing.status===404){
  const created=await api("POST",root,{name:RECOVERY});
  if(![200,201].includes(created.status)||created.result?.success!==true||
     created.result?.result?.name!==RECOVERY)
   refuse("NIS_R2_RECOVERY_BUCKET_CREATION_FAILED");
  createdThisRun=true;
 }else{
  refuse("NIS_R2_RECOVERY_BUCKET_EXISTENCE_UNVERIFIED");
 }

 const readback=await api("GET",root+"/"+RECOVERY);
 if(readback.status!==200||readback.result?.success!==true||
    readback.result?.result?.name!==RECOVERY)
  refuse("NIS_R2_RECOVERY_BUCKET_READBACK_MISMATCH");
 const managed=await api("GET",root+"/"+RECOVERY+"/domains/managed");
 if(managed.status!==200||managed.result?.success!==true||
    managed.result?.result?.enabled!==false)
  refuse("NIS_R2_RECOVERY_BUCKET_PUBLIC_ACCESS_NOT_REFUTED");

 const domains=await api("GET",root+"/"+RECOVERY+"/domains/custom");
 const list=domains.result?.result?.domains;
 if(domains.status!==200||domains.result?.success!==true||
    !Array.isArray(list)||list.length!==0)
  refuse("NIS_R2_RECOVERY_BUCKET_CUSTOM_DOMAINS_NOT_REFUTED");

 return {
  status:createdThisRun?"NIS_PRIVATE_RECOVERY_R2_BUCKET_CREATED":
    "NIS_PRIVATE_RECOVERY_R2_BUCKET_EXISTING_VERIFIED",
  createdThisRun,
  existingAccountVerified:true,
  bucketName:RECOVERY,
  distinctFromLiveBucket:true,
  publicR2DevDisabled:true,
  customDomainsAbsent:true,
  objectWritePermissionScoped:false,
  productionObjectsRestored:false,
  fullSchoolRestorationCertified:false
 };
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{
  const result=await provisionNipeRecoveryBucket();
  process.stdout.write(JSON.stringify(result,null,2)+"\n");
 }catch(e){
  process.stderr.write((e instanceof R2RecoveryBucketRefusal?e.code:
    "NIS_R2_BUCKET_SETUP_FAILED")+"\n");
  process.exitCode=1;
 }
}
