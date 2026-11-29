import test from "node:test";
import assert from "node:assert/strict";
import {guardChecks,assertSyntheticStaging,verifyStagingData}
  from "../scripts/verify-teacher-staging-data.mjs";

const adminUrl="postgresql://edusentia_runtime:synthetic-test-only@ep-tiny-firefly-b5oqym1l.c-7.us-east-2.aws.neon.tech/edusentia";
const tenant="edusentia_qa_000001";

test("Staging data gate reads eight aggregate-only checks on master and selected tenant",()=>{
  const queries=[];
  const result=verifyStagingData({
    adminUrl,tenantDatabase:tenant,
    run:(url,sql)=>{queries.push({url,sql});return 0;}
  });
  assert.equal(result.safe,true);
  assert.equal(result.checks,8);
  assert.equal(queries.length,8);
  assert.equal(queries.filter(q=>new URL(q.url).pathname==="/edusentia").length,4);
  assert.equal(queries.filter(q=>new URL(q.url).pathname==="/"+tenant).length,4);
  assert.ok(queries.some(q=>q.sql.includes("public.students")));
  assert.ok(queries.some(q=>q.sql.includes("pg_database")));
  assert.ok(queries.every(q=>!q.sql.includes("select *")));
});
test("Staging data gate refuses all cloned-data indicators, not only pupils",()=>{
  const zero=Object.fromEntries(guardChecks.map(k=>[k,0]));
  assert.equal(assertSyntheticStaging(zero),true);
  for(const key of guardChecks){
    assert.throws(()=>assertSyntheticStaging({...zero,[key]:1}),/Refusing public Cloudflare staging deployment/);
  }
});
test("Only synthetic QA tenant database naming is acceptable for public staging",()=>{
  const fake=()=>0;
  assert.throws(()=>verifyStagingData({
    adminUrl,tenantDatabase:"edusentia_nis_000001",run:fake
  }),/Approved staging admin URL and tenant name required/);
});
test("Incomplete aggregate checks and invalid tenant database names fail closed",()=>{
  assert.throws(()=>assertSyntheticStaging({}),/cannot verify/);
  assert.throws(()=>verifyStagingData({
    adminUrl,tenantDatabase:"edusentia_qa_000001';drop table public.students;--",
    run:()=>0
  }),/Approved staging admin URL and tenant name required/);
});
test("Freshly cloned school database is blocked even when teacher workflows passed",()=>{
  const counts={unexpected_databases:2,nonqa_tenants:1,prior_registrations:1,
    nonsynthetic_login_directory:1,pupil_records:1,legacy_pupil_records:1,nonsynthetic_auth_users:1,
    nonsynthetic_profiles:1};
  assert.throws(()=>assertSyntheticStaging(counts),/unexpected_databases/);
});
