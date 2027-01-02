import * as ghana from '../../school-fees/ghana.mjs';
// Run only after integration.mjs, with a fresh rollback-only synthetic schema.
import {stripTypeScriptTypes} from 'node:module';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {createHmac,createHash,randomUUID as uuid} from 'node:crypto';
import pg from 'pg';
import {chromium} from 'playwright';
import * as gateway from '../../school-fees/momo.mjs';
const path='../../school-fees/',file=p=>readFileSync(p,'utf8');
const built=execFileSync(process.execPath,['school-fees/build.mjs'],{cwd:'../..',encoding:'utf8'}).trim()+'/frontend/';
const db=new pg.Client({database:'edusentia_fqa_000001',host:'/var/run/postgresql'});
await db.connect();
try{
 const sql=async(strings,...values)=>(await db.query(strings.reduce((q,s,i)=>q+(i?'$'+i:'')+s,''),values)).rows;
 const tenant=uuid(),parent=uuid(),signer=uuid(),reviewer=uuid(),second=uuid(),a=uuid(),b=uuid(),c=uuid(),d=uuid();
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

 `);
 await db.query(file('school-contract.sql'));
 await sql`insert into app.tenant_memberships values(${tenant},${parent},'parent_guardian','active'),(${tenant},${second},'parent_guardian','active'),(${tenant},${signer},'system_admin','active'),(${tenant},${reviewer},'accountant','active'),(gen_random_uuid(),${a},'accountant','active')`;
 await sql`insert into profiles values(${signer},true,'system_admin'),(${reviewer},true,'accountant'),(${parent},true,'parent_guardian'),(${second},true,'parent_guardian'),(${a},true,'accountant')`;

 await sql`insert into students(id) values(${a}),(${b})`;
 await sql`insert into finance_hold_overrides(student_id,mode,reason) values(${b},'force_lock','Fixture')`;
 await sql`insert into guardian_links values(${a},${parent}),(${b},${parent}),(${a},${second})`;
 await sql`update guardian_links set can_receive_notifications=false where auth_user_id=${second}`;
 await sql`insert into finance_fee_accounts(id,student_id,term_fee_amount) values(${c},${a},10),(${d},${b},5)`;
 // Exercise generated Worker dispatch on an existing school before the optional install.
 const registrySource=stripTypeScriptTypes(file(built+'../worker/src/certified-rpc-registry.ts'))
   .replace(/import .* from "\.\/db";/,'const tenantTx=globalThis.fixtureRegistryTx;');
 globalThis.fixtureRegistryTx=(_,ctx,build)=>Promise.all(build({query:async(q,v)=>(await db.query(q,v)).rows}));
 const registry=await import('data:text/javascript;base64,'+Buffer.from(registrySource).toString('base64'));
 const dispatch=()=>registry.invokeRegistryCertifiedRpc(null,{tenantId:tenant},'finance_student_statement',{target_student_id:a});
 await sql`select set_config('qa.uid',${parent},true),set_config('qa.role','parent_guardian',true)`;
 assert.equal((await dispatch()).outstanding,10);
 const install=file(path+'install.sql');
 async function rejectInstall(setup,match){
   await db.query('savepoint rejected_install');
   await db.query(setup);
   await assert.rejects(db.query(install),match);
   await db.query('rollback to savepoint rejected_install; release savepoint rejected_install');
   assert.equal((await sql`select to_regnamespace('school_momo') is null as clean`)[0].clean,true);
 }
 await rejectInstall("select set_config('fees.expected_tenant',gen_random_uuid()::text,true)",/Wrong school/);
 await rejectInstall("alter table public.guardian_links rename column auth_user_id to unavailable",/auth_user_id/);
 await rejectInstall("alter default privileges grant insert on tables to edusentia_worker_runtime",/Unsafe school payment installation/);
 // Mirror the protected deployment login, which has ledger rights but no database CREATE.
 await db.query(`savepoint split_owner;
   create role edusentia_runtime;
   grant edusentia_runtime to current_user;
   grant usage on schema app,auth,public to edusentia_runtime;
   grant select,insert,update on all tables in schema app,public to edusentia_runtime;
   select set_config('fees.expected_database',current_database(),true);
   set local role edusentia_runtime`);
 await rejectInstall('select 1',/Database owner must provision/);
 await db.query('reset role');
 await db.query(file(path+'provision-namespace.sql'));
 assert.equal((await dispatch()).outstanding,10);
 await db.query('savepoint incomplete; create table school_momo.partial_install(id int)');
 await assert.rejects(dispatch(),e=>e.code==='42883');
 await db.query('rollback to savepoint incomplete; release savepoint incomplete');
 console.log('PASS empty owner namespace preserves statements and partial installation fails closed');
 await db.query('set local role edusentia_runtime');
 assert.equal((await sql`select has_database_privilege(current_database(),'CREATE') as allowed`)[0].allowed,false);
 await db.query('savepoint occupied; create table school_momo.unexpected(id int)');
 await assert.rejects(db.query(install),/Existing school payment schema requires review/);
 await db.query('rollback to savepoint occupied; release savepoint occupied');
 await db.query(install);
 assert.equal((await sql`select count(*)::int as n from school_momo.activation`)[0].n,0);
 await db.query('rollback to savepoint split_owner; release savepoint split_owner');
 console.log('PASS owner namespace, restricted ledger installer and occupied namespace rejection');
 await db.query('savepoint dry_run');
 await db.query(install);
 assert.equal((await sql`select count(*)::int as n from school_momo.activation`)[0].n,0);
 await db.query('rollback to savepoint dry_run; release savepoint dry_run');
 assert.equal((await sql`select to_regnamespace('school_momo') is null as clean`)[0].clean,true);
 assert.equal((await dispatch()).outstanding,10);
 await db.query(install);
 await db.query(file(path+'ghana-tenant.sql').replace(/^begin;|^commit;/gm,''));
 await db.query('savepoint duplicate_install');
 await assert.rejects(db.query(install),/Existing school payment schema/);
 await db.query('rollback to savepoint duplicate_install; release savepoint duplicate_install');
 console.log('PASS wrong school, schema drift, inherited write grants, disabled install, rollback and duplicate installation');
 assert.equal((await dispatch()).outstanding,10);
 console.log('PASS generated fee statement route before and after optional school installation');
 const approve=async(destination,tester=null,wallet=route.wallet,holder=null)=>sql`insert into school_momo.approvals(tenant,destination,wallet_digest,personal_pilot,tester,school_signer,reviewer,school_evidence,provider_evidence,expires_at)
 values(${tenant},${destination},${createHash('sha256').update(holder?JSON.stringify(['pilot-v1',tenant,route.code,route.name,destination,wallet,holder]):[tenant,destination,wallet].join('|')).digest('hex')},${!!holder},${tester},${signer},${reviewer},gen_random_uuid(),gen_random_uuid(),case when ${!!tester} then clock_timestamp()+interval '1 hour' end)`;
 let tx;
 const fake=async(_,url,body)=>{
  if(url.startsWith('subaccount/'))return dest;
  if(url==='transaction/initialize'){
   assert.deepEqual(body.channels,['mobile_money']);assert.equal(body.subaccount,route.subaccount);
   assert.equal(body.bearer,'account');
   tx={...body,fees:Math.round(body.amount*0.0195),split:{shares:{subaccount:body.amount-body.transaction_charge}},domain:'live',id:501,status:'success',channel:'mobile_money',subaccount:{subaccount_code:body.subaccount}};
   return {reference:tx.reference,authorization_url:'https://checkout.paystack.com/fixture'};
  }
  if(url==='transaction/verify/'+tx.reference)return tx;
  if(url==='settlement?subaccount='+dest.id+'&perPage=100')return Array.from({length:100},()=>({id:9}));
  if(url==='settlement?subaccount='+dest.id+'&perPage=100&page=2')return [{id:route.pilotHolder?33:22,status:'success',domain:'live',currency:'GHS',subaccount:44}];
  if(url==='settlement/'+(route.pilotHolder?33:22)+'/transactions?perPage=100')return [tx];
  if(url==='refund/24'||url==='refund/25')return {transaction:tx.id,id:Number(url.slice(7)),domain:'live',currency:'GHS',amount:url==='refund/24'?325:675,status:'processed'};
  if(url==='refund/23')return {transaction:tx.id,id:23,domain:'live',currency:'GHS',amount:tx.amount,status:'processed'};
  throw Error('Unexpected provider operation');
 };
 const adapt=s=>stripTypeScriptTypes(s).replace(/import .* from ['"]\.\/(db|tenant-db|http)['"];/g,'');
 globalThis.fixture={...ghana,...gateway,provider:fake,wallet:(k,s)=>gateway.wallet(k,s,fake),evidence:(...args)=>gateway.evidence(...args,fake),
  tenantDb:(_,name)=>{assert.equal(name,'edusentia_fqa_000001');return sql},tenantTx:(_,ctx,f)=>Promise.all(f(sql))};
 const source=adapt(file('../../worker/src/http.ts'))+'\nconst {tenantDb,tenantTx}=globalThis.fixture;\n'+adapt(file(path+'school-fees.ts')).replace("import {quote,verifyTotal} from './ghana.mjs';","const {quote,verifyTotal}=globalThis.fixture;").replace(/import (\{[^}]+\}) from '.\/momo.mjs';/,'const $1=globalThis.fixture;');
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
 const pricing=await (await call({op:'quote',lines})).json();
 assert.deepEqual(pricing,{school:1500,total:1581,service:81,flat:50,rate:195});
 const pay={op:'start',lines,expectedTotal:pricing.total};
 assert.equal((await call({...pay,expectedTotal:1500})).status,409);
 assert.equal((await call({op:'start',lines})).status,409);
 for(const body of [{...pay,subaccount:'ACCT_other'},{...pay,channel:'card'}])assert.equal((await call(body)).status,409);
 assert.equal((await call(pay,{...ctx,tenantId:uuid()})).status,409);
 // A cash posting can change the remaining balance while a MoMo prompt is open.
 await db.query('savepoint cash_overlap');
 const concurrent=await (await call(pay)).json();
 assert(concurrent.ref);
 await sql`with payment as (
   insert into finance_fee_transactions(student_id,entry_type,credit_amount,payment_method,transaction_date,receipt_no)
   values(${a},'payment',2,'cash',current_date,'CASH-FIXTURE') returning id
 ) insert into finance_fee_allocations(transaction_id,account_id,amount) select id,${c},2 from payment`;
 for(let i=0;i<2;i++)assert.equal((await (await call({op:'check',ref:concurrent.ref})).json()).state,'review');
 assert.equal((await dispatch()).outstanding,8);
 assert.equal((await sql`select count(*)::int as n from finance_fee_transactions`)[0].n,1);
 assert.equal((await list()).orders[0].receipts.length,0);
 await db.query('rollback to savepoint cash_overlap; release savepoint cash_overlap');
 console.log('PASS overlapping cash posting preserves the receipt and sends unmatched online payment to review');
 const {ref}=await (await call(pay)).json();assert(ref);
 assert.equal((await list({...ctx,userId:second})).orders.length,0);
 await db.query("create or replace function auth.uid() returns uuid language sql as $$select nullif(current_setting('qa.uid',true),'')::uuid$$");
 await sql`select set_config('qa.uid','',true),set_config('app.tenant_id','',true)`;
 const raw=JSON.stringify({event:'charge.success',data:{reference:ref}});
 const stamp=Math.floor(Date.now()/1000);
 const sig=createHmac('sha512',env.SCHOOL_MOMO_WEBHOOK_SECRET).update(stamp+'.'+raw).digest('hex');
 const deliver=body=>feeHook(new Request('https://example.invalid',{method:'POST',body,headers:{'Paystack-Signature':'t='+stamp+',v1=whk_fixture:'+sig}}),env);
 assert.equal((await deliver(raw+' ')).status,401);
 tx.channel='card';assert.equal((await deliver(raw)).status,503);tx.channel='mobile_money';
 for(let i=0;i<2;i++)assert.equal((await deliver(raw)).status,200);
 assert.equal((await list()).orders[0].receipts.length,2);
 assert.equal((await sql`select * from school_momo.notices`).length,2);
 assert.equal((await sql`select * from family_alerts where recipient=${parent} and tenant_id=${tenant}`).length,2);
 assert.equal((await sql`select * from family_alerts`).length,2);
 assert.deepEqual(await sql`select recipient_id from notifications`,[{recipient_id:reviewer}]);
 const statement=async()=> (await sql`select finance_student_statement(${a}) as st`)[0].st;
 const paid=await statement();
 assert.equal(paid.outstanding,0);assert.equal(paid.accounts[0].paid,10);
 assert.match(paid.payments[0].receipt_no,/^FQA-RCP-\d{4}-\d{6}$/);
 const holds=async()=> (await sql`select (finance_student_hold_status(${a})->>'locked')::boolean auto,(finance_student_hold_status(${b})->>'locked')::boolean manual`)[0];
 assert.deepEqual(await holds(),{auto:false,manual:true});
 assert.equal((await call({op:'reconcile',ref,kind:'refund',id:'23'},{...admin,role:'accountant'})).status,409);
 assert.equal((await (await call({op:'list',before:ref})).json()).orders.length,0);
 // Test the cron path against the same isolated ledger, without a real provider.
 await db.query(file(path+'settlements/install.sql'));
 const {sweep,discover}=await import('../../school-fees/settlements/automatic.mjs');
 const [posted]=await sql`select * from school_momo.orders where ref=${ref}`;
 const simulation=(status,change={},entry={})=>async(_,url)=>{
  if(url.startsWith('settlement?'))return [{id:22,domain:'live',currency:'GHS',subaccount:44,status,...change}];
  if(url==='settlement/22/transactions?perPage=100')return [{...tx,...entry}];
  return fake(_,url);
 };
 assert.equal((await discover(simulation('pending'),route,posted)).status,'waiting');
 assert.equal((await discover(simulation('failed'),route,posted)).status,'failed');
 for(const [batch,entry] of [[{domain:'test'},{}],[{subaccount:99},{}],[{}, {amount:999999}],[{},{id:2}],[{},{reference:'different'}]]){
  await assert.rejects(discover(simulation('success',batch,entry),route,posted));
 }
 await db.query('savepoint checks');
 await sweep(env,sql,route,async()=>false,()=>{throw Error('No lookup allowed')});
 assert.equal((await sql`select state from school_momo.settlement_checks`)[0].state,'review');
 assert.equal((await sql`select * from school_momo.cases`).length,0);
 await db.query('rollback to savepoint checks;release savepoint checks');
 for(let n=0;n<2;n++)await sweep(env,sql,route,async()=>true,simulation('success'));
 assert.equal((await sql`select * from school_momo.cases where kind='settlement' and status='matched'`).length,1);
 const notices=await sql`select recipient_id from notifications where title='Settlement confirmed'`;
 assert.deepEqual(notices.map(n=>n.recipient_id).sort(),[signer,reviewer].sort());
 assert.equal((await statement()).outstanding,0);
 console.log('PASS automated settlement evidence, cross-school denial, duplicate protection and both staff alerts');
 const inspect=async(kind,id)=>(await call({op:'reconcile',ref,kind,id},admin)).json();
 assert.equal((await inspect('settlement','22')).state,'matched');
 for(let i=0;i<2;i++)assert.equal((await inspect('refund','23')).state,'applied');
 assert.deepEqual(await holds(),{auto:true,manual:true});
 await list();
 const reversed=await statement();
 assert.equal(reversed.accounts[0].paid,0);assert.equal(reversed.payments[0].reversed,true);
 const full=(await list()).orders[0];
 assert.deepEqual([Number(full.refunded),Number(full.net_pesewas)],[1500,0]);
 const siblingReport=(await sql`select school_momo.net_report(${tenant},${JSON.stringify({
   statements:[{account_id:d,paid:0,balance:5,status:'partial_paid'}],
   metrics:{collected:0,expected:10,partial_paid:1,unpaid:0}
 })}::jsonb) as result`)[0].result;
 assert.deepEqual(siblingReport.metrics,{expected:5,collected:0,partial_paid:0,unpaid:1});
 assert.equal(siblingReport.statements[0].paid,0);
 // Existing orders have no gross snapshot and must retain historical partial refunds.
 const single={ref:'SFEE-'+route.code+'-'+uuid().replaceAll('-','')};
 await list();
 await sql`select school_momo.reserve(${tenant},${route.subaccount},${single.ref},${JSON.stringify([lines[0]])}::jsonb)`;
 tx={...tx,reference:single.ref,amount:1000,split:undefined,fees:20};
 assert(single.ref);
 tx.id=503;
 assert.equal((await sql`select school_momo.finalize(${single.ref},${tenant},${route.subaccount},1000,'503','mobile_money') state`)[0].state,'posted');
 const refund=async id=>(await (await call({op:'reconcile',ref:single.ref,kind:'refund',id},admin)).json()).state;
 const net=async()=>{const o=(await list()).orders.find(o=>o.ref===single.ref);return [Number(o.amount),Number(o.refunded),Number(o.net_pesewas)]};
 await sql`select school_momo.observe(${single.ref},${tenant},${route.subaccount},'503','refund','24','pending',325)`;
 assert.deepEqual(await net(),[1000,0,1000]);
 for(let i=0;i<2;i++)assert.equal(await refund('24'),'applied');
 assert.deepEqual(await net(),[1000,325,675]);
 assert.equal((await statement()).outstanding,3.25);
 assert.equal((await list({...ctx,userId:second})).orders.length,0);
 const projected=async()=> (await sql`select school_momo.net_report(${tenant},jsonb_build_object('children',jsonb_build_array(
   jsonb_build_object('id',${a}::uuid,'statement',finance_student_statement(${a}))))) as st`)[0].st.children[0].statement;
 const netStatement=await projected();
 assert.equal(netStatement.accounts[0].paid,6.75);
 assert.equal((await dispatch()).accounts[0].paid,6.75);
 const awaitedStatement=await statement();
 await db.query('savepoint runtime_report');
 // Only grant SET in this disposable transaction. The synthetic role was
 // created by this fixture and the savepoint rolls back the membership.
 await db.query('grant edusentia_worker_runtime to current_user with set true');
 await db.query('set local role edusentia_worker_runtime');
 assert.equal((await sql`select current_user as role`)[0].role,'edusentia_worker_runtime');
 assert.equal((await sql`select school_momo.net_report(${tenant},${JSON.stringify(awaitedStatement)}::jsonb) as st`)[0].st.accounts[0].paid,6.75);
 await db.query('rollback to savepoint runtime_report; release savepoint runtime_report');
 console.log('PASS refund projection through Worker dispatch and restricted runtime role');
 const netPayment=netStatement.payments.find(p=>p.reference===single.ref);
 assert.equal(netPayment.amount,6.75);
 assert.equal(netPayment.gross_amount,10);
 assert.equal(netPayment.refunded,3.25);
 const consoleData={statements:[{account_id:c,paid:10,balance:3.25,status:'partial_paid'}],
   metrics:{collected:10,expected:23.25,partial_paid:1,unpaid:0}};
 const accountReport=async t=>(await sql`select school_momo.net_report(${t},${JSON.stringify(consoleData)}::jsonb) report`)[0].report;
 assert.deepEqual((await accountReport(tenant)).metrics,{expected:10,collected:6.75,partial_paid:1,unpaid:0});
 assert.deepEqual(await accountReport(uuid()),consoleData);
 const partial=await list();
 const staff=await list(admin);
 assert.equal(await refund('25'),'applied');
 assert.deepEqual(await net(),[1000,1000,0]);
 const cumulative=await projected();
 assert.equal(cumulative.accounts[0].paid,0);
 assert.equal(cumulative.accounts[0].status,'unpaid');
 assert(cumulative.payments.every(p=>p.reversed));
 assert.equal((await accountReport(tenant)).metrics.unpaid,1);
 assert.equal((await statement()).outstanding,10);
 console.log('PASS pending, repeated, partial and cumulative refunds in payer and finance history');
 const browser=await chromium.launch({args:['--no-sandbox']});
 try{
 for(const width of [390,1440]){
  const page=await browser.newPage({viewport:{width,height:940}});
  await page.setContent('<style>body{margin:16px;background:#f3f7fc}</style><main></main>');
  await page.addStyleTag({path:path+'checkout.css'});await page.addScriptTag({path:path+'checkout.js'});
  for(const data of [partial,staff]){
   await page.evaluate(async({data,a,b,c,d})=>{
    window.EDS_MASTER_CONFIG={apiBaseUrl:'https://example.invalid'};window.fetch=async(_,init)=>Response.json(JSON.parse(init.body).op==='quote'?{school:1500,service:81,total:1581}:data);
    const host=document.querySelector('main');host.replaceChildren();
    await mountSchoolFees(host,[[a,c,10],[b,d,5]].map(([id,account,balance],i)=>({id,full_name:'Learner '+(i+1),statement:{accounts:[{id:account,balance,academic_year_name:'2026/2027',term_name:'Term 1'}]}})));
   },{data,a,b,c,d});
   if(!data.staff){
    await page.getByText('Pay full balances').click();await page.locator('form button[type=submit]').click();
    await page.getByText('Total to Pay · GHS 15.81').waitFor();
   }else{
    await page.getByLabel('Payment status').selectOption('refund');
    assert.equal(await page.locator('.payment').count(),2);
   }
   assert(await page.getByText('Net paid · GHS 6.75',{exact:true}).isVisible());
   assert(await page.getByText('Net paid · GHS 0.00',{exact:true}).isVisible());
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await page.screenshot({path:'checkout-candidate-'+width+'-'+data.staff+'.png',fullPage:true});
  }
  // A missing callback must never manufacture a successful payment.
  for(const [before,after] of [['expired','review'],['pending','failed']]){
    await page.evaluate(async({before,after})=>{
      const host=document.querySelector('main');host.replaceChildren();
      window.fetch=async(url,request)=>{
        const body=JSON.parse(request.body);
        if(body.op==='list')return Response.json({school:'Fixture',code:'FQA-000001',enabled:false,orders:[{
          ref:'late-reference',created:new Date().toISOString(),state:before,amount:100,receipts:[]}]});
        if(body.op!=='check'||body.ref!=='late-reference')throw Error('Unexpected operation');
        return Response.json({state:after});
      };
      await mountSchoolFees(host);
    },{before,after});
    await page.getByRole('button',{name:'Check payment',exact:true}).click({timeout:4000});
    await page.locator('.payment .state.'+after).waitFor({timeout:4000});
    assert.equal(await page.locator('.payment .posted').count(),0);
  }
  console.log('PASS expired and failed checkout recovery at',width);
  await verifyReceipt(page,width,a,paid,reversed,netStatement,cumulative);
  await page.close();
 }
 }finally{await browser.close()}
 const pending=await (await call(pay)).json();assert(pending.ref);
 const holder='Fixture Wallet Holder';
 await db.query('savepoint bad_approval');
 await assert.rejects(approve('ACCT_new',null,'0550000001',holder),e=>e.code==='23514');
 await db.query('rollback to savepoint bad_approval; release savepoint bad_approval');
 await db.query('savepoint wrong_team');
 await sql`update profiles set active=false where id=${reviewer}`;
 await assert.rejects(approve('ACCT_new',parent,'0550000001',holder),e=>e.code==='42501');
 await db.query('rollback to savepoint wrong_team; release savepoint wrong_team');
 await approve('ACCT_new',parent,'0550000001',holder);
 assert.equal((await list()).enabled,false);
 assert.equal((await sql`select school_momo.finalize(${pending.ref},${tenant},${route.subaccount},1500,'502','mobile_money') state`)[0].state,'review');
 assert.equal((await sql`select sum(balance) as due from finance_fee_account_balances`)[0].due*1,15);
 // Rehearse one temporary pilot, retaining the original route for reconciliation.
 const old={...route,current:false};
 Object.assign(route,{subaccount:'ACCT_new',wallet:'0550000001',pilotHolder:holder});
 Object.assign(dest,{subaccount_code:route.subaccount,account_number:route.wallet});
 env.SCHOOL_MOMO_ROUTES=JSON.stringify([old,route]);
 const activatePilot={...enable,expected:route.subaccount};
 // A school label alone cannot stand in for a personal beneficiary.
 assert.equal((await call(activatePilot,admin)).status,409);
 const accountant={...admin,role:'accountant',userId:reviewer};
 const reviewScreen=await list(accountant);
 const reviewData=reviewScreen.review;
 assert.equal(reviewData.reviewed,false);
 assert.equal((await list()).review,undefined);
 const confirmPilot={op:'reviewPilot',revision:reviewData.revision};
 assert.equal((await call(confirmPilot,accountant)).status,409);
 Object.assign(dest,{business_name:holder,account_name:holder});
 assert.equal((await call(activatePilot,admin)).status,409);
 for(const other of [ctx,admin,{...accountant,userId:a},{...accountant,assuranceLevel:1}]){
   assert.equal((await call(confirmPilot,other)).status,409);
 }
 assert.equal((await call({...confirmPilot,revision:'0'},accountant)).status,409);
 assert.equal((await call(confirmPilot,accountant)).status,200);
 assert.equal((await list(accountant)).review.reviewed,true);
 assert.equal((await list()).enabled,false);
 await list(admin);
 await db.query('savepoint inactive_team');
 await sql`update profiles set active=false where id=${reviewer}`;
 await assert.rejects(sql`select school_momo.opt_in(${tenant},${route.subaccount},true)`,e=>e.code==='42501');
 await db.query('rollback to savepoint inactive_team; release savepoint inactive_team');
 console.log('PASS separate accountant review, MFA, wrong reviewer, inactive profile and stale revision');
 assert.throws(()=>gateway.requireWallet({...dest,account_name:'Wrong Holder'},route));
 assert.throws(()=>gateway.requireWallet({...dest,is_verified:false},route));
 assert.throws(()=>gateway.requireWallet(dest,{...route,pilotHolder:undefined}));
 for(const pilotHolder of ['Wrong Holder',undefined]){
   env.SCHOOL_MOMO_ROUTES=JSON.stringify([old,{...route,pilotHolder}]);
   assert.equal((await call(activatePilot,admin)).status,409);
 }
 env.SCHOOL_MOMO_ROUTES=JSON.stringify([old,route]);
 await db.query('savepoint expired');
 await db.query("update school_momo.approvals set approved_at=now()-interval '2 hours',expires_at=now()-interval '1 hour' where personal_pilot");
 assert.equal((await call(activatePilot,admin)).status,409);
 await db.query('rollback to savepoint expired; release savepoint expired');
 assert.equal((await call(activatePilot,{...admin,assuranceLevel:1})).status,409);
 assert.equal((await call(activatePilot,admin)).status,200);
 const one=pesewas=>({op:'start',expectedTotal:ghana.quote(pesewas).total,lines:[{student:a,account:c,pesewas}]});
 const pilotData=await list();
 assert.equal(pilotData.pilot.available,true);
 assert.equal(pilotData.school,route.name);
 assert.equal(pilotData.pilot.holder,holder);
 assert(!JSON.stringify(pilotData).includes(route.wallet));
 assert(!JSON.stringify(await list({...ctx,userId:second})).includes(holder));
 const pilotBrowser=await chromium.launch({args:['--no-sandbox']});
 try{
   for(const width of [390,1440]){
     const page=await pilotBrowser.newPage({viewport:{width,height:900}});
     page.setDefaultTimeout(4000);
     await page.setContent('<main></main>');
     await page.addStyleTag({path:built+'checkout.css'});
     await page.addScriptTag({path:built+'checkout.js'});
     await page.evaluate(async data=>{
       window.EDS_MASTER_CONFIG={apiBaseUrl:'https://example.invalid'};
       window.fetch=async(_,init)=>{
         const request=JSON.parse(init.body);
         if(request.op==='list')return Response.json(data);
         window.reviewRequest=request;
         return new Response(null,{status:409});
       };
       await mountSchoolFees(document.querySelector('main'));
     },reviewScreen);
     const reviewText=await page.locator('main').innerText();
     assert(reviewText.includes(holder)&&reviewText.includes(route.wallet.slice(-4))&&!reviewText.includes(route.wallet));
     await page.getByRole('button',{name:'Confirm independent review'}).click();
     assert.deepEqual(await page.evaluate(()=>window.reviewRequest),confirmPilot);
     await page.getByText('Review could not be confirmed.',{exact:false}).waitFor();
     assert(await page.getByRole('button',{name:'Confirm independent review'}).isDisabled());
     // The saved switch and effective eligibility are separate server facts.
     for(const [enabled,switchedOn,pilot,expected,action] of [
      [false,true,{available:false,expires:new Date(Date.now()+60000)},'Pilot unavailable','Turn off saved activation'],
      [false,true,{available:false,expires:new Date(0)},'Pilot expired','Turn off saved activation'],
      [true,true,{available:true,expires:new Date(Date.now()+60000)},'Pilot active','Disable MoMo payments'],
      [false,false,null,'Collections off','Enable MoMo payments'],
      [false,true,null,'Collections paused','Turn off saved activation'],
      [true,true,null,'Collections enabled','Disable MoMo payments']
     ]){
      await page.evaluate(async data=>{
       const host=document.querySelector('main');host.replaceChildren();
       window.fetch=async()=>Response.json(data);
       await mountSchoolFees(host);
      },{staff:true,orders:[],enabled,pilot,school:'Fixture',code:'FQA-000001',
        approval:{eligible:enabled||!switchedOn,switchedOn,merchant:{network:'MTN',masked:'•••• 0001',verified:true}}});
      assert.equal(await page.locator('.wallet-settings h3 span').textContent(),expected);
      assert(await page.getByRole('button',{name:action,exact:true}).isEnabled());
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
     }
     console.log('PASS effective collection status across pilot and institutional routes at '+width);
     console.log('PASS masked accountant review, revision binding and rejected confirmation at '+width);
     await page.evaluate(()=>document.querySelector('main').replaceChildren());
     await page.evaluate(async({pilotData,a,c})=>{
       window.EDS_MASTER_CONFIG={apiBaseUrl:'https://example.invalid'};
       window.fetch=async(_,init)=>Response.json(JSON.parse(init.body).op==='quote'?{school:100,service:53,total:153}:pilotData);
       await mountSchoolFees(document.querySelector('main'),[{id:a,full_name:'Fixture Learner',statement:{accounts:[{id:c,balance:10,academic_year_name:'2026/2027',term_name:'Term 1'}]}}]);
     },{pilotData,a,c});
     await page.locator('form input[type=number]').fill('1');
     await page.locator('form button[type=submit]').click();
     const review=await page.locator('section.review').innerText();
     assert(review.includes(route.name)&&review.includes(holder)&&review.includes('GHS 1.00'));
     assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
     await page.close();
   }
 }finally{await pilotBrowser.close()}
 assert.equal((await call(one(100),{...ctx,userId:second})).status,409);
 // Rejected SQL operations require savepoints inside this rollback-only fixture.
 for(const amount of [99,501]){
   await db.query('savepoint rejected');
   assert.equal((await call(one(amount))).status,409);
   await db.query('rollback to savepoint rejected; release savepoint rejected');
 }
 const trial=await (await call(one(100))).json();
 assert(trial.ref);
 assert.equal(tx.amount,153);assert.equal(tx.transaction_charge,53);
 assert.equal(tx.currency,'GHS');
 assert.equal(tx.subaccount.subaccount_code,route.subaccount);
 assert.deepEqual(tx.channels,['mobile_money']);
 assert.equal((await list()).enabled,false);
 assert.equal((await call(one(100))).status,409);
 tx.id=504;
 env.SCHOOL_MOMO_ROUTES=JSON.stringify([old,{...route,pilotHolder:'Wrong Holder'}]);
 assert.equal((await call({op:'check',ref:trial.ref})).status,409);
 assert.equal((await statement()).outstanding,10);
 env.SCHOOL_MOMO_ROUTES=JSON.stringify([old,route]);
 for(let attempt=0;attempt<2;attempt++){
   const result=await (await call({op:'check',ref:trial.ref})).json();
   assert.equal(result.state,'posted');
 }
 assert.equal((await statement()).outstanding,9);
 const settlement={op:'reconcile',kind:'settlement',ref:trial.ref,id:'33'};
 dest.account_name='Changed Holder';
 assert.equal((await call(settlement,admin)).status,409);
 dest.account_name=holder;
 assert.equal((await (await call(settlement,admin)).json()).state,'matched');
 assert.equal((await list()).enabled,false);
 assert.equal((await sql`select finance_student_outstanding(${b}) as balance`)[0].balance*1,5);
 assert.equal((await list()).orders.find(x=>x.ref===trial.ref).receipts.length,1);
 console.log('PASS exact pilot holder, separate school identity, expiry, restricted disclosure, review on both widths and bound callback');
 assert.equal((await call(activatePilot,admin)).status,409);
 console.log('PASS one-use GHS 1.00 MTN pilot, signer MFA, designated payer, amount limits, replay and sibling balances');
 console.log('PASS staged checkout, school isolation, duplicate webhook, settlement, refund, hold policy fixture, wallet rotation and responsive views');
}finally{await db.query('rollback');await db.end()}

// Feed the tenant-shaped statement to the actual parent workspace and PDF renderer.
async function verifyReceipt(page,width,id,paid,reversed,netStatement,cumulative){
 await page.setContent('<main id="content"></main>');
 await page.addScriptTag({path:built+'canonical-report-card-v1.js'});
 await page.evaluate(()=>{window.EdusentiaFinanceRuntime={}});
 await page.addScriptTag({path:built+'finance-professional-receipts.js'});
 await page.addScriptTag({path:built+'guardian-workspace.js'});
 await page.evaluate(async({id,paid})=>{
  const child={id,full_name:'Fixture Learner',class_name:'Basic 3'};
  window.unexpected=[];
  window.fetch=async(url,options)=>{
   const op=JSON.parse(options.body).op;
   if(op==='list')return Response.json({enabled:true,school:paid.school.school_name,code:'FQA-000001',orders:[]});
   if(op==='quote')return Response.json({school:1000,service:71,total:1071});
   if(op!=='workspace')window.unexpected.push(op);
   return Response.json({children:[child]});
  };
  window.EdusentiaShell={
   role:()=>'parent_guardian',featureEnabled:()=>true,escapeHtml:x=>String(x),
   state:{view:'family_fees',session:{user:{}},boot:{tenant:{name:paid.school.school_name}}},
   certified:async()=>({children:[{...child,statement:paid}]})
  };
  window.EdusentiaParity={downloadBlob:async(name,blob)=>{
   const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();
   return {saved:true};
  }};
  window.renderFees=()=>window.EdusentiaFamily.menu().find(m=>m.id==='family_fees').render();
  window.drawn=[];
  const draw=CanvasRenderingContext2D.prototype.fillText;
  CanvasRenderingContext2D.prototype.fillText=function(text,...args){window.drawn.push(text);return draw.call(this,text,...args)};
  await window.renderFees();
 },{id,paid});
 await page.locator('[data-gw="receipt"]').click({timeout:4000});
 const download=page.waitForEvent('download',{timeout:8000});
 await page.locator('[data-gw="save"]').click();
 const file=await download;
 assert.equal(file.suggestedFilename(),'Receipt.pdf');
 const pdf=readFileSync(await file.path());
 assert(pdf.length>4096&&pdf.subarray(0,5).toString()==='%PDF-'&&pdf.subarray(-64).toString().includes('%%EOF'));
 const content=await page.evaluate(()=>window.drawn.join(' '));
 for(const value of ['FIXTURE SCHOOL','Fixture Learner','Basic 3',paid.payments[0].receipt_no,'10.00','Mobile Money'])assert(content.includes(value),value);
 await page.evaluate(async({id,reversed})=>{
  window.EdusentiaShell.certified=async()=>({children:[{id,statement:reversed}]});
 },{id,reversed});
 await page.locator('[data-gw="save"]').click();
 await page.getByText('Receipt unavailable. Refresh your fee statement.').waitFor({timeout:3000});
 await page.evaluate(async()=>{
  await window.renderFees();
 });
 assert.equal(await page.locator('.school-momo').count(),0);
 await page.getByRole('button',{name:'Pay Now',exact:true}).click({timeout:3000});
 const popup=page.getByRole('dialog',{name:'School fee payment'});
 await popup.getByText('Pay full balances').click({timeout:3000});
 await page.locator('.school-momo button[type=submit]').click();
 await page.getByText('Total to Pay · GHS 10.71').waitFor({timeout:3000});
 await popup.getByText('Continue to Paystack').waitFor({timeout:3000});
 await page.keyboard.press('Escape');
 await popup.waitFor({state:'detached'});
 assert.deepEqual(await page.evaluate(()=>window.unexpected),[]);
 assert.equal(await page.locator('[data-gw="receipt"]').count(),0);
 assert(await page.getByText('Reversed',{exact:true}).isVisible());
 await page.evaluate(async({id,netStatement})=>{
   window.EdusentiaShell.certified=async()=>({children:[{id,full_name:'Fixture Learner',class_name:'Basic 3',statement:netStatement}]});
   await window.renderFees();
 },{id,netStatement});
 await page.locator('[data-gw="receipt"]').click({timeout:4000});
 const corrected=page.waitForEvent('download',{timeout:8000});
 await page.locator('[data-gw="save"]').click();
 await corrected;
 const adjustedContent=await page.evaluate(()=>window.drawn.join(' '));
 for(const label of ['Refunded','Net paid','6.75','3.25'])assert(adjustedContent.includes(label),label);
 await page.evaluate(async({id,cumulative})=>{
    window.EdusentiaShell.certified=async()=>({children:[{id,statement:cumulative}]});
 },{id,cumulative});
 await page.locator('[data-gw="save"]').click();
 await page.getByText('Receipt unavailable. Refresh your fee statement.').waitFor({timeout:3000});
 await page.evaluate(()=>window.renderFees());
 assert.equal(await page.locator('[data-gw="receipt"]').count(),0);
 console.log('PASS parent receipt PDF, reversal and content at',width);
}
