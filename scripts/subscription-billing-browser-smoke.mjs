// Synthetic-only checkout return-page verification using real Chromium.
// Deliberately does not contact Paystack, any Edusentia API, or any school DB.
import {strict as assert} from "node:assert";
import {createServer} from "node:http";
import {readFileSync,mkdirSync,existsSync} from "node:fs";
import path from "node:path";
import {chromium} from "playwright";

const dir=path.resolve("frontend"),files=new Set([
  "payment-return.html","payment-return.css","payment-return.js","api-client.js",
  "config.js","assets/edusentia-mark.svg"
]);
const ref="EDS-11111111-1111-4111-8111-111111111111";
const mime=name=>name.endsWith(".html")?"text/html; charset=utf-8":
  name.endsWith(".css")?"text/css":name.endsWith(".svg")?"image/svg+xml":"text/javascript";
const server=createServer((req,res)=>{
  const name=decodeURIComponent(new URL(req.url||"/","http://localhost").pathname).replace(/^\/+/,"");
  if(!files.has(name)){res.writeHead(404);res.end("Not found");return;}
  const filename=path.resolve(dir,name);
  if(!filename.startsWith(dir+path.sep)||!existsSync(filename)){res.writeHead(404);res.end("Not found");return;}
  res.writeHead(200,{"content-type":mime(name),"cache-control":"no-store"});
  res.end(readFileSync(filename));
});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
const base="http://127.0.0.1:"+server.address().port;
const browser=await chromium.launch({headless:true});
const out="artifacts/subscription-billing";mkdirSync(out,{recursive:true});
const feeRef="SFEE-ABC-000001-"+"a".repeat(32);
const cases=[
 {id:"fee-posted-mobile",width:390,height:844,fee:"posted",heading:/School fees received/,css:/success/,verify:0},
 {id:"fee-posted-desktop",width:1366,height:900,fee:"posted",heading:/School fees received/,css:/success/,verify:0},
 {id:"fee-pending-mobile",width:320,height:760,fee:"pending",heading:/School payment processing/,css:/pending/,verify:0},
 {id:"verified-desktop",width:1366,height:900,providerStatus:"paid_awaiting_approval",heading:/Payment verified/,css:/success/,verify:1},
 {id:"verified-mobile",width:390,height:844,providerStatus:"paid_awaiting_approval",heading:/Payment verified/,css:/success/,verify:1},
 {id:"pending-mobile",width:390,height:844,providerStatus:"pending_payment",heading:/Payment still processing/,css:/pending/,verify:1},
 {id:"approval-mobile",width:390,height:844,providerStatus:"activation_issued",heading:/Activation code issued/,css:/success/,verify:1},
 {id:"invalid-reference-mobile",width:390,height:844,invalid:true,heading:/Check your payment history/,css:/pending/,verify:0},
 {id:"expired-session-mobile",width:390,height:844,providerStatus:"paid_awaiting_approval",unauthenticated:true,heading:/Sign in to check payment/,css:/pending/,verify:1}
];
try{
 for(const c of cases){
  const page=await browser.newPage({viewport:{width:c.width,height:c.height}});
  const pageErrors=[],network=[];
  page.on("pageerror",error=>pageErrors.push(error.message));
  await page.route("**/api/billing/verify",async route=>{
    const req=route.request();network.push(req.method());
    const headers={
      "access-control-allow-origin":base,
      "access-control-allow-credentials":"true",
      "access-control-allow-methods":"POST,OPTIONS",
      "access-control-allow-headers":"content-type,accept",
      "content-type":"application/json"
    };
    if(req.method()==="OPTIONS")return route.fulfill({status:204,headers,body:""});
    const status=c.unauthenticated?401:200;
    return route.fulfill({status,headers,body:JSON.stringify(status===401?
      {error:{code:"unauthenticated",message:"Sign in is required"}}:
      {ok:true,order:{status:c.providerStatus}})});
  });
  const feeRequests=[];
  await page.route("**/api/school-fees",async route=>{
    const req=route.request();
    const headers={"access-control-allow-origin":base,"access-control-allow-credentials":"true",
      "access-control-allow-methods":"POST,OPTIONS","access-control-allow-headers":"content-type,accept"};
    if(req.method()==="OPTIONS")return route.fulfill({status:204,headers,body:""});
    feeRequests.push(req.postDataJSON());
    return route.fulfill({headers,json:{code:"ABC-000001",orders:[{ref:feeRef,amount:"100",state:c.fee,receipts:[{receipt:"QA-RECEIPT"}]}]}});
  });
  const reference=c.fee?feeRef:c.invalid?"invalid":ref;
  await page.goto(base+"/payment-return.html?reference="+reference,{waitUntil:"networkidle"});
  await page.waitForFunction(pattern=>new RegExp(pattern).test(document.getElementById("edsPaymentTitle")?.textContent||""),c.heading.source);
  const displayed=await page.locator("#edsPaymentTitle").textContent();
  assert.match(displayed,c.heading,c.id);
  const icon=await page.locator("#edsPaymentSymbol").getAttribute("class");
  assert.match(icon,c.css,c.id);
  assert.equal(page.url().includes("reference="),false,"Payment ref must be cleared from browser URL");
  assert.equal(network.filter(method=>method==="POST").length,c.verify,"Independent payment verification count for "+c.id);
  assert.deepEqual(feeRequests,c.fee?[{op:"list"}]:[]);
  if(c.fee){
    const visible=await page.locator("body").innerText();
    assert.doesNotMatch(visible,/Upgrade Plan|subscription|activation code/i);
    assert.equal(visible.includes("QA-RECEIPT"),c.fee==="posted");
  }
  const exceeds=await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+1);
  assert.equal(exceeds,false,"Unexpected horizontal overflow for "+c.id);
  assert.deepEqual(pageErrors,[],"Unexpected Chromium errors for "+c.id);
  if(c.providerStatus==="pending_payment")assert.equal(await page.locator("#edsPaymentRetry").isVisible(),true);
  await page.screenshot({path:path.join(out,c.id+".png"),fullPage:true});
  await page.close();
 }
 console.log("Subscription return Chromium smoke PASS: verified, pending, approval, invalid, expired-session desktop/mobile states. No provider or tenant requests.");
}finally{
 await browser.close();
 await new Promise(resolve=>server.close(resolve));
}
