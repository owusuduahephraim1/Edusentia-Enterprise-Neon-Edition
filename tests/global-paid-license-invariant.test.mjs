import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  CHECK,APPLY,PHRASE,BRANCH,HOST,FILE,
  PAID_PROOF,SNAPSHOT_SQL,ownerScope,ownerConnection,
  snapshot,compareSnapshots,runGate
} from "../scripts/global-paid-license-invariant-gate.mjs";

const env={
  GITHUB_REPOSITORY:"owusuduahephraim1/Edusentia-Enterprise-Neon-Edition",
  GITHUB_ACTOR:"owusuduahephraim1",GITHUB_REF:"refs/heads/main",
  GITHUB_EVENT_NAME:"workflow_dispatch",PAID_LICENSE_ACTION:CHECK,
  OWNER_DATABASE_URL:"postgresql://edusentia_owner:synthetic-never-live@"+
    HOST+"/edusentia?sslmode=require"
};
const before={
  identity:true,prerequisites:true,migration_installed:false,function_fixed:false,
  tenant_count:3,registration_count:3,provisioning_count:2,
  unpaid_active:2,mismatched_master_licences:2,
  legacy_digest:"legacy-immutable",verified_paid_digest:"paid-immutable",
  nipe_digest:"nipe-immutable",billing_count:9,
  authorizations_count:6,events_count:11
};
const after={...before,migration_installed:true,function_fixed:true,
  unpaid_active:0,mismatched_master_licences:0};

