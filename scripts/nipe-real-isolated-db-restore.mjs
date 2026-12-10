/**
 * Real Nipe full PostgreSQL snapshot -> verified isolated database ONLY.
 *
 * No Cloudflare R2 access, no public Worker, no Paystack, no messaging.
 * A successful database-only result is NEVER a full school restore pass.
 * This command must be run by an MFA-authorized operator on a trusted machine.
 * Connection URLs/keys must be passed privately in environment variables.
 * No encrypted source or raw student data is written to logs.
 */
import {spawn} from "node:child_process";
import {resolve,isAbsolute} from "node:path";
import {pathToFileURL} from "node:url";
import {
 authenticateFullPgArchive,unsealVerifiedFullPgToWritable
} from "./nipe-full-pg-archive-envelope.mjs";
import {inspectEncryptedNipeFullPgArchive}
 from "./nipe-full-pg-archive-toc.mjs";

const DEST=Object.freeze({
 project:"calm-grass-25059501",
 branch:"br-morning-block-b5d9nn4y",
 parent:"br-billowing-sun-b5jctvmk",
 database:"edusentia_nis_real_recovery_20261208",
 role:"nipe_isolated_restore_20261208",
 host:"ep-soft-snow-b5pdbtl4.c-7.us-east-2.aws.neon.tech",
 verifiedProtected:true
});
const APPROVAL="RESTORE-NIPE-FULL-PG-TO-ISOLATED-DB-ONLY";
export class IsolatedRestoreRefusal extends Error{
 constructor(code){super(code);this.code=code;this.name="IsolatedRestoreRefusal";}
}
const refuse=code=>{throw new IsolatedRestoreRefusal(code);};
export function verifyIsolatedTarget({
 url,projectId,branchId,protectedBranch,ownerApproval
}={}){
 if(ownerApproval!==APPROVAL)refuse("NIS_ISOLATED_DB_RESTORE_APPROVAL_REQUIRED");
 if(projectId!==DEST.project||branchId!==DEST.branch||
    protectedBranch!==true)
  refuse("NIS_ISOLATED_TARGET_PROVIDER_IDENTITY_REFUSED");
 let u;
 try{u=new URL(url);}catch{refuse("NIS_ISOLATED_CONNECTION_INVALID");}
 if(!["postgres:","postgresql:"].includes(u.protocol)||
    u.hostname!==DEST.host||(u.port&&u.port!=="5432")||
    decodeURIComponent(u.pathname)!=="/"+DEST.database||
    decodeURIComponent(u.username)!==DEST.role||
    !u.password||
    u.searchParams.get("sslmode")!=="require"||
    [...u.searchParams.keys()].some(k=>!["sslmode","channel_binding"].includes(k))||
    (u.searchParams.has("channel_binding")&&
     u.searchParams.get("channel_binding")!=="require")||
    u.hash)
  refuse("NIS_ISOLATED_CONNECTION_SCOPE_REFUSED");
 return {
  database:DEST.database,projectId:DEST.project,branchId:DEST.branch,
  env:{
   PGHOST:DEST.host,PGPORT:u.port||"5432",
   PGUSER:DEST.role,PGDATABASE:DEST.database,
   PGPASSWORD:decodeURIComponent(u.password),
   PGSSLMODE:"require",PGCLIENTENCODING:"UTF8",
   ...(u.searchParams.get("channel_binding")==="require"?
     {PGCHANNELBINDING:"require"}:{})
  }
 };
}
function executionEnvironment(pgEnv){
 return {
  PATH:process.env.PATH,Path:process.env.Path,
  SystemRoot:process.env.SystemRoot,
  HOME:process.env.HOME,USERPROFILE:process.env.USERPROFILE,
  TMP:process.env.TMP,TEMP:process.env.TEMP,
  ...pgEnv
 };
}
async function processText(exe,args,env,spawnProcess=spawn){
 const child=spawnProcess(exe,args,{
  stdio:["ignore","pipe","pipe"],windowsHide:true,env
 });
 let output="";
 child.stdout.on("data",chunk=>{
  output+=chunk.toString("utf8");
  if(output.length>2048)child.kill();
 });
 child.stderr?.resume();
 const done=await new Promise((ok,bad)=>{
  child.once("error",()=>bad(new IsolatedRestoreRefusal("NIS_POSTGRES_CLIENT_UNAVAILABLE")));
  child.once("close",code=>code===0?ok(true):
    bad(new IsolatedRestoreRefusal("NIS_POSTGRES_PREFLIGHT_QUERY_FAILED")));
 });
 if(!done)refuse("NIS_POSTGRES_PREFLIGHT_QUERY_FAILED");
 return output.trim();
}
const emptySql="SELECT current_database() || '|' || current_user || '|' ||"+
 " (SELECT COUNT(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace"+
 " WHERE c.relkind IN ('r','p') AND n.nspname NOT IN ('pg_catalog','information_schema')"+
 " AND n.nspname NOT LIKE 'pg_%')::text";
