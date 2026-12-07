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
        limit: 1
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
  const counts=records.reduce((a,r)=>({requests:a.requests+Number(r.sum?.requests||0),
    errors:a.errors+Number(r.sum?.errors||0)}),{requests:0,errors:0});
  if(!records.length||counts.requests===0)
    return {status:"NO_STAGING_INVOCATIONS",worker:STAGING_WORKER,requests:0,errors:0,
      full_archive_worker_load_certified:false,production_changed:false,since,until};
  const c=records[0].quantiles||{};
  const cpuP50=Number(c.cpuTimeP50),cpuP99=Number(c.cpuTimeP99),memoryP99=Number(c.memoryUsageBytesP99);
  if(![cpuP50,cpuP99,memoryP99].every(Number.isFinite)||
     [cpuP50,cpuP99,memoryP99].some(x=>x<0))
     throw Error("Staging runtime quantiles incomplete");
  return {status:"STAGING_INVOCATION_TELEMETRY_COLLECTED",
    worker:STAGING_WORKER,since,until,requests:counts.requests,errors:counts.errors,
    cpu_time_p50_ms:cpuP50/1000,cpu_time_p99_ms:cpuP99/1000,
    isolate_memory_p99_bytes:memoryP99,
    configured_cpu_limit_ms:30000,isolate_memory_limit_bytes:134217728,
    resource_limits_within_observed_quantiles:cpuP99/1000<=30000&&memoryP99<=134217728,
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
  const output=process.env.QA_TELEMETRY_REPORT_FILE;
  if(output){
    assert.ok(output.startsWith(process.env.RUNNER_TEMP+"/")&&output.endsWith(".json"),
      "Read-only QA report must remain in runner temp");
    fs.writeFileSync(output,JSON.stringify(report,null,2)+"\n");
  }
  console.log(JSON.stringify(report));
}
