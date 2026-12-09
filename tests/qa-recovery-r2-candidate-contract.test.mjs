import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {execFileSync} from "node:child_process";

test("QA R2 recovered candidate path normalization is deny-by-default",()=>{
  const output=execFileSync(process.execPath,["scripts/qa_recovery_candidate_r2.mjs","--self-test"],{
    encoding:"utf8",env:{...process.env,BACKUP_RECOVERY_QA_ENABLED:"false"}
  });
  const result=JSON.parse(output.trim());
  assert.equal(result.status,"QA_R2_CANDIDATE_PATH_GUARDS_PASSED");
  assert.equal(result.remote,false);
});

test("QA candidate remote transport has no production bucket, tenant cutover or unguarded execution",()=>{
  const src=fs.readFileSync("scripts/qa_recovery_candidate_r2.mjs","utf8");
  const workflow=fs.readFileSync(".github/workflows/qa-recovery-r2-candidate.yml","utf8");
  assert.match(src,/const BUCKET="edusentia-teacher-library-staging"/);
  assert.doesNotMatch(src,/const BUCKET="edusentia-enterprise-neon"/);
  assert.match(src,/BACKUP_RECOVERY_QA_ENABLED,"true"/);
  assert.match(src,/GITHUB_EVENT_NAME/);
  assert.match(src,/GITHUB_HEAD_REF:process\.env\.GITHUB_REF_NAME,BRANCH/);
  assert.match(src,/real_r2_uploaded,false/);
  assert.match(src,/cutover_authorized,false/);
  assert.match(src,/objects_deleted:deleted/);
  assert.match(src,/sealed_archive_verified:sealedArchiveVerified/);
  assert.match(src,/Encrypted source ZIP does not match/);
  assert.match(src,/sealed-source-archive.zip/);
  assert.match(src,/source_archive_sha256:evidence\.source_archive_sha256/);
  assert.match(src,/cleanup_failed:cleanupFailed/);
  assert.match(src,/realpath|lstat/);
  assert.match(workflow,/vars\.BACKUP_VERIFY_STAGING_PR_ENABLED == 'true'/);
  assert.match(workflow,/vars\.BACKUP_RECOVERY_QA_ENABLED == 'true'/);
  assert.match(workflow,/environment: teacher-library-staging/);
  assert.match(workflow,/needs: backup-qa-opt-in-preflight/);
  assert.match(workflow,/needs\['backup-qa-opt-in-preflight'\]\.outputs\.run_r2 == 'true'/);
  assert.match(workflow,/git diff --name-only HEAD\^ HEAD/);
  assert.match(workflow,/run_r2=false/);
  assert.match(workflow,/GITHUB_HEAD_REF/);
  assert.ok(workflow.includes("github.event_name == 'workflow_dispatch'"));
  assert.ok(workflow.includes("github.ref == 'refs/heads/fix/backup-verify-cpu-resumable-20261206'"));
  assert.ok(workflow.includes("vars.BACKUP_RECOVERY_QA_ENABLED == 'true'"));
  assert.doesNotMatch(workflow,/wrangler deploy/);
  assert.doesNotMatch(workflow,/DATABASE_URL/);
  assert.doesNotMatch(workflow,/PAYSTACK_PROD_CODE_RELEASE_APPROVED/);
});