const postflightSql=[
 "SELECT",
 "(SELECT COUNT(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace",
 "WHERE c.relkind IN ('r','p') AND n.nspname IN",
 "('public','app','academics','authn','audit','documents','finance','ops','platform','services','storage'))::text",
 "|| '|' || (SELECT COUNT(*)::int FROM authn.sessions)::text",
 "|| '|' || (SELECT COUNT(*)::int FROM authn.login_challenges)::text"
].join(" ");
const invalidateSql=[
 "BEGIN;",
 "SET LOCAL statement_timeout = '30000';",
 "DELETE FROM authn.login_challenges;",
 "DELETE FROM authn.sessions;",
 "COMMIT;"
].join(" ");

export async function performIsolatedDatabaseRestore({
 env=process.env,runSql=processText,spawnProcess=spawn,
 authenticate=authenticateFullPgArchive,
 unseal=unsealVerifiedFullPgToWritable,
 inspectArchive=inspectEncryptedNipeFullPgArchive
}={}){
 const checked=verifyIsolatedTarget({
  url:env.NIS_ISOLATED_DATABASE_URL,
  projectId:env.NIS_RECOVERY_TARGET_PROJECT_ID,
  branchId:env.NIS_RECOVERY_TARGET_BRANCH_ID,
  protectedBranch:env.NIS_RECOVERY_TARGET_PROTECTED==="true",
  ownerApproval:env.NIS_REAL_DB_RESTORE_APPROVAL
 });
 if(env.NIS_RECOVERY_INVALIDATE_SESSIONS!=="YES_ISOLATED_ONLY")
  refuse("NIS_ISOLATED_SESSION_INVALIDATION_REQUIRED");
 const path=env.NIS_RECOVERY_INPUT_FILE;
 if(typeof path!=="string"||!isAbsolute(path)||!path.endsWith(".nipg"))
  refuse("NIS_ARCHIVE_PATH_REFUSED");
 if(!/^[a-f0-9]{64}$/i.test(env.NIS_FULL_PG_KEY_HEX||"")||
    !/^[a-f0-9]{64}$/i.test(env.NIS_EXPECTED_ENCRYPTED_SHA256||""))
  refuse("NIS_SOURCE_ARCHIVE_PROOF_MISSING");
 const pgEnv=executionEnvironment(checked.env);
 // The exact fresh target database is required to be empty and isolated.
 const preliminary=await runSql("psql",["-X","-At",
  "-v","ON_ERROR_STOP=1","--no-password","-c",emptySql],pgEnv);
 if(preliminary!==DEST.database+"|"+DEST.role+"|0")
  refuse("NIS_RECOVERY_DESTINATION_NOT_EMPTY_OR_WRONG_LOGIN");
 const proof=await authenticate({
  encryptedPath:path,keyHex:env.NIS_FULL_PG_KEY_HEX
 });
 if(proof.authenticated!==true||
    proof.artifactSha256.toLowerCase()!==
     env.NIS_EXPECTED_ENCRYPTED_SHA256.toLowerCase())
  refuse("NIS_FULL_ARCHIVE_SHA256_IDENTITY_MISMATCH");

 // Confirm exact Nipe SOURCE identity, all 289 TABLE definitions, eleven
 // production schemas and required PostgreSQL extensions from the archive
 // *without* a database connection. Refuse a partial or unrelated backup
 // before spawning the database-writing pg_restore process.
 const scope=await inspectArchive({
  encryptedPath:path,keyHex:env.NIS_FULL_PG_KEY_HEX,verified:proof
 });
 if(scope?.status!=="NIS_FULL_PG_ARCHIVE_CATALOG_MATCHED_READ_ONLY"||
    scope?.verifiedTables!==289||scope?.noDatabaseConnected!==true)
  refuse("NIS_FULL_ARCHIVE_CATALOG_PREFLIGHT_REFUSED");

 const restore=spawnProcess("pg_restore",[
  "--single-transaction","--exit-on-error",
  "--no-owner","--no-acl",
  "--no-password",
  "--dbname="+DEST.database
 ],{env:pgEnv,stdio:["pipe","ignore","pipe"],windowsHide:true});
 let processFailure=false;
 const completed=new Promise((ok,bad)=>{
  restore.once("error",()=>{processFailure=true;bad(new IsolatedRestoreRefusal("NIS_RESTORE_CLIENT_UNAVAILABLE"));});
  restore.once("close",code=>{
   if(!processFailure&&code===0)ok(true);
   else bad(new IsolatedRestoreRefusal("NIS_ISOLATED_PG_RESTORE_FAILED"));
  });
 });
 completed.catch(()=>{});
 restore.stderr?.resume();
 try{
  const unsealed=await unseal({
   encryptedPath:path,keyHex:env.NIS_FULL_PG_KEY_HEX,
   verified:proof,writable:restore.stdin
  });
  if(unsealed.authenticatedTwice!==true)
   refuse("NIS_RESTORE_STREAM_NOT_DOUBLE_VERIFIED");
  await completed;
 }catch{
  if(!restore.killed)restore.kill();
  refuse("NIS_ISOLATED_RESTORE_OR_AUTHENTICATION_FAILED");
 }

 // Identity tokens/challenges must not remain valid in restored isolation.
 // A failure here keeps the recovery DB quarantined and NOT certified.
 await runSql("psql",["-X","-At","-v","ON_ERROR_STOP=1",
  "--no-password","-c",invalidateSql],pgEnv);
 const post=await runSql("psql",["-X","-At",
  "-v","ON_ERROR_STOP=1","--no-password","-c",postflightSql],pgEnv);
 if(post!=="289|0|0")
  refuse("NIS_ISOLATED_DATABASE_POSTFLIGHT_INCOMPLETE");
 return {
  status:"NIS_ISOLATED_DATABASE_ONLY_RESTORED_R2_AND_APP_PENDING",
  recoveryDatabase:DEST.database,verifiedSchemaTables:289,
  restoredLiveAuthSessions:0,restoredLiveLoginChallenges:0,
  sourceEncryptedSha256:proof.artifactSha256,
  sourceArchiveAuthenticated:true,
  actualSchoolDatabaseRestored:true,
  protectedR2FilesRestored:false,
  productionApplicationTested:false,
  realFullSchoolRestoreCertified:false
 };
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{
  const r=await performIsolatedDatabaseRestore();
  process.stdout.write(JSON.stringify(r,null,2)+"\n");
 }catch(error){
  process.stderr.write((error instanceof IsolatedRestoreRefusal?error.code:
    "NIS_ISOLATED_DB_RESTORE_OPERATION_FAILED")+"\n");
  process.exitCode=1;
 }
}
