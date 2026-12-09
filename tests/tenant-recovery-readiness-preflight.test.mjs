import test from "node:test";
import assert from "node:assert/strict";
import {offlineRecoveryPreflight} from "../scripts/tenant-recovery-readiness-preflight.mjs";
const uuid="11111111-2222-4333-8444-555555555555";
const env={
 EDUSENTIA_RECOVERY_CF_ACCOUNT_ID:"a".repeat(32),
 EDUSENTIA_RECOVERY_TARGET_PARENT_TOKEN:"synthetic-private-token",
 EDUSENTIA_RECOVERY_TARGET_PARENT_ACCESS_KEY_ID:"synthetic-private-access-id",
 EDUSENTIA_RECOVERY_PG_KEY_HEX:"b".repeat(64),
 EDUSENTIA_RECOVERY_MANIFEST_KEY_HEX:"c".repeat(64),
 EDUSENTIA_RECOVERY_PLATFORM_URL:"synthetic-private-db-url",
 EDUSENTIA_RECOVERY_NEON_API_KEY:"synthetic-neon-key",
 EDUSENTIA_RECOVERY_CF_API_TOKEN:"synthetic-cf-key",
 EDUSENTIA_RECOVERY_SOURCE_PARENT_TOKEN:"synthetic-source-key",
 EDUSENTIA_RECOVERY_SOURCE_PARENT_ACCESS_KEY_ID:"synthetic-source-access-id",
 EDUSENTIA_RECOVERY_PRIVATE_PROCESSING_APPROVED:"true",
 EDUSENTIA_RECOVERY_APPROVED_TENANT_ID:uuid,
 EDUSENTIA_RECOVERY_TARGET_BUCKET:"edusentia-platform-recovery",
 EDUSENTIA_RECOVERY_PRODUCTION_HOST:"ep-synthetic-only.c-3.us-east-2.aws.neon.tech"
};
test("manual preflight accepts complete synthetic config but never falsely certifies recovery",()=>{
 const r=offlineRecoveryPreflight({env,operation:"retain-database"});
 assert.equal(r.ready,true);
 assert.deepEqual(r.missing,[]);
 assert.deepEqual(r.mismatches,[]);
 assert.equal(r.providerReachabilityVerified,false);
 assert.equal(r.realDatabaseRestored,false);
 assert.equal(r.applicationAcceptancePassed,false);
 assert.equal(r.productionReleaseApproved,false);
});
test("offline retained restore can function without Neon or production source credentials",()=>{
 const limited={...env};
 for(const name of ["EDUSENTIA_RECOVERY_PLATFORM_URL","EDUSENTIA_RECOVERY_NEON_API_KEY",
   "EDUSENTIA_RECOVERY_CF_API_TOKEN","EDUSENTIA_RECOVERY_SOURCE_PARENT_TOKEN",
   "EDUSENTIA_RECOVERY_SOURCE_PARENT_ACCESS_KEY_ID","EDUSENTIA_RECOVERY_PRODUCTION_HOST"])
   delete limited[name];
 const r=offlineRecoveryPreflight({env:limited,operation:"restore-retained-database"});
 assert.equal(r.ready,true);
});
test("missing settings are reported only by name, never value, and no provider calls occur",()=>{
 const wrong={...env};delete wrong.EDUSENTIA_RECOVERY_PG_KEY_HEX;
 delete wrong.EDUSENTIA_RECOVERY_CF_API_TOKEN;
 const r=offlineRecoveryPreflight({env:wrong,operation:"physical-test"});
 assert.equal(r.ready,false);
 assert.ok(r.missing.includes("EDUSENTIA_RECOVERY_CF_API_TOKEN"));
 assert.ok(r.missing.includes("EDUSENTIA_RECOVERY_PG_KEY_HEX"));
 assert.doesNotMatch(JSON.stringify(r),/synthetic-private-token|synthetic-private-db-url/);
});
test("same encryption and MAC key or missing owner approval rejects execution",()=>{
 const r=offlineRecoveryPreflight({env:{...env,
  EDUSENTIA_RECOVERY_MANIFEST_KEY_HEX:env.EDUSENTIA_RECOVERY_PG_KEY_HEX,
  EDUSENTIA_RECOVERY_PRIVATE_PROCESSING_APPROVED:"false"},operation:"retain-database"});
 assert.equal(r.ready,false);
 assert.ok(r.mismatches.includes("ARCHIVE_AND_MANIFEST_KEYS_MUST_DIFFER"));
 assert.ok(r.mismatches.includes("PRIVATE_PROCESSING_APPROVAL_NOT_GRANTED"));
});
test("unexpected operation fails closed",()=>{
 const r=offlineRecoveryPreflight({env,operation:"enable-production"});
 assert.equal(r.ready,false);
 assert.equal(r.reason,"UNSUPPORTED_OPERATION");
});
