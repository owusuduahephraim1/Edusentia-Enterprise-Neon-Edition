/**
 * Actual Nipe protected-file recovery into a SEPARATE private R2 bucket.
 * Never writes/deletes source objects, never touches the live R2 bucket.
 * No user's credentials or file content may be logged.
 *
 * Run only on a trusted private recovery executor. AWS SDK v3 is loaded only
 * in the real adapter, so synthetic contract tests need no Cloudflare access.
 */
import {createHash} from "node:crypto";
import {spawn} from "node:child_process";
import {verifyIsolatedTarget} from "./nipe-real-isolated-db-restore.mjs";

const SOURCE="edusentia-enterprise-neon";
const DEST="edusentia-nipe-real-recovery-20261208";
const CATEGORIES=Object.freeze([
 "student-photos","staff-photos","school-branding","report-pdfs",
 "headteacher-signatures","principal-signatures","report-card-templates",
 "certificate-pdfs","certificate-templates"
]);
const APPROVAL="RESTORE-NIPE-R2-TO-ISOLATED-PRIVATE-BUCKET-ONLY";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_OBJECTS=20000,MAX_FILE=512*1024*1024,MAX_TOTAL=5*1024*1024*1024;
const hash=b=>createHash("sha256").update(b).digest("hex");
export class NipePhysicalR2Refusal extends Error{
 constructor(code){super(code);this.code=code;this.name="NipePhysicalR2Refusal";}
}
const refuse=code=>{throw new NipePhysicalR2Refusal(code);};

function validate(env,keys){
 if(env.NIS_REAL_R2_RESTORE_APPROVAL!==APPROVAL||
    env.NIS_R2_RECOVERY_BUCKET_PRIVATE_VERIFIED!=="true"||
    env.NIS_RECOVERY_SOURCE_TENANT_CODE!=="NIS-000001"||
    !UUID.test(env.NIS_RECOVERY_TENANT_ID||"")||
    !UUID.test(env.NIS_RECOVERY_RUN_ID||""))
  refuse("NIS_R2_RECOVERY_AUTHORIZATION_OR_IDENTITY_REFUSED");
 if(!Array.isArray(keys)||keys.length<1||keys.length>MAX_OBJECTS)
  refuse("NIS_R2_RECOVERY_INVENTORY_MISSING");
 const prefix="tenants/"+env.NIS_RECOVERY_TENANT_ID+"/";
 const seen=new Set();
 for(const key of keys){
  if(typeof key!=="string"||key.length>1024||
     !key.startsWith(prefix)||key.includes("\\")||key.includes("\0")||
     /[\u0000-\u001f]/.test(key)||key.split("/").some(x=>!x||x==="."||x==="..")||
     seen.has(key))
   refuse("NIS_R2_RECOVERY_KEY_SCOPE_REFUSED");
  const remainder=key.slice(prefix.length),split=remainder.indexOf("/");
  if(split<=0||split===remainder.length-1||
     !CATEGORIES.includes(remainder.slice(0,split)))
   refuse("NIS_R2_RECOVERY_CATEGORY_SCOPE_REFUSED");
  seen.add(key);
 }
 return {prefix,sourceKeys:[...keys].sort()};
}
function requireAdapter(adapter,name){
 for(const method of ["headBucket","prefixHasObjects","head","get","put"])
  if(typeof adapter?.[method]!=="function")refuse("NIS_R2_"+name+"_ADAPTER_UNAVAILABLE");
 if(adapter.bucketName!==(name==="SOURCE"?SOURCE:DEST))
  refuse("NIS_R2_"+name+"_BUCKET_IDENTITY_REFUSED");
}
function sourceToTargetKey(sourceKey,tenantPrefix,runId){
 // Preserve the exact database-backed R2 object key in the distinct
 // private recovery bucket. A run-specific prefix breaks the restored
 // application's storage.object_metadata references.
 if(!sourceKey.startsWith(tenantPrefix)||!UUID.test(runId))
  refuse("NIS_R2_RECOVERED_KEY_IDENTITY_INVALID");
 return sourceKey;
}
function bytes(input){
 if(input instanceof Uint8Array)return Buffer.from(input);
 if(Buffer.isBuffer(input))return input;
 refuse("NIS_R2_INVALID_SOURCE_BYTES");
}

