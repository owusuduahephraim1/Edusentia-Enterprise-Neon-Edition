import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const backup=readFileSync("worker/src/backup-service.ts","utf8");
const restore=readFileSync("worker/src/restore-service.ts","utf8");
const principal=readFileSync("frontend/parity-principal.js","utf8");
const source=backup.match(/const SOURCE_BUCKETS=\[([\s\S]*?)\] as const;/)?.[1]||"";
const buckets=[...source.matchAll(/"([^"]+)"/g)].map(x=>x[1]);
test("future live backups include actual Principal signature upload scope",()=>{
 assert.match(principal,/uploadFile\(file,"principal-signatures"\)/);
 assert.deepEqual(buckets,[
  "student-photos","staff-photos","school-branding","report-pdfs",
  "headteacher-signatures","principal-signatures",
  "report-card-templates","certificate-pdfs","certificate-templates"
 ]);
});
test("active protected objects cannot be silently missed by full backup",()=>{
 assert.match(backup,/async function activeProtectedObjectKeys/);
 assert.match(backup,/from storage\.object_metadata/);
 assert.match(backup,/status='active'/);
 assert.match(backup,/assertProtectedBackupInventory\(expectedActiveObjects,includedProtectedObjects\)/);
 assert.match(backup,/backup_protected_inventory_incomplete/);
 assert.match(backup,/backup_storage_changed_during_export/);
 assert.match(backup,/backup_object_disappeared/);
 assert.doesNotMatch(backup,/if\(!object\)continue;/);
});
test("legacy destructive live restore does not silently broaden to old-unbacked Principal category",()=>{
 const old=restore.match(/const BUCKETS=\[([\s\S]*?)\] as const;/)?.[1]||"";
 assert.doesNotMatch(old,/principal-signatures/);
 assert.match(old,/headteacher-signatures/);
});
test("manifest and recovery test do not claim complete-school restoration",()=>{
 assert.match(backup,/kind:"portable_core_subset"/);
 assert.match(backup,/full_school_recoverable:false/);
 assert.match(backup,/finance_schema_included:false/);
 assert.match(backup,/recovery_method:"in_memory_checksum_rehearsal"/);
 assert.match(backup,/physical_database_restored:false/);
 assert.match(backup,/protected_storage_restored:false/);
 assert.match(backup,/full_school_recovery_certified:false/);
});
