import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const worker=readFileSync("worker/src/backup-service.ts","utf8");
test("all new portable backups explicitly declare partial scope, not complete-school recovery",()=>{
 const manifestBlock=worker.slice(worker.indexOf("const manifest:BackupManifest="),worker.indexOf("const sealedManifest="));
 assert.match(manifestBlock,/recovery_scope:\s*\{/);
 assert.match(manifestBlock,/kind:"portable_core_subset"/);
 assert.match(manifestBlock,/exported_table_count:TABLES\.length/);
 assert.match(manifestBlock,/full_school_recoverable:false/);
 assert.match(manifestBlock,/physical_restore_tested:false/);
 assert.match(manifestBlock,/finance_schema_included:false/);
});
test("an in-memory checksum verification has explicit non-restoration flags in API response",()=>{
 const rehearsal=worker.slice(worker.indexOf("async function runRecoveryTest("),worker.indexOf("async function schedulePolicy("));
 assert.match(rehearsal,/recovery_method:"in_memory_checksum_rehearsal"/);
 assert.match(rehearsal,/physical_database_restored:false/);
 assert.match(rehearsal,/protected_storage_restored:false/);
 assert.match(rehearsal,/full_school_recovery_certified:false/);
 assert.match(rehearsal,/verifyBackup\(env,sql,ctx,backupId\)/);
 assert.doesNotMatch(rehearsal,/school_restore_clear_operational_data/);
});
