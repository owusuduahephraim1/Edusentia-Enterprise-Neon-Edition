// Phase 4: actual Accounts Office tab logic + synthetic read-only Family/Student UI.
// No production URL, credential, payment, result, or school database is accessed.
import assert from "node:assert/strict";
import {readFileSync,existsSync,mkdirSync} from "node:fs";
import path from "node:path";
import http from "node:http";
import {chromium} from "playwright";
const root=path.resolve("frontend"),read=f=>readFileSync(path.join(root,f),"utf8");
const index=read("index.html"),sw=read("service-worker.js"),finance=read("finance-accounts.js");
const css=read("enterprise-finance-family-student-v4.css"),app=read("app.js");
const studentSource=read("tenant-student-portal-v2.js");
const studentStyleMarker="style.textContent = "+String.fromCharCode(96);
const studentRuntimeCss=studentSource.split(studentStyleMarker)[1]
  ?.split(String.fromCharCode(96)+";")[0];
assert(studentRuntimeCss?.includes(".student-portal-metrics"),
  "QA requires real student portal runtime CSS, not a visually incomplete synthetic mock");

for(const file of ["finance-accounts.js?v=20261203-family-finance-v4",
  "enterprise-finance-family-student-v4.css?v=20261203-family-finance-v4",
  "app.js?v=20261203-mobile-nav-v6"]){
  assert(index.includes(file),"Missing Phase 4 HTML reference: "+file);
  assert(sw.includes("./"+file),"Missing Phase 4 PWA entry: "+file);
}
assert.match(sw,/edusentia-neon-v57-student-directory-full-height-v1/);
assert.match(finance,/role="tablist"/);
assert.match(app,/eds-family-children-head/);
assert(!css.includes("!important"),"Phase 4 styling must not rely on high-priority global overrides");
const sheets=["style.css","r37-final-ui.css","neon-edition.css","finance-enterprise.css",
  "enterprise-design-system.css","enterprise-admin-detail.css",
  "enterprise-academic-roles-v3.css","enterprise-finance-family-student-v4.css"];
const links=sheets.map(f=>'<link rel="stylesheet" href="/asset/'+f+'">').join("");
const shell=(body,title)=>'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+links+'</head>'+
 '<body class="eds-enterprise-ui"><div id="appShell" class="app-shell"><aside class="sidebar" id="sidebar">'+
 '<div class="sidebar-brand"><img src="/asset/assets/edusentia-mark.svg" alt="Original Edusentia E"><div><strong>Edusentia</strong><small>School portal</small></div></div>'+
 '<nav class="nav-list" id="mainNav"><button class="nav-item active"><span class="nav-icon">▦</span><span class="nav-label">'+title+'</span></button></nav></aside>'+
 '<section class="workspace"><header class="topbar"><div class="topbar-title"><h2>'+title+'</h2></div></header>'+
 '<main class="content" id="content">'+body+'</main></section></div></body></html>';
const familyDashboard=()=>
 '<div class="page-head eds-family-dashboard-head"><div><h3>Parent and Guardian Dashboard</h3><p>Linked children and published academic records</p></div>'+
 '<div class="page-actions"><button class="button primary" type="button">My Children</button></div></div>'+
 '<section class="stat-grid">'+["My Children","Published Reports","Unread Notifications","Average"].map((label,i)=>
 '<article class="stat-card"><span class="stat-icon blue">◉</span><div><span>'+label+'</span><strong>'+["2","3","1","78.5%"][i]+'</strong></div></article>').join("")+'</section>'+
 '<div class="grid two"><section class="panel"><div class="panel-header"><h3>Current Academic Period</h3></div><div class="panel-body"><div class="metric-row"><div class="metric"><span>Term</span><strong>Term 1</strong></div><div class="metric"><span>Published</span><strong>3</strong></div></div></div></section>'+
 '<section class="panel"><div class="panel-header"><h3>Latest Published Results</h3></div><div class="panel-body"><div class="bar-list"><div class="bar-item"><label>Basic 3</label><div class="bar-track"><span style="width:78%"></span></div><b>78%</b></div></div></div></section></div>';
const familyChildren=()=>
 '<div class="page-head eds-family-children-head"><div><h3>My Children</h3><p>Published academic records for linked students.</p></div></div>'+
 '<div class="grid two" id="childrenGrid">'+["Synthetic Learner A","Synthetic Learner B"].map(name=>
 '<section class="panel"><div class="panel-header"><div class="cell-copy"><strong>'+name+'</strong><small>STU-TEST • Basic 3</small></div></div>'+
 '<div class="panel-body"><div class="diff-row"><span><strong>Term 1</strong><small>2026/2027 • 78.5%</small></span>'+
 '<div class="button-row"><button type="button" class="button outline small">View report</button></div></div></div></section>').join("")+'</div>';
