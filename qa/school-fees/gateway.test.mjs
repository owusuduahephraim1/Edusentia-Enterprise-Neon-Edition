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
  if(path.startsWith('subaccount/'))return {subaccount_code:row.subaccount,active:true,settlement_bank:'MTN',account_number:'0551234987',percentage_charge:0,business_name:row.name};
  assert.deepEqual(body.channels,['mobile_money']);assert.equal(body.subaccount,row.subaccount);assert.equal(body.transaction_charge,0);assert.equal(body.amount,30000);
  return {reference:'ref',authorization_url:'https://checkout.paystack.com/test'};
 });assert.ok(url.endsWith('/test'));
});
test('signed raw event and independently verified test charge',async()=>{
 const raw='{"event":"charge.success"}',sig=createHmac('sha512',key).update(raw).digest('hex');
 await signedEvent(raw,sig,key);await assert.rejects(signedEvent(raw+' ',sig,key));
 const p={domain:'test',status:'success',currency:'GHS',reference:'r',amount:30000,id:88,channel:'mobile_money',
  metadata:{purpose:'school-fee-test',school:row.id},subaccount:{subaccount_code:row.subaccount}};
 assert.equal(verifyCharge(row,'r',p).amount,30000);
 for(const bad of [{channel:'card'},{channel:'bank'},{channel:'bank_transfer'},{domain:'live'},{status:'pending'},{currency:'USD'},{reference:'other'},{metadata:{}},{subaccount:{subaccount_code:'ACCT_other'}}])assert.throws(()=>verifyCharge(row,'r',{...p,...bad}));
});

import {evidence} from './gateway.mjs';
test('a settlement requires the correct school, reference, transaction ID, currency and value',async()=>{
 const order={ref:'order1',destination:row.subaccount,state:'posted',provider_id:'86',amount:'54500'};
 const tx={domain:'test',id:86,amount:54500,currency:'GHS',reference:order.ref,channel:'mobile_money',status:'success',metadata:{purpose:'school-fee-test',school:row.id},subaccount:{subaccount_code:row.subaccount}};
 const settlement={status:'success',domain:'test',currency:'GHS',id:12,subaccount:22};
 let batch=settlement,entry=tx;
 const api=async(_,path)=>{
   if(path.startsWith('transaction/'))return tx;
   if(path.startsWith('subaccount/'))return {id:22,active:true,settlement_bank:'MTN',account_number:'0551234987',percentage_charge:0,subaccount_code:row.subaccount,business_name:row.name};
   if(path.startsWith('settlement?'))return [batch];
   return [entry];
 };
 const run=()=>evidence(key,row,order,'settlement','12',api);
 assert.equal((await run()).status,'matched');
 for(const bad of [{id:18},{status:'pending'},{domain:'live'},{currency:'USD'},{subaccount:23}]){
   batch={...settlement,...bad};await assert.rejects(run());
 }
 batch=settlement;
 for(const bad of [{id:19},{reference:'other'},{amount:123},{currency:'USD'}]){
   entry={...tx,...bad};await assert.rejects(run());
 }
});
test('reject unrelated or oversized refund and dispute evidence',async()=>{
 const order={ref:'r',destination:row.subaccount,state:'posted',provider_id:'7',amount:'30000'};
 const tx={domain:'test',status:'reversed',currency:'GHS',reference:'r',amount:30000,id:7,channel:'mobile_money',
  metadata:{purpose:'school-fee-test',school:row.id},subaccount:{subaccount_code:row.subaccount}};
 const refund={domain:'test',transaction:7,id:4,currency:'GHS',amount:10000,status:'processed'};
 const run=(record,kind='refund')=>evidence(key,row,order,kind,'4',async(_,path)=>path.startsWith('transaction/')?tx:record);
 assert.equal((await run(refund)).amount,10000);
 for(const bad of [{transaction:8},{id:3},{currency:'USD'},{amount:-1},{amount:30001},{domain:'live'}])await assert.rejects(run({...refund,...bad}));
 await assert.rejects(run({...refund,status:'open',transaction:11},'dispute'));
});

test('restricted test credentials work for outbound QA only',async()=>{
 const restricted='rk_test_'+'alpha-'+'x'.repeat(34);
 const resolve=k=>school({...env,SCHOOL_FEE_TEST_SECRET:k},row.code);
 assert.equal(resolve(restricted).id,row.id);
 for(const invalid of ['rk_live_'+restricted,'rk_test_short',restricted+' ',null,'pk_test_fixture']){
   assert.throws(()=>resolve(invalid));
 }
 const raw='{}';
 const signature=createHmac('sha512',restricted).update(raw).digest('hex');
 await assert.rejects(async()=>signedEvent(raw,signature,restricted));
});

