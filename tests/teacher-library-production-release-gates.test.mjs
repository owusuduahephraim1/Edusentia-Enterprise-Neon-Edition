import test from "node:test";
import assert from "node:assert/strict";
import {
  validateProductionConnection,verifyProductionReadiness
} from "../scripts/verify-teacher-production-readiness.mjs";

const prod="postgresql://edusentia_runtime:synthetic-only@ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech/edusentia";
function fixture(){
  const calls=[];
  const run=(url,sql,isFile)=>{
    calls.push({database:url.pathname,file:Boolean(isFile)});
    if(isFile)return "";
    if(sql.includes("platform.tenant_control"))
      return "NIS|edusentia_nis_000001\nWWM|edusentia_wwm_000003";
    if(sql.includes("current_database()"))return "1";
    throw Error("Unexpected query");
  };
  return {calls,run};
}
test("release verifier recognizes only the known production Neon master and maintenance role",()=>{
  assert.equal(validateProductionConnection(prod).hostname,
    "ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech");
  const pooled=prod.replace(".c-7.","-pooler.c-7.");
  assert.equal(validateProductionConnection(pooled).hostname,
    "ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech");
  for(const url of [
    prod.replace("edusentia_runtime","edusentia_worker_login"),
    prod.replace("/edusentia","/edusentia_nis_000001"),
    prod.replace("ep-green-night-b5ctawee","ep-tiny-firefly-b5oqym1l"),
    prod.replace("ep-green-night-b5ctawee","ep-shy-meadow-b5e4d9e4"),
    prod.replace("postgresql:","http:"),
    prod.replace("synthetic-only",""),
    "",
  ])assert.throws(()=>validateProductionConnection(url));
});
test("production gate checks every isolated tenant against the exact read-only SQL",()=>{
  const f=fixture();
  const r=verifyProductionReadiness({bootstrapUrl:prod,run:f.run});
  assert.equal(r.checked,2);
  assert.deepEqual(f.calls.filter(c=>c.file).map(c=>c.database),[
    "/edusentia_nis_000001","/edusentia_wwm_000003"
  ]);
  assert.equal(f.calls.filter(c=>c.file).length,2);
  assert.equal(f.calls[0].database,"/edusentia");
});
test("production gate fails if master or tenant is unavailable or unapproved",()=>{
  for(const change of [
    (url,sql,isFile)=>sql.includes("current_database()")?"0":"NIS|edusentia_nis_000001",
    (url,sql,isFile)=>sql.includes("platform.tenant_control")?"": "1",
    (url,sql,isFile)=>sql.includes("platform.tenant_control")?"NIS|edusentia_tenant_template":"1",
    (url,sql,isFile)=>sql.includes("platform.tenant_control")?"NIS|edusentia_nis_000001\nFAKE|edusentia_nis_000001":"1",
    (url,sql,isFile)=>{
      if(isFile)throw Error("Missing RLS or migration");
      return sql.includes("platform.tenant_control")?"NIS|edusentia_nis_000001":"1";
    }
  ])assert.throws(()=>verifyProductionReadiness({bootstrapUrl:prod,run:change}));
});
test("production gate does not execute a SQL file when registry response is unsafe",()=>{
  const checks=[];
  const run=(url,sql,isFile)=>{
    if(isFile)checks.push(true);
    if(sql.includes("platform.tenant_control"))
      return "NIS|edusentia_nis_000001;delete from public.students";
    return "1";
  };
  assert.throws(()=>verifyProductionReadiness({bootstrapUrl:prod,run}));
  assert.equal(checks.length,0);
});
