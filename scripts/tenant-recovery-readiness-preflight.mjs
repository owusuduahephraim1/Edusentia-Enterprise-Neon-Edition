/**
 * Offline platform recovery configuration preflight.
 * Never prints values, contacts providers, opens DBs or creates buckets.
 * A successful preflight is NOT evidence of a completed disaster recovery.
 */
import {fileURLToPath} from "node:url";
import {resolve} from "node:path";
export const RECOVERY_PREFLIGHT_OPERATIONS=Object.freeze([
 "physical-test","retain-database","restore-retained-database"
]);
const COMMON_SECRETS=Object.freeze([
 "EDUSENTIA_RECOVERY_CF_ACCOUNT_ID",
 "EDUSENTIA_RECOVERY_TARGET_PARENT_TOKEN",
 "EDUSENTIA_RECOVERY_TARGET_PARENT_ACCESS_KEY_ID",
 "EDUSENTIA_RECOVERY_PG_KEY_HEX",
 "EDUSENTIA_RECOVERY_MANIFEST_KEY_HEX"
]);
const SOURCE_SECRETS=Object.freeze([
 "EDUSENTIA_RECOVERY_PLATFORM_URL",
 "EDUSENTIA_RECOVERY_NEON_API_KEY",
 "EDUSENTIA_RECOVERY_CF_API_TOKEN",
 "EDUSENTIA_RECOVERY_SOURCE_PARENT_TOKEN",
 "EDUSENTIA_RECOVERY_SOURCE_PARENT_ACCESS_KEY_ID"
]);
const VALID_TENANT=/^[A-Z]{3}-\d{6}$/;
const UUID=/^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;
export function offlineRecoveryPreflight({env={},operation}={}){
 if(!RECOVERY_PREFLIGHT_OPERATIONS.includes(operation))
   return {ready:false,reason:"UNSUPPORTED_OPERATION",missing:[],checked:0,
    physicalRecoveryVerified:false};
 const keys=operation==="restore-retained-database"?COMMON_SECRETS:
   [...COMMON_SECRETS,...SOURCE_SECRETS];
 const missing=keys.filter(name=>!String(env[name]||"").trim());
 const mismatches=[];
 if(env.EDUSENTIA_RECOVERY_PRIVATE_PROCESSING_APPROVED!=="true")
   mismatches.push("PRIVATE_PROCESSING_APPROVAL_NOT_GRANTED");
 if(!UUID.test(env.EDUSENTIA_RECOVERY_APPROVED_TENANT_ID||""))
   mismatches.push("APPROVED_TENANT_ID_INVALID");
 if(!VALID_TENANT.test(env.EDUSENTIA_RECOVERY_APPROVED_TENANT_CODE||""))
   mismatches.push("APPROVED_TENANT_CODE_INVALID");
 if(env.EDUSENTIA_RECOVERY_TARGET_BUCKET!=="edusentia-platform-recovery")
   mismatches.push("PRIVATE_DESTINATION_BUCKET_NOT_PINNED");
 if(operation!=="restore-retained-database"&&
   !/^ep-[a-z\d-]+\.[a-z\d.-]+\.neon\.tech$/.test(env.EDUSENTIA_RECOVERY_PRODUCTION_HOST||""))
   mismatches.push("PINNED_NEON_PRODUCTION_HOST_MISSING");
 if(env.EDUSENTIA_RECOVERY_PG_KEY_HEX &&
   !/^[a-f\d]{64}$/i.test(env.EDUSENTIA_RECOVERY_PG_KEY_HEX))
   mismatches.push("POSTGRES_ENCRYPTION_KEY_FORMAT_INVALID");
 if(env.EDUSENTIA_RECOVERY_MANIFEST_KEY_HEX &&
   !/^[a-f\d]{64}$/i.test(env.EDUSENTIA_RECOVERY_MANIFEST_KEY_HEX))
   mismatches.push("MANIFEST_AUTH_KEY_FORMAT_INVALID");
 if(env.EDUSENTIA_RECOVERY_PG_KEY_HEX &&
    env.EDUSENTIA_RECOVERY_MANIFEST_KEY_HEX &&
    env.EDUSENTIA_RECOVERY_PG_KEY_HEX.toLowerCase()===env.EDUSENTIA_RECOVERY_MANIFEST_KEY_HEX.toLowerCase())
   mismatches.push("ARCHIVE_AND_MANIFEST_KEYS_MUST_DIFFER");
 return Object.freeze({
  ready:missing.length===0&&mismatches.length===0,
  operation,missing,mismatches,checked:keys.length,
  providerReachabilityVerified:false,realDatabaseRestored:false,
  realFilesRestored:false,applicationAcceptancePassed:false,
  productionReleaseApproved:false
 });
}
if(process.argv[1]&&import.meta.url===new URL("file://"+resolve(process.argv[1])).href){
 const p=offlineRecoveryPreflight({env:process.env,operation:process.env.EDUSENTIA_RECOVERY_PREFLIGHT_OPERATION});
 console.log(JSON.stringify(p)); // only setting NAMES and safe status flags.
 if(!p.ready)process.exitCode=1;
}
