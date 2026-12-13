import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {readonlySchoolConnection,verifiedSchoolDatabase}
 from "../scripts/sba-schoolwide-readonly-tenant-url.mjs";

const runtime="postgresql://edusentia_runtime:synthetic-password@ep-green-night-example.c-7.us-east-2.aws.neon.tech/edusentia?sslmode=require";
const masterOnly="postgresql://edusentia_provisioner_login:synthetic-password@ep-green-night-example.c-7.us-east-2.aws.neon.tech/edusentia?sslmode=require";

test("existing Nipe and Frihans + future school registry identities are supported without hardcoding a two-school list",()=>{
 for(const [code,db] of [
  ["NIS-000001","edusentia_nis_000001"],
  ["FEC-000004","edusentia_fec_000004"],
  ["ABC-000128","edusentia_abc_000128"],
  ["NEWACADEMY-999999","edusentia_newacademy_999999"]
 ]){
  assert.equal(verifiedSchoolDatabase(code,db),db);
  const u=new URL(readonlySchoolConnection(runtime,code,db));
  assert.equal(u.pathname,"/"+db);
  assert.equal(decodeURIComponent(u.username),"edusentia_runtime");
  assert.equal(u.searchParams.get("sslmode"),"require");
 }
});
test("owner-only master credentials cannot be repurposed for school databases",()=>{
 assert.throws(
  ()=>readonlySchoolConnection(masterOnly,"NIS-000001","edusentia_nis_000001"),
  /EXPECTED_NEON_TENANT_RUNTIME_ROLE_AND_TLS_REQUIRED/);
 for(const url of [
  "", "broken",runtime.replace("sslmode=require","sslmode=disable"),
  runtime.replace("postgresql://","http://"),
  runtime.replace("c-7.us-east-2.aws.neon.tech","some-evil-domain.test"),
  runtime.replace(":synthetic-password@",":@")
 ])assert.throws(
   ()=>readonlySchoolConnection(url,"FEC-000004","edusentia_fec_000004"),
   /SBA_/);
});
test("registry mismatches and attempts to target master/template/recovery/other tenants are denied",()=>{
 for(const [code,db] of [
  ["NIS-000001","edusentia_fec_000004"],
  ["FEC-000004","edusentia_nis_000001"],
  ["FEC-000004","edusentia"],
  ["FEC-000004","edusentia_tenant_template"],
  ["FEC-000004","edusentia_platform_recovery"],
  ["FEC-000004","edusentia_fec_000005"],
  ["FEC-000004","edusentia_fec_000004;drop table"],
  ["FEC-0","edusentia_fec_0"],
  ["NIS-000001'","edusentia_nis_000001"]
 ])assert.throws(()=>verifiedSchoolDatabase(code,db),/SBA_TENANT/);
});
test("pooler conversion removes pooling suffix but retains password, host, TLS and database constraints",()=>{
 const pooled=runtime.replace("night-example.c-7","night-example-pooler.c-7");
 const u=new URL(readonlySchoolConnection(pooled,"NIS-000001","edusentia_nis_000001"));
 assert.equal(u.hostname,"ep-green-night-example.c-7.us-east-2.aws.neon.tech");
 assert.equal(u.pathname,"/edusentia_nis_000001");
 assert.equal(u.password,"synthetic-password");
 assert.equal(u.searchParams.get("sslmode"),"require");
});
test("CLI emits the derived restricted tenant URL only on successful validation; no secrets on errors",()=>{
 const script=fileURLToPath(new URL("../scripts/sba-schoolwide-readonly-tenant-url.mjs",import.meta.url));
 const env={...process.env,
  SBA_TENANT_READ_DATABASE_URL:runtime,
  SBA_TENANT_CODE:"NIS-000001",
  SBA_TENANT_DATABASE:"edusentia_nis_000001"};
 const good=spawnSync(process.execPath,[script],{env,encoding:"utf8"});
 assert.equal(good.status,0,good.stderr);
 assert.equal(new URL(good.stdout).pathname,"/edusentia_nis_000001");
 const bad=spawnSync(process.execPath,[script],{env:{...env,SBA_TENANT_READ_DATABASE_URL:masterOnly},encoding:"utf8"});
 assert.notEqual(bad.status,0);
 assert.match(bad.stderr,/EXPECTED_NEON_TENANT_RUNTIME_ROLE_AND_TLS_REQUIRED/);
 assert.doesNotMatch(bad.stderr,/synthetic-password/);
 assert.equal(bad.stdout,"");
});
