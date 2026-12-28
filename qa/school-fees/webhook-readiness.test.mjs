import test from 'node:test';
import assert from 'node:assert/strict';
import {probe} from '../../school-fees/nipe-pilot.mjs';
import {signedV2} from '../../school-fees/momo.mjs';

const revision='a'.repeat(40), headers={'X-Edusentia-Fees-Revision':revision};
const key='whsec_fixture';
const old=()=>Response.json({error:{code:'origin_denied'}},{status:403});
test('only wait for the prior Worker. Never supply a browser origin or a payment reference',async t=>{
 let waits=0,requests=0,accepted=0;
 t.mock.method(globalThis,'setTimeout',(resolve,ms)=>{assert.equal(ms,5000);waits++;resolve()});
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  assert.equal(url,'https://api.edusentia.com/api/school-fees/webhook');
  assert.equal(options.method,'POST');
  assert.equal(options.redirect,'error');
  assert.equal(new Headers(options.headers).has('origin'),false);
  assert.equal(JSON.parse(options.body).data.reference,'nonpayment-probe');
  if([1,3,6].includes(++requests))return old();
  const event=await signedV2(new TextEncoder().encode(options.body),options.headers['Paystack-Signature'],key).catch(()=>null);
  if(!event)return new Response(null,{status:401,headers});
  accepted++;
  return Response.json({received:true},{headers});
 });
 await probe(key,revision);
 assert.equal(waits,5);assert.equal(accepted,3);assert.equal(requests,10);
});
test('unrelated denials, unsigned acceptance and broken signed handling block promotion',async t=>{
 for(const statuses of [[403],[200],[500],[401,200],[401,401],[401,200]]){
  const remaining=[...statuses];
  const mock=t.mock.method(globalThis,'fetch',async()=>Response.json({received:false},{status:remaining.shift(),headers}));
  await assert.rejects(probe(key,revision),/School webhook probe failed/);
  assert.equal(mock.mock.callCount(),statuses.length);
  mock.mock.restore();
 }
});
test('persistent old version cannot start a pilot',async t=>{
 const sleep=t.mock.method(globalThis,'setTimeout',resolve=>resolve());
 const requests=t.mock.method(globalThis,'fetch',async()=>old());
 await assert.rejects(probe(key,revision),/origin denied/);
 assert.equal(requests.mock.callCount(),19);
 assert.equal(sleep.mock.callCount(),18);
});

test('a correct status from an unrecognized deployment is insufficient',async t=>{
 t.mock.method(globalThis,'fetch',async()=>new Response(null,{status:401}));
 await assert.rejects(probe(key,revision),/unexpected revision/);
});

const previous='b'.repeat(40);
function edge(source,status){
 return Response.json({received:status===200},{status,headers:{'X-Edusentia-Fees-Revision':source}});
}
test('a previous signed or invalid edge resets the two-pair window',async t=>{
 t.mock.method(globalThis,'setTimeout',resolve=>resolve());
 const replies=[[previous,401],[revision,401],[revision,200],[revision,401],[previous,200],
   [revision,401],[revision,200],[revision,401],[revision,200]];
 t.mock.method(globalThis,'fetch',async()=>edge(...replies.shift()));
 await probe(key,revision,previous);
 assert.equal(replies.length,0);
});
test('a bad prior response, unknown revision or persistent old edge must fail',async t=>{
 t.mock.method(globalThis,'setTimeout',resolve=>resolve());
 for(const [source,status,pattern,n] of [[previous,200,/invalid prior response/,1],['c'.repeat(40),401,/unexpected revision/,1],[previous,401,/previous revision persisted/,19]]){
  const f=t.mock.method(globalThis,'fetch',async()=>edge(source,status));
  await assert.rejects(probe(key,revision,previous),pattern);
  assert.equal(f.mock.callCount(),n);
  f.mock.restore();
 }
});