const familyFees=()=>
 '<div class="finance-workspace"><div class="page-head"><div><h3>My Children - Fees</h3><p>Read-only live fee information from the school finance ledger</p></div></div>'+
 '<div class="grid two"><section class="panel"><div class="panel-header"><div><h3>Synthetic Learner A</h3><p>STU-TEST • Basic 3</p></div><div class="button-row"><button class="button secondary small">Full statement</button><button class="button ghost small">A6 summary</button></div></div>'+
 '<div class="panel-body"><div class="finance-metrics compact"><div class="finance-metric"><span>Outstanding</span><strong>GHS 50.00</strong></div><div class="finance-metric"><span>Financial clearance</span><strong>Clear</strong></div></div>'+
 '<div class="finance-table-scroll small"><table><thead><tr><th>Year</th><th>Term</th><th>Class</th><th>Fee</th><th>Paid</th><th>Balance</th><th>Status</th></tr></thead><tbody><tr><td>2026/2027</td><td>Term 1</td><td>Basic 3</td><td>GHS 100.00</td><td>GHS 50.00</td><td>GHS 50.00</td><td>Partial</td></tr></tbody></table></div></div></section></div></div>';
const studentPortal=()=>
 '<div class="finance-workspace student-portal-workspace">'+
 '<section class="student-portal-hero"><div class="student-portal-avatar">SL</div><div class="student-portal-hero-copy"><h3>Synthetic Learner</h3><p>Your secure academic and school account workspace</p><div class="student-portal-hero-meta"><span class="student-portal-chip">Basic 3</span><span class="student-portal-chip">STU-TEST</span></div></div><div class="student-portal-period"><strong>2026/2027</strong><span>Term 1</span></div></section>'+
 '<div class="student-portal-metrics">'+[["Attendance","92%"],["Current class","Basic 3"],["Outstanding fees","GHS 50.00"],["Unread notifications","2"]].map(([a,b])=>'<div class="student-portal-metric"><span>'+a+'</span><strong>'+b+'</strong><small>Current school records</small></div>').join("")+'</div>'+
 '<div class="student-portal-grid"><section class="student-portal-panel"><div class="student-portal-panel-head"><div><h4>Quick access</h4><p>Open the records you use most often.</p></div></div><div class="student-portal-panel-body"><div class="student-portal-actions">'+
 ["Results","Timetable","Attendance","Fees","Profile","Messages"].map(v=>'<button type="button" class="student-portal-action"><strong>'+v+'</strong><span>View your '+v.toLowerCase()+'</span></button>').join("")+'</div></div></section>'+
 '<section class="student-portal-panel"><div class="student-portal-panel-head"><div><h4>Latest published result</h4><p>Your most recent approved academic record.</p></div></div><div class="student-portal-panel-body">'+
 '<div class="student-portal-result-card"><div><h4>Term 1 · 2026/2027</h4><p>Published report</p></div><div class="student-portal-result-score"><strong>78.5%</strong><span>Average</span></div><button class="button primary small">View</button></div></div></section></div>'+
 '<section class="student-portal-panel"><div class="student-portal-panel-head"><div><h4>Results by subject</h4><p>Read-only published results</p></div></div><div class="student-portal-table-scroll"><table><thead><tr><th>Subject</th><th>Total</th><th>Grade</th><th>Remark</th></tr></thead><tbody><tr><td>Computing</td><td>78.5</td><td>1</td><td>Good</td></tr></tbody></table></div></section></div>';
const htmlFor=type=>type==="accounts"?shell('<div id="financeDialogBody"></div>',"Accounts Office"):
 type==="guardian"?shell(familyDashboard(),"Parent / Guardian"):
 type==="children"?shell(familyChildren(),"My Children"):
 type==="fees"?shell(familyFees(),"Parent fees"):shell(studentPortal(),"Student Portal");
