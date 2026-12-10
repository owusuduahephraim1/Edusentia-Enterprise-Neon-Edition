import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {
 checkAllInOneRecoveryInputs,runAllInOneNipeRecovery,verifyNipeNeonBranchIsolation
} from "../scripts/nipe-all-in-one-genuine-isolated-recovery.mjs";
const env=()=>({
 NIS_RECOVERY_EXECUTOR_APPROVAL:"RUN-NIPE-GENUINE-ISOLATED-FULL-SCHOOL-RECOVERY-ONLY",
 NIS_RECOVERY_SOURCE_TENANT_CODE:"NIS-000001",
 NIS_RECOVERY_TENANT_ID:"11111111-2222-4333-8444-555555555555",
 NIS_RECOVERY_TARGET_PROJECT_ID:"calm-grass-25059501",
 NIS_RECOVERY_TARGET_BRANCH_ID:"br-morning-block-b5d9nn4y",
 NIS_RECOVERY_TARGET_PROTECTED:"true",
 NIS_PRODUCTION_SOURCE_BRANCH_ID:"br-billowing-sun-b5jctvmk",
 NIS_R2_RECOVERY_BUCKET_PRIVATE_VERIFIED:"true",
 NIS_PRODUCTION_SOURCE_URL:"postgresql://nipe_backup_readonly:synthetic-pass-only@ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech/edusentia_nis_000001?sslmode=require",
 NIS_ISOLATED_DATABASE_URL:"postgresql://nipe_isolated_restore_20261208:synthetic-pass-only@ep-soft-snow-b5pdbtl4.c-7.us-east-2.aws.neon.tech/edusentia_nis_real_recovery_20261208?sslmode=require",
 NIS_NEON_API_KEY:"SYNTHETIC-neon-test-key-only",
 NIS_FULL_PG_KEY_HEX:"a".repeat(64),
 NIS_R2_SOURCE_ACCESS_KEY_ID:"SYNTHETIC-source-key-only",
 NIS_R2_SOURCE_SECRET_ACCESS_KEY:"SYNTHETIC-source-secret-only",
 NIS_R2_TARGET_ACCESS_KEY_ID:"SYNTHETIC-target-key-only",
 NIS_R2_TARGET_SECRET_ACCESS_KEY:"SYNTHETIC-target-secret-only",
 NIS_CLOUDFLARE_ACCOUNT_ID:"b".repeat(32),
 NIS_CLOUDFLARE_API_TOKEN:"SYNTHETIC-private-bucket-token-only",
 NIS_RECOVERY_PRIVATE_DIR:"/tmp/nipe-synthetic-recovery"
});
const deps=()=>({
 exportDb:async()=>({encryptedArtifactVerified:true,archiveSha256:"e".repeat(64)}),
 restoreDb:async()=>({
  status:"NIS_ISOLATED_DATABASE_ONLY_RESTORED_R2_AND_APP_PENDING",
  verifiedSchemaTables:289,actualSchoolDatabaseRestored:true,
  restoredLiveAuthSessions:0,restoredLiveLoginChallenges:0
 }),
 restoreR2:async()=>({
  status:"NIS_ISOLATED_PRIVATE_R2_ACTUAL_FILES_READBACK_VERIFIED",
  expectedFiles:3,restoredFiles:3,sourceBucketUntouched:true
 }),
 verifyPrivateR2:async()=>({private:true,providerVerified:true}),
 verifyNeon:async()=>({providerVerified:true,targetProtected:true}),
 verifySource:async()=>({qualifiedForIsolatedPgDumpAttempt:true,sourceCatalogAudited:true}),
 verifySql:async()=>({sqlBranchIdentityVerified:true,
  sourceBranchId:"br-billowing-sun-b5jctvmk",
  targetBranchId:"br-morning-block-b5d9nn4y",serverSettingContext:"postmaster"}),
 verifyR2Access:async()=>({
  sourceReadAccessVerified:true,targetPrivateAccessVerified:true,recoveryPrefixEmpty:true
 }),
 createDir:async()=>undefined,
 runId:randomUUID()
});
test("single-call recovery performs every required physical stage in order",async()=>{
 const order=[],mock=deps();
 for(const name of ["verifySql","verifySource","verifyNeon","verifyPrivateR2","verifyR2Access","exportDb","restoreDb","restoreR2"]){
  const fn=mock[name];mock[name]=async(...args)=>{order.push(name);return fn(...args);};
 }
 const result=await runAllInOneNipeRecovery({env:env(),...mock});
 assert.deepEqual(order,["verifySql","verifySource","verifyNeon","verifyPrivateR2","verifyR2Access","exportDb","restoreDb","restoreR2"]);
 assert.equal(result.actualSchoolDatabaseRestored,true);
 assert.equal(result.physicallyRestoredAndVerifiedFiles,3);
 assert.equal(result.applicationRecoveryVerified,false);
 assert.equal(result.realRestorationCertified,false);
});
test("missing real recovery credentials prevents even a read-only export",async()=>{
 const e=env();delete e.NIS_CLOUDFLARE_API_TOKEN;
 assert.throws(()=>checkAllInOneRecoveryInputs(e),/NIS_ONE_PASS_RECOVERY_SERVER_SECRETS_UNAVAILABLE/);
 let called=false;
 await assert.rejects(()=>runAllInOneNipeRecovery({
  env:e,...deps(),exportDb:async()=>{called=true;}
 }),/NIS_ONE_PASS_RECOVERY_SERVER_SECRETS_UNAVAILABLE/);
 assert.equal(called,false);
});
test("Cloudflare private bucket proof is a hard prerequisite before PostgreSQL starts",async()=>{
 let started=false;
 await assert.rejects(()=>runAllInOneNipeRecovery({
  env:env(),...deps(),verifyPrivateR2:async()=>({private:false,providerVerified:false}),
  exportDb:async()=>{started=true;}
 }),/NIS_ONE_PASS_R2_PRIVATE_BUCKET_NOT_ATTESTED/);
 assert.equal(started,false);
});
test("wrong protected branch or school identity are refused",()=>{
 for(const field of ["NIS_RECOVERY_SOURCE_TENANT_CODE","NIS_RECOVERY_TARGET_BRANCH_ID"]){
  const e=env();e[field]="OTHER";
  assert.throws(()=>checkAllInOneRecoveryInputs(e),/NIS_ONE_PASS_RECOVERY_APPROVAL_OR_TARGET_INVALID/);
 }
});
test("DB-only result cannot continue to R2 or be accepted as full recovery",async()=>{
 let r2Called=false;
 await assert.rejects(()=>runAllInOneNipeRecovery({
  env:env(),...deps(),restoreDb:async()=>({
   status:"SYNTHETIC_ISOLATED_TRANSACTION_TEST_COMPLETED",
   verifiedSchemaTables:289,actualSchoolDatabaseRestored:false
  }),restoreR2:async()=>{r2Called=true;}
 }),/NIS_ONE_PASS_FULL_POSTGRES_RESTORE_INCOMPLETE/);
 assert.equal(r2Called,false);
});
test("an R2 copy with partial verification never produces a successful result",async()=>{
 await assert.rejects(()=>runAllInOneNipeRecovery({
  env:env(),...deps(),restoreR2:async()=>({
   status:"NIS_ISOLATED_PRIVATE_R2_ACTUAL_FILES_READBACK_VERIFIED",
   expectedFiles:3,restoredFiles:2,sourceBucketUntouched:true
  })
 }),/NIS_ONE_PASS_PROTECTED_R2_RESTORE_INCOMPLETE/);
});

