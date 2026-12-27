// Fixed GET only. No provider response, credential or beneficiary data in output.
import {requireWallet} from './momo.mjs';
import {pathToFileURL} from 'node:url';
export async function verifyBeneficiary(env,request=fetch){
 let stage='configuration';
 try{
  const key=env.SCHOOL_MOMO_SECRET, signing=env.SCHOOL_MOMO_WEBHOOK_SECRET;
  if(!/^rk_live_[a-zA-Z0-9_-]{20,128}$/.test(key)||!/^whsec_[a-zA-Z0-9_-]+$/.test(signing))throw Error();
  const s=JSON.parse(env.SCHOOL_MOMO_NIPE_BENEFICIARY);
  if(s.code!=='NIS-000001'||s.name!=='Nipe International School'||!/^ACCT_[a-zA-Z0-9]+$/.test(s.subaccount)||
     !/^0[0-9]{9}$/.test(s.wallet)||typeof s.pilotHolder!=='string'||!s.pilotHolder.trim()||s.pilotHolder===s.name)throw Error();
  stage='provider lookup';
  const r=await request('https://api.paystack.co/subaccount/'+s.subaccount,{method:'GET',redirect:'error',
   headers:{Authorization:'Bearer '+key,Accept:'application/json'},signal:AbortSignal.timeout(12000)});
  if(!r.ok){stage='provider HTTP '+Number(r.status);throw Error()}
  const body=await r.json(),d=body.data;
  if(body.status!==true||!d)throw Error();
  const failures=[];
  if(d.active!==true)failures.push('active status');
  if(d.is_verified!==true)failures.push('verification');
  if(d.business_name!==s.pilotHolder||d.account_name!=null&&d.account_name!==s.pilotHolder)failures.push('holder');
  if(d.subaccount_code!==s.subaccount)failures.push('destination');
  if(String(d.account_number).replace(/^\+?233/,'0')!==s.wallet)failures.push('wallet');
  if(![0,'0','0.00'].includes(d.percentage_charge))failures.push('split');
  if(!['MTN','MTN MOBILE MONEY','MTN MOMO'].includes(String(d.settlement_bank).trim().toUpperCase()))failures.push('network');
  if(!['mobile_money','mobile money','momo'].includes(String(d.account_type).toLowerCase()))failures.push('account type');
  stage='provider field checks: '+(failures.join(', ')||'currency or mode');
  requireWallet(d,s);
  return true;
 }catch{throw Error('Beneficiary validation blocked at '+stage)}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 await verifyBeneficiary(process.env);
 console.log('PASS live GET matched the configured MTN pilot beneficiary. No checkout or account change.');
}
