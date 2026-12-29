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
 const scoped=b=>({numeric:b?.subaccount===a.id,stringId:b?.subaccount===String(a.id),code:b?.subaccount===code,nestedCode:b?.subaccount?.subaccount_code===code,nestedId:b?.subaccount?.id===a.id,type:typeof b?.subaccount});
 for(const [label,value] of [['code',code],['numeric',a.id]]){
   const list=await read(label,'settlement?subaccount='+value+'&perPage=100');
   if(!Array.isArray(list))continue;
   const b=list.find(x=>String(x.id)===batch);
   console.log(label,'empty',!list.length,'found',!!b);
   if(b)console.log('batch',state(b.status),scoped(b),{live:b.domain==='live',ghs:b.currency==='GHS',gross:b.total_amount===100,net:b.total_amount===98,single:Number(b.transaction_count)===1,idType:typeof b.id,early:Date.parse(b.createdAt)<Date.parse('2026-12-27T21:39:11Z')});
 }
 const entries=[];
 for(const [label,suffix] of [['standard',''],['scoped','&subaccount='+a.id],['byCode','&subaccount='+code]]){
   const data=await read(label,'settlement/'+batch+'/transactions?perPage=100'+suffix);
   const rows=Array.isArray(data)?data:data?.transactions;
   if(!Array.isArray(rows)){console.log(label,'no array');continue}
   const r=rows[0];
   const fields=['reference','transaction_reference','transaction','id','transaction_id','amount','currency','fees','status','domain','subaccount','settlement','settlement_id','split'];
   console.log(label,'rows',rows.length,'fields',fields.filter(k=>r?.[k]!=null),'nested',fields.filter(k=>r?.transaction?.[k]!=null));
   for(const item of rows){
     const x=item.transaction?.reference?item.transaction:item;
     const reference=x.reference??x.transaction_reference;
     if(typeof reference!=='string')continue;
     const exact=createHash('sha256').update(reference).digest('hex')===hash;
     const pilot=/^SFEE-NIS-000001-53b51a[a-f0-9]{21}4dfe4$/.test(reference);
     console.log(label,'matches',exact,pilot);
     if(exact||pilot)entries.push({...x,reference});
   }
 }
 
 const e=entries[0];
 console.log('reference present',!!e);
 if(!e)return;
 const t=await read('charge','transaction/verify/'+encodeURIComponent(e.reference));
 if(!t)throw Error();
 console.log('charge settlement',String(t.settlement?.id??t.settlement??t.settlement_id)===batch,typeof t.settlement,typeof t.settlement_id,'member amount',e.amount===98,'id',String(e.transaction_id??e.transaction)===String(t.id));
 console.log('member',state(e.status),scoped(e),{idMatch:String(t.id)===String(e.id),ghs:e.currency==='GHS',amount:e.amount===100,liveOrAbsent:e.domain==null||e.domain==='live',feeMatch:e.fees==null||e.fees===t.fees});
 console.log('verified charge',state(t.status),scoped(t),{live:t.domain==='live',ghs:t.currency==='GHS',amount:t.amount===100,fee:t.fees===2,splitNet:t.split?.shares?.subaccount===98,shareType:typeof t.split?.shares?.subaccount,purpose:t.metadata?.purpose==='school-fee',mobile:t.channel==='mobile_money'});
}
main().catch(()=>{console.error('Read-only provider inspection incomplete');process.exitCode=1});
