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
  if(db===shs){
   const email='principal@shs.synthetic.invalid';
   const {rows:[u]}=await c.query("insert into authn.users(email,display_name) values($1,'Synthetic Principal') returning id",[email]);
   await c.query("insert into app.tenant_memberships(tenant_id,user_id,role,status,mfa_required) values($1,$2,'principal','active',true)",[s.id,u.id]);
   await c.query("insert into public.profiles(id,full_name,role) values($1,'Synthetic Principal','principal') on conflict(id) do update set role='principal'",[u.id]);
   await c.query("insert into authn.password_credentials(user_id,password_hash,password_salt,algorithm,password_changed_at) values($1,$2,$3,'scrypt-n32768-r8-p1',now())",[u.id,hash,salt]);
   await m.query('insert into platform.tenant_control(tenant_id,tenant_code,school_name,database_name,email) values($1,$2,$3,$4,$5)',[s.id,s.code,s.name,db,email]);
   await c.query("insert into public.students(admission_no,first_name,last_name,gender) values('QA-06','Test','Learner','Female')");
   await c.query("insert into public.classes(name,level_order) values('QA Science',101)");
   await c.query("insert into public.subjects(code,name) values ('QA-M','Mathematics')");
   await c.query("insert into public.academic_years(name,start_date,end_date) values ('QA Year','2026-09-01','2027-08-01')");
   schools.push({...s,email,principal:true});
  }
 });
});
// The runner never calls a public verification service.
globalThis.fetch=async url=>{assert.equal(String(url),'https://challenges.cloudflare.com/turnstile/v0/siteverify');return Response.json({success:true})};
const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});
try{
 let pending;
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
  const boot=await call('bootstrap');
  assert(boot.tenant,boot.why);
  assert.equal(boot.tenant.institution_type,s===schools[0]?'basic_jhs':'senior_high');
  if(s.principal){
   const approved=await call('ghanaCassEvidenceAction','review',{id:pending.id,expected_revision:pending.revision});
   assert.equal(approved.result?.review_state,'school_reviewed',approved.why);
   console.log('PASS independent principal review after MFA');
  }else{
  await page.evaluate(boot=>{
    document.body.innerHTML='<main id="content"></main><div id="toastStack"></div>';
    window.EdusentiaShell={state:{boot},role:()=>boot.profile.role,api:()=>EdusentiaApi,byId:id=>document.getElementById(id),registerView:v=>window.academics=v,
     certified:async(op,args)=>(await EdusentiaApi.certifiedRpc(op,args)).result,
     escapeHtml:String,status:String,formatDate:String,loading:()=>'',pageError:String};
  },boot);
  for(const script of ['parity-common','parity-academics','shs-paths','tenant-institution-academics-v1'])await page.addScriptTag({path:'frontend/'+script+'.js'});
  await page.evaluate(()=>academics.render());
  assert.equal(await page.locator('[data-academic-tab]').count(),5,await page.locator('#content').innerText().then(t=>t.slice(0,100)));
  const tab=page.locator('[data-institution-academic-tab]');
  assert.equal(await tab.count(),s===schools[0]?0:1);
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
   page.setDefaultTimeout(6000);
   await tab.click();
   const form=page.locator('.institution-inline-form').first();
   await form.locator('[name=code]').fill('QA');
   await form.locator('[name=name]').fill('QA Science');
   await form.locator('button[type=submit]').click();
   await page.locator('[data-delete-programme]').first().waitFor({state:'attached'});
   const d=await call('shsPaths'),programme_id=d.programmes.find(p=>p.code==='QA').id;
   const student_id=d.students.find(x=>x.admission_no==='QA-06').id,subject_id=d.subjects.find(x=>x.code==='QA-M').id;
   const level=await call('shsAcademicInsert','level',{programme_id,code:'F1',name:'Form 1',level_order:1});
   assert(level.id,level.why);
   const mapping=await call('shsAcademicInsert','mapping',{programme_id,level_id:level.id,subject_id,subject_category:'core',required:true});
   assert(mapping.id,mapping.why);
   const placement=await call('shsAction','place',{student_id,programme_id,level_id:level.id,class_id:d.classes.find(x=>x.name==='QA Science').id,academic_year_id:d.years.find(x=>x.name==='QA Year').id,choices:[]});
   assert(placement.id,placement.why);
   assert.equal((await call('shsPaths')).plans[0].subjects[subject_id],'core');
   assert.equal((await call('ghanaCassEvidence',student_id)).denied,403);
   const activation=await call('saveGhanaProfile',saved.profile.revision,{...saved.profile,cassPilot:{enabled:true,policyReference:'QA policy reference',approvalReference:'QA approval reference'}});
   assert(activation.profile,activation.why);
   const draft=await call('ghanaCassEvidenceAction','create',{student_id,exam_year:2027,data:{form_level:1,period_code:'T1',subject_code:'MATH',evidence_kind:'local_assessment',evidence_status:'present',reference_label:'Synthetic markbook'}});
   assert(draft.result?.id,draft.why);
   const sent=await call('ghanaCassEvidenceAction','submit',{id:draft.result.id,expected_revision:draft.result.revision});
   assert.equal(sent.result?.review_state,'submitted',sent.why);pending=sent.result;
   assert.equal((await call('ghanaCassEvidenceAction','review',{id:pending.id,expected_revision:pending.revision})).denied,403);
  }
  }
  const prior=(await page.context().cookies())[0];
  await call('logout');
  await page.context().addCookies([prior]);
  assert.equal((await call('ghanaProfile')).denied,401);
  console.log('PASS authenticated isolation and session revocation',s.code);
  await page.close();
 }
}finally{await browser.close()}
