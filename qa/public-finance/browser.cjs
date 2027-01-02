const {chromium}=require('playwright');
const fs=require('node:fs'),assert=require("node:assert/strict");
const fixture=fs.readFileSync("scripts/school-workspace-smoke.mjs","utf8").split("function fixtures(){")[1].split("async function checkPageEnd")[0];
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_BIN});
 try{
 for(const width of [390,1440]){
 const page=await browser.newPage({viewport:{width,height:900}});
 page.setDefaultTimeout(5000);
 const errors=[];
 page.on("pageerror",e=>errors.push(e.message));
 await page.addInitScript({content:"(()=>{"+fixture.trim()+")()"});
 await page.route('**/*',async r=>{
   const url=new URL(r.request().url()),f=url.pathname.slice(1);
   if(url.hostname==="school.invalid"&&f==="assets/vendor/jszip-3.10.1.min.js")return r.fulfill({body:fs.readFileSync('frontend/'+f),contentType:"text/javascript"});
   if(url.hostname!=="school.invalid"||!/^[a-z0-9-]+\.(css|html|js)$/i.test(f))return r.abort();
   let body="";
   if(!f.endsWith('.js')||['app.js','parity-common.js','guardian-workspace.js','public-finance.js','tenant-accountant-dashboard-v1.js','tenant-accountant-parent-follow-up-v1.js','ghana-standards.js'].includes(f)){
    if(!fs.existsSync('frontend/'+f))return r.abort();
    body=fs.readFileSync('frontend/'+f,'utf8');
   }
   if(f==='app.js')body=body.split('  if("serviceWorker" in navigator){')[0]+'  window.qaNav=renderNav;})();';
   return r.fulfill({body,contentType:f.endsWith('.js')?'text/javascript':f.endsWith('.css')?'text/css':'text/html'});
 });
 await page.goto('https://school.invalid/index.html');
 await page.evaluate(()=>{
  qaStart();
  const h=EdusentiaShell;
  h.state.boot.tenant.verified_ownership="government";h.state.boot.tenant.institution_type="basic_jhs";
  h.state.session.membership.role="accountant";window.calls=[];
  EdusentiaApi.publicFunds=async p=>{
   calls.push(p);
   if(p.op!=="list")return {id:"001"};
   return {total:1,pending:1,unmatched:0,approved:{grant:3000,pta:4000,budget:1000,expense:200},rows:[{mine:false,id:"001",purpose:"Materials <img onerror=bad()>",fund:"Capitation",kind:"grant",reference:"QAG001",amount:500,state:"pending"}]};
  };
  qaNav();return h.navigate("dashboard");
 });
 await page.waitForSelector(".pf-stats");
 assert.match(await page.locator(".pf-stats").innerText(),/2,800\.00/);
 assert.equal(await page.locator(".pf-rows img").count(),0);
 assert.doesNotMatch(await page.locator("#mainNav").innerText(),/Fee Payments|Financial Holds|Online Payments|Fee Statements/);
 await page.locator('[data-view="funds_collection"]').evaluate(b=>b.click());
 await page.locator(".pf-entry summary").click();
 assert.equal(await page.locator(".pf option").filter({hasText:"Free SHS"}).count(),0);
 assert.equal(await page.locator(".pf-entry [name=authority]").isVisible(),true);
 for(const [k,v] of Object.entries({purpose:"Library materials",reference:"QA001",authority:"QA-AUTH-123",amount:"35.25"}))await page.fill('.pf-entry [name='+k+']',v);
 await page.click('.pf-entry button');
 await page.getByText('Sent for independent review.').waitFor();
 assert.equal(await page.evaluate(()=>calls.find(x=>x.op==="record").amount),"35.25");
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 await page.evaluate(()=>{EdusentiaShell.state.session.membership.role="principal";qaNav();return EdusentiaShell.navigate("funds_review")});
 await page.click('[data-act=approve]');
 await page.fill('[name=note]',"Checked on paper");
 await page.click(".pf-dialog .pf-primary");
 assert.equal(await page.evaluate(()=>calls.filter(x=>x.op==="approve").length),1);
 const download=page.waitForEvent("download");await page.click('[data-act=export]');assert.match((await download).suggestedFilename(),/\.csv$/);
 const excel=page.waitForEvent("download");await page.click('[data-act=excel]');
 const file=await excel;assert.match(file.suggestedFilename(),/\.xlsx$/);
 const bytes=fs.readFileSync(await file.path());
 assert.equal(bytes.subarray(0,2).toString(),"PK");
 assert.ok(bytes.includes(Buffer.from("xl/worksheets/sheet1.xml")));
 const flags=await page.evaluate(()=>{
  const h=EdusentiaShell;
  function has(role,sector,id){h.state.session.membership.role=role;h.state.boot.tenant.verified_ownership=sector;return h.orderedNavItems().some(x=>x.id===id)}
  return [has("parent_guardian","government","family_fees"),has("system_admin","government","school_payments"),has("system_admin","private","school_payments"),has("parent_guardian","private","family_fees"),has("accountant","private","funds_grant"),EdusentiaAccountant.owns("accountant")];
 });
 assert.deepEqual(flags,[false,false,true,true,false,true]);
 assert.deepEqual(errors,[]);
 console.log('PASS public/private school finance and navigation',width);
 await page.close();
 }
 await require("./registration.cjs")(browser);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
