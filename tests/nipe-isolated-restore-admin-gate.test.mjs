import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const worker=readFileSync("worker/src/backup-service.ts","utf8");
const frontend=readFileSync("frontend/parity-enterprise-workspaces.js","utf8");
const handler=worker.slice(worker.indexOf("export async function handleScheduledBackupCompat("));

test("only verified school administrators access isolated restore status",()=>{
  assert.match(handler,/if\(ctx\.role!=="system_admin"\)/);
  assert.match(handler,/if\(action==="isolated_restore_status"\)/);
  assert.match(handler,/if\(ctx\.assuranceLevel<2\)fail\("Verified administrator MFA required"/);
});
test("production isolated restore start fails closed without a real executor",()=>{
  const start=handler.slice(handler.indexOf('if(action==="isolated_restore_start")'),handler.indexOf('if(action==="recovery_test")'));
  assert.match(start,/isolated_restore_not_ready/);
  assert.match(start,/409/);
  assert.doesNotMatch(start,/return\s*\{[^}]*certified:true/);
});
test("status does not misrepresent in-memory checks as physical recovery",()=>{
  const status=handler.slice(handler.indexOf('if(action==="isolated_restore_status")'),handler.indexOf('if(action==="isolated_restore_start")'));
  assert.match(status,/start_allowed:nipeRecoveryAllowed/);
  assert.match(handler,/NIS_REAL_RECOVERY_EXECUTOR_READY==="true"/);
  assert.match(handler,/NIS_RECOVERY_WORKFLOW_DISPATCH_TOKEN/);
  assert.match(handler,/ctx.tenantCode==="NIS-000001"/);
  assert.match(handler,/ref:"main"/);
  assert.match(handler,/realRestorationCertified:false/);
  assert.match(status,/full_school_recovery_certified:false/);
  assert.match(status,/no_live_data_modified:true/);
});
test("UI displays queued protected execution without false completion",()=>{
  assert.match(frontend,/<h4>Test Restore Safely<\/h4>/);
  assert.match(frontend,/isolatedStatus\?\.start_allowed===true\?'':'disabled'/);
  assert.match(frontend,/scheduledBackup\("isolated_restore_start"/);
  assert.match(frontend,/status!=="queued"/);
  assert.match(frontend,/Safe restore test queued/);
  assert.match(frontend,/scheduledBackup\("execute_restore_import"/);
});
