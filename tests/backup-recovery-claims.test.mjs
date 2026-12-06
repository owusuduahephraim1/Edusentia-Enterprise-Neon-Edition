import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const ui=fs.readFileSync("frontend/parity-enterprise-workspaces.js","utf8");
const worker=fs.readFileSync("worker/src/backup-service.ts","utf8");
const restore=fs.readFileSync("worker/src/restore-service.ts","utf8");
const wrangler=JSON.parse(fs.readFileSync("worker/wrangler.jsonc","utf8"));

test("backup admin UI does not imply that a passed checksum rehearsal certifies disaster recovery",()=>{
  assert.match(ui,/A Verified badge or integrity rehearsal checks encrypted data, but does not certify an independent Neon and R2 restoration/);
  assert.match(ui,/Historical recovery-test records represent in-memory integrity rehearsals/);
  assert.doesNotMatch(ui,/only a passed recovery test certifies restoration readiness/);
  assert.match(ui,/>Integrity rehearsal<\/button>/);
  assert.match(ui,/recovery history confirms checksum verification, not an independent school restoration/);
  assert.match(ui,/No successful recovery evidence was recorded/);
});

test("verification actions are hidden until tenant journal and feature flag are ready",()=>{
  assert.match(worker,/integrity_verification_available:backupAsyncEnabled\(env\)&&await backupAsyncSchemaInstalled\(sql\)/);
  assert.match(worker,/independent_restore_certified:false/);
  assert.match(ui,/verificationAvailable=policy\?\.integrity_verification_available===true/);
  assert.match(ui,/verificationAvailable\?'<button/);
  assert.match(ui,/Integrity checks unavailable/);
  assert.match(ui,/Verification temporarily unavailable/);
  assert.match(worker,/if\(!backupAsyncEnabled\(env\)\)backupAsyncUnavailable\(\)/);
});

test("legacy integrity rehearsal still does NOT perform separate database or R2 restore",()=>{
  const action=worker.match(/if\(action==="recovery_test"\)[^\n]+/);
  assert.ok(action);
  assert.match(action[0],/queueBackupVerification\(env,sql,ctx,/);
  assert.match(action[0],/"recovery"\)/);
  assert.match(restore,/const CERTIFIED_ISOLATED_RESTORE_ENGINE=false;/);
  assert.notEqual(wrangler.vars.BACKUP_ASYNC_VERIFY_ENABLED,"true");
  assert.notEqual(wrangler.env.staging.vars.BACKUP_ASYNC_VERIFY_ENABLED,"true");
});
