import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {
 auditNipeDataContinuity,assessNipeDataContinuity,APPROVED_STRATEGIES
} from "../scripts/nipe-production-data-continuity-audit.mjs";

const fixture=()=>{
 const catalog=JSON.parse(readFileSync(
  "config/nipe-production-recovery-schema-inventory-20261208.json","utf8"));
 const observations=JSON.parse(readFileSync(
  "config/nipe-production-data-continuity-check-20261208.json","utf8"));
 return {catalog,observations,
  backupTables:["public.students"],restoreTables:["public.students"]};
};
test("real Nipe critical-data census identifies active omitted data classes and prevents certification",()=>{
 const report=auditNipeDataContinuity();
 assert.equal(report.status,"NO_GO_REAL_RESTORE_CONTINUITY_NOT_PROVEN");
 assert.equal(report.productionCatalogTables,274);
 assert.equal(report.observedCriticalTables,24);
 assert.equal(report.unclassifiedPhysicalTables,250);
 assert.equal(report.activeUncoveredTables.length,14);
 assert.equal(report.requiresAlternativeRecoveryEvidence.length,22);
 assert.equal(report.requiresExplicitSessionChallengeInvalidation.length,2);
 const item=name=>report.activeUncoveredTables.find(x=>x.table===name);
 assert.equal(item("authn.password_credentials").observedRows,5);
 assert.equal(item("authn.mfa_totp_factors").observedRows,3);
 assert.equal(item("audit.events").observedRows,200);
 assert.equal(item("storage.object_metadata").observedRows,514);
 assert.equal(item("public.audit_log").observedRows,1143);
 assert.equal(report.realRestorationCertified,false);
 assert.equal(report.productionBackupRestored,false);
 assert.equal(report.productionCredentialsRecovered,false);
});
test("expired-session classes require invalidation rather than impersonating recovered live sessions",()=>{
 const report=auditNipeDataContinuity();
 assert.deepEqual(report.requiresExplicitSessionChallengeInvalidation.map(x=>x.table),
  ["authn.login_challenges","authn.sessions"]);
 assert.equal(report.requiresExplicitSessionChallengeInvalidation[0].observedRows,76);
 assert.equal(report.requiresExplicitSessionChallengeInvalidation[1].observedRows,131);
});
test("reject observations about non-Nipe databases, unknown tables or duplicate claims",()=>{
 const f=fixture();
 const badDb=structuredClone(f);
 badDb.observations.database="edusentia_qa_000001";
 assert.throws(()=>assessNipeDataContinuity(badDb),/PROVENANCE_INVALID/);
 const badTable=structuredClone(f);
 badTable.observations.datasets[0].table="finance.not_present";
 assert.throws(()=>assessNipeDataContinuity(badTable),/CENSUS_INVALID/);
 const dup=structuredClone(f);
 dup.observations.datasets.push({...dup.observations.datasets[0]});
 assert.throws(()=>assessNipeDataContinuity(dup),/CENSUS_INVALID/);
});
test("reject invented counts, unreviewed strategies and truncated physical inventory",()=>{
 const f=fixture();
 f.observations.datasets[0].observed_rows=-1;
 assert.throws(()=>assessNipeDataContinuity(f),/CENSUS_INVALID/);
 const f2=fixture();
 f2.observations.datasets[0].strategy="silently_skip";
 assert.throws(()=>assessNipeDataContinuity(f2),/CENSUS_INVALID/);
 const f3=fixture();
 f3.catalog.schemaTables.finance.pop();
 assert.throws(()=>assessNipeDataContinuity(f3),/REQUIRES_REVALIDATION/);
 assert.ok(APPROVED_STRATEGIES.includes("preserve_security_sensitive"));
 assert.ok(!APPROVED_STRATEGIES.includes("auto_certify"));
});
test("no personal or financial record values are included in coverage evidence",()=>{
 const report=auditNipeDataContinuity();
 const text=JSON.stringify(report);
 assert.doesNotMatch(text,/postgresql:\/\/|password_hash|mfa_secret|email@|connection_string/);
 assert.ok(report.activeUncoveredTables.every(x=>
   /^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/.test(x.table) &&
   Number.isSafeInteger(x.observedRows)
 ));
});
