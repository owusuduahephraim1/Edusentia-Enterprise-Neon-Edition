// The existing production Worker DATABASE_URL is a privileged compatibility
// credential. Until all school workflows pass isolated-tenant parity under a
// restricted login, only the master-only renewal endpoints use this second
// connection. No fallback to the privileged credential is permitted.
import { neon } from "@neondatabase/serverless";
import type { Env } from "./types";
import type { Sql } from "./db";

function unavailable():never{
  throw Object.assign(new Error("Restricted renewal database identity is not configured or verified"),{
    code:"renewal_database_identity_unavailable",status:503
  });
}
function normalizedHost(value:string){
  return value.toLowerCase().replace("-pooler.",".");
}
export function validatedRenewalDatabaseUrl(restrictedRaw:unknown,primaryRaw:unknown):string{
  if(typeof restrictedRaw!=="string"||!restrictedRaw.trim()||
     typeof primaryRaw!=="string"||!primaryRaw.trim())return unavailable();
  let restricted:URL,primary:URL;
  try{
    restricted=new URL(restrictedRaw);
    primary=new URL(primaryRaw);
  }catch{return unavailable();}
  if(!["postgresql:","postgres:"].includes(restricted.protocol)||
     !["postgresql:","postgres:"].includes(primary.protocol)||
     restricted.username!=="edusentia_worker_login"||
     !restricted.password||
     restricted.pathname!=="/edusentia"||
     primary.pathname!=="/edusentia"||
     normalizedHost(restricted.hostname)!==normalizedHost(primary.hostname)||
     !restricted.hostname.endsWith(".neon.tech")||
     !["require","verify-full"].includes(restricted.searchParams.get("sslmode")||"")
  )return unavailable();
  return restrictedRaw;
}
export async function restrictedRenewalDb(env:Env):Promise<Sql>{
  const url=validatedRenewalDatabaseUrl(env.LICENSE_RENEWAL_DATABASE_URL,env.DATABASE_URL);
  const sql=neon(url);
  // Check actual authenticated role, not only the username in a URL. Do not
  // log connection strings or user-provided secrets on failure.
  const rows=await sql`select
    current_user as role,current_database() as db,
    (select not rolbypassrls and not rolcreaterole and not rolcreatedb
      from pg_roles where rolname=current_user) as restricted_role,
    has_table_privilege(current_user,'platform.license_renewal_proposals','SELECT') as can_read,
    not has_table_privilege(current_user,'platform.license_renewal_proposals','INSERT,UPDATE,DELETE,TRUNCATE') as no_direct_write,
    (select count(*)::integer from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='platform' and p.proname in(
       'save_license_renewal_proposal','approve_license_renewal_proposal',
       'cancel_license_renewal_proposal','issue_approved_license_renewal'
      ) and has_function_privilege(current_user,p.oid,'EXECUTE')) as allowed_rpcs`;
  const row=rows[0] as any;
  if(row?.role!=="edusentia_worker_login"||row?.db!=="edusentia"||
     row?.restricted_role!==true||row?.can_read!==true||row?.no_direct_write!==true||
     Number(row?.allowed_rpcs)!==4)return unavailable();
  return sql;
}
