#!/usr/bin/env node
// Live QA probe: one NON-SENSITIVE synthetic object only in the recovery bucket.
// No production source access beyond read-only preflight; always attempt cleanup.
import {createHash} from 'node:crypto';
const account=String(process.env.CLOUDFLARE_ACCOUNT_ID||'');
const token=String(process.env.CLOUDFLARE_API_TOKEN||'');
const run=String(process.env.GITHUB_RUN_ID||'');
const attempt=String(process.env.GITHUB_RUN_ATTEMPT||'');
if(!/^[a-f0-9]{32}$/i.test(account)||token.length<20||
   !/^\d{6,20}$/.test(run)||!/^\d{1,3}$/.test(attempt)){
  throw Error('Missing protected Cloudflare identity or safe GitHub run ID');
}
const key='diagnostics/nipe-r2-access-test-'+run+'-'+attempt+'.txt';
const url='https://api.cloudflare.com/client/v4/accounts/'+account+
  '/r2/buckets/edusentia-nipe-disaster-recovery/objects/'+key;
const auth={Authorization:'Bearer '+token};
const body=Buffer.from('edusentia-synthetic-r2-recovery-permission-probe\n','utf8');
let created=false;
try {
  const existing=await fetch(url,{headers:auth});
  if(existing.status!==404)throw Error('Diagnostic object already exists or cannot be preflighted (HTTP '+existing.status+')');
  const res=await fetch(url,{method:'PUT',headers:{...auth,'Content-Type':'application/octet-stream','If-None-Match':'*'},body});
  if(!res.ok)throw Error('R2 REST write not authorized (HTTP '+res.status+')');
  created=true;
  const parsed=await res.json();
  if(parsed.success!==true||parsed.result?.key!==key)
    throw Error('R2 REST upload was not acknowledged');
  const overwrite=await fetch(url,{method:'PUT',headers:{...auth,'Content-Type':'application/octet-stream','If-None-Match':'*'},body});
  if(overwrite.status!==412)throw Error('Conditional non-overwrite safeguard NOT enforced (HTTP '+overwrite.status+')');
  const read=await fetch(url,{headers:auth});
  if(!read.ok)throw Error('R2 REST readback failed (HTTP '+read.status+')');
  const result=Buffer.from(await read.arrayBuffer());
  if(createHash('sha256').update(body).digest('hex')!==createHash('sha256').update(result).digest('hex'))
    throw Error('Diagnostic object SHA256 mismatch');
  console.log('R2 conditional no-overwrite 412 + SHA256 readback PASS (synthetic recovery object only)');
} finally {
  if(created){
    const rm=await fetch(url,{method:'DELETE',headers:auth});
    if(!rm.ok)throw Error('Synthetic cleanup failed, requires manual inspection (HTTP '+rm.status+')');
    console.log('Synthetic recovery diagnostic deleted; production source untouched');
  }
}
