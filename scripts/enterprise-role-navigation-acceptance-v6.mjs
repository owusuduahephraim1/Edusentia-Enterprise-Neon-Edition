// Phase 6: role-by-role mobile navigation acceptance fixture, no live accounts.
// Imports the production drawer functions verbatim and uses real distributed CSS.
// Synthetic menu labels originate from the source role map, but this does NOT
// exercise server authorization, tenant data, or actual authenticated sessions.
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync,mkdirSync} from "node:fs";
import http from "node:http";
import path from "node:path";
import {chromium} from "playwright";

const root=path.resolve("frontend");
const read=pathName=>readFileSync(path.join(root,pathName),"utf8");
const app=read("app.js"),platformJs=read("platform-saas-admin.js");
const schoolHtml=read("index.html"),platformHtml=read("platform-saas-admin.html"),sw=read("service-worker.js");
assert.match(schoolHtml,/id="menuButton"[^>]*aria-controls="sidebar"[^>]*aria-expanded="false"[^>]*aria-label="Open school navigation"/);
assert.match(schoolHtml,/app\.js\?v=20261203-mobile-nav-v6/);
assert.match(sw,/app\.js\?v=20261203-mobile-nav-v6/);
assert.match(platformHtml,/id="paMobileMenuButton"[^>]*aria-controls="paPlatformNav"[^>]*aria-expanded="false"/);
for(const code of [
 'byId("menuButton")?.addEventListener("click",()=>setSchoolMobileNav(',
 'if(event.key!=="Escape"||!byId("sidebar")?.classList.contains("open"))return;',
 'if(window.innerWidth>820)setSchoolMobileNav(false);'
]) assert(app.includes(code),"Expected production drawer binding: "+code);
assert.equal((app.match(/setSchoolMobileNav\(false\);/g)||[]).length,5,
 "Internal, external and normal workspace navigation must synchronize drawer closure");

const rolesMatch=app.match(/const ROLE_NAV_IDS=Object\.freeze\((\{[\s\S]*?\})\);/);
assert(rolesMatch,"Production role navigation contract not found");
const roleMap=vm.runInNewContext("("+rolesMatch[1]+")",Object.create(null),{timeout:1000});
const roles=["system_admin","principal","class_teacher","subject_teacher","accountant","accounts_office","parent_guardian","student"];
assert.deepEqual(Object.keys(roleMap).sort(),roles.slice().sort());
for(const [role,ids] of Object.entries(roleMap)){
 assert(Array.isArray(ids)&&ids[0]==="dashboard","Dashboard must be first for "+role);
 assert.equal(new Set(ids).size,ids.length,"Duplicate navigation ID in "+role);
}
assert(roleMap.parent_guardian.includes("children")&&!roleMap.student.includes("children"));
assert(!roleMap.accountant.includes("students")&&!roleMap.accounts_office.includes("students"));
assert(roleMap.class_teacher.includes("my_subjects")&&roleMap.subject_teacher.includes("my_subjects"));

const schoolDrawer=app.match(/  function setSchoolMobileNav\(open=false\)\{[\s\S]*?\n  \}/)?.[0];
const schoolObserver=app.match(/  function observeSchoolMobileNav\(\)\{[\s\S]*?\n  \}/)?.[0];
const platformDrawer=platformJs.match(/function setMobileDrawer\(open=false\)\{[\s\S]*?\n\}/)?.[0];
assert(schoolDrawer&&schoolObserver&&platformDrawer,"Both production drawer functions must be inspectable");
const schoolStyles=["style.css","r37-final-ui.css","registration-form.css","neon-edition.css","finance-enterprise.css",
 "teacher-planning-library.css","ghana-standards.css","sba-scores.css","enterprise-design-system.css",
 "enterprise-admin-detail.css","enterprise-academic-roles-v3.css","enterprise-finance-family-student-v4.css","enterprise-accessibility-v5.css"];
const platformStyles=["style.css","platform-saas-admin.css","platform-r40-mobile.css","workspace-canvas.css","r40-v9.css",
 "platform-r40-v9-mfa-resilience.css","platform-r40-v9-list-resilience.css","enterprise-design-system.css",
 "enterprise-admin-detail.css","enterprise-accessibility-v5.css"];
