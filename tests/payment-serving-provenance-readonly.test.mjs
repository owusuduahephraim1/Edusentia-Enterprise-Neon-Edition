import assert from 'node:assert/strict';
import test from 'node:test';
import {requireOwnerMain,versionMatchesDeployment,moduleFingerprint,
  attestRollbackInventory,runReadOnly} from '../scripts/payment-serving-provenance-readonly.mjs';
import {APPROVED_VERSION} from '../scripts/public-ghs-postrelease-audit.mjs';
import {BASELINE_VERSION} from '../scripts/frihands-gh2-build-frozen-candidate.mjs';
import {HASH} from '../scripts/public-ghs-candidate-metadata.mjs';
const CUR='ac9058cf-62d0-4569-b3f0-d5bb2fbbacc5';
const DEP='cab5972e-3956-4a33-bd77-08325ae06fb6';
const plain=(name,text)=>({name,type:'plain_text',text});
const secretNames=['DATABASE_URL','PROVISIONER_DATABASE_URL','SESSION_PEPPER',
  'RESEND_API_KEY','EMAIL_FROM','TURNSTILE_SECRET','PAYSTACK_SECRET_KEY','PAYSTACK_WEBHOOK_SECRET'];
const secrets=secretNames.map(name=>({name,type:'secret_text'}));
const shared=[plain('APP_ORIGIN','https://app.edusentia.com'),
  plain('ADDITIONAL_APP_ORIGINS','https://edusentia-app.pages.dev'),
  plain('APP_BASE_PATH','/Edusentia-Enterprise-Neon-Edition'),
  plain('APPLICANT_SETUP_URL','https://app.edusentia.com/applicant-setup.html'),
  plain('SESSION_COOKIE_NAME','__Host-edusentia_session'),
  plain('TENANT_TEMPLATE_DATABASE','edusentia_tenant_template'),
  {name:'OBJECTS',type:'r2_bucket',bucket_name:'edusentia-enterprise-neon'},
  {name:'AI',type:'ai'},...secrets];
const base={id:BASELINE_VERSION,bindings:[...shared,
  plain('BILLING_CHECKOUT_ENABLED','false'),plain('PAYSTACK_MODE','disabled'),
  plain('PAYSTACK_LIVE_APPROVED','false'),plain('PAYSTACK_WEBHOOK_SIGNING_MODE','disabled')]};
const live={id:APPROVED_VERSION,bindings:[...shared,
  plain('SCHOOL_APPLICANT_LOGIN_ENABLED','true'),plain('SCHOOL_ACCESS_GATE_ENABLED','true'),
  plain('BILLING_CHECKOUT_ENABLED','true'),plain('PAYSTACK_MODE','live'),
  plain('PAYSTACK_LIVE_APPROVED','true'),plain('PAYSTACK_LIVE_PILOT_SCOPE','disabled'),
  plain('PAYSTACK_LIVE_PILOT_EXPIRES_AT',''),
  plain('PAYSTACK_COMMERCIAL_RELEASE','public-ghs-v1'),
  plain('PAYSTACK_COMMERCIAL_PILOT_ACCEPTED','true'),
  plain('PAYSTACK_COMMERCIAL_PRICE_SHA256',HASH),
  plain('PAYSTACK_WEBHOOK_SIGNING_MODE','modern'),
  plain('PAYSTACK_WEBHOOK_DIAGNOSTIC_ENABLED','false'),
  plain('PAYSTACK_WEBHOOK_DIAGNOSTIC_EXPIRES_AT','')]};
const serving={...live,id:CUR};
const deployment={deployments:[{id:DEP,created_on:'2026-12-14T02:00:00Z',
 versions:[{version_id:CUR,percentage:100}]}]};
