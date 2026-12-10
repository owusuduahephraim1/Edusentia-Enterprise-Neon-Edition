import test from "node:test";
import assert from "node:assert/strict";
import {runSyntheticRecoveryOrchestration}
 from "../scripts/nipe-isolated-recovery-coordinator.mjs";

const ID="b7814d12-3107-42bf-894e-7a0000000001";
function fixture({failAt="",journalFails=false}={}){
 const steps=[],evidence=[];
 const args={
  mode:"SYNTHETIC_TEST_ONLY",runId:ID,
  sourceAttestation:"SYNTHETIC_ARCHIVE_ONLY",
  async preflight(){
   steps.push("preflight");
   if(failAt==="preflight")throw Error("synthetic preflight error");
   return {isolatedRecoveryTarget:true,liveDatabaseWritesDenied:true,
    liveR2WritesDenied:true,externalSideEffectsDisabled:true,
    coverageScope:"synthetic_only"};
  },
  async stageObjects(){
   steps.push("stageObjects");
   if(failAt==="r2")throw Error("synthetic R2 upload error");
   if(failAt==="r2_weak")return {status:"SYNTHETIC_RECOVERY_R2_READBACK_VERIFIED",
    objectsStaged:2,liveBucketTouched:true,realRestorationCertified:false};
   return {status:"SYNTHETIC_RECOVERY_R2_READBACK_VERIFIED",
     objectsStaged:2,liveBucketTouched:false,realRestorationCertified:false};
  },
  async importTables(){
   steps.push("importTables");
   if(failAt==="database")throw Error("synthetic PG foreign key failure");
   return {status:"SYNTHETIC_ISOLATED_TRANSACTION_TEST_COMPLETED",
    committedTables:2,committedRows:3,
    realRestorationCertified:false,productionDatabaseTouched:false};
  },
  async verifyApplication(){
   steps.push("verifyApplication");
   if(failAt==="application")return {readOnlySchoolChecksPassed:false,
    liveNotificationsSent:false,paymentActionsExecuted:false,liveDataModified:false};
   return {readOnlySchoolChecksPassed:true,
    liveNotificationsSent:false,paymentActionsExecuted:false,liveDataModified:false};
  },
  async recordEvent(item){
   if(journalFails)throw Error("SYNTHETIC_JOURNAL_FAILURE");
   steps.push("journal:"+item.phase);
   evidence.push(item);
  }
 };
 return {args,steps,evidence};
}
test("end-to-end orchestration succeeds only with verified R2, committed DB and read-only application check",async()=>{
 const f=fixture();
 const report=await runSyntheticRecoveryOrchestration(f.args);
 assert.equal(report.status,"SYNTHETIC_RECOVERY_ORCHESTRATION_CHECKS_PASSED");
 assert.equal(report.importedTables,2);
 assert.equal(report.importedRows,3);
 assert.equal(report.stagedObjects,2);
 assert.equal(report.productionArchiveUsed,false);
 assert.equal(report.realRestorationCertified,false);
 assert.deepEqual(f.evidence.map(x=>x.phase),[
  "started","preflight_passed","r2_verified","database_import_committed","synthetic_checks_completed"
 ]);
 assert.ok(f.evidence.every(x=>x.realRestorationCertified===false));
 assert.ok(f.steps.indexOf("stageObjects")<f.steps.indexOf("importTables"));
 assert.ok(f.steps.indexOf("importTables")<f.steps.indexOf("verifyApplication"));
});
test("coordinator preflight missing its synthetic-only coverage declaration must fail closed",async()=>{
 const f=fixture();
 f.args.preflight=async()=>({
  isolatedRecoveryTarget:true,liveDatabaseWritesDenied:true,
  liveR2WritesDenied:true,externalSideEffectsDisabled:true
 });
 await assert.rejects(()=>runSyntheticRecoveryOrchestration(f.args),
  /RECOVERY_COORDINATOR_PREFLIGHT_REFUSED/);
 assert.ok(!f.steps.includes("stageObjects"));
 assert.equal(f.evidence.at(-1).phase,"failed");
});
test("R2 failure blocks all database writes and creates a failed journal record",async()=>{
 const f=fixture({failAt:"r2"});
 await assert.rejects(()=>runSyntheticRecoveryOrchestration(f.args),/RECOVERY_COORDINATOR_STAGE_FAILED/);
 assert.ok(!f.steps.includes("importTables"));
 assert.equal(f.evidence.at(-1).phase,"failed");
 assert.equal(f.evidence.at(-1).failureStage,"r2_staging");
 assert.equal(f.evidence.at(-1).databaseTransactionCommitted,false);
});
test("an R2 writer claiming it touched the live bucket is rejected before DB import",async()=>{
 const f=fixture({failAt:"r2_weak"});
 await assert.rejects(()=>runSyntheticRecoveryOrchestration(f.args),
  /RECOVERY_COORDINATOR_R2_VERIFICATION_FAILED/);
 assert.ok(!f.steps.includes("importTables"));
 assert.equal(f.evidence.at(-1).phase,"failed");
});
test("a failed database transaction never reports recovery success, and records staged object cleanup required",async()=>{
 const f=fixture({failAt:"database"});
 await assert.rejects(()=>runSyntheticRecoveryOrchestration(f.args),/RECOVERY_COORDINATOR_STAGE_FAILED/);
 assert.ok(!f.steps.includes("verifyApplication"));
 assert.equal(f.evidence.at(-1).phase,"failed");
 assert.equal(f.evidence.at(-1).failureStage,"database_import");
 assert.equal(f.evidence.at(-1).stagedObjectsPresent,true);
 assert.equal(f.evidence.at(-1).isolatedCleanupReviewRequired,true);
 assert.equal(f.evidence.at(-1).databaseTransactionCommitted,false);
});
test("an application smoke-check failure after DB commit remains failed, not certified",async()=>{
 const f=fixture({failAt:"application"});
 await assert.rejects(()=>runSyntheticRecoveryOrchestration(f.args),
  /RECOVERY_COORDINATOR_APPLICATION_CHECK_FAILED/);
 assert.equal(f.evidence.at(-1).phase,"failed");
 assert.equal(f.evidence.at(-1).databaseTransactionCommitted,true);
 assert.ok(!f.evidence.some(x=>x.phase==="synthetic_checks_completed"));
});
test("no production execution, incorrect run ID or fake provenance can call any adapter",async()=>{
 for(const overrides of [
  {mode:"PRODUCTION"},
  {sourceAttestation:"PRODUCTION_BACKUP_VERIFIED"},
  {runId:"invalid"},
  {preflight:null}
 ]){
  const f=fixture();
  await assert.rejects(()=>runSyntheticRecoveryOrchestration({...f.args,...overrides}));
  assert.equal(f.steps.length,0);
 }
});
test("failed evidence journaling is not permitted to report success",async()=>{
 const f=fixture({journalFails:true});
 await assert.rejects(()=>runSyntheticRecoveryOrchestration(f.args),
  /RECOVERY_COORDINATOR_JOURNAL_FAILED/);
 assert.equal(f.steps.length,0);
});
test("persisted evidence contains no personal records, credentials, or arbitrary exception details",async()=>{
 const f=fixture();
 await runSyntheticRecoveryOrchestration(f.args);
 const journal=JSON.stringify(f.evidence);
 assert.doesNotMatch(journal,/password|postgresql:\/\/|student-fake|SYNTHETIC_CLASS/i);
 assert.equal(f.evidence.every(x=>x.method==="synthetic_isolated_recovery"),true);
});
