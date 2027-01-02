import test from 'node:test';
import assert from 'node:assert/strict';
import {quote,resolveWallet,verifyTotal,providerError} from './ghana.mjs';
import {start,requireWallet,validateAmount} from './momo.mjs';

const number='0241111111';
const banks=[{code:'MTN',name:'MTN Mobile Money'},{code:'VOD',name:'Vodafone Cash'},{code:'ATL',name:'AirtelTigo Money'}];
for(const [id,index] of [['mtn',0],['telecel',1],['at',2]]){
 test(id+' resolution and checkout use selected network even after porting',async()=>{
  let lookups=0;
  const bank=banks[index];
  const api=async(key,path)=>{
   if(path.startsWith('bank?')){lookups++;return banks}
   assert.equal(path,'bank/resolve?account_number='+number+'&bank_code='+bank.code);
   return {account_name:'Example Academy',account_number:number};
  };
  for(let i=0;i<2;i++)assert.equal((await resolveWallet('fixture',number,id,api)).bank,bank.code);
  assert.equal(lookups,1);
  const school={provider:id,bank:bank.code,wallet:number,name:'Example Academy',subaccount:'ACCT_school',current:true};
  const dest={settlement_bank:bank.name,account_number:number,business_name:school.name,account_name:school.name,active:true,
    is_verified:true,subaccount_code:school.subaccount,percentage_charge:0,currency:'GHS',account_type:'mobile_money'};
  assert.throws(()=>requireWallet({...dest,settlement_bank:banks[(index+1)%3].name},school));
  await start('fixture',school,'test',10000,'parent@example.invalid',async(k,path,payload)=>{
   if(path.startsWith('subaccount/'))return dest;
   assert.equal(path,'transaction/initialize');
   assert.equal(payload.amount,10250);
   assert.equal(payload.transaction_charge,250);
   assert.equal(payload.bearer,'account');
   assert.equal(payload.subaccount,school.subaccount);
   return {reference:'test',authorization_url:'https://checkout.paystack.com/example'};
  });
 });
}
test('reject ambiguous networks, bad inputs and wrong numbers',async()=>{
 await assert.rejects(resolveWallet('test',number,'mtn',async()=>[...banks,{name:'MTN',code:'different'}]));
 await assert.rejects(resolveWallet('test',number,'mtn',async(k,p)=>p.startsWith('bank?')?banks:{account_number:'0241111112',account_name:'A'}));
 await assert.rejects(resolveWallet('test','024 1111111','mtn',async()=>banks));
 assert(!providerError('invalid account '+number).includes(number));
});
test('integer rounding gives the smallest total covering school plus flat fee',()=>{
 for(let n=1;n<=100000;n++){
  const q=quote(n);
  assert(q.total*9805>=(n+50)*10000&&(q.total-1)*9805<(n+50)*10000);
  assert.equal(q.total-q.service,n);
 }
 assert.equal(quote(100,{PLATFORM_FLAT_FEE_GHS:'0.25',PAYSTACK_FEE_RATE:'0'}).total,125);
 assert.throws(()=>quote(100,{PAYSTACK_FEE_RATE:'1'}));
});
test('historical net and grossed-up school payout have distinct reconciliation rules',()=>{
 const o={amount:10000,parent_total:10250};
 const tx={amount:10250,fees:200,split:{shares:{subaccount:10000}},currency:'GHS',status:'success'};
 assert.equal(verifyTotal(o,tx),10000);
 assert.equal(verifyTotal({amount:10250},tx),10250);
 assert.throws(()=>verifyTotal(o,{...tx,amount:10000}));
 assert.throws(()=>verifyTotal(o,{...tx,split:{shares:{subaccount:10050}}}));
 validateAmount(tx,tx,{transaction_count:1,total_amount:10000},o);
 assert.throws(()=>validateAmount(tx,tx,{transaction_count:1,total_amount:10050},o));
});
