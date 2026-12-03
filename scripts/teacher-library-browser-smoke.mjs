// Real Chromium DOM and A4 PDF rendering smoke tests. Uses synthetic records only.
import assert from "node:assert/strict";
import {chromium} from "playwright";
import fs from "node:fs";

const context={
  actor_id:"00000000-0000-4000-8000-000000000010",
  role:"class_teacher",
  settings:{enabled:true,max_generation_weeks:14},
  ai_enabled:false,
  academic_years:[{id:"year-1",name:"2026/2027",is_active:true,start_date:"2026-09-01",end_date:"2027-08-31"}],
  terms:[{id:"term-1",academic_year_id:"year-1",name:"Term 1",start_date:"2026-09-08",end_date:"2026-12-18",is_active:true}],
  assignments:[{
    class_id:"class-1",class_name:"Basic 3",subject_id:"subject-1",
    subject_name:"Mathematics",teacher_profile_id:"00000000-0000-4000-8000-000000000010",
    teacher_name:"Synthetic Teacher"
  }],
  schemes:[{
    id:"scheme-1",teacher_profile_id:"00000000-0000-4000-8000-000000000010",
    academic_year_id:"year-1",term_id:"term-1",class_id:"class-1",subject_id:"subject-1",
    filename:"Synthetic Scheme.pdf",extraction_status:"confirmed"
  }],
  weeks:[{id:"week-1",scheme_id:"scheme-1",week_number:1,teacher_confirmed:true,
    curriculum:{strand:"Number",topic:"Place Value",objectives:"Identify values",
      activities:"Use numeral cards",assessment:"Oral questions",source_page:1}}],
  plans:[{
    id:"plan-1",scheme_id:"scheme-1",teacher_profile_id:"00000000-0000-4000-8000-000000000010",
    academic_year_id:"year-1",term_id:"term-1",class_id:"class-1",subject_id:"subject-1",
    week_number:1,lesson_date:"2026-09-08",day_of_week:"Tuesday",session_index:1,
    status:"draft",version:1,lesson_content:{
      strand:"Number",topic:"Place Value",objectives:"Recognize digit value",
      activities:"Use digit cards to demonstrate tens and units. ".repeat(95),
      differentiation:"Offer picture and number cards, plus extension questions.",
      assessment:"Ask pupils to match number cards to values."
    }
  }],
  templates:[],resources:[],events:[],plan_deletion_requests:[]
};
async function initPage(browser,role,enabled,viewport={width:1280,height:900}){
  const page=await browser.newPage({viewport});
  await page.setContent('<!doctype html><html><head><meta charset="utf-8">'+
    '<style>body{font-family:Arial;margin:16px;} .panel.pad{padding:12px;margin:8px 0;border:1px solid #ddd;}'+
    '.form-message[hidden]{display:none;} .field{display:block;margin:9px;} .field select,.field input,.field textarea{display:block;max-width:100%;}</style>'+
    '</head><body class="eds-enterprise-ui"><div id="appShell"><main id="content"></main></div>'+
    '<dialog id="modal"><h3 id="modalTitle"></h3><p id="modalSubtitle"></p><div id="modalBody"></div>'+
    '<footer id="modalFooter"></footer></dialog></body></html>');
  await page.evaluate(({role,enabled,context})=>{
    const data=structuredClone(context);data.settings.enabled=enabled;
    window.TEST_ROLE=role;window.TEST_DATA=data;window.TEST_ACTIONS=[];
    window.TEST_DOWNLOAD=null;window.TEST_VIEW=null;
    window.EdusentiaConfirm=async()=>true;
    window.EDS_MASTER_CONFIG={apiBaseUrl:"https://unused-staging-api.invalid"};
    const escape=v=>String(v??"").replace(/&/g,"&amp;").replace(/</g,"&lt;")
      .replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");
    window.EdusentiaParity={
      registerView:view=>window.TEST_VIEW=view,
      api:()=>({request:async(path,options)=>{
        if(path==="/api/teaching-library/context")return {ok:true,result:data};
        window.TEST_ACTIONS.push({path,options});
        if(path.endsWith("/ai/draft"))return {result:{draft:{activities:"Compare numeral cards: "+options.body.focus,assessment:"Explain the value of each digit."}}};
        if(path.endsWith("/action/schedule_update")){
          const p=data.plans.find(x=>x.id===options.body.id);
          if(p){p.lesson_content.daily_sessions=options.body.daily_sessions;
            p.lesson_date=options.body.daily_sessions[0].lesson_date;p.version++;}
          return {ok:true,result:{updated:true}};
        }
        if(path.endsWith("/action/plan_delete")){
          data.plans=data.plans.filter(x=>x.id!==options.body.id);
          return {ok:true,result:{deleted:true}};
        }
        if(path.endsWith("/action/plan_removal_request")){
          const request={id:"request-1",requester_profile_id:data.actor_id,
            plan_ids:options.body.plans.map(x=>x.id),week_number:1,
            scope:options.body.scope,status:"pending",reason:options.body.reason};
          data.plan_deletion_requests.push(request);
          return {ok:true,result:{id:request.id,status:"pending",count:request.plan_ids.length}};
        }
        if(path.endsWith("/action/plans_delete_group")){
          const ids=new Set(options.body.plans.map(x=>x.id));
          data.plans=data.plans.filter(p=>!ids.has(p.id));
          return {ok:true,result:{deleted:true,count:ids.size}};
        }
        if(path.endsWith("/action/plan_removal_resolve")){
          const req=data.plan_deletion_requests.find(x=>x.id===options.body.id);
          if(!req)return {ok:true,result:{status:"invalid"}};
          if(options.body.decision==="approve"){
            const ids=new Set(req.plan_ids);
            data.plans=data.plans.filter(p=>!ids.has(p.id));
            req.status="completed";
            return {ok:true,result:{status:"completed",deleted:true,count:ids.size}};
          }
          req.status="rejected";
          return {ok:true,result:{status:"rejected"}};
        }
        if(path.endsWith("/delete/scheme")){
          if(data.plans.some(x=>x.scheme_id===options.body.id))
            return {ok:false,error:{message:"Scheme still has linked plans"}};
          data.schemes=data.schemes.filter(x=>x.id!==options.body.id);
          data.weeks=data.weeks.filter(x=>x.scheme_id!==options.body.id);
          return {ok:true,result:{deleted:true}};
        }
        return {ok:true,result:{}};
      }}),
      role:()=>window.TEST_ROLE,
      esc:escape,
      loading:message=>'<p>'+escape(message)+'</p>',
      empty:message=>'<p>'+escape(message)+'</p>',
      pageError:error=>'<p>'+escape(String(error))+'</p>',
      byId:id=>document.getElementById(id),
      friendly:error=>String(error?.message||error),
      safeName:v=>String(v||"file").replace(/[^a-z0-9._-]+/gi,"_"),
      certified:async()=>({entries:[]}),
      downloadBlob:async(name,blob)=>{
        const data=new Uint8Array(await blob.arrayBuffer());
        window.TEST_DOWNLOAD={name,type:blob.type,size:blob.size,
          bytes:Array.from(data.slice(0,20)),
          pdfStart:new TextDecoder().decode(data.slice(0,8)),
          pageCount:(new TextDecoder("latin1").decode(data).match(/\/Type \/Page \/Parent/g)||[]).length,
          a4:new TextDecoder("latin1").decode(data).includes("/MediaBox [0 0 595.28 841.89]"),
          xref:new TextDecoder("latin1").decode(data).includes("startxref")};
      }
    };
  },{role,enabled,context});
  await page.addStyleTag({path:"frontend/teacher-planning-library.css"});
  await page.addStyleTag({path:"frontend/enterprise-design-system.css"});
  await page.addStyleTag({path:"frontend/enterprise-academic-roles-v3.css"});
  await page.addScriptTag({path:"frontend/teacher-planning-pdf.js"});
  await page.addScriptTag({path:"frontend/teacher-planning-library.js"});
  await page.evaluate(()=>window.TEST_VIEW.render());
  return page;
}