const env={GITHUB_REPOSITORY:'owusuduahephraim1/Edusentia-Enterprise-Neon-Edition',
 GITHUB_ACTOR:'owusuduahephraim1',GITHUB_TRIGGERING_ACTOR:'owusuduahephraim1',
 GITHUB_REF:'refs/heads/main',GITHUB_EVENT_NAME:'workflow_dispatch',
 PAYMENT_PROVENANCE_ACTION:'ATTEST_PAYMENT_SERVING_PROVENANCE_READONLY',
 EXPECTED_SERVING_VERSION:CUR,CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32),
 CLOUDFLARE_API_TOKEN:'test-only-not-a-real-cloudflare-token'};
const modules={...serving,modules:[{name:'index.js',content_type:'application/javascript',
  content_base64:Buffer.from('export default { fetch(){return new Response("test")} };').toString('base64')}]};
test('only owner-dispatched main with pinned serving version can read protected Cloudflare',()=>{
 assert.equal(requireOwnerMain(env),true);
 for(const patch of [{GITHUB_ACTOR:'not-owner'},{GITHUB_REF:'refs/pull/1/merge'},
  {GITHUB_EVENT_NAME:'push'},{EXPECTED_SERVING_VERSION:''},
  {PAYMENT_PROVENANCE_ACTION:'CHARGE'}, {CLOUDFLARE_API_TOKEN:''}]){
  assert.throws(()=>requireOwnerMain({...env,...patch}));
 }
});
test('100% serving deployment must be unique, current, and equal owner-pinned input',()=>{
 assert.equal(versionMatchesDeployment(deployment,CUR).versionId,CUR);
 assert.throws(()=>versionMatchesDeployment(deployment,APPROVED_VERSION));
 assert.throws(()=>versionMatchesDeployment({deployments:[{...deployment.deployments[0],
  versions:[{version_id:CUR,percentage:99}]}]},CUR));
 assert.throws(()=>versionMatchesDeployment({deployments:[deployment.deployments[0],
  {...deployment.deployments[0],id:CUR}]},CUR));
});
test('module inventory is observed SHA only and never certifies approved source parity',()=>{
 const result=moduleFingerprint(modules,CUR);
 assert.match(result.observedFingerprint,/^[a-f0-9]{64}$/);
 assert.equal(result.sourceParityCertified,false);
 assert.throws(()=>moduleFingerprint({...modules,modules:[]},CUR));
 assert.throws(()=>moduleFingerprint({...modules,modules:[{name:'index.js',content_type:'application/javascript'}]},CUR));
});
test('historic payment-off and public-live rollback descriptors must be consistent',()=>{
 assert.equal(attestRollbackInventory(base,live).rollbackExecutionTested,false);
 assert.throws(()=>attestRollbackInventory({...base,bindings:[...base.bindings,
  plain('BILLING_CHECKOUT_ENABLED','true')]},live));
 assert.throws(()=>attestRollbackInventory(base,{...live,id:CUR}));
});
test('complete provider audit only sends Cloudflare GET, leaves all accounts unchanged',async()=>{
 const seen=[];
 const fetcher=async(url,opts)=>{
   seen.push({url,method:opts.method});
   const p=new URL(url).pathname+new URL(url).search;
   let result;
   if(p.endsWith('/deployments'))result=deployment;
   else if(p.endsWith('/secrets'))result=secrets;
   else if(p.endsWith('/versions/'+CUR+'?include=modules'))result=modules;
   else if(p.endsWith('/versions/'+CUR))result=serving;
   else if(p.endsWith('/versions/'+APPROVED_VERSION))result=live;
   else if(p.endsWith('/versions/'+BASELINE_VERSION))result=base;
   else throw Error('unexpected endpoint: '+p);
   return {status:200,json:async()=>({success:true,result})};
 };
 const result=await runReadOnly(env,{fetcher});
 assert.equal(result.ok,true);
 assert.equal(result.noWrites,true);
 assert.equal(result.sourceParityCertified,false);
 assert.equal(result.rollbackExecutionTested,false);
 assert.equal(result.currentWebhookDeliveryCertified,false);
 assert.equal(seen.length,7);
 assert.ok(seen.every(x=>x.method==='GET'&&x.url.startsWith('https://api.cloudflare.com/')));
});
