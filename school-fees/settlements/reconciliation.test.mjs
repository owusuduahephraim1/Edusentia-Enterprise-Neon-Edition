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
 const api=(key,path)=>(path.includes('/transactions?')||path.startsWith('transaction?'))?[]:f.api(key,path);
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

import {reviewProof} from '../momo.mjs';
function review(){
 const f=fixture();
 const env={FEE_INDEX_KEY:btoa('x'.repeat(32))};
 const input={ref:order.ref,net:98,confirmed:true,receipt:'MTN123456',batch:'91'};
 const o={...order,created:'2025-01-01T12:00:00Z'};
 f.tx.paid_at='2025-01-01T12:05:00Z';
 Object.assign(f.batch,{settlement_date:'2025-01-02',total_fees:2,total_processed:100});
 const api=(k,path)=>path.includes('/transactions?')||path.startsWith('transaction?')?[]:f.api(k,path);
 return {...f,input,o,env,proof:()=>reviewProof(env,s,o,input,api)};
}
test('receipt comparison is deterministic, tenant scoped and does not store the receipt',async()=>{
 const f=review(),digest=await f.proof();
 assert.match(digest,/^[0-9a-f]{64}$/);
 assert.equal(digest,await f.proof());
 f.input.receipt='MTN123457';
 assert.notEqual(digest,await f.proof());
});
for(const [label,change] of Object.entries({
 confirmation:f=>f.input.confirmed=false,receipt:f=>f.input.receipt='',tenant:f=>f.o.tenant='other',
 amount:f=>f.input.net=100,fee:f=>f.batch.total_fees=3,gross:f=>f.batch.total_processed=200,
 wallet:f=>f.batch.subaccount.id=123,status:f=>f.batch.status='failed',reference:f=>f.input.ref='other',
 batch:f=>f.input.batch='90',conflict:f=>f.tx.settlement_id=99,group:f=>f.batch.transaction_count=2,
 date:f=>f.batch.settlement_date='2024-12-31',charge:f=>f.tx.id=555
}))test('review blocks invalid '+label,async()=>{
 const f=review();change(f);await assert.rejects(f.proof());
});
for(const manual of [true,false]){
 const run=api=>manual?evidence(null,s,order,'settlement','91',api):discover(api,s,order);
 for(const scenario of ['valid','ignored filter','conflict','other school','wrong ID','wrong fee']){
  test((manual?'manual':'scheduled')+' alternate list '+scenario,async()=>{
   const f=fixture();
   if(scenario==='conflict')f.member.settlement_id=222;
   if(scenario==='other school')f.member.subaccount={...f.account,id:222};
   if(scenario==='wrong ID')f.member.id=333;
   if(scenario==='wrong fee')f.member.fees=55;
   const api=(k,path)=>path.includes('/transactions?')?[]:
    path==='transaction?settlement=91&perPage=100&page=1'?[f.member]:
    path==='transaction?settlement=2147483647&perPage=100&page=1'?(scenario==='ignored filter'?[f.member]:[]):f.api(k,path);
   const result=await run(api).catch(()=>null);
   assert.equal(result?.status==='matched',scenario==='valid');
  });
 }
}
for(const reported of [0,null,undefined])test('reconcile subaccount fee '+reported+' only with verified gross and net',async()=>{
 const f=review();
 f.batch.total_fees=reported;
 assert.match(await f.proof(),/^[a-f0-9]{64}$/);
 f.tx.fees=1;
 await assert.rejects(f.proof());
});
