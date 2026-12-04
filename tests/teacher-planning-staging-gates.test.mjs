import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {verifyStaging,withDatabase,STAGING_BUCKET,STAGING_WORKER}
  from "../scripts/verify-teacher-staging-config.mjs";
import {smoke} from "../scripts/smoke-teacher-staging.mjs";

const config=JSON.parse(fs.readFileSync(new URL("../worker/wrangler.jsonc",import.meta.url),"utf8"));
const input={
  config,
  databaseUrl:"postgresql://edusentia_worker_login:fake-worker-secret@ep-clean-teacher-qa-123.c-7.us-east-2.aws.neon.tech/edusentia",
  adminDatabaseUrl:"postgresql://edusentia_runtime:fake-admin-secret@ep-clean-teacher-qa-123.c-7.us-east-2.aws.neon.tech/edusentia",
  expectedHost:"ep-clean-teacher-qa-123.c-7.us-east-2.aws.neon.tech",
  tenantDatabase:"edusentia_qa_000001"
};
const clone=x=>structuredClone(x);
test("staging config uses distinct Worker, R2 storage, no AI or scheduled tasks",()=>{
  const r=verifyStaging(input);
  assert.equal(r.stagingBucket,STAGING_BUCKET);
  assert.equal(r.stagingWorker,STAGING_WORKER);
  assert.ok(!config.env.staging.ai);
  assert.deepEqual(config.env.staging.triggers.crons,[]);
  assert.notEqual(config.env.staging.vars.SESSION_COOKIE_NAME,config.vars.SESSION_COOKIE_NAME);
  assert.equal(config.env.staging.vars.TURNSTILE_TEST_MODE,"true");
  assert.notEqual(config.vars.TURNSTILE_TEST_MODE,"true");
});
test("staging preflight fails closed on production R2, maintenance cron or AI binding",()=>{
  for(const mutate of [
    c=>c.env.staging.r2_buckets[0].bucket_name=c.r2_buckets[0].bucket_name,
    c=>c.env.staging.triggers.crons=["*/5 * * * *"],
    c=>c.env.staging.ai={binding:"AI"},
    c=>c.env.staging.vars.TURNSTILE_TEST_MODE="false",
    c=>c.vars.TURNSTILE_TEST_MODE="true",
    c=>c.env.staging.workers_dev=false,
    c=>c.env.staging.vars.SESSION_COOKIE_NAME=c.vars.SESSION_COOKIE_NAME
  ]){
    const copy=clone(config);mutate(copy);
    assert.throws(()=>verifyStaging({...input,config:copy}));
  }
});
test("staging preflight rejects wrong host, production endpoint, pooled endpoint, and invalid tenant",()=>{
  for(const options of [
    {expectedHost:"ep-unrelated.us-east-2.aws.neon.tech"},
    {requestedHost:"ep-attacker-qa-456.c-7.us-east-2.aws.neon.tech"},
    {tenantDatabase:"edusentia_nis_000001"},
    {databaseUrl:"postgresql://edusentia_worker_login:secret@ep-tiny-firefly-b5oqym1l.c-7.us-east-2.aws.neon.tech/edusentia",
      adminDatabaseUrl:"postgresql://edusentia_runtime:secret@ep-tiny-firefly-b5oqym1l.c-7.us-east-2.aws.neon.tech/edusentia",
      expectedHost:"ep-tiny-firefly-b5oqym1l.c-7.us-east-2.aws.neon.tech"},
    {databaseUrl:"postgresql://user:pass@ep-shy-meadow-b5e4d9e4.c-7.us-east-2.aws.neon.tech/edusentia",
      expectedHost:"ep-shy-meadow-b5e4d9e4.c-7.us-east-2.aws.neon.tech"},
    {databaseUrl:"postgresql://edusentia_worker_login:secret@ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech/edusentia",
      adminDatabaseUrl:"postgresql://edusentia_runtime:secret@ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech/edusentia",
      expectedHost:"ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech"},
    {databaseUrl:"postgresql://user:pass@ep-tiny-firefly-b5oqym1l-pooler.c-7.us-east-2.aws.neon.tech/edusentia",
      expectedHost:"ep-tiny-firefly-b5oqym1l-pooler.c-7.us-east-2.aws.neon.tech"},
    {tenantDatabase:"edusentia_tenant_template"},
    {tenantDatabase:"edusentia"},
    {databaseUrl:"postgresql://user:pass@ep-clean-teacher-qa-123.c-7.us-east-2.aws.neon.tech/edusentia_qa_000001"},
    {adminDatabaseUrl:"postgresql://edusentia_runtime:secret@ep-unrelated.us-east-2.aws.neon.tech/edusentia"},
    {databaseUrl:input.adminDatabaseUrl},
    {adminDatabaseUrl:input.databaseUrl}
  ]) assert.throws(()=>verifyStaging({...input,...options}));
  assert.match(withDatabase(input.databaseUrl,input.tenantDatabase),/\/edusentia_qa_000001$/);
});

