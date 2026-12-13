import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ownerOnly,attestUnchangedBindings}
 from '../scripts/workflow-free-pricing-owner-release.mjs';

const safeOwner={
 GITHUB_REPOSITORY:'owusuduahephraim1/Edusentia-Enterprise-Neon-Edition',
 GITHUB_ACTOR:'owusuduahephraim1',GITHUB_TRIGGERING_ACTOR:'owusuduahephraim1',
 GITHUB_REF:'refs/heads/main',GITHUB_EVENT_NAME:'workflow_dispatch',
 GITHUB_RUN_ID:'200',
 WORKFLOW_FREE_PRICE_RELEASE_ACTION:'AUTHORIZE_WORKFLOW_FREE_GHS_PRICING_INITIAL_RELEASE'
};
const plain=Object.entries({
 BILLING_CHECKOUT_ENABLED:'true',PAYSTACK_MODE:'live',PAYSTACK_LIVE_APPROVED:'true',
 PAYSTACK_COMMERCIAL_RELEASE:'public-ghs-v1',
 PAYSTACK_COMMERCIAL_PRICE_SHA256:'68cb40f8fc1521b1492dfa27195cded447256d7194e844c164753aa604f96b5a',
 PLATFORM_EMAIL_NOTIFICATIONS_ENABLED:'true',
 SCHOOL_ADMIN_SELF_SERVICE_RESET_ENABLED:'true'
}).map(([name,text])=>({name,type:'plain_text',text}));
const secure=['PAYSTACK_SECRET_KEY','PAYSTACK_WEBHOOK_SECRET',
 'DATABASE_URL','SESSION_PEPPER','PROVISIONER_DATABASE_URL',
 'RESEND_API_KEY'].map(name=>({name,type:'secret_text'}));
const old={
 id:'11111111-2222-4333-8444-555555555555',
 bindings:[...plain,...secure,{name:'OBJECTS',type:'r2_bucket',bucket_name:'edusentia-enterprise-neon'}]
};
test('one-time production release requires owner-dispatched current main, never PR push',()=>{
 assert.equal(ownerOnly(safeOwner),true);
 for(const patch of [
  {GITHUB_EVENT_NAME:'pull_request'},
  {GITHUB_ACTOR:'unauthorized'},
  {GITHUB_REF:'refs/heads/dev'},
  {WORKFLOW_FREE_PRICE_RELEASE_ACTION:''}
 ])assert.throws(()=>ownerOnly({...safeOwner,...patch}),/SOLE_OWNER_PROTECTED/);
});
test('candidate must preserve all Paystack, R2, email, recovery and secret descriptors',()=>{
 const unchanged=structuredClone(old);
 unchanged.id='22222222-3333-4444-8555-666666666666';
 assert.equal(attestUnchangedBindings(old,unchanged),true);
 const cases=[
  v=>{v.bindings.find(b=>b.name==='PAYSTACK_MODE').text='test';},
  v=>{v.bindings.find(b=>b.name==='PAYSTACK_COMMERCIAL_PRICE_SHA256').text='0'.repeat(64);},
  v=>{v.bindings.find(b=>b.name==='SCHOOL_ADMIN_SELF_SERVICE_RESET_ENABLED').text='false';},
  v=>{v.bindings.find(b=>b.name==='OBJECTS').bucket_name='unrelated';},
  v=>{v.bindings=v.bindings.filter(b=>b.name!=='PAYSTACK_WEBHOOK_SECRET');},
  v=>{v.bindings.push({name:'PAYSTACK_SECRET_KEY',type:'secret_text'});}
 ];
 for(const change of cases){
  const tampered=structuredClone(unchanged);change(tampered);
  assert.throws(()=>attestUnchangedBindings(old,tampered),
    /PRICING_OWNER_RELEASE_/);
 }
});
test('protected workflow never authorizes production through PR and retains frozen baseline',()=>{
 const w=readFileSync('.github/workflows/workflow-free-pricing-owner-release.yml','utf8');
 const s=readFileSync('scripts/workflow-free-pricing-owner-release.mjs','utf8');
 assert.match(w,/environment:\s*\n\s*name: paystack-live-verification/);
 assert.match(w,/inputs\.confirmation == 'AUTHORIZE_WORKFLOW_FREE_GHS_PRICING_INITIAL_RELEASE'/);
 assert.match(w,/github\.event_name == 'workflow_dispatch'/);
 assert.match(w,/832bda7638826700313c18996e1357ca3efa62f5/);
 assert.match(w,/a99447274d9ddabd3a925049c6926878c095fe02/);
 assert.match(w,/0025t_workflow_free_billing_price_approvals\.sql/);
 assert.match(s,/platform-email-build-live-candidate\.mjs/);
 assert.match(s,/fs\.copyFileSync\(path\.join\(SOURCE,"worker\/src\/subscription-billing\.ts"\)/);
 assert.match(s,/attestUnchangedBindings\(prior,candidate\)/);
 assert.match(s,/promoteWithRollback/);
 assert.doesNotMatch(w,/transaction\/initialize|checkout\.paystack\.com/);
});
