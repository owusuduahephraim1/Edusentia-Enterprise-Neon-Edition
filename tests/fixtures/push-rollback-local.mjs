import {spawn} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const expected='3fd5cd9c4c421ead386835c4086f6d6b9f0450f8633b2f7dd9dc45e5a5f51470';
const sha=b=>createHash('sha256').update(b).digest('hex');
const options=dir=>{
 const files=readdirSync(dir,{recursive:true}).filter(f=>/\.m?js$/.test(f)).sort((a,b)=>a.localeCompare(b));
 const digest=sha(JSON.stringify(files.map(f=>[f,sha(readFileSync(dir+'/'+f))])));
 assert.equal(files.length,1);
 return {digest,entry:dir+'/'+files[0]};
};
const baseline=options('frozen'),candidate=options('proposed');
assert.equal(baseline.digest,expected);
assert.notEqual(candidate.digest,expected);
async function check(build){
 writeFileSync('rehearsal.json',JSON.stringify({name:'qa-local-rehearsal',main:build.entry,compatibility_date:'2026-09-20',vars:{APP_ORIGIN:'https://qa.invalid',SMART_PUSH_DELIVERY_ENABLED:'false',SMART_PUSH_DEVICE_ENROLLMENT_ENABLED:'false',SMART_REMINDERS_ENABLED:'false'}}));
 const proc=spawn('./node_modules/.bin/wrangler',['dev','--config','rehearsal.json','--local','--no-bundle','--ip','127.0.0.1','--port','8881','--inspector-port','0'],{stdio:'inherit',detached:true,env:{...process.env,WRANGLER_SEND_METRICS:'false'}});
 const url='http://127.0.0.1:8881/api/smart-push/device';
 try{
   let r;
   for(let i=0;i<60;i++){
     assert.equal(proc.exitCode,null);
     try{r=await fetch(url,{method:'POST',headers:{Origin:'https://untrusted.invalid'},signal:AbortSignal.timeout(1000)});break}catch{await new Promise(resolve=>setTimeout(resolve,400))}
   }
   assert.equal(r?.status,403);
   assert.equal((await r.json()).error.code,'origin_denied');
   const opts=await fetch(url,{method:'OPTIONS',headers:{Origin:'https://qa.invalid'}});
   assert.equal(opts.status,204);
   assert.equal(opts.headers.get('access-control-allow-origin'),'https://qa.invalid');
 }finally{
   if(proc.exitCode===null){
     const closed=new Promise(resolve=>proc.once('exit',resolve));
     process.kill(-proc.pid,'SIGTERM');
     await closed;
   }
 }
}
await check(baseline);
try{await check(candidate)}finally{
 const restore=options('frozen');
 assert.equal(restore.digest,expected);
 await check(restore);
 console.log('RESTORED verified commercial digest on local workerd. Origin controls passed.');
}
