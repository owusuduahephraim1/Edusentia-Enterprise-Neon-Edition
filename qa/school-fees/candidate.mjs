// Run only after integration.mjs, with a fresh rollback-only synthetic schema.
import {stripTypeScriptTypes} from 'node:module';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {createHmac,createHash,randomUUID as uuid} from 'node:crypto';
import pg from 'pg';
import {chromium} from 'playwright';
import * as gateway from '../../school-fees/momo.mjs';
const path='../../school-fees/',file=p=>readFileSync(p,'utf8');
const db=new pg.Client({database:'edusentia_fqa_000001',host:'/var/run/postgresql'});
await db.connect();
try{
 const sql=async(strings,...values)=>(await db.query(strings.reduce((q,s,i)=>q+(i?'$'+i:'')+s,''),values)).rows;
 const tenant=uuid(),parent=uuid(),signer=uuid(),second=uuid(),a=uuid(),b=uuid(),c=uuid(),d=uuid();
 const route={code:'FQA-000001',id:tenant,name:'Fixture School',subaccount:'ACCT_school',wallet:'0551234987',current:true,approved:true};
 const env={SCHOOL_MOMO_ROUTES:JSON.stringify([route]),SCHOOL_MOMO_WEBHOOK_SECRET:'whsec_fixture'};
 assert.throws(()=>gateway.school({...env,SCHOOL_MOMO_ROUTES:JSON.stringify([route,{...route,id:uuid(),code:'FQA-000002',subaccount:'ACCT_other'}])},route.code));
 await assert.rejects(gateway.provider('fixture','transaction/initialize'));
 const dest={active:true,subaccount_code:route.subaccount,business_name:route.name,account_number:route.wallet,account_type:'mobile_money',settlement_bank:'MTN',is_verified:true,percentage_charge:0,id:44};
 for(const change of [{is_verified:false},{account_type:'bank'},{account_number:'0550000000'},{business_name:'Other'}])
  assert.throws(()=>gateway.requireWallet({...dest,...change},route));
 await db.query(file('test.sql').split('\\ir ledger.sql')[0]);
 await sql`insert into app.tenants values(${tenant},'active',${route.code})`;
 await sql`select set_config('fees.expected_tenant',${tenant},true)`;
 await db.query(`create function finance_session_capabilities() returns jsonb language sql as $$
 select jsonb_build_object('finance_read',true,'fee_adjust',current_app_role()='system_admin','fee_config',true) $$;
 create table manual_hold(student uuid primary key);
 create function finance_student_hold_status(s uuid) returns boolean language sql as $$
 select exists(select from manual_hold where student=s) or exists(select from finance_fee_account_balances where student_id=s and balance>0) $$;`);
 await db.query(file(path+'install.sql'));
 await sql`insert into students(id) values(${a}),(${b})`;
 await sql`insert into manual_hold values(${b})`;
 await sql`insert into guardian_links values(${a},${parent}),(${b},${parent}),(${a},${second})`;
 await sql`insert into finance_fee_accounts values(${c},${a},10),(${d},${b},5)`;
 const approve=async(destination,tester=null)=>sql`insert into school_momo.approvals(tenant,destination,wallet_digest,tester,school_signer,reviewer,school_evidence,provider_evidence,expires_at)
 values(${tenant},${destination},${createHash('sha256').update([tenant,destination,route.wallet].join('|')).digest('hex')},${tester},${signer},gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),case when ${!!tester} then clock_timestamp()+interval '1 hour' end)`;
 let tx;
 const fake=async(_,url,body)=>{
  if(url.startsWith('subaccount/'))return dest;
  if(url==='transaction/initialize'){
   assert.deepEqual(body.channels,['mobile_money']);assert.equal(body.subaccount,route.subaccount);
   tx={...body,domain:'live',id:501,status:'success',channel:'mobile_money',subaccount:{subaccount_code:body.subaccount}};
   return {reference:tx.reference,authorization_url:'https://checkout.paystack.com/fixture'};
  }
  if(url==='transaction/verify/'+tx.reference)return tx;
  if(url==='settlement?subaccount=ACCT_school&perPage=100')return Array.from({length:100},()=>({id:9}));
  if(url==='settlement?subaccount=ACCT_school&perPage=100&page=2')return [{id:22,status:'success',domain:'live',currency:'GHS',subaccount:44}];
  if(url==='settlement/22/transactions?perPage=100')return [tx];
  if(url==='refund/23')return {transaction:tx.id,id:23,domain:'live',currency:'GHS',amount:tx.amount,status:'processed'};
  throw Error('Unexpected provider operation');
 };
 const adapt=s=>stripTypeScriptTypes(s).replace(/import .* from ['"]\.\/(db|tenant-db|http)['"];/g,'');
 globalThis.fixture={...gateway,provider:fake,wallet:(k,s)=>gateway.wallet(k,s,fake),start:(...args)=>gateway.start(...args,fake),evidence:(...args)=>gateway.evidence(...args,fake),
  tenantDb:(_,name)=>{assert.equal(name,'edusentia_fqa_000001');return sql},tenantTx:(_,ctx,f)=>Promise.all(f(sql))};
 const source=adapt(file('../../worker/src/http.ts'))+'\nconst {tenantDb,tenantTx}=globalThis.fixture;\n'+adapt(file(path+'school-fees.ts')).replace(/import (\{[^}]+\}) from '.\/momo.mjs';/,'const $1=globalThis.fixture;');
 const {schoolFees,feeHook}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
 const ctx={tenantCode:route.code,tenantId:tenant,tenantName:route.name,databaseName:'edusentia_fqa_000001',userId:parent,role:'parent_guardian',email:'qa@example.invalid'};
 const admin={...ctx,role:'system_admin',userId:signer,assuranceLevel:2};
 const call=async(body,user=ctx)=>{
  await sql`select set_config('qa.uid',${user.userId},true),set_config('qa.role',${user.role},true)`;
  return schoolFees(new Request('https://example.invalid',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),env,user);
 };
 const enable={op:'activate',enabled:true,school:tenant,expected:route.subaccount};
 const list=async user=>(await call({op:'list'},user)).json();
 assert.equal((await list()).enabled,false);
 await approve(route.subaccount);
 assert.equal((await call(enable,admin)).status,409);
 env.SCHOOL_MOMO_ENABLED='yes';
 assert.equal((await call(enable,{...admin,assuranceLevel:1})).status,409);
 assert.equal((await call(enable,admin)).status,200);
 const altered={...route,wallet:'0550000000'};
 env.SCHOOL_MOMO_ROUTES=JSON.stringify([altered]);
 assert.equal((await list()).enabled,false);
 env.SCHOOL_MOMO_ROUTES=JSON.stringify([route]);
 const family=await list();
 assert(family.enabled&&!JSON.stringify(family).includes(route.wallet));
 const lines=[{student:a,account:c,pesewas:1000},{student:b,account:d,pesewas:500}];
 const pay={op:'start',lines};
 for(const body of [{...pay,subaccount:'ACCT_other'},{...pay,channel:'card'}])assert.equal((await call(body)).status,409);
 assert.equal((await call(pay,{...ctx,tenantId:uuid()})).status,409);
 const {ref}=await (await call(pay)).json();assert(ref);
 assert.equal((await list({...ctx,userId:second})).orders.length,0);
 const raw=JSON.stringify({event:'charge.success',data:{reference:ref}});
 const stamp=Math.floor(Date.now()/1000);
 const sig=createHmac('sha512',env.SCHOOL_MOMO_WEBHOOK_SECRET).update(stamp+'.'+raw).digest('hex');
 const deliver=body=>feeHook(new Request('https://example.invalid',{method:'POST',body,headers:{'Paystack-Signature':'t='+stamp+',v1=whk_fixture:'+sig}}),env);
 assert.equal((await deliver(raw+' ')).status,401);
 tx.channel='card';assert.equal((await deliver(raw)).status,503);tx.channel='mobile_money';
 for(let i=0;i<2;i++)assert.equal((await deliver(raw)).status,200);
 assert.equal((await list()).orders[0].receipts.length,2);
 assert.equal((await sql`select * from school_momo.notices`).length,2);
 const holds=async()=> (await sql`select finance_student_hold_status(${a}) auto,finance_student_hold_status(${b}) manual`)[0];
 assert.deepEqual(await holds(),{auto:false,manual:true});
 assert.equal((await call({op:'reconcile',ref,kind:'refund',id:'23'},{...admin,role:'accountant'})).status,409);
 assert.equal((await (await call({op:'list',before:ref})).json()).orders.length,0);
 const inspect=async(kind,id)=>(await call({op:'reconcile',ref,kind,id},admin)).json();
 assert.equal((await inspect('settlement','22')).state,'matched');
 for(let i=0;i<2;i++)assert.equal((await inspect('refund','23')).state,'applied');
 assert.deepEqual(await holds(),{auto:true,manual:true});
 const staff=await list(admin);
 const browser=await chromium.launch({args:['--no-sandbox']});
 try{
 for(const width of [390,1440]){
  const page=await browser.newPage({viewport:{width,height:940}});
  await page.setContent('<style>body{margin:16px;background:#f3f7fc}</style><main></main>');
  await page.addStyleTag({path:path+'checkout.css'});await page.addScriptTag({path:path+'checkout.js'});
  for(const data of [family,staff]){
   await page.evaluate(async({data,a,b,c,d})=>{
    window.EDS_MASTER_CONFIG={apiBaseUrl:'https://example.invalid'};window.fetch=async()=>Response.json(data);
    const host=document.querySelector('main');host.replaceChildren();
    await mountSchoolFees(host,[[a,c,10],[b,d,5]].map(([id,account,balance],i)=>({id,full_name:'Learner '+(i+1),statement:{accounts:[{id:account,balance,academic_year_name:'2026/2027',term_name:'Term 1'}]}})));
   },{data,a,b,c,d});
   if(!data.staff){
    await page.getByText('Pay full balances').click();await page.locator('form button[type=submit]').click();
    await page.getByText('Total GHS 15.00').waitFor();
   }else{
    await page.getByLabel('Payment status').selectOption('refund');
    assert.equal(await page.locator('.payment').count(),1);
   }
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await page.screenshot({path:'checkout-candidate-'+width+'-'+data.staff+'.png',fullPage:true});
  }
  await page.close();
 }
 }finally{await browser.close()}
 const pending=await (await call(pay)).json();assert(pending.ref);
 await approve('ACCT_new',parent);
 assert.equal((await list()).enabled,false);
 assert.equal((await sql`select school_momo.finalize(${pending.ref},${tenant},${route.subaccount},1500,'502','mobile_money') state`)[0].state,'review');
 assert.equal((await sql`select sum(balance) as due from finance_fee_account_balances`)[0].due*1,15);
 console.log('PASS staged checkout, school isolation, duplicate webhook, settlement, refund, hold policy fixture, wallet rotation and responsive views');
}finally{await db.query('rollback');await db.end()}
