// Password-safe, read-only smoke of the two QA Neon staging secret connections.
// Does not write data, provision resources, or deploy Cloudflare.
import {execFileSync} from "node:child_process";
import {appendFileSync} from "node:fs";

const hostname="ep-dark-band-bebb71rp.c-9.us-east-2.aws.neon.tech";
const master="edusentia",tenant="edusentia_qa_000001";
const credentials=[
  {name:"TEACHER_STAGING_WORKER_NEON_URL",role:"edusentia_worker_login"},
  {name:"TEACHER_STAGING_ADMIN_NEON_URL",role:"edusentia_qa_auditor"}
];
const checks=[];
for(const spec of credentials){
  const input=String(process.env[spec.name]||"");
  if(!input.trim()){
    checks.push({role:spec.role,status:"NOT CONFIGURED"});continue;
  }
  let url;
  try{url=new URL(input);}catch{
    checks.push({role:spec.role,status:"INVALID CONNECTION FORMAT"});continue;
  }
  if(!["postgres:","postgresql:"].includes(url.protocol)||url.hostname!==hostname||
     url.pathname!=="/"+master||url.username!==spec.role||!url.password||
     url.hostname.includes("-pooler.")||
     !["require","verify-full"].includes(url.searchParams.get("sslmode"))){
     checks.push({role:spec.role,status:"REJECTED: wrong QA connection identity or TLS"});continue;
  }
  // Do not log the URL or error object, which might contain credentials.
  try{
    const result=execFileSync("psql",[input,"-XqAt","-v","ON_ERROR_STOP=1","-c",
      "select current_user||'|'||current_database()"],{
      encoding:"utf8",timeout:15000,stdio:["ignore","pipe","pipe"]
    }).trim();
    if(result!==spec.role+"|"+master)throw Error("DB login identity mismatch");
    if(spec.role==="edusentia_qa_auditor"){
      const tenantUrl=new URL(input);tenantUrl.pathname="/"+tenant;
      const count=execFileSync("psql",[tenantUrl.toString(),"-XqAt","-v","ON_ERROR_STOP=1",
        "-c","select count(*) from app.tenants where code='QA_EDUSENTIA_BILLING' and settings->>'synthetic'='true'"],{
        encoding:"utf8",timeout:15000,stdio:["ignore","pipe","pipe"]
      }).trim();
      if(count!=="1")throw Error("Synthetic tenant missing");
    }
    checks.push({role:spec.role,status:"PASS: exact QA host, TLS, role and database"});
  }catch{checks.push({role:spec.role,status:"FAILED: cannot authenticate or verify QA database"});}
}
const summary=[
  "### Verified separate Edusentia Neon staging connections (no passwords shown)","",
  ...checks.map(x=>"- \`"+x.role+"\`: "+x.status),
  "",
  "**Safety:** read-only, exact dedicated QA project; no Cloudflare deployment, Paystack transaction or production changes."
].join("\n");
if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,summary+"\n");
for(const c of checks)console.log("QA connection "+c.role+": "+c.status);
if(checks.some(x=>!x.status.startsWith("PASS:")))process.exitCode=1;
