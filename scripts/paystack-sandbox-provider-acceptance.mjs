#!/usr/bin/env node
// Synthetic Paystack test-only provider acceptance. Never accepts a live API key.
// Initialize creates a hosted test checkout. Verify checks the completed test payment.
// No Edusentia production database or school licences are modified.
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {appendFileSync} from "node:fs";

const mode=String(process.env.PAYSTACK_ACCEPTANCE_MODE||"");
const key=String(process.env.PAYSTACK_TEST_SECRET_KEY||"");
if(!key.startsWith("sk_test_"))throw Error("BLOCKED: a Paystack sk_test_ secret is required. Live keys are forbidden.");
if(!["initialize","verify"].includes(mode))throw Error("Choose only initialize or verify.");
const amountMinor=Number(process.env.PAYSTACK_TEST_AMOUNT_MINOR||100);
if(!Number.isSafeInteger(amountMinor)||amountMinor<100||amountMinor>10000)throw Error("Expected test amount must be GHS 1 to GHS 100.");

async function provider(path,method="GET",body){
 const response=await fetch("https://api.paystack.co"+path,{
   method,headers:{authorization:"Bearer "+key,accept:"application/json",...(body?{"content-type":"application/json"}:{})},
   body:body?JSON.stringify(body):undefined,redirect:"error",signal:AbortSignal.timeout(20000)
 });
 const doc=await response.json().catch(()=>({}));
 if(!response.ok||doc.status!==true)throw Error("Paystack sandbox rejected the request (HTTP "+response.status+").");
 return doc.data;
}
function summary(text){
 if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,text+"\n");
}
if(mode==="initialize"){
 const reference="EDSQA-"+randomUUID().replaceAll("-","");
 const email="edusentia-test+"+reference.slice(-10).toLowerCase()+"@example.com";
 const data=await provider("/transaction/initialize","POST",{
   email,amount:amountMinor,currency:"GHS",reference,
   callback_url:"https://edusentia-library-staging.pages.dev/payment-return.html",
   metadata:{edusentia_test_only:true,synthetic_test:true}
 });
 assert.equal(data.reference,reference);
 const target=new URL(String(data.authorization_url||""));
 assert.equal(target.protocol,"https:");
 assert.equal(target.hostname,"checkout.paystack.com");
 console.log("PASS: sandbox-only Paystack checkout initialized. Reference: "+reference+
   ". Checkout URL is recorded in the job summary, not application logs.");
 summary("### Paystack test checkout initialized\n\n"+
   "Mode: TEST ONLY; no live money collected.\n\n"+
   "Reference: "+reference+"\n\nTest checkout URL: "+target.toString()+
   "\n\nComplete this test transaction with Paystack's sandbox test method. "+
   "Then run verify mode using the original reference and matching amount. "+
   "This summary is accessible to workflow viewers.");
}else{
 const reference=String(process.env.PAYSTACK_TEST_REFERENCE||"").trim();
 if(!/^EDSQA-[a-f0-9]{32}$/i.test(reference))throw Error("Verify mode requires a matching EDSQA- sandbox reference.");
 const data=await provider("/transaction/verify/"+encodeURIComponent(reference));
 assert.equal(data.reference,reference,"Paystack reference mismatch");
 assert.equal(Number(data.amount),amountMinor,"Paystack amount mismatch");
 assert.equal(String(data.currency).toUpperCase(),"GHS","Paystack currency mismatch");
 assert.equal(data.status,"success","Sandbox transaction must have a successful provider status.");
 console.log("PASS: verified successful Paystack sandbox payment; no live funds or school licences.");
 summary("### Paystack sandbox verification successful\n\nReference: "+reference+
   "\n\nProvider status: success. No school licence was granted.");
}
