// Exercise production Users and Access renderer in real Chromium, with
// synthetic accounts only. No live login, API mutations or school data.
import assert from "node:assert/strict";
import {readFileSync,mkdirSync} from "node:fs";
import path from "node:path";
import http from "node:http";
import {chromium} from "playwright";

const root=path.resolve("frontend");
const source=readFileSync(path.join(root,"parity-enterprise-workspaces.js"),"utf8");
const start=source.indexOf("  async function renderUsers(){");
const end=source.indexOf("\n  async function createPrivacyRequest(){",start);
assert(start>0&&end>start,"Missing real Users and Access renderer");
const render=source.slice(start,end);
const assets=["style.css","enterprise-design-system.css","enterprise-accessibility-v5.css","enterprise-sticky-headers-v7.css","enterprise-sticky-headers-v8.css","users-access-responsive-v1.css","enterprise-workspace-sky-theme.css","enterprise-sticky-headers-v8.js","assets/edusentia-mark.svg"];
const qaUsers=Array.from({length:32},(_,i)=>({
 id:"00000000-0000-4000-8000-"+String(i+1).padStart(12,"0"),
 full_name:"Synthetic QA User "+String(i+1).padStart(2,"0"),
 email:"synthetic"+i+"@qa.invalid",phone:"000000"+i,staff_no:"QA-"+i,
 role:["system_admin","class_teacher","subject_teacher","parent_guardian"][i%4],
 active:i%9!==0,mfa_required:i%3!==0,must_change_password:i%5===0,
 access:Array.from({length:6},(_,j)=>({class_name:"Basic "+(j+1),subject_name:"Creative Arts and Computing"})),
 last_seen_at:"2026-12-14T11:30:00Z"
}));
function installMocks(){
 window.byId=id=>document.getElementById(id);
 window.arr=x=>Array.isArray(x)?x:[];
 window.firstArray=x=>Array.isArray(x)?x:[];
 window.local={users:{}};
 window.ROLE_LABELS={system_admin:"System Administrator",principal:"Principal",class_teacher:"Class Teacher",subject_teacher:"Subject Teacher",parent_guardian:"Parent / Guardian",accountant:"Accountant",student:"Student"};
 window.esc=x=>String(x??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 window.title=x=>String(x||"").replaceAll("_"," ").replace(/\b\w/g,c=>c.toUpperCase());
 window.sectionHead=(name,subtitle,actions="")=>'<div class="page-head"><div><h3>'+esc(name)+'</h3><p>'+esc(subtitle)+'</p></div><div class="page-actions">'+actions+'</div></div>';
 window.loading=()=>'<section class="panel pad">Loading users</section>';
 window.empty=x=>'<p class="empty">'+esc(x)+'</p>';
 window.pageError=x=>'<p class="error">'+esc(x?.message||x)+'</p>';
 window.formatDateTime=x=>x?new Date(x).toLocaleString("en-GB",{timeZone:"Africa/Accra"}):"—";
 window.generatedPassword=()=>"SyntheticPass123!";
 window.formValues=form=>Object.fromEntries(new FormData(form));
 window.friendly=e=>String(e?.message||e);
 window.showMessage=(id,msg)=>{byId(id).textContent=msg;};
 window.notify=()=>{};
 window.role=()=>"system_admin";
 window.closeModal=()=>document.getElementById("qaDialog")?.remove();
 window.openModal=(name,subtitle,body,footer="")=>{
   closeModal();
   const d=document.createElement("dialog");d.id="qaDialog";
   d.innerHTML='<h2>'+esc(name)+'</h2><p>'+esc(subtitle)+'</p><div class="modal-body">'+body+'</div><footer>'+footer+'</footer>';
   document.body.appendChild(d);d.showModal();
 };
 window.EdusentiaShell={state:{session:{user:{id:"00000000-0000-4000-8000-000000000001"}}}};
 window.EdusentiaConfirm=async()=>false;
 window.certified=async name=>{
   await new Promise(resolve=>setTimeout(resolve,55));
   if(name==="list_profiles_with_access")return {profiles:window.qaRows,student_records:[],accountant_records:[],classes:[],teacher_records:[],headteacher_records:[]};
   if(name==="list_guardian_portal_accounts")return {rows:[]};
   if(name==="generate_nip_user_email")return "qa@qa.invalid";
   throw Error("Unexpected test RPC "+name);
 };
 window.calls=[];
 window.api=window.EdusentiaShell.api=()=>({guardianAccountRecords:async()=>({rows:[{id:"guardian-qa",full_name:"Synthetic Guardian",children:[{full_name:"Synthetic Student"}]}]}),
   directoryUserManagement:async(action,payload)=>{
     window.calls.push([action,payload.role,payload.guardian_record_id,payload.user_id??null]);
     if(window.calls.length===1)throw Error("Synthetic directory conflict");
     await new Promise(resolve=>setTimeout(resolve,100));
     return {email:"qa@qa.invalid"};
   },
   adminUserManagement:async()=>{throw Error("Synthetic QA account mutation not allowed");}});
}
const styles=assets.filter(x=>x.endsWith(".css")).map(x=>'<link rel="stylesheet" href="/asset/'+x+'">').join("");
const boot="window.qaRows="+JSON.stringify(qaUsers)+";("+installMocks.toString()+")();"+render+"\nwindow.runUsers=renderUsers;";
const fixture='<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+styles+
 '<style>body{margin:0}.topbar{min-height:70px}dialog{width:min(670px,calc(100vw - 24px));max-height:84vh;overflow:auto;border:0;border-radius:16px;padding:18px}dialog footer{display:flex;gap:12px;margin-top:12px}</style></head><body class="eds-enterprise-ui">'+
 '<div id="appShell" class="app-shell"><aside class="sidebar">Synthetic QA school</aside><section class="workspace"><header class="topbar">Synthetic Users and Access, NO LIVE DATA</header><main id="content" class="content"></main></section></div>'+
 '<script>'+boot+'</script><script src="/asset/enterprise-sticky-headers-v8.js"></script></body></html>';
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,"http://localhost").pathname;
 if(url==="/fixture"){res.writeHead(200,{"content-type":"text/html"});res.end(fixture);return;}
 if(url.startsWith("/asset/")){
   const name=url.slice(7);
   if(!assets.includes(name)){res.writeHead(404);res.end();return;}
   res.writeHead(200,{"content-type":name.endsWith(".css")?"text/css":name.endsWith(".js")?"text/javascript":"image/svg+xml"});
   res.end(readFileSync(path.join(root,name)));return;
 }
 res.writeHead(404);res.end();
});
await new Promise(ok=>server.listen(0,"127.0.0.1",ok));
const browser=await chromium.launch({headless:true});
try{
 mkdirSync("artifacts/users-access-responsive",{recursive:true});
 for(const [width,height] of [[1728,900],[1440,900],[1024,768],[768,900],[390,844],[320,640]]){
   const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1});
   const errors=[];page.on("pageerror",e=>errors.push(String(e)));
   await page.goto("http://127.0.0.1:"+server.address().port+"/fixture",{waitUntil:"networkidle"});
   const request=page.evaluate(()=>window.runUsers());
   await page.waitForTimeout(12);
   assert.equal(await page.locator("#userAdd").count(),0,"Loading header must not duplicate action IDs");
   await request;
   await page.waitForFunction(()=>document.querySelector("#content #userAdd"));
   assert.equal(await page.locator("#userAdd").count(),1);
   assert.equal(await page.locator("#userCredentials").count(),1);
   assert.equal(await page.locator("#userResults tbody tr").count(),32);
   const list=page.locator("#userResults .table-wrap");
   const box=await list.evaluate(e=>({height:e.clientHeight,scrollHeight:e.scrollHeight,width:e.clientWidth,scrollWidth:e.scrollWidth,bottom:e.getBoundingClientRect().bottom}));
   assert(box.height>=335,"User list height "+box.height+" on "+width);
   assert(box.scrollHeight>box.height+80,"User list must scroll vertically on "+width);
   assert(box.scrollWidth<=box.width+3,"Lateral scrolling detected on "+width);
   await list.evaluate(e=>e.scrollTop=300);
   assert((await list.evaluate(e=>e.scrollTop))>100);
   const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
   assert(overflow<=4,"Page horizontal overflow "+overflow+" at "+width);
   if(width>=1024)assert(height-box.bottom<180,"User list does not extend toward footer on "+width);
   // Class allocation previews remain compact until the user expands
   // them. On phones, the account-security fields can also be toggled.
   const access=page.locator("#userResults .eds-user-access-details").first();
   assert.equal(await access.getAttribute("open"),null);
   await access.locator("summary").click();
   assert.equal(await access.getAttribute("open"),"");
   assert.equal(await access.locator(".eds-user-access-all .chip").count(),6);
   await access.locator("summary").click();
   if(width<=780){
     const row=page.locator("#userResults tbody tr").first();
     const toggle=row.locator("[data-user-toggle]");
     assert.equal(await toggle.getAttribute("aria-expanded"),"false");
     assert.equal(await row.locator("td").nth(2).isVisible(),false);
     await toggle.click();
     assert.equal(await toggle.getAttribute("aria-expanded"),"true");
     assert.equal(await row.locator("td").nth(2).isVisible(),true);
     await toggle.click();
     assert.equal(await toggle.getAttribute("aria-expanded"),"false");
   }
   await page.addScriptTag({path:path.join(root,"tenant-user-access-linkage-v4.js")});
   await page.locator("#userAdd").click();
   await page.locator("#userForm").waitFor();
   assert.equal(await page.locator("#qaDialog h2").textContent(),"Create User Account");
   for(const role of ["class_teacher","subject_teacher","principal","accountant","parent_guardian"]){
     await page.selectOption("#userRoleSelect",role);
     const required=page.locator('#userForm [name="mfa_required"]');
     assert.equal(await required.isVisible(),role==="accountant",role);
     assert(await required.isDisabled());
     assert.equal(await required.isChecked(),role==="accountant");
   }
   await page.selectOption("#userStaffSelect","guardian-qa");
   await page.fill("#adminUserPassword","SyntheticOnly123!");
   await page.click("#userSave");
   assert.equal(await page.textContent("#userFormMessage"),"Synthetic directory conflict");
   await page.press("#adminUserPassword","Enter");
   await page.evaluate(()=>document.querySelector("#userSave")?.click());
   await page.waitForSelector("#createdCredentialEmail",{timeout:4000});
   assert.deepEqual(await page.evaluate(()=>window.calls),Array(2).fill(["create","parent_guardian","guardian-qa",null]));
   await page.click("#createdCredentialClose");
   await page.locator("#userCredentials").click();
   await page.locator("#credentialRows").waitFor();
   await page.locator("#credentialClose").click();
   await page.locator("#userSearch").fill("Synthetic QA User 02");
   assert.equal(await page.locator("#userResults tbody tr").count(),1);
   assert.match(await page.locator("#userDirectoryCount").textContent(),/Showing 1 of 32/);
   await page.locator("#userSearch").fill("");
   await page.locator("#userRoleFilter").selectOption("class_teacher");
   assert.equal(await page.locator("#userResults tbody tr").count(),8);
   await page.locator("#userRoleFilter").selectOption("");
   await page.locator("#userResults [data-user-edit]").first().click();
   await page.locator("#userForm").waitFor();
   assert.equal(await page.locator("#qaDialog h2").textContent(),"Edit User Account");
   await page.locator("#userCancel").click();
   if(width===1728||width===390)await page.screenshot({path:"artifacts/users-access-responsive/"+width+".png"});
   assert.deepEqual(errors,[],"Users and Access script errors at "+width);
   console.log("PASS "+width+"x"+height+": Create user, Credentials, Edit, 32 users, filters, full-height vertical-only list");
   await page.close();
 }
 const portalIndex=readFileSync(path.join(root,"index.html"),"utf8");
 // Run the real loading and navigation functions with the production sticky
 // observer. A finished-page assertion alone misses a banner on the first paint.
 const portalShell=readFileSync(path.join(root,"app.js"),"utf8");
 const loadingSource=portalShell.slice(portalShell.indexOf("  function loading("),portalShell.indexOf("  // Extension modules"));
 const navigationSource=portalShell.slice(portalShell.indexOf("  let navigationRevision="),portalShell.indexOf("  function registerView("));
 assert(loadingSource.includes("function showWorkspaceNavigationLoading")&&navigationSource.includes("async function navigate("));
 const shellMarkup=portalIndex.match(/<div id="appShell"[^>]*>[\s\S]*?<\/main><\/section>\s*<\/div>/)[0].replace("app-shell hidden","app-shell").replace('class="nav-list"','class="nav-list gw-nav"');
 for(const width of [1440,768,390,320]){
  const page=await browser.newPage({viewport:{width,height:860}});
  page.setDefaultTimeout(5000);
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.setContent('<meta name="viewport" content="width=device-width"><body class="eds-enterprise-ui">'+shellMarkup+'</body>');
  for(const [,css] of portalIndex.matchAll(/<link rel="stylesheet" href="([^"?]+\.css)/g))await page.addStyleTag({path:path.join(root,css)});
  await page.evaluate(()=>{
   const state={view:"dashboard",session:{user:{displayName:"Test Parent With A Long Family Name",email:"test@school.invalid"}},boot:{tenant:{name:"Test school",settings:{motto:"Explore",address:"Test Road",phone:"000000",website:"school.invalid"}}}};
   document.getElementById("userName").textContent=state.session.user.displayName;
   document.getElementById("userRole").textContent="Parent";
   document.getElementById("brandLogo").remove();
   window.EDS_MASTER_CONFIG={apiBaseUrl:"https://school.invalid"};
   window.EdusentiaParity={safeName:x=>x,downloadBlob:async(name,blob)=>{window.fileHeader=await blob.slice(0,5).text();window.pdfText=await blob.text();return {saved:true}}};
   window.EdusentiaShell={state,role:()=>"parent_guardian",featureEnabled:()=>true,escapeHtml:s=>String(s).replaceAll("<","&lt;"),
    api:()=>({}),
    certified:async name=>name==="finance_portal_report_detail"?{
     report:{status:"published",student_id:"hidden-id",id:"r",student:"Alex",class_name:"Basic 5",term_name:"Term one",
      teacher_comment:"Good work",position:{position:3,ready:true,class_size:22},attendance_present:13,attendance_total:15,conduct:"Kind and dependable"},
     print:{school:{motto:"Outdated",email:"private@school.invalid"},publication:{id:"pub",verification_token:"00000000-0000-4000-8000-000000000001"},student:{id:"hidden-id"},
      subjects:["Arts","Maths"].map((subject_name,i)=>({subject_name,result_id:"result"+i,subject_id:"subject"+i,
       components:[{code:"TEST1",weighted_score:40},{code:"EXAM",weighted_score:i?40:50}],total_score:i?80:90,grade:i?"B":"A"})),
      guide:{rows:[{grade:"A",remark:"Excellent",min_mark:90,max_mark:100},{grade:"B",remark:"Good",min_mark:70,max_mark:89}]},
      positions:[],principal:{full_name:"Test Principal"}},
     subjects:[{subject:"Arts",grade:"A",total_score:90},{subject:"Maths",grade:"B",total_score:80}]}:
    {children:[{id:"hidden-id",reports:[{status:"draft",term_name:"Internal draft"},{id:"r",status:"published",term_name:"Term one",average:85,publication:{id:"pub"}}],statement:{outstanding:1250,accounts:[{balance_remaining:true,balance:"545.00",term_name:"Term 1"},{balance_remaining:true,balance:705,term_name:"Term 2"},{balance_remaining:false,balance:0,term_name:"Term 3"}],payments:[{receipt_no:'G-01',amount:20,transaction_date:'2026-12-15'}]}}]}};
   const now=Date.now();
   const updates=["attendance","report"].map((kind,i)=>({id:"n"+i,kind,detail:"Test update "+i,due_at:new Date(now-i*86400000).toISOString(),read_at:null}));
   window.fetch=async(url,opts)=>{
    const {op,id,...rest}=JSON.parse(opts.body);
    if(op==="read")for(const u of updates)if(id==="all"||u.id===id)u.read_at="done";
    if(op==="settings")window.savedPrefs=rest;
    return Response.json({eligible:true,mfa:!!window.qaEnabled,contact:{email:"fees@school.invalid"},unread:updates.filter(u=>!u.read_at).length,updates,
     children:["Alex","Jo"].map((full_name,i)=>({full_name,id:i?"b":"hidden-id",class_name:"Basic 5",teacher:"Test Teacher",school_year:"2026/2027",term:"Term one",reports_allowed:true,enrollment_id:"en"+i,term_id:"t",
      start_date:"2026-12-07",end_date:"2026-12-18",today:"2026-12-15",gender:"girls",
      calendar:[{date:"2026-12-14",day_status:"recorded"},{date:"2026-12-15",day_status:"recorded"}],timetable:[{day:"Monday",start:"08:00",end:"09:00",subject:"Arts",teacher:"Subject teacher"}],attendance:[{date:"2026-12-14",status:"present"},{date:"2026-12-15",status:null}]}))});
   };
  });
  for(const js of ["assets/vendor/qrcode-1.0.0.min.js","official-report-card-template.js","canonical-report-card-v1.js","tenant-attendance-register-pdf-v1.js","guardian-workspace.js","enterprise-sticky-headers-v8.js"])await page.addScriptTag({path:path.join(root,js)});
  await page.addScriptTag({content:`(()=>{
    const {state,role,escapeHtml}=EdusentiaShell,byId=id=>document.getElementById(id);
    const orderedNavItems=()=>EdusentiaFamily.menu(),externalNavForCurrentSession=()=>null;
    const endExternalWorkspaceLoading=()=>{},setSchoolMobileNav=()=>{},setSync=()=>{},planUpgradeRequired=()=>false;
    const setBusy=busy=>byId("content").setAttribute("aria-busy",String(busy));
    ${loadingSource}
    ${navigationSource}
    EdusentiaShell.navigate=navigate;
    byId("refreshButton").onclick=()=>{window.refreshDone=navigate(state.view);};
  })()`});
  const names=await page.evaluate(()=>{
    const menu=EdusentiaFamily.menu();
    document.querySelector("#mainNav").innerHTML=menu.map(m=>'<button class="nav-item" data-view="'+m.id+'"><span class="nav-icon">'+m.icon+'</span>'+m.label+'</button>').join("");
    return menu.map(x=>x.id);
  });
  assert.deepEqual(names,["dashboard","children","family_results","family_reports","family_attendance","family_fees","family_schedule","notifications","family_account"]);
  const click=key=>page.click('[data-gw="'+key+'"]');
  const navigate=name=>page.evaluate(n=>EdusentiaShell.navigate(n),name);
  for(const name of names){
   for(const refresh of [false,true]){
    const snapshot=await page.evaluate(async ({name,refresh})=>{
     const view=EdusentiaFamily.menu().find(m=>m.id===name);
     if(refresh)document.querySelector("#refreshButton").click();
     const done=refresh?window.refreshDone:EdusentiaShell.navigate(name);
     // The observer has run, but the route is still waiting for navigationPaint.
     await new Promise(resolve=>requestAnimationFrame(resolve));
     const dock=document.querySelector(".eds-banner-dock");
     const loading=document.querySelector("#content .eds-loading--page");
     const checks={
      single:document.querySelectorAll(".topbar").length===1&&!document.querySelector("#appShell .page-head"),
      title:document.querySelector("#pageTitle").textContent===view.label,
      school:document.querySelector("#pageSubtitle").textContent===EdusentiaShell.state.boot.tenant.name,
      dock:!dock,
      progress:loading?.getAttribute("role")==="status"&&document.querySelector("#content").getAttribute("aria-busy")==="true"
     };
     await done;
     checks.settled=!dock&&!document.querySelector("#appShell .page-head,.eds-loading--page")&&document.querySelector("#content").getAttribute("aria-busy")==="false";
     return checks;
    },{name,refresh});
    for(const [key,value] of Object.entries(snapshot))assert.equal(value,true,[width,name,refresh?"refresh":"navigate",key].join(" "));
   }
   const visible=await page.locator("#content").innerText();
   assert.doesNotMatch(visible,/hidden-id|Internal draft|Operational access|MFA session|CSV|Print|Official PDF unavailable|Android family alerts/);
   assert.equal(await page.locator("#gw-child, .gw .page-head").count(),0);
   assert((await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1&&document.querySelector(".gw").scrollWidth<=document.querySelector(".gw").clientWidth+1)),name+" overflows at "+width);
   if(width===1440||width===390)await page.screenshot({animations:"disabled",path:"artifacts/users-access-responsive/parent-"+width+"-"+name+".png",fullPage:true});
   if(name==="dashboard"){
    assert.equal(await page.locator(".gw-profile").count(),1);
    assert(await page.locator('[data-gw=switch]').evaluate(b=>b.scrollHeight<=b.clientHeight+1&&b.scrollWidth<=b.clientWidth+1),"Switch child label must fit at "+width);
    assert.equal(await page.locator(".gw-stat").count(),4);
    if(width>=1200)assert(await page.locator("#userName").evaluate(el=>el.scrollHeight<=el.clientHeight+1&&el.scrollWidth<=el.clientWidth+1));
    else if(width<=390)await page.waitForFunction(()=>document.getElementById("sidebar").getBoundingClientRect().right<=1);
    await click("switch");await page.click('dialog [data-arg="1|dashboard"]');await page.getByText("Jo",{exact:true}).waitFor();
    assert.doesNotMatch(await page.locator("#content").innerText(),/85\.0%/);
    await click("switch");await page.click('dialog [data-arg="0|dashboard"]');await page.getByText("Alex",{exact:true}).waitFor();
   }
   if(name==="children"){
    assert.equal(await page.locator(".gw-profile").count(),2);
    await click("link");assert.match(await page.locator("dialog a").getAttribute("href"),/^mailto:/);await click("close");
    await page.click('[data-arg="1|family_results"]');
    await page.getByText("There are no published reports for this child yet.").waitFor();
    assert.doesNotMatch(await page.locator("#content").innerText(),/Arts|85%/);
    await navigate("children");await page.click('[data-arg="0|family_results"]');await page.locator(".gw-ring").waitFor();
   }
   if(name==="family_results")assert.match(visible,/Arts/);
   if(name==="family_reports"){
    assert.match(visible,/Grade/);assert.equal(await page.locator("progress").count(),2);
    assert.equal(await page.locator(".gw-report-summary > div").count(),3);
    assert.match(visible,/3rd\s+of 22/);assert.match(visible,/87%\s+13 \/ 15 days/);assert.match(visible,/Kind and dependable/);
    await page.evaluate(()=>{
      window.reportLines=[];
      const draw=CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText=function(...args){window.reportLines.push(args[0]);return draw.apply(this,args)};
    });
    await click("pdf");await page.waitForFunction(()=>window.pdfText?.includes("/MediaBox [0 0 595.56 842.04]"));
    assert.equal(await page.evaluate(()=>window.fileHeader),"%PDF-");
    const lines=await page.evaluate(()=>window.reportLines);
    for(const value of ["Explore","Test Road","000000","school.invalid"])assert(lines.includes(value),value);
    assert(!lines.join(" ").match(/Outdated|private@/));
    await click("share");await page.getByRole("dialog",{name:"Share report card"}).waitFor({timeout:20000});await click("close");
   }
   if(name==="family_attendance"){
    await click("attendance");await page.waitForFunction(()=>window.pdfText?.includes("/MediaBox [0 0 595 842]"));
    const register=await page.evaluate(()=>window.pdfText);
    assert.match(register,/Student Attendance Report/);assert.match(register,/Term totals/);assert.match(register,/100\.0%/);
    assert.match(register,/\/Count 1\b/);assert.match(register,/Alex/i);assert.doesNotMatch(register,/\bJo\b|ATTENDANCE REGISTER|No students registered/);
    assert.match(visible,/100%/);assert.match(visible,/Unmarked/);assert.equal(await page.locator(".gw-month [data-mark=present]").count(),1);
    assert.equal(await page.locator(".gw-exceptions .gw-row").count(),0);await click("days");assert.equal(await page.locator(".gw-exceptions .gw-row").count(),2);
   }
   if(name==="family_account"){
    const account=page.locator(".ma-account");
    assert.equal(await account.locator(".ma-card").count(),3);
    assert.equal(await account.locator(".ma-eye").count(),4);
    assert.equal(await page.locator("nav.bottom-nav,#bottomNav,.bottom-navigation,[data-bottom-nav],#content h1,#content h2").count(),0);
    assert.equal(await page.locator("#pageTitle").innerText(),"My Account");
    assert.equal(await account.locator(".ma-name").innerText(),"Test Parent With A Long Family Name");
    assert.match(visible,/test@school.invalid/);
    assert.match(visible,/Parent Guardian/);
    assert.match(visible,/Not enabled/);
    assert.equal(await account.locator("#gw-pass .ma-action").innerText(),"Change password and sign out");
    assert.equal(await account.locator("#gw-security .ma-action").innerText(),"Enable and sign out");
    const dims=await account.evaluate(el=>{
     const [profile,pass,security]=[...el.querySelectorAll(".ma-card")].map(n=>n.getBoundingClientRect());
     return {gap:security.left-pass.right,stacked:security.top>=pass.bottom,same:pass.height===security.height,
      overflow:[...el.querySelectorAll(".ma-card,.ma-details,.ma-wrap")].some(x=>x.scrollWidth>x.clientWidth+1),
      heights:[...el.querySelectorAll("input,.ma-action")].map(x=>x.offsetHeight)};
    });
    assert.equal(dims.stacked,width<768,JSON.stringify(dims));
    if(width>=768){assert.equal(dims.gap,24);assert(dims.same);}
    assert(!dims.overflow,JSON.stringify(dims));assert(dims.heights.every(h=>h===48),JSON.stringify(dims));
    for(const b of await account.locator(".ma-eye").all()){
     const input=page.locator("#"+await b.getAttribute("aria-controls"));
     await b.click();assert.equal(await input.getAttribute("type"),"text");
     await b.click();assert.equal(await input.getAttribute("type"),"password");
    }
    await page.locator("#ma-next").fill("short");
    await page.locator("#ma-confirm").fill("different");
    await page.locator("#gw-pass .ma-action").click();
    assert.equal(await account.locator('#gw-pass [aria-invalid="true"]').count(),3);
    await page.locator("#gw-security .ma-action").click();
    assert.match(await page.locator("#ma-security-error").innerText(),/current password/);
    await page.evaluate(()=>window.qaEnabled=true);
    await navigate("family_account");
    assert.equal(await account.locator(".ma-on").count(),2);
    assert.equal(await account.locator("#gw-security .ma-action").innerText(),"Disable and sign out");
    await page.evaluate(()=>window.qaEnabled=false);
    console.log("PASS My Account",width,"profile, responsive grid, eyes, errors, enabled and disabled MFA");
   }

   if(name==="family_fees"){
    assert.match(visible,/545\.00 due/);
    assert.match(visible,/705\.00 due/);
    assert.doesNotMatch(visible,/₵\u200b?1\.00 due/);
    assert(await page.locator(".gw-balance h2").evaluate(el=>el.clientHeight<parseFloat(getComputedStyle(el).lineHeight)*1.5),"Balance should fit one line at "+width);
    await click("receipt");assert.match(await page.locator("dialog").innerText(),/G-01/);await click("close");
    // The family portal opens secure checkout. Never send a request or payment in this test.
    const checkout=page.locator('dialog.gw-checkout[open]');
    assert.match(await page.locator('[data-gw="momo"]').innerText(),/Pay Now/i);
    await click("momo");
    assert.match(await checkout.innerText(),/Online payments are unavailable/);
    await checkout.locator('[data-gw="close"]').click();
    await page.locator("dialog.gw-checkout").waitFor({state:"detached"});
    await page.evaluate(()=>{
      window.mountSchoolFees=(host,children)=>{
        window.selectedFeeChild=children[0]?.id;
        host.innerHTML='<div class="school-momo">Synthetic checkout</div>';
      };
    });
    await click("momo");
    await checkout.locator(".school-momo").waitFor();
    assert.equal(await page.evaluate(()=>window.selectedFeeChild),"hidden-id");
    assert.equal(await checkout.locator('a[href^="mailto:"]').count(),0);
    await checkout.locator('[data-gw="close"]').click();
    await page.evaluate(()=>{delete window.mountSchoolFees;});

   }
   if(name==="family_schedule"){await page.click('[data-gw="weekday"][data-arg="0"]');assert.match(await page.locator(".gw-period").innerText(),/Subject teacher/);}
   if(name==="notifications"){
    assert.match(visible,/Today/);assert.match(visible,/Yesterday/);
    await page.locator(".gw-new").first().click();await page.waitForFunction(()=>document.querySelector("#notificationBadge").textContent==="1");await click("close");
    await click("all");await page.waitForFunction(()=>document.querySelector("#notificationBadge").textContent==="0");
    await page.click('[data-arg="prefs"]');await page.locator("#gw-prefs button").click();await page.waitForFunction(()=>window.savedPrefs?.categories.length===6);
   }
  }
  // Android consent, quiet hours and opt-out with a synthetic device bridge.
  if(width===390){
   await page.evaluate(()=>{
    const previous=window.fetch;
    window.actions=[];
    if(!crypto.randomUUID)crypto.randomUUID=()=>String(Math.random());
    window.EdusentiaAndroidPush={postMessage(s){
     const {id,type}=JSON.parse(s);
     window.actions.push(type);
     this.onmessage({data:JSON.stringify({id,status:"ok",token:"synthetic",deviceId:"synthetic"})});
    }};
    window.fetch=async(url,opts)=>{
     if(url.endsWith("/family"))return previous(url,opts);
     if(opts.method==="GET")return Response.json({enabled:true,registeredDeviceCount:0});
     window.actions.push(opts.method);
     if(opts.method==="PUT")window.quiet=JSON.parse(opts.body).quietStart;
     return Response.json({registered:true,updated:1});
    };
   });
   await page.addScriptTag({path:path.join(root,"native-smart-push-optin.js")});
   await navigate("notifications");await page.click('[data-arg="prefs"]');
   await page.locator("#gw-prefs [name=phone]").check();
   await page.locator("#gw-prefs [name=start]").fill("21:00");
   assert.deepEqual(await page.evaluate(()=>window.actions),[]);
   await page.locator("#gw-prefs button").click();
   await page.waitForFunction(()=>window.quiet==="21:00");
   await page.locator("#gw-prefs [name=phone]").uncheck();await page.locator("#gw-prefs button").click();
   await page.waitForFunction(()=>window.actions.includes("disable"));
   assert.deepEqual(await page.evaluate(()=>window.actions),["enable","POST","confirm","PUT","DELETE","disable"]);
  }
  await page.evaluate(()=>{EdusentiaShell.featureEnabled=()=>false});
  assert.equal(await page.evaluate(()=>EdusentiaFamily.menu().some(x=>x.id==="family_fees")),false);
  // Route the existing sidebar profile entry to the same content for non-guardian sessions.
  const identity=portalShell.slice(portalShell.indexOf('    const profileName=byId("userName")'),portalShell.indexOf('    byId("userRole").textContent=roleLabel;'));
  assert.ok(identity.includes('profileName.onclick'));
  for(const role of ["principal","class_teacher","subject_teacher","accountant","system_admin","student"]){
   await page.evaluate(({role,identity})=>{
    const H=EdusentiaShell;
    H.role=()=>role;
    H.state.session={membership:{role},user:{displayName:"School "+role,email:"long-address-"+("a".repeat(50))+"@school.invalid"}};
    H.api=()=>({request:async(path,options)=>{
     if(!options.method)return {enabled:false};
     window.qaChange={path,fields:Object.keys(options.body).sort()};throw Error("Synthetic rejection");
    }});
    window.qaChange=null;
    const mount=new Function("state","role","navigate","byId","userName",identity);
    mount(H.state,H.role,H.navigate,id=>document.getElementById(id),H.state.session.user.displayName);
    document.getElementById("userName").click();
   },{role,identity});
   await page.locator(".ma-name").filter({hasText:"School "+role}).waitFor();
   assert.equal(await page.locator("#pageTitle").innerText(),"My Account");
   assert.equal(await page.locator(".ma-eye").count(),["principal","class_teacher","subject_teacher"].includes(role)?4:3);
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   await page.fill("#ma-current","old-synthetic");
   await page.fill("#ma-next","new-synthetic");
   await page.fill("#ma-confirm","new-synthetic");
   await page.locator("#gw-pass .ma-action").click();
   assert.deepEqual(await page.evaluate(()=>window.qaChange),{path:"/api/security/my-password",fields:["current","next"]});
   assert.equal(await page.locator("#ma-current").inputValue(),"");
  }
  console.log("PASS My Account across school roles",width);

  assert.deepEqual(errors,[]);await page.close();console.log("PASS guardian workspace",width);
 }
 const app=source;
 const choice=app.slice(app.indexOf("  function personalMfaRole("),app.indexOf("  // End personal MFA controls"));
 assert(choice.includes("openPersonalMfa"));
 for(const [role,width,enabled] of [["class_teacher",320,false],["subject_teacher",390,true],["principal",1366,false],["system_admin",1024,true]]){
   const page=await browser.newPage({viewport:{width,height:768}});
   await page.setContent('<meta name="viewport" content="width=device-width">');
   for(const file of ["style.css","report-card-subject-cards-v10.css"])await page.addStyleTag({path:path.join(root,file)});
   await page.evaluate(({role,enabled})=>{
     window.role=()=>role;
     window.EdusentiaShell={state:{session:{}}};
     window.byId=id=>document.getElementById(id);
     document.body.innerHTML='<nav id="mainNav"><button data-view="dashboard">Dashboard</button></nav><span id="userAvatar">P</span>';
     window.friendly=e=>e.message;
     window.testWrites=[];
     window.api=()=>({request:async(path,options)=>{
       if(!options.method)return {enabled};
       window.testWrites.push([path,options.body.enabled]);
       throw Error("Confirm your current password");
     }});
   },{role,enabled});
   await page.addScriptTag({content:choice});
   assert.equal(await page.locator("#staffSignInSecurity").count(),role==="system_admin"?0:1);
   if(role==="principal"){
     assert.equal(await page.locator("#mainNav #staffSignInSecurity").count(),0);
     assert.equal(await page.locator('button[aria-label="Sign-in security"] #userAvatar').count(),1);
   }
   if(role!=="system_admin")await page.locator("#staffSignInSecurity").click();
   const dialog=page.locator("#staffMfaDialog");
   if(role==="system_admin")assert.equal(await dialog.count(),0);
   else{
     assert(await dialog.isVisible());
     assert(await dialog.evaluate(node=>node.scrollWidth<=node.clientWidth+1));
     await dialog.locator("input").fill("TestOnly123!");
     await dialog.locator("[type=submit]").click();
     assert.deepEqual(await page.evaluate(()=>window.testWrites),[["/api/security/personal-mfa",!enabled]]);
     assert.equal(await dialog.locator("input").inputValue(),"");
     await dialog.locator("[type=button]").click();
     await dialog.waitFor({state:"detached"});
   }
   await page.close();
   console.log("PASS staff sign-in security",role,width);
 }
}finally{
 await browser.close();
 await new Promise(ok=>server.close(ok));
}
