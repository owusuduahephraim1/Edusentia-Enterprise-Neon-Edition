import test from "node:test";
import assert from "node:assert/strict";
import {collectTelemetry,summarizeTelemetry,STAGING_WORKER,GRAPHQL_ENDPOINT}
 from "../scripts/qa-staging-worker-telemetry.mjs";
const from=(cpu,memory,req=20)=>({data:{viewer:{accounts:[{workersInvocationsAdaptive:[
 {sum:{requests:req,errors:0},quantiles:{cpuTimeP50:cpu/2,cpuTimeP99:cpu,memoryUsageBytesP99:memory}}
]}]}}});
test("metrics are bound to staging only and preserve CPU microsecond to millisecond conversion",async()=>{
 const r=await collectTelemetry({token:"synthetic-not-a-real-token-123456",
 accountId:"a".repeat(32),now:new Date("2026-12-07T11:00:00Z"),
 request:async(url,options)=>{
   assert.equal(url,GRAPHQL_ENDPOINT);
   assert.equal(options.method,"POST");
   const body=JSON.parse(options.body);
   assert.equal(body.variables.scriptName,STAGING_WORKER);
   assert.equal(body.variables.start,"2026-12-06T11:00:00.000Z");
   assert.equal(body.variables.end,"2026-12-07T11:00:00.000Z");
   return {ok:true,json:async()=>from(2500,40*1024*1024)};
 }});
 assert.equal(r.cpu_time_p99_ms,2.5);
 assert.equal(r.isolate_memory_p99_bytes,40*1024*1024);
 assert.equal(r.requests,20);
 assert.equal(r.full_archive_worker_load_certified,false);
 assert.equal(r.production_changed,false);
});
test("over-limit metrics cannot be reported as within resource limits",()=>{
 const r=summarizeTelemetry(from(50000000,140*1024*1024),{
 since:"2026-12-06",until:"2026-12-07"});
 assert.equal(r.resource_limits_within_observed_quantiles,false);
 assert.equal(r.cpu_time_p99_ms,50000);
});
test("multiple analytics groups cannot hide high CPU or undercount requests",()=>{
 const data={data:{viewer:{accounts:[{workersInvocationsAdaptive:[
 {sum:{requests:10,errors:0},quantiles:{cpuTimeP50:100,cpuTimeP99:200,memoryUsageBytesP99:300}},
 {sum:{requests:12,errors:1},quantiles:{cpuTimeP50:1000,cpuTimeP99:50000,memoryUsageBytesP99:20000000}}
 ]}]}}};
 const r=summarizeTelemetry(data,{since:"a",until:"b"});
 assert.equal(r.requests,22);
 assert.equal(r.errors,1);
 assert.equal(r.cpu_time_p99_ms,50);
 assert.equal(r.sampled_groups,2);
 assert.equal(r.full_archive_worker_load_certified,false);
});
test("only the canonical QA script may be reported, not the production Worker",()=>{
 assert.equal(STAGING_WORKER,"edusentia-enterprise-neon-api-staging");
 assert.notEqual(STAGING_WORKER,"edusentia-enterprise-neon-api");
});
test("no traffic is not a pass and never certifies 167MB",()=>{
 const r=summarizeTelemetry({data:{viewer:{accounts:[{workersInvocationsAdaptive:[]}]}}},{
  since:"2026-12-06",until:"2026-12-07"});
 assert.equal(r.status,"NO_STAGING_INVOCATIONS");
 assert.equal(r.full_archive_worker_load_certified,false);
});
test("missing authorization and GraphQL scope fail closed",async()=>{
 await assert.rejects(collectTelemetry({token:"short",accountId:"a".repeat(32)}));
 await assert.rejects(collectTelemetry({token:"synthetic-not-a-real-token-123456",
 accountId:"a".repeat(32),request:async()=>({ok:false})}),/denied/);
 await assert.rejects(collectTelemetry({token:"synthetic-not-a-real-token-123456",
 accountId:"a".repeat(32),request:async()=>({ok:true,json:async()=>({errors:[{message:"denied"}]})})}),/failed/);
});
