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
 const checks={gross:b.total_processed===100,fee:b.total_fees===2,net:b.total_amount===98,day:Date.parse(b.settlement_date)>=Date.parse('2026-12-27T21:40:04Z'),single:b.transaction_count==null||Number(b.transaction_count)===1};
 console.log('Payout review preflight',checks,'gross omitted or zero',!b.total_processed,'fee omitted or zero',!b.total_fees,'gross is net',b.total_processed===98);
 if(!Object.values(checks).every(Boolean))throw Error();
}
inspect().catch(()=>{console.error('Payout totals require investigation');process.exitCode=1});
