#!/usr/bin/env node
/**
 * Cloudflare DNS, read-only. Uses already-provisioned GitHub protected token.
 * Never shows record contents or tokens; never changes zone or email routing.
 */
import {pathToFileURL} from "node:url";
export function summarizeDns(records){
  const exists=(type,name)=>records.some(r=>r.type===type&&r.name===name);
  const root='edusentia.com',notify='notify.edusentia.com';
  const rootTxt=records.filter(r=>r.type==='TXT'&&r.name===root);
  const notifyTxt=records.filter(r=>r.type==='TXT'&&r.name===notify);
  const dmarcTxt=records.filter(r=>r.type==='TXT'&&r.name==='_dmarc.'+root);
  return {
    mx_root_count:records.filter(r=>r.type==='MX'&&r.name===root).length,
    mx_notify_count:records.filter(r=>r.type==='MX'&&r.name===notify).length,
    root_spf_present:rootTxt.some(r=>r.content?.startsWith('v=spf1')),
    notify_spf_present:notifyTxt.some(r=>r.content?.startsWith('v=spf1')),
    root_dmarc_present:dmarcTxt.some(r=>r.content?.startsWith('v=DMARC1')),
    potential_dkim_record_names:records.filter(r=>/^([^.]|\.[^.])+._domainkey\.(notify\.)?edusentia\.com$/.test(r.name)&&
       (r.type==='CNAME'||r.type==='TXT')).map(r=>r.name).slice(0,15),
    root_mailboxes_provider_verified:false,
    transactional_inbox_delivery_verified:false
  };
}
async function main(){
  const token=String(process.env.CLOUDFLARE_API_TOKEN||'');
  if(token.length<20)throw Error('Existing protected Cloudflare token missing');
  const head={authorization:'Bearer '+token};
  async function api(url){
    const r=await fetch(url,{headers:head,signal:AbortSignal.timeout(30000)});
    const j=await r.json().catch(()=>null);
    if(!r.ok||j?.success!==true)throw Error('Cloudflare DNS read denied, HTTP '+r.status);
    return j.result;
  }
  let zone=null;
  try{
    const zones=await api('https://api.cloudflare.com/client/v4/zones?name=edusentia.com&per_page=50');
    zone=zones?.find(z=>z.name==='edusentia.com')?.id;
  }catch{
    console.log(JSON.stringify({status:'UNVERIFIED',reason:'Existing token lacks zone read or account is not DNS authority. No DNS writes.'}));
    return;
  }
  if(!zone){
    console.log(JSON.stringify({status:'UNVERIFIED',reason:'edusentia.com zone not found in this Cloudflare account. No DNS writes.'}));
    return;
  }
  const records=[],types=['MX','TXT','CNAME'];
  for(const type of types){
    for(let page=1;page<=5;page++){
      const data=await api('https://api.cloudflare.com/client/v4/zones/'+zone+
        '/dns_records?type='+type+'&per_page=100&page='+page);
      if(!Array.isArray(data))throw Error('DNS records returned invalid shape');
      records.push(...data);
      if(data.length<100)break;
    }
  }
  const report=summarizeDns(records);
  console.log(JSON.stringify({status:'READONLY_DNS_INVENTORY_PASS',
    dns_zone_accessible:true,...report,provider_account_verified:false,production_email_send_performed:false}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  main().catch(e=>{console.error('DNS inventory UNVERIFIED: '+String(e?.message||'unknown').slice(0,150));process.exitCode=1;});
}
