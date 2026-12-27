import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";

const frontend=readFileSync("frontend/payment-return.js","utf8");
const html=readFileSync("frontend/payment-return.html","utf8");
const worker=readFileSync("worker/src/subscription-billing.ts","utf8");
const valid="EDS-11111111-1111-4111-8111-111111111111";

async function browserReturn(query,result,error){
  const elems=new Map();
  const el=id=>{
    if(!elems.has(id))elems.set(id,{
      textContent:"",className:"",hidden:false,disabled:false,
      addEventListener(name,callback){this.listeners??={};this.listeners[name]=callback;}
    });
    return elems.get(id);
  };
  let called=0,removed="";
  const win={
    location:{search:query,pathname:"/payment-return.html",hash:""},
    history:{replaceState(_state,_title,newUrl){removed=newUrl;}},
    EdusentiaApi:{verifyBillingPayment:async ref=>{
      called++;assert.equal(ref,valid);if(error)throw error;
      return {ok:true,order:{status:result}};
    }}
  };
  vm.runInNewContext(frontend,{window:win,document:{getElementById:el},URLSearchParams});
  await new Promise(resolve=>setImmediate(resolve));
  return {title:el("edsPaymentTitle").textContent,message:el("edsPaymentMessage").textContent,
    css:el("edsPaymentSymbol").className,retry:el("edsPaymentRetry").hidden,
    called,removed};
}

test("Paystack callback ignores forged or absent references",async()=>{
  for(const q of ["","?reference=bad","?reference=https%3A%2F%2Fevil.invalid"]){
    const d=await browserReturn(q,"paid_awaiting_approval");
    assert.equal(d.called,0);
    assert.equal(d.title,"Check your payment history");
    assert.doesNotMatch(d.css,/success/);
    assert.equal(d.removed,"/payment-return.html");
  }
});
test("Verified payment stays pending admin approval rather than unlocking features",async()=>{
  const d=await browserReturn("?reference="+valid,"paid_awaiting_approval");
  assert.equal(d.called,1);
  assert.match(d.title,/Payment verified/);
  assert.match(d.message,/Super Administrator/);
  assert.match(d.css,/success/);
  assert.equal(d.removed,"/payment-return.html");
});
test("Unconfirmed provider status never claims a completed payment",async()=>{
  const d=await browserReturn("?reference="+valid,"pending_payment");
  assert.match(d.title,/still processing/);
  assert.match(d.message,/Do not pay twice/);
  assert.equal(d.retry,false);
});
test("Expired administrator session does not falsely claim paid",async()=>{
  const d=await browserReturn("?reference="+valid,"",Object.assign(new Error("Unauthorized"),{status:401}));
  assert.match(d.title,/Sign in/);
  assert.doesNotMatch(d.title,/verified/);
  assert.match(d.message,/Do not pay again/);
});
test("An empty or invalid provider state is not treated as success",async()=>{
  const d=await browserReturn("?reference="+valid,"unknown");
  assert.match(d.title,/needs review/);
  assert.match(d.css,/error/);
});
test("Callback page and Worker retain authenticated server-side verification",()=>{
  assert.match(html,/payment-return\.js\?v=/);
  assert.match(html,/api-client\.js/);
  assert.match(html,/meta name="referrer" content="no-referrer"/);
  assert.match(worker,/callback_url:paymentCallbackUrl\(env,request\)/);
  assert.match(worker,/function paymentCallbackUrl\(env:Env,request:Request\)/);
  assert.match(worker,/isAllowedAppOrigin\(env,origin\)/);
  assert.match(worker,/requireSchoolMfa\(ctx\)/);
  assert.match(worker,/confirmPaidOrder\(env,sql,reference\)/);
});
test("Callback URL always uses a trusted application origin and safe relative base",()=>{
  const start=worker.indexOf("function paymentCallbackUrl(");
  const end=worker.indexOf("function emailFor(",start);
  assert.ok(start>=0&&end>start);
  const snippet=worker.slice(start,end).replace("env:Env,request:Request","env,request");
  const isAllowedAppOrigin=(env,origin)=>[env.APP_ORIGIN,...String(env.ADDITIONAL_APP_ORIGINS||"").split(",")].includes(origin);
  const fail=message=>new Error(message);
  const callback=new Function("isAllowedAppOrigin","fail",snippet+"\nreturn paymentCallbackUrl;")(isAllowedAppOrigin,fail);
  const env={APP_ORIGIN:"https://owusuduahephraim1.github.io",
    ADDITIONAL_APP_ORIGINS:"https://app.edusentia.com,https://edusentia-app.pages.dev",
    APP_BASE_PATH:"/Edusentia-Enterprise-Neon-Edition"};
  const request=origin=>({headers:{get:()=>origin}});
  assert.equal(callback(env,request("https://owusuduahephraim1.github.io")),
    "https://owusuduahephraim1.github.io/Edusentia-Enterprise-Neon-Edition/payment-return.html");
  assert.equal(callback(env,request("https://app.edusentia.com")),
    "https://app.edusentia.com/payment-return.html");
  assert.throws(()=>callback(env,request("https://evil.example")),/Unrecognized/);
  assert.throws(()=>callback({...env,APP_BASE_PATH:"//evil.example"},request(env.APP_ORIGIN)),/invalid/);
});

