import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");

test("Paystack webhook skips Origin check only on its exact endpoint and verifies HMAC",()=>{
  const index=read("worker/src/index.ts"),billing=read("worker/src/subscription-billing.ts"),platform=read("worker/src/platform-routes.ts");
  assert.match(index,/pathname==='\/api\/billing\/paystack\/webhook'/);
  assert.match(index,/!verifiedWebhookRoute && !verifiedResendWebhookRoute && !isAllowedAppOrigin/);
  assert.match(platform,/handleBillingWebhook\(request,env,sql,requestId\)/);
  assert.match(billing,/crypto\.subtle\.verify\("HMAC"/);
  assert.match(billing,/PAYSTACK_WEBHOOK_SECRET/);
  assert.match(billing,/confirmPaidOrder\(env,sql,reference\)/);
});
test("Purchases use server-side GHS prices, MFA and idempotency; no direct unlock",()=>{
  const billing=read("worker/src/subscription-billing.ts");
  assert.match(billing,/requireSchoolMfa\(ctx\)/);
  assert.match(billing,/ctx\.assuranceLevel<2/);
  assert.match(billing,/amount_minor/);
  assert.match(billing,/currency:"GHS"/);
  assert.match(billing,/request_key/);
  assert.match(billing,/lp\.sort_order >=/);
  assert.match(billing,/payment_mismatch/);
  assert.doesNotMatch(billing,/platform_apply_license\(/);
  assert.doesNotMatch(billing,/complete_plan_authorization\(/);
});
test("Paid order approval is atomic and licensing remains code-activated",()=>{
  const migration=read("database/migrations/0025g_platform_subscription_billing.sql");
  const routes=read("worker/src/routes.ts");
  assert.match(migration,/enabled boolean not null default false/);
  // School users belong to isolated tenant DBs; master cannot FK to them.
  assert.match(migration,/requested_by uuid,/);
  assert.doesNotMatch(migration,/requested_by uuid references authn\.users/);
  assert.match(migration,/for update/);
  assert.match(migration,/o\.status<>'paid_awaiting_approval'/);
  assert.match(migration,/platform\.issue_plan_authorization\(/);
  assert.match(migration,/status='activation_issued'/);
  assert.match(routes,/\/api\/license\/activate/);
  assert.match(routes,/status='active'/);
});
test("Uncertain checkout results remain recoverable; verified payments are never lost",()=>{
  const billing=read("worker/src/subscription-billing.ts");
  assert.match(billing,/checkout_initialization_uncertain/);
  assert.match(billing,/initiating','pending_payment','failed/);
  assert.match(billing,/requiresVerification/);
  assert.doesNotMatch(billing,/if\(!providerInitialized\)await sql`update platform\.billing_orders set status='failed'/);
});
test("Only paid unused codes can be reissued and old codes are revoked atomically",()=>{
  const billing=read("worker/src/subscription-billing.ts");
  const migration=read("database/migrations/0025g_platform_subscription_billing.sql");
  const consoleSource=read("frontend/platform-saas-admin.js");
  assert.match(billing,/reissue_paid_order_authorization/);
  assert.match(migration,/previous_code\.status not in\('issued','expired'\)/);
  assert.match(migration,/platform\.revoke_plan_authorization\(/);
  assert.match(migration,/authorization_reissued/);
  assert.match(migration,/code_reissue_limit_reached/);
  assert.match(consoleSource,/Replace unused code/);
  assert.match(consoleSource,/function openBillingReissue\(/);
  assert.match(consoleSource,/platformReissueBillingOrder/);
  assert.match(consoleSource,/showPaidAuthorizationCode/);
});
test("Paid licence approval and replacement require a fresh provider settlement check",()=>{
  const billing=read("worker/src/subscription-billing.ts");
  assert.match(billing,/async function assertPaidOrderStillSettled\(/);
  assert.match(billing,/await assertPaidOrderStillSettled\(env,sql,orderId\)/);
  assert.match(billing,/await assertPaidOrderStillSettled\(env,sql,replacement\[1\]\)/);
  assert.match(billing,/String\(payment\.status\)!=="success"/);
  assert.match(billing,/payment_not_settled/);
  assert.match(billing,/approval_provider_status_changed/);
  assert.match(billing,/approval_provider_mismatch/);
});
test("Super Admin can recheck pending payments without re-charging the school",()=>{
  const billing=read("worker/src/subscription-billing.ts");
  const admin=read("frontend/platform-saas-admin.js");
  assert.match(billing,/\/reconcile\$\/i/);
  assert.match(billing,/confirmPaidOrder\(env,sql,String\(\(rows\[0\] as any\)\.reference\)\)/);
  assert.match(admin,/platformReconcileBillingOrder/);
  assert.match(admin,/Recheck provider/);
});
test("Browser scripts parse without executing and expose no payment-provider secret",()=>{
  for(const path of ["frontend/edusentia-billing.js","frontend/platform-saas-admin.js","frontend/parity-enterprise-workspaces.js","frontend/api-client.js"]){
    const s=read(path);
    assert.doesNotThrow(()=>new Function(s),path+" syntax");
    assert.doesNotMatch(s,/PAYSTACK_SECRET_KEY|PAYSTACK_WEBHOOK_SECRET/);
  }
  const page=read("frontend/index.html");
  assert.match(page,/edusentia-billing\.js/);
  assert.match(page,/edusentia-billing\.css/);
});
