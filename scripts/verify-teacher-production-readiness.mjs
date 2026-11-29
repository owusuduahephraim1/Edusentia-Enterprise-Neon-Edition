// Release barrier for Edusentia Teacher Library. READ-ONLY queries only.
// GitHub Actions and Cloudflare Wrangler are the sole production deploy path.
// Never log URLs with passwords, sessions, tenant data or other credentials.
import fs from "node:fs";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
const PRIMARY_HOST="ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech";
const TENANT_RE=/^edusentia_[a-z0-9_]{3,50}$/;
const CODE_RE=/^[A-Z0-9][A-Z0-9_-]{2,31}$/;
const SQL_FILE="database/reference-compat/verify-teacher-library-readonly.sql";
export function validateProductionConnection(value){
  if(!value)throw Error("Production database connection secret is required");
  let url;try{url=new URL(value)}catch{throw Error("Invalid production database connection");}
  const host=url.hostname.toLowerCase().replace("-pooler.",".");
  if(!["postgres:","postgresql:"].includes(url.protocol)||
     host!==PRIMARY_HOST||!url.username||!url.password||
     url.username!=="edusentia_runtime"||url.pathname!=="/edusentia")
    throw Error("Refusing nonproduction, unsupported role or non-master database endpoint");
  url.hostname=host; // use the direct endpoint for catalog checks
  return url;
}
function execSql(url,sql,file=false){
  const args=[url.toString(),"-XAt","-v","ON_ERROR_STOP=1",file?"-f":"-c",sql];
  // stderr intentionally excluded from errors because third-party errors may
  // contain connection strings or the authenticated Neon role.
  try{
    return execFileSync("psql",args,{
      encoding:"utf8",timeout:60000,stdio:["ignore","pipe","pipe"]
    }).trim();
  }catch{throw Error("Production release read-only database verification failed");}
}
export function verifyProductionReadiness({bootstrapUrl,run=execSql,sqlFile=SQL_FILE}){
  const master=validateProductionConnection(bootstrapUrl);
  if(!fs.existsSync(sqlFile))throw Error("Required read-only Teacher Library SQL verifier missing");
  const ready=run(master,"select (current_database()='edusentia' and current_user='edusentia_runtime')::int");
  if(ready!=="1")throw Error("Production master identity check failed");
  const tenants=run(master,[
    "select tenant_code||'|'||database_name",
    "from platform.tenant_control",
    "where database_state='isolated_ready'",
    "order by tenant_code"
  ].join(" ")).split("\n").filter(Boolean);
  if(tenants.length===0)throw Error("No isolated-ready schools exist; refusing teacher feature release");
  const known=new Set();
  for(const row of tenants){
    const pieces=row.split("|");
    if(pieces.length!==2)throw Error("Invalid production school registry response");
    const [code,database]=pieces;
    if(!CODE_RE.test(code)||!TENANT_RE.test(database)||
       database==="edusentia_tenant_template"||known.has(database))
      throw Error("Unexpected or duplicate school database in production registry");
    known.add(database);
    const tenant=new URL(master);tenant.pathname="/"+database;
    if(run(tenant,"select (current_database()='"+database+"' and current_user='edusentia_runtime')::int")!=="1")
      throw Error("School database identity check failed");
    // The SQL verifier is designed to fail on missing 0089-0091,
    // RLS-disabled tables, direct table grants or missing Worker RPC grants.
    run(tenant,sqlFile,true);
  }
  return {checked:known.size,host:master.hostname,approved:true};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  const result=verifyProductionReadiness({
    bootstrapUrl:process.env.NEON_PRODUCTION_MASTER_URL||process.env.BOOTSTRAP_DATABASE_URL
  });
  console.log("Production Teacher Library read-only release gate passed for "+
    result.checked+" school databases");
}
