// Protected, single-teacher Nipe Firebase sender. Real Google OAuth + validate_only
// are mandatory before any Cloudflare mutation. Existing push token encryption
// key, Paystack secrets, merchant bindings, R2, school and auth are preserved.
import fs from 'node:fs';
import path from 'node:path';
import {createHash,createSign,createPrivateKey} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {buildConfig,findNewVersion} from './public-ghs-inactive-upload.mjs';
import {versionMatchesDeployment,moduleFingerprint} from './payment-serving-provenance-readonly.mjs';
import {HASH} from './public-ghs-candidate-metadata.mjs';
import {productionNeonDatabaseUrl} from './sba-universal-neon-target.mjs';

const REPO='owusuduahephraim1/Edusentia-Enterprise-Neon-Edition';
const WORKER='edusentia-enterprise-neon-api';
const CURRENT='701d5ea4-9afc-4428-9550-0a815f879fd9';
const PROJECT='edusentia-enterprise-neon';
const TEACHER_SHA='a5d7519976e1a752ef3cf0ec4077cce453ff5e6a748b6cfff1696dc5f0c2912a';
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const DEP='/workers/scripts/'+WORKER+'/deployments';
const ver=id=>'/workers/workers/'+WORKER+'/versions/'+id;
const fail=code=>{throw Error('NIPE_FCM_OWNER_'+code);};
function env(){
 const e=process.env;
 if(e.GITHUB_REPOSITORY!==REPO||e.GITHUB_ACTOR!=='owusuduahephraim1'||
  e.GITHUB_TRIGGERING_ACTOR!==e.GITHUB_ACTOR||
  e.GITHUB_REF!=='refs/heads/main'||e.GITHUB_EVENT_NAME!=='push'||
  !/^[a-f0-9]{32}$/i.test(e.CLOUDFLARE_ACCOUNT_ID||'')||
  String(e.CLOUDFLARE_API_TOKEN||'').length<20||!e.BOOTSTRAP_DATABASE_URL||
  !e.RUNNER_TEMP||!e.GITHUB_ENV)fail('PROTECTED_OWNER_MAIN_NOT_VERIFIED');
 return e;
}
function record(k,v){fs.appendFileSync(process.env.GITHUB_ENV,k+'='+v+'\n');}
function run(bin,args,opts={}){
 try{return execFileSync(bin,args,{cwd:opts.cwd||'.',encoding:'utf8',
  timeout:opts.timeout||120000,env:opts.env||process.env,
  stdio:['ignore','pipe','pipe']}).trim();}
 catch{fail('PROTECTED_COMMAND_FAILED');}
}
function cmd(...args){return run('npx',['--yes','wrangler@4.151.3',...args],{cwd:'candidate/worker',timeout:160000});}
const apiPath=()=> 'https://api.cloudflare.com/client/v4/accounts/'+process.env.CLOUDFLARE_ACCOUNT_ID;
async function get(route){
 const r=await fetch(apiPath()+route,{method:'GET',redirect:'error',
  headers:{authorization:'Bearer '+process.env.CLOUDFLARE_API_TOKEN,accept:'application/json'},
  signal:AbortSignal.timeout(20000)});
 if(r.status!==200)fail('CLOUDFLARE_HTTP_GET_FAILED');
 const j=await r.json().catch(()=>null);
 if(j?.success!==true||!j.result)fail('CLOUDFLARE_RESPONSE_UNTRUSTED');
 return j.result;
}
async function serving(){return versionMatchesDeployment(await get(DEP),CURRENT);}
function indexed(bindings){
 if(!Array.isArray(bindings)||bindings.length<15)fail('LIVE_BINDINGS_NOT_AVAILABLE');
 const m=new Map();
 for(const b of bindings){if(!b?.name||!b.type||m.has(b.name))fail('DUPLICATE_BINDING');m.set(b.name,b);}
 return m;
}
const required={
 BILLING_CHECKOUT_ENABLED:'true',PAYSTACK_MODE:'live',PAYSTACK_LIVE_APPROVED:'true',
 PAYSTACK_COMMERCIAL_RELEASE:'public-ghs-v1',PAYSTACK_COMMERCIAL_PRICE_SHA256:HASH,
 PLATFORM_EMAIL_NOTIFICATIONS_ENABLED:'true',SCHOOL_ADMIN_SELF_SERVICE_RESET_ENABLED:'true',
 SMART_REMINDERS_ENABLED:'true',SMART_PUSH_DEVICE_ENROLLMENT_ENABLED:'true',
 SMART_PUSH_DELIVERY_ENABLED:'false',FIREBASE_FCM_PROJECT_ID:PROJECT
};
function scope(bindings){
 const b=indexed(bindings);
 for(const [k,v] of Object.entries(required)){
  if(b.get(k)?.type!=='plain_text'||b.get(k)?.text!==v)fail('LIVE_BINDING_MISMATCH_'+k);
 }
 for(const k of ['PAYSTACK_SECRET_KEY','PAYSTACK_WEBHOOK_SECRET','DATABASE_URL',
  'SESSION_PEPPER','PROVISIONER_DATABASE_URL','RESEND_API_KEY',
  'SMART_PUSH_TOKEN_CRYPTO_KEY_B64']){
  if(b.get(k)?.type!=='secret_text')fail('EXISTING_SECRET_MISSING_'+k);
 }
 if(b.has('FIREBASE_FCM_SERVICE_ACCOUNT_JSON'))fail('FCM_SECRET_ALREADY_PRESENT_MANUAL_REVIEW');
 const tenant=b.get('SMART_PUSH_PILOT_TENANT_ID')?.text;
 const teacher=b.get('SMART_PUSH_PILOT_TEACHER_USER_ID')?.text;
 if(!UUID.test(String(tenant))||!UUID.test(String(teacher))||
   createHash('sha256').update(teacher).digest('hex')!==TEACHER_SHA)
  fail('PILOT_SCOPE_NOT_THE_APPROVED_NIPE_TEACHER');
 if(b.get('OBJECTS')?.type!=='r2_bucket'||b.get('OBJECTS')?.bucket_name!=='edusentia-enterprise-neon')
  fail('LIVE_R2_CHANGED');
 return {tenant,teacher,bindings:b};
}
function teacherReadBack(tenant,teacher){
 const e=env();
 const url=productionNeonDatabaseUrl(e.BOOTSTRAP_DATABASE_URL,'edusentia_nis_000001');
 const query=s=>run('psql',[url,'-XqAt','-v','ON_ERROR_STOP=1','-c',s],
  {timeout:45000,env:{...process.env,PGOPTIONS:'-c default_transaction_read_only=on'}});
 const id=query("select concat_ws('|',current_setting('neon.project_id',true),"+
   "current_setting('neon.branch_id',true),current_setting('neon.compute_mode',true),"+
   "current_database(),current_user)");
 if(id!=='calm-grass-25059501|br-billowing-sun-b5jctvmk|primary|edusentia_nis_000001|edusentia_runtime')
  fail('WRONG_PRODUCTION_SCHOOL_DATABASE');
 const checks="select "+
  "(select count(*)=1 from app.tenants where code='NIS-000001' and id='"+tenant+"'::uuid and status='active'),"+
  "(select count(*)=4 from app.schema_migrations where version in "+
  "('0110_smart_reminder_preview','0111_smart_push_optin_devices',"+
  "'0112_smart_push_fcm_dispatch','0113_smart_reminder_deadlines')),"+
  "(select count(*)=1 from public.smart_push_devices where tenant_id='"+tenant+"'::uuid "+
  "and user_id='"+teacher+"'::uuid and consent_at is not null and revoked_at is null "+
  "and grant_expires_at>now() and attendance_enabled and sba_enabled "+
  "and quiet_start='20:00'::time and quiet_end='06:00'::time),"+
  "(select count(*)>=1 from authn.sessions where tenant_id='"+tenant+"'::uuid "+
  "and user_id='"+teacher+"'::uuid and role='class_teacher' and assurance_level>=2 "+
  "and expires_at>now() and revoked_at is null),"+
  "(select count(*)=0 from public.smart_push_deliveries where sent_at is not null),"+
  "(select count(*)=2 from pg_class where oid in "+
  "('public.smart_push_devices'::regclass,'public.smart_push_deliveries'::regclass) "+
  "and relrowsecurity and not has_table_privilege('edusentia_worker_runtime',oid,'SELECT'))";
 if(query(checks)!=='t|t|t|t|t|t')fail('LIVE_TEACHER_CONSENT_OR_ACADEMIC_SECURITY_MISSING');
 console.log('PASS: one Nipe teacher real physical consent, MFA session, valid privacy/quiet hours and protected 4/4 migrations.');
}
function realGoogleKey(){
 const raw=process.env.NIPE_FIREBASE_SERVICE_ACCOUNT_JSON||'';
 if(raw.length<350)fail('GOOGLE_FCM_SERVICE_ACCOUNT_SECRET_NOT_CONFIGURED');
 let key;try{key=JSON.parse(raw);}catch{fail('GOOGLE_ISSUED_KEY_NOT_JSON');}
 if(key.type!=='service_account'||key.project_id!==PROJECT||
  typeof key.private_key_id!=='string'||key.private_key_id.length<12||
  !/^[a-z0-9._-]+@edusentia-enterprise-neon\.iam\.gserviceaccount\.com$/.test(key.client_email||'')||
  key.token_uri!=='https://oauth2.googleapis.com/token'||
  !/^-----BEGIN PRIVATE KEY-----\n[A-Za-z0-9+/=\s]+\n-----END PRIVATE KEY-----\n?$/.test(key.private_key||''))
  fail('NOT_A_VERIFIED_FIREBASE_PROJECT_SERVICE_ACCOUNT');
 try{if(createPrivateKey(key.private_key).asymmetricKeyType!=='rsa')fail('GOOGLE_KEY_NOT_RSA');}
 catch{fail('GOOGLE_RSA_KEY_INVALID');}
 return key;
}
async function googleValidateOnly(){
 const k=realGoogleKey(),now=Math.floor(Date.now()/1000);
 const enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
 const base=enc({alg:'RS256',typ:'JWT',kid:k.private_key_id})+'.'+
   enc({iss:k.client_email,scope:'https://www.googleapis.com/auth/firebase.messaging',
     aud:'https://oauth2.googleapis.com/token',iat:now,exp:now+3000});
 const assertion=base+'.'+createSign('RSA-SHA256').update(base).end().sign(k.private_key).toString('base64url');
 let access;
 try{
  const r=await fetch('https://oauth2.googleapis.com/token',{method:'POST',redirect:'error',
   headers:{'content-type':'application/x-www-form-urlencoded'},
   body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion}),
   signal:AbortSignal.timeout(20000)});
  if(r.status!==200)fail('GOOGLE_OAUTH_DENIED');
  const x=await r.json();if(x.token_type!=='Bearer'||!x.access_token||x.access_token.length<30)
   fail('GOOGLE_OAUTH_INVALID_TOKEN');
  access=x.access_token;
 }catch{fail('GOOGLE_SERVICE_ACCOUNT_OAUTH_UNVERIFIED');}
 try{
  const r=await fetch('https://fcm.googleapis.com/v1/projects/'+PROJECT+'/messages:send',{
   method:'POST',redirect:'error',
   headers:{authorization:'Bearer '+access,'content-type':'application/json'},
   body:JSON.stringify({validate_only:true,message:{topic:'edusentia-owner-validate-only',
    data:{v:'1',category:'attendance'}}}),signal:AbortSignal.timeout(20000)});
  if(r.status!==200)fail('FCM_IAM_OR_HTTP_V1_NOT_AUTHORIZED');
 }catch{fail('FCM_VALIDATE_ONLY_NOT_SUCCESSFUL');}
 console.log('PASS: Google OAuth2 + FCM HTTP v1 provider validate_only=true; no actual message.');
}
async function verify(){
 env();realGoogleKey();
 const first=await serving();
 const descriptor=await get(ver(CURRENT));
 const s=scope(descriptor.bindings);
 teacherReadBack(s.tenant,s.teacher);
 const digest=moduleFingerprint(await get(ver(CURRENT)+'?include=modules'),CURRENT).observedFingerprint;
 await googleValidateOnly();
 if((await serving()).deploymentId!==first.deploymentId)fail('SERVING_SOURCE_CHANGED_DURING_GOOGLE_TEST');
 record('NIPE_FCM_BASELINE_FINGERPRINT',digest);
 console.log('PASS: live 100% Nipe consent Worker, Paystack and existing encryption key verified, provider OAuth authorized.');
}
async function upload(){
 const e=env();realGoogleKey();
 if(!/^[a-f0-9]{64}$/.test(e.NIPE_FCM_BASELINE_FINGERPRINT||''))
  fail('PROTECTED_PROVIDER_PREFLIGHT_MISSING');
 const prev=await get(ver(CURRENT)),s=scope(prev.bindings);
 if((await serving()).versionId!==CURRENT)fail('LIVE_VERSION_CHANGED_BEFORE_UPLOAD');
 const cfg=buildConfig(JSON.parse(fs.readFileSync('candidate/worker/wrangler.jsonc','utf8')),e);
 for(const b of prev.bindings)if(b.type==='plain_text')cfg.vars[b.name]=b.text;
 cfg.vars.SMART_PUSH_DELIVERY_ENABLED='true';
 if(cfg.vars.PAYSTACK_MODE!=='live'||cfg.vars.BILLING_CHECKOUT_ENABLED!=='true'||
  cfg.vars.SMART_REMINDERS_ENABLED!=='true'||
  cfg.vars.SMART_PUSH_DEVICE_ENROLLMENT_ENABLED!=='true'||
  cfg.vars.SMART_PUSH_PILOT_TENANT_ID!==s.tenant||
  cfg.vars.SMART_PUSH_PILOT_TEACHER_USER_ID!==s.teacher||
  cfg.vars.FIREBASE_FCM_PROJECT_ID!==PROJECT||
  cfg.routes?.[0]?.pattern!=='api.edusentia.com'||
  cfg.r2_buckets?.[0]?.bucket_name!=='edusentia-enterprise-neon'||
  cfg.workers_dev!==false||cfg.preview_urls!==false)
  fail('APPROVED_COMMERCE_OR_PILOT_CONFIGURATION_CHANGED');
 const file='candidate/worker/wrangler-nipe-fcm-private.jsonc';
 const sec=path.join(e.RUNNER_TEMP,'nipe-fcm-private.json');
 const tag='nipe-real-fcm-'+e.GITHUB_RUN_ID+'-'+(e.GITHUB_RUN_ATTEMPT||'1');
 try{
  fs.writeFileSync(file,JSON.stringify(cfg,null,2)+'\n',{mode:0o600});
  // Omitting existing secret names is intentional. Cloudflare preserves them.
  // DO NOT REGENERATE SMART_PUSH_TOKEN_CRYPTO_KEY_B64 (would break the real device).
  fs.writeFileSync(sec,JSON.stringify({FIREBASE_FCM_SERVICE_ACCOUNT_JSON:e.NIPE_FIREBASE_SERVICE_ACCOUNT_JSON}),{mode:0o600});
  cmd('versions','upload','--config','wrangler-nipe-fcm-private.jsonc','--env=',
   '--strict','--keep-vars','--secrets-file',sec,
   '--experimental-provision=false','--experimental-auto-create=false',
   '--tag',tag,'--message','Nipe single-teacher FCM sender verified, ZERO TRAFFIC');
  const id=findNewVersion(JSON.parse(cmd('versions','list','--json')),tag);
  if(!UUID.test(id)||id===CURRENT)fail('NEW_VERSION_UNKNOWN');
  if((await serving()).versionId!==CURRENT)fail('ZERO_TRAFFIC_UPLOAD_CHANGED_LIVE');
  record('NIPE_FCM_NEW_VERSION',id);
  console.log('PASS: Google-approved FCM version uploaded at 0%, previous Live Paystack version unaffected.');
 }finally{try{fs.unlinkSync(file);}catch{}try{fs.unlinkSync(sec);}catch{}}
}
function identical(a,b){
 if(a.type!==b?.type||a.name!==b.name)return false;
 if(a.type==='plain_text')return a.text===b.text;
 if(a.type==='r2_bucket')return a.bucket_name===b.bucket_name;
 if(a.type==='secret_text')return true;
 return JSON.stringify(a)===JSON.stringify(b);
}
async function attest(){
 const e=env(),id=e.NIPE_FCM_NEW_VERSION;
 if(!UUID.test(id||'')||id===CURRENT)fail('NEW_FCM_VERSION_NOT_FOUND');
 if((await serving()).versionId!==CURRENT)fail('SERVING_CHANGED_DURING_ATTEST');
 const [old,newer,oldCode,newCode]=await Promise.all([
  get(ver(CURRENT)),get(ver(id)),get(ver(CURRENT)+'?include=modules'),get(ver(id)+'?include=modules')
 ]);
 const a=indexed(old.bindings),b=indexed(newer.bindings);
 if(newer.id!==id||b.size!==a.size+1)fail('UNREVIEWED_NEW_BINDINGS');
 for(const [k,v] of a){
  if(k==='SMART_PUSH_DELIVERY_ENABLED'){
   if(b.get(k)?.type!=='plain_text'||b.get(k)?.text!=='true')fail('FCM_DELIVERY_NOT_ENABLED');
  }else if(!identical(v,b.get(k)))fail('EXISTING_LIVE_SECRET_OR_BINDING_CHANGED_'+k);
 }
 if(b.get('FIREBASE_FCM_SERVICE_ACCOUNT_JSON')?.type!=='secret_text')
  fail('FCM_SERVICE_ACCOUNT_NOT_IN_CLOUDFLARE_SECRET');
 if(moduleFingerprint(oldCode,CURRENT).observedFingerprint!==e.NIPE_FCM_BASELINE_FINGERPRINT||
   moduleFingerprint(newCode,id).observedFingerprint!==e.NIPE_FCM_BASELINE_FINGERPRINT)
  fail('EXACT_FCM_WORKER_SOURCE_DRIFT');
 if((await serving()).versionId!==CURRENT)fail('SERVING_CHANGED_DURING_MODULE_AUDIT');
 record('NIPE_FCM_INACTIVE_APPROVED','true');
 console.log('PASS: identical JS and all historical Live payment, R2, tenant and crypto bindings; only FCM secret and sender flag differ.');
}
async function smoke(){
 const health=await fetch('https://api.edusentia.com/api/health',{redirect:'error',signal:AbortSignal.timeout(16000)});
 if(health.status!==200)fail('LIVE_HEALTH_CHECK_FAILED');
 const json=await health.json().catch(()=>null);
 if(json?.ok!==true||json?.database!==true||json?.storage!==true)fail('LIVE_DATABASE_OR_R2_NOT_READY');
 const paystack=await fetch('https://api.edusentia.com/api/billing/paystack/webhook',{
  method:'GET',redirect:'error',signal:AbortSignal.timeout(16000)});
 if(paystack.status!==405)fail('LIVE_PAYSTACK_WEBHOOK_GET_CHANGED');
 for(const route of ['/api/smart-reminders','/api/smart-push/preferences']){
  const r=await fetch('https://api.edusentia.com'+route,{redirect:'error',signal:AbortSignal.timeout(16000)});
  if(![401,403].includes(r.status))fail('UNAUTHORIZED_PUSH_ROUTE_EXPOSED');
 }
}
async function promote(){
 const e=env(),id=e.NIPE_FCM_NEW_VERSION;
 if(e.NIPE_FCM_INACTIVE_APPROVED!=='true'||!UUID.test(id||'')||id===CURRENT)
  fail('NO_OWNER_REVIEWED_INACTIVE_FCM_VERSION');
 if((await serving()).versionId!==CURRENT)fail('SERVING_CHANGED_BEFORE_PROMOTION');
 const deploy=(target,message)=>cmd('versions','deploy',target+'@100%','--name',WORKER,'--yes','--message',message);
 let started=false,rolledBack=false;
 try{
  started=true;
  deploy(id,'Nipe one-device FCM scheduled reminder activation; Paystack Live preserved');
  versionMatchesDeployment(await get(DEP),id);
  await smoke();
  versionMatchesDeployment(await get(DEP),id);
  record('NIPE_FCM_SERVING','true');
  console.log('PASS: FCM sender serving with one approved opted-in Nipe teacher. Physical Android receipt remains separate acceptance.');
 }catch{
  if(started)try{
   deploy(CURRENT,'Automatic rollback to Nipe consent-only existing Live Paystack Worker');
   versionMatchesDeployment(await get(DEP),CURRENT);
   await smoke();rolledBack=true;
  }catch{}
  if(rolledBack)fail('FCM_ROLLOUT_FAILED_100_PERCENT_ROLLBACK_VERIFIED');
  fail('CRITICAL_FCM_ROLLBACK_UNVERIFIED');
 }
}
try{
 if(process.argv[2]==='verify')await verify();
 else if(process.argv[2]==='upload')await upload();
 else if(process.argv[2]==='attest')await attest();
 else if(process.argv[2]==='promote')await promote();
 else fail('UNEXPECTED_RELEASE_MODE');
}catch(e){
 console.error('::error::'+String(e?.message||'OWNER_PROTECTED_RELEASE_FAILED').slice(0,150));
 process.exitCode=1;
}
