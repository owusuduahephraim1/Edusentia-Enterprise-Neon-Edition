/**
 * Real full PostgreSQL dump/restore for ONE registered Edusentia school.
 * Production SQL is read-only. Restores ONLY into a local, private-socket,
 * fresh PostgreSQL 17 instance on an ephemeral recovery runner.
 * Never accepts a target URL and never writes to any production Neon branch.
 */
import {spawn} from "node:child_process";
import {resolve,isAbsolute,join,dirname,relative,sep} from "node:path";
import {existsSync} from "node:fs";
import {mkdir} from "node:fs/promises";
import {
 sealFullPgStream,authenticateFullPgArchive,unsealVerifiedFullPgToWritable
} from "./tenant-full-pg-archive-envelope.mjs";
import {
 assertActiveTenantRegistryBinding,validateProtectedObjectInventory
} from "./tenant-recovery-scope.mjs";

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IDENT=/^[a-z][a-z0-9_]{0,62}$/;
const tableSql="SELECT n.nspname||'.'||c.relname FROM pg_class c "+
 "JOIN pg_namespace n ON n.oid=c.relnamespace "+
 "WHERE c.relkind IN ('r','p') AND n.nspname NOT IN ('pg_catalog','information_schema') "+
 "AND n.nspname NOT LIKE 'pg_%' ORDER BY 1";
const limit=8*1024*1024;
export class TenantPhysicalPostgresRefusal extends Error{
 constructor(code){super(code);this.name="TenantPhysicalPostgresRefusal";this.code=code;}
}
const refuse=code=>{throw new TenantPhysicalPostgresRefusal(code);};
const minimalEnv=()=>({PATH:process.env.PATH,HOME:process.env.HOME,
 TMP:process.env.TMP,TEMP:process.env.TEMP,LANG:"C"});
