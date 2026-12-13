// Permanent workflow-free tariff approval contracts, no payment or production data.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const load=p=>readFileSync(p,'utf8');
const worker=load('worker/src/subscription-billing.ts');
const sql=load('database/migrations/0025t_workflow_free_billing_price_approvals.sql');
const ui=load('frontend/platform-saas-admin.js');
const api=load('frontend/api-client.js');

test('all price edits remain drafts and never write live price table from Worker API',()=>{
  assert.match(worker,/platform\.stage_billing_price\(/);
  assert.doesNotMatch(worker,/insert into platform\.billing_prices|update platform\.billing_prices/i);
  assert.match(worker,/\/api\/platform\/billing\/prices\/activate/);
  assert.match(worker,/platform\.publish_billing_price_schedule\(/);
  assert.match(worker,/await verifyTotp\(await decryptTotpSecret/);
  assert.match(worker,/b\.confirm!=="APPROVE LIVE GHS PRICES"/);
  assert.match(worker,/expectedDigest/);
  assert.match(worker,/price_baseline_unverified/);
  assert.match(worker,/!await approvedCommercialPrices\(env,sql\)/);
});
test('migration is master-only, preserves prior invoices and revokes raw runtime price mutations',()=>{
  assert.match(sql,/CREATE TABLE IF NOT EXISTS platform\.billing_price_drafts/i);
  assert.match(sql,/CREATE TABLE IF NOT EXISTS platform\.billing_price_schedule_revisions/i);
  assert.match(sql,/CREATE TABLE IF NOT EXISTS platform\.billing_price_schedule_state/i);
  assert.match(sql,/REVOKE INSERT,UPDATE,DELETE ON platform\.billing_prices FROM edusentia_worker_runtime/i);
  assert.match(sql,/GRANT EXECUTE ON FUNCTION platform\.publish_billing_price_schedule/);
  assert.match(sql,/FOR UPDATE/);
  assert.match(sql,/p_expected_revision/);
  assert.match(sql,/p_expected_digest/);
  assert.match(sql,/Current Platform Super Administrator MFA session required/);
  assert.match(sql,/public\.digest/);
  assert.doesNotMatch(sql,/UPDATE platform\.billing_orders|DELETE FROM platform\.billing_orders|UPDATE platform\.tenant_control/i);
  assert.match(sql,/INSERT INTO app\.schema_migrations\(version\)/);
});
test('platform UI shows live/draft separately and requires explicit fresh MFA release approval',()=>{
  assert.match(ui,/Active price","Draft price"/);
  assert.match(ui,/data-action="billing-activate-prices"/);
  assert.match(ui,/APPROVE LIVE GHS PRICES/);
  assert.match(ui,/Fresh six-digit authenticator code/);
  assert.match(ui,/Save price draft/);
  assert.match(ui,/Price draft saved\. Live checkout is unchanged until approved/);
  assert.match(api,/platformActivateBillingPrices:\(payload\)=>post/);
});
test('dynamic price approval retains independently gated live checkout',()=>{
  assert.match(worker,/const isReady=/);
  assert.match(worker,/PAYSTACK_LIVE_APPROVED==="true"/);
  assert.match(worker,/PAYSTACK_COMMERCIAL_PILOT_ACCEPTED==="true"/);
  assert.match(worker,/PAYSTACK_COMMERCIAL_PRICE_SHA256/);
  assert.match(worker,/revision>0/);
  assert.match(worker,/typeof p\.enabled!=="boolean"/);
  assert.match(worker,/Number\(p\.amount_minor\),p\.enabled/);
  assert.match(worker,/assertPaidOrderStillSettled/);
  assert.match(worker,/idempotency_conflict/);
});
