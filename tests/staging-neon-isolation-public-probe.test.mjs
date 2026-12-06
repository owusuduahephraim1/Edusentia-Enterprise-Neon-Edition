import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {probeNeonStagingIsolation} from "../scripts/staging-neon-isolation-public-probe.mjs";

function mockFetch({stagingSchoolCode=404,stagingSchoolError="school_not_found",
  productionSchoolCode=200,stagingHealthCode=200}={}){
  const paths=[];
  const fn=async(url,opts)=>{
    const u=new URL(url);paths.push({hostname:u.hostname,pathname:u.pathname,method:opts.method});
    if(u.pathname==="/api/health")
      return {status:stagingHealthCode,json:async()=>({ok:true,database:true,storage:true,version:"neon-v1.0-r42-teacher-staging"})};
    if(u.hostname.startsWith("edusentia-enterprise-neon-api-staging"))
      return {status:stagingSchoolCode,json:async()=>stagingSchoolCode===200
        ?{ok:true,school:{tenant_code:"NIS-000001",school_name:"Sensitive school name"}}
        :{error:{code:stagingSchoolError,message:"Private server error"}}};
    return {status:productionSchoolCode,json:async()=>productionSchoolCode===200
      ?{ok:true,school:{tenant_code:"NIS-000001",school_name:"Sensitive school name"}}
      :{error:{code:"forbidden",message:"Do not leak raw provider content"}}};
  };
  return {fn,paths};
}

test("read-only probe distinguishes QA-style absent Nipe from production resolver",async()=>{
  const q=mockFetch();
  const r=await probeNeonStagingIsolation({fetchImpl:q.fn});
  assert.equal(r.status,"PRODUCTION_SCHOOL_NOT_IN_STAGING");
  assert.deepEqual(r.checks,{stagingHealth:true,productionResolverControl:true,
    stagingDoesNotResolveNipe:true});
  assert.equal(q.paths.length,3);
  assert.ok(q.paths.every(x=>x.method==="GET"));
  assert.ok(q.paths.every(x=>!x.pathname.includes("login")&&!x.pathname.includes("register")));
  assert.doesNotMatch(JSON.stringify(r),/Sensitive school name/);
  assert.match(r.notice,/Does NOT prove staging points to the intended Neon QA/);
});

test("production school resolvable in staging is flagged as a collision",async()=>{
  const r=await probeNeonStagingIsolation({fetchImpl:mockFetch({stagingSchoolCode:200}).fn});
  assert.equal(r.status,"PRODUCTION_SCHOOL_EXPOSED_IN_STAGING");
  assert.equal(r.checks.stagingDoesNotResolveNipe,false);
});

test("missing access to production resolver never generates false proof",async()=>{
  const r=await probeNeonStagingIsolation({fetchImpl:mockFetch({productionSchoolCode:403}).fn});
  assert.equal(r.status,"INCONCLUSIVE");
});

test("staging 500 is inconclusive, not a successful isolation result",async()=>{
  const r=await probeNeonStagingIsolation({fetchImpl:mockFetch({stagingSchoolCode:500}).fn});
  assert.equal(r.status,"INCONCLUSIVE");
});

test("arbitrary 404 response is not considered valid school-not-found evidence",async()=>{
  const r=await probeNeonStagingIsolation({fetchImpl:mockFetch({stagingSchoolError:"not_found"}).fn});
  assert.equal(r.status,"INCONCLUSIVE");
});

test("unreachable staging health never passes isolation",async()=>{
  const r=await probeNeonStagingIsolation({fetchImpl:mockFetch({stagingHealthCode:503}).fn});
  assert.equal(r.status,"INCONCLUSIVE");
});

test("probe never enables registration or payments",()=>{
  const j=JSON.parse(fs.readFileSync("worker/wrangler.jsonc","utf8"));
  assert.notEqual(j.vars.SCHOOL_APPLICANT_LOGIN_ENABLED,"true");
  assert.equal(j.vars.SCHOOL_ACCESS_GATE_ENABLED,"false");
  assert.equal(j.vars.BILLING_CHECKOUT_ENABLED,"false");
  assert.equal(j.vars.PAYSTACK_MODE,"disabled");
  assert.equal(j.vars.PAYSTACK_LIVE_APPROVED,"false");
});
