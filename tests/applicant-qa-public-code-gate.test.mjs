import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  PREFLIGHT,INSTALL,APPROVAL,assertScope,INVENTORY_SQL,classifyInventory,
  comparePreserved,preflight,install
} from "../scripts/applicant-qa-public-code-gate.mjs";
const HOST="ep-dark-band-bebb71rp.c-9.us-east-2.aws.neon.tech";
const env={
  GITHUB_REPOSITORY:"owusuduahephraim1/Edusentia-Enterprise-Neon-Edition",
  GITHUB_REF:"refs/heads/main",GITHUB_REF_NAME:"main",
  GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_ACTOR:"owusuduahephraim1",
  GITHUB_RUN_ID:"123456",EDUSENTIA_QA_PROJECT:"damp-bird-25634962",
  EDUSENTIA_QA_BRANCH:"br-cool-sun-be6i7z3v",EDUSENTIA_QA_HOST:HOST,
  APPLICANT_QA_SCHEMA_ACTION:PREFLIGHT,
  QA_TENANT_TEMPLATE_OWNER_URL:"postgresql://edusentia_owner:synthetic-private-unit-test@"+
    HOST+"/edusentia?sslmode=require"
};
const digest="a".repeat(32);
const inventory=Object.freeze({
  db:"edusentia",role:"edusentia_owner",branch:env.EDUSENTIA_QA_BRANCH,
  template_owner:"edusentia_provisioner",template_locked:true,
  verified_pilot:1,registrations:1,applicants:1,
  foreign_tenants:0,qa_tenants:1,mfa_superadmins:1,starter_plans:1,
  migration:0,column_exists:false,reservations_exist:false,triggers:0,
  immutable_reservations:0,registration_digest:digest,
  applicant_digest:digest,tenant_digest:digest
});
const installed={...inventory,migration:1,column_exists:true,reservations_exist:true,
  triggers:2,immutable_reservations:1};
