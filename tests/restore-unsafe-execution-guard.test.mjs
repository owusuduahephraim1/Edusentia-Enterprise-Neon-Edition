import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read=path=>fs.readFileSync(path,"utf8");

test("unsafe in-place full-school restore remains disabled without a bypass flag",()=>{
  const source=read("worker/src/restore-service.ts");
  assert.match(source,/const CERTIFIED_ISOLATED_RESTORE_ENGINE=false;/);
  const gate=source.slice(source.indexOf("function requireCertifiedRestoreEngine()"),
    source.indexOf("function owned("));
  assert.match(gate,/if\(!CERTIFIED_ISOLATED_RESTORE_ENGINE\)/);
  assert.match(gate,/restore_engine_not_certified",503/);
  const prepare=source.slice(source.indexOf("export async function prepareRestore("),
    source.indexOf("export async function cancelRestore("));
  assert.ok(prepare.indexOf("requireCertifiedRestoreEngine()")>
    prepare.indexOf('ctx.role!=="system_admin"'));
  assert.ok(prepare.indexOf("requireCertifiedRestoreEngine()")<
    prepare.indexOf("school_restore_begin("));
  const execute=source.slice(source.indexOf("export async function executeRestore("));
  assert.ok(execute.indexOf("requireCertifiedRestoreEngine()")<
    execute.indexOf('object.arrayBuffer()'));
  assert.ok(execute.indexOf("requireCertifiedRestoreEngine()")<
    execute.indexOf("school_restore_clear_operational_data"));
  const transfer=source.slice(source.indexOf("export async function handleRestoreTransfer("),
    source.indexOf("export async function prepareRestore("));
  assert.match(transfer,/if\(!CERTIFIED_ISOLATED_RESTORE_ENGINE\)/);
  assert.ok(transfer.indexOf("CERTIFIED_ISOLATED_RESTORE_ENGINE")<
    transfer.indexOf("verifyTransfer("));
});

test("UI never offers an unsafe restoration or misleading safety promise",()=>{
  const ui=read("frontend/parity-enterprise-workspaces.js");
  assert.match(ui,/const RESTORE_UI_CERTIFIED=false;/);
  assert.match(ui,/if\(!RESTORE_UI_CERTIFIED\)/);
  assert.match(ui,/<input id="restoreZipFile"[^>]+disabled>/);
  assert.match(ui,/<button class="button danger" id="restoreZipOpen"[^>]+disabled/);
  assert.match(ui,/rollback-safe recovery/);
  assert.match(ui,/Create backup/);
  assert.match(ui,/data-backup-download/);
});

test("production and staging configuration cannot bypass restore certification",()=>{
  const config=JSON.parse(read("worker/wrangler.jsonc"));
  const runtime=read("worker/src/restore-service.ts");
  for(const variables of [config.vars,config.env.staging.vars]){
    assert.equal(Object.keys(variables).some(k=>/^RESTORE_.*(?:ENABLED|CERTIFIED|SAFE|OVERRIDE)$/.test(k)),false);
  }
  assert.match(runtime,/const CERTIFIED_ISOLATED_RESTORE_ENGINE=false;/);
});
