import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyBeneficiary} from '../../school-fees/check-beneficiary.mjs';
test('beneficiary probe only reads the exact configured account and redacts failures',async()=>{
 const b={code:'NIS-000001',name:'Nipe International School',subaccount:'ACCT_fixture',wallet:'0550000001',pilotHolder:'Fixture holder'};
 const env={SCHOOL_MOMO_EXPECTED_CODE:b.code,SCHOOL_MOMO_EXPECTED_NAME:b.name,SCHOOL_MOMO_ROUTE_KIND:'personal_pilot',SCHOOL_MOMO_SECRET:'rk_live_'+'x'.repeat(32),SCHOOL_MOMO_WEBHOOK_SECRET:'whsec_fixture',SCHOOL_MOMO_BENEFICIARY:JSON.stringify(b)};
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
  await assert.rejects(verifyBeneficiary({...env,SCHOOL_MOMO_BENEFICIARY:JSON.stringify({...b,...bad})},api),/configuration/);
 }
 assert.equal(calls,1);
 dest.account_number='0000000000';
 await assert.rejects(verifyBeneficiary(env,api),e=>e.message.endsWith('field checks: wallet'));
 await assert.rejects(verifyBeneficiary(env,async()=>{throw Error(env.SCHOOL_MOMO_SECRET)}),e=>e.message.endsWith('provider lookup'));
});

import {requireWallet,start,evidence} from '../../school-fees/momo.mjs';
const school={code:'FQA-000002',name:'Fixture Academy',subaccount:'ACCT_second',wallet:'0550000002',
 pilotHolder:'Alex Kofi Mensah-Darko',current:true,id:crypto.randomUUID()};
const response={id:12,domain:'live',active:true,is_verified:true,percentage_charge:'0.00',currency:'GHS',
 settlement_bank:'MTN',account_number:'+233550000002',subaccount_code:school.subaccount,
 business_name:school.pilotHolder,account_name:' ALEX  KOFI MENSAH DARKO '};
const env={SCHOOL_MOMO_SECRET:'rk_live_'+'a'.repeat(32),SCHOOL_MOMO_WEBHOOK_SECRET:'whsec_fixture',
 SCHOOL_MOMO_EXPECTED_CODE:school.code,SCHOOL_MOMO_EXPECTED_NAME:school.name,SCHOOL_MOMO_ROUTE_KIND:'personal_pilot',
 SCHOOL_MOMO_BENEFICIARY:JSON.stringify(school)};
const mock=d=>async()=>Response.json({status:true,data:d});
test('same decision for a second tenant in preflight, checkout and settlement',async()=>{
 assert(await verifyBeneficiary(env,mock(response)));
 const tx={id:33,domain:'live',status:'success',currency:'GHS',reference:'fixture',amount:100,
  metadata:{purpose:'school-fee',school:school.id},subaccount:response,channel:'mobile_money'};
 const api=async(_,path)=>{
  if(path==='subaccount/'+school.subaccount)return response;
  if(path==='transaction/initialize')return {reference:'fixture',authorization_url:'https://checkout.paystack.com/fixture'};
  if(path==='transaction/verify/fixture')return tx;
  if(path.startsWith('settlement?'))return [{id:1,status:'success',currency:'GHS',domain:'live',subaccount:12}];
  if(path.startsWith('settlement/1/transactions?'))return [tx];
  throw Error('Unexpected request');
 };
 assert.equal(await start('fixture',school,'fixture',100,'test@example.invalid',api),'https://checkout.paystack.com/fixture');
 assert.equal((await evidence('fixture',school,{destination:school.subaccount,state:'posted',provider_id:'33',amount:100,ref:'fixture'},'settlement','1',api)).status,'matched');
});
test('fail closed for wrong identities, networks, accounts and incomplete evidence',async()=>{
 for(const change of [
  {account_name:'Mensah Darko Alex Kofi'},{account_name:'Alex Mensah Darko'},{business_name:'Another School'},
  {account_name:null},{account_name:''},{account_type:'bank'},{account_type:'unrecognized'},{account_type:''},
  {settlement_bank:'Bank'},{settlement_bank:null},{account_number:'0550000003'},{subaccount_code:'ACCT_other'},
  {is_verified:false},{active:false},{percentage_charge:1},{currency:'USD'},{domain:'test'}
 ]){
  const d={...response,...change};
  assert.throws(()=>requireWallet(d,school));
  await assert.rejects(verifyBeneficiary(env,mock(d)),e=>e.message.includes('field checks')&&!e.message.includes('Alex'));
 }
});
test('institutional route binds its own legal name and cannot silently become a pilot',async()=>{
 const b={...school,pilotHolder:undefined};
 const config={...env,SCHOOL_MOMO_ROUTE_KIND:'institution',SCHOOL_MOMO_BENEFICIARY:JSON.stringify(b)};
 const d={...response,account_name:school.name,business_name:school.name.toUpperCase(),account_type:'Mobile-Money'};
 assert(await verifyBeneficiary(config,mock(d)));
 await assert.rejects(verifyBeneficiary({...env,SCHOOL_MOMO_ROUTE_KIND:'institution'},mock(d)),/configuration/);
 await assert.rejects(verifyBeneficiary(config,mock({...d,account_name:'Wrong holder'})),/registered holder mismatch/);
 await assert.rejects(verifyBeneficiary({...config,SCHOOL_MOMO_EXPECTED_CODE:'ZZZ-999999'},mock(d)),/configuration/);
});
