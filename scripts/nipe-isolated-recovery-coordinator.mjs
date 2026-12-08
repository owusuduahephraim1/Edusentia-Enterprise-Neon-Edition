/**
 * Isolated recovery orchestration prototype, synthetic-only, no network.
 *
 * Its injected adapters run in a caller-controlled test environment. The
 * coordinator never accepts production mode, actual Nipe credentials, a Neon
 * connection string, an R2 binding, or raw personal records.
 *
 * PostgreSQL and R2 do not share an atomic transaction. Therefore objects are
 * uploaded and read-back verified to a dedicated prefix BEFORE the isolated
 * PostgreSQL transaction. Any failure remains FAILED, with isolated staged
 * objects requiring an explicit cleanup workflow, never a 'passed' badge.
 *
 * A recorded synthetic success can NEVER assert actual Nipe recovery.
 */
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TABLE_MAX=300;
const OBJECT_MAX=20_000;
const ROW_MAX=10_000_000;
export class RecoveryCoordinatorRefusal extends Error{
 constructor(code){super(code);this.code=code;this.name="RecoveryCoordinatorRefusal";}
}
const refuse=code=>{throw new RecoveryCoordinatorRefusal(code);};
const count=(v,limit)=>Number.isSafeInteger(v)&&v>=0&&v<=limit;

export async function runSyntheticRecoveryOrchestration({
 mode,runId,sourceAttestation,preflight,stageObjects,importTables,
 verifyApplication,recordEvent
}={}){
 if(mode!=="SYNTHETIC_TEST_ONLY")refuse("PRODUCTION_RECOVERY_COORDINATOR_DISABLED");
 if(typeof runId!=="string"||!UUID.test(runId))refuse("RECOVERY_COORDINATOR_RUN_ID_INVALID");
 if(sourceAttestation!=="SYNTHETIC_ARCHIVE_ONLY")
  refuse("PRODUCTION_SOURCE_NOT_ELIGIBLE");
 for(const adapter of [preflight,stageObjects,importTables,verifyApplication,recordEvent])
  if(typeof adapter!=="function")refuse("RECOVERY_COORDINATOR_ADAPTER_MISSING");
 const emit=async(phase,metadata={})=>{
  // Do not copy any object/record/credential from lower-level adapters into
  // the evidence journal. Only machine-authored phases and bounded integers.
  await recordEvent({runId,phase,method:"synthetic_isolated_recovery",...metadata,
    realRestorationCertified:false});
 };
 let staged=false,databaseCommitted=false,phase="begin";
 try{
  await emit("started");
  phase="preflight";
  const security=await preflight();
  if(!security||security.isolatedRecoveryTarget!==true||
     security.liveDatabaseWritesDenied!==true||
     security.liveR2WritesDenied!==true||
     security.externalSideEffectsDisabled!==true||
     security.coverageScope==="production_full")
   refuse("RECOVERY_COORDINATOR_PREFLIGHT_REFUSED");
  await emit("preflight_passed");

  phase="r2_staging";
  const objects=await stageObjects();
  if(objects?.status!=="SYNTHETIC_RECOVERY_R2_READBACK_VERIFIED"||
     !count(objects.objectsStaged,OBJECT_MAX)||
     objects.liveBucketTouched!==false||
     objects.realRestorationCertified!==false)
    refuse("RECOVERY_COORDINATOR_R2_VERIFICATION_FAILED");
  staged=objects.objectsStaged>0;
  await emit("r2_verified",{verifiedObjects:objects.objectsStaged});

  phase="database_import";
  const database=await importTables();
  if(database?.status!=="SYNTHETIC_ISOLATED_TRANSACTION_TEST_COMPLETED"||
     !count(database.committedTables,TABLE_MAX)||
     !count(database.committedRows,ROW_MAX)||
     database.realRestorationCertified!==false||
     database.productionDatabaseTouched!==false)
    refuse("RECOVERY_COORDINATOR_DB_VERIFICATION_FAILED");
  databaseCommitted=true;
  await emit("database_import_committed",{checkedTables:database.committedTables,
    checkedRows:database.committedRows});

  phase="application_checks";
  const application=await verifyApplication();
  if(!application||application.readOnlySchoolChecksPassed!==true||
     application.liveNotificationsSent!==false||
     application.paymentActionsExecuted!==false||
     application.liveDataModified!==false)
    refuse("RECOVERY_COORDINATOR_APPLICATION_CHECK_FAILED");
  await emit("synthetic_checks_completed",{checkedTables:database.committedTables,
    verifiedObjects:objects.objectsStaged});
  return {
   status:"SYNTHETIC_RECOVERY_ORCHESTRATION_CHECKS_PASSED",
   runId,
   stagedObjects:objects.objectsStaged,
   importedTables:database.committedTables,
   importedRows:database.committedRows,
   productionArchiveUsed:false,actualNipeDatabaseRestored:false,
   actualNipeStorageRestored:false,realRestorationCertified:false
  };
 }catch(error){
  const code=error instanceof RecoveryCoordinatorRefusal?error.code:
   "RECOVERY_COORDINATOR_STAGE_FAILED";
  try{
   await emit("failed",{
    failureStage:phase,
    stagedObjectsPresent:staged,
    databaseTransactionCommitted:databaseCommitted,
    isolatedCleanupReviewRequired:staged
   });
  }catch{
   // A broken journal is a hard failure too. No subsequent action is allowed.
   refuse("RECOVERY_COORDINATOR_JOURNAL_FAILED");
  }
  refuse(code);
 }
}
