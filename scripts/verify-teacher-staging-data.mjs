// Staging data guard: refuse to put a copied production tenant behind a public Worker.
// This does not mutate Neon and never returns personal records or database passwords.
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";

// Only synthetic QA school databases can ever be attached to public staging.
const validTenant=/^edusentia_qa_[0-9]{6}$/;
export const guardChecks=[
  "unexpected_databases","nonqa_tenants","prior_registrations",
  "nonsynthetic_login_directory","pupil_records","legacy_pupil_records",
  "nonsynthetic_auth_users","nonsynthetic_profiles"
];
export function assertSyntheticStaging(metrics){
  for(const name of guardChecks){
    const n=Number(metrics?.[name]);
    if(!Number.isSafeInteger(n)||n<0)throw Error("Staging data guard cannot verify "+name);
    if(n!==0)throw Error("Staging database contains copied or non-synthetic records: "+name+
      " ("+n+"). Refusing public Cloudflare staging deployment.");
  }
  return true;
}
function query(url,statement){
  const result=execFileSync("psql",[url,"-XAt","-v","ON_ERROR_STOP=1","-c",statement],{
    encoding:"utf8",timeout:15000,stdio:["ignore","pipe","pipe"]
  }).trim();
  if(!/^\d+$/.test(result))throw Error("Unexpected staging data verification response");
  return Number(result);
}
export function verifyStagingData({adminUrl,tenantDatabase,run=query}){
  if(!adminUrl||!validTenant.test(tenantDatabase||""))
    throw Error("Approved staging admin URL and tenant name required");
  const name=tenantDatabase;
  const tenantUrl=new URL(adminUrl);tenantUrl.pathname="/"+name;
  const master=[
    ["unexpected_databases",`select count(*) from pg_database where datname ~ '^edusentia_' and datname not in ('edusentia_tenant_template','${name}')`],
    ["nonqa_tenants",`select count(*) from platform.tenant_control where coalesce(tenant_code,'') !~ '^QA_[A-Z0-9_-]+$'`],
    ["prior_registrations","select count(*) from platform.school_registrations"],
    ["nonsynthetic_login_directory",`select count(*) from platform.login_directory where lower(coalesce(email_normalized,'')) !~ '@example\\.(test|invalid)$'`]
  ];
  const tenant=[
    ["pupil_records","select count(*) from public.students"],
    ["legacy_pupil_records","select count(*) from app.students"],
    ["nonsynthetic_auth_users",`select count(*) from authn.users where lower(coalesce(email,'')) !~ '@example\\.(test|invalid)$'`],
    ["nonsynthetic_profiles",`select count(*) from public.profiles where coalesce(full_name,'') !~ '^QA '`]
  ];
  const results={};
  for(const [key,sql] of master)results[key]=run(adminUrl,sql);
  for(const [key,sql] of tenant)results[key]=run(tenantUrl.toString(),sql);
  assertSyntheticStaging(results);
  return {safe:true,checks:guardChecks.length};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  const result=verifyStagingData({
    adminUrl:process.env.TEACHER_STAGING_ADMIN_NEON_URL,
    tenantDatabase:process.env.TEACHER_STAGING_TENANT
  });
  process.stdout.write("Synthetic-only staging data checks passed: "+result.checks+"\n");
}
