// Staged candidate. Outbound requests remain locked until a reviewed release.
export function check(ok){if(!ok)throw Error('School payment validation failed')}
const codePattern=/^[A-Z]{3}-[0-9]{6}$/;
export function school(env,code,destination){
 const rows=JSON.parse(env.SCHOOL_MOMO_ROUTES);
 check(Array.isArray(rows)&&rows.length>0);
 const seen=new Map(), active=new Set();
 for(const r of rows){
   check(codePattern.test(r.code)&&typeof r.name==='string'&&r.name.trim()&&
     /^[a-f0-9-]{36}$/.test(r.id)&&/^ACCT_[A-Za-z0-9]+$/.test(r.subaccount)&&
     /^0[0-9]{9}$/.test(r.wallet)&&typeof r.current==='boolean'&&r.approved===true);
   if(r.pilotHolder!==undefined){
     check(typeof r.pilotHolder==='string'&&r.pilotHolder.length>0&&r.pilotHolder.length<=160&&
       r.pilotHolder===r.pilotHolder.trim()&&!/[\p{Cc}\p{Cf}|]/u.test(r.pilotHolder)&&nameKey(r.pilotHolder)!==nameKey(r.name));
   }
   check(!seen.has(r.code)||seen.get(r.code)===r.id);
   seen.set(r.code,r.id);
   if(r.current){check(!active.has(r.code));active.add(r.code)}
 }
 check(new Set(seen.values()).size===seen.size);
 for(const k of ['wallet','subaccount'])check(new Set(rows.map(r=>r[k])).size===rows.length);
 const r=rows.find(r=>r.code===code&&(destination===undefined?r.current:r.subaccount===destination));
 check(r);
 return {...r,db:'edusentia_'+code.toLowerCase().replace('-','_')};
}
export function selection(lines){
 check(Array.isArray(lines)&&lines.length>0&&lines.length<=30);
 const ids=new Set();
 return lines.map(({student,account,pesewas})=>{
   for(const id of [student,account])check(typeof id==='string'&&/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id));
   check(!ids.has(account)&&Number.isSafeInteger(pesewas)&&pesewas>0&&pesewas<=100000000);
   ids.add(account);
   return {student,account,pesewas};
 });
}
export async function provider(key,path,body){
 // A deployment variable alone cannot enable network access in this build.
 const released=false;
 check(released&&typeof key==='string'&&/^rk_live_[A-Za-z0-9_-]{20,128}$/.test(key));
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),10000);
 try{
 const r=await fetch('https://api.paystack.co/'+path,{method:body?'POST':'GET',redirect:'manual',
   headers:{'User-Agent':'Edusentia-School-Fees/1.0',Authorization:'Bearer '+key,'Content-Type':'application/json'},
   body:body?JSON.stringify(body):undefined,signal:controller.signal});
 // Workers supports manual and follow. Reject every redirect without forwarding credentials.
 if(r.status>=300&&r.status<400)throw Object.assign(new Error('Redirect rejected'),{httpStatus:r.status});
 if(!r.ok){
   const error=new Error('Paystack request failed');
   error.httpStatus=r.status;
   // Classify known fields without exposing a provider response or request values.
   const detail=await r.json().catch(()=>null);
   const fields=['email','reference','currency','channel','amount','charge','bearer','split','subaccount','sub-account','verified','active','permission','domain','test','key','invalid','limit','merchant','country','settlement','minimum','maximum','enabled','restricted','business','bank','suspended','metadata','format','mobile money','card','account','balance','allowed','available','support','required'];
   const reason=[detail?.message,detail?.code,detail?.meta?.nextStep].join(' ').toLowerCase();
   error.categories=fields.filter(field=>reason.includes(field));
   throw error;
 }
 const result=await r.json();check(result.status===true&&result.data);
 return result.data;
 }finally{clearTimeout(timer)}
}
// Compare ordered name tokens. Never change the signed route or its display name.
function nameKey(value){
 if(typeof value!=='string'||/[\p{Cc}\p{Cf}]/u.test(value))return '';
 return value.normalize('NFC').trim().toLowerCase()
   .replace(/(\p{L})\s*[-\u2010\u2011]\s*(?=\p{L})/gu,'$1 ').replace(/\s+/gu,' ');
}
const mtnNames=new Set(['MTN','MTN MOBILE MONEY','MTN MOMO']);
const momoTypes=new Set(['mobile_money','mobile money','mobile-money','momo']);
// Return only predefined diagnostic labels. No provider values reach logs.
export function walletIssues(dest,s){
 const failures=[];
 const expected=nameKey(s.pilotHolder??s.name);
 if(!expected||nameKey(dest.business_name)!==expected)failures.push('business name mismatch');
 if(dest.account_name!=null&&nameKey(dest.account_name)!==expected)failures.push('registered holder mismatch');
 if(dest.active!==true)failures.push('active status');
 if(dest.is_verified!==true)failures.push('verification');
 if(!/^ACCT_[a-zA-Z0-9]+$/.test(s.subaccount)||dest.subaccount_code!==s.subaccount)failures.push('destination');
 if(typeof s.wallet!=='string'||!/^0[0-9]{9}$/.test(s.wallet)||typeof dest.account_number!=='string'||
    dest.account_number.trim().replace(/^\+?233/,'0')!==s.wallet)failures.push('wallet');
 if(![0,'0','0.00'].includes(dest.percentage_charge))failures.push('split');
 const network=typeof dest.settlement_bank==='string'?dest.settlement_bank.trim().toUpperCase():'';
 if(!mtnNames.has(network))failures.push('network');
 if(dest.currency!=null&&dest.currency!=='GHS')failures.push('currency');
 if(dest.domain!=null&&dest.domain!=='live')failures.push('mode');
 // A missing type needs affirmative MTN evidence plus BOTH name checks.
 // An explicit bank or unknown type never falls back to the network.
 if(dest.account_type==null){
   if(!mtnNames.has(network)||!expected||nameKey(dest.account_name)!==expected)
     failures.push('missing account type and insufficient MTN holder evidence');
 }else if(typeof dest.account_type!=='string'||!momoTypes.has(dest.account_type.trim().toLowerCase())){
   failures.push('unsupported account type');
 }
 return failures;
}
export function requireWallet(dest,s){
 check(walletIssues(dest,s).length===0);
 return {network:'MTN',masked:'•••• '+s.wallet.slice(-4),verified:true};
}
export async function wallet(key,s,api=provider){
 return requireWallet(await api(key,'subaccount/'+s.subaccount),s);
}
export async function start(key,s,ref,amount,email,api=provider){
 check(s.current&&Number.isSafeInteger(amount)&&amount>0);
 await wallet(key,s,api);
 const data=await api(key,'transaction/initialize',{email,amount,currency:'GHS',reference:ref,
   subaccount:s.subaccount,transaction_charge:0,bearer:'subaccount',channels:['mobile_money'],
   metadata:{purpose:'school-fee',school:s.id}});
 check(data.reference===ref&&/^https:\/\/checkout[.]paystack[.]com\/[a-zA-Z0-9_-]+$/.test(data.authorization_url));
 return data.authorization_url;
}
export function verifyCharge(s,ref,p){
 check(p.status==='success');return identity(s,ref,p);
}
function identity(s,ref,p){
 check(p.domain==='live'&&p.currency==='GHS'&&p.reference===ref&&
   p.metadata?.purpose==='school-fee'&&p.metadata.school===s.id&&p.subaccount?.subaccount_code===s.subaccount&&
   Number.isSafeInteger(p.amount)&&p.amount>0&&Number.isSafeInteger(p.id)&&p.id>0&&p.channel==='mobile_money');
 return {id:String(p.id),amount:p.amount,method:p.channel};
}
// Re-read provider records. A notification or staff-supplied ID only locates a record.
// Bound network work per request. Never assume a missing batch was settled.
async function findRecord(api,key,path,predicate){
 for(let page=1;page<=5;page++){
  const rows=await api(key,path+(page===1?'':'&page='+page));
  check(Array.isArray(rows));
  const result=rows.find(predicate);
  if(result)return result;
  if(rows.length<100)break;
 }
 throw Error('Provider record requires review');
}
// Paystack accepts the code for /subaccount/{code}, but filters payouts by the numeric account ID.
export function settlementList(account){
 check(Number.isSafeInteger(account.id)&&account.id>0);
 return 'settlement?subaccount='+account.id+'&perPage=100';
}
export function scopedBatch(batch,account,s){
 return batch?.currency==='GHS'&&batch.domain==='live'&&
  (batch.subaccount===account.id||(batch.subaccount?.subaccount_code===s.subaccount&&(batch.subaccount.id==null||batch.subaccount.id===account.id)));
}
export function validateAmount(entry,tx,batch){
 check(entry.currency==='GHS'&&entry.status==='success'&&entry.amount===tx.amount);
 check(entry.domain==null||entry.domain==='live');
 if(entry.subaccount?.subaccount_code)check(entry.subaccount.subaccount_code===tx.subaccount.subaccount_code);
 // Amounts are integer pesewas. Never compare a whole multi-order payout with one fee.
 if(tx.fees!=null){
  check(Number.isSafeInteger(tx.fees)&&tx.fees>=0&&tx.fees<=tx.amount);
  if(entry.fees!=null)check(entry.fees===tx.fees);
  const net=tx.amount-tx.fees;
  if(tx.split?.shares?.subaccount!=null)check(tx.split.shares.subaccount===net);
  if(Number(batch.transaction_count)===1&&batch.total_amount!=null)check(batch.total_amount===net);
 }
}
export async function evidence(key,s,order,kind,id,api=provider){
 check(['settlement','refund','dispute'].includes(kind)&&/^[1-9]\d{0,15}$/.test(String(id))&&Number.isSafeInteger(Number(id)));
 check(order.destination===s.subaccount&&order.state==='posted'&&order.provider_id);
 const tx=await api(key,'transaction/verify/'+encodeURIComponent(order.ref));
 check(tx.status==='success'||(kind!=='settlement'&&tx.status==='reversed'));
 const verified=identity(s,order.ref,tx);
 check(verified.id===order.provider_id&&verified.amount===Number(order.amount));
 if(kind==='settlement'){
   const account=await api(key,'subaccount/'+s.subaccount);
   requireWallet(account,s);
   const batch=await findRecord(api,key,settlementList(account),x=>String(x.id)===String(id));
   check(batch?.status==='success'&&scopedBatch(batch,account,s));
   const entry=await findRecord(api,key,'settlement/'+id+'/transactions?perPage=100',x=>x.reference===order.ref&&String(x.id)===verified.id);
   validateAmount(entry,tx,batch);
   return {kind,id:String(id),status:'matched',amount:verified.amount};
 }
 const record=await api(key,kind+'/'+id);
 const original=record.transaction;
 check(String(record.id)===String(id)&&String(original?.id??original)===verified.id&&
    (record.domain??original?.domain)==='live'&&(record.currency??original?.currency)==='GHS');
 if(kind==='refund'){
   check(Number.isSafeInteger(record.amount)&&record.amount>0&&record.amount<=verified.amount);
   check(['pending','processing','processed','failed','needs-attention'].includes(record.status));
   return {kind,id:String(id),status:record.status,amount:record.amount};
 }
 check(['pending','awaiting-merchant-feedback','awaiting-bank-feedback','resolved','open','archived'].includes(record.status));
 return {kind,id:String(id),status:record.status,amount:verified.amount};
}

