/**
 * Confidential Nipe recovery: corroborate the exact serving PostgreSQL
 * BRANCH, database and login before any pg_dump, pg_restore or R2 transfer.
 * Neon exposes a postmaster-context neon.branch_id sourced from server
 * configuration. URL pinning and caller-provided branch flags alone are not
 * provider provenance. This check is SELECT-only and never logs credentials.
 *
 * This complements, NOT replaces, the independent protected-branch Neon
 * control-plane check and the future source privilege/forced-RLS audit.
 */
import {spawn} from 'node:child_process';
import {validateProductionSource} from './nipe-real-production-snapshot.mjs';
import {verifyIsolatedTarget} from './nipe-real-isolated-db-restore.mjs';

export const SOURCE=Object.freeze({
  branch:'br-billowing-sun-b5jctvmk',database:'edusentia_nis_000001',
  role:'nipe_backup_readonly'
});
export const DEST=Object.freeze({
  branch:'br-morning-block-b5d9nn4y',
  database:'edusentia_nis_real_recovery_20261208',
  role:'nipe_isolated_restore_20261208'
});
export const SQL=[
 "SELECT json_build_object(",
 " 'branch',current_setting('neon.branch_id',true),",
 " 'database',current_database(),",
 " 'login',current_user,",
 " 'context',(SELECT context FROM pg_settings WHERE name='neon.branch_id'),",
 " 'origin',(SELECT source FROM pg_settings WHERE name='neon.branch_id')",
 ")::text"
].join(' ');
export class NeonSqlIdentityRefusal extends Error{
  constructor(code){super(code);this.name='NeonSqlIdentityRefusal';this.code=code;}
}
function refuse(code){throw new NeonSqlIdentityRefusal(code);}
export function checkServerBranchEvidence(input,expected){
  if(typeof input!=='string'||input.length>1024)refuse('NIS_NEON_SQL_BRANCH_RESPONSE_INVALID');
  let value;
  try{value=JSON.parse(input);}catch{refuse('NIS_NEON_SQL_BRANCH_RESPONSE_INVALID');}
  if(!value||Array.isArray(value)||value.branch!==expected.branch||
     value.database!==expected.database||value.login!==expected.role||
     value.context!=='postmaster'||value.origin!=='configuration file')
    refuse('NIS_NEON_SQL_SERVER_BRANCH_IDENTITY_MISMATCH');
  return true;
}
export function queryNeonBranchSql({pgEnv,spawnProcess=spawn}={}){
  if(!pgEnv?.PGHOST||!pgEnv.PGUSER||!pgEnv.PGDATABASE||!pgEnv.PGPASSWORD)
    refuse('NIS_NEON_SQL_CONNECTION_NOT_VALIDATED');
  const childEnv={
    PATH:process.env.PATH,Path:process.env.Path,
    SystemRoot:process.env.SystemRoot,HOME:process.env.HOME,
    USERPROFILE:process.env.USERPROFILE,
    ...pgEnv,
    PGAPPNAME:'nipe-private-branch-attestation',
    PGCONNECT_TIMEOUT:'8',
    PGOPTIONS:'-c default_transaction_read_only=on -c statement_timeout=15000 -c lock_timeout=1000'
  };
  return new Promise((resolve,reject)=>{
    let child;
    try{
      child=spawnProcess('psql',[
        '-X','-qAt','--no-password','-v','ON_ERROR_STOP=1','-c',SQL
      ],{env:childEnv,stdio:['ignore','pipe','pipe'],windowsHide:true});
    }catch{reject(new NeonSqlIdentityRefusal('NIS_NEON_SQL_CLIENT_START_FAILED'));return;}
    let output='',done=false;
    const finish=(err,value)=>{
      if(done)return;
      done=true;
      if(err)reject(new NeonSqlIdentityRefusal(err));else resolve(value);
    };
    child.stdout?.on('data',part=>{
      output+=part.toString('utf8');
      if(output.length>1600){child.kill();finish('NIS_NEON_SQL_OUTPUT_TOO_LARGE');}
    });
    child.stderr?.resume(); // Secrets, records and connection errors are never logged.
    child.once('error',()=>finish('NIS_NEON_SQL_CLIENT_START_FAILED'));
    child.once('close',code=>{
      if(code!==0)finish('NIS_NEON_SQL_BRANCH_QUERY_FAILED');
      else finish(null,output.trim());
    });
  });
}
export async function verifyNipePostmasterBranchAttestation({
  env=process.env,query=queryNeonBranchSql
}={}){
  const source=validateProductionSource({
    url:env.NIS_PRODUCTION_SOURCE_URL,
    branchId:env.NIS_PRODUCTION_SOURCE_BRANCH_ID,
    approval:'NIPE-FULL-SNAPSHOT-READ-ONLY'
  });
  const target=verifyIsolatedTarget({
    url:env.NIS_ISOLATED_DATABASE_URL,
    projectId:env.NIS_RECOVERY_TARGET_PROJECT_ID,
    branchId:env.NIS_RECOVERY_TARGET_BRANCH_ID,
    protectedBranch:env.NIS_RECOVERY_TARGET_PROTECTED==='true',
    ownerApproval:'RESTORE-NIPE-FULL-PG-TO-ISOLATED-DB-ONLY'
  });
  const original=await query({pgEnv:source.childEnv});
  checkServerBranchEvidence(original,SOURCE);
  const quarantined=await query({pgEnv:target.env});
  checkServerBranchEvidence(quarantined,DEST);
  return Object.freeze({
    sqlBranchIdentityVerified:true,
    serverSettingContext:'postmaster',
    sourceBranchId:SOURCE.branch,
    targetBranchId:DEST.branch,
    productionDataRead:false,physicalRestorePerformed:false,
    protectedBranchControlPlaneVerificationStillRequired:true
  });
}
