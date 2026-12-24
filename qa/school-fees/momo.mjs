// Owner-run sandbox proof. No real school IDs, guardian records or database URLs.
import {readFileSync} from 'node:fs';
import {randomUUID as id} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';
import pg from 'pg';
import {check,school,provider,verifyCharge} from './gateway.mjs';

const key=process.env.SCHOOL_FEE_TEST_SECRET;
const s={code:'FQA-000001',id:id(),approved:true,name:process.env.SCHOOL_FEE_TEST_BUSINESS_NAME,
 subaccount:process.env.SCHOOL_FEE_TEST_SUBACCOUNT};
const ref='SFTEST-'+s.code+'-'+id().replaceAll('-','');
const db=new pg.Client({host:'/var/run/postgresql',database:'edusentia_fqa_000001'});
const query=(q,...args)=>db.query(q,args);
const one=async(q,...args)=>(await query(q,...args)).rows[0];
let stage='configuration';
try{
 check(/^rk_test_/.test(key)&&process.env.GITHUB_ACTIONS==='true'&&process.env.GITHUB_REF==='refs/heads/main');
 school({SCHOOL_FEE_TEST_MODE:'synthetic-only',SCHOOL_FEE_TEST_SECRET:key,SCHOOL_FEE_TEST_SCHOOLS:JSON.stringify([s])},s.code);
 stage='recipient';
 const dest=await provider(key,'subaccount/'+s.subaccount);
 check(dest.active===true&&dest.subaccount_code===s.subaccount&&dest.business_name===s.name);
 check(dest.percentage_charge!=null&&Number(dest.percentage_charge)===0);
 console.log('PASS: active test recipient matched with zero platform share');
 stage='disposable ledger';
 await db.connect();
 const read=f=>readFileSync(new URL(f,import.meta.url),'utf8');
 await query(read('test.sql').split('\\ir ledger.sql')[0]+read('ledger.sql'));
 const parent=id(),student=id(),account=id();
 await query("insert into app.tenants values($1,'active','FQA-000001')",s.id);
 await query("insert into students(id) values($1)",student);
 await query("insert into guardian_links values($1,$2)",student,parent);
 await query("insert into finance_fee_accounts values($1,$2,545)",account,student);
 await query("select set_config('qa.uid',$1,true),set_config('qa.role','system_admin',true)",id());
 await query("select fee_test.opt_in($1,$2,true)",s.id,s.subaccount);
 await query("select set_config('qa.uid',$1,true),set_config('qa.role','parent_guardian',true)",parent);
 const items=JSON.stringify([{student,account,pesewas:100}]);
 const {amount}=await one('select fee_test.reserve($1,$2,$3,$4) amount',s.id,s.subaccount,ref,items);
 check(Number(amount)===100);
 stage='MTN sandbox request';
 // https://paystack.com/docs/payments/test-payments/#mobile-money
 const charge=await provider(key,'charge',{email:'fees-test@example.com',currency:'GHS',amount:100,reference:ref,
  mobile_money:{phone:'0551234987',provider:'mtn'},subaccount:s.subaccount,transaction_charge:0,bearer:'subaccount',
  metadata:{purpose:'school-fee-test',school:s.id}});
 check(charge.reference===ref);
 stage='provider confirmation';
 let tx;
 for(let n=0;n<16;n++){
  await wait(3000);
  tx=await provider(key,'transaction/verify/'+ref);
  if(['success','failed','reversed'].includes(tx.status))break;
 }
 check(tx.status==='success');
 console.log('PASS: provider reported a successful test transaction');
 stage='test domain, channel and amount';
 check(tx.domain==='test'&&tx.channel==='mobile_money'&&tx.currency==='GHS'&&tx.amount===100&&tx.reference===ref);
 stage='school metadata';
 check(tx.metadata?.school===s.id&&tx.metadata?.purpose==='school-fee-test');
 stage='recipient proof';
 const proof=verifyCharge(s,ref,tx);
 console.log('PASS: Paystack verified GHS 1.00 MTN payment against the school destination');
 stage='posting and replay';
 for(let n=0;n<2;n++){
  const result=await one('select fee_test.finalize($1,$2,$3,$4,$5,$6) state',ref,s.id,s.subaccount,proof.amount,proof.id,proof.method);
  check(result.state==='posted');
 }
 const record=await one('select receipts from fee_test.orders where ref=$1',ref);
 const {balance}=await one('select balance from finance_fee_account_balances where id=$1',account);
 const payments=await query('select * from finance_fee_transactions');
 const [receipt]=record.receipts;
 check(Number(balance)===544&&payments.rowCount===1&&record.receipts.length===1&&receipt.account===account&&
  receipt.pesewas===100&&receipt.receipt&&receipt.receipt===payments.rows[0].receipt_no&&payments.rows[0].student_id===student);
 console.log('PASS: GHS 545.00 reduced to GHS 544.00, one receipt after replay');
}catch(e){
 console.error('BLOCKED: '+stage+' '+(Number.isInteger(e.httpStatus)?e.httpStatus:'')+' '+(e.categories||[]).join(', '));
 process.exitCode=1;
}finally{
 await db.end().catch(()=>{}); // Disconnect rolls back the entire fixture.
}
