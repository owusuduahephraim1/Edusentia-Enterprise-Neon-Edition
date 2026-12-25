#!/usr/bin/env node
/**
 * External, read-only public DNS authentication audit.
 * No provider token, private DNS, user email or secret is read or printed.
 * Complements owner-provided Zoho screenshots with independently resolved records.
 */
import dns from 'node:dns/promises';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
const DOMAIN='edusentia.com';
const TXT_HOSTS={root:DOMAIN,dkim:'zmail._domainkey.'+DOMAIN,dmarc:'_dmarc.'+DOMAIN};
const MX_EXPECTED=[{exchange:'mx.zoho.com',priority:10},{exchange:'mx2.zoho.com',priority:20},{exchange:'mx3.zoho.com',priority:50}];

export function flattenTxt(chunks){
  return (chunks||[]).filter(Array.isArray).map(a=>a.join(''));
}
export function assessEmailDns({mx=[],rootTxt=[],dkimTxt=[],dmarcTxt=[]}={}){
  const exchanges=mx.map(m=>({exchange:String(m.exchange||'').toLowerCase().replace(/\.$/,''),priority:Number(m.priority)}));
  const mxMatched=MX_EXPECTED.every(x=>exchanges.some(y=>x.exchange===y.exchange&&x.priority===y.priority));
  const unexpectedMx=exchanges.filter(x=>!MX_EXPECTED.some(y=>x.exchange===y.exchange&&x.priority===y.priority));
  const spf=rootTxt.filter(s=>/^v=spf1(?:\s|$)/i.test(s));
  const spfExact=spf.length===1 && spf[0].replace(/\s+/g,' ').trim()==='v=spf1 include:zohomail.com ~all';
  const dkimPresent=dkimTxt.some(s=>/^v=DKIM1;/i.test(s)&&/\bp=(?:[A-Za-z0-9+/=]{32,})/.test(s));
  const dmarcs=dmarcTxt.filter(s=>/^v=DMARC1;/i.test(s));
  const normalized=dmarcs[0]||'';
  const dmarcFields=Object.fromEntries(normalized.split(';').map(s=>s.trim()).filter(x=>x.includes('=')).map(x=>x.split(/=(.*)/s).slice(0,2)));
  const dmarcMonitor=dmarcs.length===1&&dmarcFields.v==='DMARC1'&&dmarcFields.p==='none'&&
    dmarcFields.sp==='none'&&dmarcFields.adkim==='r'&&dmarcFields.aspf==='r'&&dmarcFields.pct==='100';
  return {
    mx_expected_all_present:mxMatched,
    mx_unexpected_count:unexpectedMx.length,
    spf_count:spf.length,
    spf_exact_single_zoho_policy:spfExact,
    zoho_dkim_selector_present:dkimPresent,
    dmarc_count:dmarcs.length,
    monitoring_dmarc_policy_present:dmarcMonitor,
    full_public_dns_match:mxMatched&&unexpectedMx.length===0&&spfExact&&dkimPresent&&dmarcMonitor,
    mailbox_send_and_receive_verified_from_owner_evidence_only:true,
    mailbox_mfa_verified_from_owner_evidence_only:true,
    resend_production_secret_verified:false,
    production_app_transactional_mail_verified:false
  };
}
async function resolveSafe(fn){
  try{return {ok:true,value:await fn()};}
  catch(e){return {ok:false,code:String(e?.code||'DNS_ERROR').slice(0,50),value:[]};}
}
export async function run({resolver=dns}={}){
  const [mx,root,dkim,dmarc]=await Promise.all([
    resolveSafe(()=>resolver.resolveMx(DOMAIN)),
    resolveSafe(()=>resolver.resolveTxt(TXT_HOSTS.root)),
    resolveSafe(()=>resolver.resolveTxt(TXT_HOSTS.dkim)),
    resolveSafe(()=>resolver.resolveTxt(TXT_HOSTS.dmarc))
  ]);
  const status=assessEmailDns({
    mx:mx.value,rootTxt:flattenTxt(root.value),
    dkimTxt:flattenTxt(dkim.value),dmarcTxt:flattenTxt(dmarc.value)
  });
  const report={
    schema:'edusentia-business-mail-public-dns-v1',
    observed_at:new Date().toISOString(),
    domain:DOMAIN,mailbox:'info@edusentia.com',
    business_mail_dns_status:status.full_public_dns_match?'PUBLIC_DNS_PASS':'PUBLIC_DNS_UNVERIFIED',
    ...status,
    dns_lookup_success:{mx:mx.ok,spf:root.ok,dkim:dkim.ok,dmarc:dmarc.ok},
    cloudflare_modified:false,zoho_modified:false,worker_modified:false,
    note:'Public DNS validation only; owner-attested two-way mailbox test is separate. Production Resend remains untested.'
  };
  return report;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  run().then(report=>{
    const p='/tmp/edusentia-business-mail-dns-evidence.json';
    fs.writeFileSync(p,JSON.stringify(report,null,2)+'\n',{mode:0o600});
    console.log(JSON.stringify({
      mail_dns:report.business_mail_dns_status,
      mx_pass:report.mx_expected_all_present,
      other_mx:report.mx_unexpected_count,
      single_spf_pass:report.spf_exact_single_zoho_policy,
      dkim_pass:report.zoho_dkim_selector_present,
      dmarc_pass:report.monitoring_dmarc_policy_present,
      production_resend_certified:false,write_actions:false
    }));
  }).catch(err=>{
    console.error('READ_ONLY_MAIL_DNS_AUDIT_FAILED '+String(err?.message||'unknown').slice(0,140));
    process.exitCode=1;
  });
}
