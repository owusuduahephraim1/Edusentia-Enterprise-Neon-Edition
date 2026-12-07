import test from 'node:test';
import assert from 'node:assert/strict';
import {assessEmailDns,flattenTxt,run} from '../scripts/edusentia-business-mail-dns-evidence.mjs';

const healthy={
 mx:[{exchange:'mx.zoho.com',priority:10},{exchange:'mx2.zoho.com',priority:20},{exchange:'mx3.zoho.com',priority:50}],
 rootTxt:['v=spf1 include:zohomail.com ~all','zoho-verification=proof'],
 dkimTxt:['v=DKIM1; k=rsa; p='+'M'.repeat(130)],
 dmarcTxt:['v=DMARC1; p=none; sp=none; adkim=r; aspf=r; pct=100']
};
test('actual Zoho records and monitoring-only DMARC satisfy business mail DNS',()=>{
 const result=assessEmailDns(healthy);
 assert.equal(result.full_public_dns_match,true);
 assert.equal(result.production_app_transactional_mail_verified,false);
 assert.equal(result.resend_production_secret_verified,false);
});
test('duplicate SPF is a hard DNS failure',()=>{
 const result=assessEmailDns({...healthy,rootTxt:[...healthy.rootTxt,'v=spf1 -all']});
 assert.equal(result.spf_count,2);
 assert.equal(result.full_public_dns_match,false);
});
test('extra MX routing or missing DKIM prevents false mail DNS certification',()=>{
 assert.equal(assessEmailDns({...healthy,mx:[...healthy.mx,{exchange:'mx.other.net',priority:5}]}).full_public_dns_match,false);
 assert.equal(assessEmailDns({...healthy,dkimTxt:[]}).full_public_dns_match,false);
});
test('DMARC enforcement cannot be silently substituted or reported as monitoring',()=>{
 assert.equal(assessEmailDns({...healthy,dmarcTxt:['v=DMARC1; p=reject; sp=none; adkim=r; aspf=r; pct=100']}).dmarc_monitoring_policy_present,false);
 assert.equal(assessEmailDns({...healthy,dmarcTxt:[...healthy.dmarcTxt,healthy.dmarcTxt[0]]}).full_public_dns_match,false);
});
test('DNS TXT multi-chunk replies reassemble correctly',()=>{
 assert.deepEqual(flattenTxt([['v=spf1 include:','zohomail.com ~all']]),['v=spf1 include:zohomail.com ~all']);
});
test('no network and no secrets required to check provider DNS fixtures',async()=>{
 const p=await run({resolver:{
   resolveMx:async()=>healthy.mx,
   resolveTxt:async host=>{
     if(host==='edusentia.com')return healthy.rootTxt.map(x=>[x]);
     if(host==='zmail._domainkey.edusentia.com')return healthy.dkimTxt.map(x=>[x]);
     if(host==='_dmarc.edusentia.com')return healthy.dmarcTxt.map(x=>[x]);
     throw Error('Unexpected DNS query');
   }
 }});
 assert.equal(p.business_mail_dns_status,'PUBLIC_DNS_PASS');
 assert.equal(p.cloudflare_modified,false);
 assert.equal(p.worker_modified,false);
});
