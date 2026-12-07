#!/usr/bin/env node
/**
 * PRODUCTION READ-ONLY R2 + Neon latest encrypted backup inventory gate.
 * Uses existing GitHub secrets. No school records, DB/R2 writes or secret prints.
 */
import {neon} from '@neondatabase/serverless';
import {writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

const TENANT_CODE='NIS-000001';
const DB='edusentia_nis_000001';
const SOURCE='edusentia-enterprise-neon';
const DEST='edusentia-nipe-disaster-recovery';
const REQUIRED=['index.json','manifest.json.nisb','database/database.json.gz.nisb'];
const prefixFor=(tenantId,key)=>'tenants/'+tenantId+'/system-backups/full/'+key+'/';
const digest=text=>createHash('sha256').update(text).digest('hex');
function stop(reason){throw Error('Nipe R2 preflight blocked: '+reason);}
function assert(x,message){if(!x)stop(message);}
function sqlConnect(db){
  const raw=process.env.NEON_DATABASE_URL||process.env.DATABASE_URL||'';
  assert(raw.length>25,'existing Neon Actions credential not configured');
  let url;
  try{url=new URL(raw);}catch{stop('existing Neon connection URL invalid');}
  assert(url.hostname.endsWith('.neon.tech')&&/^edusentia_(runtime|worker_login)$/.test(decodeURIComponent(url.username)),
    'Neon connection host or login identity not in restricted allowlist');
  url.pathname='/'+db;
  return neon(url.toString(),{fetchOptions:{cache:'no-store'}});
}
async function listR2(bucket,prefix){
  const id=process.env.CLOUDFLARE_ACCOUNT_ID||'';
  const token=process.env.CLOUDFLARE_API_TOKEN||'';
  assert(/^[a-f0-9]{32}$/i.test(id)&&token.length>=20,'existing Cloudflare credentials unavailable');
  const items=[];let cursor=null;
  for(let page=0;page<15;page++){
    const u=new URL('https://api.cloudflare.com/client/v4/accounts/'+id+'/r2/buckets/'+bucket+'/objects');
    u.searchParams.set('prefix',prefix);
    u.searchParams.set('per_page','1000');
    if(cursor)u.searchParams.set('cursor',cursor);
    const res=await fetch(u,{headers:{authorization:'Bearer '+token},signal:AbortSignal.timeout(60000)});
    const data=await res.json().catch(()=>null);
    assert(res.ok&&data?.success===true&&Array.isArray(data.result),
      'Cloudflare R2 LIST denied for pre-approved bucket (HTTP '+res.status+')');
    for(const x of data.result){
      assert(typeof x.key==='string'&&x.key.startsWith(prefix)&&Number.isSafeInteger(x.size)&&x.size>=0,
        'unsafe source R2 object metadata');
      items.push({key:x.key,size:x.size,etag:x.etag||''});
    }
    if(data.result_info?.is_truncated!==true)return items;
    cursor=data.result_info?.cursor;
    assert(cursor,'missing R2 pagination cursor');
  }
  stop('R2 object listing exceeded 15 pages');
}
async function main(){
  const master=sqlConnect('edusentia');
  const registered=await master.query("SELECT tenant_id::text AS tenant_id, tenant_code, database_name FROM platform.tenant_control WHERE tenant_code=$1 AND database_name=$2 LIMIT 2",[TENANT_CODE,DB]);
  assert(registered.length===1&&/^[a-f0-9-]{36}$/i.test(registered[0].tenant_id)&&registered[0].tenant_code===TENANT_CODE&&registered[0].database_name===DB,
    'Nipe production tenant master mapping changed');
  const sql=sqlConnect(DB);
  const latest=await sql.query("SELECT id::text,backup_key,completed_at,expires_at,encrypted,status,backup_type,verification_status,manifest_path,database_path,storage_bytes,(SELECT count(*)::int FROM public.backup_storage_objects o WHERE o.backup_export_id=b.id) AS encrypted_count FROM public.backup_exports b WHERE backup_type='full' AND status='completed' ORDER BY completed_at DESC NULLS LAST, created_at DESC, id DESC LIMIT 1");
  assert(latest.length===1,'no completed full backup');
  const b=latest[0];
  if(process.env.NIPE_APPROVED_BACKUP_ID)
    assert(b.id===process.env.NIPE_APPROVED_BACKUP_ID,'latest Nipe backup differs from authorized exact backup UUID');
  assert(b.encrypted===true&&typeof b.backup_key==='string'&&/^[A-Za-z0-9_-]{8,80}$/.test(b.backup_key),
    'archive encryption or key format invalid');
  assert(new Date(b.expires_at)>new Date()&&Number(b.encrypted_count)>0,
    'expired or empty full encrypted backup');
  assert(b.manifest_path==='full/'+b.backup_key+'/manifest.json.nisb'&&
    b.database_path==='full/'+b.backup_key+'/database/database.json.gz.nisb',
    'encrypted backup manifest or DB path mismatch');
  const p=prefixFor(registered[0].tenant_id,b.backup_key);
  const source=await listR2(SOURCE,p);
  const dest=await listR2(DEST,p);
  const names=new Set(source.map(x=>x.key.slice(p.length)));
  const expected=Number(b.encrypted_count)+REQUIRED.length;
  assert(source.length===expected&&names.size===expected,
    'source archive actual R2 count does not match Neon metadata');
  for(const n of REQUIRED)assert(names.has(n),'source archive required encrypted component missing');
  const srcMap=new Map(source.map(x=>[x.key,x]));
  for(const obj of dest){
    assert(srcMap.has(obj.key)&&srcMap.get(obj.key).size===obj.size,
      'unexpected or conflicting recovery object; do not overwrite');
  }
  if(process.env.NIPE_REQUIRE_EMPTY_DEST==='true')
    assert(dest.length===0,'recovery prefix not empty; refuse one-time copy');
  const srcBytes=source.reduce((s,x)=>s+x.size,0);
  assert(srcBytes>Number(b.storage_bytes)&&srcBytes<=1073741824,'full archive size outside approved range');
  const info={
    status:'r2_inventory_readonly_pass',
    tenant_code:'NIS-000001',
    backup_id:b.id,
    backup_time:new Date(b.completed_at).toISOString(),
    verification_status:b.verification_status,
    source_object_count:source.length,
    encrypted_storage_count:Number(b.encrypted_count),
    recovery_existing_objects:dest.length,
    complete_archive_bytes:srcBytes,
    backup_key_sha256:digest(b.backup_key),
    source_modified:false,
    recovery_modified:false,
    restored:false
  };
  if(process.env.NIPE_R2_SELECTED_CONFIG_PATH){
    assert(process.env.NIPE_R2_SELECTED_CONFIG_PATH==='/tmp/nipe-r2-approved-selection.json',
      'selected backup config must use restricted temporary path');
    writeFileSync(process.env.NIPE_R2_SELECTED_CONFIG_PATH,JSON.stringify({
      tenantId:registered[0].tenant_id,backupId:b.id,backupKey:b.backup_key,
      accountId:process.env.CLOUDFLARE_ACCOUNT_ID,encryptedObjects:Number(b.encrypted_count),
      requireEmptyDest:process.env.NIPE_REQUIRE_EMPTY_DEST==='true'
    }),{mode:0o600});
  }
  if(process.env.NIPE_R2_PREFLIGHT_OUTPUT)
    writeFileSync(process.env.NIPE_R2_PREFLIGHT_OUTPUT,JSON.stringify(info,null,2)+'\n',{mode:0o600});
  console.log('NIPE_R2_INVENTORY_PASS '+JSON.stringify({
    backup_id:info.backup_id,source_objects:info.source_object_count,
    source_bytes:info.complete_archive_bytes,destination_objects:info.recovery_existing_objects,
    backup_status:info.verification_status,source_modified:false}));
}
main().catch(err=>{console.error('NIPE_R2_INVENTORY_BLOCKED: '+String(err?.message||'unexpected error').slice(0,350));process.exitCode=1;});
