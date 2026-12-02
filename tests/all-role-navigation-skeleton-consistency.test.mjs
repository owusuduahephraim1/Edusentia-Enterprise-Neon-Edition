import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source=fs.readFileSync("frontend/app.js","utf8");
const platform=fs.readFileSync("frontend/platform-saas-admin.js","utf8");
const ghanaCss=fs.readFileSync("frontend/ghana-standards.css","utf8");
const shellCss=fs.readFileSync("frontend/style.css","utf8");

const rolesSource=source.match(/const ROLE_NAV_IDS=Object\.freeze\((\{[\s\S]*?\})\);/);
assert.ok(rolesSource,"Role inventory must be present");
const roles=vm.runInNewContext("("+rolesSource[1]+")");
const first=source.indexOf("  // Navigation is a real loading transition");
const last=source.indexOf("  function registerView(item){",first);
assert.ok(first>=0&&last>first,"Shared role navigation function is identifiable");
const code=source.slice(first,last);
const drain=async queue=>{
  // Each RAF tick is discrete, like a browser's before-paint callback.
  const callbacks=queue.splice(0);
  for(const fn of callbacks)fn();
  await Promise.resolve();
};

function schoolRoute(id){
  const queue=[];
  const content={innerHTML:"old",attrs:{},setAttribute(k,v){this.attrs[k]=v;},
    focus(){this.focused=true;}};
  const title={textContent:""},subtitle={textContent:""};
  const nav={querySelectorAll(){return []}};
  const sidebar={classList:{remove(){}}};
  const nodes={content,pageTitle:title,pageSubtitle:subtitle,mainNav:nav,sidebar};
  let rendered=0;
  const item={id,label:id,subtitle:"Section",render:()=>{
    rendered++;content.innerHTML="REAL:"+id;
  }};
  const context={
    requestAnimationFrame:fn=>queue.push(fn),
    externalNavForCurrentSession:()=>null,
    orderedNavItems:()=>[item],NAV:[item],
    endExternalWorkspaceLoading:()=>{},byId:name=>nodes[name],
    setBusy:()=>{},showWorkspaceNavigationLoading:label=>{
      content.innerHTML="SKELETON:"+label;
      content.attrs["aria-busy"]="true";
    },
    planUpgradeRequired:()=>false,renderPlanUpgradeRequired:()=>{},
    pageError:e=>String(e),setSync:()=>{},
    navigator:{onLine:true},state:{view:""}
  };
  const navigate=vm.runInNewContext("(function(){"+code+
    "return navigate;})()",context);
  return {navigate,queue,content,context,get rendered(){return rendered;}};
}

test("every declared school role/menu view gets the common skeleton before any view renderer",async()=>{
  let checked=0;
  for(const [role,viewIds] of Object.entries(roles)){
    assert.ok(Array.isArray(viewIds)&&viewIds.length,role);
    for(const id of viewIds){
      const route=schoolRoute(id);
      const result=route.navigate(id);
      assert.match(route.content.innerHTML,new RegExp("SKELETON:"+id),
        role+" "+id+" must show the full page loader immediately");
      assert.equal(route.rendered,0,role+" "+id+" must not skip the loader");
      await drain(route.queue);
      assert.equal(route.rendered,0,role+" "+id+" loader must survive first browser paint");
      await drain(route.queue);
      await result;
      assert.equal(route.rendered,1,role+" "+id+" must render exactly once");
      assert.equal(route.content.innerHTML,"REAL:"+id);
      assert.equal(route.content.attrs["aria-busy"],"false");
      checked++;
    }
  }
  assert.ok(Object.keys(roles).length>=7,"The school role coverage must stay broad");
  assert.ok(checked>=45,"All registered role navigation IDs must be exercised, not just Dashboard");
});

test("superseded school navigations do not render a stale view",async()=>{
  const queue=[];
  const content={innerHTML:"",setAttribute(){},focus(){}};
  const nodes={content,pageTitle:{},pageSubtitle:{},mainNav:{querySelectorAll:()=>[]},
    sidebar:{classList:{remove(){}}}};
  const rendered=[];
  const items=["dashboard","students"].map(id=>({id,label:id,subtitle:"",
    render:()=>{rendered.push(id);content.innerHTML=id;}}));
  const context={requestAnimationFrame:fn=>queue.push(fn),
    externalNavForCurrentSession:()=>null,orderedNavItems:()=>items,NAV:items,
    endExternalWorkspaceLoading:()=>{},byId:id=>nodes[id],setBusy(){},
    showWorkspaceNavigationLoading:label=>{content.innerHTML="Loading "+label;},
    planUpgradeRequired:()=>false,pageError:e=>String(e),setSync(){},
    navigator:{onLine:true},state:{view:""}};
  const navigate=vm.runInNewContext("(function(){"+code+"return navigate})()",context);
  const firstRun=navigate("dashboard");
  const secondRun=navigate("students");
  await drain(queue);
  await drain(queue);
  await Promise.all([firstRun,secondRun]);
  assert.deepEqual(rendered,["students"]);
  assert.equal(content.innerHTML,"students");
});

