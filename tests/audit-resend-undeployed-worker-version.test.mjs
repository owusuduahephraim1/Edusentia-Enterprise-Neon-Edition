import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {auditUndeployedCandidate,assertAuditContext,assertSafeCandidate,
 normalizeBindings,selectCandidateVersion,deploymentVersionIds,
 CANDIDATE_WINDOW_START,STAGING_RUN}
 from '../scripts/audit-resend-undeployed-worker-version.mjs';

const VERSION='aaaabbbb-cccc-4444-9999-aaaaaaaaaaaa';
const ACTIVE='bbbbaaaa-cccc-4444-9999-bbbbbbbbbbbb';
const env={
 GITHUB_REPOSITORY:'owusuduahephraim1/Edusentia-Enterprise-Neon-Edition',
 GITHUB_REF:'refs/heads/main',GITHUB_EVENT_NAME:'workflow_dispatch',
 EDUSENTIA_AUDIT_ACTION:'AUDIT_ONLY',
 CLOUDFLARE_API_TOKEN:'x'.repeat(48),CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32)
};
const secret=['DATABASE_URL','PROVISIONER_DATABASE_URL','SESSION_PEPPER',
 'BOOTSTRAP_ADMIN_SECRET','TURNSTILE_SECRET','BACKUP_ENCRYPTION_KEY','BACKUP_SIGNING_SECRET',
 'RESEND_API_KEY','EMAIL_FROM'];
const plain={
 PAYSTACK_MODE:'disabled',
 PAYSTACK_LIVE_APPROVED:'false',
 BILLING_CHECKOUT_ENABLED:'false',
 SCHOOL_APPLICANT_LOGIN_ENABLED:'false'
};
const bindings=()=>Object.fromEntries([
 ...secret.map(name=>[name,{type:'secret_text'}]),
 ...Object.entries(plain).map(([name,text])=>[name,{type:'plain_text',text}]),
 ['OBJECTS',{type:'r2_bucket',bucket_name:'edusentia-enterprise-neon'}]
]);
const list={success:true,result:{items:[{id:VERSION,metadata:{created_on:'2026-12-08T06:26:22.000Z'}},
 {id:ACTIVE,metadata:{created_on:'2026-12-07T09:00:00.000Z'}}]}};
const details={success:true,result:{id:VERSION,resources:{bindings:bindings()}}};
const deployments={success:true,result:{deployments:[{id:'current',
 versions:[{version_id:ACTIVE,percentage:100}]}]}};
