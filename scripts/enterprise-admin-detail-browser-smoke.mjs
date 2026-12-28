// Real Chromium Super Admin record-filter and School Administrator deep-form QA.
// The browser loads the real repository CSS and the platform's real table/filter
// helpers. Every row is synthetic. This does NOT connect to Worker/Neon/accounts.
import {strict as assert} from "node:assert";
import {readFileSync,existsSync,mkdirSync} from "node:fs";
import path from "node:path";
import http from "node:http";
import {chromium} from "playwright";
const dir=path.resolve("frontend"),read=p=>readFileSync(path.join(dir,p),"utf8");
const platformJs=read("platform-saas-admin.js");
const platformHtml=read("platform-saas-admin.html"),schoolHtml=read("index.html");
const sw=read("service-worker.js"),css=read("enterprise-admin-detail.css");
assert.match(platformJs,/function filterPlatformTable\(event\)/);
assert.match(read("tenant-institution-academics-v1.js"),/institution-table-scroll-hint/);
assert.match(platformHtml,/enterprise-admin-detail\.css\?v=20261203-admin-detail-v2/);
assert.match(schoolHtml,/enterprise-admin-detail\.css\?v=20261203-admin-detail-v2/);
assert.match(platformHtml,/platform-saas-admin\.js\?v=platform-licensing-flow-v1/);
assert.match(sw,/edusentia-neon-v58-short-student-aliases-v1/);
assert.match(sw,/enterprise-admin-detail\.css\?v=20261203-admin-detail-v2/);
assert(!css.includes("!important"),"V2 CSS must not use destructive global priority overrides");
assert.equal((platformJs.match(/wire\(\);boot\(\);/g)||[]).length,1,"Expected one protected bootstrap anchor");
const safeScript=platformJs.replace("wire();boot();","window.__EDS_PLATFORM_TABLE_TEST__={table,filterPlatformTable,restorePlatformTableFilters};");
const platformStyles=["style.css","platform-saas-admin.css","platform-r40-mobile.css",
 "workspace-canvas.css","r40-v9.css","platform-r40-v9-mfa-resilience.css",
 "platform-r40-v9-list-resilience.css","enterprise-design-system.css",
 "enterprise-admin-detail.css"];
const tenantStyles=["style.css","r37-final-ui.css","registration-form.css","neon-edition.css",
 "finance-enterprise.css","teacher-planning-library.css","ghana-standards.css",
 "sba-scores.css","enterprise-design-system.css","enterprise-admin-detail.css","enterprise-academic-roles-v3.css","enterprise-finance-family-student-v4.css"];
