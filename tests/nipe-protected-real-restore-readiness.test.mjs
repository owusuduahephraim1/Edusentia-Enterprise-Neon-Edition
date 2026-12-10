import test from 'node:test';
import assert from 'node:assert/strict';
import {auditProtectedRecoveryPrereqs} from '../scripts/nipe-protected-real-restore-readiness.mjs';
const good={
  NIS_PRIVATE_DATA_PROCESSING_APPROVED:'true',
  NIS_PRODUCTION_SOURCE_URL:'postgresql://nipe_backup_readonly:synthetic_secret@ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech/edusentia_nis_000001?sslmode=require',
  NIS_ISOLATED_DATABASE_URL:'postgresql://nipe_isolated_restore_20261208:synthetic_secret@ep-soft-snow-b5pdbtl4.c-7.us-east-2.aws.neon.tech/edusentia_nis_real_recovery_20261208?sslmode=require',
  NIS_FULL_PG_KEY_HEX:'a'.repeat(64),
  NIS_NEON_API_KEY:'synthetic_dryrun_neon_credential',
  NIS_R2_SOURCE_ACCESS_KEY_ID:'synthetic_source_access',
  NIS_R2_SOURCE_SECRET_ACCESS_KEY:'synthetic_source_secret',
  NIS_R2_TARGET_ACCESS_KEY_ID:'synthetic_target_access',
  NIS_R2_TARGET_SECRET_ACCESS_KEY:'synthetic_target_secret',
  NIS_CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32),
  NIS_CLOUDFLARE_API_TOKEN:'synthetic_cloudflare_token'
};
test('accepts only synthetically well-scoped full-recovery prerequisite identities',()=>{
  const a=auditProtectedRecoveryPrereqs(good);
  assert.equal(a.ready,true);
  assert.equal(a.encryptedFullPostgresRestoreExecuted,false);
});
test('missing protected secrets and approval fail closed without values',()=>{
  const r=auditProtectedRecoveryPrereqs({});
  assert.equal(r.ready,false);
  assert.ok(r.missing.includes('NIS_FULL_PG_KEY_HEX'));
  assert.ok(r.invalid.includes('NIS_PRIVATE_DATA_PROCESSING_APPROVED'));
  assert.ok(!JSON.stringify(r).includes('synthetic_secret'));
});
test('refuses production as restore target or wrong production login',()=>{
  const wrong1=auditProtectedRecoveryPrereqs({...good,NIS_ISOLATED_DATABASE_URL:good.NIS_PRODUCTION_SOURCE_URL});
  const wrong2=auditProtectedRecoveryPrereqs({...good,NIS_PRODUCTION_SOURCE_URL:good.NIS_ISOLATED_DATABASE_URL});
  assert.equal(wrong1.ready,false);
  assert.equal(wrong2.ready,false);
});
test('requires independent R2 source and recovery credentials',()=>{
  const r=auditProtectedRecoveryPrereqs({...good,NIS_R2_TARGET_ACCESS_KEY_ID:good.NIS_R2_SOURCE_ACCESS_KEY_ID});
  assert.equal(r.ready,false);
});

test('rejects the write-capable runtime login on the correct production endpoint',()=>{
  const url = new URL(good.NIS_PRODUCTION_SOURCE_URL);
  url.username = 'edusentia_runtime';
  const report = auditProtectedRecoveryPrereqs({...good,NIS_PRODUCTION_SOURCE_URL:url.href});
  assert.equal(report.ready,false);
  assert.ok(report.invalid.includes('NIS_PRODUCTION_SOURCE_URL identity'));
});