const settings={success:true,result:{bindings:[
 ...secret.filter(x=>x!=='RESEND_API_KEY'&&x!=='EMAIL_FROM').map(name=>({name,type:'secret_text'})),
 ...Object.entries(plain).map(([name,text])=>({name,type:'plain_text',text})),
 {name:'OBJECTS',type:'r2_bucket'}
]}};
function fakeHttp({version=details,listData=list,live=deployments,setting=settings}={}){
 let paths=[];
 const fetchImpl=async(url,args)=>{
  assert.equal(args.method,'GET');paths.push(url);
  const result=url.endsWith('/deployments')?live:
   url.endsWith('/settings')?setting:
   url.endsWith('/versions/'+VERSION)?version:listData;
  return {ok:true,status:200,json:async()=>result};
 };
 return {fetchImpl,paths};
}
test('guard only manual main audit with existing authorized Cloudflare account',()=>{
 assert.doesNotThrow(()=>assertAuditContext(env));
 for(const change of [
  {GITHUB_EVENT_NAME:'pull_request'},
  {GITHUB_REF:'refs/heads/staging'},
  {EDUSENTIA_AUDIT_ACTION:'DEPLOY'},
  {CLOUDFLARE_API_TOKEN:''},{CLOUDFLARE_ACCOUNT_ID:'wrong'}
 ])assert.throws(()=>assertAuditContext({...env,...change}));
});
test('only historical protected candidate in fixed timestamp window qualifies',()=>{
 assert.equal(selectCandidateVersion(list).id,VERSION);
 assert.ok(CANDIDATE_WINDOW_START.startsWith('2026-12-08'));
 assert.equal(STAGING_RUN,'48002167333');
 assert.throws(()=>selectCandidateVersion({success:true,result:{items:[]}}));
 assert.throws(()=>selectCandidateVersion({success:true,result:{items:[list.result.items[0],list.result.items[0]]}}));
});
test('safe binding map and array formats reject ambiguous objects or missing secrets',()=>{
 assert.equal(normalizeBindings(bindings()).length,14);
 assert.equal(normalizeBindings([{name:'RESEND_API_KEY',type:'secret_text'}]).length,1);
 assert.equal(assertSafeCandidate(details.result).secretBindingCount,9);
 assert.throws(()=>assertSafeCandidate({...details.result,resources:{bindings:{
  ...bindings(),RESEND_API_KEY:{type:'plain_text',text:'unsafe'}}}}));
 const missing={...bindings()};delete missing.BACKUP_SIGNING_SECRET;
 assert.throws(()=>assertSafeCandidate({...details.result,resources:{bindings:missing}}));
 const payments={...bindings(),PAYSTACK_MODE:{type:'plain_text',text:'live'}};
 assert.throws(()=>assertSafeCandidate({...details.result,resources:{bindings:payments}}));
 const noR2={...bindings()};delete noR2.OBJECTS;
 assert.throws(()=>assertSafeCandidate({...details.result,resources:{bindings:noR2}}));
});
test('deployed candidate is never misrepresented as undeployed',async()=>{
 assert.ok(deploymentVersionIds(deployments).has(ACTIVE));
 const liveCandidate={success:true,result:{deployments:[{id:'current',
 versions:[{version_id:VERSION,percentage:100}]}]}};
 await assert.rejects(()=>auditUndeployedCandidate({env,...fakeHttp({live:liveCandidate})}),/already serving/);
});
test('fail when active Worker already has email bindings or cannot identify version',async()=>{
 const current={...settings,result:{bindings:[...settings.result.bindings,
  {name:'RESEND_API_KEY',type:'secret_text'}]}};
 await assert.rejects(()=>auditUndeployedCandidate({env,...fakeHttp({setting:current})}),/unexpectedly contains/);
 await assert.rejects(()=>auditUndeployedCandidate({env,...fakeHttp({listData:{success:true,result:{items:[]}}})}),/unambiguously/);
});
test('read-only end-to-end test emits sanitized whitelist and only GET requests',async()=>{
 const f=fakeHttp();
 const result=await auditUndeployedCandidate({env,fetchImpl:f.fetchImpl});
 assert.equal(result.outcome,'PASS_UNDEPLOYED_CANDIDATE');
 assert.equal(result.candidate_version_id,VERSION);
 assert.equal(result.candidate_serving_production_traffic,false);
 assert.equal(result.candidate_secret_binding_count,9);
 assert.equal(result.actions_performed,'read-only GET requests');
 assert.equal(f.paths.length,4);
 assert.deepEqual(f.paths.map(x=>x.split('/').at(-1)),
  ['versions?per_page=100&page=1','deployments','settings',VERSION]);
 assert.ok(!JSON.stringify(result).includes(env.CLOUDFLARE_API_TOKEN));
});
test('workflow uses only read-only protected manual audit, no new Cloudflare secret',()=>{
 const y=readFileSync('.github/workflows/resend-undeployed-candidate-audit.yml','utf8');
 assert.match(y,/workflow_dispatch:/);
 assert.match(y,/name: edusentia-worker-production/);
 assert.match(y,/node scripts\/audit-resend-undeployed-worker-version\.mjs --audit/);
 assert.match(y,/AUDIT_ONLY/);
 assert.doesNotMatch(y,/^\s*push:/m);
 assert.doesNotMatch(y,/wrangler (?:deploy|secret|versions)|npm ci|secret put/);
 assert.doesNotMatch(y,/RESEND_API_KEY:.*\$\{\{\s*secrets\./);
 assert.doesNotMatch(y,/PAYSTACK_SECRET_KEY|NEON_DATABASE_URL|BACKUP_ENCRYPTION_KEY:/);
});
