// CI-only adapter: no external database URL, Google account, device or delivery.
import assert from 'node:assert/strict';
import pg from 'pg';
import { randomBytes, randomUUID } from 'node:crypto';
import { handleSmartPushDevice, openSealedPushToken } from './enrollment.mjs';
assert.equal(process.env.GITHUB_ACTIONS,'true');
const db=new pg.Client({host:'127.0.0.1',port:5432,database:'edusentia_smart_qa',user:'qa_owner',ssl:false});
await db.connect();
const uid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const ctx={tenantId:uid(10),userId:uid(20),sessionId:uid(1),role:'class_teacher',assuranceLevel:1};
const env={SMART_PUSH_TOKEN_CRYPTO_KEY_B64:randomBytes(32).toString('base64url'),SMART_PUSH_PILOT_TENANT_ID:ctx.tenantId,SMART_PUSH_PILOT_TEACHER_USER_ID:ctx.userId,SMART_PUSH_DELIVERY_ENABLED:'false',SMART_REMINDERS_ENABLED:'true',SMART_PUSH_DEVICE_ENROLLMENT_ENABLED:'true'};
const sql={async transaction(build){
  const statements=build((strings,...values)=>[strings.reduce((s,x,i)=>s+(i?'$'+i:'')+x,''),values]);
  const results=[];
  await db.query('SAVEPOINT request');
  try{
    await db.query('SET LOCAL ROLE edusentia_worker_runtime');
    for(const [query,params] of statements)results.push((await db.query(query,params)).rows);
    await db.query('RESET ROLE');
    await db.query('RELEASE SAVEPOINT request');
    return results;
  }catch(e){await db.query('ROLLBACK TO SAVEPOINT request');throw e}
}};
async function call(method,path,body,context=ctx,status=200){
  const r=await handleSmartPushDevice(new Request('https://qa.invalid/api/smart-push/'+path,{method,headers:{'content-type':'application/json'},body:JSON.stringify(body)}),env,sql,context,randomUUID());
  assert.equal(r.status,status);
  const result=await r.json();
  if(status===200)assert.equal(result.deliveryEnabled,false);
  return result;
}
const deviceId=randomUUID(),device={deviceId,token:randomBytes(60).toString('base64url'),consent:true};
try{
 await db.query('BEGIN');
 await db.query('GRANT USAGE ON SCHEMA app TO edusentia_worker_runtime');
 for(const wrong of [{tenantId:randomUUID()},{userId:uid(40)}]){
   assert.equal((await call('POST','device',device,{...ctx,...wrong})).enabled,false);
 }
 await call('POST','device',device,{...ctx,role:'principal'},403);
 await call('POST','device',{...device,consent:false},ctx,422);
 assert.equal((await call('GET','preferences')).registeredDeviceCount,0);
 assert.ok((await call('POST','device',device)).registered);
 assert.equal((await call('PUT','preferences',{attendance:false,sba:true,quietStart:'19:15',quietEnd:'06:45'})).updated,1);
 device.token=randomBytes(60).toString('base64url');
 assert.ok((await call('POST','device',device)).registered);
 const pref=await call('GET','preferences');
 assert.equal(pref.registeredDeviceCount,1);
 assert.equal(pref.attendanceEnabled,false);
 assert.equal(pref.quietStart,'19:15');
 assert.equal(pref.quietEnd,'06:45');
 const {rows}=await db.query('SELECT sealed_token AS "sealedToken",token_digest AS "tokenDigest",device_digest AS "deviceDigest" FROM public.smart_push_devices WHERE revoked_at IS NULL');
 assert.equal(rows.length,1);
 const proof={...ctx,...rows[0]};
 assert.ok(!proof.sealedToken.includes(device.token));
 assert.ok(await openSealedPushToken(env,proof)===device.token);
 await assert.rejects(openSealedPushToken(env,{...proof,sessionId:randomUUID()}));
 assert.equal((await call('DELETE','device',{token:device.token})).revoked,1);
 assert.equal((await call('GET','preferences')).registeredDeviceCount,0);
 assert.equal((await db.query('select count(*)::int n from public.smart_push_deliveries')).rows[0].n,0);
 console.log('PASS: consent, exact scope, restricted role, authenticated encryption, rotation, preferences and revocation. No sends.');
} catch(e){console.error('QA failure',e.code||e.name,String(e.stack).split('\n').filter(x=>x.includes('at file:')).map(x=>x.split('/').pop()));process.exitCode=1}
finally{await db.query('ROLLBACK');await db.end()}
