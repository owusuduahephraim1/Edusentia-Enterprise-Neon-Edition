import test from "node:test";
import assert from "node:assert/strict";
import {assessProductionRestoreTarget,NIS_LIVE} from "../scripts/nipe-production-isolated-target-gate.mjs";

function candidate(){
 return {
  source:{
   tenantCode:NIS_LIVE.tenantCode,neonProjectId:NIS_LIVE.neonProjectId,
   neonBranchId:NIS_LIVE.neonPrimaryBranchId,databaseName:NIS_LIVE.neonLiveDatabase,
   kind:"production_nisb2_verified_backup",
   backupId:"ae0773aa-fb8d-4b54-bf3e-b207e5ec9d96",verificationStatus:"passed"
  },
  target:{
   neonProjectId:NIS_LIVE.neonProjectId,neonBranchId:"br-isolated-test-b5jctvmk",
   parentBranchId:NIS_LIVE.neonPrimaryBranchId,
   branchName:"recovery/nipe-real-20261208",protected:true,state:"ready",
   databaseName:"edusentia_nis_real_recovery_20261208",
   userTablesBeforeRestore:0,emptyTargetIndependentlyChecked:true,providerIdentityVerified:true
  },
  storage:{
   sameExistingCloudflareAccount:true,
   productionBucketId:"live-school-objects",recoveryBucketId:"nipe-restore-isolated-objects",
   targetBucketIdentityVerified:true,
   recoveryBindingCannotWriteLiveBucket:true,recoveryBindingCannotDeleteLiveBucket:true
  },
  runtime:{
   notificationsDisabled:true,emailDisabled:true,smsDisabled:true,
   webhooksDisabled:true,paymentsDisabled:true,scheduledJobsDisabled:true,
   publicSchoolTrafficDisabled:true,productionReleasePinned:true
  },
  approval:{
   ownerAuthorized:true,adminMfaVerified:true,scope:"isolated_real_nipe_restore",
   expiresAt:"2099-12-08T23:59:59.000Z"
  },
  coverage:{
   fullSchoolArchiveComplete:true,excludedRequiredDatasets:[],
   databaseLoaderCoverageVerified:true,r2ObjectInventoryComplete:true,financeReconciliationReady:true
  }
 };
}
function isBlocked(change,expected){
 const input=candidate();change(input);
 const output=assessProductionRestoreTarget(input);
 assert.equal(output.status,"BLOCKED");
 assert.equal(output.restoreAuthorized,false);
 assert.equal(output.certified,false);
 assert.ok(output.reasons.includes(expected),"Missing expected fail-closed reason "+expected);
}
test("never authorizes a restore, even when all input metadata seems valid",()=>{
 const out=assessProductionRestoreTarget(candidate());
 assert.equal(out.status,"ELIGIBLE_FOR_INDEPENDENT_REVIEW");
 assert.equal(out.restoreAuthorized,false);
 assert.equal(out.actualDatabaseRestored,false);
 assert.equal(out.certified,false);
});
test("denies production target, wrong project, wrong branch parent or unprotected branch",()=>{
 isBlocked(p=>{p.target.neonBranchId=NIS_LIVE.neonPrimaryBranchId},"LIVE_BRANCH_OR_UNSET");
 isBlocked(p=>{p.target.databaseName=NIS_LIVE.neonLiveDatabase},"TARGET_DATABASE_INVALID");
 isBlocked(p=>{p.target.neonProjectId="damp-bird-25634962"},"TARGET_NOT_IN_EXISTING_PRODUCTION_PROJECT");
 isBlocked(p=>{p.target.parentBranchId="br-other"},"TARGET_NOT_CHILD_OF_PRODUCTION");
 isBlocked(p=>{p.target.protected=false},"RECOVERY_BRANCH_NOT_PROTECTED_AND_READY");
 isBlocked(p=>{p.target.userTablesBeforeRestore=1},"TARGET_NOT_INDEPENDENTLY_VERIFIED_EMPTY");
 isBlocked(p=>{p.target.providerIdentityVerified=false},"NEON_PROVIDER_IDENTITY_UNVERIFIED");
});
test("denies any shared R2 bucket or missing no-live-write guarantees",()=>{
 isBlocked(p=>{p.storage.recoveryBucketId=p.storage.productionBucketId},"RECOVERY_R2_BUCKET_NOT_SEPARATE");
 isBlocked(p=>{p.storage.recoveryBindingCannotDeleteLiveBucket=false},"PRODUCTION_R2_WRITE_ACCESS_NOT_DENIED");
 isBlocked(p=>{p.storage.recoveryBindingCannotWriteLiveBucket=false},"PRODUCTION_R2_WRITE_ACCESS_NOT_DENIED");
 isBlocked(p=>{p.storage.targetBucketIdentityVerified=false},"RECOVERY_R2_BUCKET_UNVERIFIED");
 isBlocked(p=>{p.storage.sameExistingCloudflareAccount=false},"RECOVERY_STORAGE_WRONG_ACCOUNT");
});
test("denies payment/webhook/notification side effects and public traffic",()=>{
 for(const name of ["notificationsDisabled","emailDisabled","smsDisabled","webhooksDisabled","paymentsDisabled","scheduledJobsDisabled"]){
  isBlocked(p=>{p.runtime[name]=false},"LIVE_OUTBOUND_SIDE_EFFECTS_NOT_BLOCKED");
 }
 isBlocked(p=>{p.runtime.publicSchoolTrafficDisabled=false},"RECOVERY_RUNTIME_ACCESS_NOT_ISOLATED");
});
test("denies missing finance and archive coverage, even if production finance tables currently have no rows",()=>{
 isBlocked(p=>{p.coverage.fullSchoolArchiveComplete=false},"FULL_SCHOOL_BACKUP_COVERAGE_INCOMPLETE");
 isBlocked(p=>{p.coverage.excludedRequiredDatasets=["finance.payments"]},"FULL_SCHOOL_BACKUP_COVERAGE_INCOMPLETE");
 isBlocked(p=>{p.coverage.financeReconciliationReady=false},"FINANCE_RECOVERY_NOT_VERIFIED");
 isBlocked(p=>{p.coverage.databaseLoaderCoverageVerified=false},"RESTORE_LOADER_COVERAGE_UNVERIFIED");
});
test("denies unapproved or expired owner consent",()=>{
 isBlocked(p=>{p.approval.ownerAuthorized=false},"RESTORE_APPROVAL_MISSING");
 isBlocked(p=>{p.approval.adminMfaVerified=false},"RESTORE_APPROVAL_MISSING");
 isBlocked(p=>{p.approval.expiresAt="2025-01-01T00:00:00Z"},"RESTORE_APPROVAL_EXPIRED");
});
test("never log or accept secrets/connection strings inside a static plan",()=>{
 isBlocked(p=>{p.connectionString="postgresql://user:secret@example.com/db"},"CREDENTIALS_IN_PLAN_REFUSED");
 const data=JSON.stringify(assessProductionRestoreTarget({...candidate(),password:"hidden"}));
 assert.doesNotMatch(data,/hidden|password|postgresql/);
});
test("malformed nested objects and unserializable payloads fail closed",()=>{
 for(const field of ["source","target","storage","runtime","approval","coverage"]){
  const p=candidate();p[field]=null;
  const result=assessProductionRestoreTarget(p);
  assert.equal(result.status,"BLOCKED");
  assert.equal(result.restoreAuthorized,false);
 }
 const cyclic=candidate();cyclic.loop=cyclic;
 const result=assessProductionRestoreTarget(cyclic);
 assert.equal(result.status,"BLOCKED");
 assert.deepEqual(result.reasons,["PLAN_NOT_JSON_SERIALIZABLE"]);
});
test("empty or malformed plan is always denied without executing IO",()=>{
 assert.deepEqual(assessProductionRestoreTarget(null),{status:"BLOCKED",reasons:["PLAN_MISSING"],restoreAuthorized:false});
 const result=assessProductionRestoreTarget({});
 assert.equal(result.status,"BLOCKED");
 assert.equal(result.restoreAuthorized,false);
 assert.ok(result.reasons.length>8);
});
