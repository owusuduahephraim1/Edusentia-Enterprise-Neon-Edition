#!/usr/bin/env node
/**
 * Read-only Cloudflare audit: identify the 2026-12-08 06:26Z protected
 * Resend candidate and prove it remains UNDEPLOYED with expected bindings.
 *
 * Only GET Cloudflare; never log API responses, secret material, or raw errors.
 */
import {pathToFileURL} from 'node:url';
export const WORKER='edusentia-enterprise-neon-api';
export const REPO='owusuduahephraim1/Edusentia-Enterprise-Neon-Edition';
export const STAGING_RUN='48002167333';
export const CANDIDATE_WINDOW_START='2026-12-08T06:26:10.000Z';
export const CANDIDATE_WINDOW_END='2026-12-08T06:27:45.000Z';
const REQUIRED=['DATABASE_URL','PROVISIONER_DATABASE_URL','SESSION_PEPPER',
'BOOTSTRAP_ADMIN_SECRET','TURNSTILE_SECRET','BACKUP_ENCRYPTION_KEY','BACKUP_SIGNING_SECRET'];

export function assertAuditContext(env){
 if(env.GITHUB_REPOSITORY!==REPO || env.GITHUB_REF!=='refs/heads/main' ||
    env.GITHUB_EVENT_NAME!=='workflow_dispatch' ||
    env.EDUSENTIA_AUDIT_ACTION!=='AUDIT_ONLY' ||
    !/^[a-f0-9]{32}$/i.test(String(env.CLOUDFLARE_ACCOUNT_ID||'')) ||
    String(env.CLOUDFLARE_API_TOKEN||'').length<20)
   throw Error('Authorized main-branch read-only Cloudflare audit guard failed');
}
export function normalizeBindings(raw){
 if(Array.isArray(raw)){
  if(raw.some(x=>!x || typeof x.name!=='string'||typeof x.type!=='string'))
    throw Error('Ambiguous Cloudflare binding array');
  return raw.map(x=>({name:x.name,type:x.type,
    text:x.type==='plain_text'?x.text:undefined}));
 }
 if(!raw || typeof raw!=='object')throw Error('Worker version binding metadata unavailable');
 const entries=Object.entries(raw);
 if(!entries.length)throw Error('Worker version returned no binding metadata');
 const out=[];
 for(const [name,item] of entries){
  if(!item || typeof item!=='object'||typeof item.type!=='string')
    throw Error('Unexpected Cloudflare version binding representation');
  out.push({name,type:item.type,text:item.type==='plain_text'?item.text:undefined});
 }
 return out;
}
export function assertSafeCandidate(version){
 const id=String(version?.id||'');
 if(!/^[0-9a-f-]{36}$/i.test(id))throw Error('Candidate version ID is invalid');
 const b=normalizeBindings(version?.resources?.bindings);
 const names=new Map(b.map(x=>[x.name,x]));
 if(names.size!==b.length)throw Error('Duplicate Worker binding names');
 for(const name of [...REQUIRED,'RESEND_API_KEY','EMAIL_FROM']){
  if(names.get(name)?.type!=='secret_text')
    throw Error('Required candidate Worker secret binding missing or non-secret: '+name);
 }
 const plain=(name)=>names.get(name);
 for(const [name,expected] of [['PAYSTACK_MODE','disabled'],['PAYSTACK_LIVE_APPROVED','false'],
   ['BILLING_CHECKOUT_ENABLED','false']]){
  if(plain(name)?.type!=='plain_text' || plain(name)?.text!==expected)
    throw Error('Candidate changed protected commercial switch: '+name);
 }
 if(plain('SCHOOL_APPLICANT_LOGIN_ENABLED')?.text==='true' ||
   (names.has('SCHOOL_APPLICANT_LOGIN_ENABLED') &&
    plain('SCHOOL_APPLICANT_LOGIN_ENABLED')?.text!=='false'))
  throw Error('Candidate applicant login flag must not be enabled');
 if(names.get('OBJECTS')?.type!=='r2_bucket')
   throw Error('Candidate original R2 bucket binding missing');
 return {id,secretBindingCount:b.filter(x=>x.type==='secret_text').length};
}
/**
 * The /deployments API returns deployment HISTORY. Only the latest
 * deployment's version(s) may currently receive traffic. Verify chronology
 * explicitly instead of assuming that the first array item is current.
 */
