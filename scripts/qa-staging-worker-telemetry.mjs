// Read-only Cloudflare Workers invocation telemetry for the single QA staging script.
// Standard Analytics GraphQL dataset, no deployment or storage mutations.
import assert from "node:assert/strict";
import fs from "node:fs";
export const STAGING_WORKER="edusentia-enterprise-neon-api-staging";
export const GRAPHQL_ENDPOINT="https://api.cloudflare.com/client/v4/graphql";
export const QUERY=`query WorkerSafety($accountTag: string!, $scriptName: string!, $start: Time!, $end: Time!) {
  viewer {
    accounts(filter: { accountTag: $accountTag }) {
      workersInvocationsAdaptive(
        limit: 100
        filter: { scriptName: $scriptName, datetime_geq: $start, datetime_leq: $end }
      ) {
        sum { requests errors }
        quantiles { cpuTimeP50 cpuTimeP99 memoryUsageBytesP99 }
      }
    }
  }
}`;
export function summarizeTelemetry(data,{since,until}){
  assert.ok(Array.isArray(data?.data?.viewer?.accounts),"Missing account analytics");
  const account=data.data.viewer.accounts[0];
  assert.ok(account&&Array.isArray(account.workersInvocationsAdaptive),"Staging dataset missing");
  const records=account.workersInvocationsAdaptive;
  if(records.length>100)throw Error("Analytics response exceeded query bound");
  const groups=records.map(r=>{
    const requests=Number(r?.sum?.requests),errors=Number(r?.sum?.errors);
    const q=r?.quantiles||{};
    const cpuP50=Number(q.cpuTimeP50),cpuP99=Number(q.cpuTimeP99),
      memoryP99=Number(q.memoryUsageBytesP99);
    assert.ok([requests,errors,cpuP50,cpuP99,memoryP99].every(x=>Number.isFinite(x)&&x>=0),
      "Staging metric record incomplete");
    assert.ok(errors<=requests,"Cloudflare errors exceeded requests");
    return {requests,errors,cpuP50,cpuP99,memoryP99};
  });
  const total=groups.reduce((v,x)=>({requests:v.requests+x.requests,errors:v.errors+x.errors}),
    {requests:0,errors:0});
  const truncated=groups.length===100;
  if(total.requests===0)return {status:"NO_STAGING_INVOCATIONS",worker:STAGING_WORKER,
    requests:0,errors:0,analytics_group_limit_reached:truncated,
    full_archive_worker_load_certified:false,production_changed:false,since,until};
  // Conservatively report largest returned group quantile, not global p99.
  const p50=Math.max(...groups.map(x=>x.cpuP50)),
    p99=Math.max(...groups.map(x=>x.cpuP99)),
    memory=Math.max(...groups.map(x=>x.memoryP99));
  return {status:"STAGING_INVOCATION_TELEMETRY_COLLECTED",worker:STAGING_WORKER,
    since,until,requests:total.requests,errors:total.errors,
    sampled_groups:groups.length,analytics_group_limit_reached:truncated,
    quantile_scope:"max_returned_group_not_global_distribution",
    cpu_time_p50_ms:p50/1000,cpu_time_p99_ms:p99/1000,isolate_memory_p99_bytes:memory,
    configured_cpu_limit_ms:30000,isolate_memory_limit_bytes:134217728,
    resource_limits_within_observed_quantiles:p99/1000<=30000&&memory<=134217728,
    full_archive_worker_load_certified:false,multischool_72h_certified:false,
    production_changed:false};
}
export async function collectTelemetry({token,accountId,now=new Date(),request=fetch}){
  assert.ok(typeof token==="string"&&token.length>=20,"Protected Cloudflare staging token required");
  assert.match(accountId||"",/^[0-9a-f]{32}$/i,"Cloudflare QA account ID missing");
  const end=new Date(now),start=new Date(end.getTime()-24*3600*1000);
  assert.ok(Number.isFinite(end.getTime()),"Invalid QA timestamp");
  const variables={accountTag:accountId,scriptName:STAGING_WORKER,start:start.toISOString(),end:end.toISOString()};
  let response;
  try{response=await request(GRAPHQL_ENDPOINT,{method:"POST",headers:{
    Authorization:"Bearer "+token,"Content-Type":"application/json"
  },body:JSON.stringify({query:QUERY,variables})});}
  catch{throw Error("Cloudflare staging analytics connection failed");}
  if(!response?.ok)throw Error("Cloudflare analytics HTTP request was denied");
  const payload=await response.json();
  if(payload.errors?.length)throw Error("Cloudflare staging analytics query failed (scope or dataset)");
  return summarizeTelemetry(payload,{since:variables.start,until:variables.end});
}
if(process.argv[1]&&import.meta.url==="file://"+process.argv[1]){
  assert.equal(process.env.BACKUP_RECOVERY_QA_ENABLED,"true","Isolated recovery QA approval required");
  const report=await collectTelemetry({token:process.env.CLOUDFLARE_API_TOKEN,
    accountId:process.env.CLOUDFLARE_ACCOUNT_ID});
  const output=process.env.QA_TELEMETRY_REPORT_FILE ||
    (process.env.RUNNER_TEMP ? process.env.RUNNER_TEMP+"/staging-worker-metrics.json" : "");
  // RUNNER_TEMP exists only after a real GitHub runner starts. Never resolve
  // runner.temp in job-level workflow env: GitHub rejects those YAML files.
  if(output){
    assert.ok(output.startsWith(process.env.RUNNER_TEMP+"/")&&output.endsWith(".json"),
      "Read-only QA report must remain in runner temp");
    fs.writeFileSync(output,JSON.stringify(report,null,2)+"\n");
  }
  console.log(JSON.stringify(report));
}
