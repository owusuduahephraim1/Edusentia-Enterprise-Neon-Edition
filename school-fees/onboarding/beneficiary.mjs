import {resolveWallet,WalletError} from './ghana.mjs';
// Credential-free candidate by default. Uses the existing school-fee provider only.
import {check,provider,school,requireWallet} from './momo.mjs';
import {db,tenantTx} from './db';
import {tenantDb,tenantDatabaseName} from './tenant-db';
import {json,readJson} from './http';
import {sha256Hex} from './crypto';
const enc=new TextEncoder(),dec=new TextDecoder();
const b64=bytes=>{
 let text='';
 for(let i=0;i<bytes.length;i+=8192)text+=String.fromCharCode(...bytes.subarray(i,i+8192));
 return btoa(text);
};
const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const uuid=/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const acct=/^ACCT_[a-zA-Z0-9]{4,64}$/;
const sameName=(a,b)=>typeof a==='string'&&typeof b==='string'&&
 a.normalize('NFC').trim().toLowerCase().replace(/[-\s]+/gu,' ')===b.normalize('NFC').trim().toLowerCase().replace(/[-\s]+/gu,' ');
async function protect(env,id,tenant,field,value,read=false){
 const raw=bytes(env.FEE_VAULT_KEY);
 check(raw.length===32);
 const key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
 const data=read?bytes(value):enc.encode(value);
 const iv=read?data.slice(0,12):crypto.getRandomValues(new Uint8Array(12));
 const alg={name:'AES-GCM',iv,additionalData:enc.encode(JSON.stringify(['fee-v1',tenant,id,field]))};
 if(read)return dec.decode(await crypto.subtle.decrypt(alg,key,data.slice(12)));
 const cipher=new Uint8Array(await crypto.subtle.encrypt(alg,key,data)),out=new Uint8Array(12+cipher.length);
 out.set(iv);out.set(cipher,12);return b64(out);
}
const open=(env,r,field)=>protect(env,r.id,r.tenant,field,r['encrypted_'+field],true);
async function token(env,wallet){
 const raw=bytes(env.FEE_INDEX_KEY);
 check(raw.length===32&&env.FEE_VAULT_KEY!==env.FEE_INDEX_KEY);
 const key=await crypto.subtle.importKey('raw',raw,{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return b64(new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode('GH:'+wallet))));
}
function legacy(env){return JSON.parse(env.SCHOOL_MOMO_ROUTES||'[]')}
function scope(env,code){return (env.FEE_ONBOARDING_SCHOOLS||'').split(',').includes(code)}
async function authority(env,ctx,platform,body){
 check(ctx.assuranceLevel>=2&&uuid.test(ctx.userId));
 if(platform)check(ctx.role==='platform_super_admin'&&uuid.test(body.tenant));
 else check(['system_admin','accountant'].includes(ctx.role)&&!('tenant' in body));
 const tenant=platform?body.tenant:ctx.tenantId;
 const master=db(env);
 const [control]=await master`select tenant_id,tenant_code,school_name,database_name from platform.tenant_control
 where tenant_id=${tenant}::uuid and status='active' and database_state='isolated_ready'`;
 check(control&&scope(env,control.tenant_code)&&control.database_name===tenantDatabaseName(control.tenant_code));
 if(!platform)check(ctx.tenantCode===control.tenant_code&&ctx.tenantName===control.school_name&&ctx.databaseName===control.database_name);
 const sql=tenantDb(env,control.database_name);
 const [info]=await sql`select to_regprocedure('school_momo.link_school(uuid,uuid,text,text,uuid,uuid,uuid,boolean)') is not null installed`;
 check(info?.installed);
 if(!platform){
  const [[row]]=await tenantTx(sql,ctx,tx=>[tx`select public.finance_session_capabilities() caps,
    public.finance_feature_enabled('finance_fees') and public.finance_feature_enabled('finance_statements') permitted`]);
  check(row?.permitted&&row.caps?.finance_read===true&&(ctx.role==='accountant'||row.caps.fee_config===true));
 }
 return {master,sql,tenant,code:control.tenant_code,name:control.school_name};
}
const enabled=env=>env.FEE_CREATE==='yes'&&!!env.FEE_MERCHANT_AUTHORIZATION&&!!env.PAYSTACK_SECRET_KEY;
const failure=e=>json({error:e instanceof WalletError?e.message:e?.walletMessage||'Request unavailable. Refresh status before retrying.'},409);
const attempts=new Map();
export async function verifyMomo(request,env,ctx){
 try{
  check(request.method==='POST'&&ctx.role==='system_admin'&&request.headers.get('content-type')?.split(';')[0]==='application/json'
    &&Number(request.headers.get('content-length')||0)<1024);
  const b=await readJson(request);
  check(Object.keys(b).every(k=>['phone_number','provider'].includes(k)));
  const {sql}=await authority(env,ctx,false,b);
  check(await readyToReplace(sql));
  const now=Date.now();
  for(const [id,item] of attempts)if(item.until<=now)attempts.delete(id);
  const key=ctx.tenantId+':'+ctx.userId;
  const bucket=attempts.get(key)||{count:0,until:now+60000};
  attempts.set(key,bucket);
  if(++bucket.count>10)return json({error:'Too many wallet checks. Try again in one minute.'},429);
  const {account_name,account_number,provider:network}=await resolveWallet(env.PAYSTACK_SECRET_KEY,b.phone_number,b.provider,provider);
  return json({account_name,account_number,provider:network});
 }catch(e){return failure(e)}
}
async function confirmHolder(env,wallet,network,name,api){
 const resolved=await resolveWallet(env.PAYSTACK_SECRET_KEY,wallet,network,api);
 if(!sameName(resolved.account_name,name))throw new WalletError('The registered wallet name must match the school legal name.');
 return resolved;
}
// Called only after the atomic platform -> processing claim. Never replay a create.
export async function provision(env,r,wallet,api=provider){
 check(env.FEE_MERCHANT_AUTHORIZATION&&env.FEE_MERCHANT_AUTHORIZATION===r.approval_ref);
 if(r.mode==='link'){check(acct.test(r.destination));return r.destination}
 check(enabled(env)&&r.mode==='create'&&!r.destination&&r.phase==='processing'&&r.settlement_bank);
 const created=await api(env.PAYSTACK_SECRET_KEY,'subaccount',{business_name:r.school,settlement_bank:r.settlement_bank,
  account_number:wallet,percentage_charge:0,description:'School fees '+r.id});
 check(acct.test(created.subaccount_code));
 return created.subaccount_code;
}
function distinct(env,wallet,destination){
 check(!legacy(env).some(r=>r.wallet===wallet||(destination&&r.subaccount===destination)));
}
async function readiness(sql){
 // One snapshot of the isolated ledger. Never infer clearance from a page of orders.
 const [r]=await sql`select
   not exists(select from school_momo.activation where enabled) as inactive,
   not exists(select from school_momo.orders where state in ('pending','review')) as payments,
   not exists(select from school_momo.orders o where state='posted'
     and not exists(select from school_momo.cases c where c.ref=o.ref and c.kind='settlement' and c.status='matched')) as settlements,
   not exists(select from school_momo.cases where result='review') as exceptions`;
 const checks={inactive:r?.inactive===true,payments:r?.payments===true,
   settlements:r?.settlements===true,exceptions:r?.exceptions===true};
 return {checks,ready:Object.values(checks).every(Boolean)};
}
async function readyToReplace(sql){return (await readiness(sql)).ready}
export async function onboarding(request,env,ctx,platform=false){
 try{
  check(request.method==='POST'&&Number(request.headers.get('content-length')||0)<760000);
  const b=await readJson(request);
  const {master,sql,tenant,name,code}=await authority(env,ctx,platform,b);
  const actor=ctx.userId,role=ctx.role;
  const [r]=await master`select id,tenant,code,school,version,signer,reviewer,approver,phase,mode,last4,reason,
    encrypted_wallet,momo_provider,settlement_bank,encrypted_holder,destination,approval_ref,document_hash from platform.fee_destinations
    where tenant=${tenant}::uuid order by created desc,id desc limit 1`;
  if(r)check(r.school===name&&r.code===code);
  if(b.op==='status'){
   const history=r?await master`select phase,changed from platform.fee_destination_log where tenant=${tenant}::uuid and request_id=${r.id} order by version desc limit 6`:[];
   const {ready,checks}=await readiness(sql);
   return json({role,name,code,ready,checks,automatic:enabled(env),
    request:r?{id:r.id,version:r.version,phase:r.phase,provider:r.momo_provider,account_name:r.encrypted_holder?await open(env,r,'holder'):null,mode:r.mode,last4:r.last4,reason:r.reason,
     signer:r.signer===actor,owner:r.approver===actor,history}:null});
  }
  if(b.op==='submit'){
   check(role==='system_admin'&&(!r||['declined','suspended'].includes(r.phase))&&await readyToReplace(sql));
   check(typeof b.wallet==='string'&&/^0\d{9}$/.test(b.wallet)&&b.confirm===true);
   check(typeof b.document==='string'&&b.document.length<=700000&&b.document.startsWith('JVBERi0'));
   const paper=bytes(b.document);
   check(paper.length>=100&&paper.length<=524288&&dec.decode(paper.slice(-1024)).includes('%%EOF'));
   check(b.mode==='link'?typeof b.destination==='string'&&acct.test(b.destination):b.mode==='create'&&enabled(env)&&!b.destination);
   distinct(env,b.wallet,b.destination);
   const resolved=await confirmHolder(env,b.wallet,b.provider,name,provider);
   check(b.account_name===resolved.account_name);
   const id=crypto.randomUUID(),digest=await token(env,b.wallet);
   const wallet=await protect(env,id,tenant,'wallet',b.wallet),doc=await protect(env,id,tenant,'document',b.document);
   await master`insert into platform.fee_destinations(id,tenant,code,school,signer,actor,phase,last4,wallet_token,encrypted_wallet,
     encrypted_document,document_hash,mode,destination,momo_provider,settlement_bank,encrypted_holder) values(${id},${tenant},${code},${name},${actor},${actor},'review',
     ${b.wallet.slice(-4)},${digest},${wallet},${doc},${await sha256Hex(b.document)},${b.mode},${b.destination||null},
     ${b.provider},${resolved.bank},${await protect(env,id,tenant,'holder',resolved.account_name)})`;
   return json({ok:true});
  }
  check(r&&r.id===b.id&&r.version===b.version);
  if(b.op==='proof'){
   check(platform||role==='accountant'||actor===r.signer);
   const [doc]=await master`select encrypted_document from platform.fee_destinations where tenant=${tenant} and id=${r.id}`;
   const file=await open(env,{...r,...doc},'document');
   check(await sha256Hex(file)===r.document_hash);
   return json({file});
  }
  async function advance(phase,values={}){
   const [next]=await master`update platform.fee_destinations set phase=${phase},version=version+1,actor=${actor},
     reviewer=${values.reviewer||r.reviewer},approver=${values.approver||r.approver},
     reason=${values.reason||null},destination=${values.destination||r.destination},
     approval_ref=${values.approval||r.approval_ref},changed=clock_timestamp()
     where tenant=${tenant}::uuid and id=${r.id}::uuid and version=${r.version} and phase=${r.phase}
     returning id,phase,version,approver,approval_ref,destination`;
   check(next);Object.assign(r,next);
  }
  if(b.op==='decline'){
   check((role==='accountant'&&r.phase==='review'||platform&&r.phase==='platform')&&actor!==r.signer&&actor!==r.reviewer);
   check(['Ownership could not be confirmed','Authorisation incomplete','Account details do not match'].includes(b.reason));
   await advance('declined',{reason:b.reason});return json({ok:true});
  }
  check(b.confirm===true);
  if(b.op==='review'){
   check(role==='accountant'&&actor!==r.signer&&r.phase==='review');
   check(typeof b.confirmWallet==='string'&&b.confirmWallet===await open(env,r,'wallet'));
   await advance('platform',{reviewer:actor});return json({ok:true});
  }
  check(platform&&actor!==r.signer&&actor!==r.reviewer);
  const wallet=await open(env,r,'wallet');
  const bind=async stop=>{
   const digest=await sha256Hex([tenant,r.destination,wallet].join('|'));
   await sql`select school_momo.link_school(${tenant}::uuid,${r.id}::uuid,${r.destination},${digest},
     ${r.signer}::uuid,${r.reviewer}::uuid,${actor}::uuid,${stop}::boolean)`;
  };
  if(b.op==='suspend'){
   check(r.phase==='ready');await bind(true);await advance('suspended');return json({ok:true});
  }
  check(env.FEE_MERCHANT_AUTHORIZATION&&await readyToReplace(sql));
  if(b.op==='approve'){
   check(r.phase==='platform'&&b.reference===env.FEE_MERCHANT_AUTHORIZATION);
   // Recheck active roles immediately before an externally visible provider call.
   const [team]=await sql`select school_momo.institution_team(${tenant}::uuid,${r.signer}::uuid,${r.reviewer}::uuid) valid`;
   check(team.valid===true);
   distinct(env,wallet,r.destination);
   const resolved=await confirmHolder(env,wallet,r.momo_provider,name,provider);
   if(r.encrypted_holder)check(resolved.bank===r.settlement_bank&&sameName(resolved.account_name,await open(env,r,'holder')));
   else r.settlement_bank=resolved.bank;
   if(r.mode==='create')check(enabled(env)&&!r.destination);
   if(r.mode==='link'){
     const existing=await provider(env.SCHOOL_MOMO_SECRET,'subaccount/'+r.destination);
     check(sameName(existing.account_name,name));
     requireWallet(existing,{name,wallet,provider:r.momo_provider,bank:r.settlement_bank,subaccount:r.destination});
   }
   await advance('processing',{approver:actor,approval:b.reference});
   const destination=await provision(env,r,wallet);
   await advance('verify',{destination});
  }else if(b.op==='recover'){
   check(r.phase==='processing'&&actor===r.approver&&typeof b.destination==='string'&&acct.test(b.destination));
   check(!r.destination||r.destination===b.destination);
   const record=await provider(env.SCHOOL_MOMO_SECRET,'subaccount/'+b.destination);
   check(sameName(record.account_name,name));
   requireWallet(record,{name,wallet,provider:r.momo_provider,bank:r.settlement_bank,subaccount:b.destination});
   await advance('verify',{destination:b.destination});
  }else check(b.op==='verify');
  check(r.phase==='verify'&&actor===r.approver&&r.approval_ref===env.FEE_MERCHANT_AUTHORIZATION);
  distinct(env,wallet,r.destination);
  const record=await provider(env.SCHOOL_MOMO_SECRET,'subaccount/'+r.destination);
  check(sameName(record.account_name,name));
  requireWallet(record,{name,wallet,provider:r.momo_provider,bank:r.settlement_bank,subaccount:r.destination});
  await bind(false);
  await advance('ready');
  return json({ok:true});
 }catch(e){return failure(e)}
}
// Resolve dynamic destinations for checkout AND callbacks. Preserve all original bindings.
export async function routesFor(env,code){
 if(!scope(env,code))return env;
 const sql=db(env);
 const rows=await sql`select id,tenant,school,code,destination,encrypted_wallet,momo_provider,settlement_bank,phase from platform.fee_destinations
   where code=${code} and phase in ('ready','suspended') order by changed desc`;
 if(!rows.length)return env;
 const old=legacy(env).map(r=>r.code===code?{...r,current:false}:r);
 for(const [i,r] of rows.entries()){
  old.push({id:r.tenant,name:r.school,code:r.code,subaccount:r.destination,provider:r.momo_provider,bank:r.settlement_bank,wallet:await open(env,r,'wallet'),approved:true,current:i===0});
 }
 const scoped={...env,SCHOOL_MOMO_ROUTES:JSON.stringify(old)};
 school(scoped,code);
 if(rows[0].phase==='suspended')scoped.SCHOOL_MOMO_ENABLED='no';
 return scoped;
}
