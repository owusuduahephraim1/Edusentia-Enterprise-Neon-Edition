// Edusentia Enterprise Design System v1: real Chromium visual/layout smoke.
// Uses synthetic data only, the *actual CSS order* and official original E SVG.
// Does not sign into any school, call a Worker, or touch Neon student data.
import { strict as assert } from "node:assert";
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import http from "node:http";
import { chromium } from "playwright";

const dir=path.resolve("frontend");
const read=file=>readFileSync(path.join(dir,file),"utf8");
const schoolHtml=read("index.html"),platformHtml=read("platform-saas-admin.html");
const sw=read("service-worker.js"),css=read("enterprise-design-system.css");
const version="20261203-enterprise-ui-v1";
assert.match(schoolHtml,/<body class="eds-enterprise-ui">/);
assert.match(platformHtml,/<body class="pa-page eds-enterprise-ui">/);
assert.match(schoolHtml,new RegExp("enterprise-design-system\\.css\\?v="+version));
assert.match(platformHtml,new RegExp("enterprise-design-system\\.css\\?v="+version));
assert.match(sw,new RegExp("enterprise-design-system\\.css\\?v="+version));
assert.match(sw,/edusentia-neon-v57-student-directory-full-height-v1/);
assert(schoolHtml.indexOf("sba-scores.css")<schoolHtml.indexOf("enterprise-design-system.css"));
assert(platformHtml.indexOf("platform-r40-v9-list-resilience.css")<platformHtml.indexOf("enterprise-design-system.css"));
assert(existsSync(path.join(dir,"assets/edusentia-mark.svg")));
assert.match(css,/assets\/edusentia-mark\.svg/);
assert(!/!important/.test(css),"The overlay must not require global !important overrides");

