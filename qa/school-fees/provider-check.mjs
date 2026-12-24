// Dedicated test configuration only. Never log the destination or checkout URL.
import {appendFileSync} from 'node:fs';
import {school,start} from './gateway.mjs';
import {randomUUID} from 'node:crypto';
const required=['SCHOOL_FEE_TEST_SECRET','SCHOOL_FEE_TEST_SUBACCOUNT','SCHOOL_FEE_TEST_BUSINESS_NAME'];
const missing=required.filter(k=>!process.env[k]?.trim());
function report(message){
 console.log(message);
 if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,message+'\n');
}
if(missing.length){
 report('BLOCKED before provider access. Missing test settings: '+missing.join(', '));
 process.exitCode=2;
}else{
 try{
  const key=process.env.SCHOOL_FEE_TEST_SECRET;
  const spec={id:randomUUID(),code:'FQA-000001',name:process.env.SCHOOL_FEE_TEST_BUSINESS_NAME,
    subaccount:process.env.SCHOOL_FEE_TEST_SUBACCOUNT,approved:true};
  const target=school({SCHOOL_FEE_TEST_MODE:'synthetic-only',SCHOOL_FEE_TEST_SECRET:key,
    SCHOOL_FEE_TEST_SCHOOLS:JSON.stringify([spec])},spec.code);
  await start(key,target,'SFTEST-'+spec.code+'-'+randomUUID().replaceAll('-',''),100,'fees-test@example.invalid');
  report('PASS: Paystack test recipient matched and a GHS 1.00 test checkout was initialized. No debit, settlement or receipt.');
 }catch{
  report('BLOCKED: test account validation or checkout initialization failed. No payment was authorized.');
  process.exitCode=1;
 }
}
