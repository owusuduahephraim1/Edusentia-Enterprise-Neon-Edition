/**
 * Cloudflare R2 provider adapter: no static school-by-school secrets.
 * A single platform token mints tenant-prefix-scoped temporary S3 sessions.
 * Never exposes credentials, file contents, or object keys to school browsers.
 */
import {mintTenantRecoveryCredentialPair} from "./tenant-recovery-r2-credentials.mjs";
export class TenantRecoveryCloudflareRefusal extends Error{
 constructor(code){super(code);this.name="TenantRecoveryCloudflareRefusal";this.code=code;}
}
const refuse=code=>{throw new TenantRecoveryCloudflareRefusal(code);};
const ACCOUNT=/^[a-f0-9]{32}$/i;
const BUCKET=/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
export async function checkPrivatePlatformR2Bucket({env=process.env,fetcher=fetch}={}){
 const account=env.EDUSENTIA_RECOVERY_CF_ACCOUNT_ID,token=env.EDUSENTIA_RECOVERY_CF_API_TOKEN;
 const source=env.EDUSENTIA_RECOVERY_SOURCE_BUCKET,target=env.EDUSENTIA_RECOVERY_TARGET_BUCKET;
 if(!ACCOUNT.test(account||"")||!BUCKET.test(source||"")||!BUCKET.test(target||"")||
    source===target||typeof token!=="string"||token.length<20)
  refuse("RECOVERY_CLOUDFLARE_PROVIDER_CONFIG_INVALID");
 const base="https://api.cloudflare.com/client/v4/accounts/"+account+"/r2/buckets/";
 async function request(path){
  let r,j;
  try{
   r=await fetcher(base+path,{method:"GET",headers:{
    Authorization:"Bearer "+token,Accept:"application/json"
   }});
   if(r?.status!==200)refuse("RECOVERY_CLOUDFLARE_PROVIDER_READ_FAILED");
   j=await r.json();
  }catch{refuse("RECOVERY_CLOUDFLARE_PROVIDER_READ_FAILED");}
  if(j?.success!==true)return refuse("RECOVERY_CLOUDFLARE_PROVIDER_READ_FAILED");
  return j.result;
 }
 const s=await request(source),t=await request(target);
 if(s?.name!==source||t?.name!==target)
  refuse("RECOVERY_CLOUDFLARE_BUCKET_IDENTITY_MISMATCH");
 const managed=await request(target+"/domains/managed");
 const custom=await request(target+"/domains/custom");
 if(managed?.enabled!==false||!Array.isArray(custom?.domains)||custom.domains.length>0)
  refuse("RECOVERY_PLATFORM_BUCKET_MUST_BE_PRIVATE");
 return {providerPrivate:true,sourceBucket:source,targetBucket:target,
  credentialsReadOnlySource:true,liveBucketsNotModified:true};
}
export async function makeTenantR2Adapters({
 env=process.env,tenantId,fetcher=fetch,clientModule
}={}){
 const proof=await checkPrivatePlatformR2Bucket({env,fetcher});
 if(proof.providerPrivate!==true)refuse("RECOVERY_R2_PRIVATE_BUCKET_UNVERIFIED");
 const pair=await mintTenantRecoveryCredentialPair({env,tenantId,fetcher,ttlSeconds:3600});
 let aws=clientModule;
 if(!aws){try{aws=await import("@aws-sdk/client-s3");}
 catch{refuse("RECOVERY_R2_S3_CLIENT_NOT_INSTALLED");}}
 const endpoint="https://"+env.EDUSENTIA_RECOVERY_CF_ACCOUNT_ID+".r2.cloudflarestorage.com";
 function build(session,{writable}={}){
  const client=new aws.S3Client({region:"auto",endpoint,forcePathStyle:true,
   credentials:{accessKeyId:session.accessKeyId,
    secretAccessKey:session.secretAccessKey,sessionToken:session.sessionToken}});
  async function send(Command,args){
   try{return await client.send(new Command({Bucket:session.bucket,...args}));}
   catch(error){
    if(error?.$metadata?.httpStatusCode===404)return null;
    refuse("RECOVERY_R2_AUTHORIZED_S3_OPERATION_FAILED");
   }
  }
  const shared={
   bucketName:session.bucket,
   async head(key){
    const m=await send(aws.HeadObjectCommand,{Key:key});
    return m?{size:Number(m.ContentLength),etag:m.ETag||null,
     contentType:m.ContentType||"application/octet-stream"}:null;
   },
   async get(key){
    const response=await send(aws.GetObjectCommand,{Key:key});
    if(!response||!Number.isSafeInteger(response.ContentLength)||
       response.ContentLength<0||response.ContentLength>512*1024*1024||
       typeof response.Body?.transformToByteArray!=="function")
      refuse("RECOVERY_R2_OBJECT_SIZE_OR_BODY_INVALID");
    const buffer=await response.Body.transformToByteArray();
    if(buffer.length!==response.ContentLength)
      refuse("RECOVERY_R2_OBJECT_READ_INCOMPLETE");
    return buffer;
   },
   async list(prefix){
    // A database archive lives beside, never inside, protected file categories.
    // With a delimiter the entire reserved archive directory is one entry.
    const page=await send(aws.ListObjectsV2Command,{Prefix:prefix,Delimiter:"/",MaxKeys:2});
    if(!page||page.IsTruncated===true)return [{occupied:true}];
    return [...(page.Contents||[]),...(page.CommonPrefixes||[]).filter(
      entry=>entry.Prefix!==prefix+"pg-archives/")];
   }
  };
  if(writable)shared.putNew=async(key,bytes)=>{
   if(!(bytes instanceof Uint8Array)||bytes.length>8*1024*1024)
    refuse("RECOVERY_R2_ARCHIVE_CHUNK_INVALID");
   const saved=await send(aws.PutObjectCommand,{Key:key,Body:bytes,IfNoneMatch:"*"});
   if(!saved)refuse("RECOVERY_R2_ARCHIVE_WRITE_FAILED");
  };
  if(writable)shared.put=async(key,buffer,ContentType)=>{
   if(!(buffer instanceof Uint8Array)||buffer.length>512*1024*1024)
    refuse("RECOVERY_R2_UPLOAD_INVALID");
   // Atomic conditional write protects an isolated tenant's recovered files
   // against a concurrent creator between HeadObject and PutObject. Never
   // overwrite a partially staged recovery or another run's object.
   await send(aws.PutObjectCommand,{Key:key,Body:buffer,
    ContentType:ContentType||"application/octet-stream",IfNoneMatch:"*"});
  };
  return shared;
 }
 return {source:build(pair.sourceSession,{writable:false}),
  target:build(pair.targetSession,{writable:true}),
  providerPrivate:true,sourceReadOnly:true};
}

