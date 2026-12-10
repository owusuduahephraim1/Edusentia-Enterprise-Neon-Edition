/**
 * Owner-executed, read-only full Nipe production PostgreSQL snapshot.
 * Creates a local AES-256-GCM NIPG01 archive OUTSIDE the repository.
 *
 * Required private environment:
 *   NIS_PRODUCTION_SOURCE_URL: direct owner connection URL
 *   NIS_FULL_PG_KEY_HEX: 64-character random hexadecimal key
 *   NIS_RECOVERY_OUTPUT_FILE: absolute path ending .nipg
 *   NIS_PRODUCTION_SOURCE_BRANCH_ID: explicitly pinned source branch
 *   NIS_READ_ONLY_SNAPSHOT_APPROVAL: explicit authorization phrase
 *
 * No production restore or Cloudflare R2 access is performed.
 */
import {spawn} from "node:child_process";
import {resolve,dirname,relative,isAbsolute,sep} from "node:path";
import {existsSync} from "node:fs";
import {fileURLToPath,pathToFileURL} from "node:url";
import {writeFile} from "node:fs/promises";
import {
 sealFullPgStream,authenticateFullPgArchive
} from "./nipe-full-pg-archive-envelope.mjs";
import {verifyNipeFullPgSourcePrivileges} from "./nipe-pg-dump-source-privilege-audit.mjs";

const SOURCE=Object.freeze({
 projectId:"calm-grass-25059501",
 branchId:"br-billowing-sun-b5jctvmk",
 host:"ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech",
 database:"edusentia_nis_000001",
 role:"nipe_backup_readonly"
});
const APPROVAL="NIPE-FULL-SNAPSHOT-READ-ONLY";
const repoRoot=resolve(dirname(fileURLToPath(import.meta.url)),"..");
export class RealSnapshotRefusal extends Error{
 constructor(code){super(code);this.code=code;this.name="RealSnapshotRefusal";}
}
const refuse=code=>{throw new RealSnapshotRefusal(code);};

