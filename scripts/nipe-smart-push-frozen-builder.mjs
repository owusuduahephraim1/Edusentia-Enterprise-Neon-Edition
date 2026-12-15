// Prepared private Nipe Smart Push canary. Build only; NEVER deploy from this
// script. The historical, live-priced commercial Worker is rebuilt first from
// reviewed immutable revisions. Only the exact notification source delta is
// eligible for application. Any unknown production change fails closed.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {buildReviewedRouteCandidate} from './sba-schoolwide-owner-route-release.mjs';

const B='9577ab4ac9457629c94c85e73aefa60c7ffdf79c';
const SOURCE='dc949bddbb7a1bde6e8034ec1cb82a251b137f40';
const CANDIDATE='a99447274d9ddabd3a925049c6926878c095fe02';
const BASELINE='832bda7638826700313c18996e1357ca3efa62f5';
const APPROVED_JS='3fd5cd9c4c421ead386835c4086f6d6b9f0450f8633b2f7dd9dc45e5a5f51470';
const edited=[
 'worker/src/index.ts','worker/src/routes.ts','worker/src/types.ts',
 'worker/tsconfig.json','worker/wrangler.jsonc'
];
const added=[
 'worker/src/fcm-http-v1.ts','worker/src/smart-push-dispatcher.ts',
 'worker/src/smart-push-enrollment.ts','worker/src/smart-push-pilot.ts',
 'worker/src/smart-reminders.ts'
];
const allowed=[...edited,...added].sort();
const requiredBaselineChanges=[
 'worker/src/index.ts','worker/src/platform-routes.ts',
 'worker/src/sba-scores.ts','worker/src/subscription-billing.ts',
 'worker/src/types.ts','worker/wrangler.jsonc'
].sort();
function fail(reason){throw Error('NIPE_SMART_PUSH_FROZEN_'+reason);}
function git(cwd,...args){
 try{return execFileSync('git',args,{cwd,encoding:'utf8',timeout:25000,stdio:['ignore','pipe','pipe']}).trim();}
 catch{fail('REPOSITORY_INVARIANT');}
}
function cmpArrays(a,b,reason){if(JSON.stringify([...a].sort())!==JSON.stringify([...b].sort()))fail(reason);}
function preflight(){
 for (const [dir,sha] of [['source',SOURCE],['candidate',CANDIDATE],['baseline',BASELINE]])
   if(git(dir,'rev-parse','HEAD')!==sha)fail('PINNED_CHECKOUT_DRIFT_'+dir);
 if(git('source','merge-base',B,'HEAD')!==B)fail('SOURCE_BASELINE_NOT_ANCESTOR');
 const changed=git('source','diff','--name-only',B,'HEAD','--','worker')
   .split('\n').filter(Boolean);
 cmpArrays(changed,allowed,'UNEXPECTED_SOURCE_WORKER_EDITS');
 for(const f of added)if(!fs.existsSync(path.join('source',f)))fail('MISSING_NOTIFICATION_MODULE');
 return true;
}
function baseline(){
 preflight();
 buildReviewedRouteCandidate();
 const changed=git('candidate','diff','--name-only','--','worker').split('\n').filter(Boolean);
 cmpArrays(changed,requiredBaselineChanges,'COMMERCIAL_CANDIDATE_DRIFT');
 for(const f of added)if(fs.existsSync(path.join('candidate',f)))fail('UNEXPECTED_EXISTING_PUSH_CODE');
 console.log('FROZEN_PAYSTACK_LIVE_EMAIL_RESET_SBA_WORKER_REBUILT_LOCALLY');
}
function fingerprint(outdir){
 const files=fs.readdirSync(outdir,{recursive:true}).filter(f=>/\.m?js$/.test(f))
   .sort((a,b)=>a.localeCompare(b));
 const sha=v=>createHash('sha256').update(v).digest('hex');
 if(!files.length)fail('DRY_RUN_BUNDLE_MISSING');
 const details=files.map(f=>[f,sha(fs.readFileSync(path.join(outdir,f)))]);
 const actual=sha(JSON.stringify(details));
 if(actual!==APPROVED_JS)fail('COMMERCIAL_SERVING_FINGERPRINT_MISMATCH');
 console.log('FROZEN_COMMERCIAL_JAVASCRIPT_100_PERCENT_SERVING_PARITY_PASS');
}
function overlay(){
 preflight();
 const before=git('candidate','diff','--name-only','--','worker').split('\n').filter(Boolean);
 cmpArrays(before,requiredBaselineChanges,'COMMERCIAL_CANDIDATE_NOT_READY');
 const old=JSON.parse(fs.readFileSync('candidate/worker/wrangler.jsonc','utf8'));
 const bill=fs.readFileSync('candidate/worker/src/subscription-billing.ts','utf8');
 const applicant=fs.readFileSync('candidate/worker/src/applicant-onboarding.ts','utf8');
 const patch=git('source','diff','--binary',B,'HEAD','--',...edited);
 if(!patch.trim()||patch.includes('worker/src/subscription-billing.ts')||
    patch.includes('worker/src/applicant-onboarding.ts'))fail('NOTIFICATION_PATCH_UNEXPECTED');
 for (const mode of ['--check','']) {
   const args=['-C','candidate','apply',...(mode?[mode]:[]),'-'];
   const result=spawnSync('git',args,{input:patch,encoding:'utf8',timeout:25000,
     stdio:['pipe','pipe','pipe']});
   if(result.status!==0)fail(mode?'NOTIFICATION_PATCH_DOES_NOT_APPLY':'NOTIFICATION_PATCH_FAILED');
 }
 for(const f of added)fs.copyFileSync(path.join('source',f),path.join('candidate',f));
 const next=JSON.parse(fs.readFileSync('candidate/worker/wrangler.jsonc','utf8'));
 for(const [key,value] of Object.entries(old.vars))
   if(next.vars[key]!==value)fail('PROTECTED_PRODUCTION_BINDING_WAS_CHANGED_'+key);
 for(const [key,value] of Object.entries(old.env?.staging?.vars||{}))
   if(next.env?.staging?.vars?.[key]!==value)fail('PROTECTED_STAGING_BINDING_WAS_CHANGED_'+key);
 for(const vars of [next.vars,next.env?.staging?.vars]){
   if(!vars)fail('PILOT_SWITCH_CONFIG_MISSING');
   for(const key of ['SMART_REMINDERS_ENABLED','SMART_PUSH_DEVICE_ENROLLMENT_ENABLED','SMART_PUSH_DELIVERY_ENABLED'])
     if(vars[key]!=='false')fail('SMART_SENDER_MUST_REMAIN_OFF');
   for(const key of ['SMART_PUSH_PILOT_TENANT_ID','SMART_PUSH_PILOT_TEACHER_USER_ID'])
     if((vars[key]??'')!=='')fail('PREMATURE_PILOT_ALLOWLIST');
 }
 if(fs.readFileSync('candidate/worker/src/subscription-billing.ts','utf8')!==bill||
    fs.readFileSync('candidate/worker/src/applicant-onboarding.ts','utf8')!==applicant)
   fail('SERVING_COMMERCE_OR_APPLICANT_MODULE_CHANGED');
 const changed=git('candidate','diff','--name-only','--','worker').split('\n').filter(Boolean);
 cmpArrays(changed,[...requiredBaselineChanges,'worker/tsconfig.json'],'UNEXPECTED_CANDIDATE_MODIFIED_FILES');
 const untracked=git('candidate','ls-files','--others','--exclude-standard','--','worker')
   .split('\n').filter(Boolean);
 cmpArrays(untracked,added,'UNEXPECTED_CANDIDATE_NEW_FILES');
 for(const required of [
   'dispatchScheduledSmartPush(env)',
   'SMART_PUSH_DELIVERY_ENABLED',
   'handleSmartPushDevice',
   'handleSmartReminders',
   'approvedSmartPushPilotTeacher'
 ]){
   const match=['index.ts','routes.ts','smart-push-enrollment.ts','smart-reminders.ts','smart-push-dispatcher.ts','smart-push-pilot.ts']
     .some(name=>fs.readFileSync('candidate/worker/src/'+name,'utf8').includes(required));
   if(!match)fail('PILOT_GUARD_MISSING');
 }
 console.log('PINNED_SMART_PUSH_OVERLAY_READY_ALL_DELIVERY_SWITCHES_OFF');
}
const mode=process.argv[2];
try{
 if(mode==='baseline')baseline();
 else if(mode==='fingerprint')fingerprint(process.argv[3]||'');
 else if(mode==='overlay')overlay();
 else fail('UNKNOWN_MODE');
}catch(e){console.error('::error::'+String(e?.message||'UNEXPECTED_BUILDER_FAILURE').slice(0,145));process.exitCode=1;}
