// Synthetic Chromium acceptance for the actual authenticated workspace theme.
// No real login, school records, API requests or Cloudflare deployment.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {chromium} from "playwright";

const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"../frontend");
const html={school:fs.readFileSync(path.join(ROOT,"index.html"),"utf8"),
  platform:fs.readFileSync(path.join(ROOT,"platform-saas-admin.html"),"utf8")};
const href="enterprise-workspace-sky-theme.css?v=20261213-workspace-sky-v1";
for(const kind of Object.keys(html))assert(html[kind].includes(href));
function links(kind){
  return [...html[kind].matchAll(/<link\s+rel="stylesheet"\s+href="([^"]+)"/g)]
    .map(m=>'<link rel="stylesheet" href="/asset/'+m[1]+'">').join("");
}
function cards(platform){
  const values=[
    ["Students","5","blue"],["Teachers","3","green"],
    ["Leadership","1","purple"],["Report Cards","5","gold"]
  ];
  return values.map(([name,value,tone])=>platform
    ?'<article class="pa-stat '+(tone==="blue"?"":tone)+'"><span class="pa-stat-icon">◆</span><div><span>'+name+'</span><strong>'+value+'</strong></div></article>'
    :'<article class="stat-card"><span class="stat-icon '+tone+'" aria-hidden="true">◆</span><div><span>'+name+'</span><strong>'+value+'</strong></div></article>'
  ).join("");
}
function fixture(kind,loggedIn){
  const platform=kind==="platform";
  const consoleNode=platform
    ?'<div id="paConsole" class="pa-app'+(loggedIn?'':' hidden')+'"><aside class="pa-sidebar"><strong>Edusentia</strong></aside><section class="pa-workspace"><header class="pa-topbar"><h2>Platform</h2></header><main class="pa-content"><div class="pa-page-head"><h3>Overview</h3></div><section class="pa-stat-grid">'+cards(true)+'</section><section class="pa-panel"><div class="pa-panel-head"><h4>Licensing</h4></div><div class="pa-panel-body">Protected test content</div></section></main></section></div>'
    :'<div id="appShell" class="app-shell'+(loggedIn?'':' hidden')+'"><aside class="sidebar"><strong>School</strong></aside><section class="workspace"><header class="topbar"><h2>Dashboard</h2></header><main id="content" class="content"><div class="page-head"><h3>School Dashboard</h3></div><section class="stat-grid">'+cards(false)+'</section><section class="panel"><div class="panel-header"><h3>Reports</h3></div><div class="panel-body">Protected test content</div></section></main></section></div>';
  const authNode=platform?'<section id="paAuthView" class="pa-auth-view'+(loggedIn?' hidden':'')+'"><h1>Platform sign in</h1></section>'
    :'<section id="authView" class="auth-view'+(loggedIn?' hidden':'')+'"><h1>School sign in</h1></section>';
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+links(kind)+'</head><body class="'+(platform?'pa-page ':'')+'eds-enterprise-ui">'+authNode+consoleNode+'</body></html>';
}
const MIME={".css":"text/css",".svg":"image/svg+xml",".js":"text/javascript",".webp":"image/webp",".avif":"image/avif",".png":"image/png",".jpg":"image/jpeg"};
const server=http.createServer((req,res)=>{
  const url=new URL(req.url,"http://127.0.0.1");
  const segments=url.pathname.split("/").filter(Boolean);
  if(segments.length===1&&["school","platform","school-login","platform-login"].includes(segments[0])){
    const loggedIn=!segments[0].endsWith("-login");
    const kind=segments[0].startsWith("platform")?"platform":"school";
    res.writeHead(200,{"Content-Type":"text/html; charset=utf-8"});
    res.end(fixture(kind,loggedIn));return;
  }
  if(segments[0]!=="asset"){res.writeHead(404);res.end();return;}
  const file=path.resolve(ROOT,...segments.slice(1));
  if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){
    res.writeHead(404);res.end();return;
  }
  res.writeHead(200,{"Content-Type":MIME[path.extname(file)]||"application/octet-stream"});
  fs.createReadStream(file).pipe(res);
});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
const origin="http://127.0.0.1:"+server.address().port;
let browser;
try{
  browser=await chromium.launch({headless:true});
  for(const kind of ["school","platform"]){
    for(const viewport of [{width:1440,height:900},{width:390,height:844}]){
      const page=await browser.newPage({viewport});
      await page.goto(origin+"/"+kind,{waitUntil:"networkidle"});
      const selected=kind==="school"?"#appShell .workspace":"#paConsole .pa-workspace";
      const panel=kind==="school"?"#appShell .panel":"#paConsole .pa-panel";
      const metric=kind==="school"?"#appShell .stat-card":"#paConsole .pa-stat";
      const result=await page.evaluate(({selected,panel,metric})=>{
        const workspace=document.querySelector(selected);
        return {
          background:getComputedStyle(workspace).backgroundImage,
          panelColour:getComputedStyle(document.querySelector(panel)).backgroundColor,
          metricGradients:[...document.querySelectorAll(metric)].map(el=>getComputedStyle(el).backgroundImage),
          metricBorders:[...document.querySelectorAll(metric)].map(el=>getComputedStyle(el).borderLeftColor),
          content:document.querySelector(panel).textContent
        };
      },{selected,panel,metric});
      assert(result.background.includes("edusentia-workspace-sky-v1.svg"),
        kind+" workspace canvas not visible at "+viewport.width);
      assert.equal(result.panelColour,"rgb(255, 255, 255)");
      assert.equal(result.metricGradients.length,4);
      assert(result.metricGradients.every(s=>s.includes("linear-gradient")));
      assert.equal(new Set(result.metricBorders).size,4);
      assert(result.content.includes("Protected test content"));
      // Navigating does not replace or lose the backdrop.
      await page.locator(panel+" .panel-header h3, "+panel+" .pa-panel-head h4").evaluate(el=>{el.textContent="Selected navigation";});
      assert((await page.locator(selected).evaluate(el=>getComputedStyle(el).backgroundImage)).includes("edusentia-workspace-sky-v1.svg"));
      await page.emulateMedia({media:"print"});
      const printable=await page.locator(selected).evaluate(el=>getComputedStyle(el));
      // Return primitive values, never DOM/CSSStyleDeclaration references.
      const print=await page.locator(selected).evaluate(el=>({
        image:getComputedStyle(el).backgroundImage,
        colour:getComputedStyle(el).backgroundColor
      }));
      assert.equal(print.image,"none");
      assert.equal(print.colour,"rgb(255, 255, 255)");
      await page.close();
    }
    const login=await browser.newPage();
    await login.goto(origin+"/"+kind+"-login",{waitUntil:"networkidle"});
    const auth=kind==="school"?"#authView":"#paAuthView";
    const shell=kind==="school"?"#appShell":"#paConsole";
    const authState=await login.evaluate(({auth,shell})=>({
      loginVisible:getComputedStyle(document.querySelector(auth)).display!=="none",
      consoleHidden:getComputedStyle(document.querySelector(shell)).display==="none",
      authBackground:getComputedStyle(document.querySelector(auth)).backgroundImage
    }),{auth,shell});
    assert(authState.loginVisible);
    assert(authState.consoleHidden);
    assert(!authState.authBackground.includes("edusentia-workspace-sky-v1.svg"));
    await login.close();
  }
  console.log("PASS: both authenticated console workspaces show blue canvas and semantic live-KPI card styling at desktop/mobile; login screens excluded; printed background white.");
}finally{
  await browser?.close();
  await new Promise(resolve=>server.close(resolve));
}
