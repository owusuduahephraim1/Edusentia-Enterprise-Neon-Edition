/**
 * Mint 900-second, single-tenant-prefix S3 access through Cloudflare's
 * Temporary Credentials API. Only a trusted server holds the parent tokens.
 * https://developers.cloudflare.com/r2/api/s3/temporary-credentials/
 */
import {tenantObjectPrefix} from "./tenant-recovery-scope.mjs";
export class TenantRecoveryR2CredentialRefusal extends Error{
 constructor(code){super(code);this.code=code;this.name="TenantRecoveryR2CredentialRefusal";}
}
const refuse=code=>{throw new TenantRecoveryR2CredentialRefusal(code);};
const ACCOUNT=/^[0-9a-f]{32}$/i;
const BUCKET=/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
export async function mintScopedTenantR2Session({
 env=process.env,tenantId,bucket,parentAccessKeyId,permission,
 ttlSeconds=900,fetcher=fetch
}={}){
 const prefix=tenantObjectPrefix(tenantId);
 const sourceParent=bucket===env.EDUSENTIA_RECOVERY_SOURCE_BUCKET&&parentAccessKeyId===env.EDUSENTIA_RECOVERY_SOURCE_PARENT_ACCESS_KEY_ID;
 const targetParent=bucket===env.EDUSENTIA_RECOVERY_TARGET_BUCKET&&parentAccessKeyId===env.EDUSENTIA_RECOVERY_TARGET_PARENT_ACCESS_KEY_ID;
 // Dedicated pilot tokens are selected by both parent ID and bucket. A
 // configured pair must never fall back to a broader metadata credential.
 const dedicated=env.EDUSENTIA_RECOVERY_SOURCE_PARENT_TOKEN!==undefined||
   env.EDUSENTIA_RECOVERY_TARGET_PARENT_TOKEN!==undefined;
 const token=dedicated?(sourceParent?env.EDUSENTIA_RECOVERY_SOURCE_PARENT_TOKEN:
   targetParent?env.EDUSENTIA_RECOVERY_TARGET_PARENT_TOKEN:null):env.EDUSENTIA_RECOVERY_CF_API_TOKEN;
 if(!ACCOUNT.test(env.EDUSENTIA_RECOVERY_CF_ACCOUNT_ID||"")||
    typeof token!=="string"||
    token.length<20||
    !BUCKET.test(bucket||"")||
    typeof parentAccessKeyId!=="string"||parentAccessKeyId.length<16||
    !["object-read-only","object-read-write"].includes(permission)||
    !Number.isInteger(ttlSeconds)||ttlSeconds<60||ttlSeconds>3600)
  refuse("TENANT_R2_TEMPORARY_CREDENTIAL_CONFIGURATION_INVALID");
 const url="https://api.cloudflare.com/client/v4/accounts/"+
   env.EDUSENTIA_RECOVERY_CF_ACCOUNT_ID+"/r2/temp-access-credentials";
 // Object-level actions are deliberately narrower than object-read-write:
 // the recovery runner never needs DeleteObject, CopyObject or bucket admin.
 // Cloudflare permits either permission or actions, not both.
 const actions=permission==="object-read-write"
   ?["HeadObject","GetObject","ListObjectsV2","PutObject"]
   :["HeadObject","GetObject","ListObjectsV2"];
 const request={bucket,parentAccessKeyId,actions,ttlSeconds,prefixes:[prefix]};
 let response;
 try{response=await fetcher(url,{method:"POST",headers:{
   "Content-Type":"application/json",
   Authorization:"Bearer "+token
 },body:JSON.stringify(request)});}catch{
  refuse("TENANT_R2_CREDENTIAL_PROVIDER_UNAVAILABLE");
 }
 if(response?.status!==200)refuse("TENANT_R2_CREDENTIAL_PROVIDER_REFUSED");
 let parsed;
 try{parsed=await response.json();}catch{refuse("TENANT_R2_CREDENTIAL_PROVIDER_INVALID_RESPONSE");}
 const result=parsed?.result;
 if(parsed?.success!==true||typeof result?.accessKeyId!=="string"||
    typeof result?.secretAccessKey!=="string"||typeof result?.sessionToken!=="string"||
    !result.accessKeyId||!result.secretAccessKey||!result.sessionToken)
  refuse("TENANT_R2_TEMPORARY_CREDENTIALS_INCOMPLETE");
 // Only return privately to the trusted executor. Never send to a browser.
 return Object.freeze({accessKeyId:result.accessKeyId,
  secretAccessKey:result.secretAccessKey,sessionToken:result.sessionToken,
  bucket,prefix,permission,ttlSeconds});
}
export async function mintTenantRecoveryCredentialPair({env=process.env,tenantId,fetcher=fetch,ttlSeconds=900}={}){
 const source=env.EDUSENTIA_RECOVERY_SOURCE_BUCKET;
 const target=env.EDUSENTIA_RECOVERY_TARGET_BUCKET;
 if(!BUCKET.test(source||"")||!BUCKET.test(target||"")||source===target||
    typeof env.EDUSENTIA_RECOVERY_SOURCE_PARENT_ACCESS_KEY_ID!=="string"||
    typeof env.EDUSENTIA_RECOVERY_TARGET_PARENT_ACCESS_KEY_ID!=="string"||
    env.EDUSENTIA_RECOVERY_SOURCE_PARENT_ACCESS_KEY_ID===
     env.EDUSENTIA_RECOVERY_TARGET_PARENT_ACCESS_KEY_ID)
  refuse("TENANT_R2_PARENT_ACCESS_BOUNDARY_INVALID");
 const sourceSession=await mintScopedTenantR2Session({env,tenantId,bucket:source,
  parentAccessKeyId:env.EDUSENTIA_RECOVERY_SOURCE_PARENT_ACCESS_KEY_ID,
  permission:"object-read-only",fetcher,ttlSeconds});
 const targetSession=await mintScopedTenantR2Session({env,tenantId,bucket:target,
  parentAccessKeyId:env.EDUSENTIA_RECOVERY_TARGET_PARENT_ACCESS_KEY_ID,
  permission:"object-read-write",fetcher,ttlSeconds});
 return {sourceSession,targetSession};
}
