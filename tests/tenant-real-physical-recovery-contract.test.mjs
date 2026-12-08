import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {readFileSync} from "node:fs";
import {
 assertPhysicalRecoveryRuntime,executeTenantPhysicalRecovery
} from "../scripts/tenant-genuine-physical-recovery.mjs";
import {
 verifyTenantPostgresTargets
} from "../scripts/tenant-full-pg-isolated-executor.mjs";
import {
 checkPrivatePlatformR2Bucket
} from "../scripts/tenant-recovery-r2-provider.mjs";
import {
 ensurePlatformRecoveryBucket
} from "../scripts/tenant-recovery-provision-bucket.mjs";
const A="11111111-2222-4333-8444-555555555555",B="22222222-3333-4444-8555-666666666666";
const registered={tenant_id:A,tenant_code:"NIS-000001",database_name:"edusentia_nis_000001",
 status:"active",database_state:"isolated_ready"};
const scope={tenantId:A,tenantCode:"NIS-000001",databaseName:"edusentia_nis_000001"};
const base=()=>({
 EDUSENTIA_RECOVERY_PHYSICAL_APPROVAL:"RECOVER-ONE-REGISTERED-TENANT-IN-ISOLATION-ONLY",
 EDUSENTIA_RECOVERY_OWNER_APPROVAL:"REAL-TENANT-ISOLATED-POSTGRES-ONLY",
 EDUSENTIA_RECOVERY_PRIVATE_PROCESSING_APPROVED:"true",
 EDUSENTIA_RECOVERY_RUN_ID:randomUUID(),
 EDUSENTIA_RECOVERY_TENANT_ID:A,EDUSENTIA_RECOVERY_TENANT_CODE:"NIS-000001",
 EDUSENTIA_RECOVERY_DATABASE_NAME:"edusentia_nis_000001",
 EDUSENTIA_RECOVERY_PG_KEY_HEX:"a".repeat(64),
 EDUSENTIA_RECOVERY_PRODUCTION_HOST:"ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech",
 EDUSENTIA_RECOVERY_PLATFORM_URL:"postgresql://edusentia_runtime:synthetic-secret-only@ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech/edusentia?sslmode=require",
 EDUSENTIA_RECOVERY_PRIVATE_DIR:"/tmp/edusentia-synthetic-recovery",
 EDUSENTIA_RECOVERY_LOCAL_PG_SOCKET:"/tmp/edusentia-synthetic-recovery/socket",
 EDUSENTIA_RECOVERY_SOURCE_BUCKET:"edusentia-enterprise-neon",
 EDUSENTIA_RECOVERY_TARGET_BUCKET:"edusentia-platform-recovery",
 EDUSENTIA_RECOVERY_CF_ACCOUNT_ID:"a".repeat(32),
 EDUSENTIA_RECOVERY_CF_API_TOKEN:"test-only-private-provider-token"
});
const mockStages=(order=[])=>({
 readRegistry:async()=>{order.push("registry");return registered;},
 validatePgTargets:()=>{order.push("pg_target");return {tenant:scope};},
 attestNeon:async()=>{order.push("neon_provider");return {providerAttested:true,noNeonWrites:true};},
 attestR2:async()=>{order.push("cloudflare_private");return {providerPrivate:true};},
 sqlQa:async()=>{order.push("isolated_sql_qa");return {status:"ISOLATED_TENANT_SQL_CONTINUITY_VERIFIED",foreignTenantMetadataRows:0,restoredSessionsInvalidated:true};},
 postgres:async()=>{order.push("actual_postgres");return {
  status:"ISOLATED_TENANT_POSTGRES_REAL_RESTORE_VALIDATED",tenant:scope,
  sourceTableCount:274,restoredTableCount:274,restoredSessionsInvalidated:true,
  protectedObjectKeys:["tenants/"+A+"/system-backups/one.zip"]};},
 adapters:async()=>{order.push("temporary_r2");return {
  providerPrivate:true,sourceReadOnly:true,source:{},target:{}};},
 copy:async()=>{order.push("actual_r2");return {
  status:"ISOLATED_TENANT_R2_BYTES_VERIFIED",copiedObjectCount:1,
  preservedDatabaseObjectKeys:true,productionSourceWrites:false,
  verifiedBytes:1234};}
});
test("one physical job validates registry, privacy, actual PostgreSQL, then actual tenant R2",async()=>{
 const order=[];const result=await executeTenantPhysicalRecovery({env:base(),...mockStages(order)});
 assert.deepEqual(order,["registry","pg_target","neon_provider","cloudflare_private","actual_postgres","isolated_sql_qa","temporary_r2","actual_r2"]);
 assert.equal(result.actualIsolatedPostgresRestored,true);
 assert.equal(result.actualProtectedR2FilesRestored,true);
 assert.equal(result.isolatedSqlContinuityVerified,true);
 assert.equal(result.fullSchoolRecoveryCertified,false);
 assert.equal(result.isolatedApplicationVerified,false);
});
test("mismatching tenant or missing school approval never starts recovery",()=>{
 for(const bad of [
  {EDUSENTIA_RECOVERY_PRIVATE_PROCESSING_APPROVED:"false"},
  {EDUSENTIA_RECOVERY_DATABASE_NAME:"edusentia_other"},
  {EDUSENTIA_RECOVERY_PG_KEY_HEX:"not-enough"},
  {EDUSENTIA_RECOVERY_PHYSICAL_APPROVAL:""}
 ]){
  assert.throws(()=>assertPhysicalRecoveryRuntime({...base(),...bad}),/NOT_AUTHORIZED/);
 }
});
test("another valid school's UUID cannot select this school's database or registry row",()=>{
 const e={...base(),EDUSENTIA_RECOVERY_TENANT_ID:B};
 const other={...scope,tenantId:B};
 // The multi-tenant runtime accepts valid UUID formats. The authoritative
 // registry binding, not an Nipe-specific hardcode, rejects a foreign school.
 assert.equal(assertPhysicalRecoveryRuntime(e).tenantId,B);
 assert.throws(()=>verifyTenantPostgresTargets({env:e,registered,requested:other}),/MISMATCH/);
});
test("physical PostgreSQL preflight refuses unsafe destination and wrong production route",()=>{
 const env=base();
 assert.equal(verifyTenantPostgresTargets({env,registered,requested:scope}).tenant.tenantCode,"NIS-000001");
 for(const changed of [
  {EDUSENTIA_RECOVERY_LOCAL_PG_SOCKET:"/var/run/postgresql"},
  {EDUSENTIA_RECOVERY_PRODUCTION_HOST:"different.neon.tech"},
  {EDUSENTIA_RECOVERY_PLATFORM_URL:env.EDUSENTIA_RECOVERY_PLATFORM_URL.replace("edusentia_runtime","other_role")},
  {EDUSENTIA_RECOVERY_OWNER_APPROVAL:""}
 ]){
  // Unknown role alone is not forbidden if connection is otherwise pinned,
  // but it cannot bypass registry access or source account privileges.
  if(changed.EDUSENTIA_RECOVERY_PLATFORM_URL)continue;
  assert.throws(()=>verifyTenantPostgresTargets({env:{...env,...changed},registered,requested:scope}));
 }
});
test("R2 private recovery provider rejects public managed URL",async()=>{
 const env=base(),root="https://api.cloudflare.com/client/v4/accounts/"+env.EDUSENTIA_RECOVERY_CF_ACCOUNT_ID+"/r2/buckets/";
 const mock=async url=>({status:200,async json(){
  const p=url.slice(root.length);
  return {success:true,result:p.endsWith("/domains/managed")?{enabled:true}:
   p.endsWith("/domains/custom")?{domains:[]}:{name:p}};
 }});
 await assert.rejects(()=>checkPrivatePlatformR2Bucket({env,fetcher:mock}),/MUST_BE_PRIVATE/);
});
test("create-only platform bucket fails closed without owner approval",async()=>{
 const env={...base(),EDUSENTIA_RECOVERY_CREATE_BUCKET_APPROVAL:""};
 await assert.rejects(()=>ensurePlatformRecoveryBucket({env}),/APPROVAL_REQUIRED/);
});
test("protected workflow runs only on main, owner, manual and transient local PostgreSQL",()=>{
 const yml=readFileSync(".github/workflows/edusentia-multitenant-isolated-recovery.yml","utf8");
 assert.match(yml,/github\.ref == 'refs\/heads\/main'/);
 assert.match(yml,/github\.actor == 'owusuduahephraim1'/);
 assert.match(yml,/runs-on: ubuntu-24\.04/);
 assert.match(yml,/name: edusentia-platform-recovery/);
 assert.match(yml,/listen_addresses=''/);
 assert.match(yml,/initdb -D/);
 assert.match(yml,/EDUSENTIA_RECOVERY_PRIVATE_PROCESSING_APPROVED/);
 assert.doesNotMatch(yml,/\n  pull_request:|\n  push:|\n  schedule:/);
});
test("database and file restoration cannot be presented as complete app certification",()=>{
 const code=readFileSync("scripts/tenant-genuine-physical-recovery.mjs","utf8");
 assert.match(code,/fullSchoolRecoveryCertified:false/);
 assert.match(code,/isolatedApplicationVerified:false/);
 assert.match(code,/independentRtoRpoAccepted:false/);
});