function links(arr){return arr.map(p=>'<link rel="stylesheet" href="/asset/'+p+'">').join("");}
function platformPage(){return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+links(platformStyles)+'</head>'+
'<body class="eds-enterprise-ui pa-page"><div id="paConsole" class="pa-app">'+
'<aside class="pa-sidebar"><div class="pa-side-brand"><img src="/asset/assets/edusentia-mark.svg" alt=""><div><strong>Edusentia</strong><small>Platform Super Administrator</small></div></div><nav class="pa-nav"><button class="active" type="button"><span class="pa-nav-icon">▦</span>Tenants</button></nav></aside>'+
'<section class="pa-workspace"><header class="pa-topbar"><div class="pa-title"><h2>Tenants</h2><p>Protected tenant administration</p></div></header>'+
'<main id="paContent" class="pa-content"><div class="pa-page-head"><div><h3>Tenants</h3><p>School records, provisioning and lifecycle controls</p></div></div>'+
'<section class="pa-panel"><header class="pa-panel-head"><h4>Active schools</h4></header><div class="pa-panel-body" id="records"></div></section></main>'+
'</section></div><dialog class="pa-modal" id="paModal"><section class="pa-modal-card"><header><h3>Issue licence authorization</h3><button type="button" class="pa-modal-close" aria-label="Close">×</button></header>'+
'<div class="pa-modal-body"><div class="pa-modal-summary"><strong>Synthetic school</strong><span>NIS-000001 · Preview only</span></div><div class="pa-info warning"><strong>Confirm authorization</strong><span>Verify the school and academic period.</span></div>'+
'<form class="pa-form"><div class="pa-form-grid"><label class="pa-field"><span>Coverage starts</span><input type="date"></label><label class="pa-field"><span>Coverage ends</span><input type="date"></label></div>'+
'<label class="pa-field"><span>Authorization note</span><textarea></textarea></label><div class="pa-modal-actions"><button type="button" class="pa-btn ghost">Cancel</button><button type="button" class="pa-primary">Confirm</button></div></form></div></section></dialog></body></html>';}
function schoolPage(){return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+links(tenantStyles)+'</head>'+
'<body class="eds-enterprise-ui"><div id="appShell" class="app-shell"><aside class="sidebar"><div class="sidebar-brand"><img src="/asset/assets/edusentia-mark.svg" alt=""><div><strong>Nipe International School</strong><small>Administration</small></div></div><nav class="nav-list"><button class="nav-item active"><span class="nav-icon">▦</span>Academic configuration</button></nav></aside>'+
'<section class="workspace"><header class="topbar"><div class="topbar-title"><h2>Academic Settings</h2></div></header><main id="content" class="content">'+
'<div class="page-head"><div><h3>Academic configuration</h3><p>School-specific educational standards and programme setup</p></div></div>'+
'<div class="institution-academic-stack"><section class="panel pad institution-academic-panel"><div class="section-title"><div><h4>Programme Levels</h4><p class="help-text">Maintain authorized Senior High School programme levels, subjects and mapping.</p></div></div>'+
'<form class="institution-inline-form form-stack"><h5>Add academic level</h5><div class="form-grid"><label class="field"><span>Programme</span><select><option>General Science</option></select></label><label class="field"><span>Level name</span><input value="SHS 1"></label></div>'+
'<div class="button-row"><button type="button" class="button primary small">Add level</button></div></form>'+
'<div class="table-wrap"><table><thead><tr><th>Programme</th><th>Code</th><th>Level</th><th>Order</th><th>Action</th></tr></thead><tbody><tr><td>General Science</td><td>SCI</td><td>SHS 1</td><td>1</td><td class="row-actions"><button class="button ghost small">Review</button></td></tr></tbody></table></div><p class="institution-table-scroll-hint">Swipe or scroll horizontally to view additional columns and actions.</p></section></div>'+
'</main></section></div></body></html>';}
const server=http.createServer((req,res)=>{
 const url=new URL(req.url||"/","http://localhost");
 if(url.pathname.startsWith("/asset/")){
  const suffix=decodeURIComponent(url.pathname.slice(7)),full=path.resolve(dir,suffix);
  if(!full.startsWith(dir+path.sep)||!existsSync(full)){res.writeHead(404);res.end();return;}
  const kind=full.endsWith(".css")?"text/css":full.endsWith(".svg")?"image/svg+xml":"application/octet-stream";
  res.writeHead(200,{"content-type":kind});res.end(readFileSync(full));return;
 }
 res.writeHead(200,{"content-type":"text/html"});
 res.end(url.pathname==="/platform"?platformPage():schoolPage());
});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
const browser=await chromium.launch({headless:true}),base="http://127.0.0.1:"+server.address().port;
const outdir="artifacts/admin-detail";
mkdirSync(outdir,{recursive:true});
try{
 for(const target of [
   {kind:"platform",width:1366,height:900},
   {kind:"platform",width:390,height:844},
   {kind:"school",width:1366,height:900},
   {kind:"school",width:390,height:844}
 ]){
  const page=await browser.newPage({viewport:{width:target.width,height:target.height}});
  await page.goto(base+"/"+target.kind,{waitUntil:"networkidle"});
  const issues=[];page.on("pageerror",e=>issues.push(e.message));
  if(target.kind==="platform"){
    await page.addScriptTag({content:safeScript});
    await page.evaluate(()=>{
      const headers=["School","Tenant","Status","Actions"];
      const data=["Nipe International School","Ashanti Basic School","Cape Coast Academy",
         "Tema Secondary School","Accra Learning Centre"];
      const rows=data.map((name,i)=>'<tr><td>'+name+'</td><td>QA-00'+(i+1)+'</td><td><span class="pa-badge active">Active</span></td><td><button type="button" class="pa-btn small secondary" data-action="inspect" data-id="'+i+'">Inspect</button></td></tr>');
      const root=document.querySelector("#records");
      window.__ADMIN_TABLE_HEADERS=headers;window.__ADMIN_TABLE_ROWS=rows;
      root.innerHTML=window.__EDS_PLATFORM_TABLE_TEST__.table(headers,rows);
      const input=root.querySelector("[data-pa-table-query]");
      root.addEventListener("input",window.__EDS_PLATFORM_TABLE_TEST__.filterPlatformTable);
      root.addEventListener("click",e=>{const b=e.target.closest("[data-action]");if(b)window.__lastClicked=b.dataset.id;});
    });
    const hint=page.locator(".pa-table-scroll-hint");
    assert.equal(await hint.isVisible(),target.width===390,"Mobile platform table scroll guidance visibility");
    const search=page.locator("[data-pa-table-query]");
    assert.equal(await search.count(),1,"Large platform table must have a search control");
    assert.equal(await page.locator(".pa-table tbody > tr:not([hidden])").count(),5);
    await search.fill("cape coast");
    assert.equal(await page.locator(".pa-table tbody > tr:not([hidden])").count(),1,"Find record must filter locally");
    assert.match(await page.locator("[data-pa-table-count]").textContent(),/Showing 1 of 5/);
    // The control plane refreshes periodically. A search must be restored
    // without sending its text to any backend or losing existing row actions.
    await page.evaluate(()=>{
      document.querySelector("#records").innerHTML=
        window.__EDS_PLATFORM_TABLE_TEST__.table(window.__ADMIN_TABLE_HEADERS,window.__ADMIN_TABLE_ROWS);
      window.__EDS_PLATFORM_TABLE_TEST__.restorePlatformTableFilters();
    });
    assert.equal(await page.locator("[data-pa-table-query]").inputValue(),"cape coast");
    assert.equal(await page.locator(".pa-table tbody > tr:not([hidden])").count(),1,
      "Search must remain active across a safe client-side table rerender");
    await page.locator(".pa-table tbody > tr:not([hidden]) [data-action=inspect]").click();
    assert.equal(await page.evaluate(()=>window.__lastClicked),"2","Filtering must preserve delegated actions");
    await search.fill("unknown district");
    assert.equal(await page.locator(".pa-table tbody > tr:not([hidden])").count(),0);
    assert.equal(await page.locator("[data-pa-table-no-matches]").isVisible(),true);
    await search.fill("");
    assert.equal(await page.locator(".pa-table tbody > tr:not([hidden])").count(),5,"Clearing query restores all records");
    await page.evaluate(()=>{
      const rows=window.__ADMIN_TABLE_ROWS;
      document.querySelector("#records").innerHTML=window.__EDS_PLATFORM_TABLE_TEST__.table(
        window.__ADMIN_TABLE_HEADERS,[...rows,...rows.slice(0,2)]);
      window.__EDS_PLATFORM_TABLE_TEST__.restorePlatformTableFilters();
    });
    const pages=page.locator("[data-pa-pages]");
    const visibleRows=page.locator(".pa-table tbody > tr:not([hidden])");
    assert.equal(await visibleRows.count(),6);
    await pages.getByText("Next").click();
    assert.equal(await visibleRows.count(),1);
    await search.fill("Cape Coast");
    assert.equal(await visibleRows.count(),1);
    assert.match(await visibleRows.innerText(),/Cape Coast Academy/);
    await search.fill("");
    assert.equal(await visibleRows.count(),6);
    await page.locator("#paModal").evaluate(el=>el.showModal());
    const modal=await page.locator("#paModal .pa-modal-body").evaluate(el=>{
      const rect=el.getBoundingClientRect(),inputs=[...el.querySelectorAll(".pa-form-grid .pa-field")];
      return {width:rect.width,grid:getComputedStyle(el.querySelector(".pa-form-grid")).gridTemplateColumns,
        formInputs:inputs.map(x=>x.getBoundingClientRect().x)};
    });
    assert(modal.width>=250,"Modal must remain usable");
    if(target.width===390)assert(Math.abs(modal.formInputs[0]-modal.formInputs[1])<2,"Mobile modal fields must stack");
    await page.locator("#paModal").evaluate(el=>el.close());
  }else{
    const result=await page.evaluate(()=>{
      const form=document.querySelector(".institution-inline-form"),rect=form.getBoundingClientRect();
      return {radius:getComputedStyle(form).borderTopLeftRadius,
        panel:getComputedStyle(document.querySelector(".institution-academic-panel")).borderTopLeftRadius,
        fieldX:[...form.querySelectorAll(".form-grid .field")].map(e=>e.getBoundingClientRect().x),
        tableScrollable:document.querySelector(".institution-academic-panel .table-wrap").scrollWidth>=document.querySelector(".institution-academic-panel .table-wrap").clientWidth};
    });
    assert(parseFloat(result.radius)>=12,"School academic form must have professional geometry");
    assert(parseFloat(result.panel)>=12,"School academic panel must have consistent geometry");
    assert(result.tableScrollable,"School academic table needs contained scrolling");
    assert.equal(await page.locator(".institution-table-scroll-hint").isVisible(),
      target.width===390,"Mobile school academic table scroll guidance visibility");
    if(target.width===390)assert(Math.abs(result.fieldX[0]-result.fieldX[1])<2,"Mobile school academic fields must stack");
  }
  const overflow=await page.evaluate(()=>({width:document.documentElement.scrollWidth,viewport:innerWidth}));
  assert(overflow.width<=overflow.viewport+3,target.kind+" "+target.width+"px overflows document: "+JSON.stringify(overflow));
  assert.deepEqual(issues,[],"No page errors allowed");
  await page.screenshot({path:path.join(outdir,target.kind+"-"+target.width+".png"),fullPage:true});
  console.log("PASS admin-detail "+target.kind+" "+target.width+"px: tables/forms, actions, no overflow");
  await page.close();
 }
 console.log("PASS Phase 2 admin-detail responsive UI and real table search");
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
