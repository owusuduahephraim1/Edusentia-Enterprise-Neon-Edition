/**
 * ONE-TIME protected provisioning of a central R2 recovery-only bucket.
 * May only create the exact named private bucket, never mutate/delete sources.
 * Intended for platform owner run on reviewed main, not school administrators.
 */
import {checkPrivatePlatformR2Bucket} from "./tenant-recovery-r2-provider.mjs";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
export class PlatformRecoveryBucketRefusal extends Error{
 constructor(code){super(code);this.name="PlatformRecoveryBucketRefusal";this.code=code;}
}
const refuse=code=>{throw new PlatformRecoveryBucketRefusal(code);};
const BUCKET="edusentia-platform-recovery";
export async function ensurePlatformRecoveryBucket({env=process.env,fetcher=fetch}={}){
 if(env.EDUSENTIA_RECOVERY_CREATE_BUCKET_APPROVAL!==
   "CREATE-PRIVATE-EDUSENTIA-PLATFORM-RECOVERY-BUCKET-ONLY"||
    env.EDUSENTIA_RECOVERY_TARGET_BUCKET!==BUCKET||
    env.EDUSENTIA_RECOVERY_SOURCE_BUCKET===BUCKET||
    typeof env.EDUSENTIA_RECOVERY_CF_API_TOKEN!=="string"||
    env.EDUSENTIA_RECOVERY_CF_API_TOKEN.length<20)
  refuse("PLATFORM_RECOVERY_BUCKET_APPROVAL_REQUIRED");
 const url="https://api.cloudflare.com/client/v4/accounts/"+
  env.EDUSENTIA_RECOVERY_CF_ACCOUNT_ID+"/r2/buckets";
 const headers={Authorization:"Bearer "+env.EDUSENTIA_RECOVERY_CF_API_TOKEN,
  "Content-Type":"application/json",Accept:"application/json"};
 let existing;
 try{existing=await fetcher(url+"/"+BUCKET,{method:"GET",headers});}
 catch{refuse("PLATFORM_RECOVERY_BUCKET_PROVIDER_UNAVAILABLE");}
 if(existing?.status===404){
  let created;
  try{created=await fetcher(url,{method:"POST",headers,
    body:JSON.stringify({name:BUCKET})});}
  catch{refuse("PLATFORM_RECOVERY_BUCKET_CREATE_FAILED");}
  if(created?.status!==200&&created?.status!==201)
   refuse("PLATFORM_RECOVERY_BUCKET_CREATE_REFUSED");
  const payload=await created.json();
  if(payload?.success!==true||payload.result?.name!==BUCKET)
   refuse("PLATFORM_RECOVERY_BUCKET_CREATE_UNVERIFIED");
 }else if(existing?.status!==200){
  refuse("PLATFORM_RECOVERY_BUCKET_READ_REFUSED");
 }
 const proof=await checkPrivatePlatformR2Bucket({env,fetcher});
 if(proof?.providerPrivate!==true||proof.targetBucket!==BUCKET)
  refuse("PLATFORM_RECOVERY_BUCKET_NOT_PRIVATE");
 return {status:"PRIVATE_PLATFORM_RECOVERY_BUCKET_VERIFIED",
  bucket:BUCKET,sourceBucketUntouched:true,createdOrPreexisting:true,
  principalAccessSecretsNotCreated:true,liveSchoolDataUnchanged:true};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{
  const result=await ensurePlatformRecoveryBucket();
  process.stdout.write(JSON.stringify(result)+"\n");
 }catch(e){
  process.stderr.write((e instanceof PlatformRecoveryBucketRefusal?e.code:
   "PLATFORM_RECOVERY_BUCKET_OPERATION_FAILED")+"\n");
  process.exitCode=1;
 }
}
