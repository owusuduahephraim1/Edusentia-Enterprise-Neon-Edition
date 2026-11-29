import test from "node:test";
import assert from "node:assert/strict";
import {BACKUP_CHECK_SQL,verifyBackupReadiness}
  from "../scripts/verify-teacher-production-backup-readiness.mjs";

const url="postgresql://edusentia_runtime:synthetic-test-only@ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech/edusentia";
function simulate(pass=["edusentia_nis_000001","edusentia_wwm_000003"]){
  const visited=[];
  const run=(connection,sql)=>{
    const database=connection.pathname.slice(1);
    visited.push({database,sql});
    if(sql.includes("current_database()"))return "1";
    if(sql.includes("FROM platform.tenant_control"))
      return "NIS|edusentia_nis_000001\nWWM|edusentia_wwm_000003";
    if(sql===BACKUP_CHECK_SQL)return pass.includes(database)?"1":"0";
    throw Error("Unexpected SQL in backup preflight");
  };
  return {visited,run};
}
test("release gate checks recovery-backed full backups for every active school, read-only",()=>{
  const x=simulate();
  assert.deepEqual(verifyBackupReadiness({bootstrapUrl:url,run:x.run}),{checked:2,approved:true});
  assert.deepEqual(x.visited.filter(v=>v.sql===BACKUP_CHECK_SQL).map(v=>v.database),
    ["edusentia_nis_000001","edusentia_wwm_000003"]);
  assert.match(BACKUP_CHECK_SQL,/verification_status='passed'/);
  assert.match(BACKUP_CHECK_SQL,/encrypted IS TRUE/);
  assert.match(BACKUP_CHECK_SQL,/expires_at > now\(\)/);
  assert.match(BACKUP_CHECK_SQL,/72 hours/);
  assert.match(BACKUP_CHECK_SQL,/recovery_test_runs r/);
  assert.match(BACKUP_CHECK_SQL,/r\.status='passed'/);
  assert.match(BACKUP_CHECK_SQL,/checked_tables,0\)>0/);
  assert.doesNotMatch(BACKUP_CHECK_SQL,/DELETE FROM|UPDATE |INSERT INTO|TRUNCATE |DROP /i);
});
test("backup preflight refuses deployment if either live school is missing verification",()=>{
  for(const completed of [[],["edusentia_nis_000001"],["edusentia_wwm_000003"]]){
    const x=simulate(completed);
    assert.throws(()=>verifyBackupReadiness({bootstrapUrl:url,run:x.run}),/Production migration blocked/);
  }
});
test("backup preflight blocks unsafe registry, mismatched credentials, and SQL failure",()=>{
  const x=simulate();
  assert.throws(()=>verifyBackupReadiness({bootstrapUrl:url.replace("edusentia_runtime","edusentia_worker_login"),run:x.run}));
  assert.throws(()=>verifyBackupReadiness({bootstrapUrl:url,run:(_u,sql)=>
    sql.includes("current_database()")?"0":""}),/identity mismatch/);
  assert.throws(()=>verifyBackupReadiness({bootstrapUrl:url,run:(_u,sql)=>
    sql.includes("current_database()")?"1":sql.includes("platform.tenant_control")?
      "NIS|edusentia_nis_000001\nWWM|edusentia_nis_000001":"1"}),/Invalid school database registry/);
  assert.throws(()=>verifyBackupReadiness({bootstrapUrl:url,run:()=>{throw Error("Database unavailable");}}));
});
