// Read-only, synthetic-only identity and paid-licence prerequisite check.
// Never log a Neon URL, password, tenant record, MFA seed, or session token.
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";

const HOST="ep-dark-band-bebb71rp.c-9.us-east-2.aws.neon.tech";
const TENANT_DB="edusentia_qa_000001";
const ADMIN_ID="10000000-0000-4000-8000-000000000011";
export const MASTER_SQL=`
select
 (select count(*) from platform.tenant_control where tenant_code='QA_EDUSENTIA_BILLING'
    and status='active' and database_state='isolated_ready'
    and license_status='pending_activation' and requires_paid_activation=true),
 (select count(*) from platform.login_directory where email_normalized='qa.admin@example.test'
    and tenant_code='QA_EDUSENTIA_BILLING' and database_name='edusentia_qa_000001' and active),
 (select count(*) from platform.login_directory where email_normalized<>'qa.admin@example.test'),
 ((select count(*) from platform.billing_orders
   where tenant_id<>'10000000-0000-4000-8000-000000000001'::uuid
     or status not in ('initiating','pending_payment','failed')
     or verified_at is not null or authorization_id is not null
     or plan_code<>'starter' or period_type<>'academic_term'
     or currency<>'GHS' or amount_minor<>100)
   + (case when (select count(*) from platform.billing_orders)>6 then 1 else 0 end))`.replaceAll("\n"," ").replace(/^select /,"select ").replace(/\s*,\s*\(/g,",(").replace(/\s*$/,"");
export const TENANT_SQL=`
select
 (select count(*) from authn.users where id='${ADMIN_ID}'::uuid and email='qa.admin@example.test'),
 (select count(*) from authn.users),
 (select count(*) from app.tenant_memberships where user_id='${ADMIN_ID}'::uuid
    and role='system_admin' and mfa_required=true and status='active'),
 (select count(*) from public.profiles where id='${ADMIN_ID}'::uuid
    and role='system_admin' and mfa_required=true and active=true),
 (select count(*) from public.teachers),
 (select count(*) from app.students),
 (select count(*) from public.students),
 (select count(*) from public.classes where name='Basic 5' and active=true),
 (select count(*) from public.subjects where code='COMPUTING' and active=true)`.replaceAll("\n"," ").replace(/\s*,\s*\(/g,",(").replace(/\s*$/,"");

function query(url,sql){
  try{
    // PostgreSQL select list comes back as pipe-delimited columns with -F.
    return execFileSync("psql",[url,"-XqAt","-F","|","-v","ON_ERROR_STOP=1","-c",sql],{
      encoding:"utf8",stdio:["ignore","pipe","pipe"],timeout:18000
    }).trim();
  }catch{throw Error("Isolated QA identity read-only query failed");}
}
function expectedConnection(raw){
  let u;
  try{u=new URL(raw);}catch{throw Error("Missing or invalid protected QA auditor URL");}
  if(!["postgres:","postgresql:"].includes(u.protocol)||
     u.hostname!==HOST||u.username!=="edusentia_qa_auditor"||
     u.pathname!=="/edusentia"||!u.password||u.hostname.includes("-pooler.")||
     !["require","verify-full"].includes(u.searchParams.get("sslmode")))
    throw Error("Refusing to inspect identity state outside the exact read-only synthetic QA auditor");
  return u;
}
export function assertAdminStagingState(master,tenant){
  const parse=(s,n)=>{
    const values=String(s||"").split("|");
    if(values.length!==n||values.some(x=>!/^\d+$/.test(x)))
      throw Error("Synthetic-only database counts were missing or malformed");
    return values.map(Number);
  };
  const m=parse(master,4),t=parse(tenant,9);
  if(m.some((v,i)=>v!==[1,1,0,0][i]))
    throw Error("QA control plane has unexpected login, paid/mismatched order, or licence state");
  if(t.some((v,i)=>v!==[1,1,1,1,0,0,0,1,1][i]))
    throw Error("QA tenant must contain only the MFA-required Administrator and reference class/subject");
  return {ok:true,adminCount:1,teacherCount:0,pupilCount:0,unexpectedOrderCount:0,licence:"pending_activation"};
}
export function checkQaAdminStaging({auditorUrl,run=query}){
  const u=expectedConnection(auditorUrl);
  const master=run(u.toString(),MASTER_SQL);
  u.pathname="/"+TENANT_DB;
  const tenant=run(u.toString(),TENANT_SQL);
  return assertAdminStagingState(master,tenant);
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  checkQaAdminStaging({auditorUrl:process.env.TEACHER_STAGING_ADMIN_NEON_URL});
  console.log("PASS: isolated QA administrator-only staging, mandatory MFA, no Teacher/pupils or paid/mismatched orders; checkout attempts may remain initiating.");
}
