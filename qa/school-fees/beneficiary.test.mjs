import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyBeneficiary} from '../../school-fees/check-beneficiary.mjs';
test('beneficiary probe only reads the exact configured account and redacts failures',async()=>{
 const b={code:'NIS-000001',name:'Nipe International School',subaccount:'ACCT_fixture',wallet:'0550000001',pilotHolder:'Fixture holder'};
 const env={SCHOOL_MOMO_SECRET:'rk_live_'+'x'.repeat(32),SCHOOL_MOMO_WEBHOOK_SECRET:'whsec_fixture',SCHOOL_MOMO_NIPE_BENEFICIARY:JSON.stringify(b)};
 const dest={active:true,subaccount_code:b.subaccount,business_name:b.pilotHolder,account_number:b.wallet,settlement_bank:'MTN',account_type:'mobile_money',percentage_charge:0,is_verified:true,domain:'live'};
 let calls=0;
 const api=async(url,opt)=>{
  calls++;
  assert.equal(url,'https://api.paystack.co/subaccount/ACCT_fixture');
  assert.equal(opt.method,'GET');assert.equal(opt.redirect,'error');assert.equal(opt.body,undefined);
  return Response.json({status:true,data:dest});
 };
 assert.equal(await verifyBeneficiary(env,api),true);
 for(const bad of [{code:'ZZZ-999999'},{subaccount:'ACCT_x/../other'}]){
  await assert.rejects(verifyBeneficiary({...env,SCHOOL_MOMO_NIPE_BENEFICIARY:JSON.stringify({...b,...bad})},api),/configuration/);
 }
 assert.equal(calls,1);
 dest.account_number='0000000000';
 await assert.rejects(verifyBeneficiary(env,api),e=>e.message.endsWith('field checks: wallet'));
 await assert.rejects(verifyBeneficiary(env,async()=>{throw Error(env.SCHOOL_MOMO_SECRET)}),e=>e.message.endsWith('provider lookup'));
});
