// Nipe-only production Smart Push device enrollment canary.
// Owner environment required. Delivery is NEVER enabled by this script.
// Paystack Live source, signed webhook handling, schools and app identities
// must remain unchanged. Cloudflare candidate is uploaded at 0% first.
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {randomBytes,createHash} from 'node:crypto';
import {buildConfig,findNewVersion} from './public-ghs-inactive-upload.mjs';
import {versionMatchesDeployment,moduleFingerprint,attestRollbackInventory}
 from './payment-serving-provenance-readonly.mjs';
import {attestMetadata} from './frihands-gh2-live-serving-baseline.mjs';
import {BASELINE_VERSION} from './frihands-gh2-build-frozen-candidate.mjs';
import {APPROVED_VERSION} from './public-ghs-postrelease-audit.mjs';
import {productionNeonDatabaseUrl} from './sba-universal-neon-target.mjs';

const WORKER='edusentia-enterprise-neon-api';
const EXPECTED_LIVE='ac9058cf-62d0-4569-b3f0-d5bb2fbbacc5';
const FINGERPRINT='3fd5cd9c4c421ead386835c4086f6d6b9f0450f8633b2f7dd9dc45e5a5f51470';
const TEACHER_HASH='a5d7519976e1a752ef3cf0ec4077cce453ff5e6a748b6cfff1696dc5f0c2912a';
const PROJECT='edusentia-enterprise-neon';
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const NEW_FLAGS=new Set([
 'SMART_REMINDERS_ENABLED','SMART_PUSH_DEVICE_ENROLLMENT_ENABLED',
 'SMART_PUSH_DELIVERY_ENABLED','SMART_PUSH_PILOT_TENANT_ID',
 'SMART_PUSH_PILOT_TEACHER_USER_ID','SMART_PUSH_TOKEN_CRYPTO_KEY_B64',
 'FIREBASE_FCM_PROJECT_ID'
]);
const stop=code=>{throw Error('NIPE_SMART_PUSH_OWNER_'+code);};
function requireOwner(){
 const e=process.env;
 if(e.GITHUB_REPOSITORY!=='owusuduahephraim1/Edusentia-Enterprise-Neon-Edition'||
   e.GITHUB_ACTOR!=='owusuduahephraim1'||
   e.GITHUB_TRIGGERING_ACTOR!==e.GITHUB_ACTOR||
   e.GITHUB_REF!=='refs/heads/main'||e.GITHUB_EVENT_NAME!=='push'||
   !e.RUNNER_TEMP||!e.GITHUB_ENV||
   !/^[a-f0-9]{32}$/i.test(e.CLOUDFLARE_ACCOUNT_ID||'')||
   !e.CLOUDFLARE_API_TOKEN||!e.BOOTSTRAP_DATABASE_URL)
  stop('PROTECTED_OWNER_MAIN_ONLY');
 return e;
}
function gha(name,value){
 fs.appendFileSync(process.env.GITHUB_ENV,name+'='+String(value)+'\n');
}
function command(program,args,opts={}){
 try{return execFileSync(program,args,{cwd:opts.cwd||'.',encoding:'utf8',
   timeout:opts.timeout||120000,env:opts.env||process.env,
   stdio:['ignore','pipe','pipe']}).trim();}
 catch{stop('RESTRICTED_RUNNER_COMMAND_FAILED');}
}
function attestTeacher(){
 const e=requireOwner();
 const url=productionNeonDatabaseUrl(e.BOOTSTRAP_DATABASE_URL,'edusentia_nis_000001');
 const sql="SELECT t.id::text||'|'||m.user_id::text "+
   "FROM app.tenants t JOIN app.tenant_memberships m ON m.tenant_id=t.id "+
   "JOIN authn.users u ON u.id=m.user_id "+
   "WHERE t.code='NIS-000001' AND t.status='active' "+
   "AND m.status='active' AND m.role='class_teacher' AND m.mfa_required "+
   "AND u.disabled_at IS NULL "+
   "AND EXISTS(SELECT 1 FROM authn.sessions s "+
     "WHERE s.user_id=m.user_id AND s.tenant_id=t.id AND s.role='class_teacher' "+
       "AND s.assurance_level>=2 AND s.revoked_at IS NULL AND s.expires_at>now()) "+
   "AND EXISTS(SELECT 1 FROM public.teachers st "+
     "WHERE st.profile_id=m.user_id AND st.active AND st.deleted_at IS NULL)";
 const opts={env:{...process.env,PGOPTIONS:'-c default_transaction_read_only=on'}};
 const query=x=>command('psql',[url,'-XqAt','-v','ON_ERROR_STOP=1','-c',x],{...opts,timeout:60000});
 const db=query("SELECT concat_ws('|',current_setting('neon.project_id',true),"+
   "current_setting('neon.branch_id',true),current_setting('neon.compute_mode',true),"+
   "current_database(),current_user)");
 if(db!=='calm-grass-25059501|br-billowing-sun-b5jctvmk|primary|edusentia_nis_000001|edusentia_runtime')
   stop('WRONG_DATABASE_OR_ROLE');
 const rows=query(sql).split('\n').filter(Boolean);
 if(rows.length!==1||rows[0].split('|').length!==2)stop('AUTHENTICATED_NIPE_TEACHER_NOT_UNIQUE');
 const [tenantId,userId]=rows[0].split('|');
 if(!UUID.test(tenantId)||!UUID.test(userId)||
   createHash('sha256').update(userId).digest('hex')!==TEACHER_HASH)
   stop('NIPE_APPROVED_TEACHER_IDENTITY_MISMATCH');
 const safety=query("SELECT "+
  "(SELECT count(*)=1 FROM app.tenants WHERE code='NIS-000001' AND id='"+tenantId+"'),"+
  "(SELECT count(*)=4 FROM app.schema_migrations WHERE version IN ("+
  "'0110_smart_reminder_preview','0111_smart_push_optin_devices',"+
  "'0112_smart_push_fcm_dispatch','0113_smart_reminder_deadlines')),"+
  "(SELECT count(*)=0 FROM public.smart_push_devices),"+
  "(SELECT count(*)=0 FROM public.smart_push_deliveries),"+
  "(SELECT count(*)=2 FROM pg_class WHERE oid IN ("+
  "'public.smart_push_devices'::regclass,'public.smart_push_deliveries'::regclass)"+
  " AND relrowsecurity AND NOT has_table_privilege('edusentia_worker_runtime',oid,'SELECT'))");
 if(safety!=='t|t|t|t|t')stop('NIPE_PROTECTED_SCHEMA_INCOMPLETE');
 const backup=query("SELECT EXISTS(SELECT 1 FROM public.backup_exports b "+
  "WHERE b.backup_type='full' AND b.status='completed' "+
  "AND b.verification_status='passed' AND b.encrypted IS TRUE "+
  "AND b.completed_at>now()-interval '72 hours' AND b.expires_at>now() "+
  "AND b.verification_checked_at IS NOT NULL AND coalesce(b.storage_bytes,0)>0 "+
  "AND nullif(b.manifest_path,'') IS NOT NULL AND nullif(b.database_path,'') IS NOT NULL "+
  "AND EXISTS(SELECT 1 FROM public.recovery_test_runs r WHERE r.backup_export_id=b.id "+
  "AND r.status='passed' AND coalesce(r.checked_tables,0)>0 "+
  "AND r.completed_at>=b.completed_at))");
 if(backup!=='t')stop('NIPE_ENCRYPTED_BACKUP_RECOVERY_UNVERIFIED');
 return {tenantId,userId};
}
const base=()=>('https://api.cloudflare.com/client/v4/accounts/'+process.env.CLOUDFLARE_ACCOUNT_ID);
async function get(p){
 const r=await fetch(base()+p,{method:'GET',redirect:'error',
  signal:AbortSignal.timeout(20000),
  headers:{Authorization:'Bearer '+process.env.CLOUDFLARE_API_TOKEN,Accept:'application/json'}});
 if(r.status!==200)stop('CLOUDFLARE_GET_HTTP');
 const j=await r.json().catch(()=>null);
 if(j?.success!==true||j.result==null)stop('CLOUDFLARE_GET_UNTRUSTED');
 return j.result;
}
const deployment='/workers/scripts/'+WORKER+'/deployments';
const version=id=>'/workers/workers/'+WORKER+'/versions/'+id;
async function live(){
 const list=await get(deployment);
 return versionMatchesDeployment(list,EXPECTED_LIVE);
}
async function preflight(){
 const e=requireOwner();
 if(!/^sk_live_[A-Za-z0-9_-]{8,}$/.test(e.PAYSTACK_LIVE_PILOT_SECRET_KEY||'')||
    !/^whsec_[A-Za-z0-9_-]{8,}$/.test(e.PAYSTACK_LIVE_PILOT_WEBHOOK_SECRET||''))
  stop('LIVECOMMERCE_PROTECTED_PROVIDER_SECRETS_MISSING');
 const before=await live();
 const [original,modules,paymentOff,prior,secrets]=await Promise.all([
   get(version(EXPECTED_LIVE)),get(version(EXPECTED_LIVE)+'?include=modules'),
   get(version(BASELINE_VERSION)),get(version(APPROVED_VERSION)),
   get('/workers/scripts/'+WORKER+'/secrets')
 ]);
 const profile=attestMetadata(await get(deployment),original,secrets);
 if(profile.versionId!==EXPECTED_LIVE||profile.observedLiveCheckout!==true||
    profile.approvedPriceBindingPinned!==true)stop('EXISTING_LIVE_CHECKOUT_NOT_VERIFIED');
 if(moduleFingerprint(modules,EXPECTED_LIVE).observedFingerprint!==FINGERPRINT)
   stop('SERVING_PAYMENT_SOURCE_FINGERPRINT_DRIFT');
 attestRollbackInventory(paymentOff,prior);
 await smokeBase(); // Baseline health and webhook GET must already work before any promotion.
 const after=await live();
 if(before.deploymentId!==after.deploymentId)stop('SERVING_TRAFFIC_CHANGED_DURING_AUDIT');
 const teacher=attestTeacher();
 gha('NIPE_SMART_PUSH_ORIGINAL',EXPECTED_LIVE);
 gha('NIPE_SMART_PUSH_PILOT_TENANT',teacher.tenantId);
 gha('NIPE_SMART_PUSH_PILOT_TEACHER',teacher.userId);
 console.log('PASS: Serving Live commerce, original JS fingerprint, rollback inventory, Nipe verified backup, 0110–0113 schema, one original MFA class teacher.');
 return {original,teacher};
}
function runWrangler(args,{cwd='candidate/worker'}={}){
 return command('npx',['--yes','wrangler@4.151.3',...args],{cwd,timeout:150000});
}
async function upload(){
 const e=requireOwner();
 if(e.NIPE_SMART_PUSH_ORIGINAL!==EXPECTED_LIVE ||
   !UUID.test(e.NIPE_SMART_PUSH_PILOT_TENANT||'')||
   !UUID.test(e.NIPE_SMART_PUSH_PILOT_TEACHER||''))
   stop('PREUPLOAD_OWNER_PREFLIGHT_MISSING');
 const source=JSON.parse(fs.readFileSync('candidate/worker/wrangler.jsonc','utf8'));
 let config=buildConfig(source,e);
 const original=await get(version(EXPECTED_LIVE));
 const entries=Array.isArray(original?.bindings)?original.bindings:null;
 if(!entries?.length)stop('CURRENT_BINDINGS_UNAVAILABLE');
 const byName=new Map(entries.map(b=>[b.name,b]));
 if(byName.size!==entries.length||byName.has('SMART_PUSH_TOKEN_CRYPTO_KEY_B64'))
   stop('EXISTING_SECRET_COLLISION_OR_DUPLICATE');
 for(const b of entries){
   if(b.type!=='plain_text')continue;
   if(NEW_FLAGS.has(b.name))stop('UNEXPECTED_PREEXISTING_SMART_PUSH_BINDING');
   config.vars[b.name]=b.text;
 }
 for(const name of Object.keys(config.vars))
   if(!byName.has(name)&&!NEW_FLAGS.has(name))
     stop('UNREVIEWED_NEW_NON_PUSH_BINDING_'+name);
 const tid=e.NIPE_SMART_PUSH_PILOT_TENANT,uid=e.NIPE_SMART_PUSH_PILOT_TEACHER;
 Object.assign(config.vars,{
   SMART_REMINDERS_ENABLED:'true',
   SMART_PUSH_DEVICE_ENROLLMENT_ENABLED:'true',
   SMART_PUSH_DELIVERY_ENABLED:'false',
   SMART_PUSH_PILOT_TENANT_ID:tid,
   SMART_PUSH_PILOT_TEACHER_USER_ID:uid,
   FIREBASE_FCM_PROJECT_ID:PROJECT
 });
 if(config.workers_dev!==false||config.preview_urls!==false||
   config.routes?.[0]?.pattern!=='api.edusentia.com'||
   config.r2_buckets?.[0]?.bucket_name!=='edusentia-enterprise-neon')
   stop('PRODUCTION_WORKER_ROUTING_OR_R2_CHANGED');
 if(config.vars.PAYSTACK_MODE!=='live'||
    config.vars.PAYSTACK_LIVE_APPROVED!=='true'||
    config.vars.BILLING_CHECKOUT_ENABLED!=='true'||
    config.vars.SMART_PUSH_DELIVERY_ENABLED!=='false'||
    config.vars.PLATFORM_EMAIL_NOTIFICATIONS_ENABLED!=='true'||
    config.vars.SCHOOL_ADMIN_SELF_SERVICE_RESET_ENABLED!=='true')
   stop('LIVE_PAYSTACK_OR_EMAIL_OR_PUSH_FLAGS_UNSAFE');
 const root='candidate/worker';
 const configFile=path.join(root,'wrangler-nipe-smart-push-owner-private.jsonc');
 const secretsFile=path.join(e.RUNNER_TEMP,'nipe-smart-push-secret-bundle.json');
 const tag='nipe-smart-push-enroll-no-fcm-'+e.GITHUB_RUN_ID+'-'+(e.GITHUB_RUN_ATTEMPT||'1');
 try{
   fs.writeFileSync(configFile,JSON.stringify(config,null,2)+'\n',{mode:0o600});
   fs.writeFileSync(secretsFile,JSON.stringify({
     PAYSTACK_SECRET_KEY:e.PAYSTACK_LIVE_PILOT_SECRET_KEY,
     PAYSTACK_WEBHOOK_SECRET:e.PAYSTACK_LIVE_PILOT_WEBHOOK_SECRET,
     SMART_PUSH_TOKEN_CRYPTO_KEY_B64:randomBytes(32).toString('base64url')
   }),{mode:0o600});
   if((await live()).versionId!==EXPECTED_LIVE)stop('SERVING_CHANGED_BEFORE_ZERO_TRAFFIC_UPLOAD');
   runWrangler(['versions','upload','--config',path.basename(configFile),'--env=',
     '--strict','--keep-vars','--secrets-file',secretsFile,
     '--experimental-provision=false','--experimental-auto-create=false',
     '--tag',tag,'--message','One Nipe teacher can opt in, FCM sending disabled, NO TRAFFIC']);
   const candidate=findNewVersion(JSON.parse(runWrangler(['versions','list','--json'])),tag);
   if(candidate===EXPECTED_LIVE||!UUID.test(candidate))stop('AMBIGUOUS_UPLOADED_VERSION');
   gha('NIPE_SMART_PUSH_CANDIDATE',candidate);
   const after=await live();
   if(after.versionId!==EXPECTED_LIVE)
     stop('ZERO_TRAFFIC_UPLOAD_CHANGED_LIVE_TRAFFIC');
   console.log('PASS: Nipe-only consented enrollment Worker uploaded inactive, production FCM delivery OFF, Paystack Live still serving unchanged.');
 }finally{
   try{fs.unlinkSync(configFile);}catch{}
   try{fs.unlinkSync(secretsFile);}catch{}
 }
}
function sameOldBinding(a,b){
 if(!b||a.name!==b.name||a.type!==b.type)return false;
 if(a.type==='plain_text')return a.text===b.text;
 if(a.type==='r2_bucket')return a.bucket_name===b.bucket_name;
 // For protected secrets only compare names/types; Cloudflare never returns values.
 if(a.type==='secret_text')return true;
 return JSON.stringify(a)===JSON.stringify(b);
}
async function attest(){
 const e=requireOwner(),candidate=e.NIPE_SMART_PUSH_CANDIDATE;
 if(!UUID.test(candidate||'')||candidate===EXPECTED_LIVE)stop('CANDIDATE_MISSING');
 if((await live()).versionId!==EXPECTED_LIVE)stop('SERVING_CHANGED_BEFORE_CANDIDATE_ATTEST');
 const [original,proposal]=await Promise.all([
   get(version(EXPECTED_LIVE)),get(version(candidate))
 ]);
 if(proposal.id!==candidate||!Array.isArray(proposal.bindings))stop('CANDIDATE_UNAVAILABLE');
 const old=new Map(original.bindings.map(b=>[b.name,b]));
 const next=new Map(proposal.bindings.map(b=>[b.name,b]));
 if(old.size!==original.bindings.length||next.size!==proposal.bindings.length)
   stop('DUPLICATE_OR_INCOMPLETE_BINDINGS');
 for(const [k,b] of old)if(!sameOldBinding(b,next.get(k)))
   stop('EXISTING_COMMERCIAL_BINDING_CHANGED_'+k);
 for(const [k,b] of next)if(!old.has(k)&&!NEW_FLAGS.has(k))
   stop('UNREVIEWED_NEW_BINDING_'+k);
 const requireText=(k,v)=>{
   if(next.get(k)?.type!=='plain_text'||next.get(k)?.text!==v)
     stop('NEW_PILOT_BINDING_INVALID_'+k);
 };
 requireText('SMART_REMINDERS_ENABLED','true');
 requireText('SMART_PUSH_DEVICE_ENROLLMENT_ENABLED','true');
 requireText('SMART_PUSH_DELIVERY_ENABLED','false');
 requireText('SMART_PUSH_PILOT_TENANT_ID',e.NIPE_SMART_PUSH_PILOT_TENANT);
 requireText('SMART_PUSH_PILOT_TEACHER_USER_ID',e.NIPE_SMART_PUSH_PILOT_TEACHER);
 requireText('FIREBASE_FCM_PROJECT_ID',PROJECT);
 if(next.get('SMART_PUSH_TOKEN_CRYPTO_KEY_B64')?.type!=='secret_text')
   stop('ENCRYPTED_TOKEN_SECRET_MISSING');
 if((await live()).versionId!==EXPECTED_LIVE)
   stop('SERVING_DRIFTED_DURING_CANDIDATE_ATTEST');
 gha('NIPE_SMART_PUSH_CANDIDATE_VERIFIED','true');
 console.log('PASS: 0% Smart Push candidate has exact historical Live commercial descriptors, new encrypted token secret, owner-only school/teacher, FCM OFF.');
}
async function smokeBase(){
 const health=await fetch('https://api.edusentia.com/api/health',{redirect:'error',signal:AbortSignal.timeout(15000)});
 if(health.status!==200)stop('HEALTH_NOT_200');
 const body=await health.json().catch(()=>null);
 if(body?.ok!==true||body?.database!==true||body?.storage!==true||
    body?.service!=='edusentia-neon-api')stop('PRODUCTION_WORKER_HEALTH_INVALID');
 const webhook=await fetch('https://api.edusentia.com/api/billing/paystack/webhook',{
   method:'GET',redirect:'error',signal:AbortSignal.timeout(15000)});
 if(webhook.status!==405)stop('PAYSTACK_WEBHOOK_SAFE_GET_CHANGED');
 return true;
}
async function smoke(){
 await smokeBase();
 for(const route of ['/api/smart-reminders','/api/smart-push/preferences']){
   const r=await fetch('https://api.edusentia.com'+route,{redirect:'error',
     headers:{Accept:'application/json'},signal:AbortSignal.timeout(15000)});
   if(![401,403].includes(r.status))
     stop('UNAUTHENTICATED_PUSH_ROUTE_NOT_DENIED');
 }
 return true;
}
async function promote(){
 const e=requireOwner(),candidate=e.NIPE_SMART_PUSH_CANDIDATE;
 if(e.NIPE_SMART_PUSH_CANDIDATE_VERIFIED!=='true'||
    !UUID.test(candidate||'')||candidate===EXPECTED_LIVE)
   stop('NO_PROTECTED_INACTIVE_CANDIDATE_APPROVAL');
 if((await live()).versionId!==EXPECTED_LIVE)stop('PAYSTACK_TRAFFIC_CHANGED_BEFORE_PROMOTION');
 let started=false;
 const deploy=(id,message)=>runWrangler(['versions','deploy',id+'@100%',
   '--name',WORKER,'--yes','--message',message]);
 try{
   started=true;
   deploy(candidate,'Nipe Class Teacher Smart Push enrollment only; FCM sending OFF; Paystack unchanged');
   const serving=await get(deployment);
   versionMatchesDeployment(serving,candidate);
   await smoke();
   const updated=versionMatchesDeployment(await get(deployment),candidate);
   if(!updated.deploymentId)stop('PROMOTED_DEPLOYMENT_NOT_ATTESTED');
   console.log('PASS: Nipe-only Smart Push preview/enrollment is serving at 100%, FCM sending OFF, Live Paystack healthy.');
   gha('NIPE_SMART_PUSH_ENROLLMENT_SERVING','true');
 }catch{
   if(started){
     let rollbackVerified=false;
     try{
       deploy(EXPECTED_LIVE,'Automatic Nipe Smart Push rollback to original 100% Live Paystack');
       const restored=versionMatchesDeployment(await get(deployment),EXPECTED_LIVE);
       if(restored.deploymentId){await smokeBase();rollbackVerified=true;}
     }catch{rollbackVerified=false;}
     if(rollbackVerified)stop('PROMOTION_FAILED_ORIGINAL_ROLLBACK_VERIFIED');
     stop('CRITICAL_ROLLBACK_UNVERIFIED_OWNER_INTERVENTION_REQUIRED');
   }
   stop('PROMOTION_REFUSED_BEFORE_TRAFFIC_CHANGE');
 }
}
try{
 const mode=process.argv[2];
 if(mode==='preflight')await preflight();
 else if(mode==='upload')await upload();
 else if(mode==='attest')await attest();
 else if(mode==='promote')await promote();
 else stop('UNKNOWN_OWNER_MODE');
}catch(e){
 console.error('::error::'+String(e?.message||'NIPE_REVIEW_REQUIRED').slice(0,140));
 process.exitCode=1;
}
