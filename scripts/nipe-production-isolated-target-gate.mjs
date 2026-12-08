// Nipe production-backup restore: fail-closed static target policy.
//
// No network, credential, database, storage, or restore operations.
// This policy evaluates evidence only. Even a clean result is never
// an authorization to execute a restore: the production worker must re-check
// verified provider identities and access grants with its own bindings.
import {pathToFileURL} from "node:url";
import {resolve} from "node:path";

export const NIS_LIVE=Object.freeze({
 tenantCode:"NIS-000001",
 neonProjectId:"calm-grass-25059501",
 neonPrimaryBranchId:"br-billowing-sun-b5jctvmk",
 neonLiveDatabase:"edusentia_nis_000001"
});

const safeString=value=>typeof value==="string"&&value.length>0;
const safeKey=value=>safeString(value)&&/^[a-z0-9][a-z0-9_-]{2,127}$/.test(value);
const isTrue=value=>value===true;
const integer=value=>Number.isSafeInteger(value)&&value>=0;

export function assessProductionRestoreTarget(plan){
 const problems=[];
 const requireCheck=(condition,code)=>{if(!condition)problems.push(code)};
 if(!plan||typeof plan!=="object"||Array.isArray(plan))
  return {status:"BLOCKED",reasons:["PLAN_MISSING"],restoreAuthorized:false};
 const object=value=>value&&typeof value==="object"&&!Array.isArray(value)?value:{};
 const source=object(plan.source),target=object(plan.target),storage=object(plan.storage),
  runtime=object(plan.runtime),approval=object(plan.approval),coverage=object(plan.coverage);
 let noSecrets="";
 try{noSecrets=JSON.stringify(plan);}
 catch{return {status:"BLOCKED",reasons:["PLAN_NOT_JSON_SERIALIZABLE"],restoreAuthorized:false};}
 // This evaluator is never a vehicle for transmitting actual connection URLs.
 // All runtime secrets must be passed to a separately reviewed Worker secret store.
 requireCheck(!/postgres(?:ql)?:\/\/|(?:password|secret|token|connection.?string|private.?key)\s*["':=]/i.test(noSecrets),
  "CREDENTIALS_IN_PLAN_REFUSED");

 requireCheck(source.tenantCode===NIS_LIVE.tenantCode,"SOURCE_TENANT_MISMATCH");
 requireCheck(source.neonProjectId===NIS_LIVE.neonProjectId,"SOURCE_PROJECT_MISMATCH");
 requireCheck(source.neonBranchId===NIS_LIVE.neonPrimaryBranchId,"SOURCE_BRANCH_MISMATCH");
 requireCheck(source.databaseName===NIS_LIVE.neonLiveDatabase,"SOURCE_DATABASE_MISMATCH");
 requireCheck(source.kind==="production_nisb2_verified_backup","REAL_BACKUP_NOT_VERIFIED");
 requireCheck(safeKey(source.backupId)&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(source.backupId),
  "BACKUP_ID_MISSING");
 requireCheck(source.verificationStatus==="passed","BACKUP_INTEGRITY_UNCONFIRMED");

 requireCheck(target.neonProjectId===NIS_LIVE.neonProjectId,"TARGET_NOT_IN_EXISTING_PRODUCTION_PROJECT");
 requireCheck(safeKey(target.neonBranchId)&&target.neonBranchId!==NIS_LIVE.neonPrimaryBranchId,
  "LIVE_BRANCH_OR_UNSET");
 requireCheck(target.parentBranchId===NIS_LIVE.neonPrimaryBranchId,
  "TARGET_NOT_CHILD_OF_PRODUCTION");
 requireCheck(safeString(target.branchName)&&/^recovery\/nipe-real-[a-z0-9-]+$/.test(target.branchName),
  "RECOVERY_BRANCH_NAME_INVALID");
 requireCheck(target.protected===true&&target.state==="ready","RECOVERY_BRANCH_NOT_PROTECTED_AND_READY");
 requireCheck(safeString(target.databaseName)&&
  /^edusentia_nis_real_recovery_[0-9]{8}$/.test(target.databaseName)&&
  target.databaseName!==NIS_LIVE.neonLiveDatabase,"TARGET_DATABASE_INVALID");
 requireCheck(target.userTablesBeforeRestore===0&&target.emptyTargetIndependentlyChecked===true,
  "TARGET_NOT_INDEPENDENTLY_VERIFIED_EMPTY");
 requireCheck(target.providerIdentityVerified===true,"NEON_PROVIDER_IDENTITY_UNVERIFIED");

 requireCheck(storage.sameExistingCloudflareAccount===true,"RECOVERY_STORAGE_WRONG_ACCOUNT");
 requireCheck(safeString(storage.productionBucketId)&&safeString(storage.recoveryBucketId)&&
  storage.productionBucketId!==storage.recoveryBucketId,"RECOVERY_R2_BUCKET_NOT_SEPARATE");
 requireCheck(storage.targetBucketIdentityVerified===true,"RECOVERY_R2_BUCKET_UNVERIFIED");
 requireCheck(isTrue(storage.recoveryBindingCannotWriteLiveBucket)&&isTrue(storage.recoveryBindingCannotDeleteLiveBucket),
  "PRODUCTION_R2_WRITE_ACCESS_NOT_DENIED");

 requireCheck(runtime.notificationsDisabled===true&&runtime.emailDisabled===true&&
  runtime.smsDisabled===true&&runtime.webhooksDisabled===true&&
  runtime.paymentsDisabled===true&&runtime.scheduledJobsDisabled===true,
  "LIVE_OUTBOUND_SIDE_EFFECTS_NOT_BLOCKED");
 requireCheck(runtime.publicSchoolTrafficDisabled===true,
  "RECOVERY_RUNTIME_ACCESS_NOT_ISOLATED");
 requireCheck(runtime.productionReleasePinned===true,
  "RECOVERY_RUNTIME_RELEASE_NOT_PINNED");

 requireCheck(approval.ownerAuthorized===true&&approval.adminMfaVerified===true&&
  approval.scope==="isolated_real_nipe_restore","RESTORE_APPROVAL_MISSING");
 requireCheck(safeString(approval.expiresAt)&&Number.isFinite(Date.parse(approval.expiresAt))&&
   Date.parse(approval.expiresAt)>Date.now(),"RESTORE_APPROVAL_EXPIRED");

 requireCheck(coverage.fullSchoolArchiveComplete===true &&
  Array.isArray(coverage.excludedRequiredDatasets)&&
  coverage.excludedRequiredDatasets.length===0,
  "FULL_SCHOOL_BACKUP_COVERAGE_INCOMPLETE");
 requireCheck(coverage.databaseLoaderCoverageVerified===true,"RESTORE_LOADER_COVERAGE_UNVERIFIED");
 requireCheck(coverage.r2ObjectInventoryComplete===true,"PROTECTED_FILES_NOT_ACCOUNTED");
 requireCheck(coverage.financeReconciliationReady===true,"FINANCE_RECOVERY_NOT_VERIFIED");

 // A static plan cannot prove the provider permissions, actual image transfer,
 // or recovery result, even if all asserted conditions are true.
 return {
  status:problems.length===0?"ELIGIBLE_FOR_INDEPENDENT_REVIEW":"BLOCKED",
  reasons:problems,
  restoreAuthorized:false,
  actualDatabaseRestored:false,
  certified:false
 };
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 process.stdout.write(JSON.stringify(assessProductionRestoreTarget({}),null,2)+"\n");
 process.exitCode=2;
}
