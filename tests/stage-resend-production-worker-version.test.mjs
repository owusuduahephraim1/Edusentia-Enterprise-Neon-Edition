import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {assertAuthorizedContext,assertSafeProductionSettings,
  summarizeDeployments,prepareUndeployedVersion,WORKER,SENDER}
  from '../scripts/stage-resend-production-worker-version.mjs';

const good={
  GITHUB_REPOSITORY:'owusuduahephraim1/Edusentia-Enterprise-Neon-Edition',
  GITHUB_REF:'refs/heads/main',GITHUB_EVENT_NAME:'workflow_dispatch',
  GITHUB_RUN_ID:'47936765265',
  GITHUB_SHA:'a'.repeat(40),
  EDUSENTIA_STAGE_ACTION:'CREATE_UNDEPLOYED_VERSION',
  CLOUDFLARE_API_TOKEN:'x'.repeat(40),
  CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32),
  RESEND_API_KEY:'re_synthetic_123456789'
};
const names=['DATABASE_URL','PROVISIONER_DATABASE_URL','SESSION_PEPPER',
  'BOOTSTRAP_ADMIN_SECRET','TURNSTILE_SECRET','BACKUP_ENCRYPTION_KEY','BACKUP_SIGNING_SECRET'];
function liveSettings(){
 return {success:true,result:{bindings:[
  ...names.map(name=>({type:'secret_text',name})),
  {name:'PAYSTACK_MODE',type:'plain_text',text:'disabled'},
  {name:'PAYSTACK_LIVE_APPROVED',type:'plain_text',text:'false'},
  {name:'BILLING_CHECKOUT_ENABLED',type:'plain_text',text:'false'}
 ]}};
}
function deployment(id='stable-deployment'){
 return {success:true,result:{deployments:[{id,versions:[{version_id:'v1',percentage:100}]}]}};
}
test('reject any non-main, nonmanual, wrong repo, missing owner confirmation, empty secrets',()=>{
 const variants=[
  {GITHUB_REF:'refs/heads/prod'}, {GITHUB_EVENT_NAME:'pull_request'},
  {GITHUB_REPOSITORY:'other/repo'}, {EDUSENTIA_STAGE_ACTION:'STAGE'},
  {CLOUDFLARE_API_TOKEN:''}, {CLOUDFLARE_ACCOUNT_ID:'bad'},
  {RESEND_API_KEY:'incorrect'}, {GITHUB_SHA:'invalid'}
 ];
 for(const variant of variants)assert.throws(()=>assertAuthorizedContext({...good,...variant}));
});
test('refuse missing backup cryptographic secrets or live payments or already-installed email',()=>{
 assert.equal(assertSafeProductionSettings(liveSettings()).paystackDisabled,true);
 const wrong=[
   {success:true,result:{bindings:liveSettings().result.bindings.filter(x=>x.name!=='BACKUP_ENCRYPTION_KEY')}},
   {success:true,result:{bindings:liveSettings().result.bindings.map(x=>x.name==='PAYSTACK_MODE'?{...x,text:'live'}:x)}},
   {success:true,result:{bindings:[...liveSettings().result.bindings,{type:'secret_text',name:'RESEND_API_KEY'}]}},
   {success:true,result:{bindings:[...liveSettings().result.bindings,{type:'plain_text',name:'SCHOOL_APPLICANT_LOGIN_ENABLED',text:'true'}]}}
 ];
 for(const v of wrong)assert.throws(()=>assertSafeProductionSettings(v));
});
test('deployment snapshot changes cannot be certified as no-traffic-change',()=>{
 assert.notEqual(summarizeDeployments(deployment('version-A')),summarizeDeployments(deployment('version-B')));
 assert.throws(()=>summarizeDeployments({success:true,result:{deployments:[]}}));
});
test('stages exactly one undeployed secret bulk candidate and never exposes values',async()=>{
 let deployments=0,spawnCalls=0;
 const fetchImpl=async(url,options)=>{
   assert.match(url,/workers\/scripts\/edusentia-enterprise-neon-api\/(settings|deployments)$/);
   assert.equal(options.headers.authorization,'Bearer '+good.CLOUDFLARE_API_TOKEN);
   const value=url.endsWith('/settings')?liveSettings():deployment('unchanged-'+(++deployments-deployments+1));
   return {ok:true,status:200,json:async()=>value};
 };
 const spawnImpl=(bin,args,opts)=>{
   spawnCalls++;
   assert.equal(bin,'npx');
   assert.deepEqual(args.slice(0,5),['--no-install','wrangler','versions','secret','bulk']);
   assert.ok(!args.includes('deploy'));
   assert.equal(opts.cwd,'worker');
   const payload=JSON.parse(opts.input);
   assert.deepEqual(Object.keys(payload).sort(),['EMAIL_FROM','RESEND_API_KEY']);
   assert.equal(payload.RESEND_API_KEY,good.RESEND_API_KEY);
   assert.equal(payload.EMAIL_FROM,SENDER);
   assert.equal(args[args.indexOf('--name')+1],WORKER);
   return {status:0,stdout:'Secret created (output could contain secret)',stderr:''};
 };
 const r=await prepareUndeployedVersion({env:good,fetchImpl,spawnImpl});
 assert.equal(spawnCalls,1);
 assert.equal(r.candidate_created,true);
 assert.equal(r.deployed_traffic_unchanged,true);
 assert.equal(r.no_secret_values_logged,true);
 assert.equal(r.no_production_release_approved,true);
});
test('unknown CLI outcome blocks certification and does not retry',async()=>{
 let calls=0;
 await assert.rejects(()=>prepareUndeployedVersion({
   env:good,
   fetchImpl:async url=>({ok:true,json:async()=>url.endsWith('/settings')?liveSettings():deployment()}),
   spawnImpl:()=>{calls++;return {status:1,stdout:'could contain key',stderr:'unsafe'};}
 }),/outcome unknown/);
 assert.equal(calls,1);
});
test('real traffic shifting cannot pass even if command claims success',async()=>{
 let deployments=0;
 await assert.rejects(()=>prepareUndeployedVersion({
  env:good,
  fetchImpl:async url=>({ok:true,json:async()=>url.endsWith('/settings')?liveSettings():deployment(++deployments===1?'old':'new')}),
  spawnImpl:()=>({status:0,stdout:'',stderr:''})
 }),/Unexpected live deployment change/);
});
test('manual protected Actions job uses only versions secret bulk and never performs release',()=>{
 const yaml=readFileSync('.github/workflows/resend-worker-undeployed-candidate.yml','utf8');
 assert.match(yaml,/workflow_dispatch:/);
 assert.match(yaml,/needs: manual-main-guard/);
 assert.match(yaml,/name: edusentia-worker-production/);
 assert.match(yaml,/CREATE_UNDEPLOYED_VERSION/);
 assert.doesNotMatch(yaml,/^\s*push:/m);
 assert.doesNotMatch(yaml,/wrangler\s+deploy|wrangler\s+secret\s+put|versions\s+deploy/);
 assert.doesNotMatch(yaml,/NEON_DATABASE_URL|PAYSTACK_SECRET_KEY/);
});

test('lockfile-free dependency install honors project-pinned Wrangler and cannot rerun npm ci',()=>{
  const workflow=readFileSync('.github/workflows/resend-worker-undeployed-candidate.yml','utf8');
  const packageJson=JSON.parse(readFileSync('worker/package.json','utf8'));
  assert.equal(packageJson.devDependencies.wrangler,'4.135.0');
  assert.match(workflow,/npm install --ignore-scripts --no-audit --no-fund --package-lock=false/);
  assert.doesNotMatch(workflow,/^\s*npm ci(?:\s|$)/m);
  assert.match(workflow,/p\.devDependencies\?\.wrangler!=="4\.135\.0"/);
  assert.match(workflow,/\.\x2fnode_modules\x2f\.bin\x2fwrangler --version/);
  assert.doesNotMatch(workflow,/\bnpx\s+wrangler\s+deploy\b/);
});
