import test from "node:test";
import assert from "node:assert/strict";
import {auditNipeProductionCatalog,auditSchemaScope} from "../scripts/nipe-production-schema-scope-audit.mjs";

const provenance={
 snapshotDate:"2026-12-08",
 neonProjectId:"calm-grass-25059501",
 neonBranchId:"br-billowing-sun-b5jctvmk",
 productionDatabase:"edusentia_nis_000001"
};
test("real Nipe physical PostgreSQL catalog contains 274 tables with 220 unclassified in recovery",()=>{
 const result=auditNipeProductionCatalog();
 assert.equal(result.status,"NO_GO_UNCLASSIFIED_PRODUCTION_TABLES");
 assert.equal(result.catalogTables,274);
 assert.equal(result.backupDatasets,64);
 assert.equal(result.restorableDatasets,54);
 assert.equal(result.unclassifiedCount,220);
 assert.equal(result.unclassifiedBySchema.finance.length,21);
 assert.equal(result.unclassifiedBySchema.public.length,88);
 assert.equal(result.unclassifiedBySchema.authn.length,6);
 assert.equal(result.unclassifiedBySchema.storage.length,1);
 assert.ok(result.unclassifiedBySchema.finance.includes("finance.payments"));
 assert.ok(result.unclassifiedBySchema.audit.includes("audit.events"));
 assert.ok(result.unclassifiedBySchema.storage.includes("storage.object_metadata"));
 assert.ok(result.missingReplayDatasets.includes("public.audit_log"));
 assert.deepEqual(result.nonexistentBackupDatasets,[]);
 assert.equal(result.certified,false);
 assert.equal(result.realRestoreCompleted,false);
});
test("never mistake a static source catalog for a completed real restore",()=>{
 const result=auditSchemaScope({
  catalog:{...provenance,schemaTables:{public:["students"]}},
  backupTables:["students"],restoreTables:["students"]
 });
 assert.equal(result.status,"CATALOG_COVERAGE_REQUIRES_FRESH_PROVIDER_VALIDATION");
 assert.equal(result.certified,false);
 assert.equal(result.realRestoreCompleted,false);
});
test("reject stale environment provenance and unreviewed schemas",()=>{
 assert.throws(()=>auditSchemaScope({
  catalog:{...provenance,neonProjectId:"damp-bird-25634962",schemaTables:{public:["students"]}},
  backupTables:["students"],restoreTables:["students"]
 }),/provenance/i);
 assert.throws(()=>auditSchemaScope({
  catalog:{...provenance,schemaTables:{finance:["payments"],new_unreviewed:["surprise"]}},
  backupTables:[],restoreTables:[]
 }),/unreviewed/);
});
test("fail closed on missing physical datasets despite synthetic proof claims",()=>{
 const x=auditSchemaScope({
  catalog:{...provenance,schemaTables:{public:["students"],finance:["payments"]}},
  backupTables:["students"],restoreTables:["students"],
  excludedWithIndependentProof:["finance.payments"]
 });
 assert.equal(x.status,"CATALOG_COVERAGE_REQUIRES_FRESH_PROVIDER_VALIDATION");
 assert.equal(x.certified,false);
 assert.throws(()=>auditSchemaScope({
  catalog:{...provenance,schemaTables:{public:["students"]}},
  backupTables:["students"],restoreTables:["students"],
  excludedWithIndependentProof:["finance.payments"]
 }),/Unsupported/);
});
test("unmatched backup datasets and skipped restores cannot be certified",()=>{
 const x=auditSchemaScope({
  catalog:{...provenance,schemaTables:{public:["students"]}},
  backupTables:["students","audit_log"],restoreTables:["students"]
 });
 assert.equal(x.status,"NO_GO_UNCLASSIFIED_PRODUCTION_TABLES");
 assert.deepEqual(x.missingReplayDatasets,["public.audit_log"]);
 assert.deepEqual(x.nonexistentBackupDatasets,["public.audit_log"]);
});
