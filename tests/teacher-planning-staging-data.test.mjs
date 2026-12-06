import test from "node:test";
import assert from "node:assert/strict";
import {guardChecks,assertSyntheticStaging,verifyStagingData,EMPTY_INHERITED_DB_SQL,QA_AUDITOR_ROLE_SQL,
  CERTIFIED_QA_TEMPLATE_SQL,CERTIFIED_QA_HOST,CERTIFIED_QA_TEMPLATE_NAME}
  from "../scripts/verify-teacher-staging-data.mjs";

const adminUrl="postgresql://edusentia_runtime:synthetic-test-only@ep-tiny-firefly-b5oqym1l.c-7.us-east-2.aws.neon.tech/edusentia";
const tenant="edusentia_qa_000001";

test("Staging data gate checks the master and QA tenant without reading personal rows",()=>{
  const queries=[];
  const result=verifyStagingData({
    adminUrl,tenantDatabase:tenant,listDatabases:()=>[],
    run:(url,sql)=>{queries.push({url,sql});return 0;}
  });
  assert.equal(result.safe,true);
  assert.equal(result.checks,8);
  assert.equal(result.inherited_databases_checked,0);
  assert.equal(queries.length,8);
  assert.equal(queries.filter(q=>new URL(q.url).pathname==="/edusentia").length,4);
  assert.equal(queries.filter(q=>new URL(q.url).pathname==="/"+tenant).length,4);
  assert.ok(queries.some(q=>q.sql.includes("public.students")));
  assert.ok(queries.every(q=>!q.sql.includes("select *")));
});
test("Schema-only Neon branches may retain original school database names only when every inherited database is empty",()=>{
  const seen=[];
  const databases=["edusentia_nis_000001","edusentia_wwm_000003","edusentia_tenant_template"];
  const result=verifyStagingData({
    adminUrl,tenantDatabase:tenant,listDatabases:()=>databases,
    run:(url,sql)=>{seen.push({url,sql});return 0;}
  });
  assert.equal(result.safe,true);
  assert.equal(result.inherited_databases_checked,3);
  assert.equal(seen.length,11);
  const inspected=seen.filter(x=>x.sql===EMPTY_INHERITED_DB_SQL);
  assert.equal(inspected.length,3);
  assert.deepEqual(inspected.map(x=>new URL(x.url).pathname),databases.map(x=>"/"+x));
  assert.match(EMPTY_INHERITED_DB_SQL,/pg_catalog\.pg_class/);
  assert.match(EMPTY_INHERITED_DB_SQL,/relkind IN \('r','p','m','f'\)/);
  assert.match(EMPTY_INHERITED_DB_SQL,/Foreign data access is forbidden/);
  assert.match(EMPTY_INHERITED_DB_SQL,/pg_largeobject_metadata/);
  assert.match(EMPTY_INHERITED_DB_SQL,/SELECT EXISTS\(SELECT 1 FROM %I\.%I LIMIT 1\)/);
});