/**
 * expectedKeys comes from the RECOVERED PostgreSQL storage.object_metadata,
 * not from a ZIP, browser or untrusted caller-supplied category count.
 */
export async function restoreActualNipeProtectedR2({
 env=process.env,expectedKeys,source,target
}={}){
 const {prefix,sourceKeys}=validate(env,expectedKeys);
 requireAdapter(source,"SOURCE");requireAdapter(target,"TARGET");
 if(source===target)refuse("NIS_R2_SOURCE_TARGET_SAME_ADAPTER");
 if(await source.headBucket()!==true||await target.headBucket()!==true)
  refuse("NIS_R2_BUCKET_IDENTITY_UNVERIFIED");
 const outPrefix=prefix;
 if(await target.prefixHasObjects(outPrefix))
  refuse("NIS_R2_RECOVERY_PREFIX_NOT_EMPTY");
 // Validate the entire inventory against the source before writing a byte.
 let declaredTotal=0;
 const inventory=[];
 for(const key of sourceKeys){
  const original=await source.head(key);
  if(!original||!Number.isSafeInteger(original.size)||original.size<0||
     original.size>MAX_FILE)
   refuse("NIS_R2_SOURCE_OBJECT_MISSING_OR_OVERSIZED");
  declaredTotal+=original.size;
  if(declaredTotal>MAX_TOTAL)refuse("NIS_R2_SOURCE_INVENTORY_TOO_LARGE");
  inventory.push({key,original});
 }
 let restored=0,total=0;
 for(const {key,original} of inventory){
  const originalBytes=bytes(await source.get(key,MAX_FILE));
  if(originalBytes.length!==original.size)
   refuse("NIS_R2_SOURCE_SIZE_MISMATCH");
  const digest=hash(originalBytes),destKey=sourceToTargetKey(key,prefix,env.NIS_RECOVERY_RUN_ID);
  if(await target.head(destKey))
   refuse("NIS_R2_RECOVERY_OBJECT_ALREADY_PRESENT");
  await target.put(destKey,originalBytes,original.contentType||"application/octet-stream");
  const readback=bytes(await target.get(destKey,MAX_FILE));
  if(readback.length!==originalBytes.length||hash(readback)!==digest)
   refuse("NIS_R2_RECOVERY_READBACK_CHECKSUM_FAILED");
  const after=await source.head(key);
  if(!after||after.size!==original.size||
     (original.etag&&after.etag!==original.etag))
   refuse("NIS_R2_PRODUCTION_OBJECT_CHANGED_DURING_RECOVERY");
  total+=readback.length;restored++;
 }
 return {
  status:"NIS_ISOLATED_PRIVATE_R2_ACTUAL_FILES_READBACK_VERIFIED",
  expectedFiles:sourceKeys.length,restoredFiles:restored,
  verifiedBytes:total,sourceBucketUntouched:true,
  destinationPrivateBucket:DEST,liveDatabaseUntouched:true,
  appRecoveryVerified:false,fullSchoolRecoveryCertified:false
 };
}

