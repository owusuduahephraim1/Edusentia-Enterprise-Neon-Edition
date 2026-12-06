import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const cfg=JSON.parse(readFileSync("worker/wrangler.jsonc","utf8"));

test("verified sender is configured on staging only, without publishing secrets",()=>{
  assert.equal(cfg.env.staging.vars.EMAIL_FROM,"Edusentia <no-reply@notify.edusentia.com>");
  assert.equal(cfg.vars.EMAIL_FROM,undefined,"Do not configure a production sender in this staging-only change");
  assert.equal(cfg.vars.RESEND_API_KEY,undefined);
  assert.equal(cfg.env.staging.vars.RESEND_API_KEY,undefined);
  assert.equal(cfg.env.staging.vars.APPLICANT_SETUP_URL,
    "https://edusentia-library-staging.pages.dev/applicant-setup.html");
});

test("sender synchronization does not activate applicant registration or payments",()=>{
  assert.notEqual(cfg.env.staging.vars.SCHOOL_APPLICANT_LOGIN_ENABLED,"true");
  assert.equal(cfg.env.staging.vars.SCHOOL_ACCESS_GATE_ENABLED,"true");
  assert.equal(cfg.env.staging.vars.BILLING_CHECKOUT_ENABLED,"false");
  assert.equal(cfg.env.staging.vars.PAYSTACK_MODE,"disabled");
  assert.notEqual(cfg.vars.SCHOOL_APPLICANT_LOGIN_ENABLED,"true");
  assert.equal(cfg.vars.SCHOOL_ACCESS_GATE_ENABLED,"false");
  assert.equal(cfg.vars.BILLING_CHECKOUT_ENABLED,"false");
  assert.equal(cfg.vars.PAYSTACK_MODE,"disabled");
  assert.equal(cfg.vars.PAYSTACK_LIVE_APPROVED,"false");
});
