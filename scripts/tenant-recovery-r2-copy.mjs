/** Copies one school's verified files into a separate private recovery R2 bucket. */
import {createHash} from "node:crypto";
import {planTenantIsolatedRecovery,validateProtectedObjectInventory} from "./tenant-recovery-scope.mjs";
export class TenantRecoveryObjectRefusal extends Error{
 constructor(code){super(code);this.code=code;this.name="TenantRecoveryObjectRefusal";}
}
const refuse=code=>{throw new TenantRecoveryObjectRefusal(code);};
const sha=b=>createHash("sha256").update(b).digest("hex");
export async function copyTenantProtectedObjects({
 registered,requested,runId,sourceBucket,recoveryBucket,
 recoveredDatabaseInventory,source,target,confirmedIsolatedDatabaseRestore=false
}={}){
 const plan=planTenantIsolatedRecovery({registered,requested,runId,sourceBucket,recoveryBucket});
 if(confirmedIsolatedDatabaseRestore!==true)
  refuse("RECOVERY_PHYSICAL_ISOLATED_DATABASE_RESTORE_REQUIRED");
 const inventory=validateProtectedObjectInventory(plan.tenantId,recoveredDatabaseInventory);
 if(source?.bucketName!==plan.sourceBucket||target?.bucketName!==plan.recoveryBucket||
    source===target||typeof source.head!=="function"||
    typeof source.get!=="function"||typeof target.head!=="function"||
    typeof target.put!=="function"||typeof target.get!=="function"||
    typeof target.list!=="function")
  refuse("RECOVERY_R2_ISOLATED_BUCKET_ADAPTER_REQUIRED");
 const existing=await target.list(plan.recoveryPrefix);
 if(!Array.isArray(existing))refuse("RECOVERY_R2_TARGET_INVENTORY_INVALID");
 if(existing.length>0)refuse("RECOVERY_R2_TARGET_TENANT_PREFIX_NOT_EMPTY");
 const verified=[];let total=0;
 for(const key of inventory.objectKeys){
  const meta=await source.head(key);
  if(!meta||!Number.isSafeInteger(meta.size)||meta.size<0||meta.size>512*1024*1024)
   refuse("RECOVERY_SOURCE_PROTECTED_OBJECT_MISSING");
  total+=meta.size;
  if(total>5*1024*1024*1024)refuse("RECOVERY_PROTECTED_OBJECT_BYTES_EXCEEDED");
  verified.push({key,meta});
 }
 for(const {key,meta} of verified){
  if(await target.head(key))refuse("RECOVERY_DESTINATION_OBJECT_ALREADY_EXISTS");
  const raw=await source.get(key);
  if(!(raw instanceof Uint8Array)||raw.length!==meta.size)
   refuse("RECOVERY_SOURCE_BYTES_MISMATCH");
  const hash=sha(raw);
  await target.put(key,raw,meta.contentType||"application/octet-stream");
  const after=await target.get(key);
  if(!(after instanceof Uint8Array)||after.length!==raw.length||sha(after)!==hash)
   refuse("RECOVERY_R2_READBACK_CHECKSUM_MISMATCH");
  const sourceAfter=await source.head(key);
  if(!sourceAfter||sourceAfter.size!==meta.size||
     (meta.etag&&sourceAfter.etag!==meta.etag))
   refuse("RECOVERY_SOURCE_CHANGED_DURING_COPY");
 }
 return {status:"ISOLATED_TENANT_R2_BYTES_VERIFIED",tenantCode:plan.tenantCode,
  copiedObjectCount:verified.length,verifiedBytes:total,preservedDatabaseObjectKeys:true,
  productionSourceWrites:false,fullSchoolRecoveryCertified:false,
  applicationRecoveryVerified:false};
}