import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {readFileSync} from "node:fs";
import {assertActiveTenantRegistryBinding,tenantDatabaseForCode,tenantObjectPrefix,
 validateProtectedObjectInventory,planTenantIsolatedRecovery} from "../scripts/tenant-recovery-scope.mjs";
import {mintTenantRecoveryCredentialPair,mintScopedTenantR2Session} from "../scripts/tenant-recovery-r2-credentials.mjs";
import {copyTenantProtectedObjects} from "../scripts/tenant-recovery-r2-copy.mjs";
const A="11111111-1111-4111-8111-111111111111",B="22222222-2222-4222-8222-222222222222";
const school=(id,code)=>({tenant_id:id,tenant_code:code,
 database_name:tenantDatabaseForCode(code),status:"active",database_state:"isolated_ready"});
const ctx=s=>({tenantId:s.tenant_id,tenantCode:s.tenant_code,databaseName:s.database_name});
const alice=school(A,"NIS-000001"),bob=school(B,"FEC-000002");
const bucket="edusentia-enterprise-neon",dest="edusentia-platform-recovery";
test("all schools resolve separate DB and protected prefix from registry, never from UI",()=>{
 assert.equal(tenantDatabaseForCode("FEC-000002"),"edusentia_fec_000002");
 assert.notEqual(tenantObjectPrefix(A),tenantObjectPrefix(B));
 for(const s of [alice,bob]){
  assert.equal(assertActiveTenantRegistryBinding(s,ctx(s)).tenantCode,s.tenant_code);
  const p=planTenantIsolatedRecovery({registered:s,requested:ctx(s),runId:randomUUID(),sourceBucket:bucket,recoveryBucket:dest});
  assert.equal(p.recoveryPrefix,p.sourcePrefix);
  assert.equal(p.fullSchoolRecoveryCertified,false);
 }
});
test("cross-school/disabled registry binding and shared recovery bucket refused",()=>{
 assert.throws(()=>assertActiveTenantRegistryBinding(alice,ctx(bob)),/MISMATCH/);
 assert.throws(()=>assertActiveTenantRegistryBinding({...alice,database_name:bob.database_name},ctx(alice)),/MISMATCH/);
 assert.throws(()=>assertActiveTenantRegistryBinding({...alice,status:"suspended"},ctx(alice)),/NOT_ACTIVE/);
 assert.throws(()=>planTenantIsolatedRecovery({registered:alice,requested:ctx(alice),
  runId:randomUUID(),sourceBucket:bucket,recoveryBucket:bucket}),/BUCKET_REQUIRED/);
});
test("all ten operational and continuity categories remain tenant-scoped; unsafe keys cannot be restored",()=>{
 const key="tenants/"+A+"/principal-signatures/signature.png";
 assert.equal(validateProtectedObjectInventory(A,[key,"tenants/"+A+"/system-backups/verified-archive.zip"]).count,2);
 assert.equal(validateProtectedObjectInventory(B,[]).count,0);
 for(const invalid of [
  "tenants/"+B+"/principal-signatures/signature.png",
  "tenants/"+A+"/unapproved-bucket/unapproved.nipg",
  "tenants/"+A+"/student-photos/../../other.txt",
  "tenants/"+A+"/student-photos/bad\nname.png"
 ])assert.throws(()=>validateProtectedObjectInventory(A,[invalid]));
 assert.throws(()=>validateProtectedObjectInventory(A,[key,key]),/UNSAFE/);
});
const env={EDUSENTIA_RECOVERY_CF_ACCOUNT_ID:"a".repeat(32),
 EDUSENTIA_RECOVERY_CF_API_TOKEN:"synthetic-temporary-provider-token",
 EDUSENTIA_RECOVERY_SOURCE_BUCKET:bucket,EDUSENTIA_RECOVERY_TARGET_BUCKET:dest,
 EDUSENTIA_RECOVERY_SOURCE_PARENT_ACCESS_KEY_ID:"source-parent-0123456",
 EDUSENTIA_RECOVERY_TARGET_PARENT_ACCESS_KEY_ID:"target-parent-0123456"};
