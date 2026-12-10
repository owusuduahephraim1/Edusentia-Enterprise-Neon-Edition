// Protected recovery readiness only. Never connects to Neon, Cloudflare or Paystack.
// Inspects existence/shape of owner-scoped secrets, never their values.
import {fileURLToPath} from 'node:url';
const SOURCE_HOST='ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech';
const TARGET_HOST='ep-soft-snow-b5pdbtl4.c-7.us-east-2.aws.neon.tech';
const SOURCE_DB='edusentia_nis_000001';
const TARGET_DB='edusentia_nis_real_recovery_20261208';
const REQUIRED=[
  'NIS_PRODUCTION_SOURCE_URL','NIS_ISOLATED_DATABASE_URL',
  'NIS_FULL_PG_KEY_HEX','NIS_NEON_API_KEY',
  'NIS_R2_SOURCE_ACCESS_KEY_ID','NIS_R2_SOURCE_SECRET_ACCESS_KEY',
  'NIS_R2_TARGET_ACCESS_KEY_ID','NIS_R2_TARGET_SECRET_ACCESS_KEY',
  'NIS_CLOUDFLARE_ACCOUNT_ID','NIS_CLOUDFLARE_API_TOKEN'
];
function matching(url,host,database,username){
  try{
    const u=new URL(url);
    return ['postgres:','postgresql:'].includes(u.protocol) &&
      u.hostname===host && !u.hash &&
      (!u.port||u.port==='5432') &&
      u.pathname==='/'+database && decodeURIComponent(u.username)===username &&
      Boolean(u.password) && u.searchParams.get('sslmode')==='require' &&
      [...u.searchParams.keys()].every(k=>['sslmode','channel_binding'].includes(k));
  }catch{return false;}
}
export function auditProtectedRecoveryPrereqs(env={}){
  const missing=REQUIRED.filter(k=>typeof env[k]!=='string'||env[k].length<16);
  const invalid=[];
  if(env.NIS_PRIVATE_DATA_PROCESSING_APPROVED!=='true')
    invalid.push('NIS_PRIVATE_DATA_PROCESSING_APPROVED');
  if(env.NIS_PRODUCTION_SOURCE_URL &&
    !matching(env.NIS_PRODUCTION_SOURCE_URL,SOURCE_HOST,SOURCE_DB,'nipe_backup_readonly'))
    invalid.push('NIS_PRODUCTION_SOURCE_URL identity');
  if(env.NIS_ISOLATED_DATABASE_URL &&
    !matching(env.NIS_ISOLATED_DATABASE_URL,TARGET_HOST,TARGET_DB,'nipe_isolated_restore_20261208'))
    invalid.push('NIS_ISOLATED_DATABASE_URL identity');
  if(env.NIS_FULL_PG_KEY_HEX &&
    !/^[0-9a-f]{64}$/i.test(env.NIS_FULL_PG_KEY_HEX))
    invalid.push('NIS_FULL_PG_KEY_HEX format');
  if(env.NIS_CLOUDFLARE_ACCOUNT_ID &&
    !/^[0-9a-f]{32}$/i.test(env.NIS_CLOUDFLARE_ACCOUNT_ID))
    invalid.push('NIS_CLOUDFLARE_ACCOUNT_ID format');
  if(env.NIS_R2_SOURCE_ACCESS_KEY_ID&&env.NIS_R2_TARGET_ACCESS_KEY_ID&&
     env.NIS_R2_SOURCE_ACCESS_KEY_ID===env.NIS_R2_TARGET_ACCESS_KEY_ID)
    invalid.push('R2 source and isolated destination must have separate credentials');
  return {
    ready:missing.length===0&&invalid.length===0,
    missing,invalid,
    encryptedFullPostgresRestoreExecuted:false,
    independentNISB2RestoreExecuted:false,
    productionWritePermitted:false
  };
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  const report=auditProtectedRecoveryPrereqs(process.env);
  console.log(report.ready?
    'PASS: Protected Nipe full-school restore credential *presence/format* preflight. NO restore executed.':
    'BLOCKED: Protected Nipe recovery prerequisites incomplete. No restore executed.');
  if(report.missing.length)console.log('MISSING PROTECTED ENTRIES: '+report.missing.join(', '));
  if(report.invalid.length)console.log('INVALID OR UNAPPROVED ENTRIES: '+report.invalid.join(', '));
  console.log('No secret values, school records, network calls, export or physical recovery occurred.');
  if(process.env.GITHUB_STEP_SUMMARY){
    const {appendFileSync}=await import('node:fs');
    appendFileSync(process.env.GITHUB_STEP_SUMMARY,
      '### Protected Nipe full PostgreSQL and R2 recovery prerequisites (read only)\n'+
      '- Status: **'+(report.ready?'PRESENCE/FORMAT READY':'BLOCKED')+'**.\n'+
      '- Unavailable entries: '+(report.missing.join(', ')||'none')+'\n'+
      '- Unapproved/invalid entries: '+(report.invalid.join(', ')||'none')+'\n'+
      '- Real NIPG full DB + isolated R2 restore: **NOT EXECUTED**.\n'+
      '- No source/decryption credentials revealed; no provider connection or database write.\n');
  }
  if(!report.ready)process.exitCode=1;
}
