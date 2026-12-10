/**
 * One invocation for real Nipe FULL PostgreSQL + private Cloudflare R2 recovery.
 * Production is strictly read-only. This runs on a TRUSTED, privately managed
 * recovery executor with credentials already installed in its secret store.
 * Never run it from an untrusted public GitHub PR job or application browser.
 *
 * The final "certified" decision is deliberately independent of this script:
 * recovery of DB + R2 is necessary but not sufficient for operational cutover.
 */
import {randomUUID} from "node:crypto";
import {resolve,join,isAbsolute} from "node:path";
import {pathToFileURL} from "node:url";
import {mkdir} from "node:fs/promises";
import {verifyNipePostmasterBranchAttestation} from "./nipe-neon-server-branch-attestation.mjs";
import {verifyNipeFullPgSourcePrivileges} from "./nipe-pg-dump-source-privilege-audit.mjs";
import {exportNipeFullSnapshot,validateProductionSource} from "./nipe-real-production-snapshot.mjs";
import {performIsolatedDatabaseRestore,verifyIsolatedTarget} from "./nipe-real-isolated-db-restore.mjs";
import {
 runNipeActualR2Stage,verifyNipePrivateRecoveryBucket,preflightNipeRealR2Access
} from "./nipe-real-isolated-r2-restore.mjs";

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const AUTHORIZE="RUN-NIPE-GENUINE-ISOLATED-FULL-SCHOOL-RECOVERY-ONLY";
export class AllInOneRecoveryRefusal extends Error{
 constructor(code){super(code);this.name="AllInOneRecoveryRefusal";this.code=code;}
}
const refuse=code=>{throw new AllInOneRecoveryRefusal(code);};
const secretNames=[
 "NIS_PRODUCTION_SOURCE_URL","NIS_ISOLATED_DATABASE_URL","NIS_FULL_PG_KEY_HEX",
 "NIS_NEON_API_KEY",
 "NIS_R2_SOURCE_ACCESS_KEY_ID","NIS_R2_SOURCE_SECRET_ACCESS_KEY",
 "NIS_R2_TARGET_ACCESS_KEY_ID","NIS_R2_TARGET_SECRET_ACCESS_KEY",
 "NIS_CLOUDFLARE_ACCOUNT_ID","NIS_CLOUDFLARE_API_TOKEN"
];

export function checkAllInOneRecoveryInputs(env){
 if(env.NIS_RECOVERY_EXECUTOR_APPROVAL!==AUTHORIZE||
    env.NIS_RECOVERY_SOURCE_TENANT_CODE!=="NIS-000001"||
    !UUID.test(env.NIS_RECOVERY_TENANT_ID||"")||
    env.NIS_RECOVERY_TARGET_PROJECT_ID!=="calm-grass-25059501"||
    env.NIS_RECOVERY_TARGET_BRANCH_ID!=="br-morning-block-b5d9nn4y"||
    env.NIS_RECOVERY_TARGET_PROTECTED!=="true"||
    env.NIS_PRODUCTION_SOURCE_BRANCH_ID!=="br-billowing-sun-b5jctvmk"||
    env.NIS_R2_RECOVERY_BUCKET_PRIVATE_VERIFIED!=="true")
  refuse("NIS_ONE_PASS_RECOVERY_APPROVAL_OR_TARGET_INVALID");
 if(secretNames.some(k=>typeof env[k]!=="string"||env[k].length<16)||
    !/^[a-f0-9]{64}$/i.test(env.NIS_FULL_PG_KEY_HEX||"")||
    !/^[a-f0-9]{32}$/i.test(env.NIS_CLOUDFLARE_ACCOUNT_ID||"")||
    env.NIS_R2_SOURCE_ACCESS_KEY_ID===env.NIS_R2_TARGET_ACCESS_KEY_ID)
  refuse("NIS_ONE_PASS_RECOVERY_SERVER_SECRETS_UNAVAILABLE");
 if(!env.NIS_RECOVERY_PRIVATE_DIR||!isAbsolute(env.NIS_RECOVERY_PRIVATE_DIR))
  refuse("NIS_ONE_PASS_RECOVERY_PRIVATE_OUTPUT_DIRECTORY_REQUIRED");
 return true;
}
/** Provider-side read-only source/target isolation attestation. */
export async function verifyNipeNeonBranchIsolation({
 env=process.env,fetcher=fetch
}={}){
 if(typeof env.NIS_NEON_API_KEY!=="string"||env.NIS_NEON_API_KEY.length<20)
  refuse("NIS_NEON_PROVIDER_CREDENTIAL_UNAVAILABLE");
 const sourceId="br-billowing-sun-b5jctvmk";
 const targetId="br-morning-block-b5d9nn4y";
 const root="https://console.neon.tech/api/v2/projects/calm-grass-25059501/branches/";
 async function getBranch(id){
  let branch;
  try{
   const r=await fetcher(root+id,{method:"GET",headers:{
    Authorization:"Bearer "+env.NIS_NEON_API_KEY,Accept:"application/json"
   }});
   if(r.status!==200)refuse("NIS_NEON_BRANCH_PROVIDER_ATTESTATION_FAILED");
   const json=await r.json();branch=json.branch;
  }catch{refuse("NIS_NEON_BRANCH_PROVIDER_ATTESTATION_FAILED");}
  if(!branch||branch.id!==id||branch.project_id!=="calm-grass-25059501")
   refuse("NIS_NEON_BRANCH_IDENTITY_PROVIDER_MISMATCH");
  return branch;
 }
 const source=await getBranch(sourceId),target=await getBranch(targetId);
 if(target.protected!==true||source.id===target.id||target.default===true)
  refuse("NIS_NEON_RECOVERY_TARGET_NOT_PROTECTED_AND_ISOLATED");
 return {providerVerified:true,targetProtected:true,sourceUntouched:true};
}

