// Exercise the assembled production handler including all role overlays. No live FCM or database.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {stripTypeScriptTypes} from 'node:module';
import {randomUUID,randomBytes} from 'node:crypto';
const source=fs.readFileSync('worker/src/smart-push-enrollment.ts','utf8');
const code=stripTypeScriptTypes(source.replace(/^import .*$/gm,'')).replace(/^export /gm,'');
const factory=Function('tenantTx','readJson','json','error','eligibleIdentity',code+'\nreturn handleSmartPushDevice;');
const env={SMART_PUSH_DEVICE_ENROLLMENT_ENABLED:'true',SMART_REMINDERS_ENABLED:'true',
 SMART_PUSH_DELIVERY_ENABLED:'true',SMART_PUSH_TOKEN_CRYPTO_KEY_B64:randomBytes(32).toString('base64url'),FAMILY_ALERTS:'verified-v1'};
const payload={token:'synthetic-token-0123456789',deviceId:randomUUID(),consent:true};
const prefs={attendance:false,sba:false,categories:['attendance','report'],quietStart:'20:00',quietEnd:'06:00'};
const json=body=>Response.json(body);
async function scenario(role,assuranceLevel,linked=true){
 const ctx={role,assuranceLevel,tenantId:randomUUID(),userId:randomUUID(),sessionId:randomUUID()};
 let count=0, writes=0;
 const tx=async(_,session,build)=>build((parts,...args)=>{
  const query=parts.join('?');
  if(query.includes('family_portal'))return [{eligible:String(linked)}];
  assert.equal(args[0],session.sessionId);
  if(query.includes('smart_push_preferences'))return [{result:{registeredDeviceCount:count}}];
  writes++;
  if(query.includes('smart_push_enroll')){
   assert.match(args[2],/^v1\./);count=1;return [{result:{registered:true}}];
  }
  if(query.includes('staff_phone_preferences')){
   assert.deepEqual(args.slice(1),['20:00','06:00',JSON.stringify(prefs.categories)]);
   return [{changed:count}];
  }
  if(query.includes('smart_push_revoke')){count=0;return [{removed:1}]}
  throw Error(query);
 });
 const handler=factory(tx,r=>r.json(),json,(code,message,status)=>Response.json({code},{status}),()=>true);
 const send=(method,body,route='device')=>handler(new Request('https://example.invalid/api/smart-push/'+route,
  {method,body:JSON.stringify(body)}),env,null,ctx,'test');
 const read=async()=> (await (await send('GET',undefined,'preferences')).json()).registeredDeviceCount;
 return {send,read,writes:()=>writes};
}
for(const role of ['system_admin','principal','accountant']){
 const {send,read}=await scenario(role,2);
 assert.equal(await read(),0);
 assert.equal((await send('POST',{...payload,consent:false})).status,422);
 const response=await send('POST',payload);
 assert.equal(response.status,200,role+' registration returned '+response.status);
 assert.equal((await response.json()).registered,true);
 assert.equal((await (await send('PUT',prefs,'preferences')).json()).updated,1);
 assert.equal(await read(),1);
 assert.equal((await send('DELETE',{})).status,200);
 assert.equal(await read(),0);
 const low=await scenario(role,1);
 assert.equal((await low.send('POST',payload)).status,403);
 assert.equal((await low.send('PUT',prefs,'preferences')).status,403);
 assert.equal(low.writes(),0);
 console.log('PASS',role,'MFA, consent, enroll, save, read, revoke');
}
for(const role of ['class_teacher','subject_teacher','parent_guardian']){
 const user=await scenario(role,1);
 assert.equal((await user.send('POST',payload)).status,200);
 assert.equal(user.writes(),1);
}
for(const role of ['student','platform_super_admin','unknown']){
 const denied=await scenario(role,2);
 assert.equal((await denied.send('POST',payload)).status,403);
 assert.equal(denied.writes(),0);
}
const unlinked=await scenario('parent_guardian',1,false);
assert.equal((await (await unlinked.send('POST',payload)).json()).enabled,false);
assert.equal(unlinked.writes(),0);
console.log('PASS teacher, guardian and excluded roles');
