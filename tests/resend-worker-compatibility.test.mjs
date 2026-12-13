import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

// Cloudflare compatibility date 2026-09-20 predates fetch redirect:"error".
// Keep the entire runtime config unchanged, but prevent future regressions.
const cfg=JSON.parse(fs.readFileSync("worker/wrangler.jsonc","utf8"));
const senders=[
 "worker/src/school-password-reset.ts",
 "worker/src/platform-email-notifications.ts"
];
test("Both Resend senders use supported manual redirect mode and reject 3xx",()=>{
 assert.equal(cfg.compatibility_date,"2026-09-20");
 for(const f of senders){
  const src=fs.readFileSync(f,"utf8");
  assert.equal((src.match(/"https:\/\/api\.resend\.com\/emails"/g)||[]).length,1);
  assert.match(src,/redirect:"manual"/);
  assert.doesNotMatch(src,/redirect:\s*["']error["']/);
  assert(
   src.includes("providerStatus>=200&&providerStatus<300")||
   src.includes("ok=response.status>=200&&response.status<300")
  );
 }
});
test("Production settings and commerce remain disabled in checked-in source",()=>{
 assert.equal(cfg.vars.BILLING_CHECKOUT_ENABLED,"false");
 assert.equal(cfg.vars.PAYSTACK_MODE,"disabled");
 assert.notEqual(cfg.vars.PLATFORM_EMAIL_NOTIFICATIONS_ENABLED,"true");
 assert.notEqual(cfg.vars.SCHOOL_ADMIN_SELF_SERVICE_RESET_ENABLED,"true");
});
