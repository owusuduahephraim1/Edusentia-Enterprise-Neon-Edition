import {createHash} from 'node:crypto';
import {walletIssues} from '../momo.mjs';
const batch='13039310';
const hash='268248db2ffa7b3914fa629859683fe7e145e8dafb52f9a46b78d155886baeb7';
const state=s=>['success','successful','paid','settled','pending','processing','failed','completed'].includes(s)?s:typeof s;
const key=process.env.SCHOOL_MOMO_SECRET;
async function read(label,path){
 const res=await fetch('https://api.paystack.co/'+path,{method:'GET',redirect:'error',signal:AbortSignal.timeout(12000),headers:{Authorization:'Bearer '+key}});
 console.log('HTTP',label,res.status);
 if(!res.ok)return null;
 const json=await res.json();
 return json.status===true?json.data:null;
}
async function main(){
 const s=JSON.parse(process.env.SCHOOL_MOMO_BENEFICIARY);
 const code=s.subaccount;
 if(!/^ACCT_[A-Za-z0-9]+$/.test(code)||!/^rk_live_[A-Za-z0-9_-]{20,128}$/.test(key))throw Error();
 const a=await read('wallet','subaccount/'+code);
 if(!a||a.subaccount_code!==code||!Number.isSafeInteger(a.id))throw Error();
 console.log('wallet checks',walletIssues(a,s));
 const fields=['settlement','settlement_id','settlements','settlementId','settlement_date','transaction_count','transactions','transaction_ids','total_amount','total_processed','total_fees','fees','fees_split','split','subaccount','subaccount_id','batch','batch_id','payout','payout_id','transaction','transaction_id','count','reference','id','subaccount_code','amount','shares','settled','status','type'];
 function shape(x,prefix='',depth=0){
  if(!x||typeof x!=='object'||depth>4)return;
  for(const k of fields){
   const v=x[k];if(v==null)continue;
   console.log(prefix+k,Array.isArray(v)?'array '+v.length:typeof v,String(v)===batch?'matches payout':'');
   shape(Array.isArray(v)?v[0]:v,prefix+k+'.',depth+1);
  }
 }
 const scoped=b=>({numeric:b?.subaccount===a.id,stringId:b?.subaccount===String(a.id),code:b?.subaccount===code,nestedCode:b?.subaccount?.subaccount_code===code,nestedId:b?.subaccount?.id===a.id,type:typeof b?.subaccount});
 const list=await read('numeric','settlement?subaccount='+a.id+'&perPage=100');
 const b=list?.find(x=>String(x.id)===batch);
 if(!b||b.subaccount?.id!==a.id||b.subaccount.subaccount_code!==code)throw Error();
 shape(b,'batch.');
 const dates='from=2026-12-26T00:00:00.000Z&to=2026-12-30T00:00:00.000Z';
 const match=x=>typeof x?.reference==='string'&&createHash('sha256').update(x.reference).digest('hex')===hash;
 let e;
 for(const [label,path] of [
  ['bare','settlement/'+batch+'/transactions'],
  ['dated','settlement/'+batch+'/transactions?page=1&perPage=100&'+dates],
  ['datedNumeric','settlement/'+batch+'/transactions?page=1&perPage=100&subaccount='+a.id+'&'+dates],
  ['payments','transaction?perPage=100&from=2026-12-27T21:35:00.000Z&to=2026-12-27T21:45:00.000Z&status=success']
 ]){
  const data=await read(label,path);
  if(!Array.isArray(data))continue;
  const row=data.find(x=>match(x)||match(x.transaction));
  console.log(label,'found',!!row);
  if(row){shape(row,label+'.');e=match(row)?row:row.transaction}
 }
 if(!e)throw Error();
 const t=await read('charge','transaction/verify/'+encodeURIComponent(e.reference));
 if(!match(t)||!Number.isSafeInteger(t.id))throw Error();
 shape(t,'verified.');
 const detail=await read('detail','transaction/'+t.id);
 if(match(detail))shape(detail,'detail.');
 console.log('batch contains charge',[b.transactions,b.transaction_ids].some(rows=>Array.isArray(rows)&&rows.some(x=>match(x)||x===t.id||x?.id===t.id)));
 console.log('verified charge',state(t.status),scoped(t),{live:t.domain==='live',ghs:t.currency==='GHS',amount:t.amount===100,fee:t.fees===2,splitNet:t.split?.shares?.subaccount===98,shareType:typeof t.split?.shares?.subaccount,purpose:t.metadata?.purpose==='school-fee',mobile:t.channel==='mobile_money'});
}
main().catch(()=>{console.error('Read-only provider inspection incomplete');process.exitCode=1});
