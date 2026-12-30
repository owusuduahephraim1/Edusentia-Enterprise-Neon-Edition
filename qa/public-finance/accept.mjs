import {build} from 'esbuild';
import pg from 'pg';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {TOTP} from 'otpauth';
import {resolve} from 'node:path';
const [basic,shs]=process.argv.slice(2);
assert(process.env.PGHOST?.startsWith('/')&&/^edusentia_lifecycle_basic_[0-9_]+$/.test(basic)&&shs===basic.replace('_basic_','_shs_'));
const master=basic.replace('_basic_','_master_');
const dir=resolve('qa/public-finance');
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
 create table platform.school_registrations(id uuid primary key,requested_ownership text,verified_ownership text);
 grant select on platform.school_registrations to edusentia_worker_runtime;
 create table platform.tenant_control(registration_id uuid,tenant_id uuid,tenant_code text,school_name text,database_name text,email text,status text default 'active',database_state text default 'isolated_ready');
 create function platform.resolve_login_route(text,text) returns setof platform.tenant_control language sql as $$select * from platform.tenant_control where email=$1 and tenant_code=$2$$;
 grant usage on schema platform to edusentia_worker_runtime;
 grant select on platform.tenant_control to edusentia_worker_runtime;`);
 for(const db of [basic,shs])await owner(db,async c=>{
  const {rows:[s]}=await c.query("select id,code,name from app.tenants");
  s.email=db===basic?'admin@basic.synthetic.invalid':'admin@shs.synthetic.invalid';
  await c.query('select authn.platform_set_initial_password_by_email($1,$2,$3,$4)',[s.id,s.email,hash,salt]);
  const ownership=db===basic?process.env.BASIC_SECTOR:process.env.SHS_SECTOR;
  await m.query('insert into platform.school_registrations values ($1,$2,$2)',[s.id,ownership]);
  await c.query('select app.assign_verified_sector($1,$2,gen_random_uuid(),now())',[s.id,ownership]);
  await c.query("insert into public.students(admission_no,first_name,last_name,gender) values('QA-06','Test','Learner','Female')");
  for(const role of ['accountant','principal','system_admin']){
   const email=role==='system_admin'?s.email:role+'@'+(db===basic?'basic':'shs')+'.synthetic.invalid';
   if(role!=='system_admin'){
    const {rows:[u]}=await c.query("insert into authn.users(email,display_name) values($1,'Synthetic staff') returning id",[email]);
    await c.query("insert into app.tenant_memberships(tenant_id,user_id,role,status,mfa_required) values($1,$2,$3,'active',true)",[s.id,u.id,role]);
    await c.query("insert into public.profiles(id,full_name,role) values($1,'Synthetic staff',$2) on conflict(id) do update set role=excluded.role",[u.id,role]);
    if(role==='accountant')await c.query("insert into public.accounts_office_staff(profile_id,staff_no,full_name,finance_role,job_title,active) values($1,'QA-AC-01','Synthetic Accountant','accountant','Accountant',true)",[u.id]);
    await c.query("insert into authn.password_credentials(user_id,password_hash,password_salt,algorithm,password_changed_at) values($1,$2,$3,'scrypt-n32768-r8-p1',now())",[u.id,hash,salt]);
   }
   await m.query('insert into platform.tenant_control(registration_id,tenant_id,tenant_code,school_name,database_name,email) values($1,$1,$2,$3,$4,$5)',[s.id,s.code,s.name,db,email]);
   schools.push({...s,role,email,ownership,db});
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
  assert.equal((await call('publicFunds',{op:'list',year:2027})).denied,401);
  const login=await call('login',s.email,password,s.code,'fixture');
  assert(login.mfaRequired&&login.setup?.secret,login.why||'Expected MFA challenge');
  const code=new TOTP({secret:login.setup.secret}).generate();
  const session=await call('completeMfa',login.challengeToken,code);
  assert(!session.denied,session.why);
  assert((await page.context().cookies()).some(x=>x.secure&&x.httpOnly));
  const info=await call('ghanaProfile');
  if(s.role==='accountant')assert.equal(info.denied,403);else assert(info.profile,info.why);
  const boot=await call('bootstrap');
  assert(boot.tenant,boot.why);
  assert.equal(boot.tenant.institution_type,s.db===basic?'basic_jhs':'senior_high');
  assert.equal(boot.tenant.verified_ownership,s.ownership);
  const ledger=(op,fields={})=>call('publicFunds',{op,year:2027,...fields});
  if(s.ownership==='government'){
   const denied=await call('certifiedRpc','finance_my_invoices',{});
   assert.equal(denied.denied,403);
   const initial=await ledger('list');assert.ok(initial.rows,initial.why);
   if(s.role==='accountant'){
    assert.equal(initial.total,0);
    await owner(s.db,c=>c.query('update public.accounts_office_staff set active=false'));
    assert.equal((await ledger('list')).denied,403);
    await owner(s.db,c=>c.query('update public.accounts_office_staff set active=true'));
    pending=await ledger('record',{requestId:crypto.randomUUID(),kind:'grant',purpose:'Synthetic materials',fund:'General',amount:'125.25',reference:'QA-FUND-1'});
    assert(pending.id,pending.why);
    assert.equal((await ledger('approve',{id:pending.id,note:'Self approval'})).denied,403);
   }else if(s.role==='principal'){
    assert.equal(initial.pending,1);
    const ok=await ledger('approve',{id:pending.id,note:'Checked evidence'});
    assert.equal(ok.id,pending.id,ok.why);
   }else{
    assert.equal(Number(initial.approved.grant),125.25);
    assert.equal((await ledger('reconcile',{id:pending.id,note:'QA-STATEMENT'})).id,pending.id);
    assert.equal((await ledger('list')).unmatched,0);
   }
  }else{
   assert.equal((await ledger('list')).denied,403);
   if(s.role==='accountant'){
    const r=await call('certifiedRpc','finance_session_capabilities',{});
    assert(r.result,r.why);
   }
  }
  await page.close();
  console.log('PASS MFA, school boundary and finance',s.role,s.ownership,boot.tenant.institution_type);
 }
}finally{await browser.close()}

// Execute the real public registration handler with synthetic registration tables
// and an in-process email sink. No production tenant or outgoing request.
await owner(master,async c=>{
 await c.query(`alter table platform.school_registrations
 add column tenant_id uuid,add column school_name text,add column contact_name text,add column contact_email text,add column contact_phone text,
 add column country text,add column requested_plan_code text,add column institution_type text,add column status text;
 create table platform.registration_applicant_accounts(registration_id uuid,email_normalized text,verification_token_hash text,verification_expires_at timestamptz,verification_sent_at timestamptz,verification_send_count int);
 grant insert on platform.registration_applicant_accounts,platform.school_registrations to edusentia_worker_runtime;`);
 const {readFileSync}=await import('node:fs');
 await c.query(readFileSync('database/public-finance/master.sql','utf8'));
 let emails=0;
 globalThis.fetch=async url=>{
  if(String(url)==='https://api.resend.com/emails'){emails++;return Response.json({id:'synthetic'})}
  assert.equal(String(url),'https://challenges.cloudflare.com/turnstile/v0/siteverify');
  return Response.json({success:true,hostname:new URL(origin).hostname,action:'school_registration'});
 };
 const registrationEnv={...env,TURNSTILE_TEST_MODE:'false',TURNSTILE_SECRET:'local-fixture',SCHOOL_APPLICANT_LOGIN_ENABLED:'true',SCHOOL_ACCESS_GATE_ENABLED:'true',RESEND_API_KEY:'local-fixture',EMAIL_FROM:'qa@synthetic.invalid',APPLICANT_SETUP_URL:origin+'/applicant-setup.html'};
 for(const ownership of ['government','private','unverified']){
  const body={ownership,schoolName:'Synthetic Institution',contactName:'QA Owner',contactEmail:ownership+'@synthetic.invalid',country:'Ghana',institutionType:'senior_high',turnstileToken:'fixture'};
  const r=await worker.fetch(new Request(origin+'/api/public/school-registration',{method:'POST',headers:{Origin:origin,'content-type':'application/json'},body:JSON.stringify(body)}),registrationEnv);
  if(ownership==='unverified'){assert.equal(r.status,422);continue}
  const x=await r.json();assert.equal(r.status,201,x.error?.message);
  const id=x.registration.id;
  const row=(await c.query('select requested_ownership,verified_ownership from platform.school_registrations where id=$1',[id])).rows[0];
  assert.equal(row.requested_ownership,ownership);assert.equal(row.verified_ownership,null);
  await c.query("select platform.review_ownership($1,gen_random_uuid(),$2,'SYNTHETIC-REG')",[id,ownership]);
  assert.equal((await c.query('select verified_ownership from platform.school_registrations where id=$1',[id])).rows[0].verified_ownership,ownership);
 }
 assert.equal(emails,2);
 console.log('PASS public and private registration, verification separation and invalid ownership rejection');
});
