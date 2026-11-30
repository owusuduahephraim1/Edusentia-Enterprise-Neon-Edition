// Safe public endpoint discovery. NO GitHub/Cloudflare/Neon credentials and NO writes.
// Public reachability is NOT proof of synthetic-only data or release approval.
import fs from "node:fs";
import {createHash} from "node:crypto";
import {fileURLToPath} from "node:url";

export const PUBLIC_STAGING={
  worker:"https://edusentia-enterprise-neon-api-staging.edusentia-enterprise-neon.workers.dev",
  pages:"https://edusentia-library-staging.pages.dev"
};
const digest=s=>createHash("sha256").update(s).digest("hex");
async function get(doFetch,url){
  try{
    return await doFetch(url,{
      method:"GET",redirect:"error",headers:{"cache-control":"no-cache"},
      signal:AbortSignal.timeout(10000)
    });
  }catch{return null;}
}
export async function probePublicStaging({
  doFetch=fetch,
  configSource=fs.readFileSync("frontend/config.js","utf8")
}={}){
  const checks={
    workerHealth:false,workerAnonymousDenied:false,pagesMatchesCommit:false
  };
  const http={workerHealth:"unreachable",workerAnonymousDenied:"unreachable",pages:"unreachable"};
  const health=await get(doFetch,PUBLIC_STAGING.worker+"/api/health");
  if(health){
    http.workerHealth=String(health.status);
    if(health.status===200){
      try{
        const j=await health.json();
        checks.workerHealth=j?.ok===true&&j?.database===true&&j?.storage===true
          && String(j?.version||"").includes("teacher-staging");
      }catch{/* Ignore provider errors without printing external response bodies. */}
    }
  }
  const anonymous=await get(doFetch,PUBLIC_STAGING.worker+"/api/teaching-library/context");
  if(anonymous){
    http.workerAnonymousDenied=String(anonymous.status);
    checks.workerAnonymousDenied=anonymous.status===401;
  }
  const pages=await get(doFetch,PUBLIC_STAGING.pages+"/config.js?ci_probe=1");
  if(pages){
    http.pages=String(pages.status);
    if(pages.status===200){
      try{
        const body=await pages.text();
        checks.pagesMatchesCommit=digest(body)===digest(configSource);
      }catch{/* Do not print remote page contents. */}
    }
  }
  const accessible=Object.values(checks).every(Boolean);
  return {
    status:accessible?"PUBLIC_ENDPOINTS_MATCH":"PENDING_STAGING_DEPLOYMENT",
    checks,http,
    notice:"Public endpoints only; staging data isolation and account ownership still require protected verification."
  };
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  const result=await probePublicStaging();
  console.log(JSON.stringify(result));
  if(process.env.GITHUB_STEP_SUMMARY){
    const summary=[
      "### Teacher Library: credential-free public Cloudflare staging discovery",
      "- Result: **"+result.status+"**",
      "- Worker health endpoint: HTTP "+result.http.workerHealth+"; staging database/R2 contract "+(result.checks.workerHealth?"PASS":"NOT VERIFIED"),
      "- Worker anonymous access: HTTP "+result.http.workerAnonymousDenied+"; 401 contract "+(result.checks.workerAnonymousDenied?"PASS":"NOT VERIFIED"),
      "- Pages config: HTTP "+result.http.pages+"; byte-for-byte match "+(result.checks.pagesMatchesCommit?"PASS":"NOT VERIFIED"),
      "- This is **read-only** and **cannot** prove Cloudflare resource ownership, private database safety, or readiness for production."
    ];
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,summary.join("\n")+"\n");
  }
}
