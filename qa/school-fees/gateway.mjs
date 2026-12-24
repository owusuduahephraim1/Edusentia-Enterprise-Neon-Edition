// Deliberately no live mode and no fallback to platform subscription credentials.
export function check(ok){if(!ok)throw Error('School payment validation failed')}
// Restricted keys authenticate outbound requests only. Webhook signing is separate.
function testKey(key){
 return typeof key==='string' && /^(?:sk_test_[A-Za-z0-9]+|rk_test_[A-Za-z0-9_-]{20,128})$/.test(key);
}
export function school(env, code){
 check(env.SCHOOL_FEE_TEST_MODE==='synthetic-only' && testKey(env.SCHOOL_FEE_TEST_SECRET));
 const all=JSON.parse(env.SCHOOL_FEE_TEST_SCHOOLS);
 for(const row of all){
   check(/^FQA-\d{6}$/.test(row.code)&&/^ACCT_[a-zA-Z0-9]+$/.test(row.subaccount)&&row.name&&row.id);
 }
 for(const field of ['id','code','subaccount'])check(new Set(all.map(x=>x[field])).size===all.length);
 const r=all.find(x=>x.code===code);
 check(r?.approved===true);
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
 check(testKey(key));
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),10000);
 try{
 const r=await fetch('https://api.paystack.co/'+path,{method:body?'POST':'GET',redirect:'manual',
   headers:{'User-Agent':'Edusentia-School-Fees-QA/1.0',Authorization:'Bearer '+key,'Content-Type':'application/json'},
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
// Synthetic Ghana MTN fixture only. There is no real-school or bank fallback.
export function requireWallet(dest,s){
 check(dest.active===true&&dest.subaccount_code===s.subaccount&&dest.business_name===s.name);
 check(dest.percentage_charge!=null&&Number(dest.percentage_charge)===0);
 const network=String(dest.settlement_bank||'').trim().toUpperCase();
 check(['MTN','MTN MOBILE MONEY','MTN MOMO'].includes(network));
 check(/^(?:0|\+?233)551234987$/.test(String(dest.account_number)));
 check(dest.currency==null||dest.currency==='GHS');
 check(dest.domain==null||dest.domain==='test');
 if(dest.account_type!=null)check(['mobile_money','mobile money','momo'].includes(String(dest.account_type).toLowerCase()));
 return {network:'MTN',masked:'•••• 4987',verified:dest.is_verified===true};
}
export async function wallet(key,s,api=provider){
 return requireWallet(await api(key,'subaccount/'+s.subaccount),s);
}
export async function start(key,s,ref,amount,email,api=provider){
 await wallet(key,s,api);
 const data=await api(key,'transaction/initialize',{email,amount,currency:'GHS',reference:ref,
   subaccount:s.subaccount,transaction_charge:0,bearer:'subaccount',channels:['mobile_money'],
   metadata:{purpose:'school-fee-test',school:s.id}});
 check(data.reference===ref&&new URL(data.authorization_url).origin==='https://checkout.paystack.com');
 return data.authorization_url;
}
export function verifyCharge(s,ref,p){
 check(p.status==='success');return identity(s,ref,p);
}
function identity(s,ref,p){
 check(p.domain==='test'&&p.currency==='GHS'&&p.reference===ref&&
   p.metadata?.purpose==='school-fee-test'&&p.metadata.school===s.id&&p.subaccount?.subaccount_code===s.subaccount&&
   Number.isSafeInteger(p.amount)&&p.amount>0&&Number.isSafeInteger(p.id)&&p.id>0&&p.channel==='mobile_money');
 return {id:String(p.id),amount:p.amount,method:p.channel};
}
export async function signedEvent(raw,sig,secret){
 check(typeof sig==='string'&&/^[a-f0-9]{128}$/i.test(sig)&&raw.length<=131072&&secret.startsWith('sk_test_'));
 const enc=new TextEncoder();
 const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-512'},false,['verify']);
 check(await crypto.subtle.verify('HMAC',key,Uint8Array.from(sig.match(/../g),v=>parseInt(v,16)),enc.encode(raw)));
 return JSON.parse(raw);
}

// Re-read provider records. A notification or staff-supplied ID only locates a record.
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
   check(account.subaccount_code===s.subaccount&&account.business_name===s.name&&Number.isSafeInteger(account.id));
   const payouts=await api(key,'settlement?subaccount='+s.subaccount+'&perPage=100');
   const batch=payouts.find(x=>String(x.id)===String(id));
   check(batch?.status==='success'&&batch.domain==='test'&&batch.currency==='GHS'&&
     (batch.subaccount?.subaccount_code===s.subaccount||batch.subaccount===account.id));
   const entries=await api(key,'settlement/'+id+'/transactions?perPage=100');
   const entry=entries.find(x=>x.reference===order.ref&&String(x.id)===verified.id);
   check(entry?.currency==='GHS'&&entry.amount===verified.amount&&entry.status==='success');
   return {kind,id:String(id),status:'matched',amount:verified.amount};
 }
 const record=await api(key,kind+'/'+id);
 const original=record.transaction;
 check(String(record.id)===String(id)&&String(original?.id??original)===verified.id&&
    (record.domain??original?.domain)==='test'&&(record.currency??original?.currency)==='GHS');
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
