import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const read=p=>fs.readFileSync(p,"utf8");

test("all school navigation paths display the same inline content-area skeleton",()=>{
  const shell=read("frontend/app.js");
  const css=read("frontend/style.css");
  const index=read("frontend/index.html");
  const worker=read("frontend/service-worker.js");

  assert.match(shell,/function showWorkspaceNavigationLoading\(label,subtitle=""\)/);
  assert.match(shell,/content\.innerHTML='<div class="page-head eds-loading-pagehead"/);
  assert.match(shell,/loading\("Loading "\+name,\{layout:"page"\}\)/);
  assert.match(shell,/showWorkspaceNavigationLoading\(item\.label,item\.subtitle\)/);
  assert.ok(shell.includes('function navigationPaint(){'));
  assert.ok(shell.includes('await navigationPaint();'));
  assert.ok(shell.includes('if(revision!==navigationRevision)return;'));
  assert.match(shell,/const revision=\+\+navigationRevision/);
  assert.match(shell,/requestAnimationFrame\(\(\)=>requestAnimationFrame\(resolve\)\)/);
  assert.match(shell,/beginExternalWorkspaceLoading\(item\.label\)/);
  assert.match(shell,/beginExternalWorkspaceLoading\(external\.label\)/);
  assert.match(shell,/endExternalWorkspaceLoading\(\);\s*state\.view=item\.id/);
  assert.match(shell,/new MutationObserver\(mutations=>/);
  assert.match(shell,/overlay\.className="eds-navigation-pending"/);
  assert.match(css,/\.eds-navigation-pending\{position:absolute/);
  assert.match(shell,/setBusy\(true\);\s*showWorkspaceNavigationLoading/);
  assert.match(shell,/\s*const external=externalNavForCurrentSession\(id\)/);
  assert.match(shell,/aria-live="polite"/);
  assert.match(shell,/eds-loading-records/);
  assert.match(css,/\.eds-loading--page\{min-height/);
  assert.match(css,/\.eds-loading-records\{margin-top/);
  assert.match(css,/\.content\[aria-busy="true"\]::before/);
  assert.match(css,/@media\(prefers-reduced-motion:reduce\)/);
  assert.match(css,/animation:none!important/);
  assert.match(index,/app\.js\?v=20261203-mobile-nav-v6/);
  assert.match(worker,/app\.js\?v=20261203-mobile-nav-v6/);
  assert.match(index,/class="loader-shell"/,"existing startup remains separate");
  assert.doesNotMatch(css.slice(css.indexOf("/* All school navigation"),css.indexOf("@media(max-width:850px)")),
    /edusentia-loading-workspace\.svg|loader-education-bg\.svg/,"workspaces must not reuse the startup image");
});

test("first navigation into school records retains the full-page skeleton until data arrives",()=>{
  const shell=read("frontend/app.js");
  for(const view of ["linked children","academic configuration","finance summary","Principal record"]){
    assert.ok(shell.includes('loading("Loading '+view+'",{layout:"page"})'),view+" should use the shared page loader");
  }
  for(const [subject,loader] of [["Students","students"],["Teachers","teachers"]]){
    assert.ok(shell.includes('${loading("Loading '+loader+'",{layout:"page"})}'),subject+" should render the page skeleton before data fetch");
    assert.match(shell,new RegExp('box\\.innerHTML=loading\\("Loading '+loader+'",initial\\?\\{layout:"page"\\}:\\{\\}\\)'));
  }
  assert.ok(shell.includes('async function loadStudents(q,initial=false){'));
  assert.ok(shell.includes('await loadStudents("",true);'));
  assert.ok(shell.includes('async function loadTeachers(initial=false){'));
  assert.ok(shell.includes('await loadTeachers(true);'));
  // A filtered search still uses a local loader, not the full-page skeleton.
  assert.ok(shell.includes('loadStudents(byId("studentSearch").value.trim());'));
  assert.ok(shell.includes('loadTeachers();'));
});

test("every registered role, extension, and standalone platform console uses the same content-first loading pattern",()=>{
  const shell=read("frontend/app.js");
  const teacher=read("frontend/teacher-planning-library.js");
  const student=read("frontend/tenant-student-portal-v2.js");
  const accounts=read("frontend/tenant-accountant-dashboard-v1.js");
  const directory=read("frontend/tenant-accountant-student-roles-v2.js");
  const parent=read("frontend/tenant-accountant-parent-follow-up-v1.js");
  const staff=read("frontend/tenant-hr-staff-v1.js");
  const platform=read("frontend/platform-saas-admin.js");
  const platformStyle=read("frontend/platform-saas-admin.css");
  const platformHtml=read("frontend/platform-saas-admin.html");
  const sw=read("frontend/service-worker.js");
  for(const role of ["system_admin","principal","class_teacher","subject_teacher","parent_guardian","student","accountant","accounts_office"]){
    assert.match(shell,new RegExp(role),"role "+role+" must be supported by shared shell");
  }
  assert.match(shell,/installExternalNavigationController\(\)/);
  assert.match(shell,/registerExternalNavButton\(button\)/);
  assert.match(shell,/beginExternalWorkspaceLoading\(item.label\)/);
  assert.match(student,/window.EdusentiaShell\?\.loading\?\.\("Loading Student Portal",\{layout:"page"\}\)/);
  assert.match(student,/window.EdusentiaShell\?\.loading\?\.\("Loading "\+moduleMeta\(\)\[1\],\{layout:"page"\}\)/);
  assert.match(accounts,/window.EdusentiaShell\?\.loading\?\.\("Loading Accountant Dashboard",\{layout:"page"\}\)/);
  assert.match(directory,/window.EdusentiaShell\?\.loading\?\.\("Loading Accounts Office Staff",\{layout:"page"\}\)/);
  assert.match(parent,/window.EdusentiaShell\?\.loading\?\.\("Loading contact history"\)/);
  assert.match(staff,/window.EdusentiaShell\?\.loading\?\.\("Loading staff directory",\{layout:"page"\}\)/);
  assert.match(teacher,/loading\("Loading curriculum and planning records",\{layout:"page"\}\)/);
  assert.match(platform,/function platformWorkspaceLoading\(view=state.view\)/);
  assert.match(platform,/class="pa-workspace-loading eds-loading eds-loading--page"/);
  assert.match(platform,/class="eds-loading-records"/);
  assert.match(platform,/class="eds-loading-skeleton-card"/);
  assert.match(platformStyle,/\.pa-workspace-loading\.eds-loading--page\{/);
  assert.match(platformHtml,/platform-saas-admin\.css\?v=platform-global-loader-v2/);

  assert.match(platformStyle,/\.pa-workspace-loading-grid\{display:grid/);
  assert.match(platformHtml,/platform-saas-admin\.js\?v=platform-licensing-flow-v1/);
  assert.match(sw,/edusentia-neon-v57-student-directory-full-height-v1/);
  assert.ok(sw.includes('./platform-saas-admin.js?v=platform-licensing-flow-v1'));
  assert.ok(sw.includes('./license-renewal-centre.css?v=renewal-hero-flow-v3'));
  assert.ok(sw.includes('./license-renewal-centre.js?v=renewal-layout-v2'));
  assert.ok(sw.includes('./platform-saas-admin.css?v=platform-global-loader-v2'));
  assert.match(sw,/\.\/style\.css\?v=20261202-nursery-ui-v1/);
});
test("enterprise ID cards inherit navigation-owned skeleton without bespoke loader changes",()=>{
  const source=read("frontend/parity-enterprise-workspaces.js");
  const idStart=source.indexOf("  async function renderIdCards(){");
  const idEnd=source.indexOf("  async function renderInsights(){",idStart);
  assert.ok(idStart>=0&&idEnd>idStart);
  const idLoader=source.slice(idStart,idEnd);
  assert.ok(idLoader.includes('loading("Loading ID card console")'));
  const shell=read("frontend/app.js");
  assert.ok(shell.includes('byId("content")?.getAttribute("aria-busy")==="true"'));
  assert.ok(shell.includes('!options?.layout&&byId("content")'));
});

test("shared loading markup is readable, escaped, and has structural placeholders only for page states",()=>{
  const shell=read("frontend/app.js");
  const start=shell.indexOf('  function loading(label="Loading records",options={}){');
  const end=shell.indexOf('  function showWorkspaceNavigationLoading',start);
  assert.ok(start>=0 && end>start,"shared loading helper must be stable");
  const source=shell.slice(start,end);
  const escapeHtml=value=>String(value??"").replace(/&/g,"&amp;")
    .replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
  const content={busy:false,getAttribute:name=>name==="aria-busy"?(content.busy?"true":"false"):null};
  const create=vm.runInNewContext('(function(){'+source+'return loading;})()', {
    escapeHtml,byId:id=>id==="content"?content:null
  });

  const page=create("Loading Teacher Library",{layout:"page"});
  const inline=create("Loading students");
  assert.match(page,/role="status"/);
  assert.match(page,/aria-live="polite"/);
  assert.match(page,/eds-loading--page/);
  assert.match(page,/eds-loading-skeleton/);
  assert.match(page,/eds-loading-records/);
  assert.match(page,/Loading Teacher Library/);
  assert.doesNotMatch(inline,/eds-loading-records|eds-loading-skeleton/);
  assert.match(inline,/role="status"/);
  // Every navigation, including legacy ID Card Management, inherits the
  // complete three-card skeleton automatically while the workspace is busy.
  content.busy=true;
  const idCards=create("Loading ID card console");
  assert.match(idCards,/eds-loading--page/);
  assert.equal((idCards.match(/eds-loading-skeleton-card/g)||[]).length,3);
  assert.equal((idCards.match(/eds-loading-record"/g)||[]).length,4);
  const localAction=create("Searching ID cards",{layout:"inline"});
  assert.doesNotMatch(localAction,/eds-loading-skeleton/);
  content.busy=false;
  assert.doesNotMatch(create("Loading ID card console"),/eds-loading-skeleton/);
  const unsafe=create('<img src=x onerror=alert(1)>');
  assert.doesNotMatch(unsafe,/<img/);
  assert.match(unsafe,/&lt;img/);
});

test("student and other extension navigation preserves active workspace DOM until the module renders",()=>{
  const shell=read("frontend/app.js");
  const start=shell.indexOf("  let externalLoading=null;");
  const end=shell.indexOf("  function pageError(",start);
  assert.ok(start>=0 && end>start,"extension loading controls should be available");
  const liveView='<div id="studentPortalModuleContent">Existing Student Portal</div>';
  const children=[];
  const attributes={};
  const content={
    innerHTML:liveView,
    setAttribute(name,value){attributes[name]=value;},
    appendChild(node){children.push(node);node.parentElement=this;},
  };
  let observer=null;
  class Observer{
    constructor(callback){this.callback=callback;observer=this;this.active=true;}
    observe(node,options){assert.equal(node,content);assert.equal(options.subtree,true);}
    disconnect(){this.active=false;}
    notify(records){this.callback(records);}
  }
  const document={createElement:()=>({
    className:"",innerHTML:"",removed:false,
    remove(){this.removed=true;},
    contains(node){return node===this;},
  })};
  const context={
    document,MutationObserver:Observer,byId:id=>id==="content"?content:null,
    loading:name=>'<section role="status">'+name+'</section>',
    setTimeout:()=>17,clearTimeout:()=>{}
  };
  const api=vm.runInNewContext('(function(){'+shell.slice(start,end)+
    'return {beginExternalWorkspaceLoading,endExternalWorkspaceLoading};})()',context);
  api.beginExternalWorkspaceLoading("Student Results");
  assert.equal(content.innerHTML,liveView,"clicking a Student Portal module must not erase its existing view");
  assert.equal(children.length,1);
  assert.equal(children[0].className,"eds-navigation-pending");
  assert.equal(attributes["aria-busy"],"true");
  observer.notify([{target:content}]);
  assert.equal(children[0].removed,true);
  assert.equal(observer.active,false);
  assert.equal(attributes["aria-busy"],"false");
});