export async function runAllInOneNipeRecovery({
 env=process.env,exportDb=exportNipeFullSnapshot,
 restoreDb=performIsolatedDatabaseRestore,
 restoreR2=runNipeActualR2Stage,
 verifyPrivateR2=verifyNipePrivateRecoveryBucket,
 verifyNeon=verifyNipeNeonBranchIsolation,
 verifySql=verifyNipePostmasterBranchAttestation,
 verifySource=verifyNipeFullPgSourcePrivileges,
 verifyR2Access=preflightNipeRealR2Access,
 createDir=mkdir,runId=env.NIS_RECOVERY_RUN_ID||randomUUID()
}={}){
 checkAllInOneRecoveryInputs(env);
 if(!UUID.test(runId))refuse("NIS_ONE_PASS_RECOVERY_RUN_ID_INVALID");
 // Never export or write any data until BOTH live source and isolated target
 // identities have been validated locally and attested by Neon control plane.
 const sourceLogin=validateProductionSource({
  url:env.NIS_PRODUCTION_SOURCE_URL,
  branchId:env.NIS_PRODUCTION_SOURCE_BRANCH_ID,
  approval:"NIPE-FULL-SNAPSHOT-READ-ONLY"
 });
 verifyIsolatedTarget({
  url:env.NIS_ISOLATED_DATABASE_URL,
  projectId:env.NIS_RECOVERY_TARGET_PROJECT_ID,
  branchId:env.NIS_RECOVERY_TARGET_BRANCH_ID,
  protectedBranch:true,
  ownerApproval:"RESTORE-NIPE-FULL-PG-TO-ISOLATED-DB-ONLY"
 });
 // Independently confirm each connected Postgres server reports the pinned
 // Neon branch ID from a postmaster-only, provider-configured setting.
 // Endpoint URLs and caller-supplied branch variables are NOT sufficient.
 const sqlProof=await verifySql({env});
 if(sqlProof?.sqlBranchIdentityVerified!==true||
    sqlProof.sourceBranchId!=="br-billowing-sun-b5jctvmk"||
    sqlProof.targetBranchId!=="br-morning-block-b5d9nn4y"||
    sqlProof.serverSettingContext!=="postmaster")
  refuse("NIS_ONE_PASS_NEON_SQL_BRANCH_ATTESTATION_REFUSED");
 // Preserve independent provider-control-plane proof of branch protection.
 // Catalog-only privilege audit must pass before any source records are
 // dumped, before any R2 copy, and before the protected target is written.
 // Full pg_dump requires BYPASSRLS across 152 FORCE-RLS tables, while the
 // login must lack direct/indirect write and cross-tenant capabilities.
 const sourceProof=await verifySource({pgEnv:sourceLogin.childEnv});
 if(sourceProof?.qualifiedForIsolatedPgDumpAttempt!==true||
    sourceProof?.sourceCatalogAudited!==true)
  refuse("NIS_ONE_PASS_SOURCE_FULL_PG_PRIVILEGE_GATE_REFUSED");
 const neonProof=await verifyNeon({env});
 if(neonProof?.providerVerified!==true||neonProof?.targetProtected!==true)
  refuse("NIS_ONE_PASS_NEON_RECOVERY_TARGET_PROVIDER_REFUSED");
 // Cloudflare must attest the separate bucket is actually private before the
 // database restore or R2 copy starts. Flags alone are not provider evidence.
 const proof=await verifyPrivateR2({env});
 if(proof?.private!==true||proof?.providerVerified!==true)
  refuse("NIS_ONE_PASS_R2_PRIVATE_BUCKET_NOT_ATTESTED");
 const r2Preflight=await verifyR2Access({env:{...env,NIS_RECOVERY_RUN_ID:runId}});
 if(r2Preflight?.sourceReadAccessVerified!==true||
    r2Preflight?.targetPrivateAccessVerified!==true||
    r2Preflight?.recoveryPrefixEmpty!==true)
  refuse("NIS_ONE_PASS_PRIVATE_R2_PERMISSIONS_NOT_READY");
 const out=resolve(env.NIS_RECOVERY_PRIVATE_DIR);
 // Encrypt and retain the genuine complete dump outside source checkout.
 await createDir(out,{recursive:true,mode:0o700});
 const file=join(out,"nipe-full-"+runId+".nipg");
 const exportEnv={
  ...env,NIS_RECOVERY_OUTPUT_FILE:file,
  NIS_READ_ONLY_SNAPSHOT_APPROVAL:"NIPE-FULL-SNAPSHOT-READ-ONLY"
 };
 let stage="exporting";
 try{
  const snapshot=await exportDb({env:exportEnv});
  if(!snapshot?.encryptedArtifactVerified||
     !/^[a-f0-9]{64}$/i.test(snapshot.archiveSha256||""))
   refuse("NIS_ONE_PASS_FULL_ARCHIVE_VERIFICATION_FAILED");
  stage="restoring_full_postgres";
  const dbEnv={
   ...env,NIS_RECOVERY_INPUT_FILE:file,
   NIS_EXPECTED_ENCRYPTED_SHA256:snapshot.archiveSha256,
   NIS_REAL_DB_RESTORE_APPROVAL:"RESTORE-NIPE-FULL-PG-TO-ISOLATED-DB-ONLY",
   NIS_RECOVERY_INVALIDATE_SESSIONS:"YES_ISOLATED_ONLY"
  };
  const database=await restoreDb({env:dbEnv});
  if(database?.status!=="NIS_ISOLATED_DATABASE_ONLY_RESTORED_R2_AND_APP_PENDING"||
     database.verifiedSchemaTables!==289||
     database.actualSchoolDatabaseRestored!==true||
     database.restoredLiveAuthSessions!==0||
     database.restoredLiveLoginChallenges!==0)
   refuse("NIS_ONE_PASS_FULL_POSTGRES_RESTORE_INCOMPLETE");
  stage="restoring_protected_r2";
  const fileEnv={
   ...dbEnv,NIS_CONFIRMED_PHYSICAL_DB_RESTORE:"YES_ISOLATED_ONLY",
   NIS_RECOVERY_RUN_ID:runId,
   NIS_REAL_R2_RESTORE_APPROVAL:"RESTORE-NIPE-R2-TO-ISOLATED-PRIVATE-BUCKET-ONLY"
  };
  const storage=await restoreR2({env:fileEnv});
  if(storage?.status!=="NIS_ISOLATED_PRIVATE_R2_ACTUAL_FILES_READBACK_VERIFIED"||
     storage.expectedFiles!==storage.restoredFiles||
     storage.sourceBucketUntouched!==true)
   refuse("NIS_ONE_PASS_PROTECTED_R2_RESTORE_INCOMPLETE");
  return {
   status:"NIS_ACTUAL_ISOLATED_DB_AND_R2_PHYSICALLY_RESTORED_APP_ATTESTATION_PENDING",
   runId,
   encryptedArchiveVerified:true,actualSchoolDatabaseRestored:true,
   restoredTables:database.verifiedSchemaTables,
   sourceAuthSessionsInvalidated:true,
   expectedProtectedFiles:storage.expectedFiles,
   physicallyRestoredAndVerifiedFiles:storage.restoredFiles,
   sourceSchoolDatabaseUntouched:true,sourceSchoolR2Untouched:true,
   applicationRecoveryVerified:false,realRestorationCertified:false,
   note:"Actual app workflows, RTO/RPO, finance/audit and signed independent acceptance are still required."
  };
 }catch(error){
  // Failure leaves partial data ONLY in the isolated target; never cleans up
  // real student records or claims rollback across PostgreSQL and R2.
  if(error instanceof AllInOneRecoveryRefusal)throw error;
  refuse("NIS_ONE_PASS_RECOVERY_FAILED_AT_"+stage.toUpperCase());
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{
  const result=await runAllInOneNipeRecovery();
  process.stdout.write(JSON.stringify(result,null,2)+"\n");
 }catch(error){
  process.stderr.write((error instanceof AllInOneRecoveryRefusal?
   error.code:"NIS_ONE_PASS_RECOVERY_UNEXPECTED_FAILURE")+"\n");
  process.exitCode=1;
 }
}
