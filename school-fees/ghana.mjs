// Integer pesewas and basis points. Never round a binary floating-point GHS total.
function units(value,places){
 const [whole,part='']=String(value).split('.');
 if(!/^\d+(\.\d+)?$/.test(String(value))||part.length>places)throw Error('Invalid school fee settings');
 return Number(whole+part.padEnd(places,'0'));
}
export function quote(school,env={}){
 const flat=units(env.PLATFORM_FLAT_FEE_GHS??'0.50',2);
 const rate=units(env.PAYSTACK_FEE_RATE??'0.0195',4);
 if(!Number.isSafeInteger(school)||school<1||school>3000000000||flat>100000||rate>=10000)
   throw Error('Invalid school fee quote');
 const total=Math.ceil((school+flat)*10000/(10000-rate));
 return {school,flat,rate,total,service:total-school};
}
const networks={
 mtn:['MTN','MTN MOBILE MONEY','MTN MOMO','MTN GHANA'],
 telecel:['VOD','VODAFONE','VODAFONE CASH','TELECEL','TELECEL CASH','TELECEL GHANA'],
 at:['ATL','AIRTELTIGO','AIRTELTIGO MONEY','AIRTEL TIGO','AIRTEL TIGO MONEY','AT','AT MONEY']
};
const normal=s=>String(s??'').toUpperCase().replace(/[^A-Z0-9]/g,'');
export function networkMatch(id,value,code){
 return Object.hasOwn(networks,id)&&!!value&&
  (networks[id].some(alias=>normal(alias)===normal(value))||!!code&&value===code);
}
export class WalletError extends Error {}
export function providerError(message){
 const safe=typeof message==='string'&&message.length<=160&&/^[a-zA-Z .,'!?()-]+$/.test(message)
   &&/account|bank|wallet|number|permission|merchant|limit|invalid|unavailable|support|balance|failed|resolve/i.test(message);
 return safe?message:'Paystack could not confirm this wallet. Check the provider response before retrying.';
}
const cache=new WeakMap();
async function bankCode(provider,api,key){
 if(!Object.hasOwn(networks,provider))throw new WalletError('Choose a mobile money network.');
 let entry=cache.get(api);
 if(!entry||entry.until<=Date.now()){
  const rows=await api(key,'bank?country=ghana&currency=GHS&type=mobile_money&perPage=100');
  if(!Array.isArray(rows)||rows.length>=100)throw new WalletError('Mobile money directory unavailable.');
  entry={until:Date.now()+3600000,rows:rows.filter(r=>r.active!==false&&!r.is_deleted&&
   (!r.currency||r.currency==='GHS')&&(!r.country||r.country.toLowerCase()==='ghana')&&
   (!r.type||r.type==='mobile_money')&&typeof r.code==='string'&&/^[A-Za-z0-9_-]{2,20}$/.test(r.code))};
  cache.set(api,entry);
 }
 const codes=new Set(entry.rows.filter(r=>{
  const ids=Object.keys(networks).filter(id=>networkMatch(id,r.name)||networkMatch(id,r.code));
  return ids.length===1&&ids[0]===provider;
 }).map(r=>r.code));
 if(codes.size!==1){
  cache.delete(api);
  throw new WalletError('Paystack has no unique active settlement bank for this network.');
 }
 return [...codes][0];
}
export async function resolveWallet(key,phone,provider,api){
 if(typeof phone!=='string'||!/^0\d{9}$/.test(phone)||typeof provider!=='string')
   throw new WalletError('Enter a 10-digit mobile money number and select a network.');
 const bank=await bankCode(provider,api,key);
 const result=await api(key,'bank/resolve?account_number='+phone+'&bank_code='+encodeURIComponent(bank));
 if(typeof result?.account_number!=='string'||result.account_number.replace(/^\+?233/,'0')!==phone||
    typeof result.account_name!=='string'||!result.account_name.trim()||result.account_name.length>160)
   throw new WalletError('Paystack could not verify the wallet holder. Check the number and network.');
 return {account_name:result.account_name.trim(),account_number:phone,provider,bank};
}
export function verifyTotal(order,tx){
 const school=Number(order.amount);
 if(order.parent_total==null){
  if(tx.amount!==school)throw Error('Payment amount mismatch');
  return school;
 }
 const total=Number(order.parent_total);
 const share=tx.split?.shares?.subaccount;
 if(tx.amount!==total||!Number.isSafeInteger(tx.fees)||tx.fees<0||tx.fees>total-school||
    (share!=null&&share!==school))throw Error('Payment split requires review');
 return school;
}