test("Staging data gate refuses a copied branch when an inherited tenant has any user rows",()=>{
  const databases=["edusentia_nis_000001"];
  assert.throws(()=>verifyStagingData({
    adminUrl,tenantDatabase:tenant,listDatabases:()=>databases,
    run:(_url,sql)=>sql===EMPTY_INHERITED_DB_SQL?1:0
  }),/unexpected_databases/);
  assert.throws(()=>verifyStagingData({
    adminUrl,tenantDatabase:tenant,listDatabases:()=>databases,
    run:(_url,sql)=>{if(sql===EMPTY_INHERITED_DB_SQL)throw Error("contains rows");return 0;}
  }),/not provably empty/);
  assert.throws(()=>verifyStagingData({
    adminUrl,tenantDatabase:tenant,listDatabases:()=>["edusentia_nis_000001","edusentia_nis_000001"],
    run:()=>0
  }),/could not verify all inherited database names/);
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


test("Schema-only staging inspects every inherited database in a real-sized Edusentia catalog",()=>{
  const names=Array.from({length:46},(_,i)=>"edusentia_lifecycle_qa_"+String(i).padStart(3,"0"));
  const inspected=[];
  const result=verifyStagingData({adminUrl,tenantDatabase:tenant,
    listDatabases:()=>names,
    run:(url,sql)=>{
      if(sql===EMPTY_INHERITED_DB_SQL)inspected.push(new URL(url).pathname);
      return 0;
    }});
  assert.equal(result.inherited_databases_checked,46);
  assert.equal(inspected.length,46);
  assert.throws(()=>verifyStagingData({adminUrl,tenantDatabase:tenant,
    listDatabases:()=>Array.from({length:101},(_,i)=>"edusentia_qa_extra_"+i),
    run:()=>0}),/could not verify all inherited database names/);
  assert.throws(()=>verifyStagingData({adminUrl,tenantDatabase:tenant,
    listDatabases:()=>names,run:(url,sql)=>{
      if(sql===EMPTY_INHERITED_DB_SQL&&new URL(url).pathname.includes("000"))throw Error("cannot connect");
      return 0;
    }}),/not provably empty/);
});


test("Staging refuses an auditor who could mistake RLS-hidden school rows for an empty branch",()=>{
  assert.match(EMPTY_INHERITED_DB_SQL,/set_config\('row_security','off',true\)/);
  assert.match(QA_AUDITOR_ROLE_SQL,/rolbypassrls/);
  assert.throws(()=>verifyStagingData({
    adminUrl,tenantDatabase:tenant,listDatabases:()=>[],
    run:(_url,sql)=>sql===QA_AUDITOR_ROLE_SQL?1:0
  }),/cannot inspect RLS-protected tables/);
});


test("Only the exact certified, locked QA template can be catalog-attested without a table scan",()=>{
  const qaAdmin="postgresql://edusentia_qa_auditor:synthetic-test-only@"+CERTIFIED_QA_HOST+"/edusentia";
  const calls=[];
  const result=verifyStagingData({
    adminUrl:qaAdmin,tenantDatabase:"edusentia_qa_000001",
    listDatabases:()=>[CERTIFIED_QA_TEMPLATE_NAME],
    run:(url,sql)=>{calls.push({url,sql});return 0;}
  });
  assert.equal(result.safe,true);
  assert.equal(result.inherited_databases_checked,1);
  assert.equal(result.certified_locked_templates_attested,1);
  assert.equal(calls.filter(v=>v.sql===CERTIFIED_QA_TEMPLATE_SQL).length,1);
  assert.equal(calls.filter(v=>v.sql===EMPTY_INHERITED_DB_SQL).length,0);
  assert.match(CERTIFIED_QA_TEMPLATE_SQL,/d\.datallowconn=false/);
  assert.match(CERTIFIED_QA_TEMPLATE_SQL,/d\.datistemplate=false/);
  assert.match(CERTIFIED_QA_TEMPLATE_SQL,/pg_get_userbyid\(d\.datdba\)='edusentia_provisioner'/);
  assert.match(CERTIFIED_QA_TEMPLATE_SQL,/not exists\(select 1 from pg_catalog\.pg_stat_activity/);
  assert.match(CERTIFIED_QA_TEMPLATE_SQL,/not r\.rolcreatedb/);
});
test("Locked QA template exception fails closed on bad catalog status, unsafe host or extra school database",()=>{
  const qaAdmin="postgresql://edusentia_qa_auditor:synthetic-test-only@"+CERTIFIED_QA_HOST+"/edusentia";
  assert.throws(()=>verifyStagingData({
    adminUrl:qaAdmin,tenantDatabase:"edusentia_qa_000001",
    listDatabases:()=>[CERTIFIED_QA_TEMPLATE_NAME],
    run:(_url,sql)=>sql===CERTIFIED_QA_TEMPLATE_SQL?1:0
  }),/lock cannot be attested/);
  assert.throws(()=>verifyStagingData({
    adminUrl:qaAdmin,tenantDatabase:"edusentia_qa_000001",
    listDatabases:()=>[CERTIFIED_QA_TEMPLATE_NAME],
    run:(_url,sql)=>{if(sql===CERTIFIED_QA_TEMPLATE_SQL)throw Error("role cannot attest");return 0;}
  }),/lock cannot be attested/);
  assert.throws(()=>verifyStagingData({
    adminUrl,tenantDatabase:"edusentia_qa_000001",
    listDatabases:()=>[CERTIFIED_QA_TEMPLATE_NAME],
    run:(_url,sql)=>{if(sql===EMPTY_INHERITED_DB_SQL)throw Error("locked");return 0;}
  }),/not provably empty/);
  assert.throws(()=>verifyStagingData({
    adminUrl:qaAdmin,tenantDatabase:"edusentia_qa_000001",
    listDatabases:()=>[CERTIFIED_QA_TEMPLATE_NAME,"edusentia_nis_000001"],
    run:(_url,sql)=>sql===EMPTY_INHERITED_DB_SQL?1:0
  }),/unexpected_databases/);
});
