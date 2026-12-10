/**
 * One server-only execution of real PostgreSQL + R2 recovery for the school
 * whose identity is resolved against the live platform registry.
 *
 * A completed physical job is not an application disaster-recovery certificate.
 * No source database/R2 writes, no public endpoint, no school secrets.
 */
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {randomUUID} from "node:crypto";
import {
 readTrustedTenantRegistry,fullTenantPostgresRecovery,verifyTenantPostgresTargets
} from "./tenant-full-pg-isolated-executor.mjs";
import {checkPrivatePlatformR2Bucket,makeTenantR2Adapters}
 from "./tenant-recovery-r2-provider.mjs";
import {copyTenantProtectedObjects} from "./tenant-recovery-r2-copy.mjs";
import {attestProductionTenantNeon} from "./tenant-recovery-neon-attest.mjs";
import {inspectRecoveredTenantSql} from "./tenant-recovery-sql-qa.mjs";

const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const APPROVAL="RECOVER-ONE-REGISTERED-TENANT-IN-ISOLATION-ONLY";
export class TenantPhysicalRecoveryRefusal extends Error{
 constructor(code){super(code);this.name="TenantPhysicalRecoveryRefusal";this.code=code;}
}
const refuse=code=>{throw new TenantPhysicalRecoveryRefusal(code);};
export function assertPhysicalRecoveryRuntime(env){
 if(env.EDUSENTIA_RECOVERY_PHYSICAL_APPROVAL!==APPROVAL||
    env.EDUSENTIA_RECOVERY_PRIVATE_PROCESSING_APPROVED!=="true"||
    !UUID.test(env.EDUSENTIA_RECOVERY_RUN_ID||"")||
    !UUID.test(env.EDUSENTIA_RECOVERY_TENANT_ID||"")||
    !/^[A-Z]{3}-\d{6}$/.test(env.EDUSENTIA_RECOVERY_TENANT_CODE||"")||
    env.EDUSENTIA_RECOVERY_DATABASE_NAME!==
     "edusentia_"+env.EDUSENTIA_RECOVERY_TENANT_CODE.toLowerCase().replace("-","_")||
    !/^[a-f0-9]{64}$/i.test(env.EDUSENTIA_RECOVERY_PG_KEY_HEX||""))
  refuse("RECOVERY_PHYSICAL_PRIVATE_RUNNER_NOT_AUTHORIZED");
 return Object.freeze({tenantId:env.EDUSENTIA_RECOVERY_TENANT_ID,
  tenantCode:env.EDUSENTIA_RECOVERY_TENANT_CODE,
  databaseName:env.EDUSENTIA_RECOVERY_DATABASE_NAME});
}
export async function executeTenantPhysicalRecovery({
 env=process.env,readRegistry=readTrustedTenantRegistry,
 validatePgTargets=verifyTenantPostgresTargets,
 attestNeon=attestProductionTenantNeon,
 attestR2=checkPrivatePlatformR2Bucket,
 postgres=fullTenantPostgresRecovery,
 sqlQa=inspectRecoveredTenantSql,
 adapters=makeTenantR2Adapters,
 copy=copyTenantProtectedObjects
}={}){
 const requested=assertPhysicalRecoveryRuntime(env);
 let phase="registry_preflight";
 try{
  const registered=await readRegistry({env,requested});
  validatePgTargets({env,registered,requested});
  phase="neon_provider_source_attestation";
  const providerSource=await attestNeon({env});
  if(providerSource?.providerAttested!==true||providerSource.noNeonWrites!==true)
   refuse("RECOVERY_NEON_PRODUCTION_SOURCE_NOT_ATTESTED");
  phase="r2_private_bucket_provider_preflight";
  const privacy=await attestR2({env});
  if(privacy?.providerPrivate!==true)
   refuse("RECOVERY_PRIVATE_BUCKET_ATTESTATION_FAILED");
  phase="physical_database_export_restore";
  const db=await postgres({env,registered,requested});
  if(db?.status!=="ISOLATED_TENANT_POSTGRES_REAL_RESTORE_VALIDATED"||
     db.tenant.tenantId!==requested.tenantId||
     db.sourceTableCount!==db.restoredTableCount||
     db.restoredSessionsInvalidated!==true)
   refuse("RECOVERY_PHYSICAL_POSTGRES_ATTESTATION_FAILED");
  phase="isolated_tenant_database_continuity";
  const continuity=await sqlQa({env,registered,requested,restored:db});
  if(continuity?.status!=="ISOLATED_TENANT_SQL_CONTINUITY_VERIFIED"||
     continuity.foreignTenantMetadataRows!==0||
     continuity.restoredSessionsInvalidated!==true)
   refuse("RECOVERY_TENANT_SQL_CONTINUITY_FAILED");
  phase="private_r2_copy_readback";
  const scoped=await adapters({env,tenantId:requested.tenantId});
  if(scoped?.providerPrivate!==true||scoped?.sourceReadOnly!==true)
   refuse("RECOVERY_TEMPORARY_CREDENTIALS_NOT_VERIFIED");
  const files=await copy({
   registered,requested,runId:env.EDUSENTIA_RECOVERY_RUN_ID,
   sourceBucket:env.EDUSENTIA_RECOVERY_SOURCE_BUCKET,
   recoveryBucket:env.EDUSENTIA_RECOVERY_TARGET_BUCKET,
   recoveredDatabaseInventory:db.protectedObjectKeys,
   source:scoped.source,target:scoped.target,
   confirmedIsolatedDatabaseRestore:true
  });
  if(files?.status!=="ISOLATED_TENANT_R2_BYTES_VERIFIED"||
     files.copiedObjectCount!==db.protectedObjectKeys.length||
     files.preservedDatabaseObjectKeys!==true||
     files.productionSourceWrites!==false)
   refuse("RECOVERY_PROTECTED_R2_READBACK_FAILED");
  return {
   status:"TENANT_FULL_POSTGRES_R2_PHYSICAL_RECOVERY_VERIFIED_APP_QA_PENDING",
   tenantCode:requested.tenantCode,runId:env.EDUSENTIA_RECOVERY_RUN_ID,
   actualIsolatedPostgresRestored:true,restoredTables:db.restoredTableCount,
   databaseEncryptedArchiveAuthenticated:true,
   actualProtectedR2FilesRestored:true,verifiedR2Objects:files.copiedObjectCount,
   verifiedR2Bytes:files.verifiedBytes,
   schoolDatabaseWasReadOnly:true,liveR2FilesUntouched:true,
   isolatedSqlContinuityVerified:true,
   isolatedApplicationVerified:false,financeWorkflowVerified:false,
   academicWorkflowVerified:false,
   independentRtoRpoAccepted:false,
   fullSchoolRecoveryCertified:false
  };
 }catch(e){
  // No raw DB details, object keys, or credential errors may reach job logs.
  if(e instanceof TenantPhysicalRecoveryRefusal)throw e;
  refuse("RECOVERY_FAILED_AT_"+phase.toUpperCase());
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{
  const report=await executeTenantPhysicalRecovery();
  process.stdout.write(JSON.stringify(report)+"\n");
 }catch(e){
  process.stderr.write((e instanceof TenantPhysicalRecoveryRefusal?e.code:
   "RECOVERY_PHYSICAL_JOB_FAILED")+"\n");
  process.exitCode=1;
 }
}
