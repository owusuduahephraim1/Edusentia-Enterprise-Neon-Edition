import {createHash} from 'node:crypto';
import {walletIssues} from '../momo.mjs';
async function read(path){
 const res=await fetch('https://api.paystack.co/'+path,{method:'GET',redirect:'error',signal:AbortSignal.timeout(12000),headers:{Authorization:'Bearer '+process.env.SCHOOL_MOMO_SECRET}});
 if(!res.ok)throw Error();
 const json=await res.json();
 if(json.status!==true)throw Error();
 return json.data;
}
async function inspect(){
 const s=JSON.parse(process.env.SCHOOL_MOMO_BENEFICIARY);
 if(!/^ACCT_[A-Za-z0-9]+$/.test(s.subaccount))throw Error();
 const a=await read('subaccount/'+s.subaccount);
 if(walletIssues(a,s).length||!Number.isSafeInteger(a.id))throw Error();
 const b=(await read('settlement?subaccount='+a.id+'&perPage=100')).find(x=>x.id===13039310);
 if(!b||b.status!=='success'||b.subaccount?.id!==a.id||b.subaccount.subaccount_code!==s.subaccount||b.domain!=='live'||b.currency!=='GHS')throw Error();
 const list=await read('transaction?perPage=100&from=2026-12-27T21:35:00.000Z&to=2026-12-27T21:45:00.000Z&status=success');
 const entry=list.find(x=>typeof x.reference==='string'&&createHash('sha256').update(x.reference).digest('hex')==='268248db2ffa7b3914fa629859683fe7e145e8dafb52f9a46b78d155886baeb7');
 if(!entry)throw Error();
 const tx=await read('transaction/verify/'+encodeURIComponent(entry.reference));
 const checks={
  charge:tx.status==='success'&&tx.domain==='live'&&tx.currency==='GHS'&&tx.id===entry.id&&tx.reference===entry.reference,
  destination:tx.subaccount?.id===a.id&&tx.subaccount.subaccount_code===s.subaccount,
  gross:b.total_processed===100&&tx.amount===b.total_processed,
  fee:tx.fees===2&&b.total_processed-b.total_amount===tx.fees&&(b.total_fees==null||b.total_fees===0||b.total_fees===tx.fees),
  net:b.total_amount===98,day:Date.parse(b.settlement_date)>=Date.parse(tx.paid_at||tx.paidAt),
  single:b.transaction_count==null||Number(b.transaction_count)===1
 };
 console.log('Payout review preflight',checks);
 if(!Object.values(checks).every(Boolean))throw Error();
}
inspect().catch(()=>{console.error('Payout totals require investigation');process.exitCode=1});
