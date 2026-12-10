#!/usr/bin/env node
/**
 * Same-account R2 encrypted backup replica using EXISTING GitHub Cloudflare API token.
 * No S3 access keys. Never reads plaintext, writes the source, restores a tenant or deploys a Worker.
 * Protect any actual run behind an owner-reviewed, manually approved workflow.
 */
import {createHash} from 'node:crypto';
import {writeFileSync,readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const SOURCE='edusentia-enterprise-neon';
const DEST='edusentia-nipe-disaster-recovery';
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const KEY=/^[A-Za-z0-9][A-Za-z0-9_-]{7,79}$/;
const ACCOUNT=/^[a-f0-9]{32}$/i;
const REQUIRED=['index.json','manifest.json.nisb','database/database.json.gz.nisb'];

export function plan(o){
  if(!UUID.test(o.tenantId)||!UUID.test(o.backupId)||!KEY.test(o.backupKey)||
    !ACCOUNT.test(o.accountId)||!Number.isSafeInteger(o.encryptedObjects)||
    o.encryptedObjects<1||o.encryptedObjects>10000)
    throw Error('Invalid exact tenant, backup, Cloudflare account or inventory inputs');
  return {
    prefix:'tenants/'+o.tenantId.toLowerCase()+'/system-backups/full/'+o.backupKey+'/',
    expected:o.encryptedObjects+REQUIRED.length,
    backupId:o.backupId,
    accountId:o.accountId
  };
}
function relativeKey(k,prefix){
  if(!k.startsWith(prefix))throw Error('Source or recovery object escapes selected backup prefix');
  const rel=k.slice(prefix.length);
  if(!rel||rel.startsWith('/')||rel.includes('\\')||rel.includes('\0')||
     rel.split('/').some(s=>!s||s==='.'||s==='..'))throw Error('Unsafe archive object path');
  return rel;
}
export function validateInventory(items,p){
  if(!Array.isArray(items)||items.length!==p.expected)throw Error('Encrypted backup inventory count mismatch');
  const names=new Set();
  let total=0;
  for(const item of items){
    if(typeof item?.key!=='string'||!Number.isSafeInteger(item.size)||item.size<0)
      throw Error('Invalid R2 inventory metadata');
    const rel=relativeKey(item.key,p.prefix);
    if(names.has(rel))throw Error('Duplicated archive R2 object');
    names.add(rel);
    total+=item.size;
  }
  if(total<=0||total>1073741824)throw Error('Encrypted backup byte ceiling exceeded');
  for(const required of REQUIRED)if(!names.has(required))throw Error('Missing encrypted archive component');
  return {total,names};
}
function sha(b){return createHash('sha256').update(b).digest('hex');}
function same(a,b){return a.length===b.length&&sha(a)===sha(b);}
export async function copyEncryptedArchive(cfg,io){
  const p=plan(cfg);
  const original=await io.list(SOURCE,p.prefix),src=validateInventory(original,p);
  const before=await io.list(DEST,p.prefix);
  if(cfg.requireEmptyDest===true&&before.length!==0)
    throw Error('Recovery prefix must be empty for the one-time owner-approved transfer');
  if(before.length>p.expected)throw Error('Recovery prefix has unexpected object count');
  const sourceByKey=new Map(original.map(o=>[o.key,o]));
  for(const item of before){
    if(!sourceByKey.has(item.key))throw Error('Unexpected existing recovery object; refusing mutation');
  }
  const digests=[];
  for(const obj of original){
    const ciphertext=await io.get(SOURCE,obj.key);
    if(!ciphertext||ciphertext.length!==obj.size)throw Error('Source ciphertext missing or length changed');
    const existing=await io.get(DEST,obj.key);
    if(existing){
      if(!same(ciphertext,existing))throw Error('Existing recovery bytes differ; immutable-copy stop');
    }else{
      await io.put(DEST,obj.key,ciphertext,obj.contentType);
      const reloaded=await io.get(DEST,obj.key);
      if(!reloaded||!same(ciphertext,reloaded))throw Error('New recovery object failed full remote SHA256 readback');
    }
    digests.push(obj.key+':'+obj.size+':'+sha(ciphertext));
  }
  const stableSource=await io.list(SOURCE,p.prefix);
  if(JSON.stringify(stableSource.map(x=>[x.key,x.size,x.etag]).sort())!==
     JSON.stringify(original.map(x=>[x.key,x.size,x.etag]).sort()))
    throw Error('Production encrypted source inventory changed during transfer');
  const after=await io.list(DEST,p.prefix);
  const dst=validateInventory(after,p);
  if(dst.total!==src.total||
    [...dst.names].sort().join('\n')!==[...src.names].sort().join('\n'))
    throw Error('Recovery object inventory changed or did not match');
  return {
    status:'complete-ciphertext-readback',
    backup_id:p.backupId,
    source_bucket:SOURCE,
    recovery_bucket:DEST,
    objects_verified:p.expected,
    bytes_verified:src.total,
    ciphertext_inventory_sha256:sha(Buffer.from(digests.sort().join('\n'))),
    same_cloudflare_account:true,
    full_neon_restore_certified:false,
    completed_at:new Date().toISOString()
  };
}
function client(account,token){
  const headers={authorization:'Bearer '+token};
  function endpoint(bucket,key=''){
    const suffix=key?'/'+key.split('/').map(encodeURIComponent).join('/'):'';
    return 'https://api.cloudflare.com/client/v4/accounts/'+account+
      '/r2/buckets/'+bucket+'/objects'+suffix;
  }
  async function request(url,opts={}){
    const res=await fetch(url,{...opts,headers:{...headers,...opts.headers},
      signal:AbortSignal.timeout(180000)});
    return res;
  }
  async function list(bucket,prefix){
    const objects=[];let cursor='';
    for(let i=0;i<30;i++){
      const url=new URL(endpoint(bucket));
      url.searchParams.set('prefix',prefix);
      url.searchParams.set('per_page','1000');
      if(cursor)url.searchParams.set('cursor',cursor);
      const res=await request(url);
      const json=await res.json().catch(()=>null);
      if(!res.ok||json?.success!==true||!Array.isArray(json.result))
        throw Error('Cloudflare R2 REST inventory request denied for '+bucket+' (HTTP '+res.status+')');
      for(const obj of json.result)objects.push({key:obj.key,size:obj.size,etag:obj.etag,
        contentType:obj.http_metadata?.contentType==='application/json'?'application/json':'application/octet-stream'});
      if(!json.result_info?.is_truncated)return objects;
      if(!json.result_info?.cursor)throw Error('Cloudflare R2 continuation cursor missing');
      cursor=json.result_info.cursor;
    }
    throw Error('R2 archive inventory exceeds allowed pages');
  }
  async function get(bucket,key){
    const res=await request(endpoint(bucket,key));
    if(res.status===404)return null;
    if(!res.ok)throw Error('R2 encrypted object GET denied for '+bucket+' (HTTP '+res.status+')');
    const bytes=Buffer.from(await res.arrayBuffer());
    if(bytes.length>300000000)throw Error('Encrypted object exceeds permitted single-transfer ceiling');
    return bytes;
  }
  async function put(bucket,key,bytes,contentType){
    if(bucket!==DEST)throw Error('Only pre-approved recovery bucket may be written');
    // Cloudflare REST bearer Upload Object did NOT enforce If-None-Match in live QA.
    // This is a guarded copy into an empty uniquely scoped recovery prefix, NOT
    // an atomic immutable PUT. Recheck immediately and stop on any existing key.
    const prior=await request(endpoint(bucket,key));
    if(prior.status!==404)throw Error('Recovery key already present or inaccessible; refusing write (HTTP '+prior.status+')');
    const res=await request(endpoint(bucket,key),{
      method:'PUT',headers:{'Content-Type':contentType==='application/json'?'application/json':'application/octet-stream'},body:bytes});
    if(!res.ok)throw Error('R2 encrypted destination PUT denied (HTTP '+res.status+')');
    const json=await res.json().catch(()=>null);
    if(json?.success!==true||json.result?.key!==key||
       (json.result?.size!==undefined&&Number(json.result.size)!==bytes.length))
      throw Error('R2 recovery PUT acknowledgement mismatch');
  }
  return {list,get,put};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const e=process.env;
  if(process.argv.includes('--self-test')){
    const p=plan({tenantId:'00000000-0000-4000-8000-000000000001',
      backupId:'00000000-0000-4000-8000-000000000002',
      backupKey:'20261206T16154500000000000000001',
      accountId:'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      encryptedObjects:93});
    if(p.expected!==96)throw Error('Local invariant failed');
    console.log('R2 backup path/inventory self-test PASS; no Cloudflare contact');
  }else{
    const token=String(e.CLOUDFLARE_API_TOKEN||'');
    if(token.length<20)throw Error('Existing protected Cloudflare token missing');
    const cfg=e.NIPE_R2_SELECTED_CONFIG_PATH?(()=>{
      if(e.NIPE_R2_SELECTED_CONFIG_PATH!=='/tmp/nipe-r2-approved-selection.json')
        throw Error('Invalid protected backup selection path');
      return JSON.parse(readFileSync(e.NIPE_R2_SELECTED_CONFIG_PATH,'utf8'));
    })():{
      tenantId:e.NIPE_TENANT_ID,backupId:e.NIPE_BACKUP_ID,
      backupKey:e.NIPE_BACKUP_KEY,accountId:e.CLOUDFLARE_ACCOUNT_ID,
      encryptedObjects:Number(e.EXPECTED_ENCRYPTED_STORAGE_OBJECTS)
    };
    if(e.NIPE_APPROVED_BACKUP_ID&&cfg.backupId!==e.NIPE_APPROVED_BACKUP_ID)
      throw Error('Backup ID changed after owner authorization');
    const proof=await copyEncryptedArchive(cfg,client(cfg.accountId,token));
    if(e.R2_EVIDENCE_PATH)writeFileSync(e.R2_EVIDENCE_PATH,JSON.stringify(proof,null,2)+'\n',{mode:0o600});
    console.log('R2 ciphertext copy READBACK PASS, '+proof.objects_verified+' archive objects and '+proof.bytes_verified+' bytes. Isolated restore still unverified.');
  }
}
