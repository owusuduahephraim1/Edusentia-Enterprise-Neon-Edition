import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateNipeProductionUrl, verifyNipePaymentRecoveryPreflight,
  MASTER_PREDICATE_SQL,NIPE_BACKUP_PREDICATE_SQL
} from '../scripts/nipe-payment-recovery-preflight.mjs';

const good='postgresql://edusentia_runtime:synthetic_fake_password@ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech/edusentia';
test('production URL is exact and TLS is required, never printing the credential',()=>{
  const u=validateNipeProductionUrl(good);
  assert.equal(u.hostname,'ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech');
  assert.equal(u.searchParams.get('sslmode'),'require');
  for(const value of [undefined,good.replace('edusentia_runtime','edusentia_owner'),
    good.replace('ep-green-night-b5ctawee','ep-other'),
    good.replace('/edusentia','/edusentia_nis_000001'),
    good.replace('postgresql:','http:'),good+'?options=-c%20default_transaction_read_only%3Doff']){
    assert.throws(()=>validateNipeProductionUrl(value));
  }
});
test('hardcoded master SQL checks exact single Nipe and 200 pesewas, no orders',()=>{
  assert.match(MASTER_PREDICATE_SQL,/tenant_code='NIS-000001'/);
  assert.match(MASTER_PREDICATE_SQL,/amount_minor=200/);
  assert.match(MASTER_PREDICATE_SQL,/NOT EXISTS \(SELECT 1 FROM platform\.billing_orders\)/);
  assert.doesNotMatch(MASTER_PREDICATE_SQL,/\b(?:DELETE|UPDATE|INSERT|ALTER|DROP)\b/i);
});
test('hardcoded tenant SQL confirms current encrypted full backup and passed rehearsal',()=>{
  for(const term of ['72 hours',"r.status='passed'","b.encrypted IS TRUE","verification_status='passed'","b.expires_at>now()"])
    assert.ok(NIPE_BACKUP_PREDICATE_SQL.includes(term));
  assert.doesNotMatch(NIPE_BACKUP_PREDICATE_SQL,/\b(?:DELETE|UPDATE|INSERT|ALTER|DROP)\b/i);
});
test('two valid read-only SELECTs succeed without licensing payment permission',()=>{
  const seen=[];
  const report=verifyNipePaymentRecoveryPreflight({bootstrapUrl:good,query:(url,sql)=>{seen.push([url.pathname,sql]);return '1'}});
  assert.deepEqual(seen.map(x=>x[0]),['/edusentia','/edusentia_nis_000001']);
  assert.equal(report.independentPhysicalRestoreCertified,false);
  assert.equal(report.paystackLiveKeyCertified,false);
  assert.equal(report.liveCheckoutApproved,false);
});
test('fails closed if either master financial baseline or backup gate changes',()=>{
  assert.throws(()=>verifyNipePaymentRecoveryPreflight({bootstrapUrl:good,query:()=> '0'}),/baseline/);
  let n=0;
  assert.throws(()=>verifyNipePaymentRecoveryPreflight({bootstrapUrl:good,query:()=>++n===1?'1':'0'}),/NOT certified/);
});