export function currentDeploymentSnapshot(json){
 if(json?.success!==true)throw Error('Cannot audit Cloudflare deployed traffic');
 const r=json.result;
 const deployments=Array.isArray(r)?r:Array.isArray(r?.deployments)?r.deployments:null;
 if(!deployments?.length)throw Error('Cloudflare has no verifiable current deployment');
 let current=deployments[0];
 if(deployments.length>1){
  const ranked=deployments.map(d=>({d,ts:Date.parse(d?.created_on||'')}));
  if(ranked.some(x=>!Number.isFinite(x.ts)))
   throw Error('Cannot determine newest deployment chronology');
  ranked.sort((a,b)=>b.ts-a.ts);
  if(ranked[0].ts===ranked[1].ts)
   throw Error('Cannot determine newest deployment chronology');
  current=ranked[0].d;
 }
 if(!current?.id || !Array.isArray(current.versions) || !current.versions.length)
  throw Error('Unverifiable deployed-version proportions');
 const versionIds=new Set(), versions=[];
 let total=0;
 for(const v of current.versions){
  const percentage=Number(v?.percentage), version_id=String(v?.version_id||'');
  if(!/^[0-9a-f-]{36}$/i.test(version_id) ||
     !Number.isFinite(percentage) || percentage<0 || percentage>100 ||
     versionIds.has(version_id))
   throw Error('Unknown deployed version or percentage');
  versionIds.add(version_id);
  total+=percentage;
  // Include even a 0% version: version overrides can route to it.
  versions.push({version_id,percentage});
 }
 if(Math.abs(total-100)>0.001)
  throw Error('Unverifiable deployed-version proportions');
 versions.sort((a,b)=>a.version_id.localeCompare(b.version_id));
 return {deployment_id:String(current.id),versions};
}
export function deploymentVersionIds(json){
 return new Set(currentDeploymentSnapshot(json).versions.map(v=>v.version_id));
}
export function assertSafeLiveVersion(version,expectedVersionId,emailPolicy='absent'){
 if(!['absent','protected-pair'].includes(emailPolicy))throw Error('Invalid live email binding policy');
 if(version?.id!==expectedVersionId)
  throw Error('Active Worker version identity mismatch');
 const b=normalizeBindings(version?.resources?.bindings);
 const names=new Map(b.map(x=>[x.name,x]));
 if(names.size!==b.length)
  throw Error('Active Worker bindings cannot be verified');
 if(emailPolicy==='protected-pair' && ['RESEND_API_KEY','EMAIL_FROM'].some(name=>names.get(name)?.type!=='secret_text'))
  throw Error('Protected live email binding pair missing or incorrectly typed');
 if(emailPolicy==='absent' && (names.has('RESEND_API_KEY')||names.has('EMAIL_FROM')))
  throw Error('Worker unexpectedly contains the candidate email bindings');
 for(const name of REQUIRED)
  if(names.get(name)?.type!=='secret_text')
   throw Error('Original deployed Worker essential secrets not preserved: '+name);
 for(const [name,value] of [['PAYSTACK_MODE','disabled'],['PAYSTACK_LIVE_APPROVED','false'],
   ['BILLING_CHECKOUT_ENABLED','false']]){
  if(names.get(name)?.type!=='plain_text'||names.get(name)?.text!==value)
   throw Error('Active Worker protected commercial flags unexpected: '+name);
 }
 if(names.has('SCHOOL_APPLICANT_LOGIN_ENABLED') && (names.get('SCHOOL_APPLICANT_LOGIN_ENABLED').type!=='plain_text' || names.get('SCHOOL_APPLICANT_LOGIN_ENABLED').text!=='false'))
  throw Error('Active Worker public applicant login unexpectedly enabled');
 if(names.get('OBJECTS')?.type!=='r2_bucket')
  throw Error('Active Worker original R2 binding missing');
 return {id:expectedVersionId,checkedOriginalSecretBindings:REQUIRED.length};
}
export function selectCandidateVersion(list,whenStart=CANDIDATE_WINDOW_START,whenEnd=CANDIDATE_WINDOW_END){
 if(list?.success!==true||!Array.isArray(list?.result?.items))
   throw Error('Cloudflare version list unavailable');
 const min=Date.parse(whenStart),max=Date.parse(whenEnd);
 const candidates=list.result.items.filter(v=>{
  const t=Date.parse(v?.metadata?.created_on||'');
  return Number.isFinite(t)&&t>=min&&t<=max;
 });
 if(candidates.length!==1 || !/^[0-9a-f-]{36}$/i.test(String(candidates[0].id||'')))
   throw Error('Cannot unambiguously identify the staged candidate created by the protected Actions run');
 return candidates[0];
}
async function getJson(url,env,fetchImpl){
 const res=await fetchImpl(url,{method:'GET',headers:{authorization:'Bearer '+env.CLOUDFLARE_API_TOKEN},
  signal:AbortSignal.timeout(25000)});
 if(!res.ok)throw Error('Read-only Cloudflare API returned HTTP '+res.status);
 const json=await res.json();
 if(json?.success!==true)throw Error('Cloudflare audit metadata unavailable');
 return json;
}

