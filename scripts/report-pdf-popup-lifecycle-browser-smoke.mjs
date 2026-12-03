// Chromium regression: production preview functions must retain an error popup,
// and a successful generated PDF must offer a usable Save action.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import http from "node:http";
import {chromium} from "playwright";

const full=readFileSync("frontend/parity-reports.js","utf8");
const start=full.indexOf("  function reportPreviewWindow(popup){");
const end=full.indexOf("  // ---------- Reports ----------",start);
assert(start>=0&&end>start,"Report preview production functions missing");
const implementation=full.slice(start,end);
const client=[
  'window.EdusentiaShell={state:{boot:{tenant:{name:"NIPE INTERNATIONAL SCHOOL"}}}};',
  'window.__toastMessages=[];',
  'window.EdusentiaNotify=(title,message,kind)=>window.__toastMessages.push({title,message,kind});',
  'const safeName=name=>String(name||"report").replace(/[^a-z0-9._-]/gi,"-");',
  'const friendly=err=>err?.message||String(err);',
  'const showMessage=(id,message)=>{window.__inlineError=message};',
  'const downloadBlob=async(name,blob)=>{window.__savedPdf={name,size:blob.size};return{saved:true}};',
  'const api=()=>({});',
  'const certified=async()=>({report:{id:"22222222-2222-4222-8222-222222222222",report_number:"NIS-TEST-001"},student:{class_name:"Basic 3"}});',
  implementation,
  'window.qaOpenReport=async mode=>{',
  'window.EdusentiaReportTemplate={generate:async()=>{',
  'if(mode==="error")throw new Error("Uploaded Basic 1–6 template is unavailable in protected storage");',
  'return new Blob(["%PDF-1.4\\n1 0 obj << >> endobj\\n%%EOF"],{type:"application/pdf"});',
  '}};',
  'await openPrintableReport({report:{id:"22222222-2222-4222-8222-222222222222"}});',
  '};',
  'document.getElementById("open").onclick=()=>window.qaOpenReport(window.__nextMode||"error");'
].join("\n");
const pageHtml='<!doctype html><html><head><title>Report popup lifecycle test</title></head><body>'+
  '<button id="open" type="button">Open report preview</button><script>'+
  client.replaceAll("</script>","<\\/script>")+'</script></body></html>';
const server=http.createServer((req,res)=>{
 res.writeHead(200,{"content-type":"text/html; charset=utf-8"});res.end(pageHtml);
});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
const browser=await chromium.launch({headless:true});
try{
 const context=await browser.newContext({acceptDownloads:true});
 const page=await context.newPage();
 const errors=[];page.on("pageerror",e=>errors.push(String(e)));
 await page.goto("http://127.0.0.1:"+server.address().port);
 let pending=page.waitForEvent("popup");
 await page.evaluate(()=>{window.__nextMode="error"});
 await page.locator("#open").click();
 let popup=await pending;
 await popup.getByText("This report could not be prepared.",{exact:false}).waitFor({state:"visible",timeout:10000});
 assert(!popup.isClosed(),"A failed report must leave its error page open");
 const explanation=await popup.locator("#reportPreviewMessage").innerText();
 assert.match(explanation,/This report could not be prepared/);
 assert.match(explanation,/Uploaded Basic 1–6 template is unavailable/);
 assert.match(explanation,/School Settings/);
 assert.equal(await popup.locator("#reportPdfFrame").isVisible(),false);
 const notify=await page.evaluate(()=>window.__toastMessages);
 assert.equal(notify.at(-1).kind,"error");
 assert.match(notify.at(-1).message,/unavailable/);
 await popup.close();
 pending=page.waitForEvent("popup");
 await page.evaluate(()=>{window.__nextMode="ok"});
 await page.locator("#open").click();
 popup=await pending;
 await popup.locator("#reportPreviewSave").waitFor({state:"visible"});
 assert(!popup.isClosed(),"Successful PDF viewer must remain open");
 assert.equal(await popup.locator("#reportPdfFrame").isVisible(),true);
 await popup.locator("#reportPreviewSave").click();
 assert.match(await popup.locator("#reportPreviewMessage").innerText(),/saved or download started/i);
 const saved=await page.evaluate(()=>window.__savedPdf);
 assert.equal(saved.name,"NIS-TEST-001.pdf");
 assert(saved.size>10);
 assert.deepEqual(errors,[]);
 console.log("PASS report PDF failure persists with visible explanation and successful Save PDF works without blob URL popup navigation");
 await popup.close();await context.close();
}finally{
 await browser.close();
 await new Promise(resolve=>server.close(resolve));
}
