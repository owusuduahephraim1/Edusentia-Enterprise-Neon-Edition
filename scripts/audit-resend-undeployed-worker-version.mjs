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
export function deploymentVersionIds(json){
 if(json?.success!==true)throw Error('Cannot audit Cloudflare deployed traffic');
 const r=json.result;
 const deployments=Array.isArray(r)?r:Array.isArray(r?.deployments)?r.deployments:null;
 if(!Array.isArray(deployments)||deployments.length===0)
   throw Error('Cloudflare has no verifiable current deployment');
 const ids=new Set();
 for(const dep of deployments){
  if(!Array.isArray(dep.versions)||!dep.versions.length)
   throw Error('Unverifiable deployed-version proportions');
  for(const version of dep.versions){
   if(!/^[0-9a-f-]{36}$/i.test(String(version?.version_id||'')) ||
     !Number.isFinite(Number(version?.percentage)))
     throw Error('Unknown deployed version or percentage');
   if(Number(version.percentage)>0)ids.add(version.version_id);
  }
 }
 if(!ids.size)throw Error('Cloudflare has no deployed traffic versions');
 return ids;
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
export async function auditUndeployedCandidate({env=process.env,fetchImpl=fetch}={}){
 assertAuditContext(env);
 const root='https://api.cloudflare.com/client/v4/accounts/'+env.CLOUDFLARE_ACCOUNT_ID+
   '/workers/scripts/'+WORKER;
 const [versions,deployed,liveSettings]=await Promise.all([
  getJson(root+'/versions?per_page=100&page=1',env,fetchImpl),
  getJson(root+'/deployments',env,fetchImpl),
  getJson(root+'/settings',env,fetchImpl)]);
 const v=selectCandidateVersion(versions);
 const active=deploymentVersionIds(deployed);
 if(active.has(v.id))throw Error('Candidate is already serving live production traffic');
 const live=liveSettings?.result?.bindings;
 if(!Array.isArray(live))throw Error('Active Worker bindings cannot be verified');
 const liveNames=new Map(live.map(x=>[x.name,x.type]));
 if(liveNames.has('RESEND_API_KEY')||liveNames.has('EMAIL_FROM'))
   throw Error('Live Worker unexpectedly contains the candidate email bindings');
 for(const name of REQUIRED)
  if(liveNames.get(name)!=='secret_text')
   throw Error('Original deployed Worker essential secrets not preserved: '+name);
 const detail=await getJson(root+'/versions/'+v.id,env,fetchImpl);
 const result=assertSafeCandidate(detail.result);
 if(result.id!==v.id)throw Error('Cloudflare version identity mismatch');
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
  active_worker_email_bindings_absent:true,
  candidate_serving_production_traffic:false,
  secret_values_read_or_logged:false,
  actions_performed:'read-only GET requests',
  commercial_release_status:'NO_GO'
 };
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(process.argv[2]!=='--audit')throw Error('Explicit --audit required');
 auditUndeployedCandidate().then(x=>console.log(JSON.stringify(x,null,2)))
 .catch(()=>{console.error('Cloudflare version audit FAILED CLOSED. No changes made. Review Cloudflare Versions privately.');process.exitCode=1;});
}