export const AUDIT_PHASES=Object.freeze([
 'authorization','versions-list','deployments-list','candidate-select',
 'deployment-match','active-version-get','active-worker-bindings',
 'candidate-version-get','candidate-version-bindings','deployment-recheck'
]);
export function safeAuditFailureCode(error){
 const message=String(error?.message||'');
 const http=/^Read-only Cloudflare API returned HTTP ([1-5][0-9]{2})$/.exec(message);
 if(http)return 'HTTP_'+http[1];
 if(message==='Cloudflare audit metadata unavailable')return 'API_UNSUCCESSFUL';
 if(message==='Cloudflare version list unavailable')return 'VERSION_LIST_SCHEMA';
 if(message.startsWith('Cannot unambiguously identify the staged candidate'))return 'CANDIDATE_NOT_UNIQUE';
 if(message.includes('already serving live production traffic'))return 'CANDIDATE_ALREADY_DEPLOYED';
 if(message==='Invalid live email binding policy')return 'LIVE_EMAIL_POLICY_INVALID';
 if(message==='Protected live email binding pair missing or incorrectly typed')return 'LIVE_EMAIL_PAIR_INVALID';
 if(message.includes('Worker unexpectedly contains the candidate email bindings'))return 'LIVE_EMAIL_BINDINGS_UNEXPECTED';
 if(message.includes('Original deployed Worker essential secrets not preserved'))return 'LIVE_REQUIRED_SECRETS_MISSING';
 if(message.includes('Active Worker bindings cannot be verified')||
    message.includes('Active Worker version identity mismatch')||
    message.includes('Worker version binding metadata unavailable') &&
    !message.includes('Candidate'))
   return 'LIVE_SETTINGS_SCHEMA';
 if(message.includes('Active Worker protected commercial flags unexpected')||
    message.includes('Active Worker public applicant login unexpectedly enabled')||
    message.includes('Active Worker original R2 binding missing'))
   return 'LIVE_BINDINGS_INVARIANT';
 if(message.includes('Traffic deployment changed during read-only audit'))
   return 'DEPLOYMENT_CHANGED_DURING_AUDIT';
 if(message.includes('Unverifiable deployed-version')||
    message.includes('Unknown deployed version')||
    message.includes('Cloudflare has no verifiable current deployment')||
    message.includes('Cloudflare has no deployed traffic versions')||
    message.includes('Cannot audit Cloudflare deployed traffic')||
    message.includes('Cannot determine newest deployment chronology'))return 'DEPLOYMENTS_SCHEMA';
 if(message.includes('Worker version binding metadata unavailable')||
    message.includes('Ambiguous Cloudflare binding')||
    message.includes('Unexpected Cloudflare version binding')||
    message.includes('Worker version returned no binding metadata')||
    message.includes('Duplicate Worker binding names'))return 'CANDIDATE_BINDINGS_SCHEMA';
 if(message.includes('Required candidate Worker secret binding')||
    message.includes('Candidate changed protected commercial switch')||
    message.includes('Candidate applicant login flag')||
    message.includes('Candidate original R2 bucket binding missing'))return 'CANDIDATE_BINDINGS_INVARIANT';
 if(message.includes('version ID is invalid')||
    message.includes('Cloudflare version identity mismatch'))return 'CANDIDATE_VERSION_ID_INVALID';
 if(message.includes('fetch failed')||
    message.includes('Timeout')||
    message.includes('aborted'))return 'TRANSPORT_ERROR';
 if(message.includes('Authorized main-branch read-only Cloudflare audit guard failed'))return 'OWNER_AUTHORIZATION_FAILED';
 return 'UNCLASSIFIED_SAFE_FAILURE';
}
export async function auditUndeployedCandidate({env=process.env,fetchImpl=fetch}={}){
 let phase='authorization';
 try{
  assertAuditContext(env);
  const root='https://api.cloudflare.com/client/v4/accounts/'+env.CLOUDFLARE_ACCOUNT_ID+
    '/workers/scripts/'+WORKER;
  phase='versions-list';
  const versions=await getJson(root+'/versions?per_page=100&page=1',env,fetchImpl);
  phase='deployments-list';
  const deployed=await getJson(root+'/deployments',env,fetchImpl);
  phase='candidate-select';
  const v=selectCandidateVersion(versions);
  phase='deployment-match';
  const initialSnapshot=currentDeploymentSnapshot(deployed);
  const active=new Set(initialSnapshot.versions.map(x=>x.version_id));
  if(active.has(v.id))throw Error('Candidate is already serving live production traffic');
  // Do NOT consult the unversioned /settings API to infer live bindings:
  // an undeployed upload can change "latest script settings" while the
  // deployment continues to serve an older version. Query explicit IDs.
  phase='active-version-get';
  const emailPolicy=env.EDUSENTIA_EXPECTED_LIVE_EMAIL_BINDINGS ?? 'absent';
  let verifiedLive=0;
  for(const activeId of active){
   const liveDetail=await getJson(root+'/versions/'+activeId,env,fetchImpl);
   phase='active-worker-bindings';
   assertSafeLiveVersion(liveDetail.result,activeId,emailPolicy);
   verifiedLive++;
   phase='active-version-get';
  }
  phase='candidate-version-get';
  const detail=await getJson(root+'/versions/'+v.id,env,fetchImpl);
  phase='candidate-version-bindings';
  const result=assertSafeCandidate(detail.result);
  if(result.id!==v.id)throw Error('Cloudflare version identity mismatch');
  phase='deployment-recheck';
  const after=await getJson(root+'/deployments',env,fetchImpl);
  const afterSnapshot=currentDeploymentSnapshot(after);
  if(JSON.stringify(afterSnapshot)!==JSON.stringify(initialSnapshot))
   throw Error('Traffic deployment changed during read-only audit');
  if(deploymentVersionIds(after).has(v.id))
   throw Error('Candidate is already serving live production traffic');
  return {
   outcome:'PASS_UNDEPLOYED_CANDIDATE',
   protected_staging_run_id:STAGING_RUN,
   cloudflare_worker:WORKER,
   candidate_version_id:v.id,
   candidate_created_at:v.metadata.created_on,
   candidate_secret_binding_count:result.secretBindingCount,
   candidate_resend_secret_present:true,
   candidate_email_from_secret_present:true,
   original_worker_secrets_present:true,
   staged_payments_and_onboarding_disabled:true,
   active_worker_email_bindings_absent:emailPolicy==='absent',
   active_worker_email_binding_policy:emailPolicy,
   active_deployment_versions:initialSnapshot.versions,
   active_deployed_versions_inspected:verifiedLive,
   active_deployment_stable_after_recheck:true,
   candidate_serving_production_traffic:false,
   secret_values_read_or_logged:false,
   actions_performed:'read-only GET requests',
   commercial_release_status:'NO_GO'
  };
 }catch(error){
  // Never include raw Cloudflare JSON, response errors, URLs, headers or key.
  // Log only an allowlisted checkpoint and machine-classified failure code.
  if(!AUDIT_PHASES.includes(phase))phase='authorization';
  throw Error('AUDIT_FAILED stage='+phase+' reason='+safeAuditFailureCode(error));
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(process.argv[2]!=='--audit')throw Error('Explicit --audit required');
 auditUndeployedCandidate().then(x=>console.log(JSON.stringify(x,null,2)))
 .catch(error=>{
  const s=String(error?.message||'');
  if(/^AUDIT_FAILED stage=[a-z-]+ reason=[A-Z0-9_]+$/.test(s))
   console.error(s);
  else console.error('AUDIT_FAILED stage=authorization reason=UNCLASSIFIED_SAFE_FAILURE');
  console.error('Read-only verification failed. No Worker settings, versions or deployments were modified.');
  process.exitCode=1;
 });
}
