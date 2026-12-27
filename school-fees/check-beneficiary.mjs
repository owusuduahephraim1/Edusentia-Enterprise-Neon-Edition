// Fixed GET only. No provider response, credential or beneficiary data in output.
import {walletIssues} from './momo.mjs';
import {pathToFileURL} from 'node:url';
export async function verifyBeneficiary(env,request=fetch){
 let stage='configuration';
 try{
  const key=env.SCHOOL_MOMO_SECRET, signing=env.SCHOOL_MOMO_WEBHOOK_SECRET;
  if(!/^rk_live_[a-zA-Z0-9_-]{20,128}$/.test(key)||!/^whsec_[a-zA-Z0-9_-]+$/.test(signing))throw Error();
  const s=JSON.parse(env.SCHOOL_MOMO_BENEFICIARY);
  const personal=env.SCHOOL_MOMO_ROUTE_KIND==='personal_pilot';
  if(!['personal_pilot','institution'].includes(env.SCHOOL_MOMO_ROUTE_KIND)||
     !/^[A-Z]{3}-[0-9]{6}$/.test(s.code)||s.code!==env.SCHOOL_MOMO_EXPECTED_CODE||
     !s.name?.trim()||s.name!==env.SCHOOL_MOMO_EXPECTED_NAME||!/^ACCT_[a-zA-Z0-9]+$/.test(s.subaccount)||
     !/^0[0-9]{9}$/.test(s.wallet)||
     (personal?typeof s.pilotHolder!=='string'||!s.pilotHolder.trim()||s.pilotHolder===s.name:s.pilotHolder!==undefined))throw Error();
  stage='provider lookup';
  const r=await request('https://api.paystack.co/subaccount/'+s.subaccount,{method:'GET',redirect:'error',
   headers:{Authorization:'Bearer '+key,Accept:'application/json'},signal:AbortSignal.timeout(12000)});
  if(!r.ok){stage='provider HTTP '+Number(r.status);throw Error()}
  const body=await r.json(),d=body.data;
  if(body.status!==true||!d)throw Error();
  const failures=walletIssues(d,s);
  if(failures.length){
   stage='provider field checks: '+failures.join(', ');
   throw Error();
  }
  return true;
 }catch{throw Error('Beneficiary validation blocked at '+stage)}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 await verifyBeneficiary(process.env);
 console.log('PASS live GET matched the configured MTN beneficiary. No checkout or account change.');
}
