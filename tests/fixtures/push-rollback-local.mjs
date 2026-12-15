import {Miniflare} from 'miniflare';
import {readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const expected='3fd5cd9c4c421ead386835c4086f6d6b9f0450f8633b2f7dd9dc45e5a5f51470';
const sha=b=>createHash('sha256').update(b).digest('hex');
const options=dir=>{
 const files=readdirSync(dir,{recursive:true}).filter(f=>/\.m?js$/.test(f)).sort((a,b)=>a.localeCompare(b));
 const digest=sha(JSON.stringify(files.map(f=>[f,sha(readFileSync(dir+'/'+f))])));
 assert.equal(files.length,1);
 return {digest,opts:{workers:[{name:"pilot",modules:true,script:readFileSync(dir+'/'+files[0],'utf8'),compatibilityDate:'2026-09-20',bindings:{APP_ORIGIN:'https://qa.invalid',SMART_PUSH_DELIVERY_ENABLED:'false',SMART_PUSH_DEVICE_ENROLLMENT_ENABLED:'false',SMART_REMINDERS_ENABLED:'false'},outboundService:()=>new Response(null,{status:502})}]}};
};
const baseline=options('frozen'),candidate=options('proposed');
assert.equal(baseline.digest,expected);
assert.notEqual(candidate.digest,expected);
const mf=new Miniflare(baseline.opts);
async function check(){
 const url='https://worker.invalid/api/smart-push/device';
 const r=await mf.dispatchFetch(url,{method:'POST',headers:{Origin:'https://untrusted.invalid'}});
 assert.equal(r.status,403);
 assert.equal((await r.json()).error.code,'origin_denied');
 const opts=await mf.dispatchFetch(url,{method:'OPTIONS',headers:{Origin:'https://qa.invalid'}});
 assert.equal(opts.status,204);
 assert.equal(opts.headers.get('access-control-allow-origin'),'https://qa.invalid');
}
try{
 await check();
 await mf.setOptions(candidate.opts);
 await check();
}finally{
 try{
  const restore=options('frozen');
  assert.equal(restore.digest,expected);
  await mf.setOptions(restore.opts);
  await check();
  console.log('RESTORED verified commercial digest on local workerd. Origin controls passed.');
 }finally{await mf.dispose()}
}
