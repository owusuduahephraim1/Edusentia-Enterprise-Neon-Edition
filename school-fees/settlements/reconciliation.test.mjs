import test from 'node:test';
import assert from 'node:assert/strict';
import {evidence} from '../momo.mjs';
import {discover} from './automatic.mjs';

const s={id:'school',name:'Demo School',subaccount:'ACCT_example',wallet:'0200000000'};
const order={state:'posted',tenant:s.id,ref:'SFEE-EXAMPLE',provider_id:'73',amount:100,destination:s.subaccount};
function fixture(){
 const account={id:42,subaccount_code:s.subaccount,account_number:s.wallet,settlement_bank:'MTN',business_name:s.name,account_name:s.name,active:true,is_verified:true,percentage_charge:0};
 const tx={domain:'live',currency:'GHS',status:'success',reference:order.ref,metadata:{purpose:'school-fee',school:s.id},amount:100,id:73,channel:'mobile_money',subaccount:account,fees:2};
 const batch={domain:'live',status:'success',id:91,currency:'GHS',subaccount:{id:42,subaccount_code:s.subaccount},transaction_count:1,total_amount:98};
 const member={...tx};
 const calls=[];
 async function api(_,path){
   calls.push(path);
   if(path==='transaction/verify/'+order.ref)return tx;
   if(path==='subaccount/'+s.subaccount)return account;
   if(path==='settlement?subaccount=42&perPage=100')return [batch];
   if(path.startsWith('settlement/91/transactions?'))return [member];
   throw Error('Unexpected provider request');
 }
 return {api,account,member,tx,batch,calls};
}
for(const [name,lookup] of [['manual',api=>evidence(null,s,order,'settlement','91',api)],['scheduled',api=>discover(api,s,order)]]){
 test(name+' verifies net payout and records gross payment',async()=>{
   const f=fixture();
   assert.deepEqual(await lookup(f.api),{kind:'settlement',id:'91',amount:100,status:'matched'});
 });
 for(const [label,change] of Object.entries({
   'wrong school':f=>f.tx.metadata.school='other',
   'wrong beneficiary':f=>f.account.account_number='0200000001',
   'wrong batch':f=>f.batch.subaccount.id=123,
   'invalid numeric filter':f=>f.account.id=0,
   'different batch code':f=>f.batch.subaccount.subaccount_code='ACCT_other',
   'wrong fee':f=>f.member.fees=1,
   'incorrect split':f=>f.tx.split={shares:{subaccount:100}},
   'wrong currency':f=>f.batch.currency='USD',
   'test payout':f=>f.batch.domain='test',
   'pending payout':f=>f.batch.status='pending',
   'unrelated payment':f=>f.member.reference='different',
   'different ID':f=>f.member.id=90,
   'wrong amount':f=>f.member.amount=98,
   'incorrect net':f=>f.batch.total_amount=100
 })){
   test(name+' rejects '+label,async()=>{
     const f=fixture();change(f);
     const result=await lookup(f.api).catch(()=>null);
     assert.notEqual(result?.status,'matched');
   });
 }
}
test('empty successful payout requires review even when the net amount matches',async()=>{
 const f=fixture();
 const api=(key,path)=>path.includes('/transactions?')?[]:f.api(key,path);
 assert.deepEqual(await discover(api,s,order),{status:'review'});
 await assert.rejects(evidence(null,s,order,'settlement','91',api));
});
test('no payouts yet stays waiting',async()=>{
 const f=fixture();
 const api=(key,path)=>path.startsWith('settlement?')?[]:f.api(key,path);
 assert.deepEqual(await discover(api,s,order),{status:'waiting'});
});
test('multi-payment payout can include the requested payment on page two',async()=>{
 const f=fixture();
 Object.assign(f.batch,{transaction_count:101,total_amount:9898});
 const api=(key,path)=>path.endsWith('/transactions?perPage=100')?Array(100).fill({reference:'other',id:70}):f.api(key,path);
 assert.equal((await discover(api,s,order)).status,'matched');
});
