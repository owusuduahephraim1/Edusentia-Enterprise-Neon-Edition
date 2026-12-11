import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {spawnSync} from "node:child_process";
import {productionNeonDatabaseUrl,assertProductionNeonIdentity,
  PRODUCTION_BRANCH_ID} from "../scripts/sba-universal-neon-target.mjs";
const fixture=(host,db="edusentia")=>
  "postgresql://edusentia_runtime:synthetic_secret@"+host+"/"+db+
  "?sslmode=require&channel_binding=require";
const direct="ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech";
const pooled="ep-green-night-b5ctawee-pooler.c-7.us-east-2.aws.neon.tech";

test("Neon production branch is stable across compute host rotation",()=>{
 assert.equal(PRODUCTION_BRANCH_ID,"br-billowing-sun-b5jctvmk");
 const rotated="ep-new-rotated-b5abcd12.c-9.us-east-2.aws.neon.tech";
 for(const host of [direct,rotated]){
  const u=new URL(productionNeonDatabaseUrl(fixture(host,"neondb"),"edusentia_nis_000001"));
  assert.equal(u.hostname,host);
  assert.equal(u.pathname,"/edusentia_nis_000001");
  assert.equal(u.username,"edusentia_runtime");
  assert.equal(u.searchParams.get("channel_binding"),"require");
 }
});
test("A Neon pooler secret is converted to a direct endpoint before DDL",()=>{
 const u=new URL(productionNeonDatabaseUrl(fixture(pooled),"edusentia_tenant_template"));
 assert.equal(u.hostname,direct);
 assert.equal(u.pathname,"/edusentia_tenant_template");
 assert.equal(u.searchParams.get("sslmode"),"require");
});
test("Strict credential/host/TLS handling with no credential values in errors",()=>{
 const bad=[
  "https://edusentia.com", "postgresql://edusentia_runtime:secret@127.0.0.1/edusentia",
  "postgresql://edusentia_runtime:secret@ep-test.example.com/edusentia",
  fixture(direct).replace("edusentia_runtime:","edusentia_owner:"),
  fixture(direct).replace(":synthetic_secret",":"),
  fixture(direct).replace("sslmode=require","sslmode=disable"),
  fixture(direct).replace("/edusentia","/edusentia/../public"),
  "",
 ];
 for(const raw of bad){
  let error;
  try{productionNeonDatabaseUrl(raw,"edusentia");}catch(e){error=e;}
  assert.ok(error,raw);
  assert.ok(!error.message.includes("synthetic_secret"),"No secrets in errors");
 }
 assert.throws(()=>productionNeonDatabaseUrl(fixture(direct),"wrong_db"));
});
test("Actual server-reported branch, mode, DB and role must ALL agree",()=>{
 for(const db of ["edusentia","edusentia_nis_000001","edusentia_tenant_template"])
  assert.doesNotThrow(()=>assertProductionNeonIdentity(
    [PRODUCTION_BRANCH_ID,"primary",db,"edusentia_runtime"].join("|"),db));
 for(const record of [
  ["br-cool-sun-be6i7z3v","primary","edusentia","edusentia_runtime"],
  [PRODUCTION_BRANCH_ID,"replica","edusentia","edusentia_runtime"],
  [PRODUCTION_BRANCH_ID,"primary","neondb","edusentia_runtime"],
  [PRODUCTION_BRANCH_ID,"primary","edusentia","edusentia_owner"]
 ])assert.throws(()=>assertProductionNeonIdentity(record.join("|"),"edusentia"));
});
test("CLI resolves target without emitting secret diagnostics",()=>{
 const {stdout,stderr,status}=spawnSync(process.execPath,
  ["scripts/sba-universal-neon-target.mjs","edusentia_nis_000001"],
  {env:{...process.env,BOOTSTRAP_DATABASE_URL:fixture(pooled)},encoding:"utf8"});
 assert.equal(status,0,stderr);
 assert.equal(new URL(stdout).hostname,direct);
 assert.equal(new URL(stdout).pathname,"/edusentia_nis_000001");
 assert.equal(stderr,"");
});
test("Owner release checks Neon branch identity before any writes",()=>{
 const schema=readFileSync(new URL("../scripts/sba-universal-owner-schema-release.sh",import.meta.url),"utf8");
 const workflow=readFileSync(new URL("../.github/workflows/sba-universal-owner-production-release.yml",import.meta.url),"utf8");
 assert.ok(schema.includes('attest_production_branch "$MASTER" edusentia'));
 assert.ok(schema.includes('attest_production_branch "$NIS_URL" "$NIS_DB"'));
 assert.ok(schema.includes('attest_production_branch "$TEMPLATE_URL" "$TEMPLATE_DB"'));
 assert.ok(schema.indexOf('attest_production_branch "$MASTER" edusentia')<
   schema.indexOf('BEFORE="$(fingerprint)"'));
 assert.ok(schema.indexOf('attest_production_branch "$MASTER" edusentia')<
   schema.indexOf('psql "$NIS_URL" -X -v ON_ERROR_STOP=1 -f "$SCHEMA_FILE"'));
 assert.match(schema,/current_setting\('neon\.branch_id',true\)/);
 assert.match(schema,/current_setting\('neon\.compute_mode',true\)/);
 assert.match(workflow,/br-billowing-sun-b5jctvmk\|primary\|edusentia_nis_000001\|edusentia_runtime/);
 assert.doesNotMatch(schema,/hostname!=="ep-green-night/);
 assert.doesNotMatch(workflow,/hostname!=="ep-green-night/);
});
