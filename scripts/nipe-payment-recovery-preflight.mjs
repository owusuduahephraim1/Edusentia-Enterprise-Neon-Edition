// Nipe payment-specific release preflight: existing live Neon data, READ-ONLY.
// Does not decrypt the application backup, restore R2 objects or authorize checkout.
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const HOST='ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech';
const MASTER_DB='edusentia';
const NIPE_DB='edusentia_nis_000001';

export function validateNipeProductionUrl(value){
  if(!value)throw Error('Protected Neon production runtime connection is missing');
  let url;
  try{url=new URL(value);}catch{throw Error('Malformed Neon production URL');}
  const host=url.hostname.toLowerCase().replace('-pooler.','.');
  if(!['postgres:','postgresql:'].includes(url.protocol)||
    host!==HOST||url.username!=='edusentia_runtime'||!url.password||
    url.pathname!=='/'+MASTER_DB||url.hash||
    url.searchParams.has('options'))
    throw Error('Refusing unexpected production host, database or runtime role');
  const ssl=url.searchParams.get('sslmode');
  if(ssl&&!['require','verify-full'].includes(ssl))
    throw Error('Refusing unverified PostgreSQL TLS mode');
  url.hostname=host;
  if(!ssl)url.searchParams.set('sslmode','require');
  return url;
}

export const MASTER_PREDICATE_SQL=`SELECT CASE WHEN
  current_database()='edusentia' AND current_user='edusentia_runtime'
  AND (SELECT count(*) FROM platform.tenant_control WHERE tenant_code='NIS-000001'
       AND database_name='edusentia_nis_000001' AND status='active'
       AND database_state='isolated_ready' AND plan_code='professional')=1
  AND (SELECT count(*) FROM platform.billing_prices
       WHERE plan_code='enterprise' AND period_type='academic_term'
         AND amount_minor=200 AND currency='GHS' AND enabled=true)=1
  AND NOT EXISTS (SELECT 1 FROM platform.billing_orders)
  AND NOT EXISTS (SELECT 1 FROM platform.billing_events)
  THEN 1 ELSE 0 END`;

export const NIPE_BACKUP_PREDICATE_SQL=`SELECT CASE WHEN
  current_database()='edusentia_nis_000001' AND current_user='edusentia_runtime'
  AND (SELECT count(*) FROM public.backup_exports WHERE status='processing')=0
  AND EXISTS (SELECT 1 FROM public.backup_exports b
    WHERE b.backup_type='full' AND b.status='completed'
      AND b.verification_status='passed' AND b.encrypted IS TRUE
      AND b.completed_at>now()-interval '72 hours'
      AND b.expires_at>now() AND b.verification_checked_at IS NOT NULL
      AND coalesce(b.storage_bytes,0)>0
      AND nullif(b.manifest_path,'') IS NOT NULL
      AND nullif(b.database_path,'') IS NOT NULL
      AND EXISTS (SELECT 1 FROM public.recovery_test_runs r
        WHERE r.backup_export_id=b.id AND r.status='passed'
          AND coalesce(r.checked_tables,0)>0 AND r.completed_at>=b.completed_at))
  THEN 1 ELSE 0 END`;

function readOnlyQuery(url,sql){
  try{
    return execFileSync('psql',[url.toString(),'-XqAt','-v','ON_ERROR_STOP=1','-c',sql],{
      encoding:'utf8',timeout:60000,stdio:['ignore','pipe','pipe'],
      env:{...process.env,PGOPTIONS:'-c default_transaction_read_only=on'}
    }).trim();
  }catch{throw Error('Protected production read-only SQL failed');}
}

export function verifyNipePaymentRecoveryPreflight({bootstrapUrl,query=readOnlyQuery}){
  const master=validateNipeProductionUrl(bootstrapUrl);
  if(query(master,MASTER_PREDICATE_SQL)!=='1')
    throw Error('Nipe Professional/Enterprise GH₵2 control-plane baseline is not unchanged');
  const tenant=new URL(master);tenant.pathname='/'+NIPE_DB;
  if(query(tenant,NIPE_BACKUP_PREDICATE_SQL)!=='1')
    throw Error('Nipe encrypted full-backup plus recovery-rehearsal gate is NOT certified');
  return Object.freeze({approvedForReadOnlyPreflight:true,
    masterBillingUnchanged:true,encryptedBackupGate:true,
    independentPhysicalRestoreCertified:false,
    paystackLiveKeyCertified:false,liveCheckoutApproved:false});
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  const report=verifyNipePaymentRecoveryPreflight({
    bootstrapUrl:process.env.NEON_PRODUCTION_MASTER_URL||process.env.BOOTSTRAP_DATABASE_URL
  });
  console.log('PASS: Nipe production master billing baseline unchanged; verified, encrypted, current full backup with passed recovery rehearsal.');
  console.log('NOT VERIFIED: independent real NISB2/R2 physical restore, Paystack Live merchant credentials/signing, Worker release or payment.');
  if(process.env.GITHUB_STEP_SUMMARY){
    const {appendFileSync}=await import('node:fs');
    appendFileSync(process.env.GITHUB_STEP_SUMMARY,
      '### Nipe prepayment recovery gate (READ ONLY)\n'+
      '- NIS-000001 Professional licence and Enterprise/academic_term GH₵2 price: unchanged.\n'+
      '- Billing orders and events: zero before first GH₵2 purchase.\n'+
      '- Current encrypted full-school backup and application recovery rehearsal: PASSED (at query time).\n'+
      '- Independent physical R2 archive restore: **NOT VERIFIED**.\n'+
      '- Provider credentials, webhook delivery, Worker version promotion and LIVE collection: **NOT VERIFIED / NOT ACTIVATED**.\n'+
      '- No secret values, school records, Cloudflare writes, SQL writes or payments.\n');
  }
}