import {signedV2} from './gateway.mjs';
test('Paystack v2 authenticates exact UTF-8 bytes, timestamp and rotating signatures',async()=>{
 const ts=1800000000,secret='whsec_fixture',body='{"event":"charge.success","memo":"₵"}\n';
 const bytes=Buffer.from(body),mac=createHmac('sha512',secret).update(ts+'.').update(bytes).digest('hex');
 const header='t='+ts+',v1=whk_old:'+'0'.repeat(128)+',future=test,v1=whk_current:'+mac;
 assert.equal((await signedV2(bytes,header,secret,ts+300)).event,'charge.success');
 for(const delta of [-301,301])await assert.rejects(signedV2(bytes,header,secret,ts+delta));
 for(const h of [null,header+',t='+ts,mac,header.slice(0,-1),header.replace('whk_current','other')])
   await assert.rejects(signedV2(bytes,h,secret,ts));
 await assert.rejects(signedV2(bytes.subarray(0,-1),header,secret,ts));
 await assert.rejects(signedV2(bytes,header,'whsec_other',ts));
});

import {receive} from './receiver.mjs';
test('school receiver verifies the school independently and discards shared merchant traffic',async()=>{
 const secret='whsec_fixture',settings={SCHOOL_FEE_TEST_WEBHOOK_SECRET:secret,SCHOOL_FEE_TEST_SECRET:'rk_test_sample_for_testing_only',
  SCHOOL_FEE_TEST_SUBACCOUNT:row.subaccount,SCHOOL_FEE_TEST_BUSINESS_NAME:row.name};
 const tx={id:99,status:'success',reference:'SFTEST-FQA-000001-'+'1'.repeat(32),domain:'test',amount:100,channel:'mobile_money',
  currency:'GHS',metadata:{purpose:'school-fee-test',school:row.id},subaccount:{subaccount_code:row.subaccount}};
 let calls=0,posts=0;
 async function send(data,sign=secret){
  const body=JSON.stringify({event:'charge.success',data}),ts=Math.floor(Date.now()/1000);
  const mac=createHmac('sha512',sign).update(ts+'.'+body).digest('hex');
  return receive(new Request('https://example.invalid/school-fees/test',{method:'POST',body,headers:{'Paystack-Signature':'t='+ts+',v1=whk_fixture:'+mac}}),settings,
    async(_,path)=>{calls++;return path.startsWith('transaction/')?tx:{active:true,settlement_bank:'MTN',account_number:'0551234987',percentage_charge:0,business_name:row.name,subaccount_code:row.subaccount}},
    async(ref,s,proof)=>{posts++;assert.equal(ref,tx.reference);assert.equal(proof.amount,100);return 'posted'});
 }
 assert.equal((await send(tx,'whsec_other')).status,401);
 assert.equal(await (await send({reference:'other'})).text(),'ignored');
 assert.equal(calls,0);
 assert.equal(await (await send(tx)).text(),'posted');
 assert.equal((await send({...tx,amount:101})).status,503);
 assert.equal((await send({...tx,domain:'live'})).status,503);
 settings.SCHOOL_FEE_TEST_SUBACCOUNT='ACCT_wrong';
 assert.equal((await send(tx)).status,503);
 assert.equal(posts,1);
});

import {provider} from './gateway.mjs';
test('Worker provider refuses redirects before any credential forwarding',async t=>{
 const stub=t.mock.method(globalThis,'fetch',async(url,init)=>{
   assert.equal(init.redirect,'manual');
   return new Response(null,{status:307,headers:{Location:'https://example.invalid/other'}});
 });
 await assert.rejects(provider(key,'transaction/verify/test'),{httpStatus:307});
 assert.equal(stub.mock.callCount(),1);
});

import {requireWallet} from './gateway.mjs';
test('only the approved Ghana test wallet can receive checkout funds',async()=>{
 const dest={active:true,settlement_bank:'MTN',account_number:'0551234987',percentage_charge:0,business_name:row.name,subaccount_code:row.subaccount};
 assert.equal(requireWallet(dest,row).network,'MTN');
 for(const bad of [{settlement_bank:'Bank'},{account_type:'bank'},{settlement_bank:null},{account_number:'0551234000'},
   {currency:'USD'},{domain:'live'},{percentage_charge:1},{active:false},{business_name:'Other'},{subaccount_code:'ACCT_other'}]){
   let requests=0;
   await assert.rejects(start(key,row,'r',100,'fees-test@example.com',async()=>{requests++;return {...dest,...bad}}));
   assert.equal(requests,1);
 }
});
