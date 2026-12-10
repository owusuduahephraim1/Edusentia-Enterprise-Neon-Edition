// Phase 8 synthetic real-Chromium verification of the global banner/toolbar
// stack. No production sessions, URLs, academic records or credentials.
import assert from "node:assert/strict";
import {readFileSync,mkdirSync} from "node:fs";
import http from "node:http";
import path from "node:path";
import {chromium} from "playwright";
const root=path.resolve("frontend");
const files=["style.css","platform-saas-admin.css","platform-r40-mobile.css",
 "enterprise-design-system.css","enterprise-academic-roles-v3.css","enterprise-sticky-headers-v7.css",
 "enterprise-sticky-headers-v8.css","sba-scores.css",
 "enterprise-sticky-headers-v7.js","enterprise-sticky-headers-v8.js",
 "assets/edusentia-mark.svg"];
const allowed=new Set(files);
const scenarios=[
  {role:"principal",kind:"page-head",platform:false},
  {role:"teacher",kind:"page-head",platform:false},
  {role:"system-admin-sba",kind:"sba-banner",platform:false},
  {role:"platform-super-admin",kind:"pa-page-head",platform:true},
  {role:"platform-licensing",kind:"pa-licensing-head",platform:true,exception:true}
];
function fixture(s){
 const teacher=s.role==="teacher";
 const heading=teacher?"Class and Subject Teacher Dashboard":"School and Platform Workspace";
 const description=teacher?"Home-class responsibilities and subject teaching assignments":"Synthetic assessment controls";
 const actionMarkup=teacher?
  '<button class="button secondary" data-original-action type="button">My Class</button>'+
  '<button class="button secondary" type="button">Attendance</button>'+
  '<button class="button secondary" type="button">My Subjects</button>'+
  '<button class="button secondary" type="button">Teacher Library</button>'+
  '<button class="button secondary" data-last-action type="button">Report Cards</button>':
  '<button data-original-action type="button">Review scope</button>';
 const bodyHeader=s.kind==="sba-banner"?
  '<section class="sba-banner"><span class="sba-mark"><img src="/asset/assets/edusentia-mark.svg" alt=""></span><div><h3>SBA Scores Entry</h3><p>Approved synthetic testing scope</p></div></section>':
  '<div class="'+(s.exception?"pa-page-head pa-licensing-head":s.kind)+'">'+
  '<div><h3>'+heading+'</h3><p>'+description+'</p></div>'+
  '<div class="'+(s.platform?"pa-actions":"page-actions")+'">'+actionMarkup+'</div></div>';
 const topbar=s.platform?
  '<header class="pa-topbar"><div class="pa-title"><h2>Platform</h2></div><span>● Connected</span></header>':
  '<header class="topbar"><div class="topbar-title"><h2>School</h2></div><div class="topbar-actions">● Connected</div></header>';
 const content=s.platform?"paContent":"content";
 const main='<main id="'+content+'" class="'+(s.platform?"pa-content":"content")+'">'+bodyHeader+
  '<section class="panel pad" style="height:1800px;background:#fff">Synthetic content; do not alter scores.</section></main>';
 const shell=s.platform?
  '<div id="paConsole" class="pa-app"><aside class="pa-sidebar">Platform navigation</aside><section class="pa-workspace">'+topbar+main+'</section></div>':
  '<div id="appShell" class="app-shell"><aside class="sidebar">School navigation</aside><section class="workspace">'+topbar+main+'</section></div>';
 return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
  files.filter(x=>x.endsWith(".css")).map(x=>'<link rel="stylesheet" href="/asset/'+x+'">').join("")+
  '</head><body class="eds-enterprise-ui">'+shell+
  '<script>window.qaHeaderClicks=0;document.querySelector("[data-original-action]")?.addEventListener("click",()=>window.qaHeaderClicks++);</script>'+
  '<script src="/asset/enterprise-sticky-headers-v7.js"></script>'+
  '<script src="/asset/enterprise-sticky-headers-v8.js"></script></body></html>';
}
const server=http.createServer((req,res)=>{
 const u=new URL(req.url,"http://127.0.0.1").pathname;
 if(u.startsWith("/fixture/")){
  const s=scenarios.find(x=>x.role===u.split("/").at(-1));
  if(!s){res.writeHead(404);res.end();return;}
  res.writeHead(200,{"content-type":"text/html"});res.end(fixture(s));return;
 }
 if(u.startsWith("/asset/")){
  const name=u.slice(7);
  if(!allowed.has(name)){res.writeHead(404);res.end();return;}
  try{
   res.writeHead(200,{"content-type":name.endsWith(".css")?"text/css":name.endsWith(".js")?"text/javascript":"image/svg+xml"});
   res.end(readFileSync(path.join(root,name)));
  }catch{res.writeHead(404);res.end();}
  return;
 }
 res.writeHead(404);res.end();
});
await new Promise(ok=>server.listen(0,"127.0.0.1",ok));
const browser=await chromium.launch({headless:true});
let passed=0;
try{
 mkdirSync("artifacts/sticky-headers-v8",{recursive:true});
 for(const s of scenarios){
  for(const width of [320,390,768,1366]){
   const page=await browser.newPage({viewport:{width,height:820},deviceScaleFactor:1});
   const errors=[];page.on("pageerror",e=>errors.push(String(e)));
   await page.goto("http://127.0.0.1:"+server.address().port+"/fixture/"+s.role,{waitUntil:"networkidle"});
   const content=s.platform?"#paContent":"#content";
   const shell=s.platform?"#paConsole":"#appShell";
   const bar=page.locator(shell+" "+(s.platform?".pa-topbar":".topbar"));
   const dock=page.locator(shell+" .eds-banner-dock");
   const hero=s.exception? page.locator(content+" .pa-page-head"):dock.locator(":scope > *");
   if(s.exception){
     assert.equal(await dock.isHidden(),true,"Licensing retains safe nonsticky full-height layout");
     assert.equal(await hero.count(),1);
   }else{
     await page.waitForFunction(selector=>document.querySelector(selector)?.firstElementChild?.matches(".page-head,.sba-banner,.pa-page-head"),shell+" .eds-banner-dock");
     assert.equal(await hero.count(),1);
     assert.equal(await hero.locator("h3").count(),1);
     const relative=await page.evaluate(selector=>{
       const d=document.querySelector(selector),b=d.nextElementSibling;
       return {top:d.getBoundingClientRect().top,bottom:d.getBoundingClientRect().bottom,
         barTop:b.getBoundingClientRect().top,topOfPage:parseFloat(getComputedStyle(d).top)};
     },shell+" .eds-banner-dock");
     assert(relative.bottom<=relative.barTop+3,"Navy banner must be above white toolbar");
     assert.equal(relative.topOfPage,0);
     if(width<=390 && s.kind!=="sba-banner"){
       const metrics=await hero.evaluate(el=>{
         const action=el.querySelector(".page-actions,.pa-actions");
         const style=getComputedStyle(el);
         return {direction:style.flexDirection,height:el.getBoundingClientRect().height,
           actionCount:action?.children.length||0,
           actionWidth:action?.clientWidth||0,
           actionScrollWidth:action?.scrollWidth||0};
       });
       assert.equal(metrics.direction,"row",s.role+" mobile hero must not revert to a vertical flex column");
       assert(metrics.height<=210,s.role+" mobile hero consumes excessive viewport height: "+metrics.height);
       if(s.role==="teacher"){
         assert.equal(metrics.actionCount,5,"All five teacher actions must remain available");
         assert(metrics.actionScrollWidth>metrics.actionWidth,"Teacher actions must scroll within the banner instead of stretching it");
         await hero.locator("[data-last-action]").scrollIntoViewIfNeeded();
         assert(await hero.locator("[data-last-action]").isVisible(),"The last teacher action must remain reachable");
       }
     }
     if(!s.role.includes("sba")){
       await hero.locator("[data-original-action]").click();
       assert.equal(await page.evaluate(()=>window.qaHeaderClicks),1,
         "Relocating must preserve existing action listeners");
     }
   }
   await page.evaluate(()=>scrollTo(0,800));
   await page.waitForFunction(()=>scrollY>680);
   if(!s.exception){
     const coords=await page.evaluate(selector=>{
       const dock=document.querySelector(selector),bar=dock.nextElementSibling;
       return {dockY:dock.getBoundingClientRect().top,
         dockH:dock.getBoundingClientRect().height,
         barY:bar.getBoundingClientRect().top,
         offset:parseFloat(getComputedStyle(bar).getPropertyValue("--eds-banner-dock-height"))};
     },shell+" .eds-banner-dock");
     assert(Math.abs(coords.dockY)<3,s.role+" navy banner not pinned above white toolbar");
     assert(Math.abs(coords.barY-coords.dockH)<4,s.role+" white toolbar must dock beneath banner");
     assert(Math.abs(coords.offset-coords.dockH)<4,s.role+" measured height mismatch");
   }
   const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
   assert(overflow<=3,s.role+" "+width+"px horizontal overflow "+overflow);
   if(width===390&&!s.exception){
     await page.screenshot({path:"artifacts/sticky-headers-v8/"+s.role+".png"});
   }
   if(!s.exception && width===1366){
     await page.evaluate(selector=>{
       const main=document.querySelector(selector);
       main.innerHTML='<div class="'+(selector==="#paContent"?"pa-page-head":"page-head")+'">'+
         '<div><h3>Re-rendered Scope</h3></div><button id="syntheticAction">New action</button></div>'+
         '<article style="height:1200px">More synthetic records</article>';
       document.querySelector("#syntheticAction")?.addEventListener("click",()=>window.qaHeaderClicks++);
     },content);
     await page.waitForFunction(selector=>document.querySelector(selector+" .eds-banner-dock h3")?.textContent==="Re-rendered Scope",shell);
     assert.equal(await dock.locator("h3").textContent(),"Re-rendered Scope");
     await dock.locator("#syntheticAction").click();
     assert(await page.evaluate(()=>window.qaHeaderClicks)>=1);
     await page.evaluate(selector=>{
       document.querySelector(selector).innerHTML='<article style="height:1200px">No blue banner in this route</article>';
     },content);
     await page.waitForFunction(selector=>document.querySelector(selector+" .eds-banner-dock")?.hidden===true,shell);
     assert.equal(await dock.isHidden(),true,"Old route banner must be removed");
   }
   assert.deepEqual(errors,[],s.role+" browser errors");
   passed++;
   await page.close();
  }
 }
 assert.equal(passed,20);
 console.log("PASS Phase 8: 20 responsive synthetic header/toolbar and dynamic routing checks");
}finally{
 await browser.close();
 await new Promise(ok=>server.close(ok));
}
