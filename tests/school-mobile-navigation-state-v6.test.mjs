import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=file=>readFileSync(file,"utf8");

test("Phase 6 school mobile drawer exposes and maintains accessible state",()=>{
 const html=read("frontend/index.html"),app=read("frontend/app.js");
 assert.match(html,/id="menuButton"[^>]*aria-controls="sidebar"[^>]*aria-expanded="false"[^>]*aria-label="Open school navigation"/);
 assert.match(app,/function setSchoolMobileNav\(open=false\)/);
 assert.match(app,/button\?\.setAttribute\("aria-expanded",active\?"true":"false"\)/);
 assert.match(app,/button\?\.setAttribute\("aria-label",active\?"Close school navigation":"Open school navigation"\)/);
 assert.match(app,/addEventListener\("click",\(\)=>setSchoolMobileNav\(!byId\("sidebar"\)\?\.classList\.contains\("open"\)\)\)/);
 assert.match(app,/function observeSchoolMobileNav\(\)/);
 assert.match(app,/new MutationObserver\(sync\)\.observe\(sidebar,\{attributes:true,attributeFilter:\["class"\]\}\)/);
 assert.match(app,/event\.key!=="Escape"/);
 assert.match(app,/byId\("menuButton"\)\?\.focus\(\)/);
 assert.match(app,/if\(window\.innerWidth>820\)setSchoolMobileNav\(false\)/);
 assert.equal((app.match(/setSchoolMobileNav\(false\);/g)||[]).length,5,
  "External and internal role navigation must close the drawer and reset ARIA state");
});

test("Phase 6 keeps role/feature gates, file-download paths and backend behavior unchanged",()=>{
 const app=read("frontend/app.js");
 assert.match(app,/const ROLE_NAV_IDS=Object\.freeze/);
 assert.match(app,/item\.permission&&!permissionEnabled\(item\.permission\)&&r!=="system_admin"/);
 assert.match(app,/item\.feature&&!featureEnabled\(item\.feature\)&&r!=="system_admin"/);
 assert.match(app,/roles:\["parent_guardian"\],render:renderChildren/);
 assert.match(app,/const EXTERNAL_NAV_VIEW_PREFIX="extension:"/);
 assert.match(app,/if\(revision!==navigationRevision\)return/);
});

test("Phase 6 busts only the application shell JS while preserving finance and PWA contracts",()=>{
 const html=read("frontend/index.html"),sw=read("frontend/service-worker.js");
 const revision="app.js?v=20261203-mobile-nav-v6";
 assert(html.includes(revision)&&sw.includes("./"+revision));
 assert.match(html,/finance-accounts\.js\?v=20261224-fees-v2/);
 assert.match(html,/enterprise-finance-family-student-v4\.css\?v=20261203-family-finance-v4/);
 assert.match(sw,/edusentia-neon-v58-short-student-aliases-v1/);
 assert.match(html,/verify-card\.html/);
});

test("Android Back dismisses the drawer first and preserves edited SBA marks on cancellation",async()=>{
 const {runInNewContext}=await import("node:vm");
 const app=read("frontend/app.js");
 const source=app.slice(app.indexOf("  const androidBack="),app.indexOf("  // Keep the school mobile drawer"));
 const state={view:"dashboard",session:{}};
 let back,open=false,dirty=false,confirmations=0,armed=0;
 const env={
   state,platformMode:false,window:{navigator:{userAgent:"Android"},addEventListener:(name,fn)=>{if(name==="popstate")back=fn}},
   history:{pushState(){armed++}},MutationObserver:class{observe(){}},
   document:{body:{},querySelectorAll:()=>[],querySelector:selector=>selector.includes(".is-dirty")&&dirty},
   byId:()=>({classList:{contains:()=>open}}),dismissSchoolDrawer(){open=false},
   confirmAction:async()=>{confirmations++;return false},
   navigate(view){state.rememberView(view);state.view=view}
 };
 runInNewContext(source,env);
 env.navigate("reports");env.navigate("sba_scores");env.navigate("sba_scores");
 assert.equal(armed,1);
 open=true;await back();assert.equal(open,false);assert.equal(state.view,"sba_scores");
 dirty=true;await back();assert.equal(confirmations,1);assert.equal(state.view,"sba_scores");
 dirty=false;await back();assert.equal(state.view,"reports");
 await back();assert.equal(state.view,"dashboard");assert.equal(state.priorViews.length,0);
});
