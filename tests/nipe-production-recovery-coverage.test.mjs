import test from "node:test";
import assert from "node:assert/strict";
import {
 auditRuntimeSources,assessCoverage,extractLiteralArray,
 NIS_FINANCE_TABLES,PROTECTED_BUCKETS
} from "../scripts/nipe-production-recovery-coverage.mjs";

test("actual Nipe backup coverage is incomplete and must never be marked restored",()=>{
 const report=auditRuntimeSources();
 assert.equal(report.status,"NO_GO_INCOMPLETE_COVERAGE");
 assert.equal(report.realRestorationCertified,false);
 assert.equal(report.backupDatasetCount,64);
 assert.equal(report.replayDatasetCount,54);
 assert.equal(report.financeSchemaTablesSeen,21);
 assert.equal(report.missingRestoreReplay.length,10);
 assert.equal(report.missingFinanceCoverage.length,21);
 assert.deepEqual(report.missingProtectedBuckets,[]);
 assert.deepEqual(report.missingRestoreBuckets,["principal-signatures"]);
 assert.ok(PROTECTED_BUCKETS.includes("principal-signatures"));
 assert.ok(report.missingRestoreReplay.includes("audit_log"));
 assert.ok(report.missingRestoreReplay.includes("recovery_test_runs"));
 assert.ok(report.missingFinanceCoverage.includes("finance.payments"));
 assert.ok(report.missingFinanceCoverage.includes("finance.invoices"));
});
test("active principal-signatures are exported by future backup, but old live restore omits them",()=>{
 const report=auditRuntimeSources();
 assert.deepEqual(report.missingProtectedBuckets,[]);
 assert.deepEqual(report.missingRestoreBuckets,["principal-signatures"]);
 assert.equal(report.status,"NO_GO_INCOMPLETE_COVERAGE");
 // Do not simply broaden the existing destructive Restore backup action:
 // that change could delete the principal signature when restoring an old ZIP.
 const onlyR2Gap=assessCoverage({
  backupTables:["students","finance.payments"],
  restoreTables:["students","finance.payments"],
  financeTables:["payments"],
  buckets:[...PROTECTED_BUCKETS],
  restoreBuckets:PROTECTED_BUCKETS.filter(x=>x!=="principal-signatures")
 });
 assert.equal(onlyR2Gap.status,"NO_GO_INCOMPLETE_COVERAGE");
 assert.deepEqual(onlyR2Gap.missingRestoreBuckets,["principal-signatures"]);
 assert.equal(onlyR2Gap.realRestorationCertified,false);
});
test("source code parser extracts only explicit inventories and rejects malformed/duplicate values",()=>{
 assert.deepEqual(extractLiteralArray('const TABLES=["students","teachers"] as const;',"TABLES"),["students","teachers"]);
 assert.throws(()=>extractLiteralArray('const TABLES=["students","students"] as const;',"TABLES"),/duplicate/i);
 assert.throws(()=>extractLiteralArray('const TABLES=[] as const;',"TABLES"),/invalid/i);
 assert.throws(()=>extractLiteralArray('const OTHER=["students"] as const;',"TABLES"),/not found/i);
});
test("a fabricated passed rehearsal cannot claim real restoration",()=>{
 const result=assessCoverage({
  backupTables:["students","finance.payments"],
  restoreTables:["students","finance.payments"],
  financeTables:["payments"],
  buckets:[...PROTECTED_BUCKETS],
  realRestoreEvidence:{
   status:"real_restore_e2e_passed",source:"nipe_production",verified:true,
   isolatedTarget:true,
   checks:{database:true,files:true,identity:true,finance:true,audit:true,application:true,noProductionWrites:true}
  }
 });
 assert.equal(result.status,"COVERAGE_ELIGIBLE_FOR_REAL_RESTORE_TEST");
 assert.equal(result.realRestorationCertified,false);
 assert.match(result.certificationReason,/attestation/i);
});
test("neither an empty finance inventory nor omitted file buckets may pass coverage",()=>{
 assert.throws(()=>assessCoverage({
  backupTables:["students"],restoreTables:["students"],financeTables:[],buckets:[]
 }),/Finance catalogue evidence is missing/);
 const result=assessCoverage({
  backupTables:["students"],restoreTables:["students"],
  financeTables:[...NIS_FINANCE_TABLES],buckets:["student-photos"]
 });
 assert.equal(result.status,"NO_GO_INCOMPLETE_COVERAGE");
 assert.equal(result.realRestorationCertified,false);
 assert.ok(result.missingProtectedBuckets.includes("certificate-pdfs"));
});
test("audit does not read secrets, live database, archives or identity records",()=>{
 const report=auditRuntimeSources();
 const text=JSON.stringify(report);
 assert.doesNotMatch(text,/postgresql:\/\/|connection_string|student_name|BACKUP_ENCRYPTION_KEY/i);
 assert.ok(report.missingRestoreReplay.every(n=>/^[a-z][a-z0-9_]*$/.test(n)));
 assert.ok(report.missingFinanceCoverage.every(n=>/^finance\.[a-z][a-z0-9_]*$/.test(n)));
});
