import test from "node:test";
import assert from "node:assert/strict";
import {auditRollbackBaseline as audit} from "../scripts/audit-nipe-worker-rollback-baseline.mjs";
const id="a".repeat(32),token="synthetic-read-only-cloudflare-token-no-secret",activeId="de05a9d5-9fa9-4238-bc5d-123456789abc",deploymentId="f1c2b3d4-0000-4222-aaaa-abcdef123456";
function fake(response={success:true,result:{deployments:[{id:deploymentId,versions:[{version_id:activeId,percentage:100}]}]}},status=200){
 const calls=[];return {calls,fetcher:async(url,options)=>{calls.push({url,options});return{status,json:async()=>response}}};
}
test("A single live version at 100% produces a rollback identity without credentials",async()=>{
 const f=fake(),out=await audit({accountId:id,token,fetcher:f.fetcher});
 assert.equal(out.activeVersionId,activeId);
 assert.equal(out.stagedVersionNotDeployed,true);
 assert.equal(out.activeTrafficPercentage,100);
 assert.equal(f.calls.length,1);
 assert.equal(f.calls[0].options.method,"GET");
 assert.equal(f.calls[0].options.redirect,"error");
 assert.match(f.calls[0].url,/\/workers\/scripts\/edusentia-enterprise-neon-api\/deployments$/);
 assert(!JSON.stringify(out).includes(token));
});
test("Fails closed if payment candidate is deployed, active split exists, or invalid metadata",async()=>{
 const staged="18b84386-214d-4789-8a94-270116d0d7fe";
 const badVersions=[
  [{version_id:staged,percentage:100}],
  [{version_id:activeId,percentage:98},{version_id:staged,percentage:2}],
  [{version_id:activeId,percentage:95}],
  [{version_id:"invalid",percentage:100}]
 ];
 for(const versions of badVersions){
  const f=fake({success:true,result:{deployments:[{id:deploymentId,versions}]}});
  await assert.rejects(audit({accountId:id,token,fetcher:f.fetcher}),/staged|split|100%|unexpected|pinned/i);
 }
});
test("Missing permission, invalid JSON and missing account always fail",async()=>{
 const f=fake();
 await assert.rejects(audit({accountId:"bad",token,fetcher:f.fetcher}),/account ID/);
 await assert.rejects(audit({accountId:id,token:"",fetcher:f.fetcher}),/token missing/);
 await assert.rejects(audit({accountId:id,token,fetcher:fake({},403).fetcher}),/HTTP 403/);
 await assert.rejects(audit({accountId:id,token,fetcher:fake({success:true,result:{deployments:[]}}).fetcher}),/active deployment/);
});