// Paystack v2 signs the timestamp, a dot and the exact request bytes.
// Never fall back to the legacy header when a signing secret is configured.
export async function signedV2(bytes,header,secret,now=Math.floor(Date.now()/1000)){
 check(bytes instanceof Uint8Array&&bytes.length<=131072&&typeof header==='string'&&header.length<=8192);
 check(typeof secret==='string'&&/^whsec_[A-Za-z0-9_-]+$/.test(secret));
 const parts=header.split(',').map(p=>p.trim());
 const ts=parts.filter(p=>p.startsWith('t='));
 check(ts.length===1&&/^t=[0-9]{10}$/.test(ts[0]));
 const stamp=ts[0].slice(2);
 check(Math.abs(now-Number(stamp))<=300);
 const hashes=parts.map(p=>p.match(/^v1=whk_[a-zA-Z0-9_-]+:([0-9a-f]{128})$/)?.[1]).filter(Boolean);
 check(hashes.length>0&&hashes.length<=16);
 const enc=new TextEncoder(),prefix=enc.encode(stamp+'.');
 const msg=new Uint8Array(prefix.length+bytes.length);
 msg.set(prefix);msg.set(bytes,prefix.length);
 const k=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-512'},false,['verify']);
 for(const hash of hashes){
  const sig=Uint8Array.from(hash.match(/../g),v=>parseInt(v,16));
  if(await crypto.subtle.verify('HMAC',k,sig,msg))return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
 }
 throw Error('Invalid signature');
}
