// Read-only Cloudflare observability diagnostic for the isolated TEST Worker.
// Never prints raw event bodies, headers, secrets, customer information or account data.
const token=String(process.env.TEACHER_STAGING_CF_API_TOKEN||"");
const account=String(process.env.TEACHER_STAGING_CF_ACCOUNT_ID||"");
if(!token||!/^[a-f0-9]{32}$/i.test(account))throw Error("Protected isolated QA Cloudflare credentials are unavailable");
const query={
  queryId:"qa-paystack-transport-readonly",
  timeframe:{
    from:Date.parse("2026-12-05T06:08:00.000Z"),
    to:Date.parse("2026-12-05T06:13:00.000Z")
  },
  parameters:{
    datasets:["cloudflare-workers"],
    filters:[{key:"$metadata.service",operation:"eq",type:"string",value:"edusentia-enterprise-neon-api-staging"}],
    needle:{value:"paystack_transport_failure",matchCase:false,isRegex:false},
    view:"events",
    limit:50
  }
};
let response;
try{
 response=await fetch("https://api.cloudflare.com/client/v4/accounts/"+account+
   "/workers/observability/telemetry/query",{
   method:"POST",redirect:"error",signal:AbortSignal.timeout(15000),
   headers:{Authorization:"Bearer "+token,Accept:"application/json","content-type":"application/json"},
   body:JSON.stringify(query)
 });
}catch{
 console.log("CLOUDFLARE_LOGS: query unavailable (transport); no payments or Worker writes performed.");
 process.exit(0);
}
if(!response.ok){
 console.log("CLOUDFLARE_LOGS: query unavailable (HTTP "+response.status+
   "). Existing token may lack Workers Observability permission; no secrets exposed.");
 process.exit(0);
}
const payload=await response.json().catch(()=>({}));
const entries=payload?.result?.events?.events;
if(!Array.isArray(entries)){
 console.log("CLOUDFLARE_LOGS: query accepted, but no event list was available; fields="+
  ["events","run","errors"].filter(k=>Object.hasOwn(payload?.result||{},k)).join(","));
 process.exit(0);
}
const words=["fetch failed","dns","tls","redirect","timeout","connection","network","blocked","security"];
const tallies=Object.fromEntries(words.map(x=>[x,0]));
let related=0;
for(const item of entries.slice(0,50)){
 const meta=item?.$metadata||{};
 if(String(meta.service||"")!=="edusentia-enterprise-neon-api-staging")continue;
 const raw=[meta.message,meta.error,meta.spanStatusMessage,meta.messageTemplate,meta.errorTemplate]
   .filter(x=>typeof x==="string").join(" ").toLowerCase();
 if(!raw.includes("paystack_transport_failure"))continue;
 related++;
 for(const key of words)if(raw.includes(key))tallies[key]++;
}
console.log("CLOUDFLARE_LOGS: "+JSON.stringify({queryAccepted:true,matched:related,
  classes:Object.fromEntries(Object.entries(tallies).filter(([,v])=>v>0)),
  note:"historical logs only; no provider requests or database writes"}));