export function validateProductionSource({url,branchId,approval}={}){
 if(approval!==APPROVAL)refuse("NIS_READ_ONLY_OWNER_APPROVAL_MISSING");
 if(branchId!==SOURCE.branchId)refuse("NIS_PRODUCTION_SOURCE_BRANCH_MISMATCH");
 if(typeof url!=="string"||url.length<50)refuse("NIS_SOURCE_URL_UNAVAILABLE");
 let u;
 try{u=new URL(url);}catch{refuse("NIS_SOURCE_URL_INVALID");}
 const params=[...u.searchParams.keys()];
 if(!["postgresql:","postgres:"].includes(u.protocol)||
    u.hostname!==SOURCE.host||
    (u.port&&u.port!=="5432")||
    decodeURIComponent(u.pathname)!=="/"+SOURCE.database||
    decodeURIComponent(u.username)!==SOURCE.role||
    !u.password||
    u.searchParams.get("sslmode")!=="require"||
    params.some(x=>x!=="sslmode"&&x!=="channel_binding")||
    (u.searchParams.has("channel_binding")&&
       u.searchParams.get("channel_binding")!=="require")||
    u.hash)
   refuse("NIS_SOURCE_CONNECTION_IDENTITY_REFUSED");
 // Pinned endpoint guard is not independent provider-side attestation.
 return {
  sourceIdentity:{projectId:SOURCE.projectId,branchId:SOURCE.branchId,
    database:SOURCE.database,host:SOURCE.host},
  childEnv:{
   PGHOST:SOURCE.host,
   PGPORT:u.port||"5432",
   PGDATABASE:SOURCE.database,
   PGUSER:SOURCE.role,
   PGPASSWORD:decodeURIComponent(u.password),
   PGSSLMODE:"require",
   PGCLIENTENCODING:"UTF8",
   ...(u.searchParams.get("channel_binding")==="require"?
     {PGCHANNELBINDING:"require"}:{})
  }
 };
}
export function validateOutput({file,repo=repoRoot}={}){
 if(typeof file!=="string"||!isAbsolute(file)||!file.endsWith(".nipg")||
    /[\r\n\0]/.test(file))refuse("NIS_ENCRYPTED_OUTPUT_PATH_INVALID");
 const resolved=resolve(file),r=relative(resolve(repo),resolved);
 if(resolved===resolve(repo)||
    (r!==""&&r!==".."&&!r.startsWith(".."+sep)&&!isAbsolute(r)))
   refuse("NIS_ENCRYPTED_OUTPUT_INSIDE_REPOSITORY");
 return resolved;
}
function publicInfo(result){
 return {
  mode:"read_only_full_pg_snapshot",
  archiveFormat:"NIPG01",
  sourceProjectId:SOURCE.projectId,
  sourceBranchId:SOURCE.branchId,
  sourceDatabase:SOURCE.database,
  archiveSha256:result.encryptedArtifactSha256,
  archiveBytes:result.encryptedArtifactBytes,
  plainPgDumpSha256:result.unencryptedSourceSha256,
  plainPgDumpBytes:result.unencryptedSourceBytes,
  containsR2Files:false,
  confirmedR2Consistency:false,
  productionOriginIndependentlyAttested:false,
  physicalRestorationPerformed:false,
  fullSchoolRecoveryCertified:false
 };
}
export async function exportNipeFullSnapshot({
 env=process.env,spawnProcess=spawn,seal=sealFullPgStream,
 verifySource=verifyNipeFullPgSourcePrivileges
}={}){
 const validated=validateProductionSource({
  url:env.NIS_PRODUCTION_SOURCE_URL,
  branchId:env.NIS_PRODUCTION_SOURCE_BRANCH_ID,
  approval:env.NIS_READ_ONLY_SNAPSHOT_APPROVAL
 });
 const out=validateOutput({file:env.NIS_RECOVERY_OUTPUT_FILE});
 if(!/^[0-9a-f]{64}$/i.test(env.NIS_FULL_PG_KEY_HEX||""))
  refuse("NIS_FULL_PG_ENCRYPTION_KEY_UNAVAILABLE");
 if(existsSync(out)||existsSync(out+".metadata.json"))
  refuse("NIS_ENCRYPTED_OUTPUT_ALREADY_EXISTS");
 if(!existsSync(dirname(out)))refuse("NIS_OUTPUT_DIRECTORY_MISSING");

 // Direct CLI export must also enforce the same stringent catalog gate.
 // Without this check, calling the standalone export binary could bypass
 // the all-in-one recovery workflow's privileged-source rejection.
 const privileges=await verifySource({pgEnv:validated.childEnv});
 if(privileges?.qualifiedForIsolatedPgDumpAttempt!==true||
    privileges?.sourceCatalogAudited!==true)
   refuse("NIS_FULL_PG_SOURCE_PRIVILEGE_PREFLIGHT_REFUSED");

 // No connection string or password in process arguments or public logs.
 const pgEnv={
  PATH:process.env.PATH,Path:process.env.Path,
  SystemRoot:process.env.SystemRoot,HOME:process.env.HOME,
  USERPROFILE:process.env.USERPROFILE,TMP:process.env.TMP,
  TEMP:process.env.TEMP,
  ...validated.childEnv
 };
 const child=spawnProcess("pg_dump",[
  "--format=custom","--no-owner","--no-acl",
  "--serializable-deferrable","--no-password",
  "--lock-wait-timeout=30000","--file=-"
 ],{env:pgEnv,stdio:["ignore","pipe","pipe"],windowsHide:true});
 let spawnedError=false;
 const completion=new Promise((ok,bad)=>{
  child.once("error",()=>{spawnedError=true;bad(new RealSnapshotRefusal("NIS_PG_DUMP_START_FAILED"));});
  child.once("close",(code)=>{
   if(!spawnedError&&code===0)ok(true);
   else bad(new RealSnapshotRefusal("NIS_PG_DUMP_EXIT_FAILED"));
  });
 });
 completion.catch(()=>{});
 child.stderr?.resume();
 let sealed;
 try{
  sealed=await seal({
   input:child.stdout,outputPath:out,keyHex:env.NIS_FULL_PG_KEY_HEX,
   verifySourceCompleted:()=>completion
  });
  await completion;
 }catch(error){
  if(!child.killed)child.kill();
  if(error instanceof RealSnapshotRefusal)throw error;
  refuse("NIS_ENCRYPTED_FULL_SNAPSHOT_FAILED");
 }
 const proof=await authenticateFullPgArchive({
  encryptedPath:out,keyHex:env.NIS_FULL_PG_KEY_HEX
 });
 if(proof.plaintextSha256!==sealed.unencryptedSourceSha256||
    proof.artifactSha256!==sealed.encryptedArtifactSha256)
  refuse("NIS_FULL_SNAPSHOT_AUTHENTICATED_READBACK_FAILED");

 const info={...publicInfo(sealed),
  createdAt:new Date().toISOString(),
  encryptedArtifactVerified:true,
  productionDataConsistency:"PostgreSQL serializable deferrable snapshot only",
  note:"Protected R2 files are not included. This is not a real-restore certificate."
 };
 await writeFile(out+".metadata.json",JSON.stringify(info,null,2)+"\n",
   {flag:"wx",mode:0o600});
 return info;
}
export async function verifyNipeFullSnapshot({env=process.env}={}){
 const out=validateOutput({file:env.NIS_RECOVERY_OUTPUT_FILE});
 if(!/^[0-9a-f]{64}$/i.test(env.NIS_FULL_PG_KEY_HEX||""))
  refuse("NIS_FULL_PG_ENCRYPTION_KEY_UNAVAILABLE");
 const proof=await authenticateFullPgArchive({
  encryptedPath:out,keyHex:env.NIS_FULL_PG_KEY_HEX
 });
 return {
  status:"NIS_FULL_DATABASE_ARCHIVE_AUTHENTICATED_ONLY",
  format:proof.format,
  encryptedArtifactSha256:proof.artifactSha256,
  decryptedArchiveSha256:proof.plaintextSha256,
  decryptedArchiveBytes:proof.plaintextBytes,
  containsProtectedR2Objects:false,
  providerOriginAttested:false,
  restoredDatabase:false,
  completeSchoolRecoveryCertified:false
 };
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const action=process.argv[2];
 try{
  const result=action==="export"?await exportNipeFullSnapshot():
    action==="verify"?await verifyNipeFullSnapshot():
    (()=>{refuse("NIS_FULL_SNAPSHOT_ACTION_INVALID");})();
  process.stdout.write(JSON.stringify(result,null,2)+"\n");
 }catch(error){
  process.stderr.write((error instanceof RealSnapshotRefusal?error.code:
    "NIS_FULL_SNAPSHOT_OPERATION_FAILED")+"\n");
  process.exitCode=1;
 }
}
