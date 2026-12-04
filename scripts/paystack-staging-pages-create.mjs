// Exclusive create-if-missing operation for the preapproved nonproduction
// Cloudflare Pages project. NEVER modify another project or any Worker/Neon/R2.
// API token/account ID are injected by protected GitHub Environment secrets.
import {verifyStagingPagesProject,STAGING_PAGES_PROJECT,STAGING_PAGES_BRANCH} from "./verify-teacher-staging-pages.mjs";
const token=String(process.env.TEACHER_STAGING_CF_API_TOKEN||"");
const account=String(process.env.TEACHER_STAGING_CF_ACCOUNT_ID||"");
if(!token||!account)throw Error("Approved staging Cloudflare credentials missing");
const url="https://api.cloudflare.com/client/v4/accounts/"+encodeURIComponent(account)+"/pages/projects";
const safeHeaders={Authorization:"Bearer "+token,Accept:"application/json"};
async function checkedGet(){
  const r=await fetch(url+"/"+STAGING_PAGES_PROJECT,{
    headers:safeHeaders,signal:AbortSignal.timeout(12000),redirect:"error"
  });
  if(r.status===404)return null;
  if(!r.ok)throw Error("Cannot verify staging Pages project, HTTP "+r.status);
  const body=await r.json();
  return verifyStagingPagesProject(body);
}
let project=await checkedGet();
if(project){
  console.log("Verified existing nonproduction Pages project. No project mutation was necessary.");
}else{
  const r=await fetch(url,{
    method:"POST",headers:{...safeHeaders,"Content-Type":"application/json"},
    body:JSON.stringify({name:STAGING_PAGES_PROJECT,production_branch:STAGING_PAGES_BRANCH}),
    signal:AbortSignal.timeout(15000),redirect:"error"
  });
  if(!r.ok)throw Error("Cannot create dedicated staging Pages project, HTTP "+r.status+
    ". Check Cloudflare Pages Edit permission; never retry against production.");
  const body=await r.json();
  verifyStagingPagesProject(body);
  project=await checkedGet();
  if(!project)throw Error("Staging project creation has not become verifiable");
  console.log("Created and verified a dedicated Pages project for nonproduction staging only.");
}
console.log("Staging Pages name and production-branch identity checks passed: "+
  project.name+" / "+project.branch+".");
