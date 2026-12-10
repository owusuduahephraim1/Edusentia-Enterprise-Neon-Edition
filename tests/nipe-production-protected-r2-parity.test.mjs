import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {extractLiteralArray,PROTECTED_BUCKETS,
 auditRuntimeSources} from "../scripts/nipe-production-recovery-coverage.mjs";

const backup=readFileSync("worker/src/backup-service.ts","utf8");
const restore=readFileSync("worker/src/restore-service.ts","utf8");
const principalUi=readFileSync("frontend/parity-principal.js","utf8");
const baseline=JSON.parse(readFileSync(
 "config/nipe-production-protected-r2-census-20261208.json","utf8"));

test("real Principal signature upload scope is included in future backup lists",()=>{
 assert.match(principalUi,/uploadFile\(file,"principal-signatures"\)/);
 const included=extractLiteralArray(backup,"SOURCE_BUCKETS");
 assert.ok(included.includes("principal-signatures"));
 assert.ok(included.includes("headteacher-signatures"));
 assert.ok(PROTECTED_BUCKETS.includes("principal-signatures"));
 assert.equal(included.length,9);
});
test("historical archive omitted one active Principal signature metadata item",()=>{
 const sig=baseline.groups.find(x=>x.bucket==="principal-signatures");
 assert.equal(sig.active_production_metadata,1);
 assert.equal(sig.objects_recorded_in_latest_backup,0);
 assert.equal(baseline.total_active_protected_metadata,94);
 assert.equal(baseline.total_recorded_latest_backup_objects,93);
 assert.equal(baseline.physical_r2_objects_independently_verified,false);
 assert.equal(baseline.conclusion,"NO_GO_UNVERIFIED_PROTECTED_FILE_COVERAGE");
 const oldScopes=extractLiteralArray(restore,"BUCKETS");
 assert.equal(oldScopes.includes("principal-signatures"),false,
  "Do not silently widen the destructive live restore worker to delete Principal files");
});
test("future Nipe backup checks active protected metadata keys against encrypted R2 inventory",()=>{
 assert.match(backup,/async function activeProtectedObjectKeys/);
 assert.match(backup,/from storage\.object_metadata/);
 assert.match(backup,/tenant_id=\$\{ctx\.tenantId\}::uuid and status='active'/);
 assert.match(backup,/assertProtectedBackupInventory\(expectedActiveObjects,includedProtectedObjects\)/);
 assert.match(backup,/const activeAfterExport=await activeProtectedObjectKeys\(sql,ctx\)/);
 assert.match(backup,/backup_storage_changed_during_export/);
 assert.match(backup,/backup_protected_inventory_incomplete/);
 assert.match(backup,/backup_object_disappeared/);
 assert.doesNotMatch(backup,/if\(!object\)continue;/);
});
test("R2 category coverage remains NO-GO until isolated restore supports Principal signatures",()=>{
 const result=auditRuntimeSources();
 assert.deepEqual(result.missingProtectedBuckets,[]);
 assert.deepEqual(result.missingRestoreBuckets,["principal-signatures"]);
 assert.equal(result.realRestorationCertified,false);
 assert.equal(result.status,"NO_GO_INCOMPLETE_COVERAGE");
});
test("evidence contains no R2 keys, student names, secret URLs or original object bytes",()=>{
 const x=JSON.stringify(baseline);
 assert.doesNotMatch(x,/tenants\/|postgresql:\/\/|access_key|secret_key|student_name|original_name|storage\/objects\//i);
 assert.equal(baseline.contains_personal_files,false);
});
