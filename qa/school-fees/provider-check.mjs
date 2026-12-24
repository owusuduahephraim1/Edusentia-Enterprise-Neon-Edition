// Dedicated test configuration only. Never log the destination or checkout URL.
import {appendFileSync} from 'node:fs';
import {school,start,provider} from './gateway.mjs';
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
 let stage='test configuration';
 try{
  const key=process.env.SCHOOL_FEE_TEST_SECRET;
  const spec={id:randomUUID(),code:'FQA-000001',name:process.env.SCHOOL_FEE_TEST_BUSINESS_NAME,
    subaccount:process.env.SCHOOL_FEE_TEST_SUBACCOUNT,approved:true};
  const target=school({SCHOOL_FEE_TEST_MODE:'synthetic-only',SCHOOL_FEE_TEST_SECRET:key,
    SCHOOL_FEE_TEST_SCHOOLS:JSON.stringify([spec])},spec.code);
  // Only fixed diagnostic labels and HTTP status may leave the runner.
  async function request(credential,path,body){
    stage=body?'checkout request':'recipient lookup';
    const data=await provider(credential,path,body);
    if(body) stage='checkout reference or host';
    else if(data.subaccount_code!==spec.subaccount) stage='recipient code';
    else if(data.active!==true) stage='recipient active status';
    else if(data.business_name!==spec.name) stage='recipient name';
    else stage='Ghana MTN test wallet, account or platform share';
    return data;
  }
  await start(key,target,'SFTEST-'+spec.code+'-'+randomUUID().replaceAll('-',''),100,'fees-test@example.com',request);
  report('PASS: Paystack MoMo test recipient matched and a GHS 1.00 test checkout was initialized. No debit, settlement or receipt.');
 }catch(error){
  const status=Number.isInteger(error?.httpStatus)?' HTTP '+error.httpStatus:'';
  const categories=error?.categories?.join(', ')||'';
  report('BLOCKED: '+stage+status+' '+categories+'. No payment was authorized.');
  process.exitCode=1;
 }
}