test("only the authorized owner and exact protected production action may run",()=>{
  assert.equal(ownerScope(env),true);
  assert.equal(ownerScope({...env,PAID_LICENSE_ACTION:APPLY,
    PAID_LICENSE_CONFIRMATION:PHRASE}),true);
  for(const patch of [
    {GITHUB_REPOSITORY:"someone/other"},
    {GITHUB_ACTOR:"another-owner"},
    {GITHUB_REF:"refs/heads/feature"},
    {GITHUB_EVENT_NAME:"pull_request"},
    {PAID_LICENSE_ACTION:"UNAPPROVED"},
    {PAID_LICENSE_ACTION:APPLY},
    {PAID_LICENSE_ACTION:APPLY,PAID_LICENSE_CONFIRMATION:"approve"}
  ])assert.throws(()=>ownerScope({...env,...patch}));
});
test("missing, invalid, pooled, wrong branch and wrong role credentials fail before SQL",()=>{
  assert.match(ownerConnection(env).PGHOST,/ep-green-night/);
  assert.equal(ownerConnection(env).PGDATABASE,"edusentia");
  assert.equal(ownerConnection(env).PGUSER,"edusentia_owner");
  for(const value of [
    "", "postgresql://other:fake@"+HOST+"/edusentia?sslmode=require",
    "postgresql://edusentia_owner:fake@"+HOST.replace(".","-pooler.")+"/edusentia?sslmode=require",
    "postgresql://edusentia_owner:fake@wrong.example.com/edusentia?sslmode=require",
    "postgresql://edusentia_owner:fake@"+HOST+"/edusentia",
    "postgresql://edusentia_owner:fake@"+HOST+"/edusentia_other?sslmode=require"
  ])assert.throws(()=>ownerConnection({...env,OWNER_DATABASE_URL:value}));
});
test("production snapshot is global and never hardcodes a school's tenant count",()=>{
  assert.match(SNAPSHOT_SQL,/tenant_count/);
  assert.match(SNAPSHOT_SQL,/unpaid_active/);
  assert.match(SNAPSHOT_SQL,/verified_paid_digest/);
  assert.match(SNAPSHOT_SQL,/legacy_digest/);
  assert.match(SNAPSHOT_SQL,/nipe_digest/);
  assert.match(SNAPSHOT_SQL,/current_setting\('neon.branch_id',true\)/);
  assert.match(SNAPSHOT_SQL,/billing_count/);
  assert.doesNotMatch(SNAPSHOT_SQL,/FEC-000004|FEC26|tenant_control\)=2/);
  assert.match(PAID_PROOF,/bo\.status='active'/);
  assert.match(PAID_PROOF,/pa\.status='used'/);
  assert.match(PAID_PROOF,/bo\.period_type=tc\.license_period_type/);
  assert.match(PAID_PROOF,/pa\.license_expires_at=tc\.license_expires_at/);
});
test("check-mode remains read-only and reports the actual number of inconsistent paid tenants",()=>{
  const calls=[];
  const result=runGate(env,{exec:(args,secured)=>{
    calls.push(args);
    assert.equal(secured.PGHOST,HOST);
    return JSON.stringify(before);
  }});
  assert.equal(result.result,"GLOBAL_PAID_INSTALL_REQUIRED");
  assert.equal(result.unpaidActive,2);
  assert.equal(calls.length,1);
  assert.equal(calls[0][0],"-c");
});
test("apply corrects any number of unpaid tenants and preserves paid, Nipe and financial invariants",()=>{
  const calls=[];
  const result=runGate({...env,PAID_LICENSE_ACTION:APPLY,
    PAID_LICENSE_CONFIRMATION:PHRASE},{exec:(args)=>{
      calls.push(args);
      if(args[0]==="-f"){assert.equal(args[1],FILE);return "";}
      return JSON.stringify(calls.length===1?before:after);
    }});
  assert.equal(result.result,"GLOBAL_PAID_INVARIANT_READY");
  assert.equal(result.allUnverifiedPaidNowPending,true);
  assert.deepEqual(calls.map(x=>x[0]),["-c","-f","-c"]);
  assert.equal(compareSnapshots(before,after).ok,true);
  for(const changed of [
    {unpaid_active:1},{mismatched_master_licences:1},
    {billing_count:10},{verified_paid_digest:"tampered"},
    {legacy_digest:"tampered"},{nipe_digest:"tampered"},
    {tenant_count:4},{registration_count:4},{provisioning_count:3},
    {events_count:12},{function_fixed:false},{migration_installed:false}
  ])assert.throws(()=>compareSnapshots(before,{...after,...changed}));
});
test("repeated protected runs do not rewrite already certified production tenants",()=>{
  const calls=[];
  const result=runGate({...env,PAID_LICENSE_ACTION:APPLY,
    PAID_LICENSE_CONFIRMATION:PHRASE},{exec:args=>{
      calls.push(args);
      return JSON.stringify(after);
    }});
  assert.equal(result.result,"GLOBAL_PAID_ALREADY_READY");
  assert.equal(calls.length,1);
});
test("source migration fixes future school provisioning, not only Frihands",()=>{
  const s=fs.readFileSync(FILE,"utf8");
  assert.match(s,/when not t\.requires_paid_activation or exists/);
  assert.match(s,/else 'pending_activation'/);
  assert.match(s,/license_status=v_next_license_status/);
  assert.match(s,/app\.tenant_licenses set status=v_next_license_status/);
  assert.match(s,/tc\.requires_paid_activation/);
  assert.match(s,/NOT EXISTS/);
  assert.match(s,/^BEGIN;/m);
  assert.match(s,/^COMMIT;/m);
  assert.doesNotMatch(s,/WHERE.*(FEC-000004|FEC26|NIS-000001)/i);
  assert.doesNotMatch(s,/\bDROP DATABASE\b|\bTRUNCATE\b/i);
});
test("GitHub workflow is generic, requires explicit owner approval and no commerce",()=>{
  const y=fs.readFileSync(".github/workflows/global-paid-license-invariant.yml","utf8");
  assert.match(y,/environment: paystack-live-verification/);
  assert.match(y,/CHECK_GLOBAL_PAID_LICENSE_READINESS/);
  assert.match(y,/APPLY_GLOBAL_PAID_LICENSE_INVARIANT/);
  assert.match(y,/I_APPROVE_PRODUCTION_GLOBAL_PAID_LICENSE_REPAIR/);
  assert.match(y,/EDUSENTIA_PRODUCTION_OWNER_DATABASE_URL/);
  assert.match(y,/Missing protected production owner connection/);
  assert.match(y,/node scripts\/global-paid-license-invariant-gate\.mjs/);
  assert.doesNotMatch(y,/FEC-000004|FEC26|REPAIR_FRIHANDS|PAYSTACK_SECRET_KEY|billing\/checkout/);
});
