#!/usr/bin/env node
/**
 * Read-only R2 REST privilege discovery for the EXISTING GitHub Cloudflare token.
 * Does not list full inventories, read object bodies, write to buckets or log secrets.
 */
const buckets=['edusentia-enterprise-neon','edusentia-nipe-disaster-recovery'];
const account=String(process.env.CLOUDFLARE_ACCOUNT_ID||'');
const token=String(process.env.CLOUDFLARE_API_TOKEN||'');
if(!/^[0-9a-f]{32}$/i.test(account)||token.length<20) {
  console.error('Existing Cloudflare GitHub credentials are missing or malformed');
  process.exit(2);
}
let good=true;
for(const bucket of buckets){
  const url=new URL('https://api.cloudflare.com/client/v4/accounts/'+account+'/r2/buckets/'+bucket+'/objects');
  url.searchParams.set('per_page','1');
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),15000);
  try {
    const response=await fetch(url,{method:'GET',headers:{authorization:'Bearer '+token},signal:controller.signal});
    let responseBody;
    try{responseBody=await response.json();}catch{responseBody=null;}
    const success=response.ok&&responseBody?.success===true&&Array.isArray(responseBody?.result);
    console.log(bucket+': '+(success?'R2_REST_LIST_PASS':'R2_REST_LIST_BLOCKED')+' (HTTP '+response.status+')');
    if(!success)good=false;
  }catch{
    good=false;
    console.log(bucket+': R2_REST_LIST_UNAVAILABLE');
  }finally{
    clearTimeout(timeout);
  }
}
if(!good){
  console.error('Existing token does not demonstrate access to both R2 buckets. No objects read or changed.');
  process.exitCode=1;
}else{
  console.log('Existing token can LIST both buckets. This does NOT establish write permission or independent restore.');
}
