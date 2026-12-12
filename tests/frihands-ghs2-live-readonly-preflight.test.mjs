import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  FEC,PREPARE,SCOPE,CHECK_SQL,ownerReadOnlyScope,
  inspectPilotDatabase,prepareReadOnly
} from "../scripts/frihands-ghs2-live-readonly-preflight.mjs";

const raw={
 identity:true,migration:true,fec:true,price:true,orders:0,
 authorizations:0,nipe:true,unverified_active:0
};
const env={
 GITHUB_REPOSITORY:"owusuduahephraim1/Edusentia-Enterprise-Neon-Edition",
 GITHUB_ACTOR:"owusuduahephraim1",
 GITHUB_TRIGGERING_ACTOR:"owusuduahephraim1",
 GITHUB_REF:"refs/heads/main",GITHUB_EVENT_NAME:"workflow_dispatch",
 FRIHANDS_PILOT_ACTION:PREPARE,
 OWNER_DATABASE_URL:"postgresql://edusentia_owner:synthetic@ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech/edusentia?sslmode=require",
 PAYSTACK_LIVE_PILOT_SECRET_KEY:"sk_live_synthetic_not_real",
 PAYSTACK_LIVE_PILOT_WEBHOOK_SECRET:"whsec_synthetic_not_real",
 CLOUDFLARE_ACCOUNT_ID:"a".repeat(32),CLOUDFLARE_API_TOKEN:"synthetic-long-read-only-test-token"
};

test("read-only action refuses wrong actor, ref, repo, rerun owner and all payment actions",()=>{
 assert.equal(ownerReadOnlyScope(env),true);
 for(const patch of [
  {GITHUB_REPOSITORY:"other/repo"},
  {GITHUB_ACTOR:"other"},
  {GITHUB_TRIGGERING_ACTOR:"other"},
  {GITHUB_REF:"refs/heads/sandbox"},
  {GITHUB_EVENT_NAME:"pull_request"},
  {FRIHANDS_PILOT_ACTION:"ENABLE_FEC_LIVE_PAYMENT"},
  {FRIHANDS_PILOT_ACTION:"INITIALIZE_PAYSTACK_TRANSACTION"}
 ])assert.throws(()=>ownerReadOnlyScope({...env,...patch}),/FEC_PILOT_PREPARATION_NOT_OWNER_APPROVED/);
});
test("production read-only SQL pins exact FEC tenant, Starter term 200 pesewas and Nipe",()=>{
 assert.match(CHECK_SQL,/58778ba5-2de6-4c03-83ac-53eff96e2f8a/);
 assert.match(CHECK_SQL,/FEC-000004/);
 assert.match(CHECK_SQL,/FEC26/);
 assert.match(CHECK_SQL,/plan_code='starter'/);
 assert.match(CHECK_SQL,/period_type='academic_term'/);
 assert.match(CHECK_SQL,/amount_minor=200/);
 assert.match(CHECK_SQL,/license_status='pending_activation'/);
 assert.match(CHECK_SQL,/NIS-000001/);
 assert.match(CHECK_SQL,/br-billowing-sun-b5jctvmk/);
 assert.match(CHECK_SQL,/0025p_paid_license_provisioning_invariant/);
 assert.doesNotMatch(CHECK_SQL,/\b(UPDATE|DELETE|INSERT|DROP|TRUNCATE|CREATE|ALTER)\b/i);
 assert.equal(SCOPE,"fec-starter-term-ghs2-v1");
 assert.match(FEC,/^[0-9a-f-]{36}$/);
});
test("any existing Frihands payment or changed Nipe, amount, licence, plan rejects entire pilot",()=>{
 for(const change of [
  {orders:1},{authorizations:1},{fec:false},{price:false},{nipe:false},
  {migration:false},{identity:false},{unverified_active:1}
 ])assert.throws(()=>inspectPilotDatabase({...raw,...change}),/FEC_PILOT_PRODUCTION_DATABASE_NOT_READY/);
 assert.equal(inspectPilotDatabase(raw).noPreviousPayment,true);
});
test("complete read-only preparation requires live GET auth and disabled serving Worker",async()=>{
 const calls=[];
 const dependencies={
   execute:(argv,pg)=>{
     calls.push(["sql",...argv.slice(0,1)]);
     assert.equal(pg.PGHOST,"ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech");
     assert.equal(pg.PGUSER,"edusentia_owner");
     return JSON.stringify(raw);
   },
   liveGet:async opts=>{
     calls.push(["paystack","GET-only"]);
     assert.match(opts.secret,/^sk_live_/);
     return {liveApiAuthenticatedByGet:true,modernSigningSecretFormatPresent:true};
   },
   workerGet:async opts=>{
     calls.push(["cloudflare","GET-only"]);
     assert.equal(opts.accountId,"a".repeat(32));
     return {allPaymentSwitchesDisabled:true,productionMode:"disabled"};
   }
 };
 const result=await prepareReadOnly(env,dependencies);
 assert.equal(result.ok,true);
 assert.equal(result.liveGetOnly,true);
 assert.equal(result.workerCheckoutDisabled,true);
 assert.equal(result.realPaymentAuthorized,false);
 assert.equal(result.signedProviderDeliveryVerified,false);
 assert.deepEqual(calls.map(x=>x[0]),["sql","paystack","cloudflare"]);
});
test("preparation rejects already-enabled Worker and failed Paystack read-only auth",async()=>{
 const execute=()=>JSON.stringify(raw);
 await assert.rejects(prepareReadOnly(env,{
   execute,liveGet:async()=>({liveApiAuthenticatedByGet:false}),
   workerGet:async()=>({allPaymentSwitchesDisabled:true,productionMode:"disabled"})
 }),/FEC_PILOT_LIVE_PROVIDER_READONLY_NOT_READY/);
 await assert.rejects(prepareReadOnly(env,{
   execute,liveGet:async()=>({liveApiAuthenticatedByGet:true,modernSigningSecretFormatPresent:true}),
   workerGet:async()=>({allPaymentSwitchesDisabled:false,productionMode:"live"})
 }),/FEC_PILOT_PRODUCTION_CHECKOUT_ALREADY_ENABLED/);
});
test("preparation workflow has no charge, deployment or live initialization path",()=>{
 const y=fs.readFileSync(".github/workflows/frihands-ghs2-live-pilot-preparation.yml","utf8");
 assert.match(y,/environment:\s*\n\s+name: paystack-live-verification/);
 assert.match(y,/CHECK_FRIHANDS_GH2_PREPARATION/);
 assert.match(y,/PAYSTACK_LIVE_PILOT_SECRET_KEY/);
 assert.match(y,/EDUSENTIA_PRODUCTION_OWNER_DATABASE_URL/);
 assert.match(y,/github.triggering_actor == github.actor/);
 assert.match(y,/wrangler deploy --dry-run/);
 assert.match(y,/tests\/nipe-live-ghs2-checkout-behavior.test.mjs/);
 assert.doesNotMatch(y,/versions upload|versions deploy|wrangler deploy --env|transaction\/initialize|--method POST|curl -X POST|PAYSTACK_MODE=live|ENABLE_FEC_LIVE_PAYMENT/);
 const config=JSON.parse(fs.readFileSync("worker/wrangler.jsonc","utf8"));
 assert.equal(config.vars.PAYSTACK_MODE,"disabled");
 assert.equal(config.vars.BILLING_CHECKOUT_ENABLED,"false");
 assert.equal(config.vars.PAYSTACK_LIVE_PILOT_SCOPE,"disabled");
});
