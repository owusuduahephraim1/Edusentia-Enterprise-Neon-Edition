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
 const list=await read('numeric','settlement?subaccount='+a.id+'&perPage=100');
 const b=list?.find(x=>String(x.id)===batch);
 if(!b||b.subaccount?.id!==a.id||b.subaccount.subaccount_code!==code)throw Error();
 if(walletIssues(a,s).length||b.status!=='success'||b.domain!=='live'||b.currency!=='GHS'||b.total_amount!==98)throw Error();
 const match=x=>typeof x==='string'&&createHash('sha256').update(x).digest('hex')===hash;
 for(const id of [batch,'2147483647']){
  const rows=await read(id===batch?'filtered':'control','transaction?settlement='+id+'&perPage=100&page=1');
  const r=Array.isArray(rows)&&rows.find(x=>match(x.reference));
  console.log('list', {empty:Array.isArray(rows)&&!rows.length,exact:!!r});
  if(r&&id===batch){
   const tx=await read('verify','transaction/verify/'+encodeURIComponent(r.reference));
   console.log('verified',{identity:match(tx?.reference)&&r.id===tx.id,amount:r.amount===100,fee:r.fees===2,live:r.domain==='live',currency:r.currency==='GHS',success:r.status==='success',wallet:r.subaccount?.id===a.id&&r.subaccount?.subaccount_code===code});
  }
 }
 const file=await read('export','transaction/export?settlement='+batch);
 if(!file?.path)return;
 const url=new URL(file.path);
 if(url.protocol!=='https:'||url.port||url.username||url.password||
  !(/^s3[.-][a-z0-9-]+[.]amazonaws[.]com$/.test(url.hostname)&&url.pathname.startsWith('/files.paystack.co/exports/')||
  /^files[.]paystack[.]co[.]s3[.-][a-z0-9-]+[.]amazonaws[.]com$/.test(url.hostname)&&url.pathname.startsWith('/exports/')||
  url.hostname==='files.paystack.co'&&url.pathname.startsWith('/exports/'))){console.log('Unsupported export host');return}
 const res=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(12000)});
 console.log('CSV',res.status);
 if(!res.ok)return;
 let body='';
 for await(const chunk of res.body){
   body+=Buffer.from(chunk).toString('latin1');
   if(body.length>2000000)throw Error();
 }
 const rows=body.split(/\r?\n/).filter(Boolean);
 const header=rows[0]?.toLowerCase()||'';
 console.log('export',{empty:rows.length<=1,exact:rows.slice(1).some(x=>x.split(',').some(v=>match(v.trim().replace(/^"|"$/g,'')))),columns:['reference','id','settlement','transaction','amount','subaccount','currency','status'].filter(k=>header.includes(k))});
}
main().catch(()=>{console.error('Read-only provider inspection incomplete');process.exitCode=1});
