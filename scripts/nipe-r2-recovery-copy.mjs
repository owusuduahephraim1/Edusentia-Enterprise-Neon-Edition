#!/usr/bin/env node
/**
 * Nipe: same-account Cloudflare R2 immutable ciphertext recovery copy.
 * Production remains read-only; NO Neon writes, decrypt, restore, or Worker deploy.
 * Require scoped S3 credentials in a protected GitHub Actions environment.
 */
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const SOURCE_BUCKET='edusentia-enterprise-neon';
const DESTINATION_BUCKET='edusentia-nipe-disaster-recovery';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const KEY=/^[A-Za-z0-9][A-Za-z0-9_-]{7,79}$/;
const ACCOUNT=/^[a-f0-9]{32}$/i;

export function plan(c){
  if(!UUID.test(c.tenantId)||!UUID.test(c.backupId))throw Error('Invalid tenant or backup UUID');
  if(!KEY.test(c.backupKey))throw Error('Unsafe or invalid backup key');
  if(!ACCOUNT.test(c.accountId))throw Error('Invalid Cloudflare account ID');
  if(!Number.isSafeInteger(c.count)||c.count<1||c.count>10000)throw Error('Invalid expected storage inventory count');
  const path='tenants/'+c.tenantId.toLowerCase()+'/system-backups/full/'+c.backupKey;
  return {
    source:'src:'+SOURCE_BUCKET+'/'+path,
    destination:'dst:'+DESTINATION_BUCKET+'/'+path,
    required:c.count+3,
    mandatory:['index.json','manifest.json.nisb','database/database.json.gz.nisb']
  };
}
export function validateFiles(files,p){
  if(files.length!==p.required||new Set(files).size!==files.length)
    throw Error('Invalid R2 encrypted archive object count');
  for(const file of files){
    if(!file||file.startsWith('/')||file.includes('\\')||file.includes('\0')||
      file.split('/').some(x=>!x||x==='.'||x==='..'))throw Error('Unsafe R2 object name');
  }
  for(const m of p.mandatory)if(!files.includes(m))throw Error('Encrypted archive component missing');
}
export function compareFiles(a,b){
  if(JSON.stringify([...a].sort())!==JSON.stringify([...b].sort()))
    throw Error('R2 archive source and destination inventories do not match');
}
function makeEnv(e){
  const names=['CF_R2_ACCOUNT_ID','CF_R2_SOURCE_ACCESS_KEY_ID','CF_R2_SOURCE_SECRET_ACCESS_KEY',
    'CF_R2_RECOVERY_ACCESS_KEY_ID','CF_R2_RECOVERY_SECRET_ACCESS_KEY',
    'NIPE_TENANT_ID','NIPE_BACKUP_ID','NIPE_BACKUP_KEY','EXPECTED_ENCRYPTED_STORAGE_OBJECTS'];
  for(const key of names)if(!e[key])throw Error('Missing protected input '+key);
  const cfg={accountId:e.CF_R2_ACCOUNT_ID,tenantId:e.NIPE_TENANT_ID,
    backupId:e.NIPE_BACKUP_ID,backupKey:e.NIPE_BACKUP_KEY,
    count:Number(e.EXPECTED_ENCRYPTED_STORAGE_OBJECTS)};
  plan(cfg);
  const endpoint='https://'+cfg.accountId+'.r2.cloudflarestorage.com';
  return {cfg,env:{...e,
    RCLONE_CONFIG:'/dev/null',
    RCLONE_CONFIG_SRC_TYPE:'s3',RCLONE_CONFIG_SRC_PROVIDER:'Cloudflare',
    RCLONE_CONFIG_SRC_ENDPOINT:endpoint,RCLONE_CONFIG_SRC_REGION:'auto',
    RCLONE_CONFIG_SRC_NO_CHECK_BUCKET:'true',
    RCLONE_CONFIG_SRC_ACCESS_KEY_ID:e.CF_R2_SOURCE_ACCESS_KEY_ID,
    RCLONE_CONFIG_SRC_SECRET_ACCESS_KEY:e.CF_R2_SOURCE_SECRET_ACCESS_KEY,
    RCLONE_CONFIG_DST_TYPE:'s3',RCLONE_CONFIG_DST_PROVIDER:'Cloudflare',
    RCLONE_CONFIG_DST_ENDPOINT:endpoint,RCLONE_CONFIG_DST_REGION:'auto',
    RCLONE_CONFIG_DST_NO_CHECK_BUCKET:'true',
    RCLONE_CONFIG_DST_ACCESS_KEY_ID:e.CF_R2_RECOVERY_ACCESS_KEY_ID,
    RCLONE_CONFIG_DST_SECRET_ACCESS_KEY:e.CF_R2_RECOVERY_SECRET_ACCESS_KEY
  }};
}
function rclone(args,env){
  try{return execFileSync('rclone',args,{env,encoding:'utf8',timeout:35*60*1000,maxBuffer:8*1024*1024});}
  catch(e){throw Error('Protected rclone '+args[0]+' failed (exit '+String(e?.status??'unknown')+')');}
}
function list(path,env,run){
  const out=run(['lsf',path,'--recursive','--files-only','--format','p'],env).trim();
  return out?out.split(/\r?\n/):[];
}
function size(path,env,run){
  const data=JSON.parse(run(['size',path,'--json'],env));
  if(!Number.isSafeInteger(data.count)||!Number.isSafeInteger(data.bytes)||data.bytes<=0)
    throw Error('Invalid R2 size inventory');
  return data;
}
export function copyAndVerify(c,e,run=rclone){
  const p=plan(c),src=list(p.source,e,run);
  validateFiles(src,p);
  const before=size(p.source,e,run);
  if(before.count!==p.required||before.bytes>1073741824)
    throw Error('Unapproved source object count or size');
  const existing=list(p.destination,e,run);
  if(existing.some(x=>!src.includes(x)))throw Error('Unexpected existing recovery object');
  // --immutable forbids overwriting existing destination bytes.
  run(['copy',p.source,p.destination,'--immutable','--check-first','--transfers','3'],e);
  const dst=list(p.destination,e,run);
  validateFiles(dst,p);
  compareFiles(src,dst);
  const after=size(p.destination,e,run);
  if(before.count!==after.count||before.bytes!==after.bytes)
    throw Error('Copied archive byte totals differ');
  // Compare *entire ciphertext contents* by reading both buckets, not ETags.
  run(['check',p.source,p.destination,'--download','--one-way','--checkers','3'],e);
  return {
    status:'ciphertext-copy-content-verified',
    backup_id:c.backupId,
    backup_key_sha256:createHash('sha256').update(c.backupKey).digest('hex'),
    source_bucket:SOURCE_BUCKET,
    recovery_bucket:DESTINATION_BUCKET,
    objects_verified:before.count,
    ciphertext_bytes:before.bytes,
    timestamp:new Date().toISOString(),
    full_restore_completed:false,
    separate_account:false,
    production_modified:false
  };
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  if(process.argv.includes('--self-test')){
    const p=plan({tenantId:'00000000-0000-4000-8000-000000000001',
      backupId:'00000000-0000-4000-8000-000000000002',
      backupKey:'20261206T16154500000000000000001',
      accountId:'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',count:93});
    if(p.required!==96)throw Error('Self-test failed');
    console.log('R2 path safety PASS; no credentials or provider access');
  }else{
    const {cfg,env}=makeEnv(process.env);
    const receipt=copyAndVerify(cfg,env);
    if(process.env.R2_EVIDENCE_PATH)
      writeFileSync(process.env.R2_EVIDENCE_PATH,JSON.stringify(receipt,null,2)+'\n',{mode:0o600});
    console.log('Ciphertext readback PASS: '+receipt.objects_verified+' R2 objects; '+receipt.ciphertext_bytes+' bytes. Full restore NOT certified.');
  }
}