const server=http.createServer((req,res)=>{
 const u=new URL(req.url||"/","http://127.0.0.1");
 if(u.pathname.startsWith("/asset/")){
  const name=decodeURIComponent(u.pathname.slice("/asset/".length)),full=path.resolve(root,name);
  if(!full.startsWith(root+path.sep)||!existsSync(full)){res.writeHead(404);res.end();return}
  res.writeHead(200,{"content-type":name.endsWith(".css")?"text/css":name.endsWith(".svg")?"image/svg+xml":"application/octet-stream"});
  res.end(readFileSync(full));return;
 }
 const type=u.searchParams.get("view")||"accounts";
 res.writeHead(200,{"content-type":"text/html; charset=utf-8"});res.end(htmlFor(type));
});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
const base="http://127.0.0.1:"+server.address().port;
mkdirSync("artifacts/finance-family-student",{recursive:true});
const browser=await chromium.launch({headless:true});
try{
 for(const type of ["accounts","guardian","children","fees","student"]){
 for(const width of [1366,390]){
  const page=await browser.newPage({viewport:{width,height:width===390?844:900}});
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.goto(base+"/?view="+type,{waitUntil:"networkidle"});
  if(type==="student"){
    // Production student portal injects this stylesheet after the main shell.
    await page.addStyleTag({content:studentRuntimeCss});
  }
  if(type==="accounts"){
    await page.evaluate(()=>{
      const calls=[];window.TEST_READ_CALLS=calls;
      const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
      const S={role:"accounts_office",tab:"overview",boot:{academic_years:[],terms:[],classes:[]},yearId:"",termId:"",classId:""};
      window.EdusentiaFinanceRuntime={
        S,byId:id=>document.getElementById(id),esc,attr:esc,money:n=>"GHS "+Number(n||0).toFixed(2),
        date:v=>String(v||""),statusLabel:v=>String(v||"").replaceAll("_"," "),
        statusClass:()=>"",notify:()=>{},register:()=>{},heading:()=>{},
        termsForYear:()=>[],options:()=>"",hasFeature:()=>false,schoolName:()=>"Synthetic School",
        friendly:e=>e?.message||String(e),metric:(label,value)=>'<div class="finance-metric"><span>'+esc(label)+'</span><strong>'+esc(value)+'</strong></div>',
        rpc:async(name)=>{
          calls.push(name);
          if(name==="finance_session_capabilities")return {fee_collect:true};
          if(name==="finance_accounts_console")return {metrics:{expected:5000,collected:2000,outstanding:3000,fully_paid:3,partial_paid:4,unpaid:5},
             statements:[{student:"Synthetic Learner A",admission_no:"TEST-001",class_name:"Basic 3",term_name:"Term 1",due:300,paid:150,balance:150,status:"partial"}]};
          if(name==="finance_payment_register")return {rows:[]};
          if(name==="finance_payment_candidates")return {students:[]};
          throw Error("Unexpected endpoint: "+name);
        }
      };
    });
    await page.addScriptTag({content:finance});
    await page.evaluate(()=>window.EdusentiaFinanceAccounts.render());
    const tabs=page.locator('[data-finance-tab]');
    assert.equal(await tabs.count(),3);
    assert.equal(await page.locator('[role=tablist]').count(),1);
    assert.equal(await page.locator('[data-finance-tab=overview]').getAttribute("aria-selected"),"true");
    await page.locator('[data-finance-tab=overview]').focus();
    await page.keyboard.press("ArrowRight");
    await page.locator('[data-finance-tab=payments][aria-selected=true]').waitFor();
    assert.equal(await page.locator('[data-finance-tab=payments]').evaluate(el=>el===document.activeElement),true);
    assert.equal(await page.locator('[data-finance-tab=payments]').getAttribute("tabindex"),"0");
    assert.equal(await page.locator('[data-finance-tab=overview]').getAttribute("tabindex"),"-1");
    await page.keyboard.press("Home");
    await page.locator('[data-finance-tab=overview][aria-selected=true]').waitFor();
    await page.locator('[data-finance-tab=overview]').click();
    assert.equal(await page.locator('.finance-metric').count(),6,"All financial metrics retained");
    const calls=await page.evaluate(()=>window.TEST_READ_CALLS);
    assert(calls.every(x=>["finance_session_capabilities","finance_accounts_console","finance_payment_register"].includes(x)),
      "Synthetic QA must not perform any finance mutation RPC");
    assert.equal(await page.locator(".finance-table-scroll table").count(),1);
  }
  if(type==="student"){
    assert.equal(await page.locator(".student-portal-action").count(),6);
    assert.equal(await page.locator(".student-portal-metric").count(),4);
    assert.equal(await page.locator(".student-portal-result-card").count(),1);
    const metricTextFit=await page.locator(".student-portal-metric").evaluateAll(
      cards=>cards.every(card=>card.scrollWidth<=card.clientWidth+3));
    assert.equal(metricTextFit,true,"Student metric text must stay within each card");
  }
  if(type==="children")assert.equal(await page.locator("#childrenGrid>.panel").count(),2);
  if(type==="guardian")assert.equal(await page.locator(".eds-family-dashboard-head").count(),1);
  if(type==="fees")assert.equal(await page.locator(".finance-metrics.compact .finance-metric").count(),2);
  const visual=await page.evaluate(()=>{
    const d=document.documentElement;
    const card=document.querySelector(".finance-metric,.student-portal-metric,#childrenGrid>.panel,.stat-card");
    return {documentWidth:d.scrollWidth,screen:innerWidth,cardRadius:parseFloat(getComputedStyle(card).borderTopLeftRadius),
      cssLoaded:!![...document.styleSheets].find(s=>s.href?.includes("enterprise-finance-family-student-v4.css"))};
  });
  assert(visual.cssLoaded,"Phase 4 CSS is missing "+type);
  assert(visual.cardRadius>=12,"Card styling absent "+type);
  assert(visual.documentWidth<=visual.screen+3,"Page-level horizontal overflow "+type+" "+width+": "+JSON.stringify(visual));
  assert.deepEqual(errors,[],"No page runtime errors "+type);
  await page.screenshot({path:"artifacts/finance-family-student/"+type+"-"+width+".png",fullPage:true});
  console.log("PASS Phase 4 "+type+" "+width+"px, no overflow or unexpected mutations");
  await page.close();
 }
 }
 console.log("PASS 10 Finance/Guardian/Student desktop/mobile cases, actual keyboard tabs, isolated synthetic read-only data");
}finally{await browser.close();await new Promise(resolve=>server.close(resolve))}
