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
function replaceOnce(input,needle,replacement,reason){
 if(input.split(needle).length!==2)fail(reason+'_ANCHOR_MISSING_OR_AMBIGUOUS');
 return input.replace(needle,replacement);
}
function sourceSpan(file,begin,end,label){
 const text=fs.readFileSync('source/'+file,'utf8');
 const a=text.indexOf(begin),b=text.indexOf(end,a+begin.length);
 if(a<0||b<a||text.indexOf(begin,a+begin.length)!==-1)fail('SOURCE_'+label+'_UNREVIEWED');
 return text.slice(a,b);
}
function overlay(){
 preflight();
 const before=git('candidate','diff','--name-only','--','worker').split('\n').filter(Boolean);
 try{cmpArrays(before,requiredBaselineChanges,'COMMERCIAL_CANDIDATE_NOT_READY');}
 catch(e){console.error('Tracked Worker file delta: '+before.join(', '));throw e;}
 const old=JSON.parse(fs.readFileSync('candidate/worker/wrangler.jsonc','utf8'));
 const bill=fs.readFileSync('candidate/worker/src/subscription-billing.ts','utf8');
 const applicant=fs.readFileSync('candidate/worker/src/applicant-onboarding.ts','utf8');
 // Guard the exact source diff against the independently attested baseline.
 // The frozen Worker has later commerce/emails/academic changes, so a generic
 // git apply is unsafe; merge only the exact notification anchors below.
 const sourceIndex=fs.readFileSync('source/worker/src/index.ts','utf8');
 const importLine='import { dispatchScheduledSmartPush } from "./smart-push-dispatcher";';
 const scheduled=sourceSpan('worker/src/index.ts',
   '    if(env.SMART_PUSH_DELIVERY_ENABLED==="true"&&',
   '    if(env.PLATFORM_EMAIL_NOTIFICATIONS_ENABLED==="true"){','SCHEDULE');
 if(!sourceIndex.includes(importLine)||!scheduled.includes('ctx.waitUntil(dispatchScheduledSmartPush(env));'))
   fail('SOURCE_SCHEDULED_DISPATCH_NOT_REVIEWED');
 let idx=fs.readFileSync('candidate/worker/src/index.ts','utf8');
 idx=replaceOnce(idx,
   'import { dispatchScheduledNotifications } from "./notification-dispatcher";',
   'import { dispatchScheduledNotifications } from "./notification-dispatcher";\n'+importLine,
   'INDEX_IMPORT');
 idx=replaceOnce(idx,
   '    ctx.waitUntil(dispatchScheduledNotifications(env));\n',
   '    ctx.waitUntil(dispatchScheduledNotifications(env));\n'+scheduled,
   'INDEX_SCHEDULE');
 fs.writeFileSync('candidate/worker/src/index.ts',idx);
 // Minimal route splice preserves frozen Paystack, MFA, applicant and SBA
 // handlers byte-for-byte. Never copy the full development routes module.
 const newImports=sourceSpan('worker/src/routes.ts',
   'import { handleSmartReminders } from "./smart-reminders";',
   'import { handleGhanaStandards } from "./ghana-standards";','ROUTE_IMPORTS');
 if(!newImports.includes('handleSmartPushDevice')||!newImports.includes('approvedSmartPushPilotTeacher'))
   fail('SOURCE_ROUTE_IMPORTS_INCOMPLETE');
 const logout=sourceSpan('worker/src/routes.ts',
   '    // Best-effort revocation before session invalidation',
   '    await logout(request,env);','LOGOUT_REVOKE');
 const smart=sourceSpan('worker/src/routes.ts',
   '  const smartResponse=await handleSmartReminders(',
   '  if(method==="POST"&&p==="/api/compat/functions/tenant-auth-recovery"){','SMART_HANDLERS');
 if(!logout.includes('approvedSmartPushPilotTeacher')||!smart.includes('handleSmartPushDevice'))
   fail('SOURCE_ROUTE_SECURITY_GUARDS_INCOMPLETE');
 let routes=fs.readFileSync('candidate/worker/src/routes.ts','utf8');
 routes=replaceOnce(routes,'import { handleSbaScores } from "./sba-scores";\n',
   'import { handleSbaScores } from "./sba-scores";\n'+newImports,'ROUTE_IMPORT');
 routes=replaceOnce(routes,
   '  if(method==="POST"&&p==="/api/auth/logout"){\n',
   '  if(method==="POST"&&p==="/api/auth/logout"){\n'+logout,'ROUTE_LOGOUT');
 routes=replaceOnce(routes,
   '  if(sbaResponse)return sbaResponse;\n',
   '  if(sbaResponse)return sbaResponse;\n'+smart,'ROUTE_POST_AUTH');
 fs.writeFileSync('candidate/worker/src/routes.ts',routes);
 // Type-only addition, while retaining every previously serving binding.
 const typesAdd=sourceSpan('worker/src/types.ts',
   '  /** Protected school-teacher reminder preview',
   '  /** Disabled by default; owner-protected activation needed for school password reset email. */','TYPE_ENV');
 if(!typesAdd.includes('FIREBASE_FCM_SERVICE_ACCOUNT_JSON?: string;'))
   fail('SOURCE_ENV_BINDINGS_INCOMPLETE');
 let types=fs.readFileSync('candidate/worker/src/types.ts','utf8');
 types=replaceOnce(types,'  PLATFORM_EMAIL_NOTIFICATIONS_ENABLED?: string;\n',
   '  PLATFORM_EMAIL_NOTIFICATIONS_ENABLED?: string;\n'+typesAdd,'TYPE_INSERT');
 fs.writeFileSync('candidate/worker/src/types.ts',types);
 // Add only new OFF-by-default flags and exact empty scoped selectors.
 const next=structuredClone(old);
 const dev=JSON.parse(fs.readFileSync('source/worker/wrangler.jsonc','utf8'));
 for(const [dst,src] of [[next.vars,dev.vars],[next.env?.staging?.vars,dev.env?.staging?.vars]]){
   if(!dst||!src)fail('STAGING_CONFIG_OR_SOURCE_MISSING');
   for(const key of ['SMART_REMINDERS_ENABLED','SMART_PUSH_DEVICE_ENROLLMENT_ENABLED',
       'SMART_PUSH_DELIVERY_ENABLED','SMART_PUSH_PILOT_TENANT_ID','SMART_PUSH_PILOT_TEACHER_USER_ID']){
     if(Object.hasOwn(dst,key))fail('SMART_PUSH_PREEXISTING_BINDING_COLLISION');
     if(src[key]!==((key.startsWith('SMART_PUSH_PILOT_'))?'':'false'))
       fail('SOURCE_SMART_PUSH_SWITCH_UNSAFE');
     dst[key]=src[key];
   }
 }
 fs.writeFileSync('candidate/worker/wrangler.jsonc',JSON.stringify(next,null,2)+'\n');
 const ts=JSON.parse(fs.readFileSync('candidate/worker/tsconfig.json','utf8'));
 const sourced=JSON.parse(fs.readFileSync('source/worker/tsconfig.json','utf8'));
 if(ts.compilerOptions?.allowImportingTsExtensions!==false||
    sourced.compilerOptions?.allowImportingTsExtensions!==true)
   fail('TYPE_SCRIPT_CONFIGURATION_DRIFT');
 ts.compilerOptions.allowImportingTsExtensions=true;
 fs.writeFileSync('candidate/worker/tsconfig.json',JSON.stringify(ts)+'\n');
 for(const file of added)fs.copyFileSync(path.join('source',file),path.join('candidate',file));
 for(const [key,value] of Object.entries(old.vars))
   if(next.vars[key]!==value)fail('PROTECTED_PRODUCTION_BINDING_WAS_CHANGED_'+key);
 for(const [key,value] of Object.entries(old.env?.staging?.vars||{}))
   if(next.env?.staging?.vars?.[key]!==value)fail('PROTECTED_STAGING_BINDING_WAS_CHANGED_'+key);
 if(fs.readFileSync('candidate/worker/src/subscription-billing.ts','utf8')!==bill||
    fs.readFileSync('candidate/worker/src/applicant-onboarding.ts','utf8')!==applicant)
   fail('SERVING_COMMERCE_OR_APPLICANT_MODULE_CHANGED');
 const changed=git('candidate','diff','--name-only','--','worker').split('\n').filter(Boolean);
 cmpArrays(changed,[...requiredBaselineChanges,'worker/src/routes.ts','worker/tsconfig.json'],'UNEXPECTED_CANDIDATE_MODIFIED_FILES');
 const untracked=git('candidate','ls-files','--others','--exclude-standard','--','worker')
   .split('\n').filter(Boolean);
 cmpArrays(untracked,[...added,'worker/src/platform-email-notifications.ts',
   'worker/src/school-password-reset.ts'],'UNEXPECTED_CANDIDATE_NEW_FILES');
 console.log('PINNED_SMART_PUSH_OVERLAY_READY_ALL_DELIVERY_SWITCHES_OFF');
}

const mode=process.argv[2];
try{
 if(mode==='baseline')baseline();
 else if(mode==='fingerprint')fingerprint(process.argv[3]||'');
 else if(mode==='overlay')overlay();
 else fail('UNKNOWN_MODE');
}catch(e){console.error('::error::'+String(e?.message||'UNEXPECTED_BUILDER_FAILURE').slice(0,145));process.exitCode=1;}
