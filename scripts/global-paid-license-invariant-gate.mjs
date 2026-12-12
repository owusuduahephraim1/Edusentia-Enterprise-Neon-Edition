// General, owner-protected, production master ONLY paid licence repair.
// No passwords/URLs/customer rows are printed. No email, school or payment write.
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import fs from "node:fs";

export const REPO="owusuduahephraim1/Edusentia-Enterprise-Neon-Edition";
export const OWNER="owusuduahephraim1";
export const HOST="ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech";
export const BRANCH="br-billowing-sun-b5jctvmk";
export const CHECK="CHECK_GLOBAL_PAID_LICENSE_READINESS";
export const APPLY="APPLY_GLOBAL_PAID_LICENSE_INVARIANT";
export const PHRASE="I_APPROVE_PRODUCTION_GLOBAL_PAID_LICENSE_REPAIR";
export const FILE="database/migrations/0025p_paid_license_provisioning_invariant.sql";

function refuse(code){throw Error(code);}
export function ownerScope(env=process.env){
  if(env.GITHUB_REPOSITORY!==REPO||env.GITHUB_ACTOR!==OWNER||
     env.GITHUB_REF!=="refs/heads/main"||
     env.GITHUB_EVENT_NAME!=="workflow_dispatch")
    refuse("GLOBAL_PAID_OWNER_MAIN_REQUIRED");
  if(![CHECK,APPLY].includes(env.PAID_LICENSE_ACTION))
    refuse("GLOBAL_PAID_ACTION_INVALID");
  if(env.PAID_LICENSE_ACTION===APPLY&&env.PAID_LICENSE_CONFIRMATION!==PHRASE)
    refuse("GLOBAL_PAID_EXPLICIT_APPROVAL_REQUIRED");
  return true;
}
export function ownerConnection(env=process.env){
  const raw=String(env.OWNER_DATABASE_URL||"");
  if(!raw.trim())refuse("GLOBAL_PAID_OWNER_SECRET_MISSING");
  let u;
  try{u=new URL(raw);}catch{refuse("GLOBAL_PAID_OWNER_SECRET_INVALID");}
  if(!["postgres:","postgresql:"].includes(u.protocol)||u.username!=="edusentia_owner"||
     !u.password||u.hostname!==HOST||u.pathname!=="/edusentia"||
     u.hostname.includes("-pooler")||
     !["require","verify-full"].includes(u.searchParams.get("sslmode")||""))
    refuse("GLOBAL_PAID_OWNER_SECRET_NOT_DIRECT_PRODUCTION");
  return {
    ...env,
    PGHOST:HOST,PGPORT:u.port||"5432",PGDATABASE:"edusentia",
    PGUSER:"edusentia_owner",PGPASSWORD:decodeURIComponent(u.password),
    PGSSLMODE:u.searchParams.get("sslmode")
  };
}
export const PAID_PROOF=[
 "exists(select 1 from platform.billing_orders bo",
 "join platform.plan_authorizations pa on pa.id=bo.authorization_id",
 "where bo.tenant_id=tc.tenant_id and bo.status='active'",
 "and pa.tenant_id=tc.tenant_id and pa.status='used'",
 "and pa.to_plan_code=tc.plan_code",
 "and pa.license_starts_at=tc.license_started_at",
 "and pa.license_expires_at=tc.license_expires_at",
 "and bo.plan_code=tc.plan_code and bo.period_type=tc.license_period_type)"
].join(" ");
const functionIdentity="'platform.mark_isolated_tenant_ready(uuid,uuid,text,text,text)'::regprocedure";
export const SNAPSHOT_SQL=[
 "select jsonb_build_object(",
 " 'identity',current_database()='edusentia' and current_user='edusentia_owner'",
 " and current_setting('neon.branch_id',true)='"+BRANCH+"',",
 " 'prerequisites',(select count(*)=3 from app.schema_migrations",
 " where version in ('0021_isolated_tenant_handoffs',",
 " '0025g_platform_subscription_billing','0025h_registration_contact_email')),",
 " 'migration_installed',(select exists(select 1 from app.schema_migrations",
 " where version='0025p_paid_license_provisioning_invariant')),",
 " 'function_fixed',(select position('v_next_license_status' in pg_get_functiondef("+functionIdentity+"))>0),",
 " 'tenant_count',(select count(*) from platform.tenant_control),",
 " 'registration_count',(select count(*) from platform.school_registrations),",
 " 'provisioning_count',(select count(*) from platform.provisioning_jobs),",
 " 'unpaid_active',(select count(*) from platform.tenant_control tc",
 " where tc.requires_paid_activation and tc.license_status='active'",
 " and not "+PAID_PROOF+"),",
 " 'mismatched_master_licences',(select count(*) from app.tenant_licenses l",
 " join platform.tenant_control tc on tc.tenant_id=l.tenant_id",
 " where tc.requires_paid_activation and tc.license_status='pending_activation' and l.status='active'),",
 " 'legacy_digest',(select md5(coalesce(string_agg(md5(to_jsonb(tc)::text),'|'",
 " order by tc.tenant_id::text),'')) from platform.tenant_control tc",
 " where not tc.requires_paid_activation),",
 " 'verified_paid_digest',(select md5(coalesce(string_agg(md5(to_jsonb(tc)::text),'|'",
 " order by tc.tenant_id::text),'')) from platform.tenant_control tc",
 " where tc.requires_paid_activation and "+PAID_PROOF+"),",
 " 'nipe_digest',(select md5(to_jsonb(tc)::text) from platform.tenant_control tc",
 " where tc.tenant_code='NIS-000001' and not tc.requires_paid_activation",
 " and tc.status='active' and tc.database_state='isolated_ready'),",
 " 'billing_count',(select count(*) from platform.billing_orders),",
 " 'authorizations_count',(select count(*) from platform.plan_authorizations),",
 " 'events_count',(select count(*) from platform.billing_events)",
 ")::text"
].join("\n");
export function runPsql(args,env=process.env,runner=spawnSync){
  const r=runner("psql",["-X","-q","-A","-t","-v","ON_ERROR_STOP=1",...args],{
    env,encoding:"utf8",timeout:90000,maxBuffer:1024*1024,
    stdio:["ignore","pipe","pipe"]
  });
  if(r?.error||r?.status!==0)refuse("GLOBAL_PAID_DATABASE_QUERY_FAILED");
  return String(r.stdout||"").trim();
}
export function snapshot(env,exec=runPsql){
  let result;
  try{result=JSON.parse(exec(["-c",SNAPSHOT_SQL],env));}
  catch{refuse("GLOBAL_PAID_DATABASE_ATTESTATION_UNREADABLE");}
  if(!result||result.identity!==true||result.prerequisites!==true||
     !Number.isFinite(Number(result.tenant_count))||
     !result.nipe_digest)
    refuse("GLOBAL_PAID_PRODUCTION_SCOPE_UNEXPECTED");
  return result;
}
export function compareSnapshots(before,after){
  for(const key of ["tenant_count","registration_count","provisioning_count",
     "legacy_digest","verified_paid_digest","nipe_digest",
     "billing_count","authorizations_count","events_count"]){
    if(String(before[key])!==String(after[key]))
      refuse("GLOBAL_PAID_PRESERVED_RECORD_CHANGED_"+key.toUpperCase());
  }
  if(after.migration_installed!==true||after.function_fixed!==true||
    Number(after.unpaid_active)!==0||Number(after.mismatched_master_licences)!==0)
    refuse("GLOBAL_PAID_INVARIANT_NOT_APPLIED");
  return {ok:true,verifiedPaidUnchanged:true,legacyUnchanged:true,
    transactionsUnchanged:true,allUnverifiedPaidNowPending:true};
}
export function runGate(env=process.env,{exec=runPsql}={}){
  ownerScope(env);
  const secure=ownerConnection(env);
  const before=snapshot(secure,exec);
  if(env.PAID_LICENSE_ACTION===CHECK){
    const label=before.migration_installed&&before.function_fixed&&
      Number(before.unpaid_active)===0&&Number(before.mismatched_master_licences)===0
      ?"GLOBAL_PAID_ALREADY_READY":"GLOBAL_PAID_INSTALL_REQUIRED";
    console.log(label);
    console.log("Production scope validated; "+String(before.tenant_count)+
      " tenants inspected; "+String(before.unpaid_active)+" unjustified active paid licences.");
    return {ok:true,result:label,unpaidActive:Number(before.unpaid_active)};
  }
  if(before.migration_installed){
    const result=compareSnapshots(before,before);
    console.log("GLOBAL_PAID_ALREADY_READY");
    return {...result,result:"GLOBAL_PAID_ALREADY_READY"};
  }
  if(!fs.existsSync(FILE))refuse("GLOBAL_PAID_REVIEWED_SQL_MISSING");
  const sql=fs.readFileSync(FILE,"utf8");
  if(!/^BEGIN;\s*[\s\S]*COMMIT;\s*$/im.test(sql.replace(/^--[^\n]*\n/gm,""))||
     /DROP\s+(TABLE|DATABASE)|TRUNCATE|CREATE\s+DATABASE/i.test(sql))
    refuse("GLOBAL_PAID_UNSAFE_MIGRATION_SOURCE");
  exec(["-f",FILE],secure);
  const after=snapshot(secure,exec);
  const result=compareSnapshots(before,after);
  console.log("GLOBAL_PAID_INVARIANT_READY");
  console.log("All currently unverified paid-gated tenants are pending; future provisioning guarded. Legacy Nipe and verified paid tenants unchanged. Financial records unchanged.");
  return {...result,result:"GLOBAL_PAID_INVARIANT_READY"};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  try{runGate();}
  catch(e){console.error(String(e?.message||"GLOBAL_PAID_GATE_FAILED").slice(0,100));process.exitCode=1;}
}