const browser=await chromium.launch({headless:true});
try{
  const locked=await initPage(browser,"class_teacher",false);
  assert.equal(await locked.getByRole("heading",{name:"Teacher Library is awaiting school approval"}).count(),1);
  assert.equal(await locked.locator("#teacherLibraryUpload").count(),0);
  await locked.close();

  const teacher=await initPage(browser,"class_teacher",true,{width:390,height:844});
  assert.equal(await teacher.locator('[data-library-tab="overview"]').count(),1);
  // Actual Teacher Library keyboard navigation, not a simulated tab widget.
  await teacher.locator('[data-library-tab="overview"]').focus();
  await teacher.keyboard.press("ArrowRight");
  await teacher.locator('[data-library-tab="schemes"][aria-selected="true"]').waitFor();
  assert.equal(await teacher.locator('[data-library-tab="schemes"]').evaluate(n=>document.activeElement===n),true,
    "ArrowRight must move keyboard focus to the newly rendered section");
  await teacher.keyboard.press("End");
  await teacher.locator('[data-library-tab="reports"][aria-selected="true"]').waitFor();
  assert.equal(await teacher.locator('[data-library-tab="reports"]').evaluate(n=>document.activeElement===n),true);
  await teacher.keyboard.press("Home");
  await teacher.locator('[data-library-tab="overview"][aria-selected="true"]').waitFor();
  assert.equal(await teacher.locator('[data-library-tab="overview"]').evaluate(n=>n.tabIndex),0,
    "Only the selected tab should be in ordinary keyboard order");
  assert.equal(await teacher.locator('[data-library-tab="reports"]').evaluate(n=>n.tabIndex),-1);
  await teacher.locator('[data-library-tab="schemes"]').click();
  assert.equal(await teacher.locator("#teacherLibraryUpload").isVisible(),true);
  await teacher.locator('[data-library-tab="weekly"]').click();
  assert.equal(await teacher.locator("#teacherLibraryPlanStatus").isVisible(),true);
  assert.equal(await teacher.locator('[data-lesson-pdf="plan-1"]:visible').count(),1);
  await teacher.locator('[data-lesson-pdf="plan-1"]:visible').click();
  await teacher.waitForFunction(()=>Boolean(window.TEST_DOWNLOAD),{timeout:20000});
  const pdf=await teacher.evaluate(()=>window.TEST_DOWNLOAD);
  assert.equal(pdf.type,"application/pdf");
  assert.equal(pdf.pdfStart.startsWith("%PDF-"),true);
  assert.ok(pdf.size>10000,"PDF should contain actual rendered JPEG page content");
  assert.ok(pdf.pageCount>=1,"At least one PDF page must be rendered");
  assert.equal(pdf.a4,true,"All pages use A4 media size");
  assert.equal(pdf.xref,true,"Document contains a PDF cross-reference table");

  // Verify actual canvas drawing geometry against the NIS Phase 2 example.
  // A text block must never continue into the next horizontal note row.
  const phaseGeometry=await teacher.evaluate(async()=>{
    const proto=CanvasRenderingContext2D.prototype;
    const original={moveTo:proto.moveTo,lineTo:proto.lineTo,stroke:proto.stroke,fillText:proto.fillText};
    const cuts=[],ink=[];
    proto.moveTo=function(x,y){this.__lessonFrom={x,y};return original.moveTo.apply(this,arguments);};
    proto.lineTo=function(x,y){this.__lessonTo={x,y};return original.lineTo.apply(this,arguments);};
    proto.stroke=function(){
      const a=this.__lessonFrom,b=this.__lessonTo;
      if(a?.x===70&&b?.x===1170&&a.y===b.y&&a.y>1008&&a.y<1660)cuts.push(a.y);
      return original.stroke.apply(this,arguments);
    };
    proto.fillText=function(value,x,y){
      if(y>=1008&&y<1660&&x>=160&&x<1170){
        ink.push({text:String(value),x,y,width:this.measureText(String(value)).width,
          size:Number(this.font.match(/([0-9]+)px/)?.[1]||18)});
      }
      return original.fillText.apply(this,arguments);
    };
    try{
      const result=await window.EdusentiaTeachingPDF.build({
        schoolName:"Nipe International School",teacherName:"Teacher",
        className:"Basic 3",subjectName:"Computing (ICT)",yearName:"2026/2027",termName:"Term 1",
        plan:{lesson_date:"2026-09-14",day_of_week:"Monday",week_number:1,session_index:1,
          lesson_content:{
            strand:"Introduction to computing",
            sub_strand:"Generation of computers and parts of a computer and other gadgets",
            phase1_starter:"Ask learners what they already know about computer parts and gadgets. Introduce a familiar example and invite learners to explain what they notice.",
            phase2_main:"Invite learners to share where they have seen computers. Display parts and let pairs label them. Discuss familiar gadgets and guide small groups to sort pictures by purpose. Invite learners to explain their choices and correct misconceptions. Assessment: Use a picture-based identification task and ask each learner to describe one computer part and one other gadget. Check explanations, not memorized labels alone. Inclusion: Adapt grouping, scaffolding and practice to learners' needs.",
            phase3_plenary:"Invite learners to summarise the computer parts and other gadgets in their own words. Check understanding through one short response and identify areas to revisit."
          }}
      });
      const text=new TextDecoder("latin1").decode(await result.arrayBuffer());
      return {cuts,ink,pages:(text.match(/\/Type \/Page \/Parent/g)||[]).length};
    }finally{
      Object.assign(proto,original);
    }
  });
  assert.equal(phaseGeometry.pages,1,"NIS classroom Phase 2 should fit on one PDF sheet");
  assert.equal(phaseGeometry.cuts.length,4,"Keep four dividers and five writing rows");
  const firstRule=Math.min(...phaseGeometry.cuts);
  assert.ok(firstRule>1008+138,"Phase 2 should resize the first writing row");
  assert.ok(phaseGeometry.ink.length>10,"All phase text should render in Chromium");
  for(const entry of phaseGeometry.ink){
    const right=entry.x<436?436:entry.x<892?892:1170;
    assert.ok(entry.y>=1018&&entry.y+entry.size<=firstRule-10,
      "Text must clear the first horizontal divider: "+entry.text);
    assert.ok(entry.x+entry.width<=right-8,
      "Text must remain inside its vertical teaching phase: "+entry.text);
  }

  // Older records remain individually approvable but are presented under
  // one expandable weekly summary rather than two top-level draft rows.
  await teacher.evaluate(async()=>{
    const p=window.TEST_DATA.plans[0];
    window.TEST_DATA.plans.push({...structuredClone(p),id:"plan-2",
      lesson_date:"2026-09-09",day_of_week:"Wednesday",session_index:1});
    await window.TEST_VIEW.render();
  });
  await teacher.locator('[data-library-tab="weekly"]').click();
  assert.equal(await teacher.locator('[data-lesson-pdf="plan-1"]:visible').count(),1,
    "Legacy daily plans must show only one weekly PDF summary");
  const legacySummary=teacher.locator('details summary:has-text("preserved daily records"):visible');
  assert.equal(await legacySummary.count(),1,
    "Only the active weekly tab should show the legacy records summary");
  await legacySummary.click();
  assert.equal(await teacher.locator('details[open] [data-lesson-edit]:visible').count(),2,
    "Both historical approval/edit actions remain accessible when expanded");
  await teacher.locator('[data-library-tab="resources"]').click();
  assert.equal(await teacher.locator("#teacherResourceUpload").isVisible(),true);
  await teacher.locator('[data-library-tab="reports"]').click();
  assert.equal(await teacher.locator("#teacherLibraryExportCSV").isVisible(),true);
  const horizontalOverflow=await teacher.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth);
  assert.ok(horizontalOverflow<80,"Mobile workspace must not produce significant horizontal overflow");
  // Exercise the complete weekly review with synthetic AI responses.
  // Existing per-session historical records cannot be overwritten or silently
  // combined. A fresh synthetic week demonstrates a single weekly draft.
  await teacher.evaluate(async()=>{
    window.TEST_DATA.plans=[];window.TEST_DATA.ai_enabled=true;
    await window.TEST_VIEW.render();
  });
  await teacher.locator('[data-library-tab="generator"]').click();
  assert.equal(await teacher.locator("#teacherLibraryGenerate").isVisible(),true,
    "Generator must remain visible with the additional Ghana curriculum panel");
  assert.equal(await teacher.locator("#teacherLibraryWeekAI").isVisible(),true,
    "Enabled AI planning must be reachable on the Generator tab");
  assert.equal(await teacher.locator("#teacherLibraryGhanaCurriculum").isVisible(),true,
    "Ghana curriculum reference should appear beside the generator");
  await teacher.locator("#teacherLibraryWeekAI").click();
  await teacher.locator("#weekPrepare").click();
  await teacher.waitForFunction(()=>!document.getElementById("weekSave").disabled);
  assert.equal(await teacher.locator("#weekDrafts details").count(),2);
  assert.equal(await teacher.evaluate(()=>window.TEST_ACTIONS.some(a=>a.path.endsWith("/plans_batch"))),false);
  await teacher.locator('#weekDrafts textarea[data-session-field="phase2_main"]').first()
    .fill("Explain 42 with four tens and two units.");
  await teacher.locator("#weekSave").click();
  const batch=await teacher.evaluate(()=>window.TEST_ACTIONS.find(a=>a.path.endsWith("/plans_batch")).options.body.plans);
  assert.equal(batch.length,1,"One class, subject and week means one stored draft");
  assert.ok(batch[0].create_only&&batch[0].scheme_id==="scheme-1");
  assert.equal(batch[0].lesson_content.daily_sessions.length,2);
  assert.equal(batch[0].lesson_content.daily_sessions[0].phase2_main,
    "Explain 42 with four tens and two units.");
  assert.notEqual(batch[0].lesson_content.daily_sessions[0].phase2_main,
    batch[0].lesson_content.daily_sessions[1].phase2_main,
    "Each day should have distinct, editable main activities");
  // Validate synthetic reschedule then permanent deletion through the UI.
  await teacher.evaluate(async weekly=>{
    window.TEST_DATA.plans=[{
      id:"weekly-new",scheme_id:"scheme-1",teacher_profile_id:window.TEST_DATA.actor_id,
      academic_year_id:"year-1",term_id:"term-1",class_id:"class-1",
      subject_id:"subject-1",week_number:1,lesson_date:weekly.lesson_date,
      day_of_week:weekly.day_of_week,session_index:1,status:"draft",version:1,
      lesson_content:structuredClone(weekly.lesson_content)
    }];
    await window.TEST_VIEW.render();
  },batch[0]);
  await teacher.locator('[data-library-tab="weekly"]').click();
  assert.equal(await teacher.locator('[data-lesson-reschedule="weekly-new"]:visible').count(),1);
  await teacher.locator('[data-lesson-reschedule="weekly-new"]:visible').click();
  const newSchedule=await teacher.evaluate(()=>{
    const first=window.TEST_DATA.plans[0].lesson_content.daily_sessions[0].day_of_week;
    const second=first==="Friday"?"Wednesday":"Friday";
    document.querySelectorAll('[data-new-teaching-day]').forEach(x=>{
      x.checked=x.dataset.newTeachingDay===first||x.dataset.newTeachingDay===second;
    });
    return {first,second};
  });
  await teacher.locator("#teacherLibrarySaveSchedule").click();
  const scheduleAction=await teacher.evaluate(()=>
    window.TEST_ACTIONS.findLast(x=>x.path.endsWith("/action/schedule_update")));
  assert.ok(scheduleAction,"Teacher must use guarded schedule RPC");
  assert.equal(scheduleAction.options.body.daily_sessions.length,2);
  assert.ok(scheduleAction.options.body.daily_sessions.some(x=>x.day_of_week===newSchedule.second));
  await teacher.locator('[data-library-tab="weekly"]').click();
  assert.equal(await teacher.locator('[data-lesson-delete="weekly-new"]:visible').count(),1);
  await teacher.locator('[data-lesson-delete="weekly-new"]:visible').click();
  assert.equal(await teacher.evaluate(()=>window.TEST_DATA.plans.length),0);
  assert.equal(await teacher.evaluate(()=>window.TEST_ACTIONS.some(x=>x.path.endsWith("/action/plan_delete"))),true);
  await teacher.locator('[data-library-tab="schemes"]').click();
  assert.equal(await teacher.locator('[data-scheme-delete="scheme-1"]:visible').count(),1);
  await teacher.locator('[data-scheme-delete="scheme-1"]:visible').click();
  assert.equal(await teacher.evaluate(()=>window.TEST_DATA.schemes.length),0);
  assert.equal(await teacher.evaluate(()=>window.TEST_ACTIONS.some(x=>x.path.endsWith("/delete/scheme"))),true);
  // Verify historical group deletion and teacher approved-plan request
  // are distinct, human-confirmed flows. No live records are used.
  await teacher.evaluate(async sample=>{
    const d=window.TEST_DATA;
    d.plan_deletion_requests=[];
    d.plans=[
      {...structuredClone(sample),id:"old-tue",version:1,status:"draft"},
      {...structuredClone(sample),id:"old-wed",version:1,status:"draft",
        lesson_date:"2026-09-09",day_of_week:"Wednesday"}
    ];
    await window.TEST_VIEW.render();
  },context.plans[0]);
  await teacher.locator('[data-library-tab="weekly"]').click();
  assert.equal(await teacher.locator('[data-lesson-group-delete="old-tue"]:visible').count(),1,
    "Historical weekly group must offer one permanent deletion control");
  await teacher.locator('[data-lesson-group-delete="old-tue"]:visible').click();
  assert.equal(await teacher.evaluate(()=>window.TEST_DATA.plans.length),0,
    "Group deletion must remove both synthetic daily records");
  const deletedGroup=await teacher.evaluate(()=>
    window.TEST_ACTIONS.findLast(x=>x.path.endsWith("/action/plans_delete_group")));
  assert.equal(deletedGroup.options.body.plans.length,2,
    "Group deletion must submit all expected versions in one RPC");
  await teacher.evaluate(async sample=>{
    window.TEST_DATA.plans=[{...structuredClone(sample),id:"approved-one",version:3,status:"approved"}];
    await window.TEST_VIEW.render();
  },context.plans[0]);
  await teacher.locator('[data-library-tab="weekly"]').click();
  assert.equal(await teacher.locator('[data-lesson-delete="approved-one"]:visible').count(),0,
    "A class teacher cannot directly delete an approved lesson");
  await teacher.locator('[data-lesson-removal-request="approved-one"]:visible').click();
  await teacher.locator("#teacherLibraryRemovalReason").fill("Duplicate approved lesson from earlier timetable");
  await teacher.locator("#teacherLibraryRemovalSend").click();
  const pendingDeletion=await teacher.evaluate(()=>
    ({pending:window.TEST_DATA.plan_deletion_requests[0],
      saved:window.TEST_DATA.plans.map(x=>x.id)}));
  assert.equal(pendingDeletion.pending.status,"pending");
  assert.deepEqual(pendingDeletion.saved,["approved-one"],
    "Submitting a teacher request must not delete approved content");
  await teacher.close();

  const principal=await initPage(browser,"principal",false);
  assert.equal(await principal.locator("#teacherLibrarySettingsSave").count(),1);
  await principal.locator('[data-library-tab="settings"]').click();
  assert.equal(await principal.locator("#teacherLibraryAiEnabled").isVisible(),true);
  assert.equal(await principal.locator("#teacherLibraryUpload").count(),0);
  const fieldMapResult=await principal.evaluate(async()=>{
    const source=document.createElement("canvas");source.width=300;source.height=500;
    const ctx=source.getContext("2d");ctx.fillStyle="white";ctx.fillRect(0,0,300,500);
    ctx.strokeRect(25,80,250,45);
    const image=await new Promise(resolve=>source.toBlob(resolve,"image/png"));
    const modal=document.getElementById("modal");
    const result=window.EdusentiaTeachingPDF.mapTemplate(image,(_,body,footer)=>{
      document.getElementById("modalBody").innerHTML=body;document.getElementById("modalFooter").innerHTML=footer;
      modal.showModal();
    },()=>modal.close());
    while(!document.getElementById("mapCanvas"))await new Promise(resolve=>requestAnimationFrame(resolve));
    const canvas=document.getElementById("mapCanvas"),rect=canvas.getBoundingClientRect();
    document.getElementById("mapField").value="topic";
    // Supply the coordinates directly so this smoke also works on touch-only CI devices.
    canvas.setPointerCapture=()=>{};
    canvas.onpointerdown({pointerId:1,clientX:rect.left+rect.width*.1,clientY:rect.top+rect.height*.2});
    canvas.onpointerup({clientX:rect.left+rect.width*.9,clientY:rect.top+rect.height*.3});
    document.getElementById("mapSave").click();
    const boxes=await result;
    const pdf=await window.EdusentiaTeachingPDF.build({plan:window.TEST_DATA.plans[0],templateBlob:image,fieldBoxes:boxes});
    const bytes=await pdf.text();
    return {box:boxes.topic,pages:(bytes.match(/\/Type \/Page \/Parent/g)||[]).length};
  });
  assert.deepEqual(fieldMapResult.box,[100,200,800,100]);
  assert.ok(fieldMapResult.pages>=2,"Mapped form and complete lesson details are both exported");
  await principal.evaluate(async({sample,pending})=>{
    window.TEST_DATA.plans=[{...structuredClone(sample),id:"approved-one",version:3,status:"approved"}];
    window.TEST_DATA.plan_deletion_requests=[pending];
    await window.TEST_VIEW.render();
  },{sample:context.plans[0],pending:{
    id:"request-1",requester_profile_id:context.actor_id,plan_ids:["approved-one"],
    week_number:1,scope:"single",status:"pending",
    reason:"Duplicate approved lesson from earlier timetable"
  }});
  await principal.locator('[data-library-tab="review"]').click();
  assert.equal(await principal.locator('[data-lesson-removal-approve="request-1"]:visible').count(),1,
    "Principal review must display approved-plan deletion requests");
  await principal.locator('[data-lesson-removal-approve="request-1"]:visible').click();
  const approvedDeletion=await principal.evaluate(()=>({
    count:window.TEST_DATA.plans.length,
    result:window.TEST_DATA.plan_deletion_requests[0].status
  }));
  assert.equal(approvedDeletion.count,0);
  assert.equal(approvedDeletion.result,"completed");
  await principal.close();

  // Pilot acceptance matrix: only synthetic school records; no live Worker calls.
  // Verify mobile / tablet layouts and strict role-specific navigation on Chromium.
  const viewports=[
    {width:320,height:720},{width:360,height:780},{width:390,height:844},
    {width:768,height:1024},{width:1280,height:900}
  ];
  for(const viewport of viewports){
    const page=await initPage(browser,"subject_teacher",true,viewport);
    assert.equal(await page.locator('[data-library-tab="overview"]').count(),1);
    assert.equal(await page.locator('[data-library-tab="schemes"]').count(),1);
    assert.equal(await page.locator('[data-library-tab="generator"]').count(),1);
    assert.equal(await page.locator('[data-library-tab="settings"]').count(),0,
      "Teachers must not see leadership settings");
    assert.equal(await page.locator("#teacherLibrarySettingsSave").count(),0);
    await page.locator('[data-library-tab="schemes"]').click();
    assert.equal(await page.locator("#teacherLibraryUpload").isVisible(),true,
      "Authorized teacher scheme upload must remain accessible");
    const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth);
    assert.ok(overflow<80,"Teacher workspace horizontal overflow at "+viewport.width+"px: "+overflow);
    assert.equal(await page.evaluate(()=>window.TEST_ACTIONS.length),0,
      "Read-only navigation acceptance must not mutate data");
    await page.close();
  }
  for(const role of ["principal","system_admin"]){
    const page=await initPage(browser,role,false,{width:390,height:844});
    assert.equal(await page.locator('[data-library-tab="review"]').count(),1);
    assert.equal(await page.locator('[data-library-tab="settings"]').count(),1);
    assert.equal(await page.locator('[data-library-tab="generator"]').count(),0,
      "Leadership must not receive teacher lesson-generator controls");
    await page.locator('[data-library-tab="settings"]').click();
    assert.equal(await page.locator("#teacherLibrarySettingsSave").isVisible(),true);
    assert.equal(await page.locator("#teacherLibraryUpload").count(),0);
    assert.equal(await page.evaluate(()=>window.TEST_ACTIONS.length),0);
    await page.close();
  }
  const registered=await initPage(browser,"class_teacher",true);
  const roleAllowlist=await registered.evaluate(()=>window.TEST_VIEW.roles);
  assert.deepEqual(roleAllowlist,["system_admin","principal","class_teacher","subject_teacher"]);
  for(const outsider of ["accounts_office","parent_guardian","student","school_admin"]){
    assert.equal(roleAllowlist.includes(outsider),false,
      "Unapproved role must not receive Teacher Library navigation: "+outsider);
  }
  await registered.close();

  process.stdout.write("Chromium Teacher Library smoke PASS: leadership gate, mobile tabs, A4 PDF, resources and principal settings\n");
}finally{
  await browser.close();
}
