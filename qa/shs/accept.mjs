import {build} from 'esbuild';
import pg from 'pg';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {TOTP} from 'otpauth';
import {resolve} from 'node:path';
const [basic,shs]=process.argv.slice(2);
assert(process.env.PGHOST?.startsWith('/')&&/^edusentia_lifecycle_basic_[0-9_]+$/.test(basic)&&shs===basic.replace('_basic_','_shs_'));
const master=basic.replace('_basic_','_master_');
const dir=resolve('qa/shs');
await build({stdin:{contents:'export {default as worker} from "./worker/src/index.ts"; export {passwordHash} from "./worker/src/crypto.ts"',resolveDir:process.cwd()},outfile:dir+'/bundle.mjs',platform:'node',format:'esm',bundle:true,alias:{'@neondatabase/serverless':dir+'/socket.mjs'},nodePaths:[dir+'/node_modules'],external:['pg','jszip'],banner:{js:'import {createRequire} from "node:module";const require=createRequire(import.meta.url);'}});
const {worker,passwordHash}=await import('./bundle.mjs');
const origin='https://school.synthetic.invalid',env={APP_ORIGIN:origin,SESSION_PEPPER:crypto.randomUUID(),DATABASE_URL:'postgresql://local.invalid/'+master,TURNSTILE_TEST_MODE:'true'};
const password=crypto.randomUUID(),{hash,salt}=await passwordHash(password);
async function owner(database,fn){
 const c=new pg.Client({database,user:'postgres',host:process.env.PGHOST});await c.connect();
 try{return await fn(c)}finally{await c.end()}
}
await owner('postgres',c=>c.query('create database '+master));
const schools=[];
await owner(master,async m=>{
 await m.query(`create schema platform;
 create table platform.tenant_control(tenant_id uuid,tenant_code text,school_name text,database_name text,email text,status text default 'active',database_state text default 'isolated_ready');
 create function platform.resolve_login_route(text,text) returns setof platform.tenant_control language sql as $$select * from platform.tenant_control where email=$1 and tenant_code=$2$$;
 grant usage on schema platform to edusentia_worker_runtime;
 grant select on platform.tenant_control to edusentia_worker_runtime;`);
 for(const db of [basic,shs])await owner(db,async c=>{
  const {rows:[s]}=await c.query("select id,code,name from app.tenants");
  s.email=db===basic?'admin@basic.synthetic.invalid':'admin@shs.synthetic.invalid';
  await c.query('select authn.platform_set_initial_password_by_email($1,$2,$3,$4)',[s.id,s.email,hash,salt]);
  await m.query('insert into platform.tenant_control(tenant_id,tenant_code,school_name,database_name,email) values($1,$2,$3,$4,$5)',[s.id,s.code,s.name,db,s.email]);
  schools.push(s);
 });
});
// The runner never calls a public verification service.
globalThis.fetch=async url=>{assert.equal(String(url),'https://challenges.cloudflare.com/turnstile/v0/siteverify');return Response.json({success:true})};
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});
try{
 for(const s of schools){
  const page=await browser.newPage({serviceWorkers:'block'});
  await page.route('**/*',async r=>{
   const req=r.request(),url=new URL(req.url());
   if(url.origin!==origin)return r.abort();
   if(url.pathname==='/')return r.fulfill({contentType:'text/html',body:'<!doctype html><title>Isolated QA</title>'});
   const request=new Request(url,{method:req.method(),headers:await req.allHeaders(),body:req.postData()||undefined});
   const res=await worker.fetch(request,env);
   console.log(s.code,req.method(),url.pathname,res.status);
   return r.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:await res.text()});
  });
  await page.goto(origin);
  await page.evaluate(apiBaseUrl=>window.EDS_MASTER_CONFIG={apiBaseUrl},origin);
  await page.addScriptTag({path:'frontend/api-client.js'});
  const call=(method,...args)=>page.evaluate(async({method,args})=>{try{return await EdusentiaApi[method](...args)}catch(e){return {denied:e.status,why:e.message}}},{method,args});
  assert.equal((await call('shsPaths')).denied,401);
  const login=await call('login',s.email,password,s.code,'fixture');
  assert(login.mfaRequired&&login.setup?.secret,login.why||'Expected MFA challenge');
  const code=new TOTP({secret:login.setup.secret}).generate();
  const session=await call('completeMfa',login.challengeToken,code);
  assert(!session.denied,session.why);
  assert((await page.context().cookies()).some(x=>x.secure&&x.httpOnly));
  const info=await call('ghanaProfile');
  assert(info.profile,info.why);
  const save=levels=>call('saveGhanaProfile',info.profile.revision,{ownership:'private',levels});
  for(const levels of [['JHS','SHS'],s===schools[0]?['SHS']:['JHS']])assert.equal((await save(levels)).denied,422);
  const valid=s===schools[0]?['PRIMARY','JHS']:['SHS'];
  const saved=await save(valid);
  assert(saved.profile,saved.why);assert.deepEqual((await call('ghanaProfile')).profile.levels,valid);
  if(s===schools[0]){
   assert.equal((await call('shsPaths')).denied,403);
   assert.equal((await call('shsAcademicInsert','programme',{code:'QA',name:'Denied'})).denied,403);
   assert.equal((await call('ghanaCassEvidence',crypto.randomUUID())).denied,403);
  }else{
   const added=await call('shsAcademicInsert','programme',{code:'QA',name:'QA Science'});
   assert(added.id,added.why);
   assert((await call('shsPaths')).programmes.some(p=>p.id===added.id));
  }
  const prior=(await page.context().cookies())[0];
  await call('logout');
  await page.context().addCookies([prior]);
  assert.equal((await call('ghanaProfile')).denied,401);
  console.log('PASS authenticated isolation and session revocation',s.code);
  await page.close();
 }
}finally{await browser.close()}