test("external Student/Parent/Accounts role menus keep the skeleton through a content replacement and paint",async()=>{
  const i=source.indexOf("  let externalLoading=null;");
  const j=source.indexOf("  function pageError(",i);
  assert.ok(i>=0&&j>i);
  const timers=new Map(),queue=[];let timerId=0,observer;
  const workspace={children:[],classList:{contains:name=>name==="workspace"},
    appendChild(node){this.children.push(node);node.parentElement=this;}};
  const content={parentElement:workspace,attrs:{},innerHTML:"Old Student Portal",
    setAttribute(name,value){this.attrs[name]=value;}};
  const nodes={content};
  class TestObserver{
    constructor(fn){this.fn=fn;observer=this;}
    observe(target,options){
      assert.equal(target,content);assert.equal(options.subtree,true);
      assert.equal(options.attributes,true);assert.equal(options.characterData,true);
    }
    disconnect(){this.disconnected=true;}
    notify(records){this.fn(records);}
  }
  const document={createElement:()=>({className:"",innerHTML:"",removed:false,
    remove(){this.removed=true;},contains(n){return n===this;}})};
  const context={document,MutationObserver:TestObserver,byId:id=>nodes[id],
    escapeHtml:x=>String(x).replaceAll("<","&lt;"),
    loading:x=>'<section class="eds-loading--page">'+x+'</section>',
    requestAnimationFrame:fn=>queue.push(fn),
    setTimeout:(fn,ms)=>{const id=++timerId;timers.set(id,{fn,ms});return id;},
    clearTimeout:id=>timers.delete(id)};
  const api=vm.runInNewContext("(function(){"+source.slice(i,j)+
    "return {beginExternalWorkspaceLoading,endExternalWorkspaceLoading};})()",context);
  api.beginExternalWorkspaceLoading("Parent Reports");
  const overlay=workspace.children[0];
  assert.match(overlay.innerHTML,/Loading Parent Reports/);
  assert.match(overlay.innerHTML,/eds-loading-pagehead/);
  assert.equal(overlay.removed,false);
  assert.equal(content.innerHTML,"Old Student Portal",
    "Legacy module DOM must be preserved while its trusted click runs");
  content.innerHTML="Updated Parent Reports";
  observer.notify([{target:content}]);
  assert.equal(overlay.removed,false,"Synchronous module render must not erase the loader before paint");
  await drain(queue);
  assert.equal(overlay.removed,false,"Loader must remain during the first actual paint");
  await drain(queue);
  assert.equal(overlay.removed,true);
  assert.equal(content.attrs["aria-busy"],"false");
  assert.ok(observer.disconnected);
  assert.equal(timers.size,0);
  assert.match(shellCss,/\.workspace>\.eds-navigation-pending\{inset:80px 0 0/);
  assert.match(shellCss,/@media\(max-width:820px\)\{\.workspace>\.eds-navigation-pending/);
});

test("Platform Super Administrator renders a skeleton in every cached menu for one painted frame",async()=>{
  const begin=platform.indexOf("let platformNavigationSequence=0");
  const end=platform.indexOf("function pageHead(",begin);
  assert.ok(begin>=0&&end>begin);
  const section=platform.slice(begin,end);
  const queue=[];
  const content={innerHTML:"",attrs:{},setAttribute(k,v){this.attrs[k]=v;},
    focus(){}};
  const dom={"#paContent":content,"#paPageTitle":{textContent:""},
    "#paPageSubtitle":{textContent:""}};
  const doc={querySelectorAll:()=>[]};
  const platformTitles=platform.match(/const titles=(\{[\s\S]*?\});/);
  assert.ok(platformTitles,"The actual Platform menu inventory must be parsed");
  const titles=vm.runInNewContext("("+platformTitles[1]+")");
  assert.ok(Object.keys(titles).length>=9,"All Platform Super Administrator sections must be exercised");
  const state={view:"overview",model:{}},rendered=[];
  const context={state,titles,document:doc,sessionStorage:{setItem(){}},
    setMobileDrawer(){},requestAnimationFrame:fn=>queue.push(fn),
    $:key=>dom[key],platformWorkspaceLoading:view=>"PLATFORM-SKELETON:"+view,
    render:()=>{rendered.push(state.view);content.innerHTML="REAL:"+state.view;},
    loadPackages:async()=>{},reconcileCapacitySnapshots:async()=>{},
    status(){},window:{scrollTo(){}}};
  const setView=vm.runInNewContext("(function(){"+section+"return setView})()",context);
  for(const name of Object.keys(titles)){
    setView(name);
    assert.equal(content.innerHTML,"PLATFORM-SKELETON:"+name);
    assert.equal(content.attrs["aria-busy"],"true");
    await drain(queue);
    assert.equal(content.innerHTML,"PLATFORM-SKELETON:"+name);
    await drain(queue);
    assert.equal(content.innerHTML,"REAL:"+name);
    assert.equal(rendered.at(-1),name);
  }
  assert.match(platform,/platformNavPaintPending\)return;/);
  assert.match(platform,/requestAnimationFrame\(\(\)=>requestAnimationFrame/);
});

test("Ghana save remains anchored at right even when success status becomes hidden",()=>{
  assert.match(ghanaCss,/\.gh-actions\{display:flex;justify-content:flex-end;/);
  assert.match(ghanaCss,/#ghanaStatus\{flex:1 1 auto;min-width:0;margin-right:auto\}/);
  assert.match(ghanaCss,/#ghSave\{flex:0 0 auto;margin-left:auto/);
  assert.match(ghanaCss,/#ghSave\{align-self:flex-end;max-width:100%/);
  const app=fs.readFileSync("frontend/ghana-standards.js","utf8");
  assert.match(app,/<div id="ghanaStatus" role="status"/);
  assert.match(app,/id="ghSave">Save school standards/);
  const ci=fs.readFileSync(".github/workflows/ghana-cass-evidence-ci.yml","utf8");
  assert.match(ci,/scripts\/ghana-cass-browser-smoke\.mjs/);
  const browserTest=fs.readFileSync("scripts/ghana-cass-browser-smoke.mjs","utf8");
  assert.match(browserTest,/Mobile Ghana Save button must stay right when success feedback fades away/);
  assert.match(browserTest,/Desktop Ghana Save button must not move when the status message reappears/);
});
