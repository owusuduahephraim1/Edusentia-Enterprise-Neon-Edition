// Read-only fail-closed pre/postflight for a synthetic QA tenant template.
// Credentials never appear in CLI args or logs.
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";

export const QA_HOST="ep-dark-band-bebb71rp.c-9.us-east-2.aws.neon.tech";
export const QA_PROJECT="damp-bird-25634962";
export const QA_BRANCH="br-cool-sun-be6i7z3v";
export const QA_MASTER_DB="edusentia";
export const QA_TEMPLATE_DB="edusentia_tenant_template";
export const QA_OWNER="edusentia_owner";

export function verifyQaOwnerUrl(secretUrl){
  if(typeof secretUrl!=="string"||!secretUrl.trim())
    throw new Error("Missing QA owner connection. Supply BOOTSTRAP_DATABASE_URL privately.");
  let u;
  try{u=new URL(secretUrl.trim());}
  catch{throw new Error("Invalid QA owner database URL.");}
  const user=decodeURIComponent(u.username||"");
  if(!["postgres:","postgresql:"].includes(u.protocol)||
     u.hostname!==QA_HOST||user!==QA_OWNER||!u.password||
     u.pathname!=="/"+QA_MASTER_DB||(u.port&&u.port!=="5432")||
     !["require","verify-full"].includes(u.searchParams.get("sslmode")||""))
    throw new Error("Rejected: expected direct QA-only Neon master host, owner login, edusentia database and required TLS.");
  if(u.hostname.includes("-pooler.")||u.hash)
    throw new Error("Pooled or ambiguous QA owner URL is not approved.");
  return {hostname:u.hostname,username:user,password:decodeURIComponent(u.password),
    database:QA_MASTER_DB,sslmode:u.searchParams.get("sslmode")};
}

const INVENTORY_SQL=[
  "select json_build_object(",
  " 'db',current_database(),",
  " 'session_role',session_user,",
  " 'active_role',current_user,",
  " 'owner_can_create_db',(select rolcreatedb from pg_roles where rolname=session_user),",
  " 'master_schema',(select schema_version from app.release_identity",
  "    where edition='Edusentia Enterprise Neon Edition' limit 1),",
  " 'nipe_rows',(select count(*) from platform.tenant_control where tenant_code='NIS-000001'),",
  " 'qa_synthetic_db',(select count(*) from pg_database where datname='edusentia_qa_000001'),",
  " 'provisioner_login_ok',(select rolcanlogin and rolcreatedb and not rolsuper",
  "    and not rolcreaterole and not rolbypassrls from pg_roles",
  "    where rolname='edusentia_provisioner_login'),",
  " 'template_name',(select datname from pg_database where datname='edusentia_tenant_template'),",
  " 'template_owner',(select pg_get_userbyid(datdba) from pg_database",
  "    where datname='edusentia_tenant_template'),",
  " 'template_connections',(select datallowconn from pg_database",
  "    where datname='edusentia_tenant_template')",
  ")::text;"
].join("\n");

export function certifyQaInventory(inventory,{after=false}={}){
  if(!inventory||inventory.db!==QA_MASTER_DB||
     inventory.session_role!==QA_OWNER||inventory.active_role!==QA_OWNER||
     inventory.owner_can_create_db!==true||inventory.master_schema!=="0025"||
     Number(inventory.nipe_rows)!==0||Number(inventory.qa_synthetic_db)!==1||
     inventory.provisioner_login_ok!==true)
    throw new Error("QA database, owner, master schema, synthetic control, or provisioner-role gate failed.");
  if(after){
    if(inventory.template_name!==QA_TEMPLATE_DB||
       inventory.template_owner!=="edusentia_provisioner"||
       inventory.template_connections!==false)
      throw new Error("Template has not been certified as provisioner-owned and locked.");
  }else if(inventory.template_name!==null){
    throw new Error("Template already exists. Inspect its release state; do not overwrite or reinstall automatically.");
  }
  return {status:after?"QA_TEMPLATE_LOCKED":"QA_INSTALL_PREREQUISITES_PASSED",
    project:QA_PROJECT,branch:QA_BRANCH,host:QA_HOST,
    owner:QA_OWNER,template:QA_TEMPLATE_DB,stage:after?"post-install":"pre-install",
    note:after
      ?"Catalogue ownership and connection lock passed; installer release/RPC checks must separately pass before any provisioning."
      :"Read-only checks passed. No template has been created. Installation requires separate explicit QA-only authorization."};
}

export function readQaInventory(connection){
  const env={...process.env,
    PGHOST:connection.hostname,PGUSER:connection.username,
    PGPASSWORD:connection.password,PGDATABASE:connection.database,
    PGSSLMODE:connection.sslmode,
    PGAPPNAME:"edusentia-qa-template-preflight"};
  // The secret is passed only via the child process environment.
  const p=spawnSync("psql",["-X","-q","-A","-t","-v","ON_ERROR_STOP=1","-c",INVENTORY_SQL],
    {env,encoding:"utf8",maxBuffer:1024*1024,timeout:15000});
  if(p.error||p.status!==0||!p.stdout?.trim())
    throw new Error("QA PostgreSQL read-only preflight failed. Check connection, psql installation and privileges locally; never share secrets.");
  try{return JSON.parse(p.stdout.trim());}
  catch{throw new Error("QA PostgreSQL preflight produced unexpected data; no changes made.");}
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  try{
    const mode=process.argv[2];
    if(!["--pre","--post"].includes(mode))throw new Error("Pass exactly --pre or --post.");
    if(process.env.EDUSENTIA_QA_PROJECT!==QA_PROJECT||
       process.env.EDUSENTIA_QA_BRANCH!==QA_BRANCH)
      throw new Error("Explicit expected QA project and branch identifiers are required.");
    const connection=verifyQaOwnerUrl(process.env.BOOTSTRAP_DATABASE_URL);
    const result=certifyQaInventory(readQaInventory(connection),{after:mode==="--post"});
    process.stdout.write(JSON.stringify(result,null,2)+"\n");
  }catch(e){
    process.stderr.write("QA template gate: "+String(e?.message||"Blocked")+"\n");
    process.exitCode=1;
  }
}