// Phase 7 Chromium scroll acceptance, using production CSS and synthetic roles.
import assert from "node:assert/strict";
import {readFileSync,mkdirSync} from "node:fs";
import http from "node:http";
import path from "node:path";
import {chromium} from "playwright";
const root=path.resolve("frontend");
const read=p=>readFileSync(path.join(root,p));
const school=["style.css","enterprise-design-system.css","enterprise-academic-roles-v3.css",
 "enterprise-finance-family-student-v4.css","enterprise-accessibility-v5.css","enterprise-sticky-headers-v7.css"];
const platform=["style.css","platform-saas-admin.css","platform-r40-mobile.css",
 "enterprise-design-system.css","enterprise-admin-detail.css","enterprise-accessibility-v5.css","enterprise-sticky-headers-v7.css","license-renewal-centre.css"];
const scenarios=[
 {role:"principal",title:"Principal Dashboard",actions:["Review Lesson Plans","Review Report Cards","Emergency Delegation"]},
 {role:"teacher",title:"Student Directory",actions:[]},
 {role:"accountant",title:"Accounts Office",actions:["View accounts","Export summary"]},
 {role:"super-admin",title:"Platform Super Admin",actions:["Review schools","Manage plans"],platform:true},
 {role:"platform-licensing",title:"Licensing",actions:[],platform:true,nonSticky:true}
];
const allowed=new Set([...school,...platform,"enterprise-sticky-headers-v7.js","assets/edusentia-mark.svg"]);
const esc=s=>String(s).replace(/[&<>"']/g,x=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[x]));
function render(s){
 const admin=Boolean(s.platform),selector=admin?"pa-page-head":"page-head";
 const actions=s.actions.map((v,i)=>'<button type="button" data-action="'+i+'" class="'+(admin?"pa-btn secondary":"button secondary")+'">'+esc(v)+'</button>').join("");
 const head='<div class="'+selector+(s.nonSticky?" pa-licensing-head":"")+'"><div><h3>'+esc(s.title)+'</h3><p>School performance, approvals and secure student records</p></div><div class="'+(admin?"pa-actions":"page-actions")+'">'+actions+'</div></div>';
 const body=admin?
   '<div id="paConsole" class="pa-app"><aside class="pa-sidebar"><nav>Platform navigation</nav></aside><section class="pa-workspace"><header class="pa-topbar"><div class="pa-title"><h2>Super Admin</h2></div><span>Connected</span></header><main id="paContent" class="pa-content">'+head+'<section class="pa-panel" style="min-height:1900px;padding:20px">Synthetic platform records</section></main></section></div>':
   '<div id="appShell" class="app-shell"><aside class="sidebar"><nav>School navigation</nav></aside><section class="workspace"><header class="topbar"><div class="topbar-title"><h2>Dashboard</h2></div><div class="topbar-actions">Connected</div></header><main id="content" class="content">'+head+'<section class="panel" style="min-height:1900px;padding:20px">Synthetic school report records</section></main></section></div>';
 const styles=(admin?platform:school).map(v=>'<link rel="stylesheet" href="/asset/'+v+'">').join("");
 return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+styles+'</head><body class="eds-enterprise-ui">'+body+'<script src="/asset/enterprise-sticky-headers-v7.js"></script></body></html>';
}
const server=http.createServer((req,res)=>{
 const uri=new URL(req.url,"http://localhost").pathname;
 if(uri.startsWith("/fixture/")){
  const role=uri.split("/").at(-1),item=scenarios.find(x=>x.role===role);
  if(!item){res.writeHead(404);res.end();return}
  res.writeHead(200,{"content-type":"text/html"});res.end(render(item));return;
 }
 if(uri.startsWith("/asset/")){
  const filename=uri.slice(7);
  if(!allowed.has(filename)){res.writeHead(404);res.end();return}
  try{res.writeHead(200,{"content-type":filename.endsWith(".css")?"text/css":filename.endsWith(".js")?"text/javascript":"image/svg+xml"});res.end(read(filename))}
  catch{res.writeHead(404);res.end()}
  return;
 }
 res.writeHead(404);res.end();
});
await new Promise(ok=>server.listen(0,"127.0.0.1",ok));
const browser=await chromium.launch({headless:true});
let count=0;
try{
 mkdirSync("artifacts/sticky-headers-v7",{recursive:true});
 for(const s of scenarios){
  for(const width of [390,768,1366]){
   const page=await browser.newPage({viewport:{width,height:810},deviceScaleFactor:1});
   const errors=[];page.on("pageerror",e=>errors.push(String(e)));
   await page.goto("http://127.0.0.1:"+server.address().port+"/fixture/"+s.role,{waitUntil:"networkidle"});
   const heading=page.locator(s.platform?"#paContent .pa-page-head":"#content .page-head");
   const bar=page.locator(s.platform?"#paConsole .pa-topbar":"#appShell .topbar");
   assert.equal(await heading.evaluate(x=>getComputedStyle(x).position),s.nonSticky?"static":"sticky",
     s.role+" should follow its defined sticky or normal-flow contract");
   assert.equal(await heading.locator("h3").innerText(),s.title);
   const logo=await heading.evaluate(x=>getComputedStyle(x,"::before").backgroundImage);
   assert(logo.includes("edusentia-mark.svg"),"E-logo must be retained");
   const barHeight=await bar.evaluate(x=>x.getBoundingClientRect().height);
   await page.waitForFunction(isPlatform=>{
     const el=document.getElementById(isPlatform?"paConsole":"appShell");
     return !!el&&parseFloat(el.style.getPropertyValue("--eds-sticky-topbar-height"))>0;
   },Boolean(s.platform));
   const setHeight=await page.evaluate(isPlatform=>parseFloat(document.getElementById(isPlatform?"paConsole":"appShell").style.getPropertyValue("--eds-sticky-topbar-height")),Boolean(s.platform));
   assert(Math.abs(setHeight-barHeight)<3,"Actual topbar height must be measured");
   await page.evaluate(()=>scrollTo(0,750));
   await page.waitForFunction(()=>scrollY>600);
   const rect=await heading.boundingBox();
   if(s.nonSticky){
     // The Licensing banner must scroll out of view with the school register
     // rather than remain over the scrollable renewal content on mobile.
     assert(rect.y<0,
       "Licensing blue hero must leave the viewport after page scroll, not cover school records: "+width+"px, y="+rect.y);
   }else{
     const expected=barHeight+(width<=820?6:9);
     assert(Math.abs(rect.y-expected)<=4,
      s.role+" "+width+" sticky Y "+rect.y+" expected "+expected);
   }
   assert.equal(await heading.locator("button").count(),s.actions.length);
   if(width===390&&s.actions.length){
    const props=await heading.locator(s.platform?".pa-actions":".page-actions").evaluate(x=>({overflow:getComputedStyle(x).overflowX,wrap:getComputedStyle(x).flexWrap}));
    assert.equal(props.overflow,"auto");
    assert.equal(props.wrap,"nowrap");
   }
   const over=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
   assert(over<=1,"Page-wide horizontal overflow: "+s.role+" "+width+" "+over);
   if(width===390){
    await page.screenshot({path:"artifacts/sticky-headers-v7/"+s.role+"-mobile.png"});
    await page.emulateMedia({media:"print"});
    assert.equal(await heading.evaluate(x=>getComputedStyle(x).position),"static","Printed documents must not use sticky position");
    await page.emulateMedia({media:"screen"});
   }
   assert.deepEqual(errors,[]);
   count++;
   console.log("PASS Phase 7 "+s.role+" "+width+"px "+(s.nonSticky?"normal flow":"sticky")+" E-identity header and scroll safe");
   await page.close();
  }
 }
 assert.equal(count,15);
 console.log("PASS 15 synthetic Chromium header scenarios: existing sticky roles and nonsticky Platform Licensing");
}finally{
 await browser.close();
 await new Promise(ok=>server.close(ok));
}
