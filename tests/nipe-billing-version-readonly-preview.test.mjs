import test from "node:test";
import assert from "node:assert/strict";
import {verifyReadonlyPreview,previewBase,productionBase} from "../scripts/nipe-billing-version-readonly-preview.mjs";

const mock=(override={})=>{
  const calls=[];
  const fetcher=async (url,options)=>{
    calls.push({url,options});
    const isHealth=url.endsWith("/api/health");
    if(isHealth)return {
      status:override.healthStatus??200,
      json:async()=>({...{ok:true,service:"edusentia-neon-api",database:true,storage:true},...override.healthBody})
    };
    return {status:override.billingStatus??401};
  };
  return {fetcher,calls};
};
test("Only two immutable HTTPS Worker hosts may be probed",async()=>{
  const {fetcher}=mock();
  await assert.rejects(verifyReadonlyPreview({fetcher,bases:["https://attacker.example",productionBase]}),/Unapproved/);
  await assert.rejects(verifyReadonlyPreview({fetcher,bases:[previewBase,previewBase]}),/Unapproved/);
});
test("Read-only smoke requests are GET, unauthenticated, never redirects or billing writes",async()=>{
  const m=mock();const result=await verifyReadonlyPreview({fetcher:m.fetcher});
  assert.deepEqual(result.map(x=>x.target),["staged_version","current_production"]);
  assert.equal(m.calls.length,4);
  for(const {url,options} of m.calls){
    assert.match(url,/^https:\/\/(?:18b84386-edusentia-enterprise-neon-api\.edusentia-enterprise-neon\.workers\.dev|api\.edusentia\.com)\/api\/(?:health|billing\/catalog)$/);
    assert.equal(options.method,"GET");
    assert.equal(options.redirect,"error");
    assert.equal(options.headers.Authorization,undefined);
    assert.equal(options.body,undefined);
    assert.equal(options.headers.Cookie,undefined);
    assert.equal(url.includes("paystack.co"),false);
  }
  assert.deepEqual(result.map(x=>x.billingAnonymous),["denied","denied"]);
});
test("Auth must refuse anonymous billing access",async()=>{
  await assert.rejects(verifyReadonlyPreview({fetcher:mock({billingStatus:200}).fetcher}),/did not deny/);
});
test("Worker health requires live DB, storage binding and service identity",async()=>{
  for(const healthBody of [{database:false},{storage:false},{ok:false},{service:"other"}]){
    await assert.rejects(verifyReadonlyPreview({fetcher:mock({healthBody}).fetcher}),/Health failed/);
  }
  await assert.rejects(verifyReadonlyPreview({fetcher:mock({healthStatus:503}).fetcher}),/Health check refused/);
});
