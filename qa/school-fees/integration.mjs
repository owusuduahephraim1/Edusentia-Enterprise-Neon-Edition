// Exercise the test Worker handlers against disposable PostgreSQL. Replace only
// the Neon transport, session fixture and external checkout service.
import {stripTypeScriptTypes} from 'node:module';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import pg from 'pg';
import {chromium} from 'playwright';
const file=path=>fs.readFileSync(path,'utf8');
const adapt=s=>stripTypeScriptTypes(s).replace(/import .* from ['"]\.\/(db|tenant-db|http)['"];/g,'');
const src=adapt(file('school-fee-test.ts')).replace("'./gateway.mjs'","'"+new URL('./gateway.mjs',import.meta.url).href+"'");
const http=adapt(file('../../worker/src/http.ts'));
const db=new pg.Client({database:'edusentia_fqa_000001',host:'/var/run/postgresql'});
await db.connect();
let transaction;
try {
 await db.query(file('test.sql').split('\\ir ledger.sql')[0]+file('ledger.sql'));
 const id=()=>crypto.randomUUID(),tenant=id(),parent=id(),a=id(),b=id(),c=id(),d=id();
 await db.query("insert into app.tenants values($1,'active','FQA-000001')",[tenant]);
 await db.query("insert into students(id) values($1),($2)",[a,b]);
 await db.query("insert into guardian_links values($1,$3),($2,$3)",[a,b,parent]);
 await db.query("insert into finance_fee_accounts values($1,$2,545),($3,$4,110)",[c,a,d,b]);
 await db.query("select set_config('qa.uid',$1,true),set_config('qa.role','parent_guardian',true)",[parent]);
 const sql=async(strings,...values)=>(await db.query(strings.reduce((q,s,i)=>q+(i?'$'+i:'')+s,''),values)).rows;
 globalThis.testDB={tenantDb:(_,name)=>{assert.equal(name,'edusentia_fqa_000001');return sql},tenantTx:(_,ctx,f)=>Promise.all(f(sql))};
 const module=http+'\nconst {tenantDb,tenantTx}=globalThis.testDB;\n'+src;
 const {feeTest,feeHook}=await import('data:text/javascript;base64,'+Buffer.from(module).toString('base64'));
 const school={id:tenant,code:'FQA-000001',name:'Test School',approved:true,subaccount:'ACCT_first'};
 const key='sk_test_fixture',env={SCHOOL_FEE_TEST_MODE:'synthetic-only',SCHOOL_FEE_TEST_SCHOOLS:JSON.stringify([school]),SCHOOL_FEE_TEST_WEBHOOK_SECRET:key,SCHOOL_FEE_TEST_SECRET:'rk_test_fixture_for_school_qa_only'};
 const ctx={userId:parent,role:'parent_guardian',tenantName:school.name,tenantId:tenant,tenantCode:school.code,databaseName:'edusentia_fqa_000001',email:'parent@example.invalid'};
 const call=(body,user=ctx)=>feeTest(new Request('https://example.invalid/api/test-school-fees',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),env,user);
 assert.equal((await call({op:'list'},{...ctx,tenantId:id()})).status,409);
 const admin={...ctx,role:'system_admin',assuranceLevel:2};
 const enable={op:'activate',school:tenant,expected:school.subaccount,enabled:true};
 assert.equal((await call(enable,ctx)).status,409);
 assert.equal((await call(enable,{...admin,assuranceLevel:1})).status,409);
 assert.equal((await call({...enable,expected:'ACCT_other'},admin)).status,409);
 await db.query("set local qa.role='system_admin'");
 const originalFetch=globalThis.fetch;
 let network='GCB';
 globalThis.fetch=async()=>Response.json({status:true,data:{active:true,percentage_charge:0,settlement_bank:network,account_number:'0551234987',subaccount_code:school.subaccount,business_name:school.name}});
 assert.equal((await call(enable,admin)).status,409);
 network='MTN';
 assert.equal((await call(enable,admin)).status,200);
 const settings=await (await call({op:'list'},admin)).json();
 assert.equal(settings.approval.merchant.masked,'•••• 4987');
 assert(!JSON.stringify(settings).includes('0551234987'));
 assert.equal((await (await call({op:'list'},ctx)).json()).approval,undefined);
 globalThis.fetch=originalFetch;
 await db.query("set local qa.role='parent_guardian'");
 assert.equal((await (await call({op:'list'})).json()).enabled,true);
 const browser=await chromium.launch({args:['--no-sandbox']});
 let lines;
 try{
  for(const width of [390,1440]){
   const page=await browser.newPage({viewport:{width,height:940}});
   await page.setContent('<main></main>');
   await page.addStyleTag({path:'checkout.css'});
   await page.addScriptTag({path:'checkout.js'});
   await page.evaluate(async settings=>{
    window.EDS_MASTER_CONFIG={apiBaseUrl:'https://example.invalid'};
    window.fetch=async()=>Response.json(settings);
    await mountSchoolFeeTest(document.querySelector('main'));
   },settings);
   await page.getByText('MTN · •••• 4987').waitFor();
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await page.screenshot({path:'checkout-settings-'+width+'.png',fullPage:true});
   await page.evaluate(()=>document.querySelector('main').replaceChildren());
   await page.evaluate(async ({a,b,c,d})=>{
    window.EDS_MASTER_CONFIG={apiBaseUrl:'https://example.invalid'};
    window.fetch=async(url,{body})=>{
     window.sent=JSON.parse(body);
     return Response.json(window.sent.op==='list'?{enabled:true,orders:[],school:'Test School',code:'FQA-000001'}:{url:'https://example.invalid'});
    };
    await mountSchoolFeeTest(document.querySelector('main'),[[a,c,545],[b,d,110]].map(([id,account,balance],i)=>({id,full_name:'Learner '+i,statement:{accounts:[{id:account,academic_year_name:'2026/2027',term_name:'Term 1',balance}]}})));
   },{a,b,c,d});
   await page.getByText('Pay full balances').click();
   await page.locator('input').first().fill('300');
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await page.screenshot({path:'checkout-'+width+'.png',fullPage:true});
   await page.getByText('Pay GHS 410.00',{exact:false}).click();
   await page.getByText('Continue to Paystack test').click();
   lines=await page.evaluate(()=>window.sent.lines);
   assert.deepEqual(lines,[{student:a,account:c,pesewas:30000},{student:b,account:d,pesewas:11000}]);
   await page.evaluate(async()=>{
     const main=document.querySelector('main');
     main.replaceChildren();
     window.fetch=async(url,{body})=>{
       const request=JSON.parse(body);window.sent=request;
       if(request.op==='list')return Response.json({staff:true,enabled:true,school:'Test School',code:'FQA-000001',
         orders:[{ref:'SFTEST-FQA-000001-1234567890abcdef1234567890abcdef',amount:41000,state:'posted',receipts:[{receipt:'TEST-01',pesewas:30000},{receipt:'TEST-02',pesewas:11000}],
          cases:[{kind:'settlement',status:'matched',outcome:'matched',amount:41000},{kind:'dispute',status:'open',outcome:'review',amount:41000}]}]});
       return Response.json({state:'review'});
     };
     await mountSchoolFeeTest(main);
   });
   await page.getByLabel('Provider record type').selectOption('dispute');
   await page.getByPlaceholder('Paystack record ID').fill('88');
   await page.getByText('Verify record').click();
   await page.getByText('Result: review.',{exact:false}).waitFor();
   assert.equal(await page.evaluate(()=>window.sent.op),'reconcile');
   assert.equal(await page.evaluate(()=>window.sent.id),'88');
   assert.equal(await page.locator('.case').count(),2);
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await page.screenshot({path:'checkout-review-'+width+'.png',fullPage:true});
   await page.evaluate(async ({a,b,c,d})=>{
    const main=document.querySelector('main');main.replaceChildren();
    window.fetch=async()=>Response.json({enabled:true,orders:[],school:'QA School',code:'FQA-000001',pilot:{available:true,expires:new Date(Date.now()+60000)}});
    await mountSchoolFeeTest(main,[[a,c],[b,d]].map(([id,account])=>({id,full_name:'Learner',statement:{accounts:[{id:account,academic_year_name:'2026/2027',term_name:'Term 1',balance:50}]}})));
   },{a,b,c,d});
   const submit=page.locator('form button[type=submit]');
   assert.equal(await page.getByText('Pay full balances').count(),0);
   await page.locator('input').first().fill('0.99');assert(await submit.isDisabled());
   await page.locator('input').first().fill('5');assert(await submit.isEnabled());
   await page.locator('input').last().fill('1');assert(await submit.isDisabled());
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await page.close();
  }
 }finally{await browser.close()}
 globalThis.fetch=async(url,opts)=>{
   let data;
   if(url.endsWith('/subaccount/ACCT_first'))data={active:true,settlement_bank:'MTN',account_number:'0551234987',percentage_charge:0,subaccount_code:school.subaccount,business_name:school.name};
   else if(url.endsWith('/transaction/initialize')){
     transaction=JSON.parse(opts.body);
     data={reference:transaction.reference,authorization_url:'https://checkout.paystack.com/fixture'};
   }else{
     assert(url.endsWith('/transaction/verify/'+transaction.reference));
     data={...transaction,id:6789,domain:'test',status:'success',channel:'mobile_money',subaccount:{subaccount_code:transaction.subaccount}};
   }
   return Response.json({status:true,data});
 };
 const payment=await (await call({op:'start',lines,subaccount:'ACCT_wrong'})).json();
 assert.equal(transaction?.subaccount,school.subaccount);
 assert.deepEqual(transaction.channels,['mobile_money']);assert.equal(transaction.amount,41000);
 const raw=JSON.stringify({event:'charge.success',data:{reference:payment.ref}});
 const sig=createHmac('sha512',key).update(raw).digest('hex');
 const deliver=(config=env)=>feeHook(new Request('https://example.invalid/api/test-school-fees/webhook',{method:'POST',body:raw,headers:{'x-paystack-signature':sig}}),config);
 assert.equal((await deliver({...env,SCHOOL_FEE_TEST_WEBHOOK_SECRET:undefined})).status,400);
 assert.equal((await deliver({...env,SCHOOL_FEE_TEST_SECRET:key})).status,400);
 assert.equal((await deliver({...env,SCHOOL_FEE_TEST_WEBHOOK_SECRET:'sk_test_other'})).status,400);
 assert.equal((await db.query('select count(*) from finance_fee_transactions')).rows[0].count,'0');
 const modern={...env,SCHOOL_FEE_TEST_WEBHOOK_SECRET:'whsec_fixture'};
 assert.equal((await deliver(modern)).status,401);
 const v2=async body=>{
   const ts=Math.floor(Date.now()/1000);
   const mac=createHmac('sha512',modern.SCHOOL_FEE_TEST_WEBHOOK_SECRET).update(ts+'.'+body).digest('hex');
   return feeHook(new Request('https://example.invalid/api/test-school-fees/webhook',{method:'POST',body,
    headers:{'Paystack-Signature':'t='+ts+',v1=whk_fixture:'+mac}}),modern);
 };
 assert.equal((await v2(JSON.stringify({event:'charge.success',data:{reference:'subscription'}}))).status,200);
 assert.equal((await db.query('select count(*) from finance_fee_transactions')).rows[0].count,'0');
 assert.equal((await v2(raw)).status,200);
 assert.equal((await v2(raw)).status,200);
 assert.equal((await deliver()).status,200);
 assert.equal((await deliver()).status,200);
 assert.equal((await (await call({op:'check',ref:payment.ref})).json()).state,'posted');
 assert.equal((await (await call({op:'list'},{...ctx,userId:id()})).json()).orders.length,0);
 const staff=await (await call({op:'list'},{...ctx,userId:id(),role:'accountant',assuranceLevel:2})).json();
 assert.equal(staff.orders[0].receipts.length,2);
 assert.equal(Number((await db.query('select sum(balance) as due from finance_fee_account_balances')).rows[0].due),245);
 const original=globalThis.fetch;
 const staffUser={...ctx,userId:id(),role:'accountant',assuranceLevel:2};
 const inspect=(kind,id,user=staffUser)=>call({op:'reconcile',ref:payment.ref,kind,id},user);
 globalThis.fetch=async(url,opts)=>{
   if(url.endsWith('/refund/99'))return Response.json({status:true,data:{status:'processed',id:99,domain:'test',currency:'GHS',transaction:6789,amount:41000}});
   if(url.endsWith('/dispute/88'))return Response.json({status:true,data:{status:'open',id:88,transaction:{id:6789,domain:'test',currency:'GHS'}}});
   if(url.includes('/settlement?'))return Response.json({status:true,data:[{id:77,currency:'GHS',domain:'test',subaccount:42,status:'success'}]});
   if(url.includes('/settlement/77/transactions'))return Response.json({status:true,data:[{id:6789,amount:41000,currency:'GHS',reference:payment.ref,status:'success'}]});
   if(url.includes('/subaccount/'))return Response.json({status:true,data:{id:42,active:true,settlement_bank:'MTN',account_number:'0551234987',percentage_charge:0,subaccount_code:school.subaccount,business_name:school.name}});
   return original(url,opts);
 };
 assert.equal((await inspect('refund','99',ctx)).status,409);
 assert.equal((await inspect('settlement','77',{...staffUser,assuranceLevel:1})).status,409);
 assert.equal((await (await inspect('settlement','77')).json()).state,'matched');
 const refundBody=JSON.stringify({event:'refund.processed',data:{id:99,transaction_reference:payment.ref}});
 const refundSig=createHmac('sha512',key).update(refundBody).digest('hex');
 const refundHook=()=>feeHook(new Request('https://example.invalid/api/test-school-fees/webhook',{method:'POST',headers:{'x-paystack-signature':refundSig},body:refundBody}),env);
 assert.equal((await refundHook()).status,200);
 assert.equal((await refundHook()).status,200);
 assert.equal((await (await inspect('refund','99')).json()).state,'applied');
 assert.equal((await (await inspect('dispute','88')).json()).state,'review');
 assert.equal(Number((await db.query('select sum(balance) as due from finance_fee_account_balances')).rows[0].due),655);
 assert.equal((await db.query("select * from finance_fee_transactions where entry_type='refund'")).rowCount,2);
 const after=(await (await call({op:'list'},staffUser)).json()).orders[0];
 assert.equal(after.cases.length,3);
 assert.equal(after.receipts.length,2);
 const family=(await (await call({op:'list'})).json()).orders[0];
 assert.deepEqual(family.cases.map(c=>[c.kind,c.id]),[['refund',null]]);
 env.SCHOOL_FEE_TEST_SCHOOLS=JSON.stringify([{...school,pilot:true}]);
 assert.equal((await (await call({op:'list'})).json()).enabled,false);
 assert.equal((await call(enable,admin)).status,409);
 const signer=id();
 await db.query("insert into fee_test.pilot_approvals(tenant,destination,tester,school_signer,reviewer,school_evidence,provider_evidence,expires_at) values($1,$2,$3,$4,gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),clock_timestamp()+interval '1 hour')",[tenant,school.subaccount,parent,signer]);
 await db.query("select set_config('qa.uid',$1,true),set_config('qa.role','system_admin',true)",[signer]);
 await db.query("select fee_test.opt_in($1,$2,true)",[tenant,school.subaccount]);
 await db.query("select set_config('qa.uid',$1,true),set_config('qa.role','parent_guardian',true)",[parent]);
 assert.equal((await (await call({op:'list'})).json()).pilot.available,true);
 assert.equal((await (await call({op:'list'},{...ctx,userId:id()})).json()).enabled,false);
 console.log('PASS settlement match, duplicate full refund, restricted evidence and dispute review');
 console.log('PASS synthetic two-child checkout, routing, repeated webhook, receipts, staff review and exact balance');
}finally{await db.query('rollback');await db.end()}