const provider=calls=>async(url,init)=>{
 calls.push(JSON.parse(init.body));
 return {status:200,async json(){return {success:true,result:{
  accessKeyId:"test-access-id",secretAccessKey:"test-only-secret",
  sessionToken:"test-only-session"}};}};
};
test("one shared platform broker issues two distinct 900-second tenant-scoped sessions",async()=>{
 const calls=[];
 const pair=await mintTenantRecoveryCredentialPair({env,tenantId:A,fetcher:provider(calls)});
 assert.deepEqual(calls.map(x=>x.actions),[
  ["HeadObject","GetObject","ListObjectsV2"],
  ["HeadObject","GetObject","ListObjectsV2","PutObject"]
 ]);
 assert.ok(calls.every(x=>!("permission" in x)),"Cloudflare actions and permission cannot coexist");
 assert.ok(calls.every(x=>!x.actions.includes("DeleteObject")&&!x.actions.includes("CopyObject")));
 assert.deepEqual(calls.map(x=>x.prefixes),[["tenants/"+A+"/"],["tenants/"+A+"/"]]);
 assert.deepEqual(calls.map(x=>x.ttlSeconds),[900,900]);
 assert.equal(pair.sourceSession.bucket,bucket);
 assert.equal(pair.targetSession.bucket,dest);
});
test("broker rejects credential overlap, unscoped or overlong sessions",async()=>{
 await assert.rejects(()=>mintScopedTenantR2Session({env,tenantId:A,bucket,
  parentAccessKeyId:"source-parent-0123456",permission:"object-read-only",
  ttlSeconds:86400,fetcher:provider([])}),/CONFIGURATION_INVALID/);
 await assert.rejects(()=>mintTenantRecoveryCredentialPair({env:{...env,
  EDUSENTIA_RECOVERY_TARGET_PARENT_ACCESS_KEY_ID:env.EDUSENTIA_RECOVERY_SOURCE_PARENT_ACCESS_KEY_ID},
  tenantId:A,fetcher:provider([])}),/BOUNDARY_INVALID/);
});
test("verified isolated physical R2 copy retains original database file keys",async()=>{
 const key="tenants/"+A+"/student-photos/photo.jpg",data=Buffer.from("synthetic-bytes");
 const staged=new Map(),source={bucketName:bucket,
  async head(k){return k===key?{size:data.length,etag:"immutable-fixture"}:null;},
  async get(k){return k===key?data:null;}};
 const target={bucketName:dest,async list(){return [];},
  async head(k){return staged.has(k)?{size:staged.get(k).length}:null;},
  async get(k){return staged.get(k);},async put(k,v){staged.set(k,Buffer.from(v));}};
 const args={registered:alice,requested:ctx(alice),runId:randomUUID(),
  sourceBucket:bucket,recoveryBucket:dest,recoveredDatabaseInventory:[key],source,target};
 await assert.rejects(()=>copyTenantProtectedObjects(args),/PHYSICAL_ISOLATED_DATABASE_RESTORE_REQUIRED/);
 const result=await copyTenantProtectedObjects({...args,confirmedIsolatedDatabaseRestore:true});
 assert.equal(result.copiedObjectCount,1);
 assert.deepEqual(staged.get(key),data);
 assert.equal(result.fullSchoolRecoveryCertified,false);
 await assert.rejects(()=>copyTenantProtectedObjects({...args,
  recoveredDatabaseInventory:["tenants/"+B+"/student-photos/other.jpg"],
  confirmedIsolatedDatabaseRestore:true}),/CROSS_TENANT/);
});
test("Worker requires MFA, exact registry identity and disabled-by-default gating",()=>{
 const worker=readFileSync("worker/src/tenant-recovery-service.ts","utf8");
 const backup=readFileSync("worker/src/backup-service.ts","utf8");
 const frontend=readFileSync("frontend/parity-enterprise-workspaces.js","utf8");
 assert.match(worker,/ctx\.role!=="system_admin"\|\|ctx\.assuranceLevel<2/);
 assert.match(worker,/platform\.tenant_control where tenant_id=\$\{ctx\.tenantId\}::uuid/);
 assert.match(worker,/row\.database_name!==tenantDatabaseName\(row\.tenant_code\)/);
 assert.match(worker,/EDUSENTIA_MULTITENANT_RECOVERY_READY==="true"/);
 assert.match(worker,/PHYSICAL_MULTI_TENANT_EXECUTOR_CERTIFIED=false/);
 assert.match(worker,/ref:"main"/);
 assert.match(worker,/full_school_recovery_certified:false/);
 assert.match(backup,/schoolRecoveryAction\(env,ctx,action\)/);
 assert.match(frontend,/Test Restore Safely/);
 assert.match(frontend,/scheduledBackup\("isolated_restore_status"\)/);
 assert.match(frontend,/scheduledBackup\("isolated_restore_start"\)/);
 assert.match(frontend,/result\?\.status!=="queued"/);
});