#!/usr/bin/env node
/**
 * Read-only live evidence for the five owner-requested production launch gates.
 * Existing GitHub Actions Neon + Cloudflare credentials only. Zero writes.
 * Public-safe summary; no student records, token values, money movement or PII.
 */
import dns from 'node:dns/promises';
import fs from 'node:fs';
import {neon} from '@neondatabase/serverless';
import {pathToFileURL} from 'node:url';

const WORKER='edusentia-enterprise-neon-api';
const SOURCE='edusentia-enterprise-neon', DEST='edusentia-nipe-disaster-recovery';
const DB='edusentia_nis_000001', TENANT_CODE='NIS-000001';
const APPROVED_COPY_ID='ae0773aa-fb8d-4b54-bf3e-b207e5ec9d96';
const PROD_API='https://edusentia-enterprise-neon-api.edusentia-enterprise-neon.workers.dev';
const protectedBindings=['DATABASE_URL','PROVISIONER_DATABASE_URL','SESSION_PEPPER','BACKUP_ENCRYPTION_KEY','BACKUP_SIGNING_SECRET','TURNSTILE_SECRET'];

export function evaluateReadiness(e){
  const recoveryCopies=Boolean(e.backup?.matchingArchive && e.backup?.sourceObjects===96 &&
    e.backup?.recoveryObjects===96 && e.backup?.sourceBytes===167510516 &&
    e.backup?.recoveryBytes===167510516);
  const verifiedRestore=Boolean(e.backup?.latestBackupVerified &&
    e.backup?.passedIsolatedRestores>0 && e.backup?.unfinishedRestores===0 &&
    e.backup?.offsiteRecorded);
  const productionFlagsDark=Boolean(e.worker?.mode==='disabled' &&
    e.worker?.checkoutEnabled===false && e.worker?.merchantLiveApproved===false);
  const domainMailDns=Boolean(e.email?.mx && e.email?.spf && e.email?.dmarc);
  const liveMerchant=Boolean(e.commercial?.liveMerchantVerified &&
    e.commercial?.settlementReconciled &&
    e.commercial?.signedLiveWebhookVerified &&
    e.commercial?.enabledPrices>0);
  const baseGates=[
    {id:1,name:'Actual Nipe encrypted archive restore',passed:recoveryCopies&&verifiedRestore,
      evidence:{encrypted_copy_verified:recoveryCopies,latest_database_restore_verified:verifiedRestore}},
    {id:2,name:'Backup reliability, Worker CPU, multischool scheduler and reversible cutover',
      passed:Boolean(e.engine?.productionFullSizeWorkerTest &&
        e.engine?.twoStageLiveScheduler &&
        e.engine?.privacyAuditEscrow &&
        e.engine?.atomicCutoverRollback),
      evidence:{production_code_proven:!!e.engine?.productionFullSizeWorkerTest,
        storage_cutover_proven:!!e.engine?.atomicCutoverRollback}},
    {id:3,name:'Tenant security, identity, operational email and authenticated acceptance',
      passed:Boolean(domainMailDns&&e.email?.dkimVerified&&e.email?.inboxDeliveryVerified&&
        e.security?.authenticatedRolesVerified&&e.security?.tenantIsolationVerified&&
        e.security?.accessGateVerified),
      evidence:{mx_spf_dmarc_dns_present:domainMailDns,
        dkim_verified:!!e.email?.dkimVerified,
        inbox_delivery_verified:!!e.email?.inboxDeliveryVerified,
        multi_tenant_auth_tested:!!e.security?.tenantIsolationVerified}},
    {id:4,name:'Paystack LIVE merchant payments, approved GHS prices and settlement/refunds',
      passed:liveMerchant,
      evidence:{live_merchant_and_settlement_verified:!!e.commercial?.settlementReconciled,
        approved_enabled_prices:Number(e.commercial?.enabledPrices||0),
        production_checkout_disabled:productionFlagsDark}},
    {id:5,name:'Exact-commit owner-approved production deploy and role smoke',
      passed:Boolean(e.release?.approvedReviewedCommit&&e.release?.protectedDeployPass &&
        e.release?.postDeployRoleSmokePass && e.release?.rollbackTestPass &&
        recoveryCopies&&verifiedRestore),
      evidence:{approved_reviewed_commit:!!e.release?.approvedReviewedCommit,
        protected_deploy_verified:!!e.release?.protectedDeployPass}}
  ];
  return {
    status:baseGates.every(x=>x.passed)?'GO':'NO_GO',
    gates:baseGates,gate_count:5,passed_count:baseGates.filter(x=>x.passed).length,
    production_changed:false,
    note:'Read-only evidence cannot substitute for owner, merchant, inbox, isolated restoration or final live acceptance.'
  };
}
const safe=async fn=>{try{return await fn()}catch{return null}};
async function dnsPresence(){
  const mx=await safe(()=>dns.resolveMx('edusentia.com'));
  const txt=await safe(()=>dns.resolveTxt('edusentia.com'));
  const dmarc=await safe(()=>dns.resolveTxt('_dmarc.edusentia.com'));
  const notify=await safe(()=>dns.resolveTxt('notify.edusentia.com'));
  const flatten=records=>Array.isArray(records)?records.map(x=>x.join('')):[];
  return {mx:!!mx?.length,spf:flatten(txt).some(x=>x.startsWith('v=spf1')),
    dmarc:flatten(dmarc).some(x=>x.startsWith('v=DMARC1')),
    notifySpf:flatten(notify).some(x=>x.startsWith('v=spf1')),
    dkimVerified:false,inboxDeliveryVerified:false};
}
function dbFor(name){
  const raw=process.env.NEON_DATABASE_URL||process.env.DATABASE_URL||'';
  if(raw.length<25)throw Error('Protected Neon database connection unavailable');
  const url=new URL(raw);
  if(!url.hostname.endsWith('.neon.tech') || !url.username.startsWith('edusentia_'))
    throw Error('Unexpected Neon connection identity');
  url.pathname='/'+name;
  return neon(url.toString(),{fetchOptions:{cache:'no-store'}});
}
async function r2List(bucket,prefix){
  const token=process.env.CLOUDFLARE_API_TOKEN||'';
  const account=process.env.CLOUDFLARE_ACCOUNT_ID||'';
  if(!token||!/^[a-f0-9]{32}$/i.test(account))throw Error('Protected Cloudflare connection unavailable');
  const out=[];let cursor=null;
  for(let n=0;n<20;n++){
    const url=new URL('https://api.cloudflare.com/client/v4/accounts/'+account+'/r2/buckets/'+bucket+'/objects');
    url.searchParams.set('prefix',prefix);url.searchParams.set('per_page','1000');
    if(cursor)url.searchParams.set('cursor',cursor);
    const r=await fetch(url,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(30000)});
    const body=await r.json().catch(()=>null);
    if(!r.ok||body?.success!==true||!Array.isArray(body.result))throw Error('R2 inventory not accessible');
    for(const item of body.result)out.push({key:item.key,size:item.size});
    if(body?.result_info?.is_truncated!==true)return out;
    cursor=body.result_info?.cursor;
    if(!cursor)throw Error('R2 listing cursor missing');
  }
  throw Error('R2 inventory exceeds configured safety bound');
}
async function workerSettings(){
  const token=process.env.CLOUDFLARE_API_TOKEN||'',account=process.env.CLOUDFLARE_ACCOUNT_ID||'';
  if(!token||!/^[a-f0-9]{32}$/i.test(account))return {reachable:false};
  const r=await fetch('https://api.cloudflare.com/client/v4/accounts/'+account+'/workers/scripts/'+WORKER+'/settings',
    {headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(20000)});
  const b=await r.json().catch(()=>null);
  if(!r.ok||b?.success!==true||!Array.isArray(b.result?.bindings))return {reachable:false};
  const bindings=b.result.bindings;
  const secrets=new Set(bindings.filter(x=>x.type==='secret_text').map(x=>x.name));
  const variable=(name)=>{
    const x=bindings.find(x=>x.name===name&&x.type==='plain_text');
    return x?.text??null;
  };
  return {
    reachable:true,
    requiredSecretsCount:protectedBindings.filter(k=>secrets.has(k)).length,
    requiredSecretsTotal:protectedBindings.length,
    backupEncryptionKeyPresent:secrets.has('BACKUP_ENCRYPTION_KEY'),
    resendSecretPresent:secrets.has('RESEND_API_KEY'),
    merchantKeyPresent:secrets.has('PAYSTACK_SECRET_KEY'),
    mode:variable('PAYSTACK_MODE'),
    checkoutEnabled:variable('BILLING_CHECKOUT_ENABLED')==='true',
    merchantLiveApproved:variable('PAYSTACK_LIVE_APPROVED')==='true',
    applicantLoginEnabled:variable('SCHOOL_APPLICANT_LOGIN_ENABLED')==='true'
  };
}
async function httpHealth(){
  const r=await fetch(PROD_API+'/api/health',{signal:AbortSignal.timeout(15000)});
  const b=await r.json().catch(()=>null);
  return {http_status:r.status,database:!!b?.database,storage:!!b?.storage,healthy:r.status===200&&b?.database===true&&b?.storage===true};
}
async function main(){
  const master=dbFor('edusentia');
  const tenant=await master.query("SELECT tenant_id::text AS tenant_id,tenant_code,database_name,status,license_status,license_expires_at FROM platform.tenant_control WHERE tenant_code=$1 AND database_name=$2 LIMIT 2",[TENANT_CODE,DB]);
  if(tenant.length!==1||tenant[0].status!=='active')throw Error('Approved production Nipe master mapping differs');
  const rows=await master.query("SELECT (SELECT count(*)::int FROM platform.billing_orders) AS orders,(SELECT count(*)::int FROM platform.billing_events) AS events,(SELECT count(*)::int FROM platform.billing_prices WHERE enabled) AS prices");
  const school=dbFor(DB);
  const recent=await school.query("SELECT id::text,backup_key,status,encrypted,completed_at,verification_status,offsite_copied_at,verification_checked_at,storage_bytes,(SELECT count(*)::int FROM public.backup_storage_objects o WHERE o.backup_export_id=b.id) storage_count,(SELECT count(*)::int FROM public.recovery_test_runs r WHERE r.backup_export_id=b.id AND r.status='passed') passed_restores,(SELECT count(*)::int FROM public.recovery_test_runs r WHERE r.backup_export_id=b.id AND r.status IN ('pending','processing')) unfinished_restores FROM public.backup_exports b WHERE b.backup_type='full' AND b.status='completed' ORDER BY b.completed_at DESC LIMIT 1");
  if(recent.length!==1)throw Error('No current Nipe full backup metadata');
  const b=recent[0],prefix='tenants/'+tenant[0].tenant_id+'/system-backups/full/'+b.backup_key+'/';
  const [src,dst,worker,email,health]=await Promise.all([
    r2List(SOURCE,prefix),r2List(DEST,prefix),safe(workerSettings),safe(dnsPresence),safe(httpHealth)
  ]);
  const totals=x=>x.reduce((sum,y)=>sum+Number(y.size),0);
  const srcMap=new Map(src.map(x=>[x.key,x.size]));
  const matchingArchive=b.id===APPROVED_COPY_ID&&b.encrypted===true&&
    src.length===dst.length&&src.every(x=>dst.some(y=>x.key===y.key&&x.size===y.size))&&
    src.length===Number(b.storage_count)+3&&src.length===96;
  const evidence={
    backup:{
      id:b.id,completed_at:b.completed_at,
      latestBackupVerified:b.verification_status==='passed'&&!!b.verification_checked_at,
      offsiteRecorded:!!b.offsite_copied_at,
      matchingArchive,sourceObjects:src.length,recoveryObjects:dst.length,
      sourceBytes:totals(src),recoveryBytes:totals(dst),
      passedIsolatedRestores:Number(b.passed_restores),unfinishedRestores:Number(b.unfinished_restores)
    },
    worker:worker||{reachable:false},
    email:email||{mx:false,spf:false,dmarc:false,dkimVerified:false,inboxDeliveryVerified:false},
    security:{authenticatedRolesVerified:false,tenantIsolationVerified:false,accessGateVerified:false},
    commercial:{
      billingOrders:Number(rows[0]?.orders||0),billingEvents:Number(rows[0]?.events||0),
      enabledPrices:Number(rows[0]?.prices||0),liveMerchantVerified:false,
      settlementReconciled:false,signedLiveWebhookVerified:false
    },
    api:health||{healthy:false},
    engine:{productionFullSizeWorkerTest:false,twoStageLiveScheduler:false,
      privacyAuditEscrow:false,atomicCutoverRollback:false},
    release:{approvedReviewedCommit:false,protectedDeployPass:false,
      postDeployRoleSmokePass:false,rollbackTestPass:false},
    tenant:{code:TENANT_CODE,licensed:tenant[0].license_status,
      licenseExpires:tenant[0].license_expires_at}
  };
  const assessment=evaluateReadiness(evidence);
  const report={schema:'edusentia-production-five-gates-readonly-v1',
    collected_at:new Date().toISOString(),...assessment,evidence};
  const filepath=process.env.PRODUCTION_FIVE_GATE_REPORT_PATH||'/tmp/edusentia-five-gate-evidence.json';
  if(filepath!=='/tmp/edusentia-five-gate-evidence.json')throw Error('Unsafe evidence path');
  fs.writeFileSync(filepath,JSON.stringify(report,null,2)+'\n',{mode:0o600});
  console.log(JSON.stringify({status:report.status,passed:report.passed_count,total:report.gate_count,
    archive_copy_match:evidence.backup.matchingArchive,
    restored:evidence.backup.passedIsolatedRestores,
    production_api_healthy:!!evidence.api.healthy,
    mail_dns:{mx:!!evidence.email.mx,spf:!!evidence.email.spf,dmarc:!!evidence.email.dmarc},
    payment:{orders:evidence.commercial.billingOrders,events:evidence.commercial.billingEvents,
      enabledPrices:evidence.commercial.enabledPrices,liveMode:evidence.worker?.mode||'unknown'},
    production_changed:false}));
  if(!evidence.backup.matchingArchive)process.exitCode=2;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  main().catch(err=>{
    console.error('Read-only five-gate check unavailable: '+String(err?.message||'unknown').slice(0,220));
    process.exitCode=1;
  });
}