test("Neon provider proof rejects unprotected recovery targets before any writes",async()=>{
 const e=env(),root="https://console.neon.tech/api/v2/projects/calm-grass-25059501/branches/";
 const fake=async url=>({status:200,async json(){
  const id=url.slice(root.length);
  return {branch:{id,project_id:"calm-grass-25059501",
   protected:id==="br-morning-block-b5d9nn4y"?false:true,default:false}};
 }});
 await assert.rejects(()=>verifyNipeNeonBranchIsolation({
  env:e,fetcher:fake
 }),/NIS_NEON_RECOVERY_TARGET_NOT_PROTECTED_AND_ISOLATED/);
});

test("missing protected R2 access prevents export and database restore entirely",async()=>{
 let exportCalled=false,dbCalled=false;
 await assert.rejects(()=>runAllInOneNipeRecovery({
  env:env(),...deps(),
  verifyR2Access:async()=>({
   sourceReadAccessVerified:false,targetPrivateAccessVerified:false,recoveryPrefixEmpty:true
  }),
  exportDb:async()=>{exportCalled=true;},
  restoreDb:async()=>{dbCalled=true;}
 }),/NIS_ONE_PASS_PRIVATE_R2_PERMISSIONS_NOT_READY/);
 assert.equal(exportCalled,false);
 assert.equal(dbCalled,false);
});

test("SQL branch attestation must pass before provider or storage stage",async()=>{
 let providerCalled=false,exportCalled=false;
 await assert.rejects(()=>runAllInOneNipeRecovery({
  env:env(),...deps(),verifySql:async()=>({
   sqlBranchIdentityVerified:false,
   sourceBranchId:"br-dawn-cherry-b5uqgagc",
   targetBranchId:"br-morning-block-b5d9nn4y",
   serverSettingContext:"user"
  }),
  verifyNeon:async()=>{providerCalled=true;return {providerVerified:true,targetProtected:true};},
  exportDb:async()=>{exportCalled=true;}
 }),/NIS_ONE_PASS_NEON_SQL_BRANCH_ATTESTATION_REFUSED/);
 assert.equal(providerCalled,false);assert.equal(exportCalled,false);
});

test("full-backup source privilege gate blocks exporting any school records",async()=>{
 let provider=false,exported=false;
 await assert.rejects(()=>runAllInOneNipeRecovery({
  env:env(),...deps(),verifySource:async()=>({
   qualifiedForIsolatedPgDumpAttempt:false,sourceCatalogAudited:true
  }),
  verifyNeon:async()=>{provider=true;return {providerVerified:true,targetProtected:true};},
  exportDb:async()=>{exported=true;}
 }),/NIS_ONE_PASS_SOURCE_FULL_PG_PRIVILEGE_GATE_REFUSED/);
 assert.equal(provider,false);assert.equal(exported,false);
});
