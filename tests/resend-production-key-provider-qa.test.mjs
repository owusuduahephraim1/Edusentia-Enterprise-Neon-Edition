import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {sendControlledQa,validateJobContext} from '../scripts/resend-production-key-provider-qa.mjs';

const fakeKey='re_synthetic_test_key_123456789';
const approved={
  GITHUB_REPOSITORY:'owusuduahephraim1/Edusentia-Enterprise-Neon-Edition',
  GITHUB_REF:'refs/heads/main',
  GITHUB_EVENT_NAME:'workflow_dispatch',
  GITHUB_RUN_ID:'47936765265',
  EDUSENTIA_QA_CONFIRM:'SEND_ONE_QA_EMAIL',
  RESEND_API_KEY:fakeKey
};
test('cannot run in PR, on another branch, without explicit owner action or with empty key',()=>{
  for(const change of [
    {GITHUB_REF:'refs/heads/feature-x'},
    {GITHUB_EVENT_NAME:'pull_request'},
    {EDUSENTIA_QA_CONFIRM:'READ_ONLY'},
    {RESEND_API_KEY:''},
    {GITHUB_REPOSITORY:'other/repo'},
    {GITHUB_RUN_ID:'bad'}
  ])assert.throws(()=>validateJobContext({...approved,...change}));
});
test('one deterministic idempotent recipient-locked QA send, no production side effects',async()=>{
  let calls=0;
  const v=await sendControlledQa({
    env:approved,
    fetchImpl:async(url,opt)=>{
      calls++;
      assert.equal(url,'https://api.resend.com/emails');
      assert.equal(opt.method,'POST');
      const body=JSON.parse(opt.body);
      assert.deepEqual(body.to,['info@edusentia.com']);
      assert.equal(body.from,'Edusentia <no-reply@notify.edusentia.com>');
      assert.match(body.text,/No school registration was created/);
      assert.equal(opt.headers['idempotency-key'],'edusentia-sender-qa-prod-47936765265');
      assert.equal(opt.headers.authorization,'Bearer '+fakeKey);
      return {ok:true,status:200};
    }
  });
  assert.equal(calls,1);
  assert.equal(v.providerAccepted,true);
  assert.equal(v.to,'in***@edusentia.com');
});
test('ambiguous network failure does not retry or expose secrets',async()=>{
  let calls=0;
  await assert.rejects(
    ()=>sendControlledQa({env:approved,fetchImpl:async()=>{calls++;throw Error('sensitive provider internals')}}),
    /outcome unknown/
  );
  assert.equal(calls,1);
});
test('workflow will never execute this sender from PR or deploy the Worker',()=>{
  const yml=readFileSync('.github/workflows/resend-production-provider-qa.yml','utf8');
  assert.match(yml,/workflow_dispatch:/);
  assert.match(yml,/confirm_send_one_owner_mail/);
  assert.match(yml,/environment:\s*\n\s*name: edusentia-worker-production/);
  assert.match(yml,/needs: manual-main-guard/);
  assert.match(yml,/node scripts\/resend-production-key-provider-qa\.mjs/);
  assert.doesNotMatch(yml,/^\s*push:/m);
  assert.doesNotMatch(yml,/wrangler\s+(?:deploy|secret|versions)/);
  assert.doesNotMatch(yml,/DATABASE_URL|PAYSTACK_SECRET_KEY|BACKUP_ENCRYPTION_KEY/);
});
