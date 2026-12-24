// Exactly one synthetic reservation. Only the deployed webhook may post it.
import {owner} from './bind.mjs';
import {randomUUID as id} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';
import {provider,check,school} from './gateway.mjs';
let db,stage='synthetic QA binding';
try{
 db=await owner();await db.connect();
 const q=(sql,...args)=>db.query(sql,args);
 const first=async(...args)=>(await q(...args)).rows[0];
 const key=process.env.SCHOOL_FEE_TEST_SECRET,sub=process.env.SCHOOL_FEE_TEST_SUBACCOUNT;
 const {id:tenant}=await first("select id from app.tenants where code='FQA-000001' and status='active'");
 const spec={id:tenant,name:process.env.SCHOOL_FEE_TEST_BUSINESS_NAME,code:'FQA-000001',subaccount:sub,approved:true};
 school({SCHOOL_FEE_TEST_MODE:'synthetic-only',SCHOOL_FEE_TEST_SECRET:key,SCHOOL_FEE_TEST_SCHOOLS:JSON.stringify([spec])},spec.code);
 stage='sandbox verification';
 check(key.startsWith('rk_test_')&&process.env.GITHUB_REF==='refs/heads/main');
 const dest=await provider(key,'subaccount/'+sub);
 check(dest.active===true&&dest.business_name===spec.name&&dest.subaccount_code===sub&&Number(dest.percentage_charge)===0);
 await q('begin');
 await q('lock table fee_test.orders in share row exclusive mode');
 let order=await first('select * from fee_test.orders limit 1');
 if(!order){
  stage='synthetic parent reservation';
  const parent=id(),student=id(),account=id(),ref='SFTEST-FQA-000001-'+id().replaceAll('-','');
  await q('insert into students(id) values($1)',student);
  await q('insert into guardian_links values($1,$2)',student,parent);
  await q('insert into finance_fee_accounts values($1,$2,545)',account,student);
  await q("select set_config('qa.uid',$1,true),set_config('qa.role','system_admin',true)",id());
  await q('select fee_test.opt_in($1,$2,true)',tenant,sub);
  await q("select set_config('qa.uid',$1,true),set_config('qa.role','parent_guardian',true)",parent);
  const items=JSON.stringify([{student,account,pesewas:100}]);
  check(Number((await first('select fee_test.reserve($1,$2,$3,$4) amount',tenant,sub,ref,items)).amount)===100);
  await q('commit');
  stage='MTN test request';
  const charge=await provider(key,'charge',{email:'fees-test@example.com',currency:'GHS',amount:100,reference:ref,
    mobile_money:{phone:'0551234987',provider:'mtn'},subaccount:sub,transaction_charge:0,bearer:'subaccount',
    metadata:{purpose:'school-fee-test',school:tenant}});
  check(charge.reference===ref);
  console.log('PASS: synthetic GHS 1.00 MoMo request sent');
 }else{
  await q('commit');
  console.log('Existing reservation retained. No new charge.');
 }
 stage='waiting for signed delivery';
 for(let i=0;i<36;i++){
  order=await first('select * from fee_test.orders limit 1');
  if(order.state!=='pending')break;
  await wait(3000);
 }
 check(order.state==='posted'&&order.destination===sub&&order.tenant===tenant);
 stage='reconnected parent and accountant receipt checks';
 await db.end();db=await owner();await db.connect();
 const {rows}=await q(`select b.balance,p.receipt_no,p.credit_amount,p.payment_method from finance_fee_account_balances b
 join guardian_links l on l.student_id=b.student_id join finance_fee_allocations a on a.account_id=b.id
 join finance_fee_transactions p on p.id=a.transaction_id and p.student_id=b.student_id
 where l.auth_user_id=$1 and p.payment_reference=$2`,order.payer,order.ref);
 check(rows.length===1&&Number(rows[0].balance)===544&&Number(rows[0].credit_amount)===1&&rows[0].payment_method==='mobile_money');
 check(order.receipts.length===1&&order.receipts[0].receipt===rows[0].receipt_no);
 check((await first("select count(*)::int n from fee_test.events where event='posted'")).n===1);
 console.log('PASS: signed delivery posted once in Neon. GHS 545.00 to GHS 544.00. One matching receipt after reconnect.');
}catch{console.error('BLOCKED: '+stage);process.exitCode=1}
finally{if(db)await db.end().catch(()=>{})}
