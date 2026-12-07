import test from "node:test";
import assert from "node:assert/strict";
import {
  BACKUP_CHECK_SQL,WWM_ONBOARDING_TABLE_LIMITS,WWM_PUBLIC_TABLES_SQL,
  verifyBackupReadiness
} from "../scripts/verify-teacher-production-backup-readiness.mjs";

const url="postgresql://edusentia_runtime:synthetic-test-only@ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech/edusentia";
const nis="edusentia_nis_000001",wwm="edusentia_wwm_000003";
const tablenames=[...Object.keys(WWM_ONBOARDING_TABLE_LIMITS),
  ...Array.from({length:117},(_,i)=>"other_empty_"+i)];
function simulate(pass=[nis,wwm],options={}){
  const visited=[];
  const run=(connection,sql)=>{
    const database=connection.pathname.slice(1);
    visited.push({database,sql});
    if(sql.includes("current_database()"))return "1";
    if(sql.includes("FROM platform.tenant_control"))
      return options.registry||"NIS|"+nis+"\nWWM-000003|"+wwm;
    if(sql===BACKUP_CHECK_SQL)return pass.includes(database)?"1":"0";
    if(sql===WWM_PUBLIC_TABLES_SQL){
      if(options.invalidInventory)return "unknown-name|f";
      return tablenames.map(name=>name+"|"+(options.foreignTable===name?"f":"r")).join("\n");
    }
    if(sql.includes(" AS row_count FROM public.")){
      const base={...WWM_ONBOARDING_TABLE_LIMITS,...options.override};
      return tablenames.map(name=>name+"|"+(base[name]??0)).join("\n");
    }
    throw Error("Unexpected SQL in production backup preflight");
  };
  return {visited,run};
}
test("release gate checks recovery-backed full backups for every populated school, read-only",()=>{
  const x=simulate();
  assert.deepEqual(verifyBackupReadiness({bootstrapUrl:url,run:x.run}),{checked:2,approved:true});
  assert.deepEqual(x.visited.filter(v=>v.sql===BACKUP_CHECK_SQL).map(v=>v.database),[nis,wwm]);
  assert.equal(x.visited.filter(v=>v.sql===WWM_PUBLIC_TABLES_SQL).length,0);
  assert.match(BACKUP_CHECK_SQL,/verification_status='passed'/);
  assert.match(BACKUP_CHECK_SQL,/encrypted IS TRUE/);
  assert.match(BACKUP_CHECK_SQL,/expires_at > now\(\)/);
  assert.match(BACKUP_CHECK_SQL,/72 hours/);
  assert.match(BACKUP_CHECK_SQL,/recovery_test_runs r/);
  assert.match(BACKUP_CHECK_SQL,/r\.status='passed'/);
  assert.match(BACKUP_CHECK_SQL,/checked_tables,0\)>0/);
  assert.match(BACKUP_CHECK_SQL,/ORDER BY recent.completed_at DESC/);
  assert.match(BACKUP_CHECK_SQL,/b.id=\(/);
  assert.match(BACKUP_CHECK_SQL,/offsite_copied_at IS NOT NULL/);
  assert.match(BACKUP_CHECK_SQL,/offsite_copy_note/);
  assert.match(BACKUP_CHECK_SQL,/b.offsite_copied_at>=b.completed_at/);
  assert.match(BACKUP_CHECK_SQL,/b.offsite_copied_at<=now\(\)/);
  assert.match(BACKUP_CHECK_SQL,/r.checked_storage_bytes,0\)>=b.storage_bytes/);
  assert.match(BACKUP_CHECK_SQL,/jsonb_each_text/);
  assert.match(BACKUP_CHECK_SQL,/checked_storage_objects,0\)>0/);
  assert.match(BACKUP_CHECK_SQL,/checked_storage_bytes,0\)>=b.storage_bytes/);
  assert.match(BACKUP_CHECK_SQL,/pending.status IN \('pending','processing'\)/);
  assert.doesNotMatch(BACKUP_CHECK_SQL,/DELETE FROM|UPDATE |INSERT INTO|TRUNCATE |DROP /i);
});
test("latest backup requirement never accepts an older 72-hour backup in preference to an unverified newest one",()=>{
  // The release SQL must pin b.id to the most recently completed full
  // backup. A WHERE EXISTS for any passed backup would falsely greenlight
  // the current Nipe state (newest untested, older passed, zero offsite).
  assert.match(BACKUP_CHECK_SQL,/WHERE b.id=\(\s*SELECT recent.id/);
  assert.match(BACKUP_CHECK_SQL,/ORDER BY recent.completed_at DESC NULLS LAST, recent.created_at DESC, recent.id DESC/);
  assert.doesNotMatch(BACKUP_CHECK_SQL,/WHERE b.backup_type='full' AND b.status='completed'\s+AND b.verification_status='passed'/);
  assert.match(BACKUP_CHECK_SQL,/AND b.verification_checked_at>=b.completed_at/);
  assert.match(BACKUP_CHECK_SQL,/AND b.offsite_copied_at IS NOT NULL/);
  assert.match(BACKUP_CHECK_SQL,/b.checksum ~/);
  assert.match(BACKUP_CHECK_SQL,/AND NOT EXISTS \(/);
});

test("PostgreSQL 17 can concatenate public relation names with explicitly cast relation kinds",()=>{
  // A bare c.relkind is pg_catalog."char". Text || "char" is ambiguous
  // in PG17, resulting in SQLSTATE 42725 and blocking production release.
  assert.match(WWM_PUBLIC_TABLES_SQL,/c\.relname\|\|'\|'\|\|c\.relkind::text/);
  assert.doesNotMatch(WWM_PUBLIC_TABLES_SQL,/c\.relname\|\|'\|'\|\|c\.relkind"/);
  assert.match(WWM_PUBLIC_TABLES_SQL,/c\.relkind IN \('r','p','m','f'\)/);
});
test("NIS backup and passed recovery test allow bounded WWM registration baseline",()=>{
  const x=simulate([nis]);
  assert.deepEqual(verifyBackupReadiness({bootstrapUrl:url,run:x.run}),{checked:2,approved:true});
  assert.equal(x.visited.filter(v=>v.sql===WWM_PUBLIC_TABLES_SQL).length,1);
  assert.equal(x.visited.filter(v=>v.sql.includes(" AS row_count FROM public.")).length,1);
  assert.match(WWM_PUBLIC_TABLES_SQL,/relkind IN \('r','p','m','f'\)/);
});
test("release always fails if NIS lacks a current recovery-tested backup",()=>{
  for(const completed of [[],[wwm]]){
    const x=simulate(completed);
    assert.throws(()=>verifyBackupReadiness({bootstrapUrl:url,run:x.run}),/Production migration blocked/);
  }
});
test("WWM onboarding exception fails closed on operational rows or modified onboarding records",()=>{
  for(const override of [{other_empty_9:1},{profiles:2},{audit_log:15},{grading_scales:7}]){
    const x=simulate([nis],{override});
    assert.throws(()=>verifyBackupReadiness({bootstrapUrl:url,run:x.run}),/WWM onboarding-only exception failed/);
  }
});
test("WWM onboard exception refuses unreadable or foreign-table schemas",()=>{
  for(const options of [{invalidInventory:true},{foreignTable:"other_empty_8"}]){
    const x=simulate([nis],options);
    assert.throws(()=>verifyBackupReadiness({bootstrapUrl:url,run:x.run}),/WWM onboarding-only exception failed/);
  }
});
test("backup preflight rejects unknown schools, unsafe registry, mismatched credentials, and SQL failures",()=>{
  const x=simulate();
  assert.throws(()=>verifyBackupReadiness({bootstrapUrl:url.replace("edusentia_runtime","edusentia_worker_login"),run:x.run}));
  assert.throws(()=>verifyBackupReadiness({bootstrapUrl:url,run:(_u,sql)=>
    sql.includes("current_database()")?"0":""}),/identity mismatch/);
  assert.throws(()=>verifyBackupReadiness({bootstrapUrl:url,run:(_u,sql)=>
    sql.includes("current_database()")?"1":sql.includes("platform.tenant_control")?
      "NIS|"+nis+"\nWWM|"+nis:"1"}),/Invalid school database registry/);
  const another=simulate([nis],{registry:"NIS|"+nis+"\nABC|edusentia_abc_999"});
  assert.throws(()=>verifyBackupReadiness({bootstrapUrl:url,run:another.run}),/Production migration blocked/);
  assert.throws(()=>verifyBackupReadiness({bootstrapUrl:url,run:()=>{throw Error("Database unavailable");}}));
});
