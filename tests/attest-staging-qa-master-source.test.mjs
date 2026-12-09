import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {assertSourceScope,assertStagingConfig,attestQaSource,QaStagingRefusal}
  from "../scripts/attest-staging-qa-master-source.mjs";

const host="ep-dark-band-bebb71rp.c-9.us-east-2.aws.neon.tech";
const config=JSON.parse(fs.readFileSync(new URL("../worker/wrangler.jsonc",import.meta.url),"utf8"));
const env={
 GITHUB_REPOSITORY:"owusuduahephraim1/Edusentia-Enterprise-Neon-Edition",
 GITHUB_ACTOR:"owusuduahephraim1",
 GITHUB_REF:"refs/heads/main",
 GITHUB_EVENT_NAME:"workflow_dispatch",
 EDUSENTIA_QA_DB_ACTION:"ATTEST_AND_REBIND_STAGING_ONLY",
 CLOUDFLARE_ACCOUNT_ID:"a".repeat(32),
 CLOUDFLARE_API_TOKEN:"t".repeat(25),
 TEACHER_STAGING_EXPECTED_HOST:host,
 TEACHER_STAGING_WORKER_NEON_URL:"postgresql://edusentia_worker_login:fake-secret@"+host+"/edusentia?sslmode=require"
};
const good={
 project_id:"damp-bird-25634962",branch_id:"br-cool-sun-be6i7z3v",
 database_name:"edusentia",role_name:"edusentia_worker_login",
 qa_tenants:1,nipe_tenants:0
};
const db=record=>({query:async(sql,params)=>{
 assert.match(sql,/current_setting\('neon.project_id',true\)/);
 assert.match(sql,/current_setting\('neon.branch_id',true\)/);
 assert.deepEqual(params,["QA_EDUSENTIA_BILLING"]);
 return [record];
}});
test("strict QA source and staging-only config are accepted",async()=>{
 assert.equal(assertStagingConfig(config),true);
 assert.equal(assertSourceScope(env,config),true);
 const r=await attestQaSource({env,config,client:db(good)});
 assert.equal(r.projectAndBranchVerified,true);
 assert.equal(r.verifiedDeployedCloudflareSecret,false);
 assert.equal(r.productionChanges,0);
 assert.doesNotMatch(JSON.stringify(r),/fake-secret|postgresql/);
});
test("wrong actor, branch, action, repo and Cloudflare scope fail closed",()=>{
 for(const v of [
  {GITHUB_ACTOR:"attacker"},
  {GITHUB_REF:"refs/heads/feature"},
  {GITHUB_EVENT_NAME:"pull_request"},
  {GITHUB_REPOSITORY:"other/repo"},
  {EDUSENTIA_QA_DB_ACTION:"VERIFY_ONLY"},
  {CLOUDFLARE_API_TOKEN:""},
  {CLOUDFLARE_ACCOUNT_ID:"invalid"},
  {TEACHER_STAGING_EXPECTED_HOST:"ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech"}
 ])assert.throws(()=>assertSourceScope({...env,...v},config),QaStagingRefusal);
});
test("reject all wrong or unsafe Neon connection identities",()=>{
 for(const url of [
 "postgresql://edusentia_owner:fake-secret@"+host+"/edusentia?sslmode=require",
 "postgresql://edusentia_worker_login:fake-secret@"+host+"/edusentia?sslmode=disable",
 "postgresql://edusentia_worker_login:fake-secret@"+host+"/edusentia_qa_000001?sslmode=require",
 "postgresql://edusentia_worker_login:fake-secret@ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech/edusentia?sslmode=require",
 "postgresql://edusentia_worker_login:fake-secret@ep-dark-band-bebb71rp-pooler.c-9.us-east-2.aws.neon.tech/edusentia?sslmode=require",
 "postgresql://edusentia_worker_login@"+host+"/edusentia?sslmode=require",
 "https://"+host+"/edusentia"
 ])assert.throws(()=>assertSourceScope({...env,TEACHER_STAGING_WORKER_NEON_URL:url},config),QaStagingRefusal);
});
test("production-flags, wrong R2, scheduled jobs or generic stage origin fail closed",()=>{
 for(const mutation of [
 c=>c.env.staging.vars.PAYSTACK_LIVE_APPROVED="true",
 c=>c.env.staging.vars.SCHOOL_APPLICANT_LOGIN_ENABLED="true",
 c=>c.env.staging.vars.TURNSTILE_TEST_MODE="false",
 c=>c.env.staging.vars.APP_ORIGIN="https://app.edusentia.com",
 c=>c.env.staging.r2_buckets[0].bucket_name="edusentia-enterprise-neon",
 c=>c.env.staging.triggers.crons=["0 2 * * *"]
 ]){
 const altered=structuredClone(config);mutation(altered);
 assert.throws(()=>assertStagingConfig(altered),QaStagingRefusal);
 }
});
test("require positive exact project and branch identity, role and tenant separation",async()=>{
 for(const change of [
  {project_id:"calm-grass-25059501"},
  {branch_id:"br-other"},
  {database_name:"edusentia_other"},
  {role_name:"edusentia_owner"},
  {qa_tenants:0},
  {qa_tenants:2},
  {nipe_tenants:1}
 ])await assert.rejects(
 ()=>attestQaSource({env,config,client:db({...good,...change})}),QaStagingRefusal
 );
 await assert.rejects(
 ()=>attestQaSource({env,config,client:{query:async()=>{throw Error("secret in db exception")}}}),
 QaStagingRefusal
 );
});