const schoolStyles=[
 "style.css","r37-final-ui.css","registration-form.css","neon-edition.css",
 "finance-enterprise.css","teacher-planning-library.css","ghana-standards.css",
 "sba-scores.css","enterprise-design-system.css","enterprise-admin-detail.css","enterprise-academic-roles-v3.css","enterprise-finance-family-student-v4.css"
];
const platformStyles=[
 "style.css","platform-saas-admin.css","platform-r40-mobile.css",
 "workspace-canvas.css","r40-v9.css","platform-r40-v9-mfa-resilience.css",
 "platform-r40-v9-list-resilience.css","enterprise-design-system.css","enterprise-admin-detail.css","enterprise-academic-roles-v3.css","enterprise-finance-family-student-v4.css"
];
const escape=v=>String(v).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
function links(styles){return styles.map(f=>'<link rel="stylesheet" href="/asset/'+f+'">').join("\n");}
const stat=(name,n,icon,tone)=>'<article class="stat-card"><span class="stat-icon '+tone+'" aria-hidden="true">'+icon+'</span><div><span>'+name+'</span><strong>'+n+'</strong></div></article>';
function schoolPreview(role){
 const titleByRole={
  system_admin:"System Administration Dashboard",
  principal:"Principal Dashboard",
  class_teacher:"Class Teacher Dashboard",
  subject_teacher:"Subject Teacher Dashboard",
  accountant:"Accounts Office Dashboard",
  parent_guardian:"Parent and Guardian Dashboard",
  student:"Student Academic Dashboard"
 };
 const title=titleByRole[role];
 const roleBanner=role==="principal"?" eds-principal-dashboard-head":(["class_teacher","subject_teacher"].includes(role)?" eds-teacher-dashboard-head":"");
 const labels=role==="accountant"?["Invoices","Collections","Outstanding","Receipts"]:
  role==="parent_guardian"?["My Children","Published Reports","Notifications","Attendance"]:
  role==="student"?["My Results","My Subjects","My Attendance","Messages"]:
  role==="system_admin"?["Active Users","Active Teachers","Active Students","Report Cards"]:
  ["Assigned Classes","Assigned Subjects","Current Reports","Completion"];
 const metrics=labels.map((label,i)=>stat(label,[24,12,58,"87%"][i],["▦","◉","✓","▤"][i],["blue","gold","green","purple"][i])).join("");
 const nav=["Dashboard","Students","SBA Scores Entry","Report Cards","Notifications"];
 return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+links(schoolStyles)+'</head>'+
 '<body class="eds-enterprise-ui"><div id="appShell" class="app-shell"><aside id="sidebar" class="sidebar">'+
 '<div class="sidebar-brand"><img src="/asset/assets/edusentia-mark.svg" alt="Edusentia"><div><strong>Edusentia Enterprise</strong><small>Academic Service</small></div></div>'+
 '<nav id="mainNav" class="nav-list" aria-label="Primary">'+nav.map((n,i)=>'<button type="button" class="nav-item'+(i===0?' active':'')+'" aria-current="'+(i===0?'page':'false')+'"><span class="nav-icon">'+["▦","◎","▤","◇","◆"][i]+'</span><span class="nav-label">'+n+'</span></button>').join("")+'</nav>'+
 '<div class="sidebar-foot"><div class="profile-chip"><span class="avatar">E</span><div class="profile-copy"><strong>Synthetic Staff</strong><small>'+escape(role.replaceAll("_"," "))+'</small></div></div></div></aside>'+
 '<section class="workspace"><header class="topbar"><div class="topbar-title"><button class="icon-button mobile" aria-label="Open menu">☰</button><div><h2>Dashboard</h2><p>Academic operations workspace</p></div></div><div class="topbar-actions"><button class="icon-button" aria-label="Notifications">◆</button><span class="sync-pill online"><span class="sync-dot"></span>Connected</span></div></header>'+
 '<main id="content" class="content"><div class="page-head'+roleBanner+'"><div><h3>'+title+'</h3><p>Nipe International School · Academic performance and approved operations</p></div><div class="page-actions"><button class="button secondary">Students</button><button class="button primary">Review Reports</button></div></div>'+
 '<section class="stat-grid">'+metrics+'</section><div class="grid two">'+
 '<section class="panel"><div class="panel-header"><div><h3>Academic Operations</h3><p>Current term</p></div></div><div class="panel-body"><div class="form-grid"><label class="field"><span>Academic term</span><select><option>Term 1</option></select></label><label class="field"><span>Class</span><input value="Basic 3"></label></div></div></section>'+
 '<section class="panel"><div class="panel-header"><div><h3>Recent Reports</h3><p>Authorized records only</p></div></div><div class="table-wrap"><table><thead><tr>'+["Student","Class","Subject","SBA","Exam","Total","Status"].map(h=>'<th>'+h+'</th>').join("")+'</tr></thead><tbody><tr>'+["Synthetic Learner","Basic 3","Computing","40.5","38","78.5","Draft"].map(v=>'<td>'+v+'</td>').join("")+'</tr></tbody></table></div></section></div>'+
 '</main></section></div></body></html>';
}
function platformPreview(){
 const nav=["Overview","Registrations","Tenants","Student Capacity","Licensing","Provisioning","Plans","Platform Health"];
 const metric=(name,value,icon,cls)=>'<article class="pa-stat '+cls+'"><div class="pa-stat-icon">'+icon+'</div><div><span>'+name+'</span><strong>'+value+'</strong></div></article>';
 return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+links(platformStyles)+'</head>'+
 '<body class="pa-page eds-enterprise-ui"><div id="paConsole" class="pa-app"><aside id="paPlatformSidebar" class="pa-sidebar">'+
 '<div class="pa-side-brand"><img src="/asset/assets/edusentia-mark.svg" alt=""><div><strong>Edusentia Platform</strong><small>Administration Console</small></div></div>'+
 '<nav id="paPlatformNav" class="pa-nav" aria-label="Platform administration">'+nav.map((n,i)=>'<button type="button" class="'+(i===0?'active':'')+'" data-view="v'+i+'"><span class="pa-nav-icon">▦</span><span>'+n+'</span></button>').join("")+'</nav>'+
 '<div class="pa-side-footer"><strong>Platform Administrator</strong><small>Platform Super Administrator</small></div></aside>'+
 '<section class="pa-workspace"><header class="pa-topbar"><div class="pa-title"><h2>Platform Overview</h2><p>Control-plane status and tenant operations</p></div><div class="pa-top-actions"><span class="pa-connection">Control plane connected</span><button class="pa-btn secondary">Security & MFA</button><button class="pa-btn ghost">Refresh</button></div></header>'+
 '<main id="paContent" class="pa-content"><div class="pa-page-head"><div><h3>Platform Overview</h3><p>Protected school operations, provisioning and school health</p></div><div class="pa-actions"><button class="pa-btn secondary">Review registrations</button></div></div>'+
 '<section class="pa-stat-grid">'+metric("Pending registrations","2","✓","gold")+metric("Active tenants","4","▦","green")+metric("Provisioning","1","↻","")+metric("Failed jobs","0","!","red")+'</section>'+
 '<div class="pa-grid two"><section class="pa-panel"><div class="pa-panel-head"><h4>Registrations awaiting review</h4><button class="pa-btn secondary small">Open registrations</button></div><div class="pa-panel-body"><article class="pa-event"><strong>QA School One</strong><small>New registration · Pending</small></article></div></section>'+
 '<section class="pa-panel"><div class="pa-panel-head"><h4>Tenant control status</h4></div><div class="pa-panel-body"><div class="pa-table-wrap"><table class="pa-table"><thead><tr><th>School</th><th>Tenant</th><th>State</th><th>Plan</th><th>Actions</th></tr></thead><tbody><tr><td>QA School One</td><td>NIS-000001</td><td>Ready</td><td>Enterprise</td><td><button class="pa-btn small secondary">Inspect</button></td></tr></tbody></table></div></div></section></div>'+
 '</main></section></div></body></html>';
}