test("independent Paystack QA Neon project requires its managed read-only auditor",()=>{
  const host="ep-dark-band-bebb71rp.c-9.us-east-2.aws.neon.tech";
  const qa={...input,
    databaseUrl:"postgresql://edusentia_worker_login:synthetic-secret@"+host+"/edusentia",
    adminDatabaseUrl:"postgresql://edusentia_qa_auditor:synthetic-secret@"+host+"/edusentia",
    expectedHost:host};
  const result=verifyStaging(qa);
  assert.equal(result.host,host);
  assert.throws(()=>verifyStaging({...qa,
    adminDatabaseUrl:qa.adminDatabaseUrl.replace("edusentia_qa_auditor","edusentia_runtime")}));
  assert.throws(()=>verifyStaging({...qa,
    databaseUrl:qa.databaseUrl.replace("edusentia_worker_login","edusentia_owner")}));
  assert.throws(()=>verifyStaging({...qa,
    databaseUrl:qa.databaseUrl.replace(".c-9.", "-pooler.c-9."),
    expectedHost:host.replace(".c-9.","-pooler.c-9.")}));
});

const worker="https://edusentia-enterprise-neon-api-staging.example.workers.dev";
const fakeFetch=async (url,options)=>{
  const u=new URL(url),method=options.method||"GET";
  const body=(()=>{
    if(u.pathname==="/api/health")
      return {status:200,json:{ok:true,database:true,storage:true,
        service:"edusentia-neon-api",version:"neon-v1.0.0-r42-teacher-staging"}};
    if(method==="POST"&&options.headers?.origin==="https://attacker.invalid")
      return {status:403,json:{error:{code:"origin_denied"}}};
    return {status:401,json:{error:{code:"unauthenticated"}}};
  })();
  return new Response(JSON.stringify(body.json),{
    status:body.status,headers:{"content-type":"application/json"}
  });
};
test("staging black-box security checks pass for healthy, isolated mock endpoint",async()=>{
  const r=await smoke(worker,fakeFetch);
  assert.equal(r.ok,true);assert.equal(r.checked,5);
});
test("staging smoke refuses production URL or unhealthy database",async()=>{
  await assert.rejects(()=>smoke("https://edusentia-enterprise-neon-api.example.workers.dev",fakeFetch));
  await assert.rejects(()=>smoke(worker,async()=>new Response(JSON.stringify({ok:false,database:false,storage:true}),{status:503})));
});

test("dedicated staging Pages uses only the staging Worker and never production credentials",()=>{
  const source=fs.readFileSync(new URL("../frontend/config.js",import.meta.url),"utf8");
  function resolve(hostname){
    const window={location:{hostname}};
    vm.runInNewContext(source,{window});
    return window.EDS_MASTER_CONFIG;
  }
  const staging=resolve("edusentia-library-staging.pages.dev");
  assert.equal(staging.environment,"staging");
  assert.equal(staging.repositoryBasePath,"/");
  assert.equal(staging.turnstileSiteKey,"1x00000000000000000000AA");
  assert.equal(staging.apiBaseUrl,"https://edusentia-enterprise-neon-api-staging.edusentia-enterprise-neon.workers.dev");
  assert.ok(!staging.apiBaseUrl.includes("https://api.edusentia.com"));
  const production=resolve("app.edusentia.com");
  assert.equal(production.environment,"production");
  assert.equal(production.apiBaseUrl,"https://api.edusentia.com");
  assert.notEqual(production.turnstileSiteKey,staging.turnstileSiteKey);
  const legacy=resolve("owusuduahephraim1.github.io");
  assert.equal(legacy.environment,"production");
  assert.equal(legacy.apiBaseUrl,"https://edusentia-enterprise-neon-api.edusentia-enterprise-neon.workers.dev");
});