function dbEnv(target){
 return {PATH:process.env.PATH,HOME:process.env.HOME,
  TMP:process.env.TMP,TEMP:process.env.TEMP,...target.env};
}
/** Obtain authoritative protected-key inventory only from the isolated restored DB. */
export async function readNipeRestoredProtectedKeys({
 env=process.env,spawnProcess=spawn
}={}){
 const checked=verifyIsolatedTarget({
  url:env.NIS_ISOLATED_DATABASE_URL,
  projectId:env.NIS_RECOVERY_TARGET_PROJECT_ID,
  branchId:env.NIS_RECOVERY_TARGET_BRANCH_ID,
  protectedBranch:env.NIS_RECOVERY_TARGET_PROTECTED==="true",
  ownerApproval:env.NIS_REAL_DB_RESTORE_APPROVAL
 });
 if(env.NIS_RECOVERY_SOURCE_TENANT_CODE!=="NIS-000001"||
    !UUID.test(env.NIS_RECOVERY_TENANT_ID||""))
  refuse("NIS_R2_RECOVERED_TENANT_IDENTITY_REFUSED");
 const checkSql="SELECT count(*) FROM public.school_settings WHERE tenant_code='NIS-000001'";
 const keysSql="SELECT object_key FROM storage.object_metadata "+
   "WHERE tenant_id='"+env.NIS_RECOVERY_TENANT_ID+"'::uuid AND status='active' "+
   "AND object_key LIKE 'tenants/"+env.NIS_RECOVERY_TENANT_ID+"/%' ORDER BY object_key";
 async function query(sql){
  const proc=spawnProcess("psql",["-X","-A","-t","--no-password",
   "-v","ON_ERROR_STOP=1","-c",sql],{
    env:dbEnv(checked),stdio:["ignore","pipe","pipe"],windowsHide:true
   });
  let data="",bad=false;
  proc.stdout.on("data",chunk=>{
   data+=chunk.toString("utf8");
   if(data.length>32*1024*1024){bad=true;proc.kill();}
  });
  proc.stderr?.resume();
  const code=await new Promise((yes,no)=>{
   proc.once("error",()=>no(new NipePhysicalR2Refusal("NIS_R2_POSTGRES_CLIENT_UNAVAILABLE")));
   proc.once("close",yes);
  });
  if(code!==0||bad)refuse("NIS_R2_RESTORED_DB_QUERY_FAILED");
  return data.trim();
 }
 if(await query(checkSql)!=="1")refuse("NIS_R2_RESTORED_SCHOOL_IDENTITY_MISMATCH");
 const keys=(await query(keysSql)).split("\n").filter(Boolean);
 validate(env,keys);
 return keys;
}
/**
 * Independent provider-side proof of recovery bucket identity and privacy.
 * Caller-supplied flags alone are never enough to authorize real school files.
 */
export async function verifyNipePrivateRecoveryBucket({
 env=process.env,fetcher=fetch
}={}){
 const account=env.NIS_CLOUDFLARE_ACCOUNT_ID,token=env.NIS_CLOUDFLARE_API_TOKEN;
 if(!/^[a-f0-9]{32}$/i.test(account||"")||
    typeof token!=="string"||token.length<20)
  refuse("NIS_R2_PRIVATE_BUCKET_PROVIDER_PROOF_UNAVAILABLE");
 const base="https://api.cloudflare.com/client/v4/accounts/"+account+"/r2/buckets/";
 async function read(path){
  let result;
  try{
   const response=await fetcher(base+path,{
    method:"GET",headers:{Authorization:"Bearer "+token,Accept:"application/json"}
   });
   if(response.status!==200)refuse("NIS_R2_PRIVATE_BUCKET_PROVIDER_CHECK_FAILED");
   result=await response.json();
  }catch{refuse("NIS_R2_PRIVATE_BUCKET_PROVIDER_CHECK_FAILED");}
  if(result?.success!==true)
   refuse("NIS_R2_PRIVATE_BUCKET_PROVIDER_CHECK_FAILED");
  return result.result;
 }
 const source=await read(SOURCE),destination=await read(DEST);
 if(source?.name!==SOURCE||destination?.name!==DEST)
  refuse("NIS_R2_BUCKET_PROVIDER_IDENTITY_MISMATCH");
 const managed=await read(DEST+"/domains/managed");
 const custom=await read(DEST+"/domains/custom");
 if(managed?.enabled!==false||!Array.isArray(custom?.domains)||
    custom.domains.length!==0)
  refuse("NIS_R2_RECOVERY_BUCKET_NOT_PRIVATE");
 return {providerVerified:true,private:true,distinctBuckets:true};
}

