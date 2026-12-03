// Phase 5 cross-role accessibility and responsive feedback smoke.
// Real Chromium, synthetic static controls only. No sign-in, Neon, Worker or RPC.
import assert from "node:assert/strict";
import {readFileSync, mkdirSync} from "node:fs";
import http from "node:http";
import path from "node:path";
import {chromium} from "playwright";

const root=path.resolve("frontend");
const read=filename=>readFileSync(path.join(root,filename),"utf8");
const index=read("index.html");
const platform=read("platform-saas-admin.html");
const serviceWorker=read("service-worker.js");
const version="20261203-accessibility-v5";
const link="enterprise-accessibility-v5.css?v="+version;
assert(index.includes(link),"School workspaces must load Phase 5 stylesheet");
assert(platform.includes(link),"Super Admin must load Phase 5 stylesheet");
assert(serviceWorker.includes("./"+link),"Phase 5 stylesheet must be available offline");
assert(index.indexOf("enterprise-finance-family-student-v4.css")<index.indexOf(link));
assert(platform.indexOf("enterprise-admin-detail.css")<platform.indexOf(link));
const css=read("enterprise-accessibility-v5.css");
assert(css.includes("prefers-reduced-motion")&&css.includes("forced-colors"));
assert(!css.includes("!important"),"Global important rules are prohibited");

const schoolStyles=["style.css","r37-final-ui.css","registration-form.css",
 "neon-edition.css","finance-enterprise.css","teacher-planning-library.css",
 "ghana-standards.css","sba-scores.css","enterprise-design-system.css",
 "enterprise-admin-detail.css","enterprise-academic-roles-v3.css",
 "enterprise-finance-family-student-v4.css","enterprise-accessibility-v5.css"];
const platformStyles=["style.css","platform-saas-admin.css","platform-r40-mobile.css",
 "workspace-canvas.css","r40-v9.css","platform-r40-v9-mfa-resilience.css",
 "platform-r40-v9-list-resilience.css","enterprise-design-system.css",
 "enterprise-admin-detail.css","enterprise-accessibility-v5.css"];
function html(kind){
 const school=kind==="school",styles=school?schoolStyles:platformStyles;
 const id=school?"appShell":"paConsole",surface=school?"content":"pa-content";
 const actionClass=school?"button primary":"pa-btn secondary";
 const message=school?'<p class="eds-transient-feedback">Saved successfully.</p>':
  '<div class="pa-status success" role="status">School standards saved successfully.</div>';
 return '<!doctype html><html lang="en"><head><meta charset="utf-8">'+
  '<meta name="viewport" content="width=device-width,initial-scale=1">'+
  styles.map(f=>'<link rel="stylesheet" href="/assets/'+f+'">').join("")+
  '</head><body class="eds-enterprise-ui">'+
  '<div id="'+id+'" style="display:block"><main class="'+surface+'">'+
  '<div class="'+(school?"page-head":"pa-page-head")+'"><div><h3>'+ (school?"School Administration":"Super Administration")+
  '</h3><p>Safe synthetic accessibility test only</p></div></div>'+
  '<section class="'+(school?"panel pad":"pa-panel pa-panel-body")+'">'+
  '<button type="button" data-focus class="'+actionClass+'">Save changes</button>'+
  '<label class="field" style="display:block;margin-top:16px"><span>Search records</span>'+
  '<input type="text" data-input aria-label="Search records"></label>'+
  message+'</section></main></div>'+
  '<div id="toastStack" class="toast-stack" role="status" aria-live="polite">'+
  '<div class="toast success" role="status"><span class="toast-symbol">✓</span><div>'+
  '<strong>Saved</strong><span>Changes recorded successfully.</span></div></div></div>'+
  '</body></html>';
}
const server=http.createServer((req,res)=>{
 const url=new URL(req.url||"/","http://localhost");
 if(url.pathname==="/school"||url.pathname==="/platform"){
   res.writeHead(200,{"content-type":"text/html;charset=utf-8"});
   res.end(html(url.pathname.slice(1)));return;
 }
 if(url.pathname.startsWith("/assets/")){
   const filename=url.pathname.slice(8);
   if(!/^[a-z0-9.\-]+\.css$/.test(filename)){res.writeHead(404);res.end();return}
   try{res.writeHead(200,{"content-type":"text/css"});res.end(read(filename));}
   catch{res.writeHead(404);res.end();}
   return;
 }
 res.writeHead(404);res.end();
});
await new Promise(ok=>server.listen(0,"127.0.0.1",ok));
const port=server.address().port;
const browser=await chromium.launch({headless:true});
try{
 mkdirSync("artifacts/cross-role-v5",{recursive:true});
 let count=0;
 for(const role of ["school","platform"]){
  for(const width of [1366,390]){
   const page=await browser.newPage({viewport:{width,height:820},deviceScaleFactor:1});
   const errors=[];page.on("pageerror",error=>errors.push(String(error)));
   await page.goto("http://127.0.0.1:"+port+"/"+role,{waitUntil:"networkidle"});
   await page.keyboard.press("Tab");
   assert(await page.locator("[data-focus]").evaluate(el=>el.matches(":focus-visible")),
    "First action should show keyboard focus: "+role+" "+width);
   const outline=await page.locator("[data-focus]").evaluate(el=>getComputedStyle(el).outlineWidth);
   assert(parseFloat(outline)>=2,"Visible focus outline must be at least 2px");
   const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
   assert(overflow<=1,"Unexpected viewport-wide overflow "+role+" "+width+": "+overflow);
   const toast=await page.locator("#toastStack .toast").evaluate(el=>({
     position:getComputedStyle(el).position,
     width:el.getBoundingClientRect().width,
     text:el.textContent.trim()
   }));
   assert(toast.width>120&&toast.width<=width,"Feedback toast should remain visible");
   assert(toast.text.includes("Saved"));
   await page.emulateMedia({reducedMotion:"reduce"});
   const motion=await page.locator("[data-focus]").evaluate(el=>getComputedStyle(el).transitionDuration);
   assert(motion.split(",").every(d=>{const value=d.trim();return value.endsWith("ms")?parseFloat(value)<=1:value.endsWith("s")&&parseFloat(value)<=0.001;}),"Reduced motion must disable practical animation (<=1ms), got "+motion);
   await page.screenshot({path:"artifacts/cross-role-v5/"+role+"-"+width+".png",fullPage:true});
   assert.deepEqual(errors,[],"No JavaScript errors are expected in static UI");
   console.log("PASS "+role+" "+width+"px focus, feedback, no overflow, reduced motion");
   await page.close();count++;
  }
 }
 console.log("PASS Phase 5 enterprise accessibility: "+count+" Chromium viewport cases");
}finally{
 await browser.close();
 await new Promise(ok=>server.close(ok));
}
