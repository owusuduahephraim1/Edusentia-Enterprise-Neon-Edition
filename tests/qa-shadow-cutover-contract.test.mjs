import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const sql=fs.readFileSync("database/proposed/0094_qa_shadow_recovery_cutover.sql","utf8");
test("shadow recovery proof never mutates real tenant routing or live R2",()=>{
  assert.match(sql,/QA-ONLY SHADOW RELEASE CONTROL/);
  assert.match(sql,/create table if not exists platform\.qa_recovery_shadow_pointer/);
  assert.match(sql,/platform\.qa_recovery_shadow_switch/);
  assert.match(sql,/platform\.qa_recovery_shadow_rollback/);
  assert.match(sql,/current_database\(\)<>'edusentia'/);
  assert.match(sql,/current_user<>'edusentia_owner'/);
  assert.match(sql,/tenant_code='QA_EDUSENTIA_BILLING'/);
  assert.match(sql,/database_replay_verified/);
  assert.match(sql,/r2_objects_verified/);
  assert.match(sql,/verified_at<now\(\)-interval '1 hour'/);
  assert.match(sql,/evidence\.consumed_generation is not null/);
  assert.match(sql,/for update/);
  assert.match(sql,/SHADOW_SWITCH/);
  assert.match(sql,/SHADOW_ROLLBACK/);
  assert.match(sql,/live_routing_modified',false/);
  assert.doesNotMatch(sql,/\bupdate\s+(?:platform\.)?tenant_control\b/i);
  assert.doesNotMatch(sql,/\bdelete\s+from\s+(?:platform\.)?tenant_control\b/i);
  assert.doesNotMatch(sql,/\btruncate\s+(?:table\s+)?(?:platform\.)?tenant_control\b/i);
  assert.doesNotMatch(sql,/\bgrant\s+.*?to\s+edusentia_worker_runtime\b/i);
  assert.doesNotMatch(sql,/\bwrangler\b|\bR2\.put\(|\bR2\.delete\(/);
});
test("shadow recovery SQL is not in production or tenant migration installers",()=>{
  const sourceFiles=[
    "worker/src/restore-service.ts",
    "worker/src/backup-service.ts",
    "worker/wrangler.jsonc",
    ".github/workflows/deploy-worker.yml"
  ];
  for(const f of sourceFiles){
    assert.ok(!fs.readFileSync(f,"utf8").includes("0094_qa_shadow_recovery_cutover"),
      "QA shadow cutover cannot be wired into production "+f);
  }
  assert.match(fs.readFileSync("worker/src/restore-service.ts","utf8"),
    /const CERTIFIED_ISOLATED_RESTORE_ENGINE=false;/);
});
