import {networkMatch,providerError,quote,verifyTotal} from './ghana.mjs';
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
 const onboarding=path.startsWith('bank?')||path.startsWith('bank/resolve?')||path==='subaccount';
 check(released&&typeof key==='string'&&(/^rk_live_[A-Za-z0-9_-]{20,128}$/.test(key)||
   onboarding&&/^sk_live_[A-Za-z0-9_-]{20,128}$/.test(key)));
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
   error.walletMessage=providerError(detail?.message);
   error.categories=fields.filter(field=>reason.includes(field));
   throw error;
 }
 const result=await r.json();if(result.status!==true||!result.data)throw Object.assign(Error('Provider rejected request'),{walletMessage:providerError(result.message)});
 return result.data;
 }finally{clearTimeout(timer)}
}
// Compare ordered name tokens. Never change the signed route or its display name.
function nameKey(value){
 if(typeof value!=='string'||/[\p{Cc}\p{Cf}]/u.test(value))return '';
 return value.normalize('NFC').trim().toLowerCase()
   .replace(/(\p{L})\s*[-\u2010\u2011]\s*(?=\p{L})/gu,'$1 ').replace(/\s+/gu,' ');
}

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
 if(!networkMatch(s.provider??'mtn',network,s.bank))failures.push('network');
 if(dest.currency!=null&&dest.currency!=='GHS')failures.push('currency');
 if(dest.domain!=null&&dest.domain!=='live')failures.push('mode');
 // A missing type needs affirmative network evidence plus BOTH name checks.
 // An explicit bank or unknown type never falls back to the network.
 if(dest.account_type==null){
   if(!networkMatch(s.provider??'mtn',network,s.bank)||!expected||nameKey(dest.account_name)!==expected)
     failures.push('missing account type and insufficient network holder evidence');
 }else if(typeof dest.account_type!=='string'||!momoTypes.has(dest.account_type.trim().toLowerCase())){
   failures.push('unsupported account type');
 }
 return failures;
}
export function requireWallet(dest,s){
 check(walletIssues(dest,s).length===0);
 return {network:({mtn:'MTN',telecel:'Telecel Cash',at:'AT Money'})[s.provider??'mtn'],masked:'•••• '+s.wallet.slice(-4),verified:true};
}
export async function wallet(key,s,api=provider){
 return requireWallet(await api(key,'subaccount/'+s.subaccount),s);
}
export async function start(key,s,ref,amount,email,api=provider,settings={}){
 const pricing=quote(amount,settings);
 check(s.current&&Number.isSafeInteger(amount)&&amount>0);
 await wallet(key,s,api);
 const data=await api(key,'transaction/initialize',{email,amount:pricing.total,currency:'GHS',reference:ref,
   subaccount:s.subaccount,transaction_charge:pricing.service,bearer:'account',channels:['mobile_money'],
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
export function validateAmount(entry,tx,batch,order=null){
 check(entry.currency==='GHS'&&entry.status==='success'&&entry.amount===tx.amount);
 check(entry.domain==null||entry.domain==='live');
 if(entry.subaccount?.subaccount_code)check(entry.subaccount.subaccount_code===tx.subaccount.subaccount_code);
 // Amounts are integer pesewas. Never compare a whole multi-order payout with one fee.
 if(tx.fees!=null){
  check(Number.isSafeInteger(tx.fees)&&tx.fees>=0&&tx.fees<=tx.amount);
  if(entry.fees!=null)check(entry.fees===tx.fees);
  const net=order?.parent_total!=null?verifyTotal(order,tx):tx.amount-tx.fees;
  if(order?.parent_total!=null&&tx.split?.shares?.subaccount==null)
    check(Number(batch.transaction_count)===1&&batch.total_amount===net);
  if(tx.split?.shares?.subaccount!=null)check(tx.split.shares.subaccount===net);
  if(Number(batch.transaction_count)===1&&batch.total_amount!=null)check(batch.total_amount===net);
 }
}
// Paystack documents both views at /docs/payments/settlement-transactions.
// Only use the alternative when the payout has no rows. Never override conflicting evidence.
export async function membership(api,key,batch,tx,account,order=null){
 const id=batch.id;
 check(Number.isSafeInteger(id)&&id>0);
 const primary='settlement/'+id+'/transactions?perPage=100';
 const filtered='transaction?settlement='+id+'&perPage=100';
 for(const path of [primary,filtered]){
  const alternate=path===filtered;
  if(alternate&&batch.status!=='success')return 'empty';
  for(let page=1;page<=5;page++){
   const rows=await api(key,path+((alternate||page>1)?'&page='+page:''));
   check(Array.isArray(rows)&&rows.length<=100);
   if(page===1&&!rows.length)break;
   for(const row of rows){
    if(row.reference!==tx.reference&&String(row.id)!==String(tx.id))continue;
    check(row.reference===tx.reference&&String(row.id)===String(tx.id));
    validateAmount(row,tx,batch,order);
    if(alternate){
     check(row.domain==='live'&&row.subaccount?.id===account.id&&
      row.subaccount.subaccount_code===account.subaccount_code&&tx.subaccount.id===account.id);
     check(row.fees===tx.fees&&Number.isSafeInteger(tx.fees));
     for(const link of [row.settlement_id,row.settlement?.id??row.settlement,tx.settlement_id,tx.settlement?.id??tx.settlement]){
      if(link!=null)check(String(link)===String(id));
     }
     // Refuse an unfiltered account-wide list if the provider ignores settlement.
     check(id!==2147483647);
     const control=await api(key,'transaction?settlement=2147483647&perPage=100&page=1');
     check(Array.isArray(control)&&control.length===0);
    }
    return 'matched';
   }
   if(rows.length<100)return 'other';
   check(page<5);
  }
 }
 return 'empty';
}
export async function evidence(key,s,order,kind,id,api=provider){
 check(['settlement','refund','dispute'].includes(kind)&&/^[1-9]\d{0,15}$/.test(String(id))&&Number.isSafeInteger(Number(id)));
 check(order.destination===s.subaccount&&order.state==='posted'&&order.provider_id);
 const tx=await api(key,'transaction/verify/'+encodeURIComponent(order.ref));
 check(tx.status==='success'||(kind!=='settlement'&&tx.status==='reversed'));
 const verified=identity(s,order.ref,tx);
 check(verified.id===order.provider_id);
 const schoolAmount=verifyTotal(order,tx);
 if(kind==='settlement'){
   const account=await api(key,'subaccount/'+s.subaccount);
   requireWallet(account,s);
   const batch=await findRecord(api,key,settlementList(account),x=>String(x.id)===String(id));
   check(batch?.status==='success'&&scopedBatch(batch,account,s));
   check(await membership(api,key,batch,tx,account,order)==='matched');
   return {kind,id:String(id),status:'matched',amount:schoolAmount};
 }
 const record=await api(key,kind+'/'+id);
 const original=record.transaction;
 check(String(record.id)===String(id)&&String(original?.id??original)===verified.id&&
    (record.domain??original?.domain)==='live'&&(record.currency??original?.currency)==='GHS');
 if(kind==='refund'){
   check(Number.isSafeInteger(record.amount)&&record.amount>0&&record.amount<=verified.amount);
   check(['pending','processing','processed','failed','needs-attention'].includes(record.status));
   // Partial gross refunds require explicit allocation before touching a school ledger.
   check(order.parent_total==null||record.amount===verified.amount);
   return {kind,id:String(id),status:record.status,amount:order.parent_total==null?record.amount:schoolAmount};
 }
 check(['pending','awaiting-merchant-feedback','awaiting-bank-feedback','resolved','open','archived'].includes(record.status));
 return {kind,id:String(id),status:record.status,amount:schoolAmount};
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

// Exceptional path for a single net payout when both Paystack membership views are empty.
// Each signer checks the same payout independently. No wallet receipt is saved in plaintext.
export async function reviewProof(env,s,o,input,api=provider){
 const {batch,receipt,net,confirmed}=input;
 check(confirmed===true&&typeof batch==='string'&&/^[1-9][0-9]{0,15}$/.test(batch)&&Number.isSafeInteger(Number(batch)));
 check(typeof receipt==='string'&&/^[A-Z0-9-]{6,64}$/.test(receipt)&&/[0-9]/.test(receipt));
 check(o.tenant===s.id&&o.destination===s.subaccount&&o.state==='posted'&&o.ref===input.ref);
 const key=env.SCHOOL_MOMO_SECRET;
 const tx=await api(key,'transaction/verify/'+encodeURIComponent(o.ref));
 const charge=verifyCharge(s,o.ref,tx);
 check(charge.id===o.provider_id);
 const schoolAmount=verifyTotal(o,tx);
 const a=await api(key,'subaccount/'+s.subaccount);
 requireWallet(a,s);
 check(tx.subaccount.id===a.id);
 const b=await findRecord(api,key,settlementList(a),x=>String(x.id)===batch);
 check(scopedBatch(b,a,s)&&b.status==='success'&&Number.isSafeInteger(net)&&net>0);
 check(Number.isSafeInteger(tx.fees)&&tx.fees>=0&&net===(o.parent_total==null?tx.amount-tx.fees:schoolAmount)&&b.total_amount===net);
 check(b.transaction_count==null||Number(b.transaction_count)===1);
 // Subaccount payouts may omit the merchant fee or report zero. Always verify
 // the gross-to-net difference against the independently fetched charge fee.
 check(b.total_processed===tx.amount&&b.total_processed-b.total_amount===(o.parent_total==null?tx.fees:tx.amount-schoolAmount));
 check(b.total_fees==null||b.total_fees===0||b.total_fees===tx.fees);
 const paid=Date.parse(tx.paid_at||tx.paidAt),settled=Date.parse(b.settlement_date);
 check(paid>=Date.parse(o.created)&&settled>=paid&&settled<=Date.now()+86400000);
 for(const link of [tx.settlement_id,tx.settlement?.id??tx.settlement]){
  if(link!=null)check(String(link)===batch);
 }
 check(await membership(api,key,b,tx,a)==='empty');
 const raw=Uint8Array.from(atob(env.FEE_INDEX_KEY),c=>c.charCodeAt(0));
 check(raw.length===32&&env.FEE_INDEX_KEY!==env.FEE_VAULT_KEY);
 const hmac=await crypto.subtle.importKey('raw',raw,{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const digest=await crypto.subtle.sign('HMAC',hmac,new TextEncoder().encode('payout-receipt-v1:'+s.id+':'+receipt));
 return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
}
