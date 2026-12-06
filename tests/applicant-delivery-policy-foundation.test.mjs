import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {createHash} from "node:crypto";
import {stripTypeScriptTypes} from "node:module";

// Strictly offline. The module under test is NOT wired into any Worker route.
const source=fs.readFileSync("worker/src/applicant-delivery-policy.ts","utf8");
const js=stripTypeScriptTypes(source,{mode:"transform"})
  .replace(/^import .*?;$/gm,"")
  .replace(/^export /gm,"");
const policy=vm.runInNewContext(js+
  "\n({deriveApplicantDeliveryToken,applicantDeliveryIdempotencyKey,classifyApplicantProviderOutcome,nextApplicantDeliveryRetry,mayDispatchApplicantDelivery})",{
  String,Number,Error,Math,RegExp,
  sha256Hex:async value=>createHash("sha256").update(value).digest("hex")
},{filename:"applicant-delivery-policy.test.cjs"});
const registration="11111111-1111-4111-8111-111111111111";
const job="22222222-2222-4222-8222-222222222222";
const different="33333333-3333-4333-8333-333333333333";
const pepper="synthetic-private-pepper-".repeat(3);

test("one outbox row deterministically regenerates its original token, without storing it",async()=>{
  const a=await policy.deriveApplicantDeliveryToken(registration,job,pepper);
  const b=await policy.deriveApplicantDeliveryToken(registration,job,pepper);
  const c=await policy.deriveApplicantDeliveryToken(registration,different,pepper);
  const d=await policy.deriveApplicantDeliveryToken(registration,job,pepper+"different");
  assert.match(a,/^[a-f0-9]{64}$/);
  assert.equal(a,b);
  assert.notEqual(a,c);
  assert.notEqual(a,d);
  assert.equal(source.includes(pepper),false);
});

test("stable provider idempotency key for the same delivery and rejects malformed identifiers",async()=>{
  const key=policy.applicantDeliveryIdempotencyKey(job);
  assert.equal(key,policy.applicantDeliveryIdempotencyKey(job));
  assert.notEqual(key,policy.applicantDeliveryIdempotencyKey(different));
  for(const value of ["","unexpected","undefined","0".repeat(36)])
    assert.throws(()=>policy.applicantDeliveryIdempotencyKey(value));
  await assert.rejects(policy.deriveApplicantDeliveryToken(registration,job,"weak"));
});

test("provider 429, 5xx, timeout and lost response remain retryable or ambiguous",()=>{
  for(const code of [408,425,429,500,502,503,504])
    assert.equal(policy.classifyApplicantProviderOutcome(code),"retry");
  assert.equal(policy.classifyApplicantProviderOutcome(null),"ambiguous");
  for(const code of [200,201,202,204])
    assert.equal(policy.classifyApplicantProviderOutcome(code),"accepted");
});

test("sender authorization, suppression, bounce, request and key conflicts never retry automatically",()=>{
  for(const code of [400,401,403,404,409,422,451])
    assert.equal(policy.classifyApplicantProviderOutcome(code),"terminal");
  assert.equal(policy.classifyApplicantProviderOutcome(400,"suppressed_recipient"),"terminal");
  assert.equal(policy.classifyApplicantProviderOutcome(403,"bounce_blocked"),"terminal");
});

test("bounded exponential retries respect 90s first delay, five attempts and token lifetime",()=>{
  const t=1_000_000;
  assert.equal(policy.nextApplicantDeliveryRetry(1,t,t).delayMs,90_000);
  assert.equal(policy.nextApplicantDeliveryRetry(2,t,t).delayMs,180_000);
  assert.equal(policy.nextApplicantDeliveryRetry(3,t,t).delayMs,360_000);
  assert.equal(policy.nextApplicantDeliveryRetry(4,t,t).delayMs,480_000);
  assert.equal(policy.nextApplicantDeliveryRetry(5,t,t).reason,"exhausted");
  assert.equal(policy.nextApplicantDeliveryRetry(3,t,t+23*60_000).reason,"expired");
  assert.equal(policy.nextApplicantDeliveryRetry(0,t,t).reason,"invalid");
  assert.equal(policy.nextApplicantDeliveryRetry(1,t,t-1).reason,"invalid");
});

test("only queued or retry state can be claimed; accepted, suppressed and in-flight are not blindly resent",()=>{
  assert.equal(policy.mayDispatchApplicantDelivery("queued"),true);
  assert.equal(policy.mayDispatchApplicantDelivery("retry"),true);
  for(const state of ["accepted","sending","suppressed","failed","cancelled","expired"])
    assert.equal(policy.mayDispatchApplicantDelivery(state),false);
});

test("proposed master outbox is not an installed migration and has no token or password column",()=>{
  const sql=fs.readFileSync("database/proposed/0025n_applicant_verification_outbox.sql","utf8");
  const installed=fs.readdirSync("database/migrations");
  assert.equal(installed.some(name=>name.startsWith("0025n_applicant_verification_outbox")),false);
  assert.match(sql,/create table if not exists platform\.applicant_verification_deliveries/i);
  assert.match(sql,/unique index.*active_delivery/i);
  assert.match(sql,/revoke all on platform\.applicant_verification_deliveries from public/i);
  assert.match(sql,/verification_delivery_id/i);
  const tableDefinition=sql.slice(sql.indexOf("create table if not exists platform.applicant_verification_deliveries"),sql.indexOf("-- At most one"));
  assert.doesNotMatch(tableDefinition,/^\s*(raw_token|plaintext_token|token_secret|password)\s+/gmi);
  const cfg=JSON.parse(fs.readFileSync("worker/wrangler.jsonc","utf8"));
  assert.notEqual(cfg.vars.SCHOOL_APPLICANT_LOGIN_ENABLED,"true");
  assert.equal(cfg.vars.PAYSTACK_MODE,"disabled");
  assert.equal(cfg.vars.BILLING_CHECKOUT_ENABLED,"false");
});
