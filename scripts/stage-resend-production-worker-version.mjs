#!/usr/bin/env node
/**
 * Owner-approved, protected GitHub Actions job: add Resend sender and secret
 * ONLY to a NEW, UNDEPLOYED Cloudflare Worker version.
 *
 * Never: wrangler deploy, wrangler secret put, versions deploy, prod SQL,
 * payment toggles, applicant activation, logs of secret values.
 */
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

export const WORKER='edusentia-enterprise-neon-api';
export const REPO='owusuduahephraim1/Edusentia-Enterprise-Neon-Edition';
export const SENDER='Edusentia <no-reply@notify.edusentia.com>';
const MUST_EXIST=['DATABASE_URL','PROVISIONER_DATABASE_URL','SESSION_PEPPER',
  'BOOTSTRAP_ADMIN_SECRET','TURNSTILE_SECRET','BACKUP_ENCRYPTION_KEY','BACKUP_SIGNING_SECRET'];

export function assertAuthorizedContext(env){
  if(env.GITHUB_REPOSITORY!==REPO ||
    env.GITHUB_REF!=='refs/heads/main' ||
    env.GITHUB_EVENT_NAME!=='workflow_dispatch' ||
    env.EDUSENTIA_STAGE_ACTION!=='CREATE_UNDEPLOYED_VERSION')
    throw Error('Only explicit protected main-branch candidate preparation is allowed');
  if(!/^[0-9]{8,20}$/.test(String(env.GITHUB_RUN_ID||'')) ||
     !/^[0-9a-f]{40}$/i.test(String(env.GITHUB_SHA||'')))
    throw Error('Missing reviewed GitHub run or exact commit identity');
  if(!/^[a-f0-9]{32}$/i.test(String(env.CLOUDFLARE_ACCOUNT_ID||'')) ||
    String(env.CLOUDFLARE_API_TOKEN||'').length<20)
    throw Error('Existing protected Cloudflare credentials are unavailable');
  if(!/^re_[A-Za-z0-9_-]{8,}$/.test(String(env.RESEND_API_KEY||'')))
    throw Error('Protected sending-only Resend key is unavailable or invalid');
}
export function assertSafeProductionSettings(value){
  if(value?.success!==true||!Array.isArray(value?.result?.bindings))
    throw Error('Cannot verify existing live Worker settings');
  const b=value.result.bindings;
  const secretNames=new Set(b.filter(x=>x?.type==='secret_text').map(x=>x.name));
  const missing=MUST_EXIST.filter(x=>!secretNames.has(x));
  if(missing.length)throw Error('Required protected production secret bindings missing; no version created');
  if(b.some(x=>x.name==='RESEND_API_KEY'||x.name==='EMAIL_FROM'))
    throw Error('Existing production email bindings differ from expected baseline; review before staging');
  const plain=(k)=>b.find(x=>x.name===k&&x.type==='plain_text')?.text;
  if(plain('PAYSTACK_MODE')!=='disabled' ||
     plain('PAYSTACK_LIVE_APPROVED')!=='false' ||
     plain('BILLING_CHECKOUT_ENABLED')!=='false' ||
     plain('SCHOOL_APPLICANT_LOGIN_ENABLED')==='true')
    throw Error('Unexpected live commercial or onboarding flags; candidate preparation blocked');
  return {requiredSecretNamesChecked:MUST_EXIST.length,
    paystackDisabled:true,registrationDisabled:true};
}
export function summarizeDeployments(payload){
  if(payload?.success!==true)throw Error('Cannot inspect deployed Worker versions');
  const r=payload.result;
  const deployments=Array.isArray(r)?r:Array.isArray(r?.deployments)?r.deployments:null;
  if(!deployments||deployments.length===0)throw Error('No deployed production version available to verify');
  const trimmed=deployments.map(d=>({
    id:String(d.id||''),
    versions:(d.versions||[]).map(v=>({
      version_id:String(v.version_id||''),
      percentage:Number(v.percentage)
    }))
  }));
  if(trimmed.some(d=>!d.id||!d.versions.length||d.versions.some(v=>!v.version_id||!Number.isFinite(v.percentage))))
    throw Error('Ambiguous deployed version evidence, refuse candidate mutation');
  return createHash('sha256').update(JSON.stringify(trimmed)).digest('hex');
}
async function cloudflareJson(url,env,fetchImpl){
  const response=await fetchImpl(url,{headers:{
    authorization:'Bearer '+env.CLOUDFLARE_API_TOKEN
  },signal:AbortSignal.timeout(25000)});
  if(!response.ok)throw Error('Cloudflare read-only preflight HTTP '+response.status);
  const json=await response.json();
  if(json?.success!==true)throw Error('Cloudflare read-only preflight refused');
  return json;
}
export async function prepareUndeployedVersion({
  env=process.env,fetchImpl=fetch,spawnImpl=spawnSync
}={}){
  assertAuthorizedContext(env);
  const root='https://api.cloudflare.com/client/v4/accounts/'+
    env.CLOUDFLARE_ACCOUNT_ID+'/workers/scripts/'+WORKER;
  const settings=await cloudflareJson(root+'/settings',env,fetchImpl);
  const invariants=assertSafeProductionSettings(settings);
  const before=summarizeDeployments(await cloudflareJson(root+'/deployments',env,fetchImpl));

  // Both bindings must be created IN ONE CANDIDATE version, not consecutive
  // secret-put versions. Capture all CLI stdout/stderr without echoing them.
  const payload=JSON.stringify({RESEND_API_KEY:env.RESEND_API_KEY,EMAIL_FROM:SENDER});
  const args=['--no-install','wrangler','versions','secret','bulk',
    '--name',WORKER,'--message','Protected Resend candidate (undeployed); GitHub run '+
      env.GITHUB_RUN_ID,'--tag','edusentia-resend-'+env.GITHUB_SHA.slice(0,8)];
  const child=spawnImpl('npx',args,{
    cwd:'worker',env:{...env,CI:'true'},input:payload,encoding:'utf8',
    maxBuffer:1024*1024,timeout:180000,
    stdio:['pipe','pipe','pipe']
  });
  // The CLI's raw response is never printed. If the process failed, check
  // Cloudflare Versions manually before retrying: result may be ambiguous.
  if(child?.status!==0||child.error)
    throw Error('Candidate creation outcome unknown or refused; inspect Cloudflare Worker Versions manually; do not auto-retry');
  const after=summarizeDeployments(await cloudflareJson(root+'/deployments',env,fetchImpl));
  if(after!==before)
    throw Error('Unexpected live deployment change detected; stop and follow production incident process');
  return {
    schema:'edusentia-resend-undeployed-candidate-v1',
    reviewed_git_sha:env.GITHUB_SHA,
    source_run_id:env.GITHUB_RUN_ID,
    worker:WORKER,
    candidate_created:true,
    deployed_traffic_unchanged:true,
    original_required_secret_names_preserved_by_preflight:invariants.requiredSecretNamesChecked,
    no_payment_or_applicant_switch_changes:true,
    no_production_release_approved:true,
    sender_binding_type:'secret_text',
    no_secret_values_logged:true
  };
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const flag=process.argv[2];
  if(flag!=='--prepare')throw Error('Explicit --prepare required');
  prepareUndeployedVersion().then(v=>{
    console.log(JSON.stringify(v));
    console.log('UNDEPLOYED candidate only. No Worker traffic was shifted. No live email workflow activated.');
  }).catch(()=>{
    // Never print error.stack, child stdout/stderr or potentially sensitive
    // provider bodies. The operator should inspect only redacted CI evidence.
    console.error('Candidate preparation NOT CERTIFIED. Inspect protected run and Cloudflare deployments manually. No auto retry.');
    process.exitCode=1;
  });
}
