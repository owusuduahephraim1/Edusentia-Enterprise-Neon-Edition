import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const source=readFileSync("worker/src/restore-service.ts","utf8");
const ui=readFileSync("frontend/parity-enterprise-workspaces.js","utf8");

test("live restore performs and verifies safety backup before any identity or table mutation",()=>{
  const action=source.slice(source.indexOf("export async function executeRestore("));
  const indices=[
    'await parseRestore(env,ctx,bytes,snap)',
    'await performFullBackup(env,sql,ctx,"pre_restore")',
    'await verifyBackup(env,sql,ctx,String(pre.id))',
    'await reconcileUsers(sql,ctx,prepared.payload.auth_users||[])',
    'public.school_restore_clear_operational_data'
  ].map(piece=>action.indexOf(piece));
  assert.ok(indices.every(n=>n>=0),"all safety and mutation stages must exist");
  assert.deepEqual(indices,[...indices].sort((a,b)=>a-b),"safety verification must run before live writes");
  assert.match(action,/verified.status!=="passed"/);
  assert.match(action,/restore_prebackup_unverified/);
});

test("restoration requires exact tenant code and every operational-table inventory",()=>{
  const parser=source.slice(source.indexOf("async function parseRestore("),source.indexOf("async function reconcileUsers("));
  assert.match(parser,/sourceCode!==ctx\.tenantCode/);
  assert.match(parser,/restore_wrong_tenant/);
  assert.match(parser,/Object\.prototype\.hasOwnProperty\.call\(manifest\.database\.row_counts,table\)/);
  assert.match(parser,/restore_incomplete_scope/);
});

test("portable-only restore never claims complete-system certification",()=>{
  assert.match(source,/full_school_recovery_certified:false/);
  assert.doesNotMatch(source,/Full school restore passed:/);
  assert.match(ui,/Portable restore completed/);
  assert.match(ui,/Complete finance, audit, and full-database recovery remains uncertified/);
});

test("principal signatures and all current protected storage categories are mandatory",()=>{
  assert.match(source,/"headteacher-signatures","principal-signatures","report-card-templates"/);
  assert.match(source,/declaredBuckets\.length!==allBuckets\.length/);
  assert.match(source,/restore_incomplete_protected_storage_scope/);
  assert.match(source,/restore_unrecognized_storage_category/);
});
