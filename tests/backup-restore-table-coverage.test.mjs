import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

test("all 64 exported tables are accounted for while 10 protected evidence categories remain separate",()=>{
  const backup=fs.readFileSync("worker/src/backup-service.ts","utf8");
  const restore=fs.readFileSync("worker/src/restore-service.ts","utf8");
  const archive=fs.readFileSync("scripts/qa_recovery_archive.py","utf8");
  const subset=(src,anchor)=>{
    const part=src.slice(src.indexOf(anchor),src.indexOf("] as const;",src.indexOf(anchor)));
    return [...part.matchAll(/"([a-z_]+)"/g)].map(m=>m[1]);
  };
  const exported=subset(backup,"const TABLES=[");
  const operational=subset(restore,"const RESTORABLE_TABLES=[");
  assert.equal(exported.length,64);
  assert.equal(operational.length,54);
  assert.equal(new Set(exported).size,64);
  const excluded=exported.filter(x=>!operational.includes(x));
  assert.deepEqual(excluded,[
    "data_retention_policies","privacy_requests","security_events","security_verification_runs",
    "recovery_test_runs","audit_log","audit_log_archives","audit_log_archive_entries",
    "client_error_events","system_maintenance_log"
  ]);
  assert.deepEqual(operational.filter(x=>!exported.includes(x)),[]);
  for(const table of excluded)assert.ok(archive.includes('"'+table+'"'),"Untracked backed-up table: "+table);
  assert.match(archive,/missing required 64-table \+ auth inventory/);
  assert.match(archive,/audit_and_privacy_tables_preserved_in_qa_snapshot/);
  assert.match(archive,/cutover_authorized": False/);
});
