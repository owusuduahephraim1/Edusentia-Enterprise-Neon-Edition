import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read=path=>fs.readFileSync(path,"utf8");

test("QA atomic recovery SQL replays every approved table in one PostgreSQL function",()=>{
  const worker=read("worker/src/restore-service.ts");
  const sql=read("database/proposed/0093_qa_isolated_atomic_restore_replay.sql");
  const allowed=worker.slice(worker.indexOf("const RESTORABLE_TABLES=["),
    worker.indexOf("] as const;")).match(/"([a-z_]+)"/g).map(s=>s.slice(1,-1));
  const sqlList=sql.slice(sql.indexOf("allowlist constant text[]:=array["),
    sql.indexOf("  ];",sql.indexOf("allowlist constant text[]:=array[")));
  const entries=[...sqlList.matchAll(/'([a-z_]+)'/g)].map(m=>m[1]);
  assert.equal(allowed.length,54);
  assert.deepEqual(entries,allowed,"SQL and Worker restore inventory must remain in identical dependency order");
  assert.match(sql,/create or replace function public\.qa_restore_atomic_replay\(/);
  assert.match(sql,/current_database\(\) !~ '\^edusentia_backup_restore_/);
  assert.match(sql,/pg_get_userbyid\(datdba\)[\s\S]*?'edusentia_provisioner'/);
  assert.match(sql,/target\.id is null/);
  assert.match(sql,/from jsonb_object_keys\(target_tables\)/);
  assert.match(sql,/from jsonb_object_keys\(target_expected_counts\)/);
  assert.match(sql,/jsonb_array_length\(target_tables->name\)/);
  assert.match(sql,/perform public\.school_restore_clear_operational_data\(target_job\)/);
  assert.match(sql,/rows_applied:=public\.school_restore_apply_table\(target_job,name,target_tables->name\)/);
  assert.match(sql,/public\.school_restore_complete\(/);
  assert.match(sql,/revoke all on function public\.qa_restore_atomic_replay\(/);
  assert.doesNotMatch(sql,/grant execute on function public\.qa_restore_atomic_replay/);
});

test("QA atomic replay is not automatically installed in production or active QA",()=>{
  const migration="0093_qa_isolated_atomic_restore_replay";
  for(const path of [
    "database/reference-compat/install-operational-parity.sh",
    "scripts/update-isolated-operational-tenants.sh",
    "database/tenant-template/install.sh",
    ".github/workflows/deploy-worker.yml",
    "worker/src/restore-service.ts"
  ])assert.ok(!read(path).includes(migration),path+" must not automatically apply QA-only SQL");
  const restore=read("worker/src/restore-service.ts");
  assert.match(restore,/const CERTIFIED_ISOLATED_RESTORE_ENGINE=false;/);
  const config=JSON.parse(read("worker/wrangler.jsonc"));
  assert.equal(config.vars.PAYSTACK_MODE,"disabled");
  assert.equal(config.env.staging.vars.PAYSTACK_MODE,"disabled");
});