const server=http.createServer((req,res)=>{
 const url=new URL(req.url||"/","http://localhost");
 if(url.pathname.startsWith("/asset/")){
   const suffix=decodeURIComponent(url.pathname.slice("/asset/".length));
   const full=path.resolve(dir,suffix);
   if(!full.startsWith(dir+path.sep)||!existsSync(full)){res.writeHead(404);res.end("missing");return;}
   const bytes=readFileSync(full);
   const kind=full.endsWith(".css")?"text/css":full.endsWith(".svg")?"image/svg+xml":
     full.endsWith(".js")?"text/javascript":full.endsWith(".webp")?"image/webp":"application/octet-stream";
   res.writeHead(200,{"content-type":kind,"cache-control":"no-store"});res.end(bytes);return;
 }
 if(url.pathname==="/platform"){res.writeHead(200,{"content-type":"text/html"});res.end(platformPreview());return;}
 const role=url.searchParams.get("role")||"system_admin";
 res.writeHead(200,{"content-type":"text/html"});res.end(schoolPreview(role));
});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
const address=server.address(),base="http://127.0.0.1:"+address.port;
const browser=await chromium.launch({headless:true});
const folder=process.env.EDS_UI_SCREENSHOTS||"artifacts/design-system";
mkdirSync(folder,{recursive:true});
const errors=[];
try{
 const cases=[
  {name:"school-admin",path:"/?role=system_admin",width:1366,height:900},
  {name:"principal",path:"/?role=principal",width:1366,height:900},
  {name:"teacher",path:"/?role=class_teacher",width:1366,height:900},
  {name:"principal-mobile",path:"/?role=principal",width:390,height:844},
  {name:"class-teacher-mobile",path:"/?role=class_teacher",width:390,height:844},
  {name:"subject-teacher-mobile",path:"/?role=subject_teacher",width:390,height:844},
  {name:"accounts",path:"/?role=accountant",width:390,height:844},
  {name:"guardian",path:"/?role=parent_guardian",width:390,height:844},
  {name:"student",path:"/?role=student",width:390,height:844},
  {name:"school-admin-mobile",path:"/?role=system_admin",width:390,height:844},
  {name:"platform-admin",path:"/platform",width:1366,height:900},
  {name:"platform-admin-mobile",path:"/platform",width:390,height:844}
 ];
 for(const c of cases){
  const page=await browser.newPage({viewport:{width:c.width,height:c.height},deviceScaleFactor:1});
  page.on("pageerror",e=>errors.push(c.name+": "+e.message));
  const missing=[];page.on("response",r=>{if(r.status()>=400&&r.url().includes("enterprise-design-system.css"))missing.push(r.url());});
  await page.goto(base+c.path,{waitUntil:"networkidle"});
  const isPlatform=c.path==="/platform",prefix=isPlatform?"#paContent":"#content";
  const result=await page.evaluate(({prefix,isPlatform})=>{
    const header=document.querySelector(prefix+" "+(isPlatform?".pa-page-head":".page-head"));
    const title=header.querySelector("h3");
    const card=document.querySelector(isPlatform?".pa-stat":".stat-card");
    const nav=document.querySelector(isPlatform?".pa-nav button.active":".nav-item.active");
    const wrap=document.querySelector(isPlatform?".pa-table-wrap":".table-wrap");
    const table=wrap.querySelector("table");
    const hd=getComputedStyle(header);
    const e=getComputedStyle(header,"::before");
    const cs=getComputedStyle(card);
    const navcs=getComputedStyle(nav);
    const r=wrap.getBoundingClientRect();
    return {
     bodyClass:document.body.classList.contains("eds-enterprise-ui"),
     headBackground:hd.backgroundImage,
     headColor:getComputedStyle(title).color,
     headerRadius:parseFloat(hd.borderTopLeftRadius),
     actualE:e.backgroundImage,
     statBorderRadius:parseFloat(cs.borderTopLeftRadius),
     navActiveBackground:navcs.backgroundImage,
     tableScrollWidth:table.scrollWidth,
     tableViewportWidth:r.width,
     viewport:window.innerWidth,
     scrollWidth:document.documentElement.scrollWidth,
     svgLoaded:document.querySelector(isPlatform?".pa-side-brand img":".sidebar-brand img").naturalWidth>0,
     logoWidth:parseFloat(e.width)
    };
  },{prefix,isPlatform});
  assert.equal(result.bodyClass,true,c.name+" missing v1 class");
  assert.match(result.headBackground,/linear-gradient/,c.name+" header must use visual banner");
  assert.equal(result.headColor,"rgb(255, 255, 255)",c.name+" header contrast");
  assert.match(result.actualE,/edusentia-mark\.svg/,c.name+" E brand must be original");
  assert(result.headerRadius>=12,c.name+" header geometry");
  assert(result.statBorderRadius>=12,c.name+" stat geometry");
  assert.match(result.navActiveBackground,/linear-gradient/,c.name+" active navigation");
  assert(result.svgLoaded,c.name+" original E logo failed to load");
  assert(result.scrollWidth<=result.viewport+3,c.name+" page must not overflow: "+JSON.stringify(result));
  assert(result.tableScrollWidth>=result.tableViewportWidth-2,c.name+" table width must be handled");
  assert.equal(missing.length,0,"Design CSS not reachable");
  if(["principal","principal-mobile","teacher","class-teacher-mobile","subject-teacher-mobile"].includes(c.name)){
    const expected=c.name.startsWith("principal")?"eds-principal-dashboard-head":"eds-teacher-dashboard-head";
    assert.equal(await page.locator("#content .page-head."+expected).count(),1,
      "Role dashboard identity class must be explicit");
    const cardBackground=await page.locator("#content .stat-card").first().evaluate(
      el=>getComputedStyle(el).backgroundImage);
    assert.match(cardBackground,/linear-gradient/,
      "Phase 3 role-specific summary card treatment should be applied");
  }
  if(c.name==="platform-admin-mobile"){
    const readable=await page.locator(".pa-connection").evaluate(el=>{
      const css=getComputedStyle(el);
      return {whiteSpace:css.whiteSpace,text:el.textContent.trim()};
    });
    assert.equal(readable.whiteSpace,"normal","Mobile control-plane connection text must wrap instead of truncating");
    assert.equal(readable.text,"Control plane connected");
  }
  if(["school-admin","school-admin-mobile","platform-admin","platform-admin-mobile"].includes(c.name))
    await page.screenshot({path:path.join(folder,c.name+".png"),fullPage:true});
  if(c.name==="school-admin"){
    await page.locator("#content .page-head .button.primary").focus();
    const outline=await page.locator("#content .page-head .button.primary").evaluate(el=>getComputedStyle(el).outlineStyle);
    assert.notEqual(outline,"none","Focus indicator must be visible for keyboard use");
  }
  if(c.name==="platform-admin"){
    await page.locator("#paContent .pa-page-head .pa-btn").click();
  }
  if(c.name==="teacher"){
    await page.emulateMedia({reducedMotion:"reduce"});
    const transition=await page.locator(".nav-item.active").evaluate(el=>getComputedStyle(el).transitionDuration);
    // Chromium may report a near-zero 1e-05s transition after reduced-motion
    // styles; treat <= 1ms as effectively disabled.
    assert(transition.split(",").every(n=>{
      const value=n.trim();
      return value.endsWith("ms")?Number.parseFloat(value)<=1:
        value.endsWith("s")&&Number.parseFloat(value)<=0.001;
    }),"Reduced motion must disable navigation animations, got "+transition);
  }
  console.log("PASS "+c.name+" "+result.viewport+"px, original mark loaded, no document overflow");
  await page.close();
 }
 assert.deepEqual(errors,[],"Page errors in synthetic UI");
 console.log("PASS enterprise design system in 12 role/viewport scenarios");
}finally{
 await browser.close();
 await new Promise(resolve=>server.close(resolve));
}