function connection(url,{database,host}={}){
 let u;
 try{u=new URL(url);}catch{refuse("RECOVERY_PG_SOURCE_URL_INVALID");}
 if(!["postgres:","postgresql:"].includes(u.protocol)||
    !u.password||!IDENT.test(decodeURIComponent(u.username))||
    u.hostname!==host||decodeURIComponent(u.pathname)!=="/"+database||
    (u.port&&u.port!=="5432")||u.searchParams.get("sslmode")!=="require"||
    [...u.searchParams.keys()].some(k=>!["sslmode","channel_binding"].includes(k))||
    (u.searchParams.has("channel_binding")&&
     u.searchParams.get("channel_binding")!=="require")||u.hash)
   refuse("RECOVERY_PG_SOURCE_CONNECTION_NOT_PINNED");
 return {PGHOST:u.hostname,PGPORT:"5432",
  PGUSER:decodeURIComponent(u.username),PGDATABASE:database,
  PGPASSWORD:decodeURIComponent(u.password),PGSSLMODE:"require",
  PGCLIENTENCODING:"UTF8",PGOPTIONS:"-c default_transaction_read_only=on",
  ...(u.searchParams.get("channel_binding")==="require"?{PGCHANNELBINDING:"require"}:{})};
}
export function verifyTenantPostgresTargets({env,registered,requested}={}){
 const tenant=assertActiveTenantRegistryBinding(registered,requested);
 const run=env?.EDUSENTIA_RECOVERY_RUN_ID;
 if(!UUID.test(run||"")||env.EDUSENTIA_RECOVERY_OWNER_APPROVAL!=="REAL-TENANT-ISOLATED-POSTGRES-ONLY")
  refuse("RECOVERY_PG_EXPLICIT_ISOLATION_APPROVAL_REQUIRED");
 const host=env.EDUSENTIA_RECOVERY_PRODUCTION_HOST;
 if(typeof host!=="string"||!/^ep-[a-z0-9-]+\.[a-z0-9.-]+\.neon\.tech$/.test(host))
  refuse("RECOVERY_PG_PINNED_NEON_SOURCE_HOST_REQUIRED");
 const primary=connection(env.EDUSENTIA_RECOVERY_PLATFORM_URL,{database:"edusentia",host});
 const u=new URL(env.EDUSENTIA_RECOVERY_PLATFORM_URL);
 u.pathname="/"+tenant.databaseName;
 const source=connection(u.toString(),{database:tenant.databaseName,host});
 const socket=env.EDUSENTIA_RECOVERY_LOCAL_PG_SOCKET,output=env.EDUSENTIA_RECOVERY_PRIVATE_DIR;
 if(typeof socket!=="string"||!isAbsolute(socket)||/[\r\n\0]/.test(socket)||
    typeof output!=="string"||!isAbsolute(output)||/[\r\n\0]/.test(output)||
    output==="/"||socket==="/"||!resolve(socket).startsWith(resolve(output)+sep))
  refuse("RECOVERY_PG_PRIVATE_LOCAL_TARGET_REQUIRED");
 const targetDatabase="tenant_recovery_"+run.replace(/-/g,"").slice(0,28);
 const target={PGHOST:resolve(socket),PGPORT:"5432",PGUSER:"recovery_local",
  PGDATABASE:targetDatabase,PGCLIENTENCODING:"UTF8",PGSSLMODE:"disable"};
 return {tenant,source,primary,target,outputDir:resolve(output),runId:run,
  encryptedFile:join(resolve(output),"school-"+run+".edpg")};
}
function processText(exe,args,env,{spawnProcess=spawn,maxBytes=limit}={}){
 return new Promise((ok,bad)=>{
  let output="",tooLarge=false,settled=false;
  const child=spawnProcess(exe,args,{
   env:{...minimalEnv(),...env},stdio:["ignore","pipe","pipe"],windowsHide:true});
  const fail=()=>{if(!settled){settled=true;bad(new TenantPhysicalPostgresRefusal("RECOVERY_PG_READ_ONLY_QUERY_FAILED"));}};
  child.on("error",fail);
  child.stdout.on("data",chunk=>{
   output+=chunk.toString("utf8");
   if(Buffer.byteLength(output)>maxBytes){tooLarge=true;child.kill();}
  });
  child.stderr?.resume();
  child.on("close",code=>{
   if(code!==0||tooLarge)return fail();
   if(!settled){settled=true;ok(output.trim());}
  });
 });
}
function parseInventory(lines){
 const rows=lines?lines.split("\n").map(x=>x.trim()):[];
 if(rows.length<1||rows.length>20000||rows.some(x=>!/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/.test(x))||
   new Set(rows).size!==rows.length)
  refuse("RECOVERY_PG_TABLE_INVENTORY_INVALID");
 return rows;
}
const psql=(sql,pgEnv,run=processText)=>run("psql",
 ["-X","-A","-t","--no-password","-v","ON_ERROR_STOP=1","-c",sql],pgEnv);
