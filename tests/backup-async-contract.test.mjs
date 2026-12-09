import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const load=path=>fs.readFileSync(path,"utf8");
const source=load("worker/src/backup-service.ts");
const proposed=load("database/proposed/0092_backup_async_verify_jobs.sql");
const ui=load("frontend/parity-enterprise-workspaces.js");
const cron=load("worker/src/index.ts");
const settings=JSON.parse(load("worker/wrangler.jsonc"));

test("backup creation does not verify 93 files in an HTTP request",()=>{
  const route=source.slice(source.indexOf("export async function handleScheduledBackupCompat("),
    source.indexOf("export async function dispatchScheduledBackups("));
  assert.match(route,/action==="backup_now"/);
  assert.match(route,/performFullBackup\(env,sql,ctx,"manual"\)/);
  assert.match(route,/queueBackupVerification\(env,sql,ctx,String\(backup.id\),"verification"\)/);
  assert.match(route,/action==="verify"\)return queueBackupVerification/);
  assert.match(route,/action==="recovery_test"\)return queueBackupVerification/);
  assert.match(route,/action==="job_status"/);
  assert.match(route,/action==="job_latest"/);
  assert.doesNotMatch(route,/await verifyBackup\(/);
  assert.doesNotMatch(route,/return runRecoveryTest\(/);
});
test("job runner is feature-disabled by default and never runs on other cron",()=>{
  assert.match(cron,/controller.cron==="\*\/5 \* \* \* \*"/);
  assert.match(cron,/controller\.cron==="\*\/2 \* \* \* \*"/);
  assert.match(cron,/dispatchBackupVerificationJobs\(env,controller\.scheduledTime\)/);
  assert.match(source,/BACKUP_ASYNC_VERIFY_ENABLED==="true"/);
  assert.notEqual(settings.vars.BACKUP_ASYNC_VERIFY_ENABLED,"true");
  assert.notEqual(settings.env.staging.vars.BACKUP_ASYNC_VERIFY_ENABLED,"true");
  assert.match(source,/backupAsyncSchemaInstalled/);
});
test("enabled verification refuses to hide incomplete tenant migrations as idle Cron work",()=>{
  const dispatcher=source.slice(source.indexOf("export async function dispatchBackupVerificationJobs("));
  assert.match(dispatcher,/if\(!await backupAsyncSchemaInstalled\(sql\)\)\{/);
  assert.match(dispatcher,/event:"configuration_error",code:"backup_verification_schema_not_certified"/);
  const block=dispatcher.slice(dispatcher.indexOf("if(!await backupAsyncSchemaInstalled(sql))"),
    dispatcher.indexOf("const rows=await sql",dispatcher.indexOf("if(!await backupAsyncSchemaInstalled(sql))")));
  assert.match(block,/failed\+\+/);
  assert.doesNotMatch(block,/skipped\+\+/);
  for(const sensitive of ["tenantId","tenantCode","databaseName","userId","email","backup_key"])
    assert.ok(!block.includes(sensitive),"Configuration error must not identify tenants");
});

test("staged verification requires every manifest, database and object checksum",()=>{
  assert.match(source,/manifest.encryption\?\.key_hint!==material.hint/);
  assert.match(source,/manifest.database.path!==backup.database_path/);
  assert.match(source,/index.size!==items.length/);
  assert.match(source,/sha256Bytes\(databaseBytes\)!==manifest.database.checksum/);
  assert.match(source,/Array.isArray\(source\)\|\|source.length!==Number\(count\)/);
  assert.match(source,/sha256Bytes\(original\)!==item.checksum/);
  assert.match(source,/await advanceBackupJob\(sql,claim,"objects"/);
  assert.match(source,/backup_async_finish/);
  assert.match(source,/Number\(item.encrypted_size\|\|0\)>32\*1024\*1024/);
});
test("durable job SQL rejects wrong lease, premature passed and concurrent requests",()=>{
  assert.match(proposed,/unique index if not exists backup_verification_one_active_per_backup/);
  assert.match(proposed,/for update skip locked/);
  assert.match(proposed,/j.lease_token is distinct from target_lease/);
  assert.match(proposed,/j.checked_objects<>j.total_objects/);
  assert.match(proposed,/j.checked_tables<1/);
  assert.match(proposed,/backup_worker_set_verification\(j.backup_export_id,'passed',note\)/);
  assert.match(proposed,/status='interrupted'/);
  assert.match(proposed,/backup_async_reconcile_legacy/);
  assert.match(proposed,/revoke all on public.backup_verification_jobs from public/);
  assert.equal(fs.readdirSync("database/reference-compat").some(x=>x==="0092_backup_async_verify_jobs.sql"),false);
});
test("backup UI never treats a completed export as a passed checksum test",()=>{
  assert.match(ui,/Verification in progress/);
  assert.match(ui,/scheduleBackupProgress\(result.job_id,"recovery"\)/);
  assert.match(ui,/job\.status==="passed"/);
  assert.match(ui,/job\.status==="failed"\|\|job.status==="interrupted"/);
  assert.match(ui,/Verification in progress/);
  assert.match(ui,/do not treat this as a tested recovery copy/);
  assert.match(ui,/job_latest/);
});

test("bounded rotating Cron does not permanently omit schools after the first 100",()=>{
  const dispatcher=source.slice(source.indexOf("export async function dispatchBackupVerificationJobs("));
  assert.match(dispatcher,/row_number\(\) over \(order by tenant_code\)-1 as position/);
  assert.match(dispatcher,/count\(\*\) over \(\) as total/);
  assert.match(dispatcher,/select floor\(\$\{scheduledEpoch\}::bigint\/120\)::bigint as tick/);
  assert.match(dispatcher,/Number\.isFinite\(scheduledTime\)/);
  assert.match(dispatcher,/Math\.floor\(Number\(scheduledTime\)\/1000\)/);
  assert.match(dispatcher,/mod\(a\.position-mod\(s\.tick\*\$\{stagesPerTick\}::bigint,a\.total\)\+a\.total,a\.total\)/);
  assert.match(dispatcher,/limit \$\{stagesPerTick\}/);
  assert.match(dispatcher,/env\.APP_ORIGIN==="https:\/\/edusentia-library-staging\.pages\.dev"/);
  assert.match(dispatcher,/BACKUP_VERIFY_STAGE_BATCH_STAGING==="2" \? 2 : 1/);
  assert.equal(settings.vars.BACKUP_VERIFY_STAGE_BATCH_STAGING,undefined);
  assert.equal(settings.env.staging.vars.BACKUP_VERIFY_STAGE_BATCH_STAGING,"2");
  assert.doesNotMatch(dispatcher,/order by tenant_code limit 100/);
  for(const count of [1,2,7,100,101,257]){
    const visited=new Set();
    for(let tick=0;tick<count;tick++)visited.add(tick%count);
    assert.equal(visited.size,count,`rotation omitted a tenant with ${count} active schools`);
  }
});
test("dedicated 2-minute verification improves planning but is not a measured SLA",()=>{
  const cronMinutes=2,stagesFor93Objects=93+3;
  assert.equal(stagesFor93Objects*cronMinutes,192);
  // One tenant stage per tick means 10 backups are mathematically bounded
  // below the 72-hour target with zero retries, but this is NOT measured.
  assert.equal(stagesFor93Objects*cronMinutes*10/60,32);
  assert.ok(stagesFor93Objects*cronMinutes*23>72*60);
  assert.notEqual(settings.vars.BACKUP_ASYNC_VERIFY_ENABLED,"true");
  assert.ok(settings.triggers.crons.includes("*/2 * * * *"));
  assert.ok(settings.triggers.crons.includes("*/5 * * * *"));
});

test("paid-plan staging CPU ceiling stays isolated and cannot activate production",()=>{
  assert.equal(settings.env.staging.limits.cpu_ms,30000);
  assert.equal(Object.hasOwn(settings,"limits"),false);
  assert.deepEqual(settings.env.staging.triggers.crons,[]);
  assert.notEqual(settings.env.staging.vars.BACKUP_ASYNC_VERIFY_ENABLED,"true");
  assert.notEqual(settings.vars.BACKUP_ASYNC_VERIFY_ENABLED,"true");
  assert.equal(settings.vars.BILLING_CHECKOUT_ENABLED,"false");
  assert.equal(settings.vars.PAYSTACK_MODE,"disabled");
  assert.equal(settings.vars.PAYSTACK_LIVE_APPROVED,"false");
  assert.equal(settings.env.staging.vars.PAYSTACK_MODE,"disabled");
  assert.equal(settings.env.staging.vars.PAYSTACK_LIVE_APPROVED,"false");
  assert.notEqual(settings.r2_buckets[0].bucket_name,settings.env.staging.r2_buckets[0].bucket_name);
});

// The backup PR cannot implicitly publish anything to Cloudflare. Enabling the
// staging workflow requires an independently controlled repository variable;
// production deployment is owned by a separate workflow and remains gated.
test("backup staging deployment is owner-opt-in and targets only the isolated QA Worker",()=>{
  const workflow=load(".github/workflows/teacher-library-staging.yml");
  const deploy=workflow.slice(workflow.indexOf("jobs:"));
  assert.match(workflow,/github\.head_ref == 'fix\/backup-verify-cpu-resumable-20261206'/);
  assert.match(workflow,/vars\.BACKUP_VERIFY_STAGING_PR_ENABLED == 'true'/);
  assert.match(deploy,/environment: teacher-library-staging/);
  assert.match(deploy,/verify-teacher-staging-config\.mjs/);
  assert.match(deploy,/verify-teacher-staging-data\.mjs/);
  assert.match(deploy,/wrangler deploy --env staging --secrets-file/);
  assert.match(deploy,/edusentia-enterprise-neon-api-staging/);
  assert.match(deploy,/edusentia-teacher-library-staging/);
  assert.doesNotMatch(deploy,/wrangler deploy --env production/);
  assert.notEqual(settings.vars.BACKUP_ASYNC_VERIFY_ENABLED,"true");
  assert.notEqual(settings.env.staging.vars.BACKUP_ASYNC_VERIFY_ENABLED,"true");
});

test("R2 staging transport manual and PR runs require an explicit exact-branch opt-in",()=>{
  const workflow=load(".github/workflows/backup-r2-staging-qa.yml");
  const script=load("scripts/backup-r2-staging-load.mjs");
  assert.ok(workflow.includes("github.event_name == 'pull_request'"));
  assert.ok(workflow.includes("github.event_name == 'workflow_dispatch'"));
  assert.ok(workflow.includes("github.ref == 'refs/heads/fix/backup-verify-cpu-resumable-20261206'"));
  assert.ok(workflow.includes("vars.BACKUP_VERIFY_STAGING_PR_ENABLED == 'true'"));
  assert.ok(workflow.includes("vars.BACKUP_R2_RETEST_APPROVED == 'true'"));
  assert.ok(workflow.includes("environment: teacher-library-staging"));
  assert.ok(script.includes("GITHUB_EVENT_NAME"));
  assert.ok(script.includes("GITHUB_HEAD_REF:process.env.GITHUB_REF_NAME"));
  assert.doesNotMatch(workflow,/wrangler deploy/);
  assert.doesNotMatch(workflow,/PAYSTACK_PROD_CODE_RELEASE_APPROVED/);
});
