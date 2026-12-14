// Diagnostic only: GET serving Worker source-module fingerprint and historical rollback descriptors.
// NEVER charges a payer, changes traffic, approves source parity or exercises a rollback.
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {attestMetadata} from './frihands-gh2-live-serving-baseline.mjs';
import {decodeCloudflareModule} from './fec-gh2-serving-module-parity.mjs';
import {attestCandidate, HASH as APPROVED_PRICE_HASH} from './public-ghs-candidate-metadata.mjs';
import {APPROVED_VERSION as PRIOR_PUBLIC_VERSION} from './public-ghs-postrelease-audit.mjs';
import {BASELINE_VERSION as PAYMENT_OFF_VERSION} from './frihands-gh2-build-frozen-candidate.mjs';

const OWNER='owusuduahephraim1';
const REPO=OWNER+'/Edusentia-Enterprise-Neon-Edition';
const WORKER='edusentia-enterprise-neon-api';
const ACTION='ATTEST_PAYMENT_SERVING_PROVENANCE_READONLY';
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const fail=code=>{throw Error('PAYMENT_SERVING_PROVENANCE_'+code);};
export function requireOwnerMain(env){
  if(env.GITHUB_REPOSITORY!==REPO||env.GITHUB_ACTOR!==OWNER||
     env.GITHUB_TRIGGERING_ACTOR!==OWNER||env.GITHUB_REF!=='refs/heads/main'||
     env.GITHUB_EVENT_NAME!=='workflow_dispatch'||
     env.PAYMENT_PROVENANCE_ACTION!==ACTION)fail('OWNER_PROTECTED_DISPATCH_REQUIRED');
  if(!UUID.test(String(env.EXPECTED_SERVING_VERSION||'')))fail('EXPLICIT_SERVING_VERSION_REQUIRED');
  if(!/^[0-9a-f]{32}$/i.test(String(env.CLOUDFLARE_ACCOUNT_ID||''))||
     String(env.CLOUDFLARE_API_TOKEN||'').length<20)fail('READ_ONLY_CLOUDFLARE_ACCESS_REQUIRED');
  return true;
}
export function versionMatchesDeployment(deployments,expected){
  const entries=Array.isArray(deployments)?deployments:deployments?.deployments;
  if(!Array.isArray(entries)||!entries.length)fail('NO_DEPLOYMENTS');
  const timestamps=entries.map(d=>Date.parse(d?.created_on));
  if(timestamps.some(t=>!Number.isFinite(t)))fail('MALFORMED_DEPLOYMENT_DATES');
  const current=entries.filter((_,i)=>timestamps[i]===Math.max(...timestamps));
  if(current.length!==1||!UUID.test(String(current[0].id||''))||
     current[0].versions?.length!==1||
     Number(current[0].versions[0].percentage)!==100)fail('AMBIGUOUS_TRAFFIC');
  const versionId=current[0].versions[0].version_id;
  if(!UUID.test(String(versionId||''))||versionId!==expected)fail('SERVING_VERSION_DRIFT');
  return {deploymentId:current[0].id,versionId};
}
export function moduleFingerprint(version,expected){
  if(version?.id!==expected||!Array.isArray(version.modules)||!version.modules.length)
    fail('SERVING_MODULE_INVENTORY_MISSING');
  const files=[];
  for(const mod of version.modules){
    const bytes=decodeCloudflareModule(mod);
    if(bytes===null)continue;
    files.push([String(mod.name||''),createHash('sha256').update(bytes).digest('hex')]);
  }
  if(!files.length||new Set(files.map(([name])=>name)).size!==files.length)
    fail('AMBIGUOUS_JAVASCRIPT_MODULES');
  files.sort(([a],[b])=>a.localeCompare(b));
  return {moduleCount:files.length,observedFingerprint:createHash('sha256')
    .update(JSON.stringify(files)).digest('hex'),sourceParityCertified:false};
}
export function attestRollbackInventory(baseline,priorPublic){
  if(baseline?.id!==PAYMENT_OFF_VERSION||priorPublic?.id!==PRIOR_PUBLIC_VERSION)
    fail('ROLLBACK_VERSION_IDENTITY_MISMATCH');
  if(!Array.isArray(baseline.bindings)||!Array.isArray(priorPublic.bindings))
    fail('ROLLBACK_BINDINGS_MISSING');
  const vars=new Map(baseline.bindings.map(b=>[b.name,b]));
  if(vars.size!==baseline.bindings.length||
     vars.get('BILLING_CHECKOUT_ENABLED')?.text!=='false'||
     vars.get('PAYSTACK_MODE')?.text!=='disabled'||
     vars.get('PAYSTACK_LIVE_APPROVED')?.text!=='false'||
     vars.get('PAYSTACK_WEBHOOK_SIGNING_MODE')?.text!=='disabled')
    fail('HISTORICAL_PAYMENT_OFF_BINDINGS_CHANGED');
  const prior=attestCandidate(priorPublic,baseline,{candidate:PRIOR_PUBLIC_VERSION});
  if(!prior.ok||!prior.secretsPreserved||!prior.publicPricesPinned)
    fail('HISTORICAL_LIVE_BINDINGS_CHANGED');
  return {paymentOffVersionPresent:true,priorLiveVersionPresent:true,
    priceDigestPinned:APPROVED_PRICE_HASH,rollbackExecutionTested:false};
}
export async function runReadOnly(env=process.env,{fetcher=fetch}={}){
  requireOwnerMain(env);
  const base='https://api.cloudflare.com/client/v4/accounts/'+env.CLOUDFLARE_ACCOUNT_ID;
  async function readJson(path){
    let response;
    try{response=await fetcher(base+path,{method:'GET',redirect:'error',
      headers:{Authorization:'Bearer '+env.CLOUDFLARE_API_TOKEN,Accept:'application/json'},
      signal:AbortSignal.timeout(20000)});}catch{fail('CLOUDFLARE_READ_FAILED');}
    if(response?.status!==200)fail('CLOUDFLARE_READ_HTTP_FAILED');
    const data=await response.json().catch(()=>null);
    if(data?.success!==true||!data.result)fail('CLOUDFLARE_UNTRUSTED_RESPONSE');
    return data.result;
  }
  const deploymentPath='/workers/scripts/'+WORKER+'/deployments';
  const first=await readJson(deploymentPath);
  const serving=versionMatchesDeployment(first,env.EXPECTED_SERVING_VERSION);
  const versionPath=id=>'/workers/workers/'+WORKER+'/versions/'+id;
  const [active,withModules,paymentOff,prior,secrets]=await Promise.all([
    readJson(versionPath(serving.versionId)),
    readJson(versionPath(serving.versionId)+'?include=modules'),
    readJson(versionPath(PAYMENT_OFF_VERSION)),
    readJson(versionPath(PRIOR_PUBLIC_VERSION)),
    readJson('/workers/scripts/'+WORKER+'/secrets')
  ]);
  const current=attestMetadata(first,active,secrets);
  if(!current.observedLiveCheckout||!current.approvedPriceBindingPinned||
     current.versionId!==serving.versionId)fail('CURRENT_PAYMENT_PROFILE_UNATTESTED');
  const module=moduleFingerprint(withModules,serving.versionId);
  const rollback=attestRollbackInventory(paymentOff,prior);
  const second=versionMatchesDeployment(await readJson(deploymentPath),serving.versionId);
  if(serving.deploymentId!==second.deploymentId)fail('TRAFFIC_CHANGED_DURING_READ');
  return {ok:true,servingVersion:serving.versionId,traffic:100,
    ...module,...rollback,noWrites:true,noPaystackRequests:true,
    currentWebhookDeliveryCertified:false};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  try{
    const r=await runReadOnly();
    console.log('PAYMENT_SERVING_PROVENANCE_GET_ONLY_DIAGNOSTIC_COMPLETE');
    console.log('Serving Worker version: '+r.servingVersion+' (100% stable)');
    console.log('Observed JavaScript inventory SHA-256: '+r.observedFingerprint);
    console.log('Rollback target versions present and metadata-consistent: PASS');
    console.log('SOURCE PARITY TO OWNER-APPROVED BUNDLE: NOT CERTIFIED');
    console.log('ROLLBACK EXECUTION AND PROVIDER WEBHOOK ON THIS VERSION: NOT CERTIFIED');
    console.log('No Cloudflare, Paystack, Neon or customer modifications.');
    if(process.env.GITHUB_STEP_SUMMARY){
      const {appendFileSync}=await import('node:fs');
      appendFileSync(process.env.GITHUB_STEP_SUMMARY,
        '### Read-only serving Worker inventory (diagnostic, NOT release approval)\n'+
        '- Exactly 100% serving: `'+r.servingVersion+'` (stable across two reads)\n'+
        '- JavaScript inventory SHA-256: `'+r.observedFingerprint+'` (observation only, not verified source parity)\n'+
        '- Original payment-off and prior public-live version metadata: PRESENT\n'+
        '- Source provenance and **executed** emergency rollback: NOT CERTIFIED\n'+
        '- Provider-origin webhook delivery on this serving version: NOT CERTIFIED\n'+
        '- No write, charge, traffic change, email or credential mutation.\n');
    }
  }catch(e){console.error('::error::'+String(e?.message||'UNVERIFIED').slice(0,145));process.exitCode=1;}
}