test("preflight allows only owner, default branch and exact independent Neon QA master",()=>{
  const c=assertScope(env);
  assert.equal(c.hostname,HOST);
  assert.equal(c.username,"edusentia_owner");
  for(const patch of [
    {GITHUB_ACTOR:"unapproved-contributor"},
    {GITHUB_EVENT_NAME:"pull_request"},
    {GITHUB_REF:"refs/heads/feature"},
    {GITHUB_REF_NAME:"feature"},
    {EDUSENTIA_QA_BRANCH:"br-main-production"},
    {EDUSENTIA_QA_PROJECT:"calm-grass-25059501"},
    {EDUSENTIA_QA_HOST:"production.example.test"},
    {GITHUB_RUN_ID:"invalid-id"},
    {QA_TENANT_TEMPLATE_OWNER_URL:"postgresql://edusentia_owner:synthetic@production.example.test/edusentia?sslmode=require"}
  ])assert.throws(()=>assertScope({...env,...patch}));
  assert.throws(()=>assertScope({...env,APPLICANT_QA_SCHEMA_ACTION:INSTALL},{install:true}));
  assert.equal(assertScope({...env,APPLICANT_QA_SCHEMA_ACTION:INSTALL,
    APPLICANT_QA_SCHEMA_APPROVAL:APPROVAL},{install:true}).database,"edusentia");
});
test("schema inventory uses read-only aggregates and no user/payer outputs",()=>{
  assert.match(INVENTORY_SQL,/current_setting\('neon.branch_id'/);
  assert.match(INVENTORY_SQL,/QA Applicant Verified Email Pilot/);
  assert.match(INVENTORY_SQL,/school_public_code_reservations/);
  assert.match(INVENTORY_SQL,/to_jsonb\(tc\)->>'public_school_code'/);
  assert.doesNotMatch(INVENTORY_SQL,/\b(insert|update|delete|create|drop|alter|truncate)\s+(into|from|table|database|schema)\b/i);
  assert.equal(classifyInventory(inventory).state,"QA_SCHEMA_INSTALL_REQUIRED");
  assert.equal(classifyInventory(installed).state,"QA_SCHEMA_INSTALLED");
  assert.throws(()=>classifyInventory({...inventory,migration:1}),/QA_PUBLIC_CODE_PARTIAL_SCHEMA_REFUSED/);
  assert.throws(()=>classifyInventory({...inventory,foreign_tenants:1}));
  assert.throws(()=>classifyInventory({...inventory,verified_pilot:0}));
  assert.throws(()=>classifyInventory({...inventory,template_locked:false}));
});
test("QA-only install checks migration state and exact preservation of all existing records",()=>{
  const installEnv={...env,APPLICANT_QA_SCHEMA_ACTION:INSTALL,
    APPLICANT_QA_SCHEMA_APPROVAL:APPROVAL};
  const out=[];
  const exec=(argv,pgEnv)=>{
    out.push({argv,host:pgEnv.PGHOST,role:pgEnv.PGUSER,
      readOnly:String(pgEnv.PGOPTIONS).includes("read_only=on")});
    assert.equal(pgEnv.PGHOST,HOST);
    assert.equal(pgEnv.PGUSER,"edusentia_owner");
    assert.equal(pgEnv.PGDATABASE,"edusentia");
    return "";
  };
  assert.equal(fs.existsSync("database/migrations/0025n_automatic_public_school_codes.sql"),true);
  let count=0;
  const res=install(installEnv,{exec,inventory:()=>{
    count++;return count===1?inventory:installed;
  }});
  assert.equal(res.result,"QA_PUBLIC_CODES_READY");
  assert.equal(res.migrated,true);
  assert.equal(res.newSchoolsProvisioned,false);
  assert.equal(res.paystackChanged,false);
  assert.equal(out.length,1);
  assert.deepEqual(out[0].argv.slice(0,4),["-X","-q","-v","ON_ERROR_STOP=1"]);
  assert.equal(out[0].readOnly,false);
  assert.equal(comparePreserved(classifyInventory(inventory).digests,
    classifyInventory(installed).digests),true);
  assert.throws(()=>comparePreserved(classifyInventory(inventory).digests,
    {...classifyInventory(installed).digests,applicant_digest:"b".repeat(32)}),
    /QA_PUBLIC_CODE_EXISTING_RECORD_CHANGED/);
  assert.throws(()=>install(installEnv,{exec,inventory:()=>({...inventory,foreign_tenants:1})}),
    /QA_PUBLIC_CODE_INVENTORY_REFUSED/);
});
test("preflight does not mutate or install when only readiness was requested",()=>{
  const status=preflight(env,{inventory:()=>inventory});
  assert.equal(status.result,"QA_SCHEMA_INSTALL_REQUIRED");
  assert.equal(status.provisioningPerformed,false);
  assert.equal(status.productionUnchanged,true);
});
test("release workflow never runs database schema installation on PR, schedule or production",()=>{
  const yaml=fs.readFileSync(".github/workflows/applicant-qa-public-codes.yml","utf8");
  assert.match(yaml,/environment: qa-template-maintenance/);
  assert.match(yaml,/INSTALL_QA_PUBLIC_CODES/);
  assert.match(yaml,/I_APPROVE_QA_ONLY_PUBLIC_CODE_MIGRATION/);
  assert.match(yaml,/github.actor == 'owusuduahephraim1'/);
  assert.match(yaml,/github.ref == 'refs\/heads\/main'/);
  assert.match(yaml,/secrets.QA_TENANT_TEMPLATE_OWNER_URL/);
  assert.match(yaml,/applicant-qa-public-code-gate\.mjs preflight/);
  assert.match(yaml,/applicant-qa-public-code-gate\.mjs install/);
  assert.doesNotMatch(yaml,/PAYSTACK_SECRET_KEY|PROVISIONER_DATABASE_URL|create database|--env production|schedule:/);
});