async function makeS3Adapters(env){
 if(!/^[a-f0-9]{32}$/i.test(env.NIS_CLOUDFLARE_ACCOUNT_ID||""))
  refuse("NIS_R2_ACCOUNT_ID_MISSING");
 for(const k of ["NIS_R2_SOURCE_ACCESS_KEY_ID","NIS_R2_SOURCE_SECRET_ACCESS_KEY",
  "NIS_R2_TARGET_ACCESS_KEY_ID","NIS_R2_TARGET_SECRET_ACCESS_KEY"])
  if(typeof env[k]!=="string"||env[k].length<16)
   refuse("NIS_R2_PRIVATE_CREDENTIALS_MISSING");
 if(env.NIS_R2_SOURCE_ACCESS_KEY_ID===env.NIS_R2_TARGET_ACCESS_KEY_ID)
  refuse("NIS_R2_SOURCE_AND_TARGET_CREDENTIALS_MUST_DIFFER");
 let aws;
 try{aws=await import("@aws-sdk/client-s3");}
 catch{refuse("NIS_R2_S3_CLIENT_NOT_INSTALLED");}
 const endpoint="https://"+env.NIS_CLOUDFLARE_ACCOUNT_ID+".r2.cloudflarestorage.com";
 function adapter(bucketName,accessKeyId,secretAccessKey){
  const client=new aws.S3Client({region:"auto",endpoint,forcePathStyle:true,
   credentials:{accessKeyId,secretAccessKey}});
  const send=command=>client.send(command);
  return {bucketName,
   async headBucket(){
    try{await send(new aws.HeadBucketCommand({Bucket:bucketName}));return true;}
    catch{return false;}
   },
   async prefixHasObjects(Prefix){
    const x=await send(new aws.ListObjectsV2Command({Bucket:bucketName,Prefix,MaxKeys:1}));
    return !!(x.Contents?.length);
   },
   async head(Key){
    try{
     const x=await send(new aws.HeadObjectCommand({Bucket:bucketName,Key}));
     return {size:Number(x.ContentLength),etag:x.ETag||null,contentType:x.ContentType};
    }catch(error){
     if(error?.$metadata?.httpStatusCode===404)return null;
     refuse("NIS_R2_OBJECT_HEAD_FAILED");
    }
   },
   async get(Key,maxBytes){
    const x=await send(new aws.GetObjectCommand({Bucket:bucketName,Key}));
    if(!Number.isSafeInteger(x.ContentLength)||x.ContentLength>maxBytes)
     refuse("NIS_R2_OBJECT_READ_LIMIT_EXCEEDED");
    if(!x.Body?.transformToByteArray)refuse("NIS_R2_OBJECT_BODY_MISSING");
    const b=await x.Body.transformToByteArray();
    if(b.length>maxBytes)refuse("NIS_R2_OBJECT_READ_LIMIT_EXCEEDED");
    return b;
   },
   async put(Key,Body,ContentType){
    await send(new aws.PutObjectCommand({Bucket:bucketName,Key,Body,ContentType}));
   }
  };
 }
 return {
  source:adapter(SOURCE,env.NIS_R2_SOURCE_ACCESS_KEY_ID,env.NIS_R2_SOURCE_SECRET_ACCESS_KEY),
  target:adapter(DEST,env.NIS_R2_TARGET_ACCESS_KEY_ID,env.NIS_R2_TARGET_SECRET_ACCESS_KEY)
 };
}
/**
 * Credential and empty-destination preflight, before touching the database.
 * Uses the exact same source and private target adapters as the real copy.
 */
export async function preflightNipeRealR2Access({env=process.env}={}){
 if(!UUID.test(env.NIS_RECOVERY_RUN_ID||""))
  refuse("NIS_R2_RECOVERY_RUN_ID_INVALID");
 const {source,target}=await makeS3Adapters(env);
 if(await source.headBucket()!==true||await target.headBucket()!==true)
  refuse("NIS_R2_PRIVATE_S3_CREDENTIALS_OR_BUCKET_UNAVAILABLE");
 if(!UUID.test(env.NIS_RECOVERY_TENANT_ID||""))
  refuse("NIS_R2_RECOVERY_TENANT_ID_INVALID");
 if(await target.prefixHasObjects("tenants/"+env.NIS_RECOVERY_TENANT_ID+"/"))
  refuse("NIS_R2_RECOVERY_PREFIX_NOT_EMPTY");
 return {sourceReadAccessVerified:true,targetPrivateAccessVerified:true,
  recoveryPrefixEmpty:true};
}

/**
 * Actual isolated R2 stage, invoked only after a complete PostgreSQL restore.
 * No SHA or file keys are exposed in program output.
 */
export async function runNipeActualR2Stage({env=process.env}={}){
 if(env.NIS_CONFIRMED_PHYSICAL_DB_RESTORE!=="YES_ISOLATED_ONLY")
  refuse("NIS_R2_PHYSICAL_POSTGRES_RESTORE_PROOF_REQUIRED");
 const proof=await verifyNipePrivateRecoveryBucket({env});
 if(!proof.providerVerified||!proof.private)refuse("NIS_R2_PRIVATE_BUCKET_PROVIDER_PROOF_FAILED");
 const expectedKeys=await readNipeRestoredProtectedKeys({env});
 const adapters=await makeS3Adapters(env);
 return restoreActualNipeProtectedR2({env,expectedKeys,...adapters});
}
