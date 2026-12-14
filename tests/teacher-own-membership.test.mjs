import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../frontend/tenant-class-teacher-workspace-parity-v1.js',import.meta.url),'utf8');
const start=source.indexOf('function ownTeacherIdentity(');
const render=vm.runInNewContext('('+source.slice(start,source.indexOf('async function renderTeacherProfile()',start))+')');
const member={tenantId:'11111111-1111-4111-8111-111111111111',role:'class_teacher'};
const session={authenticated:true,membership:member,user:{id:'22222222-2222-4222-8222-222222222222',email:'hidden@example.test'},session:{id:'private-session',assuranceLevel:1}};
const show=s=>render(s,(k,v)=>k+' '+v);
test('teacher identity uses only own membership and excludes session credentials',()=>{
  const html=show(session);
  assert.ok(html.includes(session.user.id)&&html.includes(member.tenantId));
  assert.doesNotMatch(html,/private-session|hidden@example|MFA verified/);
  assert.match(show({...session,session:{assuranceLevel:2},membership:{...member,role:'subject_teacher'}}),/MFA verified/);
  for(const override of [{authenticated:false},{user:{}},{membership:{...member,role:'system_admin'}},{membership:{...member,tenantId:''}}])
    assert.equal(show({...session,...override}),'');
  assert.match(source,/ownTeacherIdentity\(state\(\).session,field\)/);
});
