// Read-only, credential-free smoke of the public school resolver.
// This tests a *negative* fingerprint, not a positive Neon QA binding.
// Never fetches API keys or Cloudflare secrets, never writes to Neon.
import fs from "node:fs";

const HOSTS=Object.freeze({
  staging:"https://edusentia-enterprise-neon-api-staging.edusentia-enterprise-neon.workers.dev",
  production:"https://api.edusentia.com"
});
const NIS_CODE="NIS-000001"; // Existing production public school code. No private data is logged.

async function getJson(fetchImpl,url){
  try{
    const r=await fetchImpl(url,{method:"GET",redirect:"error",
      headers:{"cache-control":"no-cache"},signal:AbortSignal.timeout(10000)});
    // Never include external raw payloads or identifiers in CI logs.
    const body=await r.json().catch(()=>null);
    return {status:r.status,
      ok:r.status===200&&body?.ok===true,
      code:String(body?.error?.code||""),
      healthy:body?.ok===true&&body?.database===true&&body?.storage===true,
      stagingVersion:String(body?.version||"").includes("teacher-staging"),
      recognizedSchool:body?.ok===true&&String(body?.school?.tenant_code||"")===NIS_CODE};
  }catch{return {status:0,ok:false,code:"",healthy:false,stagingVersion:false,recognizedSchool:false};}
}

export async function probeNeonStagingIsolation({fetchImpl=fetch}={}){
  const [stagingHealth,stagingSchool,productionSchool]=await Promise.all([
    getJson(fetchImpl,HOSTS.staging+"/api/health"),
    getJson(fetchImpl,HOSTS.staging+"/api/public/schools/"+NIS_CODE),
    getJson(fetchImpl,HOSTS.production+"/api/public/schools/"+NIS_CODE)
  ]);
  const stagingReady=stagingHealth.status===200&&stagingHealth.healthy&&stagingHealth.stagingVersion;
  const prodControl=productionSchool.status===200&&productionSchool.recognizedSchool;
  const stagingAbsent=stagingSchool.status===404&&stagingSchool.code==="school_not_found";
  const collision=stagingReady&&stagingSchool.status===200&&stagingSchool.recognizedSchool;
  const status=collision?"PRODUCTION_SCHOOL_EXPOSED_IN_STAGING":
    stagingReady&&prodControl&&stagingAbsent?"PRODUCTION_SCHOOL_NOT_IN_STAGING":
    "INCONCLUSIVE";
  return {
    status,
    checks:{
      stagingHealth:stagingReady,
      productionResolverControl:prodControl,
      stagingDoesNotResolveNipe:stagingAbsent
    },
    http:{
      stagingHealth:stagingHealth.status||"unreachable",
      stagingSchool:stagingSchool.status||"unreachable",
      productionSchool:productionSchool.status||"unreachable"
    },
    notice:status==="PRODUCTION_SCHOOL_NOT_IN_STAGING"
      ?"Negative isolation evidence only. Does NOT prove staging points to the intended Neon QA project. Require protected exact-host/binding attestation before authenticated registration."
      :"No QA isolation signoff. Do not enable public applicant registration or use real school records."
  };
}

if(process.argv[1]&&process.argv[1]===new URL(import.meta.url).pathname){
  const result=await probeNeonStagingIsolation();
  console.log(JSON.stringify(result,null,2));
  if(process.env.GITHUB_STEP_SUMMARY){
    const lines=[
      "### Edusentia staging Neon isolation: credential-free negative check",
      "- Status: **"+result.status+"**",
      "- Staging database/R2 staging health: "+(result.checks.stagingHealth?"PASS":"NOT PROVEN"),
      "- Production public school resolver control: "+(result.checks.productionResolverControl?"PASS":"NOT PROVEN"),
      "- Nipe production school absent from staging resolver: "+(result.checks.stagingDoesNotResolveNipe?"PASS":"NOT PROVEN"),
      "- **Read-only public evidence only.** Protected staging DATABASE_URL host still requires independent, private attestation. No public onboarding activation authorized."
    ];
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,lines.join("\n")+"\n");
  }
  // A confirmed staging-visible Nipe school is a hard safety failure.
  if(result.status==="PRODUCTION_SCHOOL_EXPOSED_IN_STAGING")process.exitCode=1;
}