export async function readTrustedTenantRegistry({env,requested,run=processText}={}){
 if(!requested||!UUID.test(requested.tenantId||""))
  refuse("RECOVERY_TENANT_ID_INVALID");
 const host=env?.EDUSENTIA_RECOVERY_PRODUCTION_HOST;
 const master=connection(env?.EDUSENTIA_RECOVERY_PLATFORM_URL,{database:"edusentia",host});
 const sql="SELECT tenant_id::text||'|'||tenant_code||'|'||database_name||'|'||status||'|'||database_state "+
   "FROM platform.tenant_control WHERE tenant_id='"+requested.tenantId+"'::uuid";
 const lines=await psql(sql,master,run);
 const entries=lines.split("\n");
 if(entries.length!==1||entries[0].split("|").length!==5)
  refuse("RECOVERY_PLATFORM_TENANT_NOT_UNIQUELY_REGISTERED");
 const [tenant_id,tenant_code,database_name,status,database_state]=entries[0].split("|");
 const registered={tenant_id,tenant_code,database_name,status,database_state};
 assertActiveTenantRegistryBinding(registered,requested);
 return registered;
}
function parseToc(toc,sourceDb,expected){
 if(typeof toc!=="string"||toc.length>limit)
  refuse("RECOVERY_PG_ENCRYPTED_ARCHIVE_TOC_INVALID");
 const db=toc.match(/^;\s*dbname:\s*(\S+)/mi)?.[1],format=toc.match(/^;\s*Format:\s*(\S+)/mi)?.[1];
 if(db!==sourceDb||format!=="CUSTOM")
  refuse("RECOVERY_PG_SOURCE_ARCHIVE_IDENTITY_MISMATCH");
 const tables=[];
 for(const line of toc.split(/\r?\n/)){
  const match=line.match(/^\d+;\s+\d+\s+\d+\s+TABLE\s+(?!DATA\b|ATTACH\b)(\S+)\s+(\S+)(?:\s|$)/);
  if(match)tables.push(match[1]+"."+match[2]);
 }
 if(tables.length!==expected.length||new Set(tables).size!==tables.length||
    tables.some(x=>!expected.includes(x)))
  refuse("RECOVERY_PG_ARCHIVE_TABLE_INVENTORY_MISMATCH");
 return true;
}
function spawned(exe,args,env,spawnProcess=spawn){
 const proc=spawnProcess(exe,args,{
  env:{...minimalEnv(),...env},windowsHide:true,stdio:["pipe","pipe","pipe"]});
 let stderrByteCount=0;
 proc.stderr?.on("data",b=>{
  // Consume diagnostics, never emit connection strings or tenant records.
  stderrByteCount+=b.length;
  if(stderrByteCount>limit)proc.kill();
 });
 const completed=new Promise((ok,bad)=>{
  proc.once("error",()=>bad(new TenantPhysicalPostgresRefusal("RECOVERY_PG_CLIENT_UNAVAILABLE")));
  proc.once("close",code=>code===0?ok(true):
   bad(new TenantPhysicalPostgresRefusal("RECOVERY_PG_PROCESS_FAILED")));
 });
 completed.catch(()=>{});
 return {proc,completed};
}
export async function fullTenantPostgresRecovery({
 env=process.env,registered,requested,spawnProcess=spawn,query=processText,
 seal=sealFullPgStream,authenticate=authenticateFullPgArchive,
 unseal=unsealVerifiedFullPgToWritable
}={}){
 const scope=verifyTenantPostgresTargets({env,registered,requested});
 if(!/^[a-f0-9]{64}$/i.test(env.EDUSENTIA_RECOVERY_PG_KEY_HEX||""))
  refuse("RECOVERY_PG_ENCRYPTION_KEY_REQUIRED");
 if(existsSync(scope.encryptedFile))
  refuse("RECOVERY_PG_OUTPUT_ALREADY_EXISTS");
 await mkdir(scope.outputDir,{recursive:true,mode:0o700});
 const before=await psql("SELECT current_database()||'|'||current_user",scope.source,query);
 if(!before.startsWith(scope.tenant.databaseName+"|"))
  refuse("RECOVERY_PG_SOURCE_DB_IDENTITY_WRONG");
 const expected=parseInventory(await psql(tableSql,scope.source,query));
 const targetStatus=await psql(
  "SELECT current_database()||'|'||current_user||'|'||"+
  "(SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace "+
  "WHERE c.relkind IN ('r','p') AND n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_%')",
  scope.target,query);
 if(targetStatus!==scope.target.PGDATABASE+"|recovery_local|0")
  refuse("RECOVERY_PG_ISOLATED_TARGET_NOT_EMPTY");
 const dump=spawned("pg_dump",[
  "--format=custom","--no-owner","--no-acl","--serializable-deferrable",
  "--no-password","--lock-wait-timeout=30000","--file=-"
 ],scope.source,spawnProcess);
 const encrypted=await seal({input:dump.proc.stdout,outputPath:scope.encryptedFile,
  keyHex:env.EDUSENTIA_RECOVERY_PG_KEY_HEX,verifySourceCompleted:()=>dump.completed});
 await dump.completed;
 const proof=await authenticate({encryptedPath:scope.encryptedFile,
  keyHex:env.EDUSENTIA_RECOVERY_PG_KEY_HEX});
 if(proof?.authenticated!==true||proof.artifactSha256!==encrypted.encryptedArtifactSha256)
  refuse("RECOVERY_PG_ARCHIVE_AUTHENTICATION_FAILED");
 // pg_restore --list can exit after reading only the TOC. Drain the
 // remaining input so the envelope's complete second pass can authenticate.
 const list=spawned("sh",["-c",'pg_restore --list; result=$?; cat >/dev/null; exit "$result"'],{},spawnProcess);
 let toc="",tooLarge=false;
 list.proc.stdout.on("data",b=>{
  toc+=b.toString("utf8");
  if(Buffer.byteLength(toc)>limit){tooLarge=true;list.proc.kill();}
 });
 list.proc.stdout.resume();
 const listed=await unseal({encryptedPath:scope.encryptedFile,
  keyHex:env.EDUSENTIA_RECOVERY_PG_KEY_HEX,verified:proof,writable:list.proc.stdin});
 await list.completed;
 if(listed?.authenticatedTwice!==true||tooLarge)
  refuse("RECOVERY_PG_ARCHIVE_CATALOG_AUTHENTICATION_FAILED");
 parseToc(toc,scope.tenant.databaseName,expected);
 const restore=spawned("pg_restore",[
  "--single-transaction","--exit-on-error","--no-owner","--no-acl",
  "--no-password","--dbname="+scope.target.PGDATABASE
 ],scope.target,spawnProcess);
 const delivered=await unseal({encryptedPath:scope.encryptedFile,
  keyHex:env.EDUSENTIA_RECOVERY_PG_KEY_HEX,verified:proof,writable:restore.proc.stdin});
 await restore.completed;
 if(delivered?.authenticatedTwice!==true)
  refuse("RECOVERY_PG_SECOND_ARCHIVE_AUTHENTICATION_FAILED");
 const recovered=parseInventory(await psql(tableSql,scope.target,query));
 if(recovered.length!==expected.length||recovered.some((x,i)=>x!==expected[i]))
  refuse("RECOVERY_PG_RESTORED_SCHEMA_MISMATCH");
 // Invalidate imported credentials in disposable isolation. Never issue
 // emails or make external login attempts against the recovered school.
 await psql("BEGIN; DELETE FROM authn.login_challenges; DELETE FROM authn.sessions; COMMIT;",
  scope.target,query);
 const sessions=await psql("SELECT (SELECT count(*) FROM authn.sessions)::text||'|'||"+
  "(SELECT count(*) FROM authn.login_challenges)::text",scope.target,query);
 if(sessions!=="0|0")refuse("RECOVERY_PG_AUTH_SESSIONS_NOT_INVALIDATED");
 const code=await psql("SELECT tenant_code FROM public.school_settings LIMIT 2",
  scope.target,query);
 if(code!==scope.tenant.tenantCode)
  refuse("RECOVERY_PG_RESTORED_SCHOOL_IDENTITY_MISMATCH");
 const activeSql="SELECT object_key FROM storage.object_metadata WHERE "+
  "tenant_id='"+scope.tenant.tenantId+"'::uuid AND status='active' ORDER BY object_key";
 const keys=(await psql(activeSql,scope.target,query)).split("\n").filter(Boolean);
 const inventory=validateProtectedObjectInventory(scope.tenant.tenantId,keys);
 return {status:"ISOLATED_TENANT_POSTGRES_REAL_RESTORE_VALIDATED",
  tenant:scope.tenant,runId:scope.runId,recoveryDatabase:scope.target.PGDATABASE,
  sourceTableCount:expected.length,restoredTableCount:recovered.length,
  encryptedArchiveSha256:proof.artifactSha256,
  encryptedFile:scope.encryptedFile,
  protectedObjectKeys:inventory.objectKeys,
  sourceDatabaseReadOnly:true,restoredSessionsInvalidated:true,
  applicationAcceptancePassed:false,fullSchoolRecoveryCertified:false};
}

