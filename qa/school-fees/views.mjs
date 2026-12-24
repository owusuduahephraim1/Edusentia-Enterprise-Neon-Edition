// Only test identities are substituted. Read the actual persistent synthetic order.
import {owner} from './bind.mjs';
import {stripTypeScriptTypes} from 'node:module';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const read=f=>readFileSync(f,'utf8');
const adapt=s=>stripTypeScriptTypes(s).replace(/import .* from ['"]\.\/(db|tenant-db|http)['"];/g,'');
const src=adapt(read('school-fee-test.ts')).replace("'./gateway.mjs'","'"+new URL('./gateway.mjs',import.meta.url).href+"'");
const http=adapt(read('../../worker/src/http.ts'));
let db,browser,stage='connect';
try{
 db=await owner();delete process.env.QA_OWNER;await db.connect();
 await db.query('begin isolation level repeatable read read only');
 const sql=async(strings,...args)=>(await db.query(strings.reduce((q,s,i)=>q+(i?'$'+i:'')+s,''),args)).rows;
 const [o]=await sql`select * from fee_test.orders where state='posted'`;
 const [a]=await sql`select b.* from finance_fee_account_balances b join guardian_links g using(student_id)
  where g.auth_user_id=${o.payer} and b.id=${o.receipts[0].account}`;
 assert.equal(Number(a.balance),544);
 assert.equal(o.receipts.length,1);
 const [count]=await sql`select count(*)::int n from finance_fee_transactions`;
 assert.equal(count.n,1);
 const school={code:'FQA-000001',id:o.tenant,name:process.env.SCHOOL_FEE_TEST_BUSINESS_NAME,subaccount:process.env.SCHOOL_FEE_TEST_SUBACCOUNT,approved:true};
 assert.equal(school.subaccount,o.destination);
 const env={SCHOOL_FEE_TEST_MODE:'synthetic-only',SCHOOL_FEE_TEST_SECRET:'rk_test_fixture_for_read_only',SCHOOL_FEE_TEST_SCHOOLS:JSON.stringify([school])};
 const ctx={userId:o.payer,role:'parent_guardian',tenantId:school.id,tenantName:school.name,tenantCode:school.code,databaseName:'edusentia_fqa_000001'};
 globalThis.fixtureDB={tenantDb:(_,name)=>{assert.equal(name,ctx.databaseName);return sql}};
 const code=http+'\nconst {tenantDb}=globalThis.fixtureDB;\n'+src;
 const {feeTest}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
 const list=async user=>feeTest(new Request('https://example.invalid/api/test-school-fees',{method:'POST',body:'{"op":"list"}',headers:{'Content-Type':'application/json'}}),env,user);
 stage='authorization';
 assert.equal((await list({...ctx,tenantId:crypto.randomUUID()})).status,409);
 const staff={...ctx,userId:crypto.randomUUID(),role:'accountant',assuranceLevel:2};
 assert.equal((await list({...staff,assuranceLevel:1})).status,409);
 const other=await (await list({...ctx,userId:crypto.randomUUID()})).json();
 assert.equal(other.orders.length,0);
 console.log('PASS: unrelated guardian, different school and low-assurance accountant cannot retrieve receipt');
 const parent=await (await list(ctx)).json(),accountant=await (await list(staff)).json();
 assert.equal(parent.staff,false);assert.equal(accountant.staff,true);
 for(const result of [parent,accountant]){
   assert.equal(result.orders.length,1);
   assert.deepEqual(result.orders[0].receipts,o.receipts);
 }
 await db.query('rollback');
 stage='browser';
 browser=await chromium.launch({env:{PATH:process.env.PATH,HOME:process.env.HOME},args:['--no-sandbox']});
 for(const width of [390,1440])for(const result of [parent,accountant]){
   stage=(result.staff?'accountant':'parent')+' '+width;
   const page=await browser.newPage({viewport:{width,height:920}});
   await page.setContent('<main></main>');
   await page.addStyleTag({path:'checkout.css'});
   await page.addScriptTag({path:'checkout.js'});
   await page.evaluate(async({result,a})=>{
    window.EDS_MASTER_CONFIG={apiBaseUrl:'https://example.invalid'};
    window.fetch=async()=>Response.json(result);
    await mountSchoolFeeTest(document.querySelector('main'),[{full_name:'Synthetic pupil',id:a.student_id,
     statement:{accounts:[{...a,academic_year_name:'QA',term_name:'Term 1'}]}}]);
   },{result,a});
   const text=await page.locator('main').innerText();
   assert(text.includes('GHS 1.00 · posted'));
   assert.equal(text.split(o.receipts[0].receipt).length,2);
   assert(text.includes(result.staff?'Verify record':'GHS 544.00 due'));
   assert.equal(text.includes('Pay full balances'),!result.staff);
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   console.log('PASS: '+stage+' shows the same single persistent receipt without overflow');
   await page.close();
 }
}catch{console.error('BLOCKED: '+stage);process.exitCode=1}
finally{await browser?.close();await db?.end().catch(()=>{})}
