#!/usr/bin/env node
/**
 * Live Cloudflare Workers mail-binding names only, using existing read-only
 * GitHub Actions credentials. Never reads or emits secret values.
 */
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
const WORKERS=['edusentia-enterprise-neon-api-staging','edusentia-enterprise-neon-api'];
const FROM='Edusentia <no-reply@notify.edusentia.com>';
export function summarizeMailBindings(bindings){
  if(!Array.isArray(bindings))return {accessible:false,transactional_secret_present:false,correct_sender_present:false};
  const names=new Set(bindings.filter(x=>x?.type==='secret_text').map(x=>x.name));
  const sender=bindings.find(x=>x?.type==='plain_text'&&x?.name==='EMAIL_FROM');
  return {
    accessible:true,
    transactional_secret_present:names.has('RESEND_API_KEY'),
    correct_sender_present:sender?.text===FROM,
    sender_binding_present:bindings.some(x=>x?.name==='EMAIL_FROM'),
    sender_binding_type:bindings.find(x=>x?.name==='EMAIL_FROM')?.type||'absent',
    app_applicant_login_enabled:bindings.some(x=>x?.type==='plain_text'&&x?.name==='SCHOOL_APPLICANT_LOGIN_ENABLED'&&x.text==='true'),
    payment_live_enabled:bindings.some(x=>x?.type==='plain_text'&&x?.name==='PAYSTACK_LIVE_APPROVED'&&x.text==='true')
  };
}
export async function inspect({fetchImpl=fetch,env=process.env}={}){
  const token=String(env.CLOUDFLARE_API_TOKEN||'');
  const account=String(env.CLOUDFLARE_ACCOUNT_ID||'');
  if(!token||!/^[a-f0-9]{32}$/i.test(account))throw Error('Existing protected Cloudflare access unavailable');
  const status={};
  for(const worker of WORKERS){
    const r=await fetchImpl('https://api.cloudflare.com/client/v4/accounts/'+account+'/workers/scripts/'+worker+'/settings',{
      headers:{Authorization:'Bearer '+token},
      signal:AbortSignal.timeout(25000)
    });
    const b=await r.json().catch(()=>null);
    status[worker]=r.ok&&b?.success===true?summarizeMailBindings(b.result?.bindings):{
      accessible:false,transactional_secret_present:false,
      correct_sender_present:false,http_status:r.status
    };
  }
  return {
    schema:'edusentia-mail-worker-binding-presence-v1',
    observed_at:new Date().toISOString(),
    staging:status[WORKERS[0]],production:status[WORKERS[1]],
    github_actions_resend_secret_present:env.RESEND_GITHUB_KEY_PRESENT==='true',
    secret_values_read:false,provider_email_sent:false,worker_deployed:false,
    production_checkout_enabled_by_this_audit:false,
    production_transactional_email_ready:
      status[WORKERS[1]].accessible===true &&
      status[WORKERS[1]].transactional_secret_present===true &&
      status[WORKERS[1]].correct_sender_present===true,
    note:'Presence is not verified applicant delivery. A separate approved synthetic recipient and QA tenant test are required.'
  };
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  inspect().then(v=>{
    fs.writeFileSync('/tmp/edusentia-resend-worker-readonly.json',JSON.stringify(v,null,2)+'\n',{mode:0o600});
    console.log(JSON.stringify({staging:v.staging,production:v.production,transactional_app_ready:v.production_transactional_email_ready,
      existing_github_actions_resend_secret_present:v.github_actions_resend_secret_present,
      secret_values_read:false,changes_made:false}));
  }).catch(e=>{console.error('Mail binding inspection unavailable: '+String(e.message||'unknown').slice(0,180));process.exitCode=1;});
}
