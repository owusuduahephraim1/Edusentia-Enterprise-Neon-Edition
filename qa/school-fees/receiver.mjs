// Verify provider delivery before invoking the bounded synthetic ledger.
import {signedV2,verifyCharge,provider,check} from './gateway.mjs';
export async function receive(request,env,api=provider,post){
 if(new URL(request.url).pathname!=='/school-fees/test'||request.method!=='POST')return new Response(null,{status:404});
 const signing=env.SCHOOL_FEE_TEST_WEBHOOK_SECRET,key=env.SCHOOL_FEE_TEST_SECRET;
 if(!signing?.startsWith('whsec_')||!key?.startsWith('rk_test_')||!env.SCHOOL_FEE_TEST_SUBACCOUNT||!env.SCHOOL_FEE_TEST_BUSINESS_NAME)return new Response(null,{status:503});
 const header=request.headers.get('Paystack-Signature');
 if(!header||!request.body)return new Response(null,{status:401});
 let event;
 try{
  const bytes=new Uint8Array(131072),reader=request.body.getReader();
  let length=0;
  for(;;){
   const {value,done}=await reader.read();
   if(done)break;
   if(length+value.length>bytes.length){await reader.cancel();return new Response(null,{status:413})}
   bytes.set(value,length);length+=value.length;
  }
  event=await signedV2(bytes.subarray(0,length),header,signing);
 }catch{return new Response(null,{status:401})}
 const tx=event?.data;
 if(event?.event!=='charge.success'||!/^SFTEST-FQA-000001-[a-f0-9]{32}$/.test(tx?.reference))return new Response('ignored');
 let stage='event fields';
 try{
  const s={id:tx.metadata?.school,subaccount:env.SCHOOL_FEE_TEST_SUBACCOUNT};
  check(typeof s.id==='string'&&/^[a-f0-9-]{36}$/.test(s.id)&&tx.domain==='test'&&tx.currency==='GHS'&&tx.status==='success'&&tx.metadata?.purpose==='school-fee-test');
  stage='verify request';
  const confirmed=await api(key,'transaction/verify/'+tx.reference);
  stage='verified identity';
  const proof=verifyCharge(s,tx.reference,confirmed);
  check(proof.id===String(tx.id)&&proof.amount===tx.amount&&proof.method===tx.channel);
  stage='recipient lookup';
  const dest=await api(key,'subaccount/'+s.subaccount);
  stage='recipient identity';
  check(dest.active===true&&dest.business_name===env.SCHOOL_FEE_TEST_BUSINESS_NAME&&dest.subaccount_code===s.subaccount);
  stage='test ledger';
  check(typeof post==='function');
  const result=await post(tx.reference,s,proof);
  check(['posted','review','unregistered'].includes(result));
  return new Response(result==='unregistered'?'verified test payment':result);
 }catch(error){
  const reason=Number.isInteger(error.httpStatus)?String(error.httpStatus):
    ['TypeError','TimeoutError','SyntaxError','Error'].includes(error.name)?error.name:'unavailable';
  return new Response(stage+' '+reason,{status:503});
 }
}
