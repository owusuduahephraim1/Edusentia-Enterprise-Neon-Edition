// Production HTML, styles, route renderers and controls. No real accounts or network.
import {chromium} from "playwright";
import {readFileSync,mkdirSync} from "node:fs";
import {strict as assert} from "node:assert";
const order="dashboard operations students staff history teachers headteachers academics school_calendar ghana_standards timetable prospectus delegations reports archive_records certificates id_cards insights school_payments accounts users compliance audit backup_restore plan_upgrade license_capacity notifications settings teacher_library sba_scores".split(" ");
mkdirSync("school-screens",{recursive:true});
const expectedTitles={"school_payments":"School Payment Settings","dashboard":"School Administration Dashboard","operations":"Operations","students":"Students","staff":"Staff & HR","history":"Student Academic History","teachers":"Teachers","headteachers":"Principals","academics":"Academics","school_calendar":"School Calendar","ghana_standards":"Ghana School Standards","timetable":"Timetable","prospectus":"School Prospectus","delegations":"Emergency Delegation","reports":"Report Cards","archive_records":"Archive Records","certificates":"Certificates and Awards","id_cards":"ID Card Management","insights":"Academic Insights","accounts":"Accounts Office Staff","users":"Users and Access","compliance":"Privacy and Security","audit":"Audit Trail","backup_restore":"Backup & Restore","plan_upgrade":"Upgrade Plan","license_capacity":"Licence and Capacity","notifications":"Notifications","settings":"Settings","teacher_library":"Teacher Library","sba_scores":"SBA Scores Entry"};
const headerReference="rgb(3, 23, 64)";
const screenshotStyle=".toast-stack { visibility: hidden !important; }"; // Hide only prior synthetic transient feedback in evidence captures.
async function inspectHeader(page){
  return page.evaluate(()=>{
    const header=document.querySelector("#appShell .topbar"),title=header.querySelector("#pageTitle"),subtitle=header.querySelector("#pageSubtitle");
    const css=getComputedStyle(header),box=header.getBoundingClientRect();
    const visible=node=>node.getClientRects().length>0&&getComputedStyle(node).visibility!=="hidden";
    const normalize=value=>value.trim().replace(/\s+/g," ").toLocaleLowerCase("en");
    const repeated=[...document.querySelectorAll("#content :is(h1,h2,h3,h4,[role=heading])")]
      .filter(h=>!h.closest("dialog,[role=dialog]")&&visible(h)&&normalize(h.innerText)===normalize(title.innerText)).map(h=>h.innerText);
    const clipped=[...header.querySelectorAll("#pageTitle,#pageSubtitle,#menuButton,#notificationButton,#refreshButton,#syncIndicator")]
      .filter(visible).filter(n=>{const r=n.getBoundingClientRect();return r.left<box.left-1||r.right>box.right+1||r.top<box.top-1||r.bottom>box.bottom+1||n.scrollWidth>n.clientWidth+2;}).map(n=>n.id);
    return {title:title.innerText,tenant:subtitle.innerText,gradient:css.backgroundImage,position:css.position,titleColor:getComputedStyle(title).color,
      subtitleVisible:visible(subtitle),headerCount:document.querySelectorAll("#appShell .topbar").length,titleCount:document.querySelectorAll("#pageTitle").length,
      repeated,clipped,dockedActions:header.querySelectorAll(".reg-actions").length,
      menuVisible:visible(header.querySelector("#menuButton")),bellVisible:visible(header.querySelector("#notificationButton")),
      refreshVisible:visible(header.querySelector("#refreshButton"))};
  });
}
function fixtures(){
  window.EDS_MASTER_CONFIG={apiBaseUrl:"https://school.invalid"};
  const rows=Array.from({length:24},(_,i)=>({id:"test-"+i,first_name:"Example",last_name:"Student "+(i+1),full_name:"Example Student "+(i+1),student_name:"Example Student "+(i+1),admission_no:"QA-STU-000"+i,status:i%3?"published":"draft",average:78.2,class_name:"Basic 4",academic_year_name:"2026/2027",term_name:"Term 1",updated_at:"2026-11-01T12:00:00Z",roll_number:i+1}));
  const metrics={active_students:24,active_teachers:4,active_users:12,reports:24,published:16,by_status:{draft:8},recent:rows.slice(0,7),class_performance:[{class_name:"Basic 4",average:78.2},{class_name:"Basic 5",average:70.5},{class_name:"Basic 6",average:80}]};
  const terms=[{id:"term",academic_year_id:"year",is_active:true,name:"Term 1",start_date:"2026-09-01",end_date:"2026-12-21"}];
  const config={terms,academic_years:[{id:"year",is_active:true,name:"2026/2027"}],classes:[{id:"class",name:"Basic 4"}],subjects:[],schemes:[],grading_scales:[]};
  const data={...config,capabilities:{role:"system_admin",assuranceLevel:2},tenant:{name:"Example International School",code:"QA001"},license:{plan:{name:"Professional",feature_flags:{}}},metrics};
  const directory=Array.from({length:105},(_,i)=>({...rows[i%24],status:"active",id:"pupil-"+i,last_name:"Student "+(i+1)}));
  const rpc=async (key,args={})=>{
    if(key==="list_report_cards_v6"){
      const filtered=rows.filter(r=>!args.search_text||r.student_name.includes(args.search_text));
      const offset=(args.page_number-1)*args.page_size;
      return {rows:filtered.slice(offset,offset+args.page_size),total:filtered.length};
    }
    if(data.capabilities.role.endsWith("_teacher")){
      const group={class_id:"class",class_name:"Basic 4",student_count:24,subject_count:7};
      if(key==="academic_analytics")return {summary:{students:args.target_class_id==="class"?24:58,reports:24,attendance_rate:78},classes:[{class_name:"Basic 4",attendance_rate:467.1}],subjects:[{subject_id:"s0",subject_name:"Subject 0",average:71,scored:6}]};
      if(key==="list_notifications")return {rows:[
        {id:"notice",title:"Reports ready",body:"Check your assigned class.",created_at:"2026-12-01T08:15:00Z",read_at:window.readNotice},
        {id:"register",title:"Attendance update",body:"Class register submitted.",created_at:"2026-11-28T12:10:00Z",read_at:"2026-11-28T13:00:00Z"}
      ],unread:window.readNotice?0:1,total:2};
      if(key==="mark_notifications_read"){window.readNotice=true;return {};}
      if(key==="get_my_teacher_profile")return {linked:true,teacher:{id:"owner",full_name:"Own Teacher",staff_no:"TEST-1"},classes:config.classes,subjects:Array.from({length:7},(_,i)=>({...group,subject_id:"s"+i,subject_name:"Subject "+i}))};
      if(key==="get_role_workspace")return {classes:[group],subjects:[]};
      if(key==="get_role_dashboard")return {...metrics,assigned_classes:1,assigned_subjects:7,draft_returned:8};
      if(key==="get_student_academic_history")return {transcript:{student:rows[0],academic_records:[{...rows[0],days_present:19,days_school_opened:20,subjects:[{subject_name:"Science",total_score:78,grade:"2",remark:"Very Good"}]}]}};
      if(key==="get_attendance_weekly_history")return {week_number:15,week_start:"2026-12-14",scheduled_days:4,recorded_days:4,closed_days:1,weeks:[{week_number:15,week_start:"2026-12-14",start_date:"2026-12-14",end_date:"2026-12-18"}],days:[14,15,16,17,18].map(day=>({date:"2026-12-"+day,day_status:day===16?"closed":"recorded"})),students:rows.slice(0,6).map(x=>({...x,days_present:4}))};
      if(key==="list_my_attendance_classes")return config.classes;
      if(key==="get_class_attendance_register")return {students:rows};
      if(key==="search_students_v5"){
        const size=args.page_size||100,start=((args.page_number||1)-1)*size;
        return {rows:rows.slice(start,start+size).map(x=>({...x,class_id:"class",status:"active"})),total:24};
      }
      if(key==="get_class_timetable_console")return {class:config.classes[0],academic_year:config.academic_years[0],can_manage:true,entries:["Own Teacher","Other Teacher"].map((teacher_name,i)=>({teacher_name,teacher_id:i?"other":"owner",day_of_week:"Monday",period_start:"09:00",period_end:"10:00",subject_name:"Science"}))};
    }
    if(key==="get_student_academic_history"){
      const student=directory.find(row=>row.id===args.target_student_id);
      const issuances=["valid","superseded","revoked"].map((status,i)=>({
        id:"qa-issued-"+i,issued_at:"2026-01-02",transcript_number:"QA-TR-"+i,status,
        revoked_at:i===2?"2026-01-03":null,verification_token:"11111111-1111-4111-8111-11111111111"+i
      })).filter(item=>item.id!==window.removedTranscript?.target_issuance_id);
      return {transcript:{student,academic_records:[]},issuances};
    }
    if(key==="delete_transcript_issuance_permanently"){
      window.deleteAttempts=(window.deleteAttempts||0)+1;
      if(window.deleteAttempts===1)throw Error("Synthetic access check");
      window.removedTranscript=args;
      return {status:"deleted",id:args.target_issuance_id,student_id:directory[0].id};
    }
    if(key==="set_my_headteacher_signature"){
      if(args.expected_updated_at!==rows[0].updated_at||args.target_signature_path!=="principal-signatures/test-0.png")throw Error("Wrong principal or version");
      window.qaSignature=args.target_signature_path;
      return {headteacher_id:"test-0",configured:true};
    }
    return ({
    get_my_headteacher_signature:{full_name:"Example School Principal",signature_path:window.qaSignature},
    get_student_record_v5:{student:rows[10]},get_role_dashboard:metrics,get_academic_configuration:config,search_students_v5:{rows:directory.slice(((args.page_number||1)-1)*args.page_size,(args.page_number||1)*args.page_size),total:directory.length},
    backup_dashboard:{backups:[{id:"latest",created_at:"2026-12-20T00:00:00Z",status:"completed",verification_status:"verified"}]},
    academic_analytics:{summary:{students:24,average:78.2,reports:24,attendance_rate:92},subjects:[{subject_name:"Creative Arts",average:70}],classes:[{class_name:"Basic 4",students:24,average:78.2}]},
    get_certificate_console:{batches:["jhs_completion","student_promotion","teacher_recognition"].map((k,i)=>({id:"b"+i,certificate_type:k,title:k,status:"issued",issued_count:1,class_name:"Basic 4",created_at:"2026-12-10"})),templates:["jhs_completion","student_promotion","teacher_recognition"].map(k=>({certificate_type:k,active:true}))},
    get_certificate_batch:{certificates:[{recipient_name:"Academic Recipient "+args.target_batch_id,certificate_title:"Achievement",status:"issued",verification_token:"demo"}]},
    get_id_card_console:{stats:{issued:2,active:2},cards:rows.slice(0,2).map((r,i)=>({...r,card_number:"QA-SCH-482"+i,verification_token:"11111111-1111-4111-8111-111111111111",status:"active",issue_date:"2026-01-13",expires_on:"2027-01-12"}))},
    get_staff_id_card_console:{stats:{issued:1,active:1},cards:[{id:"st1",staff_name:"Test Teacher",staff_no:"QA-T001",role_label:"Teacher",status:"active",card_number:"QA-EMP-123",issue_date:"2026-01-13",expires_on:"2027-01-12"}]},
    get_class_timetable_console:{class:config.classes[0],academic_year:config.academic_years[0],can_manage:true,entries:[{id:"period2",day_of_week:"Wednesday",period_start:"09:00",period_end:"09:45",teacher_name:"Other Teacher",subject_name:"Science",notes:"Room: Lab"}, {notes:"Room: Room 1",id:"period",day_of_week:"Monday",period_start:"08:00",period_end:"08:45",teacher_name:"Test Teacher",subject_name:"Mathematics"}]},
    list_headteachers:{rows:[{...rows[0],full_name:"Example School Principal",staff_no:"QA-STF-00001",active:true,profile_role:"principal",profile_id:"example",profile_active:true,phone:"000 000 0000",email:"principal@qa.invalid",signature_path:window.qaSignature}]},list_teachers:{rows:rows.slice(0,3)},
    list_school_closures:[{id:"school-break",closure_type:"public_holiday",reason:"School holiday",start_date:"2026-09-15",end_date:"2026-09-15"}],
    get_school_license_capacity_console:{capacity:[{used:24,limit:500}],snapshot:{computed_status:"active",expires_at:new Date(Date.now()+1.9*86400000).toISOString(),starts_at:new Date(Date.now()-98*86400000).toISOString()},plan:{name:"Professional",code:"professional"}},
    list_audit_events_v2:{rows:[{action:"SELECT",created_at:"2026-12-21T08:00Z",record_id:"00000000-0000-4444-bbbb-555555555555",table_name:"school_records"}]},
    list_profiles_with_access:{profiles:rows.map(r=>({...r,email:r.id+"@qa.invalid",active:true,role:"class_teacher",access:[]}))},
    list_audit_archives_v1:{rows:[]}
  }[key]||{});};
  window.EdusentiaApi={uploadFile:async(file,scope)=>{window.qaImage=file;return {objectKey:scope+"/"+file.name};},downloadFile:async()=>window.qaImage,bootstrap:async()=>data,certifiedRpc:async (key,args)=>({result:await rpc(key,args)}),licenseStatus:async()=>data};
  const empty=async()=>({});
  EdusentiaApi.adminUserManagement=async action=>{
    if(action!=="login_domain")throw Error("No account mutations in layout QA");
    return {configured:"",fallback:"syntheticacademicschool.edusentia.com",domain:"syntheticacademicschool.edusentia.com"};
  };
  Object.assign(EdusentiaApi,{scheduledBackup:async()=>({mode:"off"}),billingCatalog:async()=>({
      checkoutReady:true,currentPlanCode:"professional",prices:["starter","professional","enterprise"].flatMap((plan_code,i)=>["academic_term","academic_year"].map((period_type,j)=>({plan_code,period_type,amount_minor:(i+1)*(j?175:100),enabled:true,currency:"GHS"}))),
      orders:[{plan_code:"professional",period_type:"academic_term",amount_minor:200,reference:"test-only",status:"pending_payment"}]}),
    createBillingCheckout:async payload=>{window.qaCheckout=payload;throw Error("Synthetic checkout only");},
    verifyBillingPayment:async ref=>{window.qaVerify=ref;},activateLicense:async code=>{window.qaActivation=code;throw Error("Synthetic code only");},guardianAccountRecords:empty,ghanaProfile:async()=>({profile:{levels:[],evidence:{}}}),ghanaReadiness:empty,ghanaExamReadiness:empty,ghanaAcademicAlignment:empty,ghanaCurriculum:empty,
    request:async(url,options)=>url.endsWith("/personal-mfa")?{enabled:false}:({result:url.includes("school-readiness")?{issues:[{class_name:"Basic 4",subject_name:"Science",teacher:"Test Teacher",issue:"Missing scores",affected:8}],learners:24,published:16,blocked:8,writable:true,ready:false,classes:1}:
      url.includes("teaching-library/context")&&data.capabilities.role.endsWith("_teacher")?{...config,settings:{enabled:true},assignments:[{class_id:"class",class_name:"Basic 4",subject_id:"arts",subject_name:"Creative Arts"},{class_id:"class",class_name:"Basic 4",subject_id:"s1",subject_name:"Subject 1"}]}:
      url.includes("sba/context")?{...config,enabled:true,assignments:[{class_id:"class",subject_id:"arts",class_name:"Basic 4",subject_name:"Creative Arts"}],scopes:[{class_id:"class",subject_id:"arts",term_id:"term"}]}:
      url.includes("sba/roster")?{rows:rows.map(x=>({...x,enrollment_id:x.id,raw_scores:{}})),components:["TEST1","TEST2","GROUP","PROJECT","EXAM"].map((code,i)=>({code,name:code,id:code,required:true,maximum_score:[20,20,40,20,100][i],weight:[10,10,20,10,50][i]}))}:
      url.includes("archive-records")?(options.body.op==="terms"?[{year:"2026/2027",term:"Term 1",active:true,id:"term"}]:{rows:[],documents:[]}):config})});
  const client=window.EdusentiaCompatClient={auth:{onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),getSession:async()=>({data:{session:{user:{id:"synthetic"}}}})},
    rpc:async key=>({data:key==="admissions_application_register"?[]:key==="student_services_session"?{app_role:"system_admin",capabilities:{admissions_read:true,discipline_read:true,health_read:true,communications_read:true,hostel_read:true,alumni_read:true,manage_staff:true}}:key==="hr_staff_directory"?{rows:rows.slice(0,3),metrics:{active:3}}:{}})};
  window.EdusentiaFinanceRuntime={S:{role:"system_admin",boot:data,client},rpc:async()=>[]};
  window.qaStart=()=>{
    const {state,orderedNavItems}=EdusentiaShell;
    state.session={membership:{role:"system_admin"},user:{id:"synthetic"}};state.boot=data;
    for(const i of orderedNavItems())if(i.feature)data.license.plan.feature_flags[i.feature]=true;
    document.querySelectorAll("#loader,#authView").forEach(n=>n.classList.add("hidden"));
    document.querySelector("#appShell").classList.remove("hidden");
    document.getElementById("brandName").textContent=data.tenant.name;
    document.getElementById("userName").textContent="Synthetic School Administrator";
    window.qaNav();
  };
}
async function checkPageEnd(page,view,width,role){
  const result=await page.evaluate(async view=>{
    const root=document.scrollingElement,shell=document.querySelector("#appShell");
    const scroll=async top=>{
      window.scrollTo({top,behavior:"instant"});
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    };
    const old=root.scrollTop;
    const pager=document.querySelector("#sbaGrid + .sa-pages");
    if(view==="sba_scores"&&pager)for(let i=0;i<3;i++)pager.querySelector("button:last-child").click();
    await scroll(root.scrollHeight);
    const gap=Math.round(innerHeight-shell.getBoundingClientRect().bottom);
    const grid=document.querySelector("#sbaGrid");
    const result={gap};
    if(view==="sba_scores"&&grid){
      const save=document.querySelector("#sbaSaveAll"),last=grid.querySelector("tbody tr:not([hidden]):last-child");
      result.nested=grid.scrollHeight-grid.clientHeight;
      result.save=!!save&&save.getBoundingClientRect().bottom<=innerHeight+1&&save.getBoundingClientRect().top>0;
      if(!last)throw new Error("Missing final SBA learner");
      if(last){
        last.scrollIntoView({block:"center",behavior:"instant"});
        const rect=last.getBoundingClientRect();
        result.last=rect.top<innerHeight&&rect.bottom>document.querySelector(".topbar").getBoundingClientRect().bottom;
      }
    }
    if(view==="sba_scores"&&pager)for(let i=0;i<3;i++)pager.querySelector("button:first-child").click();
    await scroll(old);
    return result;
  },view);
  if(view==="sba_scores")console.log("Register bottom",role,width,result);
  if(result.gap>2||result.nested>2||result.save===false||result.last===false)
    errors.push([role,width,view,result]);
}
const browser=await chromium.launch();
const errors=[];
try{
const principalOnly=process.argv.includes("--principal");
for(const width of [1440,390,320,1024]){
  const page=await browser.newPage({viewport:{width,height:940},serviceWorkers:"block"});
  page.setDefaultTimeout(5000);
  page.on("pageerror",e=>{errors.push(e.message);console.error(e.stack);});
  await page.addInitScript(fixtures);
  const feeRequests=[];
  await page.route("**/*",route=>{
    if(route.request().url()==="https://school.invalid/api/school-fees"){
      feeRequests.push(route.request().postDataJSON());
      return route.fulfill({json:{school:"Example International School",code:"QA001",staff:true,orders:[],
        approval:{eligible:true,switchedOn:false,merchant:{verified:true,network:"MTN",masked:"•••• 0001"}}}});
    }
    const u=new URL(route.request().url()),file=u.pathname.slice(1);
    if(u.hostname!=="school.invalid"||!/^[a-z0-9./_-]+$/i.test(file)||file.includes(".."))return route.abort();
    if(file.endsWith(".js")&&!/^(assets\/vendor\/qrcode-1\.0\.0\.min|checkout|guardian-workspace|app|archive-records|edusentia-billing|ghana-standards|parity-[\w-]+|enterprise-sticky-headers-v[78]|tenant-attendance-register-pdf-v1|tenant-principal-attendance-navigator-v1|tenant-class-teacher-workspace-parity-v1|tenant-accountant-student-roles-v2|tenant-student-services-v1|tenant-hr-staff-v1|teacher-planning-library|sba-scores|school-admin(?:\.executive)?)\.js$/.test(file))return route.fulfill({body:"",contentType:"text/javascript"});
    try{
      let body=readFileSync("frontend/"+file);
      if(file==="app.js")body=body.toString().split('  if("serviceWorker" in navigator){')[0]+"  window.qaNav=renderNav;})();";
      return route.fulfill({body,contentType:file.endsWith(".js")?"text/javascript":file.endsWith(".css")?"text/css":file.endsWith(".html")?"text/html":file.endsWith(".svg")?"image/svg+xml":"image/png"});
    }catch{return route.abort();}
  });
  await page.goto("https://school.invalid/index.html");
  await page.evaluate(()=>qaStart());
  await page.waitForSelector("#mainNav .accounts-directory-nav-item",{state:"attached"});
  assert.equal(await page.locator("#studentServicesNav,[data-view=student_services],[data-student-services]").count(),0);
  const routes=await page.locator("#mainNav .nav-item").evaluateAll(nodes=>nodes.map(n=>n.dataset.view||"accounts"));
  console.log("Menu",width,routes.join(" "));
  if(JSON.stringify(routes)!==JSON.stringify(order))errors.push("menu "+routes.join(" "));
  if(principalOnly){
    await page.waitForSelector("#appShell.sa-admin");
    const reference=await inspectHeader(page);
    assert(reference.gradient.includes(headerReference));
    await page.evaluate(async()=>{
      const s=EdusentiaShell;
      window.decisions=[];
      const rpc=EdusentiaApi.certifiedRpc;
      EdusentiaApi.certifiedRpc=async(key,args)=>{
        if(key==="list_attendance_export_classes")return {result:[{id:"class",name:"Basic 4",main_teacher:"Example Teacher"}]};
        if(key==="get_attendance_register_export")return {result:{
          weeks:Array.from(document.querySelector("#navigatorToWeek").options,(o,i)=>({week_start:o.value,start_date:o.value,week_number:i+1})).filter(w=>w.week_start<=args.target_through_week_start),
          students:[{enrollment_id:"test",name:"Example Learner"}],
          calendar:[{date:args.target_through_week_start,day_status:"recorded"}],
          marks:[{date:args.target_through_week_start,status:"late",enrollment_id:"test"}]}};
        if(key==="academic_analytics")return {result:{
          summary:{students:24,average:78.2,reports:24,attendance_rate:92},
          subjects:[{subject_name:args.target_class_id?"Class mathematics":"School mathematics",scored:10,average:72,lowest:52,highest:88}],
          classes:Array.from({length:12},(_,i)=>({class_name:"Group "+(i+1),class_id:"group-"+i,average:i===0?null:65+i,students:2,attendance_rate:92,published:1}))
        }};
        if(key==="get_report_correction_console")return {result:{requests:[{id:"pending",status:"pending",student_name:"Example Learner",reason:"Check mark"}]}};
        if(key==="review_report_correction"){decisions.push(args);return {result:{}};}
        return rpc(key,args);
      };
      s.state.session.membership.role=s.state.boot.capabilities.role="principal";
      s.state.boot.tenant.name="Second Example School";
      s.state.boot.license.plan.feature_flags.notifications=true;
      s.state.boot.license.plan.feature_flags.governance=true;
      s.state.boot.license.plan.feature_flags.attendance=true;
      Object.assign(s.state.boot.license.plan.feature_flags,{report_cards:true,analytics:true,timetable:true});
      s.state.boot.sba_entry_enabled=true;
      qaNav();
      await s.navigate("dashboard");
    });
    const menu=await page.locator("#mainNav [data-view]").evaluateAll(nodes=>nodes.map(n=>n.dataset.view));
    console.log("Principal menu",width,menu.join(" "));
    assert.equal(new Set(menu).size,menu.length);
    for(const id of ["operations","compliance","personal_security","student_services","settings","users"])assert(!menu.includes(id),id);
    for(const id of ["staff","history","attendance_navigator","reports","teacher_library","notifications","delegations"])assert(menu.includes(id),id);
    assert.equal(await page.locator(".profile-chip #staffSignInSecurity").count(),1);
    const checkBanner=async()=>{
      const h=await inspectHeader(page);
      assert.equal(h.gradient,reference.gradient);assert.equal(h.headerCount,1);
      assert.equal(h.tenant,"Second Example School");assert.equal(h.titleCount,1);
      assert.deepEqual(h.repeated,[]);assert.deepEqual(h.clipped,[]);
      assert(h.bellVisible&&h.refreshVisible&&h.subtitleVisible);
      assert.equal(h.menuVisible,reference.menuVisible);
    };
    await checkBanner();
    assert.equal((await inspectHeader(page)).title,"Principal Dashboard");
    assert.equal(await page.locator(".pr-overview>.sa-kpi").count(),4);
    assert.equal(await page.locator(".pr-ring strong").textContent(),"67%");
    assert.equal(await page.locator(".pr-quick [data-dashboard-view=reports]").count(),1);
    assert.equal(await page.locator(".pr-overview").evaluate(n=>getComputedStyle(n).gridTemplateColumns.split(" ").length),width>1140?4:2);
    const approve=page.locator(".principal-reviews button[value=approved]");
    await approve.click();await page.locator("[data-action-cancel]").click();
    assert.equal(await page.evaluate(()=>decisions.length),0);
    await approve.click();await page.locator("[data-action-confirm]").click();
    await page.getByText("All pending report corrections have been reviewed.").waitFor();
    assert.deepEqual(await page.evaluate(()=>decisions),[{target_request_id:"pending",decision:"approved",review_note_text:null}]);
    for(const id of ["operations","compliance","staff","history","attendance_navigator","timetable","delegations","reports","archive_records","certificates","insights","ghana_standards","teacher_library","sba_scores","notifications"]){
      if(!menu.includes(id)&&!["operations","compliance"].includes(id))continue;
      await page.evaluate(id=>EdusentiaShell.navigate(id),id);
      await checkBanner();
      console.log("Principal layout",width,id,await page.evaluate(()=>[document.documentElement.scrollWidth-innerWidth,document.querySelector("#content").innerText.slice(0,60)]));
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),id+" overflow at "+width);
      if(id==="notifications")assert.equal(await page.locator("[data-pr-view]").count(),0);
      if(id==="insights"){
        const register=page.locator("#piRecords"),tabs=page.locator(".pi-tabs");
        await page.locator("#piGraph svg").waitFor();
        assert.equal(await page.locator("#piPublication .pr-ring strong").textContent(),"67%");
        assert.equal(await page.locator("#piTiles .metric").count(),4);
        await register.getByText("Showing 1–6 of 12").waitFor();
        await register.getByText("Next",{exact:true}).click();
        await register.getByText("Showing 7–12 of 12").waitFor();
        await page.locator("#piSearch").fill("Group 12");
        await register.getByText("Showing 1–1 of 1").waitFor();
        await register.locator(".sa-trigger").click();
        await register.getByText("View subjects",{exact:true}).click();
        await register.getByText("Class mathematics").waitFor();
        await page.locator("#piReset").click();
        await register.getByText("School mathematics").waitFor();
        await tabs.getByText("Classes",{exact:true}).click();
        assert.equal(await register.locator("tbody tr:visible").count(),6);
        await tabs.getByText("Overview",{exact:true}).click();
        await page.locator("#piGraph svg").waitFor();
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
        console.log("PASS Principal Insights charts, filters, drill-down and pagination",width);
      }
      if(id==="history"){
        await page.locator(".pr-directory summary").click();
        const list=page.locator(".pr-directory");
        await list.locator(".sa-pages").getByText("Next").click();
        await list.getByText("Showing 7–12 of 105").waitFor();
        assert.equal(await list.locator("tbody tr:visible").count(),6);
        await list.getByText("View history").nth(10).click();
        await page.waitForFunction(()=>document.getElementById("historyStudent")?.value==="pupil-10");
      }
      if(id==="timetable"){
        await page.locator(".pr-week").waitFor();
        await page.getByText("List view",{exact:true}).click();
        await page.locator("#timetableResults tbody tr").first().waitFor();
        await page.getByText("Week view",{exact:true}).click();
      }
      if(id==="attendance_navigator"){
        await page.getByText("View records",{exact:true}).click();
        await page.locator(".pr-attendance tbody").getByText("100.0%").waitFor();
      }
      if(id==="reports"){
        await page.locator(".pr-report-summary .sa-kpi").first().waitFor();
        await page.locator(".pr-tabs").getByText("Draft",{exact:true}).click();
        assert.equal(await page.locator("#reportStatus").inputValue(),"draft");
        await page.locator(".pr-tabs").getByText("All reports").click();
        await page.locator("#reportResults .sa-trigger").first().click();
        await page.locator("#reportResults [data-report-open]").first().waitFor();
        await page.keyboard.press("Escape");
        const results=page.locator("#reportResults"),next=results.locator("#reportNext"),prev=results.locator("#reportPrevious");
        await results.getByText("Showing 1–6 of 24").waitFor();
        assert.equal(await results.locator("tbody tr:visible").count(),6);
        assert(await prev.isDisabled());
        await next.click();await results.getByText("Showing 7–12 of 24").waitFor();
        await next.click();await results.getByText("Showing 13–18 of 24").waitFor();
        await next.click();await results.getByText("Showing 19–24 of 24").waitFor();
        assert.equal(await results.locator("tbody tr:visible").count(),6);
        assert(await next.isDisabled());
        await prev.click();await results.getByText("Showing 13–18 of 24").waitFor();
        await page.fill("#reportSearch","no-match");
        await results.getByText("Showing 0 of 0").waitFor();
        assert(await prev.isDisabled()&&await next.isDisabled());
        await page.fill("#reportSearch","");
        await results.getByText("Showing 1–6 of 24").waitFor();
        assert.equal(await results.locator(".sa-pages").count(),0);
        console.log("PASS Report Cards six-row pagination",width);
      }
      assert.equal(await page.evaluate(()=>EdusentiaShell.state.view),["operations","compliance"].includes(id)?"dashboard":id);
    }
    // Exercise the common record pager with mirrored attendance and grouped alerts.
    await page.evaluate(()=>{
      const nodes=(n,html)=>Array.from({length:n},(_,i)=>html(i)).join("");
      document.getElementById("content").innerHTML=
        '<div class="attendance-body"><div class="attendance-mobile-list">'+nodes(22,i=>'<article data-attendance-card>'+i+'</article>')+
        '</div><div class="table-wrap attendance-desktop-table"><table><thead><tr><th>Student</th></tr></thead><tbody>'+
        nodes(22,i=>'<tr><td><input value="'+i+'"></td></tr>')+'</tbody></table></div></div>'+
        '<div id="gw-inbox"><h3>Today</h3>'+nodes(6,i=>'<button class="gw-update">'+i+'</button>')+
        '<h3>Yesterday</h3><button class="gw-update">Older alert</button></div>';
    });
    const register=page.locator(".attendance-body"),inbox=page.locator("#gw-inbox");
    assert.equal(await register.locator(".sa-pages").count(),1);
    await register.getByText("Next").click();
    for(const selector of ["tr:not(.sa-away) input","[data-attendance-card]:not(.sa-away)"])
      assert.equal(await register.locator(selector).count(),6);
    await register.locator("[data-attendance-card]").evaluateAll(nodes=>nodes.forEach((n,i)=>n.hidden=i!==21));
    await register.getByText("Showing 1–1 of 1").waitFor();
    assert.equal(await register.locator("tr:not(.sa-away) input").inputValue(),"21");
    assert.equal(await register.locator("input").count(),22);
    await inbox.getByText("Next").click();
    assert.equal(await inbox.locator("h3:visible").innerText(),"Yesterday");
    assert.equal(await inbox.locator(".gw-update:visible").count(),1);
    await inbox.getByText("Previous").click();
    assert.equal(await inbox.locator(".gw-update:visible").count(),6);
    console.log("PASS mirrored register and grouped notifications",width);
    await page.evaluate(()=>{qaStart();EdusentiaShell.state.boot.capabilities.role="system_admin";});
    await page.waitForSelector("#appShell.sa-admin");
    assert.equal(await page.locator("#mainNav [data-view=operations],#mainNav [data-view=compliance]").count(),2);
    assert.equal(await page.locator(".profile-chip #staffSignInSecurity").count(),0);
    console.log("PASS Principal header, menus and report decisions",width);
    await page.close();continue;
  }
  let firstGradient=null;
  for(const view of order){
    if(view==="accounts")await page.locator("#mainNav .accounts-directory-nav-item").evaluate(b=>b.click());
    else await page.locator('#mainNav [data-view="'+view+'"]').evaluate(b=>b.click());
    await page.waitForFunction(()=>document.getElementById("content").getAttribute("aria-busy")!=="true");
    await page.waitForTimeout(45);
    await checkPageEnd(page,view,width,"system_admin");
    if(view==="school_payments"){
      await page.getByRole("tab",{name:"Payment Configuration",exact:true}).click();
      const enable=page.getByRole("switch",{name:"Saved Mobile Money activation",exact:true});
      assert.equal(await enable.getAttribute("aria-checked"),"false");
      assert.equal((await enable.innerText()).trim(),"Enable MoMo payments");
      await enable.waitFor({state:"visible"});
      assert(await enable.isEnabled());
      assert.deepEqual(feeRequests,[{op:"list"}]);
    }
    const info=await page.evaluate(()=>{
      const content=document.querySelector("#content");
      const bad=Array.from(content.querySelectorAll("*")).filter(x=>x.getBoundingClientRect().right>innerWidth+2&&x.clientWidth>0).slice(0,6).map(x=>x.tagName+"."+x.className);
      return {title:document.getElementById("pageTitle").innerText,fragment:content.innerText.slice(0,88),bad,wide:document.documentElement.scrollWidth>innerWidth+2,
        tables:[...content.querySelectorAll(".sa-table")].map(t=>getComputedStyle(t).display),
        duplicate:document.querySelectorAll(".eds-banner-dock:not([hidden]) .page-head,.bottom-nav,[data-bottom-nav]").length};
    });
    const header=await inspectHeader(page);
    firstGradient??=header.gradient;
    console.log(width,view,JSON.stringify({...info,header}));
    if(header.title!==expectedTitles[view]||header.tenant!=="Example International School"||
      !header.gradient.includes(headerReference)||header.gradient!==firstGradient||header.titleColor!=="rgb(255, 255, 255)"||
      header.position!=="sticky"||!header.subtitleVisible||header.headerCount!==1||header.titleCount!==1||
      header.repeated.length||header.clipped.length||header.dockedActions||!header.bellVisible||!header.refreshVisible||(width<=850&&!header.menuVisible)){
      errors.push(width+" "+view+" shared-header "+JSON.stringify(header));
    }
    if([1440,390].includes(width))await page.screenshot({style:screenshotStyle,path:"school-screens/"+width+"-"+view+".png"});
    if(/is not a function|Use Refresh to retry|Cannot read properties/.test(info.fragment)||info.bad.length||info.wide||info.duplicate||info.tables.some(t=>t!==(width<851?"block":"table")))errors.push(width+" "+view+" layout");
    if(view==="settings"){
      const domain=page.locator("#loginDomain");
      assert.equal(await domain.isEnabled(),true);
      assert.equal(await domain.inputValue(),"");
      assert.equal(await domain.getAttribute("placeholder"),"syntheticacademicschool.edusentia.com");
    }
    if(view==="history"){
      const actions=page.locator("[data-transcript-delete]");
      assert.equal(await actions.count(),3);
      await actions.first().click();
      assert.match(await page.locator("#modalBody").innerText(),/QA-TR-0/);
      await page.click("#transcriptDeleteCancel");
      assert.equal(await page.evaluate(()=>window.deleteAttempts),undefined);
      await page.locator('[data-transcript-delete="qa-issued-1"]').click();
      const confirm=page.locator("#transcriptDeleteSubmit");
      await page.fill("#transcriptDeleteReason","bad");
      await page.fill("#transcriptDeleteWord","DELETE");
      assert.equal(await confirm.isDisabled(),true);
      await page.fill("#transcriptDeleteReason"," Duplicate issue ");
      await page.fill("#transcriptDeleteWord","delete");
      assert.equal(await confirm.isDisabled(),true);
      await page.fill("#transcriptDeleteWord","DELETE");
      await confirm.click();
      await page.locator("#transcriptDeleteError").waitFor();
      assert.equal(await actions.count(),3);
      await page.fill("#transcriptDeleteWord","DELETE");
      await confirm.click();
      await page.waitForFunction(()=>document.querySelectorAll("[data-transcript-delete]").length===2);
      assert.deepEqual(await page.evaluate(()=>window.removedTranscript),{target_issuance_id:"qa-issued-1",confirmation_text:"DELETE",reason_text:"Duplicate issue"});
      assert.equal(await page.locator('[data-transcript-delete="qa-issued-1"]').count(),0);
      await page.evaluate(async()=>{
        const s=EdusentiaShell;
        s.state.session.membership.role=s.state.boot.capabilities.role="principal";
        await s.navigate("history");
      });
      assert.equal(await actions.count(),0);
      assert.equal(await page.locator("[data-transcript-revoke]").count(),1);
      await page.evaluate(async()=>{qaStart();EdusentiaShell.state.boot.capabilities.role="system_admin";await EdusentiaShell.navigate("history");});
    }
    if(view==="academics"){
      await page.evaluate(async()=>{
        const original=EdusentiaApi.certifiedRpc;
        const components=["TEST1","TEST2","GROUP","PROJECT","EXAM"].map((code,i)=>({
          name:code,code,weight:[10,10,20,10,50][i],maximum_score:[20,20,40,20,100][i],required:true,display_order:i+1
        }));
        const common={name:"Example SBA",term_id:"term",academic_year_id:"year",active:true,components};
        const schemes=[{...common,id:"policy"},...Array.from({length:33},(_,i)=>({...common,id:"old"+i,class_id:"c",subject_id:"s"+i}))];
        EdusentiaApi.certifiedRpc=async(key,args)=>{
          if(key==="save_assessment_scheme"){window.savedScheme=args.payload;return {result:{}};}
          const reply=await original(key,args);
          if(key!=="get_academic_configuration")return reply;
          return {result:{...reply.result,assessment_schemes:schemes,terms:[...reply.result.terms,
            {id:"second",name:"Term 2",academic_year_id:"year",start_date:"2027-01-04",sequence:2}]}};
        };
        window.restoreScheme=()=>EdusentiaApi.certifiedRpc=original;
        await EdusentiaShell.navigate("academics");
      });
      await page.locator('[data-academic-tab=assessment]').click();
      const policy=page.locator("#termScheme");
      await policy.locator("[data-scheme-edit]").waitFor();
      assert.equal(await policy.locator("tbody tr").count(),1);
      assert.equal(await policy.locator(".chip").count(),5);
      await policy.locator("[data-scheme-edit]").click();
      assert.equal(await page.locator('#schemeForm [name=class_id],#schemeForm [name=subject_id]').count(),0);
      await page.locator("#schemeCancel").click();
      await page.locator("#schemeCopy").click();
      await page.locator('#schemeSave').click();
      await page.waitForFunction(()=>window.savedScheme&&document.querySelector("#schemeTerm")?.value==="second");
      const saved=await page.evaluate(()=>{window.restoreScheme();return window.savedScheme;});
      assert.equal(saved.term_id,"second");assert.equal(saved.id,null);
      assert.equal(saved.class_id,null);assert.equal(saved.subject_id,null);
      assert.deepEqual(saved.components.map(c=>c.weight),[10,10,20,10,50]);
    }
    if(view==="timetable"){
      assert.match(await page.locator("#timetableResults tbody tr").first().innerText(),/Monday/);
      await page.locator("#timetableResults thead button").evaluate(b=>b.click());
      assert.match(await page.locator("#timetableResults tbody tr").first().innerText(),/Wednesday/);
      await page.getByPlaceholder("Search timetable…").fill("Science");
      assert.equal(await page.locator("#timetableResults tbody tr:visible").count(),1);
      assert.match(await page.locator("#timetableResults tbody tr:visible").innerText(),/Lab/);
      await page.locator("#timetableResults tr:visible .sa-trigger").first().click();
      await page.locator("[data-timetable-edit]:visible").first().click();
      assert.equal(await page.locator('#timetableEntryForm input[name=room]').inputValue(),"Lab");
      await page.keyboard.press("Escape");
      await page.locator("#timetableAdd").click();await page.locator("#timetableEntryForm").waitFor();await page.keyboard.press("Escape");
    }
    if(view==="reports"){
      assert.equal(await page.locator("#reportResults [data-initials]").count(),0);
      assert.equal(await page.locator(".reg-issue").count(),1);
      assert(await page.locator("[data-release]").isDisabled());
      await page.locator(".reg-actions button").filter({hasText:/^Bulk$/}).click();
      await page.locator("#reportBulkDownload").waitFor();await page.keyboard.press("Escape");
    }
    if(view==="certificates"){
      await page.locator(".reg-ledger tbody tr").first().waitFor();
      await page.locator(".reg-segment button").last().click();
      assert.match(await page.locator(".reg-ledger").innerText(),/Recipient b2/);
      await page.locator(".reg-template").first().click();
      assert.equal(await page.locator("#certificateBatchForm [name=certificate_type]").inputValue(),"jhs_completion");
      await page.keyboard.press("Escape");
    }
    if(view==="id_cards"){
      await page.locator(".reg-qr canvas").first().waitFor();
      await page.locator(".reg-person input").first().check();
      assert.deepEqual(await page.locator("#idCardPrintButton").evaluate(b=>b.register.student.cards.map(c=>b.inPrintSet(c))),[true,false]);
      assert.match(await page.locator(".reg-tabs").innerText(),/1 selected/);
      await page.locator('[data-id-mode="staff"]').click();
      await page.locator("[data-id-preview=st1]").waitFor();
      assert.match(await page.locator(".reg-tabs").innerText(),/1 of 1/);
    }
    if(view==="plan_upgrade"){
      const btn=tab=>page.locator('.up-tabs [data-up="'+tab+'"]');
      assert.equal(await page.locator(".up-ring strong").innerText(),"2");
      assert.equal(await page.locator(".up-progress progress").getAttribute("value"),"98");
      assert.equal(await page.locator("#planUpgradeForm").isVisible(),false);
      assert.match(await page.locator(".up-summary").innerText(),/GHS 2.00/);
      if(width===390||width===1440)await page.locator("#edusentiaBillingMount").screenshot({style:screenshotStyle,path:"school-screens/"+width+"-billing.png"});
      await page.locator("#upRenew").click();
      await page.locator('input[value="academic_year"]').check();
      assert.match(await page.locator(".up-summary").innerText(),/GHS 3.50/);
      await btn("upgrade").click();
      assert.deepEqual(await page.locator('[name="edsBillingPlan"]').evaluateAll(els=>els.map(e=>e.value)),["enterprise"]);
      await btn("history").click();
      await page.locator("[data-eds-verify]").click();
      await page.locator(".up-feedback").waitFor();
      assert.equal(await page.evaluate(()=>window.qaVerify),"test-only");
      await btn("activation").click();
      await page.locator("#planUpgradeForm input").fill("sample-code");
      await page.locator("#planUpgradeForm button").click();
      assert.equal(await page.evaluate(()=>window.qaActivation),"sample-code");
      await btn("renew").click();
      assert.equal(await page.evaluate(()=>window.qaCheckout),undefined);
      await page.locator("#edsBillingCheckout").click();
      await page.locator(".up-feedback.error").waitFor();
      const payload=await page.evaluate(()=>window.qaCheckout);
      assert.equal(payload.planCode,"professional");
      assert.equal(payload.periodType,"academic_year");
      assert.ok(payload.requestKey);
      await page.locator("#edsBillingCheckout").click();
      assert.equal(await page.evaluate(()=>window.qaCheckout.requestKey),payload.requestKey);
    }
    if(view==="headteachers"){
      await page.locator('[data-pr="profile"]').click();
      await page.locator("#prManageSign").click();
      assert.equal(await page.locator("#signSave").isDisabled(),true);
      await page.locator("#signImage").setInputFiles({name:"sample.png",mimeType:"image/png",buffer:Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=","base64")});
      await page.locator("#signSave").click();
      await page.locator(".pr-thumb").waitFor({timeout:5000});
      await page.locator('[data-pr="signature"]').click();
      assert.equal(await page.locator("#removeSign").isVisible(),true);
      await page.locator("#signCancel").click();
      await page.locator("#principalAdvancedSearch").fill("no matches");
      assert.match(await page.locator("#prCount").innerText(),/0 results/);
      await page.locator('[data-pr="clear"]').click();
      await page.locator(".pr-thumb").waitFor();
      await page.evaluate(async()=>{
        const s=EdusentiaShell;
        s.state.session.membership.role="principal";
        s.state.boot.capabilities.role="principal";
        await s.navigate("dashboard");
      });
      await page.locator(".pr-sign summary").click();
      await page.locator("#principalDashboardSignaturePreview").waitFor();
      assert.equal(await page.locator(".signature-panel input,.signature-panel button").count(),0);
      assert.match(await page.locator(".signature-panel").innerText(),/Managed by your school System Admin/);
      await page.evaluate(async()=>{qaStart();EdusentiaShell.state.boot.capabilities.role="system_admin";await EdusentiaShell.navigate("headteachers");});
    }
    if(view==="dashboard"){
      assert.equal(await page.locator(".stat-card.sa-kpi").count(),4);
      await page.locator("[data-executive] .campus").waitFor();
      assert.equal(await page.locator("[data-executive] .num").first().innerText(),"24");
      const recent=page.locator("[data-executive] #recent");
      await recent.getByText("Showing 1–6 of 7",{exact:true}).waitFor();
      await recent.getByText("Next",{exact:true}).click();
      assert.equal(await recent.locator("button.sheet:visible").count(),1);
      await recent.getByText("Previous",{exact:true}).click();
      assert.equal(await recent.locator("button.sheet:visible").count(),6);
      await page.locator("[data-executive] .pair").first().click();
      assert.match(await page.locator("[data-executive] .tip").innerText(),/Basic 4/);
      await page.locator('[data-executive] [data-a=quick]').click();
      await page.locator('[data-executive] .quick').waitFor();
      await page.locator('[data-executive] [data-a=quick]').click();
      assert.equal(await page.locator("#notificationButton svg").count(),1);
    }
    if(view==="users"){
      const cells=await page.locator("#userResults tbody tr").first().locator("td").evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().toJSON()));
      assert.equal(cells.length,8);
      if(width<851)assert(cells.slice(1).every((r,i)=>r.top>=cells[i].bottom-1),"account fields overlap");
      else assert(await page.locator("#userResults table thead").evaluate(e=>e.offsetHeight>5));
    }
    if(view==="sba_scores"){
      if(width===390)await page.locator("#sbaGrid tbody tr").first().screenshot({path:"school-screens/390-register.png"});
      await page.locator("#sbaSearch").fill("Student 23");
      await page.waitForSelector("#sbaGrid tbody tr:visible");
      assert.equal(await page.locator("#sbaGrid tbody tr:visible").count(),1);
      assert.equal(await page.locator("#sbaGrid tbody tr:visible input:disabled").count(),5);
    }
    if(view==="audit"){
      const audit=await page.locator("#auditRows").innerText();
      assert(audit.includes("Viewed records")&&!audit.includes("4444-bbbb"));
    }
    if(view==="students"){
      assert(await page.evaluate(()=>document.querySelector("#studentCertifiedResults .sa-pages").getBoundingClientRect().top>=document.querySelector("#studentCertifiedResults table").getBoundingClientRect().bottom-1));
      const student=page.locator("#studentCertifiedResults");
      await student.locator(".sa-pages button").last().click();
      assert.match(await student.innerText(),/Student 11/);
      const trigger=student.locator(".sa-trigger:visible").first();
      await trigger.click();
      assert(await student.locator(".sa-menu:visible [data-student-edit]").count());
      await student.locator(".sa-menu:visible [data-student-view]").click();
      await page.waitForSelector("#modal[open]");
      await page.keyboard.press("Escape");
      if(width===390){
        for(let i=0;i<15;i++)await student.locator(".sa-pages button").last().click();
        await student.locator(".sa-pages").getByText("97–102 of 105").waitFor();
        await student.locator(".sa-pages button").last().click();
        await student.locator(".sa-pages").getByText("103–105 of 105").waitFor();
        await student.locator(".sa-pages button").first().click();
        await student.locator(".sa-pages").getByText("97–102 of 105").waitFor();
        await student.locator(".sa-pages button").first().click();
        await student.locator(".sa-pages").getByText("91–96 of 105").waitFor();
      }
    }
  }
  // A second, long-name synthetic school must use the same header without
  // hard-coding the first school's identity or clipping the workspace.
  const futureSchool="Future School of Applied Learning and Technology";
  await page.evaluate(async name=>{
    const s=EdusentiaShell.state;
    s.boot.tenant.name=name;
    s.session.membership.tenantName=name;
    await EdusentiaShell.navigate("dashboard");
  },futureSchool);
  const future=await inspectHeader(page);
  assert.equal(future.title,expectedTitles.dashboard);
  assert.equal(future.tenant,futureSchool);
  assert.equal(future.gradient,firstGradient);
  assert.deepEqual(future.clipped,[]);
  assert.deepEqual(future.repeated,[]);
  if([1440,390].includes(width))await page.screenshot({style:screenshotStyle,path:"school-screens/"+width+"-future-tenant.png"});
  await page.evaluate(async()=>{
    const s=EdusentiaShell.state;
    s.access={mode:"restricted",expiresAt:"2024-12-18T23:59:00Z",canActivate:true,reason:"expired"};
    s.boot=null;
    EdusentiaApi.billingCatalog=async()=>({checkoutReady:false,currentPlanCode:"starter",prices:[{plan_code:"starter",period_type:"academic_term",amount_minor:100,enabled:true,currency:"GHS"}]});
    await EdusentiaShell.navigate("plan_upgrade");
  });
  await page.locator(".up-warning").waitFor();
  const restricted=await inspectHeader(page);
  assert.equal(restricted.title,"Upgrade Plan");
  assert.equal(restricted.tenant,futureSchool);
  assert.equal(restricted.gradient,firstGradient);
  assert.deepEqual(restricted.repeated,[]);
  assert.deepEqual(restricted.clipped,[]);
  assert.equal(await page.locator(".up-status").innerText(),"Expired");
  assert.equal(await page.locator("#edsBillingCheckout").isDisabled(),true);
  assert.doesNotMatch(await page.locator("#edusentiaBillingMount").innerText(),/GHS 1\.00/);
  await page.locator('.up-tabs [data-up="activation"]').click();
  assert(await page.locator("#restrictedLicenseForm").isVisible());
  assert(await page.evaluate(()=>{
    const s=EdusentiaShell.state;s.session.membership.role="class_teacher";
    document.getElementById("content").replaceChildren();return new Promise(r=>requestAnimationFrame(()=>r(!document.querySelector(".sa-admin,.sa-school,[data-sa-duplicate-title]"))));
  }));
  await page.close();
}
for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:940},serviceWorkers:"block"});
  page.setDefaultTimeout(5000);
  page.on("pageerror",e=>{errors.push(e.message);console.error(e.stack);});
  await page.addInitScript(fixtures);
  await page.route("**/*",route=>{
    const u=new URL(route.request().url()),file=u.pathname.slice(1);
    if(u.hostname!=="school.invalid"||!/^[a-z0-9./_-]+$/i.test(file)||file.includes(".."))return route.abort();
    if(file.endsWith(".js")&&!/^(assets\/vendor\/qrcode-1\.0\.0\.min|checkout|guardian-workspace|app|archive-records|edusentia-billing|ghana-standards|parity-[\w-]+|enterprise-sticky-headers-v[78]|tenant-class-teacher-workspace-parity-v1|tenant-accountant-student-roles-v2|tenant-student-services-v1|tenant-hr-staff-v1|teacher-planning-library|sba-scores|school-admin(?:\.executive)?)\.js$/.test(file))return route.fulfill({body:"",contentType:"text/javascript"});
    try{
      let body=readFileSync("frontend/"+file);
      if(file==="app.js")body=body.toString().split('  if("serviceWorker" in navigator){')[0]+"  window.qaNav=renderNav;})();";
      return route.fulfill({body,contentType:file.endsWith(".js")?"text/javascript":file.endsWith(".css")?"text/css":file.endsWith(".html")?"text/html":file.endsWith(".svg")?"image/svg+xml":"image/png"});
    }catch{return route.abort();}
  });
  await page.goto("https://school.invalid/index.html");
  await page.evaluate(()=>qaStart());

  for(const role of ["class_teacher","subject_teacher"]){
    await page.evaluate(role=>{
      const s=EdusentiaShell.state;
      window.readNotice=false;
      s.session.membership.role=s.boot.capabilities.role=role;
      s.boot.sba_entry_enabled=true;Object.assign(s.boot.license.plan.feature_flags,{analytics:true,notifications:true});Object.assign(s.boot.license.plan.feature_flags,{attendance:true,academic_history:true});
      for(const i of EdusentiaShell.orderedNavItems())if(i.feature)s.boot.license.plan.feature_flags[i.feature]=true;
      qaNav();
    },role);
    for(const view of ["dashboard","teacher_profile","my_class","attendance","my_subjects","teacher_library","sba_scores","students","history","timetable","reports","archive_records","insights","notifications"]){
      if(role==="subject_teacher"&&["attendance","my_class"].includes(view))continue;
      await page.evaluate(view=>EdusentiaShell.navigate(view),view);
      if(view==="dashboard"){
        await page.locator(".td-bars").waitFor();
        assert.match(await page.locator(".td-welcome h2").innerText(),/Own/);
        assert.equal(await page.locator(".td-context select option").count(),1);
        assert.equal(await page.locator(".td-welcome [data-td=attendance]").count(),role==="class_teacher"?1:0);
        assert.match(await page.locator(".td-results").innerText(),/71.0%/);
        assert.doesNotMatch(await page.locator(".td-pair").innerText(),/Other Teacher/);
        const task=page.locator(".td-task input").first();
        await task.check();
        assert.match(await page.locator(".td-total").innerText(),/^1 of/);
        await task.uncheck();
        assert.equal(await page.locator(".td-welcome").evaluate(e=>e.scrollWidth>e.clientWidth+1),false);
        await page.screenshot({style:screenshotStyle,path:"school-screens/teacher-"+role+"-"+width+"-day.png",fullPage:true});
      }
      const result=await page.evaluate(()=>({
        view:EdusentiaShell.state.view,title:document.querySelector("#pageTitle").textContent,
        copy:document.querySelector("#content").innerText.slice(0,120),
        overflow:document.documentElement.scrollWidth-innerWidth
      }));
      console.log("Teacher QA",width,role,view,JSON.stringify(result));
      if(role==="class_teacher")await page.screenshot({style:screenshotStyle,path:"school-screens/teacher-"+width+"-"+view+".png"});
      await checkPageEnd(page,view,width,role);
      assert.equal(result.view,view);
      if(["archive_records","insights","notifications"].includes(view)){
        const h=await inspectHeader(page);
        assert.match(h.gradient,/linear-gradient/);
        assert.deepEqual(h.repeated,[]);
        assert.deepEqual(h.clipped,[]);
      }
      if(view==="dashboard"){
        assert(await page.locator("#content .teach-period").isVisible());
        assert.equal(await page.locator("#content .stat-card").count(),4);
        assert(await page.locator("#content .teach-ring").isVisible());
        // A delayed response from a previously selected class cannot replace the new one.
        await page.evaluate(async()=>{
          const original=EdusentiaApi.certifiedRpc;
          const term=EdusentiaShell.state.boot.terms[0],saved={...term};
          Object.assign(term,{start_date:new Date().toISOString().slice(0,10),end_date:null});
          window.restoreDay=()=>{Object.assign(term,saved);EdusentiaApi.certifiedRpc=original;};
          EdusentiaApi.certifiedRpc=async(key,args)=>{
            const reply=await original(key,args);
            if(key==="get_my_teacher_profile"){
              const subject={class_id:"second",class_name:"Basic 5",subject_id:"s0",subject_name:"Subject 0"};
              return {result:{...reply.result,subjects:[...reply.result.subjects,subject]}};
            }
            if(key==="get_class_timetable_console"){
              const day_of_week=new Date().getUTCDay()||7;
              return {result:{entries:reply.result.entries.map(e=>({...e,day_of_week,subject_name:e.teacher_id==="owner"?"My lesson":"Unassigned lesson"}))}};
            }
            if(key==="academic_analytics"&&args.target_class_id==="second"){
              await new Promise(resolve=>{window.finishDay=resolve;});
              reply.result.subjects[0].average=44;
            }
            return reply;
          };
          await EdusentiaShell.navigate("dashboard");
        });
        const scope=page.locator(".td-context select");
        await page.locator(".td-lesson").first().waitFor();
        assert.equal(await page.locator(".td-lesson").count(),1);
        assert.match(await page.locator(".td-lesson").innerText(),/My lesson/);
        await scope.selectOption("second");
        await page.waitForFunction(()=>!!window.finishDay);
        await scope.selectOption("class");
        await page.locator(".td-bars").waitFor();
        await page.evaluate(async()=>{
          window.finishDay();delete window.finishDay;
          await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
          window.restoreDay();
        });
        assert.match(await page.locator(".td-results").innerText(),/Basic 4/);
        assert.doesNotMatch(await page.locator(".td-results").innerText(),/44.0%/);
        const links=page.locator(".teach-links [data-dashboard-view]");
        const ids=await links.evaluateAll(nodes=>nodes.map(n=>n.dataset.dashboardView));
        assert(ids.includes("my_subjects"));
        for(const id of ["attendance","my_class"])assert.equal(ids.includes(id),role==="class_teacher");
        const allowed=await page.evaluate(()=>EdusentiaShell.orderedNavItems().map(i=>i.id));
        assert(ids.every(id=>allowed.includes(id)));
        await page.locator('.teach-links [data-dashboard-view="my_subjects"]').click();
        await page.waitForSelector('#appShell[data-teacher-view="my_subjects"] #content .ta-tile');
      }
      if(view==="insights"){
        assert.equal(await page.locator("#content .stat-card strong").first().innerText(),"24");
        assert(!(await page.locator("#content").innerText()).includes("467.1%"));
      }
      if(view==="archive_records"){
        await page.evaluate(()=>document.querySelector("#staffSignInSecurity").click());
        await page.waitForSelector("#staffMfaDialog[open] input[name=current]");
        assert.equal(await page.evaluate(()=>EdusentiaShell.state.view),view);
        assert.equal(await page.locator("#pageTitle").innerText(),"Archive Records");
        if(role==="class_teacher")await page.screenshot({path:"school-screens/teacher-"+width+"-security.png"});
        await page.locator("#staffMfaDialog button[type=button]").click();
        await page.waitForSelector("#staffMfaDialog",{state:"detached"});
        assert.equal(await page.locator("#pageTitle").innerText(),"Archive Records");
      }
      assert.equal(result.overflow,0);
      if(view==="history"){
        assert.equal(await page.locator(".academic-period-card").count(),1);
        assert.equal(await page.locator(".ta-records tbody tr:visible").count(),6);
      }
      if(view==="teacher_profile")assert.equal(await page.locator(".ta-links .ta-row").count(),3);
      if(view==="reports")await page.locator(".ta-publication").waitFor();
      if(view==="insights")await page.locator(".ta-breakdown .ta-meter").first().waitFor();
      if(view==="reports")assert.equal(await page.locator("#reportResults tr:has(.published) [data-report-delete]").count(),0);
      if(view==="students"){
        const footer=page.locator("#studentCertifiedResults footer");
        await footer.getByText("Next").click();
        await page.getByText("Showing 7–12 of 24").waitFor();
      }
      if(view==="my_subjects"){
        assert.equal(await page.locator("#content .ta-tile").count(),6);
        const cards=page.locator(".ta-tile");
        await cards.first().getByText("71.0%").waitFor();
        assert.equal(await cards.nth(1).locator(".ta-meter b").innerText(),"No scores yet");
        assert.equal(await page.locator("#content table").count(),0);
        assert.equal(await cards.first().getByText("Enter scores").count(),1);
        assert.equal(await cards.first().getByText("Lessons").count(),1);
        assert.equal(await cards.first().evaluate(e=>e.scrollWidth>e.clientWidth+1),false);
        await page.evaluate(async()=>{
          const original=EdusentiaApi.certifiedRpc;
          EdusentiaApi.certifiedRpc=async (key,args)=>{
            const reply=await original(key,args);
            if(key==="get_my_teacher_profile")reply.result.subjects.push(...reply.result.subjects.map(r=>({...r,subject_id:r.subject_id+"b",subject_name:r.subject_name+" B"})));
            return reply;
          };
          try{await EdusentiaShell.navigate("my_subjects");}finally{EdusentiaApi.certifiedRpc=original;}
        });
        const pager=page.locator(".tw-pager");
        assert(await pager.evaluate(p=>Math.abs(p.lastChild.getBoundingClientRect().left-p.firstChild.getBoundingClientRect().right)<=10));
        await pager.getByText("Next").click();
        assert.equal(await page.locator("#content .ta-tile:visible").count(),6);
        await pager.getByText("Next").click();
        assert.equal(await page.locator("#content .ta-tile:visible").count(),2);
        await pager.getByText("Previous").click();
        await pager.getByText("Previous").click();
        assert.equal(await page.locator("#content .ta-tile:visible").count(),6);
        await cards.nth(1).getByText("Lessons").click();
        await page.waitForSelector('[data-library-tab="weekly"][aria-selected=true]');
        assert.equal(await page.locator("#teacherLibrarySubject").inputValue(),"s1");
        await page.evaluate(()=>EdusentiaShell.navigate("my_subjects"));
        await cards.first().getByText("Enter scores").click();
        await page.waitForSelector("#returnToSubjects");
        await page.locator("#returnToSubjects").click();
        await cards.first().waitFor();
      }
      if(view==="notifications"){
        const inbox=page.locator(".school-inbox"),tabs=inbox.locator(".gw-tabs button");
        assert.deepEqual(await tabs.allTextContents(),["Inbox","Preferences"]);
        assert.equal(await inbox.locator(".notice-group").count(),2);
        assert.equal(await page.locator("#mainNav [data-view=notifications] .gw-badge").innerText(),"1");
        assert.equal(await inbox.locator(".gw-update.gw-new:visible").count(),1);
        await inbox.locator("#onlyUnread").click();
        assert.equal(await inbox.locator(".gw-update:visible").count(),1);
        await inbox.locator("#onlyUnread").click();
        await tabs.last().click();
        assert(await inbox.locator("input[name=phone]").isDisabled());
        assert(await inbox.locator("input[name=start]").isDisabled());
        const report=inbox.locator('input[value="report"]');
        assert(await report.isChecked());
        await page.screenshot({style:screenshotStyle,path:"school-screens/"+role+"-"+width+"-preferences.png"});
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);
        await report.uncheck();
        await inbox.locator("button[type=submit]").click();
        assert.match(await inbox.locator(".gw-feedback").innerText(),/saved on this browser/);
        await page.evaluate(()=>EdusentiaShell.navigate("notifications"));
        assert.equal(await inbox.locator(".gw-update:visible").count(),1);
        await inbox.locator("#showEvery").click();
        assert.equal(await inbox.locator(".gw-update:visible").count(),2);
        await inbox.locator("#markAllRead").click();
        await page.waitForFunction(()=>document.querySelector("#notificationBadge").textContent==="0");
        assert.equal(await page.locator(".school-inbox .gw-new").count(),0);
      }
      if(view==="insights")assert(await page.locator(".tw-ring").isVisible());
      if(view==="students")assert.equal(await page.locator("#studentCertifiedResults details").count(),6);
      if(view==="timetable"){
        await page.locator(".teacher-week [aria-label=Tuesday]").click();
        assert((await page.locator(".tw-day").innerText()).includes("No lessons"));
        await page.locator(".teacher-week [aria-label=Monday]").click();
        assert(!(await page.locator("#content").innerText()).includes("Other Teacher"));
        assert((await page.locator("#content").innerText()).includes("Own Teacher"));
      }
    }
  }
  await page.close();
}
if(!principalOnly){
for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:940},serviceWorkers:"block"});
  page.setDefaultTimeout(5000);
  page.on("pageerror",e=>{errors.push(e.message);console.error(e.stack);});
  await page.addInitScript("("+fixtures.toString()+")();delete window.EdusentiaFinanceRuntime;EdusentiaCompatClient.auth.getSession=async()=>({data:{session:null}});");
  await page.route("**/*",route=>{
    const u=new URL(route.request().url()),file=u.pathname.slice(1);
    if(u.hostname!=="school.invalid"||!/^[a-z0-9./_-]+$/i.test(file)||file.includes(".."))return route.abort();
    if(file.endsWith(".js")&&!/^(assets\/vendor\/qrcode-1\.0\.0\.min|checkout|guardian-workspace|app|finance-core|finance-accounts|accountant-content|tenant-accountant-parent-follow-up-v1|finance-payroll|finance-invoices-v1|tenant-accountant-dashboard-v1|archive-records|edusentia-billing|ghana-standards|parity-[\w-]+|enterprise-sticky-headers-v[78]|tenant-class-teacher-workspace-parity-v1|tenant-accountant-student-roles-v2|tenant-student-services-v1|tenant-hr-staff-v1|teacher-planning-library|sba-scores|school-admin(?:\.executive)?)\.js$/.test(file))return route.fulfill({body:"",contentType:"text/javascript"});
    try{
      let body=readFileSync("frontend/"+file);
      if(file==="app.js")body=body.toString().split('  if("serviceWorker" in navigator){')[0]+"  window.qaNav=renderNav;})();";
      return route.fulfill({body,contentType:file.endsWith(".js")?"text/javascript":file.endsWith(".css")?"text/css":file.endsWith(".html")?"text/html":file.endsWith(".svg")?"image/svg+xml":"image/png"});
    }catch{return route.abort();}
  });
  await page.goto("https://school.invalid/index.html");

  await page.evaluate(async width=>{
    qaStart();
    const s=EdusentiaShell.state;
    s.session.membership.role=width===390?"accounts_office":"accountant";
    s.boot.license.plan.feature_flags={finance_exports:true,financial_holds:true};
    const row={account_id:"quick",admission_no:"QA-01",academic_year_id:"year",academic_year_name:"2026/2027",term_id:"term",class_id:"class",student:"Example learner",student_id:"learner",transaction_id:"txn",status:"partial_paid",term_name:"Term 1",due:350,paid:240,method:"cash",transaction_date:"2026-09-02",receipt_no:"QA-234",class_name:"Basic 3",transaction_amount:240,balance:110};
    const original=EdusentiaCompatClient.rpc;
    s.boot.classes=[];
    s.boot.terms=[...s.boot.terms,{id:"second",academic_year_id:"year",name:"Term 2",is_active:false}];
    window.qaSchedules=[];window.sampleRange={id:"fee-id",fee_group_id:"primary",class_name:"Basic 1–6",academic_year_id:"year",academic_year_name:"2026/2027",term_id:"term",term_name:"Term 1",amount:545,active:false,description:"Term fee"};
    window.qaCaps={finance_read:true,finance_classes:[{id:"class",name:"Basic 4"},{id:"empty",name:"Basic 5"}],fee_collect:width===1440,fee_config:width===1440};
    EdusentiaCompatClient.rpc=async (name,args)=>{
      if(name==="finance_payment_candidates"){
        if(window.qaQuick)return {data:{students:[{...row,term_fee:350,paid:0,account_id:qaQuick==="mismatch"?"different":"quick",balance:qaQuick==="settled"?0:350}]}};
        if(args.target_class_id==="empty"){await new Promise(done=>setTimeout(done,300));return {data:{students:[]}}}
        return {data:{students:[{student:"Example learner",student_id:"learner",account_id:window.qaFee?"account":null,term_fee:window.qaFee?.amount||0}]}};
      }
      if(name==="finance_guardian_follow_up")return {data:{period:{academic_year_id:"year",term_id:"term",academic_year_name:"2026/2027",term_name:"Term 1"},
        missing_students:window.qaContacts?[]:Array.from({length:7},(_,i)=>({student:"Test learner "+(i+1),admission_no:"DEMO-00"+(i+1),class_name:i<3?"Basic 3":"Basic 4",has_link:i%2===1})),
        metrics:{missing_guardian_contact:window.qaContacts?0:7,...(window.qaContacts?{children:1,guardians:1,outstanding:110}:{})},rows:window.qaContacts?[{guardian_name:"Test guardian",guardian_phone:"0200000000",total_outstanding:110,children:[row]}]:[]}};
      if(name==="finance_guardian_contact_history")return {data:{total:0,rows:[]}};
      if(name==="finance_save_fee_schedule"){
        const fee=window.qaFee=args.payload;
        if(fee.operation==="move")Object.assign(qaSchedules[0],{term_id:fee.term_id,term_name:"Term 2"});
        if(fee.operation==="delete"){window.qaSchedules=[];return {data:{deleted:true,classes_removed:2}}}
        return {data:{accounts_synchronized:1}}
      }
      if(name==="finance_record_payment"){window.qaPayment=args;return {data:{receipt_no:"QA-235"}}}
      if(name==="finance_class_fee_statement")return {data:{rows:[row]}};
      if(name==="finance_invoice_register")return {data:{rows:[]}};
      if(name==="finance_session_capabilities")return {data:window.qaCaps};
      if(name==="finance_accounts_console")return {data:{schedules:window.qaSchedules,fee_groups:[
        {id:"primary",code:"std_basic_1_6",active:true,classes:qaCaps.finance_classes,students_by_year:{year:1}}
      ],metrics:{expected:350,collected:240,outstanding:110,partial_paid:1},statements:[window.qaUnpaid?{...row,paid:0,balance:350,status:"unpaid"}:row]}};
      if(name==="finance_payment_register")return {data:{rows:window.qaMulti?Array.from({length:11},(_,i)=>({...row,receipt_no:"TEST-"+i})): [row]}};
      return original(name,args);
    };
    qaNav();
    await EdusentiaShell.navigate("dashboard");
  },width);
  await page.locator("[data-accountant-dashboard-root]").waitFor();
  assert.equal(await page.locator("#studentServicesNav,[data-view=student_services],[data-student-services],.eds-banner-dock").count(),0);
  assert.match(await page.locator(".finance-metrics").innerText(),/240/);
  assert.equal(await page.locator("#accountNav-payroll").count(),0);
  assert.equal(await page.locator("#accountNav-settings").count(),width===1440?1:0);
  async function capture(name){
    await page.locator("#content .ac .ac-pages").first().waitFor();
    await page.waitForTimeout(120);
    assert(await page.evaluate(()=>[...document.querySelectorAll("#content .ac :is(.finance-tab,.guardian-followup-tab).active")].every(el=>{
      const b=el.getBoundingClientRect();return b.left>=0&&b.right<=innerWidth+1;
    })),name+" active tab clipped");
    await page.screenshot({fullPage:true,style:screenshotStyle,path:"school-screens/office-"+name+"-"+width+".png"});
    assert.equal(await page.locator("#content .ac .page-head,.bottom-nav,[data-bottom-nav],.eds-banner-dock").count(),0);
    assert.equal(await page.locator(".ac-register table").count()>0,width===1440,name);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),name+" overflow");
  }
  await page.locator(".ac-wallet").waitFor();
  assert.equal(await page.locator(".ac-four .ac-kpi").count(),4);
  assert.match(await page.locator(".ac-four").innerText(),/69%/);
  assert.equal(await page.locator(".ac-plot circle").count(),12);
  await page.locator(".ac-charts select").selectOption("6");
  assert.equal(await page.locator(".ac-plot circle").count(),6);
  assert.match(await page.locator(".ac-key").innerText(),/240/);
  await page.locator(".ac-charts select").selectOption("12");
  assert.equal(await page.locator("#accountantDashAddPayment").innerText(),width===1440?"Record payment":"Fee payments");
  async function viewDue(){
    await page.locator(".account-registers .ac-manage>button").last().click();
    await page.locator(".ac-menu:popover-open").getByText("View statement",{exact:true}).click();
    await page.locator("#acQuick[open]").waitFor();
  }
  await viewDue();
  assert.equal(await page.locator("#acQuickPay").count(),width===1440?1:0);
  assert.match(await page.locator("#acQuick").innerText(),/GHS 110.00/);
  await page.keyboard.press("Escape");
  await capture("dashboard");
  await page.screenshot({style:screenshotStyle,path:"school-screens/accountant-"+width+".png"});
  await page.evaluate(()=>document.querySelector("#accountNav-payments").click());
  await page.locator("#financeTabBody").getByText("QA-234",{exact:false}).first().waitFor();
  assert.equal(await page.locator("#paymentAdd").count(),width===1440?1:0);
  assert.equal(await page.locator("#financeClass option").count(),3);
  await capture("payments");
  await page.locator(".ac-manage>button").first().click();
  await page.locator(".ac-menu:popover-open").getByText("View receipt").click();
  await page.locator("#acPrint").waitFor();
  await page.keyboard.press("Escape");
  await page.evaluate(()=>{window.qaMulti=true;document.getElementById("accountNav-payments").click()});
  const pager=page.locator("#financeTabBody .ac-pages");
  await pager.getByText("Showing 1–6 of 11 payments").waitFor();
  await pager.getByText("Next").click();
  await pager.getByText("Showing 7–11 of 11 payments").waitFor();
  await pager.getByText("Previous").click();
  await pager.getByText("Showing 1–6 of 11 payments").waitFor();
  await page.evaluate(()=>{window.qaMulti=false;document.getElementById("accountNav-payments").click()});
  await pager.getByText("Showing 1–1 of 1 payments").waitFor();
  if(width===1440){
    const form=page.locator("#financePaymentForm"),save=form.locator("button[type=submit]");
    await page.click("#paymentAdd");
    await form.locator('[name=class_id]').selectOption("class");
    await form.locator('[name=student_id]').selectOption("learner");
    assert(await save.isDisabled());
    await page.click("#paymentCancel");
    await page.click("#accountNav-settings");
    await page.click("#feeScheduleAdd");
    const fee=page.locator("#feeScheduleForm");
    const scope=fee.locator('[name=scope]');
    assert.deepEqual(await scope.locator("option").allTextContents(),["Select fee class range","Basic 1–6","Basic 7–9","Kindergarten 1–2","Nursery 1–2","Crèche"]);
    assert.equal(await scope.locator("option:disabled").count(),4);
    await scope.selectOption("std_basic_1_6");
    assert.match(await fee.locator("small").innerText(),/Basic 4, Basic 5.*1 enrolled student/);
    await fee.locator('[name=amount]').fill("350");
    await fee.locator('button[type=submit]').click();
    await page.waitForFunction(()=>window.qaFee?.class_ids.join(",")==="class,empty"&&qaFee.term_id==="term"&&qaFee.academic_year_id==="year"&&qaFee.fee_group_id==="primary");
    await page.click("#accountNav-payments");await page.click("#paymentAdd");
    await form.locator('[name=class_id]').selectOption("empty");
    await form.locator('[name=class_id]').selectOption("class");
    await form.locator('[name=student_id]').selectOption("learner");
    await page.waitForTimeout(400);
    assert.match(await page.innerText("#paymentDue"),/350/);
    await form.locator('[name=amount]').fill("240");await save.click();
    await page.waitForFunction(()=>window.qaPayment?.target_account_id==="account"&&qaPayment.target_student_id==="learner"&&qaPayment.amount_value===240);
    await page.click("#accountNav-statements");
    await page.locator("#classStatementRows").getByText("Example learner").first().waitFor();
    await page.click('[data-finance-tab=invoices]');
    await page.locator("#financeInvoiceClass").waitFor();
    assert.equal(await page.locator("#financeInvoiceClass option").count(),3);
  }
  await page.evaluate(async()=>{window.qaUnpaid=true;Object.assign(qaCaps,{financial_hold:true,fee_collect:true,fee_config:true});await EdusentiaShell.navigate("dashboard")});
  await page.locator("#accountNav-settings").waitFor({state:"attached"});
  await page.locator("#accountantDashSettings").waitFor();
  await capture("permitted-dashboard");
  await viewDue();
  await page.locator("#acQuick").getByText("Unpaid",{exact:true}).waitFor();
  const printed=page.waitForEvent("popup");
  await page.click("#acQuickPrint");
  const printPage=await printed;
  assert.match(await printPage.locator("body").innerText(),/QA-01/);
  assert.match(await printPage.locator("body").innerText(),/GHS 350.00/);
  await printPage.close();
  await page.evaluate(()=>window.qaContacts=true);
  await page.click("#acQuickRemind");
  await page.locator("#guardianReminderMessage").waitFor();
  await page.click("#financeDialogClose");
  await page.evaluate(()=>window.qaContacts=false);
  for(const mode of ["mismatch","settled","open"]){
    await page.evaluate(mode=>window.qaQuick=mode,mode);
    await viewDue();
    const modal=page.locator("#acQuick");
    assert(await modal.evaluate(d=>d.scrollWidth<=d.clientWidth+1));
    if(mode==="open")await page.screenshot({path:"school-screens/office-statement-"+width+".png"});
    await page.click("#acQuickPay");
    const payment=page.locator("#financePaymentForm");
    if(mode!=="open"){
      await payment.getByText(/account has changed/).waitFor();
      assert(await payment.locator("[type=submit]").isDisabled());
      await page.click("#paymentCancel");
      continue;
    }
    await payment.locator("[type=submit]:enabled").waitFor();
    assert.equal(await payment.locator("[name=student_id]").inputValue(),"learner");
    assert.equal(await payment.locator("select:disabled").count(),4);
    await payment.locator("[name=amount]").fill("20");
    await payment.locator("[type=submit]").click();
    await page.waitForFunction(()=>window.qaPayment?.amount_value===20&&qaPayment.target_account_id==="quick"&&qaPayment.target_student_id==="learner");
    await page.locator("#financeDialog[open]").waitFor({state:"hidden"});
    await page.locator("#accountantDashSettings").waitFor();
  }
  await page.evaluate(()=>{window.qaQuick=null;window.qaUnpaid=false});

  await page.locator("#accountantDashAddPayment").click();
  await page.locator("#financePaymentForm").waitFor();
  await page.click("#paymentCancel");
  await page.locator("#accountNav-overview").evaluate(b=>b.click());
  await page.locator("#financeTabBody[data-section=overview] .ac-pages").waitFor();
  await capture("overview");
  const find=page.locator(".ac-search-input");
  await find.fill("not-a-receipt");
  await page.locator(".ac-empty").getByText("No matching records").waitFor();
  await find.fill("QA-234");
  await page.locator("#financeTabBody").getByText("QA-234",{exact:false}).first().waitFor();
  assert.equal(await page.locator("#financeTabBody .ac-kpi").count(),4);
  await page.locator("#accountNav-payments").evaluate(b=>b.click());
  await page.locator("#paymentAdd").waitFor();
  await capture("permitted-payments");
  for(const tab of ["statements","settings","holds"]){
    await page.evaluate(tab=>document.getElementById("accountNav-"+tab).click(),tab);
    await page.locator("#financeTabBody[data-section="+tab+"] .ac-pages").waitFor();
    await capture(tab);
    if(tab==="settings"){
      await page.click("#feeScheduleAdd");
      await page.locator("#feeScheduleForm").waitFor();
      await page.screenshot({path:"school-screens/office-sheet-"+width+".png"});
      await page.click("#feeScheduleCancel");
      await page.evaluate(()=>{window.qaSchedules=[window.sampleRange];document.getElementById("accountNav-settings").click()});
      const amount=page.locator('#financeTabBody [data-field="Per learner"]');
      await amount.waitFor();
      assert.deepEqual(await amount.evaluate(el=>{const s=getComputedStyle(el);return [s.color,s.fontWeight]}),["rgb(22, 94, 220)","700"]);
      await capture("per-learner");
      const actions=page.locator("#financeTabBody .ac-manage>button");
      const menu=page.locator(".ac-menu:popover-open");
      await actions.click();
      await menu.getByText("Edit",{exact:true}).click();
      const term=page.locator("#feeScheduleForm [name=term_id]");
      assert(await term.isEnabled());
      await term.selectOption("second");
      await page.screenshot({path:"school-screens/fee-edit-"+width+".png"});
      assert(await page.locator("#feeScheduleForm button[type=submit]").isDisabled());
      await page.locator("#feeMoveReview input").check();
      await page.click("#feeScheduleForm button[type=submit]");
      await page.waitForFunction(()=>window.qaFee?.operation==="move"&&qaFee.original_term_id==="term"&&qaFee.term_id==="second"&&!qaFee.active);
      await page.locator("#financeTabBody .ac-register").getByText("Term 2",{exact:true}).waitFor();
      await actions.click();
      await menu.getByText("Delete",{exact:true}).click();
      await page.click("#feeDeleteCancel");
      assert.equal(await page.evaluate(()=>qaFee.operation),"move");
      await actions.click();
      await menu.getByText("Delete",{exact:true}).click();
      await page.screenshot({path:"school-screens/fee-delete-"+width+".png"});
      await page.click("#feeDeleteForm button[type=submit]");
      await page.locator("#financeTabBody").getByText("No term fees configured").waitFor();
      assert.equal(await page.evaluate(()=>qaFee.original_term_id),"second");
    }
  }
  await page.locator(".accountant-parent-followup-nav-item").evaluate(b=>b.click());
  await page.locator("#guardianFollowUpRows .ac-pages").waitFor();
  await capture("guardians");
  await page.getByRole("button",{name:"View missing contacts"}).click();
  const missing=page.locator("#acMissing");
  await missing.getByText("Showing 1–6 of 7 students").waitFor();
  assert.equal(await missing.locator("table").count(),width===1440?1:0);
  assert(await page.evaluate(()=>{
    const dialog=document.querySelector("#financeDialog"),frame=dialog.querySelector(".modal-frame"),body=document.querySelector("#financeDialogBody");
    return Math.abs(dialog.clientWidth-frame.offsetWidth)<4&&body.scrollWidth<=body.clientWidth+1;
  }),"missing contacts dialog should fill frame without overflow");
  await page.screenshot({path:"school-screens/missing-contacts-"+width+".png"});
  await missing.getByText("Next",{exact:true}).click();
  await missing.getByText("Showing 7–7 of 7 students").waitFor();
  await missing.locator("input").fill("demo-002");
  await missing.getByText("Showing 1–1 of 1 students").waitFor();
  await missing.getByText("Phone or email",{exact:true}).waitFor();
  await missing.locator("input").fill("No match");
  await missing.getByText("Clear search").click();
  await missing.getByText("Showing 1–6 of 7 students").waitFor();
  await page.click("#financeDialogClose");
  await page.evaluate(()=>{window.qaContacts=true});
  await page.click("#guardianFollowUpRefresh");
  await page.locator("#guardianFollowUpRows").getByText("Test guardian").waitFor();
  assert(await page.locator("#guardianFollowUpNotice").isHidden());
  await capture("contacts");
  await page.locator("#guardianFollowUpRows .ac-manage>button").click();
  await page.locator(".ac-menu:popover-open").getByText("Send reminder").click();
  await page.locator(".guardian-reminder-preview").waitFor();
  await page.keyboard.press("Escape");
  await page.locator('[data-guardian-followup-tab=history]').click();
  await page.locator("#guardianFollowUpHistory .ac-pages").waitFor();
  await page.evaluate(()=>EdusentiaShell.navigate("dashboard"));
  await page.locator("[data-accountant-dashboard-root]").waitFor();
  assert.equal(await page.locator("#studentServicesNav,[data-view=student_services],[data-student-services],.eds-banner-dock").count(),0);
  await page.evaluate(()=>{window.qaCaps={finance_read:false};return EdusentiaShell.navigate("dashboard")});
  await page.locator("#accountantDashboardRetry").waitFor();
  assert.equal(await page.locator("[data-account-tab]").count(),0);
  await page.close();
}
await (await import("./transcript-browser-smoke.mjs")).transcriptSmoke(browser);
}
assert.deepEqual(errors,[]);
}finally{await browser.close();}
