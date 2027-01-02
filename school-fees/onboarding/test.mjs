import * as ghana from '../ghana.mjs';
import pg from 'pg';
import {readFileSync} from 'node:fs';
import {randomUUID as uuid,randomBytes,createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import * as gateway from '../momo.mjs';
const file=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const client=new pg.Client({database:'edusentia_fqa_000001',host:'/var/run/postgresql'});
await client.connect();
const q=s=>client.query(s),sql=async(parts,...v)=>(await client.query(parts.reduce((s,p,i)=>s+(i?'$'+i:'')+p,''),v)).rows;
const code='FQA-000001',name='Example Academy',databaseName='edusentia_fqa_000001',tenant=uuid(),wallet='0241112233';
const admin={role:'system_admin',tenantId:tenant,tenantCode:code,tenantName:name,databaseName,assuranceLevel:2,userId:uuid()};
const accountant={...admin,role:'accountant',userId:uuid()},platform={role:'platform_super_admin',assuranceLevel:2,userId:uuid()};
const env={FEE_ONBOARDING_SCHOOLS:code,PAYSTACK_SECRET_KEY:'synthetic',FEE_CREATE:'yes',FEE_PROVISION_KEY:'synthetic',FEE_MERCHANT_AUTHORIZATION:'fixture-only',
 FEE_VAULT_KEY:randomBytes(32).toString('base64'),FEE_INDEX_KEY:randomBytes(32).toString('base64')};
const dest={account_number:wallet,account_name:name,business_name:name,subaccount_code:'ACCT_fixture',active:true,is_verified:true,percentage_charge:0,account_type:'mobile_money',settlement_bank:'MTN'};
let posts=0,simulateTimeout=true;
async function provider(key,path,body){
 if(path.startsWith('bank?'))return [{code:'MTN',name:'MTN'}];
 if(path.startsWith('bank/resolve?'))return dest;
 if(path==='subaccount'){posts++;
  assert.equal(body.percentage_charge,0);
  assert.equal(body.business_name,name);
  assert.equal(body.account_number,wallet);
  assert.equal(body.settlement_bank,'MTN');
  if(!simulateTimeout)return dest;
  throw Error('ambiguous network result')}
 assert.equal(path,'subaccount/'+dest.subaccount_code);return dest;
}
globalThis.fixture={...ghana,...gateway,provider,db:()=>sql,tenantDb:()=>sql,tenantDatabaseName:()=>databaseName,
 tenantTx:(_,ctx,fn)=>Promise.all(fn(sql)),json:(data,status=200)=>Response.json(data,{status}),readJson:r=>r.json(),
 sha256Hex:v=>createHash('sha256').update(v).digest('hex')};
const source='const {resolveWallet,WalletError,check,school,provider,requireWallet,db,tenantDb,tenantTx,tenantDatabaseName,json,readJson,sha256Hex}=globalThis.fixture;\n'+file('beneficiary.mjs').replace(/^import .*$/gm,'');
const {onboarding,routesFor,provision,verifyMomo}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
try{
 await q(file('../../qa/school-fees/test.sql').split('\\ir ledger.sql')[0]);
 await q(file('../../qa/school-fees/school-contract.sql'));
 await q(`create function finance_session_capabilities() returns jsonb language sql as $$select '{"finance_read":true,"fee_config":true}'::jsonb$$;
 create schema platform;create table platform.tenant_control(tenant_id uuid,tenant_code text,school_name text,database_name text,status text,database_state text);`);
 await sql`insert into app.tenants values(${tenant},'active',${code})`;
 await sql`insert into platform.tenant_control values(${tenant},${code},${name},${databaseName},'active','isolated_ready')`;
 for(const u of [admin,accountant]){
  await sql`insert into profiles values(${u.userId},true,${u.role})`;
  await sql`insert into app.tenant_memberships values(${tenant},${u.userId},${u.role},'active')`;
 }
 await sql`select set_config('fees.expected_tenant',${tenant},true)`;
 await q(file('../install.sql'));await q(file('master.sql'));await q(file('ghana-control.sql').replace(/^begin;|^commit;/gm,''));await q(file('tenant.sql'));
 const call=async(ctx,b,expected=200)=>{
  const control=ctx.role==='platform_super_admin';
  const res=await onboarding(new Request('https://fixture.invalid',{method:'POST',body:JSON.stringify({...control?{tenant}:{},...b})}),env,ctx,control);
  assert.equal(res.status,expected,b.op+' by '+ctx.role);return res.json();
 };
 const lookup=(user,extra={})=>verifyMomo(new Request('https://fixture.invalid/api/payments/verify-momo',{
  method:'POST',headers:{'content-type':'application/json'},
  body:JSON.stringify({phone_number:wallet,provider:'mtn',...extra})
 }),env,user);
 assert.equal((await lookup(accountant)).status,409);
 assert.equal((await lookup({...admin,assuranceLevel:1})).status,409);
 assert.equal((await lookup(admin,{tenant:uuid()})).status,409);
 assert.deepEqual(await (await lookup(admin)).json(),{account_name:name,account_number:wallet,provider:'mtn'});
 const clean=await call(admin,{op:'status'});
 assert.equal(clean.ready,true);
 assert.deepEqual(clean.checks,{inactive:true,payments:true,settlements:true,exceptions:true});
 const status=async()=> (await call(admin,{op:'status'})).request;
 const document=Buffer.from('%PDF-1.4\n'+'x'.repeat(120)+'\n%%EOF').toString('base64');
 const body={op:'submit',mode:'create',provider:'mtn',account_name:name,wallet,document,confirm:true};
 await call({...admin,assuranceLevel:1},body,409);
 await call({...admin,role:'parent_guardian'},body,409);
 await call(admin,{...body,tenant:uuid()},409);
 await call(accountant,body,409);
 await call(admin,{...body,account_name:'Changed'},409);
 await call(admin,{...body,confirm:false},409);
 await call(admin,{...body,mode:'link'},409);
 await call(admin,{...body,destination:dest.subaccount_code},409);
 await call(admin,{...body,document:Buffer.alloc(524289).toString('base64')},409);
 await call(admin,body);
 const [stored]=await sql`select encrypted_holder,momo_provider,encrypted_wallet,settlement_bank from platform.fee_destinations`;
 assert.equal(stored.momo_provider,'mtn');assert.equal(stored.settlement_bank,'MTN');
 assert(!JSON.stringify(stored).includes(wallet)&&!JSON.stringify(stored).includes(name));
 const r=await status();
 assert(!JSON.stringify(r).includes(wallet));assert.equal(r.phase,'review');
 const detail={id:r.id,version:1,confirm:true};
 assert.equal((await call(accountant,{...detail,op:'proof'})).file,document);
 await call({...accountant,userId:admin.userId},{...detail,op:'review'},409);
 await call(accountant,{...detail,op:'review',confirmWallet:'0200000000'},409);
 await call(accountant,{...detail,op:'review',confirmWallet:wallet});
 await call(accountant,{...detail,op:'review'},409);
 const approval={...detail,version:2,op:'approve',reference:'fixture-only'};
 await call(platform,{...approval,tenant:uuid()},409);
 await call(platform,{...approval,reference:'wrong'},409);
 await sql`update profiles set active=false where id=${accountant.userId}`;
 await call(platform,approval,409);assert.equal(posts,0);
 await sql`update profiles set active=true where id=${accountant.userId}`;
 assert.equal(posts,0);
 await q('savepoint success_path');
 simulateTimeout=false;
 await call(platform,approval);
 assert.equal((await status()).phase,'ready');
 await call(platform,approval,409);
 assert.equal(posts,1);
 assert.equal((await sql`select count(*)::int n from school_momo.activation`)[0].n,0);
 await q('rollback to success_path');
 simulateTimeout=true;posts=0;
 await call(platform,approval,409);
 await call(platform,approval,409);
 assert.equal(posts,1);assert.equal((await status()).phase,'processing');
 const recover={...detail,version:3,op:'recover',destination:dest.subaccount_code};
 dest.account_name='Different holder';await call(platform,recover,409);dest.account_name=name;
 await call(platform,recover);assert.equal((await status()).phase,'ready');
 assert.equal((await sql`select count(*)::int n from school_momo.activation`)[0].n,0);
 const scoped=await routesFor(env,code);assert.equal(gateway.school(scoped,code).wallet,wallet);
 assert.throws(()=>gateway.school(scoped,'FQA-000002'));
 await sql`select set_config('qa.uid',${admin.userId},true),set_config('qa.role','system_admin',true)`;
 await sql`select school_momo.opt_in(${tenant},${dest.subaccount_code},true)`;
 const enabled=await call(admin,{op:'status'});
 assert.equal(enabled.ready,false);assert.equal(enabled.checks.inactive,false);
 await call(platform,{...detail,op:'suspend',version:5});
 assert.equal((await routesFor(env,code)).SCHOOL_MOMO_ENABLED,'no');
 assert.equal((await sql`select enabled from school_momo.activation`)[0].enabled,false);
 await q('savepoint blocked');await assert.rejects(sql`select school_momo.opt_in(${tenant},${dest.subaccount_code},true)`);await q('rollback to blocked');
 assert.equal((await sql`select count(*)::int n from platform.fee_destination_log`)[0].n,6);
 assert.equal(await provision({...env,FEE_PROVISION_KEY:undefined},{mode:'link',destination:dest.subaccount_code,approval_ref:'fixture-only'},wallet),dest.subaccount_code);
 assert.equal(await provision(env,{mode:'create',phase:'processing',settlement_bank:'MTN',school:name,approval_ref:'fixture-only'},wallet,async()=>dest),dest.subaccount_code);
 console.log('PASS school identity, MFA, independent review, encrypted evidence, one create attempt, recovery, manual linking, suspension and audit');
}finally{await q('rollback');await client.end()}
const browser=await chromium.launch();
try{
 for(const width of [320,390,768,1440]){
  const page=await browser.newPage({viewport:{width,height:900}});
  await page.setContent('<main></main>');
  await page.addScriptTag({content:file('settlement-setup.js')});
  for(const [role,phase] of [['system_admin',null],['accountant','review'],['platform_super_admin','platform'],['platform_super_admin','processing'],['platform_super_admin','verify'],['system_admin','ready']]){
   await page.evaluate(async({role,phase})=>{
    const host=document.querySelector('main');window.EDS_MASTER_CONFIG={apiBaseUrl:'https://fixture.invalid'};
    window.fetch=async()=>Response.json({name:'Example Academy',code:'FQA-000001',role,ready:true,automatic:true,request:phase?{phase,owner:true,last4:'1234',mode:'create'}:null});
    await window.schoolSettlementSetup(host);
   },{role,phase});
   assert(await page.getByText('Payment onboarding',{exact:true}).isVisible());
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   if(!phase){
    assert.equal(await page.locator('[name=mode]').inputValue(),'create');
    assert(await page.locator('[name=destination]').isHidden());
    await page.evaluate(()=>{window.fetch=async(url,init)=>{
     const {phone_number,provider}=JSON.parse(init.body);
     return Response.json({account_number:phone_number,provider,account_name:'Example Academy'});
    }});
    const number=page.locator('[name=wallet]'),network=page.locator('[name=provider]');
    for(const [prefix,id] of [['024','mtn'],['050','telecel'],['057','at']]){
     await number.fill(prefix+'1112233');assert.equal(await network.inputValue(),id);
    }
    await network.selectOption('telecel');await number.fill('0241112255');
    assert.equal(await network.inputValue(),'telecel');
    await page.getByText(/Registered holder · Example Academy/).waitFor({timeout:2500});
    await page.locator('[name=mode]').selectOption('link');assert(await page.locator('[name=destination]').isVisible())}
  }
  await page.clock.install();
  await page.evaluate(async()=>{
   window.checks={inactive:true,payments:true,settlements:false,exceptions:true};
   window.fetch=async()=>Response.json({name:'Example Academy',code:'FQA-000001',role:'system_admin',request:null,
      checks:window.checks,ready:Object.values(window.checks).every(Boolean),automatic:false});
   await window.schoolSettlementSetup(document.querySelector('main'));
  });
  assert.equal(await page.locator('.complete').count(),3);
  assert.equal(await page.locator('.blocked').count(),1);
  assert(await page.getByText('Off. No action needed.').isVisible());
  assert(await page.getByText('3 of 4 checks complete').isVisible());
  assert.equal(await page.locator('[name=wallet]').count(),0);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.screenshot({path:'../../qa/school-fees/checkout-readiness-'+width+'.png',fullPage:true});
  await page.evaluate(()=>{window.checks.inactive=false;window.checks.payments=false;window.checks.exceptions=false});
  await page.getByRole('button',{name:'Refresh status'}).click();
  await page.getByText('0 of 4 checks complete').waitFor({timeout:3000});
  await page.evaluate(()=>{for(const k in window.checks)window.checks[k]=true});
  await page.clock.fastForward(61000);
  await page.locator('[name=wallet]').waitFor({timeout:3000});
  await page.locator('[name=wallet]').fill('0241112233');
  await page.clock.fastForward(120000);
  assert.equal(await page.locator('[name=wallet]').inputValue(),'0241112233');
  console.log('PASS readiness, manual refresh, auto-unlock and draft preservation',width);
  await page.close();
 }
 console.log('PASS six onboarding states on four device widths');
}finally{await browser.close()}
