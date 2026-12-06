import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const journal=fs.readFileSync("database/proposed/0092_backup_async_verify_jobs.sql","utf8");
const audit=fs.readFileSync("database/proposed/0095_backup_recovery_interruption_audit.sql","utf8");
const worker=fs.readFileSync("worker/src/backup-service.ts","utf8");
const ui=fs.readFileSync("frontend/parity-enterprise-workspaces.js","utf8");
const config=JSON.parse(fs.readFileSync("worker/wrangler.jsonc","utf8"));

test("resumable journal claims expire and stale workers cannot overwrite checkpoints",()=>{
  for(const p of [/for update skip locked/,/lease_token=gen_random_uuid\(\)/,
     /j\.lease_token is distinct from target_lease/,/j\.lease_until<now\(\)/,
     /j\.checked_objects\+added_objects<>target_next_object/,
     /j\.checked_objects<>j\.total_objects/,
     /attempts=0, -- completed checkpoint resets consecutive retry allowance/])
    assert.match(journal,p);
  assert.match(journal,/set status='interrupted'/);
  assert.match(journal,/when terminal then 'interrupted' else 'queued'/);
  assert.match(journal,/case when target_integrity_failure then 'failed' else 'interrupted' end/);
  // A failed rehearsal is not grounds to erase an earlier successful checksum.
  assert.doesNotMatch(journal,/backup_worker_set_verification\(j\.backup_export_id,'not_tested'/);
  assert.match(journal,/backup_worker_set_verification\(j\.backup_export_id,'failed'/);
  assert.match(journal,/backup_async_reconcile_legacy\(\)/);
  assert.match(journal,/returns integer language plpgsql security definer set search_path=public,pg_catalog\s+as \$fn\$\s*begin\s*return 0;/);
});

test("per-ID reconciliation demands MFA, old timestamp, absent live lease and append-only evidence",()=>{
  assert.match(audit,/status in \('processing','passed','failed','interrupted'\)/);
  assert.match(audit,/recovery_test_id uuid not null unique/);
  assert.match(audit,/on delete restrict/);
  assert.match(audit,/current_setting\('app\.aal',true\)<>'2'/);
  assert.match(audit,/current_setting\('app\.user_id',true\) is distinct from target_actor::text/);
  assert.match(audit,/p\.role='system_admin' and p\.active and p\.mfa_required/);
  assert.match(audit,/r\.started_at>now\(\)-interval '60 minutes'/);
  assert.match(audit,/j\.status in \('queued','processing'\)/);
  assert.match(audit,/r\.started_at is distinct from target_started_at/);
  assert.match(audit,/insert into public\.audit_log/);
  assert.match(audit,/BACKUP_RECOVERY_REHEARSAL_INTERRUPTED/);
  assert.match(audit,/outcome_classification='execution_incomplete'/);
  assert.doesNotMatch(audit,/update public\.backup_exports/i);
  assert.doesNotMatch(audit,/delete from public\.recovery_test_runs/i);
  assert.match(audit,/alter table public\.backup_recovery_reconciliation_events enable row level security/);
  assert.match(audit,/trg_backup_recovery_reconciliation_immutable/);
  assert.match(audit,/before update or delete on public\.backup_recovery_reconciliation_events/);
});

test("Cron avoids bulk legacy mutation; operator must inspect and confirm action",()=>{
  const dispatch=worker.slice(worker.indexOf("export async function dispatchBackupVerificationJobs("));
  assert.doesNotMatch(dispatch,/backup_async_reconcile_legacy/);
  assert.match(worker,/BACKUP_RECOVERY_RECONCILIATION_ENABLED!=="true"/);
  assert.match(worker,/backupReconciliationSchemaInstalled\(sql\)/);
  assert.match(worker,/recovery_review_candidates/);
  assert.match(worker,/recovery_reconcile_one/);
  assert.match(ui,/reviewIncompleteRecoveryAttempts/);
  assert.match(ui,/openModal\("Review unfinished rehearsal"/);
  assert.match(ui,/Confirm interrupted execution/);
  assert.doesNotMatch(ui,/window\.confirm\(/);
  assert.match(ui,/legacy_worker_exit_unconfirmed/);
  assert.match(ui,/backup_integrity_unmodified!==true/);
  assert.match(ui,/reconciliationAvailable=policy\?\.recovery_reconciliation_available===true/);
  assert.equal(config.vars.BACKUP_RECOVERY_RECONCILIATION_ENABLED,undefined);
  assert.equal(config.env.staging.vars.BACKUP_RECOVERY_RECONCILIATION_ENABLED,"false");
  assert.notEqual(config.vars.BACKUP_ASYNC_VERIFY_ENABLED,"true");
  assert.deepEqual(config.env.staging.triggers.crons,[]);
});
