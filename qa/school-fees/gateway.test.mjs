import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {school,selection,verifyCharge,signedEvent,start} from './gateway.mjs';
const row={id:crypto.randomUUID(),name:'Synthetic Academy',code:'FQA-000001',approved:true,subaccount:'ACCT_example'};
const key='sk_test_fixture',env={SCHOOL_FEE_TEST_MODE:'synthetic-only',SCHOOL_FEE_TEST_SECRET:key,SCHOOL_FEE_TEST_SCHOOLS:JSON.stringify([row])};
test('only explicitly approved synthetic schools with unique destinations',()=>{
 assert.equal(school(env,row.code).db,'edusentia_fqa_000001');
 for(const e of [{},{...env,SCHOOL_FEE_TEST_SECRET:'sk_live_disabled'},{...env,SCHOOL_FEE_TEST_SCHOOLS:JSON.stringify([row,{...row,code:'FQA-000002',id:'x'}])}])assert.throws(()=>school(e,row.code));
 assert.throws(()=>school(env,'OTH-000002'));
});
test('ignore parent supplied routing and reject invalid pesewas',()=>{
 const item={student:crypto.randomUUID(),account:crypto.randomUUID(),pesewas:30000};
 assert.deepEqual(selection([{...item,subaccount:'other',tenant:'other'}]),[item]);
 for(const n of [-1,0,1.2,'30000',Infinity])assert.throws(()=>selection([{...item,pesewas:n}]));
 assert.throws(()=>selection([item,item]));
});
test('hosted checkout uses approved recipient and no platform share',async()=>{
 const url=await start(key,row,'ref',30000,'parent@example.invalid',async (_,path,body)=>{
  if(path.startsWith('subaccount/'))return {subaccount_code:row.subaccount,active:true,business_name:row.name};
  assert.equal(body.subaccount,row.subaccount);assert.equal(body.transaction_charge,0);assert.equal(body.amount,30000);
  return {reference:'ref',authorization_url:'https://checkout.paystack.com/test'};
 });assert.ok(url.endsWith('/test'));
});
test('signed raw event and independently verified test charge',async()=>{
 const raw='{"event":"charge.success"}',sig=createHmac('sha512',key).update(raw).digest('hex');
 await signedEvent(raw,sig,key);await assert.rejects(signedEvent(raw+' ',sig,key));
 const p={domain:'test',status:'success',currency:'GHS',reference:'r',amount:30000,id:88,channel:'mobile_money',
  metadata:{purpose:'school-fee-test',school:row.id},subaccount:{subaccount_code:row.subaccount}};
 assert.equal(verifyCharge(row,'r',p).amount,30000);
 for(const bad of [{domain:'live'},{status:'pending'},{currency:'USD'},{reference:'other'},{metadata:{}},{subaccount:{subaccount_code:'ACCT_other'}}])assert.throws(()=>verifyCharge(row,'r',{...p,...bad}));
});
