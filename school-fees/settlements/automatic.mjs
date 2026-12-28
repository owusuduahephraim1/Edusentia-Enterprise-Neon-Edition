// Read-only provider calls. The existing ledger procedure alone records a match.
import {check,school,requireWallet,verifyCharge,evidence} from '../momo.mjs';

function scopedBatch(batch,account,s){
 return batch?.currency==='GHS'&&batch.domain==='live'&&
  (batch.subaccount===account.id||batch.subaccount?.subaccount_code===s.subaccount);
}
function validateAmount(entry,tx,batch){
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
export async function discover(api,s,o){
 check(o.state==='posted'&&o.destination===s.subaccount&&o.tenant===s.id);
 const tx=await api(null,'transaction/verify/'+encodeURIComponent(o.ref));
 const charge=verifyCharge(s,o.ref,tx);
 check(charge.id===o.provider_id&&charge.amount===Number(o.amount));
 const account=await api(null,'subaccount/'+s.subaccount);
 requireWallet(account,s);
 check(Number.isSafeInteger(account.id)&&account.id>0);
 let failed=false;
 const pages=async function*(path){
  for(let n=1;n<=5;n++){
   const rows=await api(null,path+(n>1?'&page='+n:''));
   check(Array.isArray(rows));
   yield* rows;
   if(rows.length<100)return;
  }
  throw Error('Settlement search requires review');
 };
 for await(const b of pages('settlement?subaccount='+s.subaccount+'&perPage=100')){
  check(scopedBatch(b,account,s)&&Number.isSafeInteger(b.id)&&b.id>0);
  if(b.status==='pending'||b.status==='processing')continue;
  check(b.status==='success'||b.status==='failed');
  if(b.createdAt&&Date.parse(b.createdAt)<Date.parse(o.created))continue;
  for await(const item of pages('settlement/'+b.id+'/transactions?perPage=100')){
   if(item.reference!==o.ref&&String(item.id)!==charge.id)continue;
   check(item.reference===o.ref&&String(item.id)===charge.id);
   validateAmount(item,tx,b);
   if(b.status==='failed'){failed=true;break}
   return evidence(null,s,o,'settlement',String(b.id),api);
  }
 }
 return {status:failed?'failed':'waiting'};
}

export async function sweep(env,sql,current,approve,provider){
 const orders=await sql`select o.ref,o.tenant,o.destination,o.created,o.provider_id,o.amount,o.state,
  b.wallet_digest,b.personal_pilot
  from school_momo.orders o join school_momo.order_binding b using(ref,tenant)
  left join school_momo.settlement_checks sc on sc.ref=o.ref
  where o.tenant=${current.id}::uuid and o.state='posted'
   and (sc.checked_at is null or sc.checked_at<now()-interval '1 hour')
   and not exists(select from school_momo.cases c where c.ref=o.ref and c.kind='settlement')
  order by sc.checked_at nulls first,o.created,o.ref limit 6`;
 const requests=new Map();
 const api=async(_,path)=>{
  if(!requests.has(path)){
   if(requests.size>=24)throw Error('Request budget reached');
   requests.set(path,provider(env.SCHOOL_MOMO_SECRET,path));
  }
  return requests.get(path);
 };
 for(const o of orders){
  if(requests.size>=21)break;
  let p;
  try{
   const s=school(env,current.code,o.destination);
   check(s.id===o.tenant&&o.ref.startsWith('SFEE-'+s.code+'-')&&await approve(s,o));
   p=await discover(api,s,o);
  }catch{
   p={status:'review'};
  }
  if(p.status==='matched'){
   await sql`select school_momo.observe(${o.ref},${o.tenant}::uuid,${o.destination},${o.provider_id},'settlement',${p.id},'matched',${p.amount}::bigint)`;
  }else{
   await sql`select school_momo.record_check(${o.tenant}::uuid,${o.ref},${p.status})`;
  }
 }
}
