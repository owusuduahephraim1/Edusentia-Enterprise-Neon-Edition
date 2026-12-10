// Read-only production/undeployed-version smoke verification.
// No authenticated requests, cookies, Paystack API calls, POSTs or Neon writes.
import {fileURLToPath} from "node:url";

export const previewBase="https://18b84386-edusentia-enterprise-neon-api.edusentia-enterprise-neon.workers.dev";
export const productionBase="https://api.edusentia.com";
const ALLOWED=new Set([previewBase,productionBase]);

export async function verifyReadonlyPreview({fetcher=fetch,bases=[previewBase,productionBase]}={}){
  if(!Array.isArray(bases)||bases.length!==2||!bases.every(x=>ALLOWED.has(x))||bases[0]===bases[1])
    throw Error("Unapproved immutable Worker endpoints");
  const evidence=[];
  for(const base of bases){
    const request=async path=>{
      if(path!=="/api/health"&&path!=="/api/billing/catalog")
        throw Error("Unapproved read-only API endpoint");
      let response;
      try{
        response=await fetcher(base+path,{
          method:"GET",
          headers:{Accept:"application/json","Cache-Control":"no-store"},
          redirect:"error",
          signal:AbortSignal.timeout(16000)
        });
      }catch{
        throw Error("Read-only Worker probe could not reach "+(base===previewBase?"preview":"production"));
      }
      return response;
    };
    const health=await request("/api/health");
    if(health.status!==200)throw Error("Health check refused: "+(base===previewBase?"preview":"production")+" HTTP "+health.status);
    let body;
    try{body=await health.json()}catch{throw Error("Health response is not valid JSON")}
    if(body?.ok!==true||body?.service!=="edusentia-neon-api"||body?.database!==true||body?.storage!==true)
      throw Error("Health failed production database/storage readiness");
    const billing=await request("/api/billing/catalog");
    if(![401,403].includes(billing.status))
      throw Error("Anonymous billing catalog did not deny access: HTTP "+billing.status);
    evidence.push({target:base===previewBase?"staged_version":"current_production",
      health:"pass",database:"reachable",storage:"binding_present",billingAnonymous:"denied",
      healthStatus:health.status,billingStatus:billing.status});
  }
  return evidence;
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  try{
    const result=await verifyReadonlyPreview();
    for(const x of result)
      console.log(x.target+": health="+x.health+" database="+x.database+
        " storage="+x.storage+" anonymous_billing="+x.billingAnonymous);
    if(process.env.GITHUB_STEP_SUMMARY){
      const {appendFileSync}=await import("node:fs");
      appendFileSync(process.env.GITHUB_STEP_SUMMARY,
        "### Nipe GH₵2.00, read-only Worker version smoke\n"+
        result.map(x=>"- "+x.target+": **health "+x.health+"**, database "+x.database+
          ", storage "+x.storage+", anonymous billing "+x.billingAnonymous+"\n").join("")+
        "- No Paystack request, checkout order, signed webhook, browser session, licence change, Neon write or Worker deployment.\n"+
        "- Smoke testing does NOT certify actual live secret values or merchant settlement.\n");
    }
  }catch(e){
    console.error("::error::Nipe read-only version verification failed: "+String(e?.message||"unknown"));
    process.exitCode=1;
  }
}