const esc=v=>String(v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&quot;"}[c]));
function stylesheetLinks(kind){
 return (kind==="platform"?platformStyles:schoolStyles).map(f=>'<link rel="stylesheet" href="/assets/'+f+'">').join("");
}
function pageHtml(kind,role){
 const platform=kind==="platform";
 const ids=platform?["overview","registrations","tenants","capacity","licensing","provisioning","plans","health"]:Array.from(roleMap[role]);
 const nav=ids.map((id,i)=>'<button type="button" class="'+(platform?"pa-nav-button":"nav-item")+(i===0?" active":"")+
 '" data-view="'+esc(id)+'" aria-current="'+(i===0?"page":"false")+'"><span class="'+
 (platform?"pa-nav-icon":"nav-icon")+'">▦</span><span class="nav-label">'+esc(id.replaceAll("_"," "))+'</span></button>').join("");
 const js=platform?
  'const $=(s,r=document)=>r.querySelector(s);'+platformDrawer+
  ';window.qaSetDrawer=setMobileDrawer;$("#paMobileMenuButton").addEventListener("click",()=>setMobileDrawer(!$("#paPlatformSidebar").classList.contains("pa-drawer-open")));':
  'const byId=id=>document.getElementById(id);'+schoolDrawer+schoolObserver+
  ';window.qaSetDrawer=setSchoolMobileNav;observeSchoolMobileNav();byId("menuButton").addEventListener("click",()=>setSchoolMobileNav(!byId("sidebar").classList.contains("open")));';
 const listeners='document.addEventListener("keydown",event=>{if(event.key!=="Escape")return;'+
  (platform?'if(document.querySelector("#paPlatformSidebar").classList.contains("pa-drawer-open")){qaSetDrawer(false);document.querySelector("#paMobileMenuButton").focus();}':
  'if(document.getElementById("sidebar").classList.contains("open")){qaSetDrawer(false);document.getElementById("menuButton").focus();}')+
  '});window.addEventListener("resize",()=>{if(innerWidth>820)qaSetDrawer(false);});'+
  'document.querySelectorAll("[data-view]").forEach(btn=>btn.addEventListener("click",()=>{qaSetDrawer(false);'+
  'document.querySelectorAll("[data-view]").forEach(el=>{el.classList.toggle("active",el===btn);el.setAttribute("aria-current",el===btn?"page":"false")});'+
  'document.querySelector("[data-page-title]").textContent=btn.dataset.view;document.querySelector("[data-main]").focus();}));';
 return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
 stylesheetLinks(kind)+'</head><body class="'+(platform?"pa-page ":"")+'eds-enterprise-ui">'+
 (platform?'<div id="paConsole" class="pa-app"><aside id="paPlatformSidebar" class="pa-sidebar"><div class="pa-side-brand"><strong>Edusentia Platform</strong></div><nav id="paPlatformNav" class="pa-nav" aria-label="Platform administration">'+nav+'</nav></aside>'+
 '<button id="paMobileDrawerBackdrop" class="pa-mobile-drawer-backdrop" aria-label="Close platform navigation"></button>'+
 '<section class="pa-workspace"><header class="pa-topbar"><button id="paMobileMenuButton" type="button" class="pa-mobile-menu-button" aria-expanded="false" aria-controls="paPlatformNav" aria-label="Open platform navigation">Menu</button><div class="pa-title"><h2>Platform Overview</h2></div></header>'+
 '<main id="paContent" data-main class="pa-content" tabindex="-1"><h3 data-page-title>overview</h3><section class="pa-panel pa-panel-body">Synthetic control plane navigation</section></main></section></div>':
 '<div id="appShell" class="app-shell"><aside id="sidebar" class="sidebar"><div class="sidebar-brand"><strong>Edusentia Enterprise</strong></div><nav id="mainNav" class="nav-list" aria-label="Primary">'+nav+'</nav></aside>'+
 '<section class="workspace"><header class="topbar"><div class="topbar-title"><button id="menuButton" type="button" class="icon-button mobile" aria-controls="sidebar" aria-expanded="false" aria-label="Open school navigation">☰</button><div><h2>Dashboard</h2></div></div></header>'+
 '<main id="content" data-main class="content" tabindex="-1"><div class="page-head"><div><h3 data-page-title>'+esc(role)+'</h3><p>Synthetic authorized navigation fixture only</p></div></div><div class="panel pad">No live tenant data or authentication</div></main></section></div>')+
 '<script>'+js+listeners+'</script></body></html>';
}
const server=http.createServer((req,res)=>{
 const p=new URL(req.url,"http://localhost").pathname;
 if(p.startsWith("/fixture/")){
  const parts=p.split("/");const kind=parts[2],role=parts[3];
  if((kind==="school"&&roles.includes(role))||(kind==="platform"&&role==="super_admin")){
   res.writeHead(200,{"content-type":"text/html; charset=utf-8"});res.end(pageHtml(kind,role));return;
  }
 }
 if(p.startsWith("/assets/")){
  const f=p.slice("/assets/".length);
  if(!/^[\w.-]+\.css$/.test(f)){res.writeHead(404);res.end();return}
  try{res.writeHead(200,{"content-type":"text/css"});res.end(read(f));}
  catch{res.writeHead(404);res.end();}
  return;
 }
 res.writeHead(404);res.end();
});
await new Promise(ok=>server.listen(0,"127.0.0.1",ok));
const browser=await chromium.launch({headless:true});
let passed=0;
try{
 mkdirSync("artifacts/phase6-role-navigation",{recursive:true});
 for(const entry of [...roles.map(role=>({kind:"school",role})),{kind:"platform",role:"super_admin"}]){
  for(const width of [390,768,1366]){
   const page=await browser.newPage({viewport:{width,height:820},deviceScaleFactor:1});
   const jsErrors=[];page.on("pageerror",e=>jsErrors.push(String(e)));
   const url="http://127.0.0.1:"+server.address().port+"/fixture/"+entry.kind+"/"+entry.role;
   await page.goto(url,{waitUntil:"networkidle"});
   const button=page.locator(entry.kind==="school"?"#menuButton":"#paMobileMenuButton");
   const drawer=page.locator(entry.kind==="school"?"#sidebar":"#paPlatformSidebar");
   const cssOpen=entry.kind==="school"?"open":"pa-drawer-open";
   const labels=await page.locator("[data-view]").count();
   assert.equal(labels,entry.kind==="platform"?8:roleMap[entry.role].length,"Role menu source count: "+entry.role);
   assert.equal(await button.getAttribute("aria-expanded"),"false");
   if(width<=820){
    assert(await button.isVisible(),"Menu control visible on mobile/tablet");
    await button.click();
    assert.equal(await button.getAttribute("aria-expanded"),"true");
    assert(await drawer.evaluate((el,cls)=>el.classList.contains(cls),cssOpen));
    assert.match(await button.getAttribute("aria-label"),/Close/);
    if(entry.kind==="school"){
     await page.evaluate(()=>document.getElementById("sidebar").classList.remove("open"));
     await page.waitForFunction(()=>document.getElementById("menuButton").getAttribute("aria-expanded")==="false");
     await button.click();
     assert.equal(await button.getAttribute("aria-expanded"),"true","Legacy direct sidebar closure must re-open consistently");
    }
    const first=page.locator("[data-view]").first();
    await first.click();
    assert.equal(await button.getAttribute("aria-expanded"),"false");
    assert(!(await drawer.evaluate((el,cls)=>el.classList.contains(cls),cssOpen)));
    assert.equal(await first.getAttribute("aria-current"),"page");
    assert(await page.locator("[data-main]").evaluate(el=>el===document.activeElement),"Route focus follows navigation");
    await button.click();
    await page.keyboard.press("Escape");
    assert.equal(await button.getAttribute("aria-expanded"),"false");
    assert(await button.evaluate(el=>el===document.activeElement),"Escape returns focus to menu");
    await button.click();
    if(width===390) await page.screenshot({path:"artifacts/phase6-role-navigation/"+entry.role+"-mobile.png",fullPage:false});
    await page.setViewportSize({width:1366,height:820});
    await page.waitForFunction(selector=>document.querySelector(selector)?.getAttribute("aria-expanded")==="false",entry.kind==="school"?"#menuButton":"#paMobileMenuButton",{timeout:3500});
    assert.equal(await button.getAttribute("aria-expanded"),"false","Resize closes mobile drawer");
   }else{
    assert(!(await button.isVisible()),"Mobile menu hidden on wide desktop");
    assert(await drawer.isVisible(),"Sidebar visible on desktop");
   }
   const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth);
   assert(overflow<=1,"Unexpected global horizontal overflow: "+entry.role+" "+width+" delta="+overflow);
   assert.deepEqual(jsErrors,[]);
   console.log("PASS Phase 6 "+entry.role+" "+width+"px keyboard, drawer, focus, role menu and overflow");
   passed++;
   await page.close();
  }
 }
 assert.equal(passed,27);
 console.log("PASS 27 synthetic role and platform browser scenarios; no live auth or student data accessed");
}finally{
 await browser.close();
 await new Promise(ok=>server.close(ok));
}