const schoolRef="SFEE-ABC-000001-"+"a".repeat(32);
async function schoolReturn(query,{code="ABC-000001",state="posted",status=200,ref=schoolRef,refunded=0}={}){
  const nodes={},requests=[];
  const el=id=>nodes[id]??={hidden:true,addEventListener(_,fn){this.click=fn;}};
  const win={
    location:{search:query,pathname:"/payment-return"},
    history:{replaceState(_s,_t,url){this.url=url;}},
    EDS_MASTER_CONFIG:{apiBaseUrl:"https://api.example.invalid/"},
    EdusentiaApi:{verifyBillingPayment:()=>requests.push("billing")},
    async fetch(url,options){
      requests.push([url,options.credentials,options.method,JSON.parse(options.body)]);
      return Response.json({code,orders:[{ref,state,amount:"100",receipts:[{receipt:"QA-RCP-1"}],refunded}]},{status});
    }
  };
  vm.runInNewContext(frontend,{window:win,document:{getElementById:el},URLSearchParams,AbortSignal});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(win.history.url,"/payment-return");
  assert.equal(el("edsSubscriptionNote").hidden,true);
  assert.doesNotMatch(el("edsPaymentMessage").textContent,/SFEE-/);
  return {title:el("edsPaymentTitle").textContent,body:el("edsPaymentMessage").textContent,
    retry:el("edsPaymentRetry"),requests};
}
test("school fees use authenticated history and never initiate checkout or subscription verification",async()=>{
  for(const query of ["?reference="+schoolRef,"?trxref="+schoolRef,"?trxref="+schoolRef+"&reference="+schoolRef]){
    const d=await schoolReturn(query+"&status=failed");
    assert.equal(d.title,"School fees received");
    assert.match(d.body,/GHS 1\.00.*QA-RCP-1/);
    assert.deepEqual(d.requests,[["https://api.example.invalid/api/school-fees","include","POST",{op:"list"}]]);
    assert.equal(d.retry.hidden,true);
  }
});
test("no payment confirmation from a foreign, missing, pending, reversed or inaccessible order",async()=>{
  for(const input of [{code:"XYZ-999999"},{ref:"other"},{state:"pending"},{state:"review"},{state:"failed"},{refunded:100},{status:401},{status:403},{status:409},{status:503}]){
    const d=await schoolReturn("?reference="+schoolRef+"&status=success",input);
    assert.doesNotMatch(d.title+d.body,/received|credited|QA-RCP|Upgrade Plan/);
    assert.equal(d.requests.length,1);
  }
});
test("conflicting provider references never trigger either lookup",async()=>{
  for(const query of ["?reference="+valid+"&trxref="+schoolRef,"?reference="+schoolRef+"&reference=bad"]){
    const d=await schoolReturn(query);
    assert.equal(d.title,"Check your payment history");
    assert.equal(d.requests.length,0);
  }
});
