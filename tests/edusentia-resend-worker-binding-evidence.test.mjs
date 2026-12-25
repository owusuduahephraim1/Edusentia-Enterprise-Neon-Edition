import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeMailBindings,inspect} from '../scripts/edusentia-resend-worker-binding-evidence.mjs';
const token='x'.repeat(32),account='1'.repeat(32);
const staging=[
 {type:'secret_text',name:'RESEND_API_KEY'},
 {type:'plain_text',name:'EMAIL_FROM',text:'Edusentia <no-reply@notify.edusentia.com>'},
 {type:'plain_text',name:'PAYSTACK_LIVE_APPROVED',text:'false'}
];
test('secret presence is not a readable value or provider delivery receipt',()=>{
 const s=summarizeMailBindings(staging);
 assert.equal(s.transactional_secret_present,true);
 assert.equal(s.correct_sender_present,true);
 assert.equal('value' in s,false);
});
test('production without Resend secret is never certified',()=>{
 const p=summarizeMailBindings([{type:'plain_text',name:'EMAIL_FROM',text:'Edusentia <no-reply@notify.edusentia.com>'}]);
 assert.equal(p.transactional_secret_present,false);
});
test('full synthetic workers comparison never sends mail or modifies config',async()=>{
 let calls=0;
 const out=await inspect({
  env:{CLOUDFLARE_ACCOUNT_ID:account,CLOUDFLARE_API_TOKEN:token},
  fetchImpl:async u=>{
   calls++;
   const isStage=u.includes('-staging/settings');
   return {ok:true,status:200,async json(){return {success:true,result:{bindings:isStage?staging:[]}};}};
  }
 });
 assert.equal(calls,2);
 assert.equal(out.staging.transactional_secret_present,true);
 assert.equal(out.production_transactional_email_ready,false);
 assert.equal(out.secret_values_read,false);
 assert.equal(out.worker_deployed,false);
});
