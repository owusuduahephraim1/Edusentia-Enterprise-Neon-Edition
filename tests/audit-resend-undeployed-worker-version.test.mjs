import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {auditUndeployedCandidate,assertAuditContext,assertSafeCandidate,
 normalizeBindings,selectCandidateVersion,deploymentVersionIds,currentDeploymentSnapshot,assertSafeLiveVersion,
 CANDIDATE_WINDOW_START,STAGING_RUN,safeAuditFailureCode,AUDIT_PHASES}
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
const currentBindings=()=>{
 const b=bindings();
 delete b.RESEND_API_KEY;
 delete b.EMAIL_FROM;
 return b;
};
const deployedDetail={success:true,result:{id:ACTIVE,resources:{bindings:currentBindings()}}};
function fakeHttp({version=details,listData=list,live=deployments,
 activeVersion=deployedDetail,liveAfter=null}={}){
 const paths=[];
 let deploymentCalls=0;
 const fetchImpl=async(url,args)=>{
  assert.equal(args.method,'GET');
  paths.push(url);
  let result;
  if(url.endsWith('/deployments')){
   deploymentCalls++;
   result=deploymentCalls>1&&liveAfter?liveAfter:live;
  }else if(url.endsWith('/versions/'+ACTIVE))result=activeVersion;
  else if(url.endsWith('/versions/'+VERSION))result=version;
  else if(url.includes('/versions?'))result=listData;
  else throw Error('Unexpected mock Cloudflare endpoint');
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
 await assert.rejects(()=>auditUndeployedCandidate({env,...fakeHttp({live:liveCandidate})}),/AUDIT_FAILED stage=deployment-match reason=CANDIDATE_ALREADY_DEPLOYED/);
});
test('fail when explicitly deployed version has email bindings or candidate is missing',async()=>{
 const liveWithEmail={...deployedDetail,result:{...deployedDetail.result,
  resources:{bindings:bindings()}}};
 await assert.rejects(()=>auditUndeployedCandidate({env,...fakeHttp({activeVersion:liveWithEmail})}),
  /AUDIT_FAILED stage=active-worker-bindings reason=LIVE_EMAIL_BINDINGS_UNEXPECTED/);
 await assert.rejects(()=>auditUndeployedCandidate({
  env,...fakeHttp({listData:{success:true,result:{items:[]}}})
 }),/AUDIT_FAILED stage=candidate-select reason=CANDIDATE_NOT_UNIQUE/);
});
test('script-level latest settings are NOT evidence of deployed version bindings',async()=>{
 const f=fakeHttp();
 const result=await auditUndeployedCandidate({env,fetchImpl:f.fetchImpl});
 assert.equal(result.outcome,'PASS_UNDEPLOYED_CANDIDATE');
 assert.ok(f.paths.every(x=>!x.endsWith('/settings')));
 assert.ok(f.paths.some(x=>x.endsWith('/versions/'+ACTIVE)));
 assert.ok(f.paths.some(x=>x.endsWith('/versions/'+VERSION)));
 assert.equal(result.active_deployed_versions_inspected,1);
 assert.equal(result.active_deployment_stable_after_recheck,true);
});
test('zero-percent override version is still in deployment and must never be certified undeployed',async()=>{
 const overridden={success:true,result:{deployments:[{
  id:'deployment-with-override',
  versions:[{version_id:ACTIVE,percentage:100},{version_id:VERSION,percentage:0}]
 }]}};
 assert.ok(deploymentVersionIds(overridden).has(VERSION));
 await assert.rejects(()=>auditUndeployedCandidate({env,...fakeHttp({live:overridden})}),
  /AUDIT_FAILED stage=deployment-match reason=CANDIDATE_ALREADY_DEPLOYED/);
});
test('select only current deployment rather than any historical deployment',()=>{
 const historical={success:true,result:{deployments:[
  {id:'old',created_on:'2026-12-01T00:00:00Z',versions:[{version_id:VERSION,percentage:100}]},
  {id:'new',created_on:'2026-12-08T06:20:00Z',versions:[{version_id:ACTIVE,percentage:100}]}
 ]}};
 assert.equal(currentDeploymentSnapshot(historical).deployment_id,'new');
 assert.deepEqual([...deploymentVersionIds(historical)],[ACTIVE]);
 assert.throws(()=>currentDeploymentSnapshot({success:true,result:{deployments:[
  {id:'a',versions:[{version_id:ACTIVE,percentage:100}]},
  {id:'b',versions:[{version_id:VERSION,percentage:100}]}
 ]}}),/chronology/);
});
test('fail closed if active deployment changes after binding verification',async()=>{
 const changed={success:true,result:{deployments:[{id:'changed',versions:[{version_id:ACTIVE,percentage:100}]}]}};
 await assert.rejects(()=>auditUndeployedCandidate({env,...fakeHttp({liveAfter:changed})}),
  /AUDIT_FAILED stage=deployment-recheck reason=DEPLOYMENT_CHANGED_DURING_AUDIT/);
});
test('read-only end-to-end test emits sanitized whitelist and only GET requests',async()=>{
 const f=fakeHttp();
 const result=await auditUndeployedCandidate({env,fetchImpl:f.fetchImpl});
 assert.equal(result.outcome,'PASS_UNDEPLOYED_CANDIDATE');
 assert.equal(result.candidate_version_id,VERSION);
 assert.equal(result.candidate_serving_production_traffic,false);
 assert.equal(result.candidate_secret_binding_count,9);
 assert.equal(result.actions_performed,'read-only GET requests');
 assert.equal(f.paths.length,5);
 assert.deepEqual(f.paths.map(x=>x.split('/').at(-1)),
  ['versions?per_page=100&page=1','deployments',ACTIVE,VERSION,'deployments']);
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

test('read-only audit identifies exact failed API phase with HTTP status only',async()=>{
 let calls=0;
 await assert.rejects(()=>auditUndeployedCandidate({
  env,
  fetchImpl:async()=>{calls++;return {ok:false,status:403};}
 }),/AUDIT_FAILED stage=versions-list reason=HTTP_403/);
 assert.equal(calls,1);
 const f=fakeHttp({listData:{success:true,result:{items:[]}}});
 await assert.rejects(()=>auditUndeployedCandidate({
  env,fetchImpl:f.fetchImpl
 }),/AUDIT_FAILED stage=candidate-select reason=CANDIDATE_NOT_UNIQUE/);
 assert.equal(f.paths.length,2);
});
test('audit classifies candidate binding mismatch and deployment drift without exposing content',async()=>{
 await assert.rejects(()=>auditUndeployedCandidate({
  env,...fakeHttp({version:{success:true,result:{id:VERSION,resources:{bindings:{}}}}})
 }),/AUDIT_FAILED stage=candidate-version-bindings reason=CANDIDATE_BINDINGS_SCHEMA/);
 const serving={success:true,result:{deployments:[{id:'current',
  versions:[{version_id:VERSION,percentage:100}]}]}};
 await assert.rejects(()=>auditUndeployedCandidate({
  env,...fakeHttp({live:serving})
 }),/AUDIT_FAILED stage=deployment-match reason=CANDIDATE_ALREADY_DEPLOYED/);
});
test('safe diagnostics never log raw tokens or provider messages',()=>{
 const secret='Bearer re_super_private_password_123';
 assert.equal(safeAuditFailureCode(new Error(secret)),'UNCLASSIFIED_SAFE_FAILURE');
 assert.equal(safeAuditFailureCode(new Error('Read-only Cloudflare API returned HTTP 429')),'HTTP_429');
 assert.deepEqual(AUDIT_PHASES,[
  'authorization','versions-list','deployments-list','candidate-select',
  'deployment-match','active-version-get','active-worker-bindings',
  'candidate-version-get','candidate-version-bindings','deployment-recheck'
 ]);
 const script=readFileSync('scripts/audit-resend-undeployed-worker-version.mjs','utf8');
 assert.match(script,/AUDIT_FAILED stage=/);
 assert.doesNotMatch(script,/console\.(log|error)\(\s*error(\.message|\.stack)?\s*\)/);
 assert.doesNotMatch(script,/console\.(log|error)\(\s*json\s*\)/);
});

test('protected-pair policy validates both secrets on a different deployed version',async()=>{
 const activeVersion={success:true,result:{id:ACTIVE,resources:{bindings:bindings()}}};
 const current={...env,EDUSENTIA_EXPECTED_LIVE_EMAIL_BINDINGS:'protected-pair'};
 const report=await auditUndeployedCandidate({env:current,...fakeHttp({activeVersion})});
 assert.equal(report.active_worker_email_bindings_absent,false);
 assert.equal(report.active_worker_email_binding_policy,'protected-pair');
 for(const name of ['EMAIL_FROM','RESEND_API_KEY']){
  const b=bindings();delete b[name];
  const version={id:ACTIVE,resources:{bindings:b}};
  assert.throws(()=>assertSafeLiveVersion(version,ACTIVE,'protected-pair'),/pair missing/);
  b[name]={type:'plain_text',text:'fixture'};
  assert.throws(()=>assertSafeLiveVersion(version,ACTIVE,'protected-pair'),/pair missing/);
 }
 assert.throws(()=>assertSafeLiveVersion(activeVersion.result,ACTIVE,'unknown'),/Invalid live email/);
});
