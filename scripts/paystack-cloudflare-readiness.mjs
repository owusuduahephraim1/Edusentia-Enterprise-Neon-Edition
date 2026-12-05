// Read-only Cloudflare resource inventory for an approved staging environment.
// Never echo API tokens/account IDs/response bodies or create/deploy resources.
// A 200 from the account API is NOT proof that staging contains synthetic data.
import fs from "node:fs";
const token=String(process.env.TEACHER_STAGING_CF_API_TOKEN||"");
const id=String(process.env.TEACHER_STAGING_CF_ACCOUNT_ID||"");
const checks=[
 ["staging Pages project","/pages/projects/edusentia-library-staging"],
 ["staging R2 bucket","/r2/buckets/edusentia-teacher-library-staging"],
 ["staging Worker script","/workers/scripts/edusentia-enterprise-neon-api-staging"]
];
const results=[];
if(!token||!id){
 for(const [label] of checks)results.push({resource:label,status:"CREDENTIALS NOT CONFIGURED"});
}else{
 for(const [label,path] of checks){
   let status="UNREACHABLE";
   try{
     const response=await fetch("https://api.cloudflare.com/client/v4/accounts/"+encodeURIComponent(id)+path,{
       headers:{"Authorization":"Bearer "+token,"Accept":"application/json"},
       redirect:"error",signal:AbortSignal.timeout(12000)
     });
     status=response.status===200?"FOUND":
       response.status===404?"NOT FOUND":
       response.status===401||response.status===403?"TOKEN ACCESS DENIED":
       "HTTP "+String(response.status);
   }catch{/* Network timeout or transient fetch error; never print error bodies. */}
   results.push({resource:label,status});
 }
}
const summary=[
 "### Cloudflare staging resource inventory (read-only)",
 "",
 "No deployment or write action was performed.",
 "",
 "| Resource | Status |",
 "|---|---|",
 ...results.map(r=>"| "+r.resource+" | "+r.status+" |"),
 "",
 "Resource presence does not verify safe Neon staging, API secrets, Paystack webhooks or approval.",
 ""
];
console.log("Cloudflare staging resource inventory: "+
 results.map(r=>r.resource+"="+r.status).join("; "));
if(process.env.GITHUB_STEP_SUMMARY)
 fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,summary.join("\n")+"\n");
