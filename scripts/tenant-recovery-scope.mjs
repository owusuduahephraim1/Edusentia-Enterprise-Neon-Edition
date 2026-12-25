/** Immutable tenant-isolation contract for platform recovery. No production writes. */
export const PROTECTED_CATEGORIES=Object.freeze([
 "student-photos","staff-photos","school-branding","report-pdfs",
 "headteacher-signatures","principal-signatures","report-card-templates",
 "certificate-pdfs","certificate-templates",
 // Historical encrypted backups are copied read-only into isolation for
 // continuity, never reconciled/deleted by the legacy live-restore operation.
 "system-backups"
]);
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE=/^[A-Z]{3}-\d{6}$/;
export class TenantRecoveryScopeRefusal extends Error{
 constructor(code){super(code);this.name="TenantRecoveryScopeRefusal";this.code=code;}
}
const refuse=code=>{throw new TenantRecoveryScopeRefusal(code);};
export function tenantDatabaseForCode(code){
 if(typeof code!=="string"||!CODE.test(code))refuse("RECOVERY_TENANT_CODE_INVALID");
 return "edusentia_"+code.toLowerCase().replace("-","_");
}
export function assertActiveTenantRegistryBinding(registered,requested){
 if(!registered||!requested||!UUID.test(registered.tenant_id||"")||
    !UUID.test(requested.tenantId||"")||
    registered.tenant_id.toLowerCase()!==requested.tenantId.toLowerCase())
  refuse("RECOVERY_TENANT_REGISTRY_ID_MISMATCH");
 if(typeof registered.tenant_code!=="string"||!CODE.test(registered.tenant_code)||
    registered.tenant_code!==requested.tenantCode||
    registered.database_name!==requested.databaseName||
    registered.database_name!==tenantDatabaseForCode(registered.tenant_code))
  refuse("RECOVERY_TENANT_REGISTRY_ROUTE_MISMATCH");
 if(registered.status!=="active"||registered.database_state!=="isolated_ready")
  refuse("RECOVERY_TENANT_NOT_ACTIVE_AND_ISOLATED");
 return Object.freeze({tenantId:registered.tenant_id.toLowerCase(),
  tenantCode:registered.tenant_code,databaseName:registered.database_name});
}
export function tenantObjectPrefix(tenantId){
 if(typeof tenantId!=="string"||!UUID.test(tenantId))refuse("RECOVERY_TENANT_ID_INVALID");
 return "tenants/"+tenantId.toLowerCase()+"/";
}
export function validateProtectedObjectInventory(tenantId,objectKeys){
 if(!Array.isArray(objectKeys)||objectKeys.length>20000)
  refuse("RECOVERY_PROTECTED_INVENTORY_INVALID");
 const prefix=tenantObjectPrefix(tenantId),seen=new Set(),categories=new Set(PROTECTED_CATEGORIES);
 for(const key of objectKeys){
  if(typeof key!=="string"||key.length>1024||!key.startsWith(prefix)||
     /[\\\x00-\x1f\x7f]/.test(key)||key.split("/").some(x=>x==="."||x===".."||x==="")||seen.has(key))
    refuse("RECOVERY_CROSS_TENANT_OR_UNSAFE_OBJECT_KEY");
  const remainder=key.slice(prefix.length),category=remainder.split("/")[0];
  if(!categories.has(category)||!remainder.includes("/")||remainder.endsWith("/"))
    refuse("RECOVERY_UNSUPPORTED_PROTECTED_CATEGORY");
  seen.add(key);
 }
 return Object.freeze({tenantPrefix:prefix,objectKeys:Object.freeze([...seen].sort()),count:seen.size});
}
export function planTenantIsolatedRecovery({registered,requested,runId,sourceBucket,recoveryBucket}){
 const tenant=assertActiveTenantRegistryBinding(registered,requested);
 if(typeof runId!=="string"||!UUID.test(runId))refuse("RECOVERY_RUN_ID_INVALID");
 if(typeof sourceBucket!=="string"||!/^[-a-z0-9]{3,63}$/.test(sourceBucket)||
    typeof recoveryBucket!=="string"||!/^[-a-z0-9]{3,63}$/.test(recoveryBucket)||
    sourceBucket===recoveryBucket)
  refuse("RECOVERY_ISOLATED_BUCKET_REQUIRED");
 const prefix=tenantObjectPrefix(tenant.tenantId);
 return Object.freeze({...tenant,runId:runId.toLowerCase(),sourceBucket,recoveryBucket,
  sourcePrefix:prefix,recoveryPrefix:prefix,originalKeysPreserved:true,
  sourceDatabaseReadOnly:true,productionR2WritesAllowed:false,
  requiresIndependentApplicationQA:true,fullSchoolRecoveryCertified:false});
}