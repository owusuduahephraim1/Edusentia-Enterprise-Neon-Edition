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
  templates:[],resources:[],events:[]
};
async function initPage(browser,role,enabled,viewport={width:1280,height:900}){
  const page=await browser.newPage({viewport});
  await page.setContent('<!doctype html><html><head><meta charset="utf-8">'+
    '<style>body{font-family:Arial;margin:16px;} .panel.pad{padding:12px;margin:8px 0;border:1px solid #ddd;}'+
    '.form-message[hidden]{display:none;} .field{display:block;margin:9px;} .field select,.field input,.field textarea{display:block;max-width:100%;}</style>'+
    '</head><body><main id="content"></main>'+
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

  const weekGeometry=await teacher.evaluate(async()=>{
    const proto=CanvasRenderingContext2D.prototype;
    const originals={moveTo:proto.moveTo,lineTo:proto.lineTo,
      stroke:proto.stroke,fillText:proto.fillText};
    const cuts=[],items=[];
    proto.moveTo=function(x,y){this.__weekFrom={x,y};return originals.moveTo.apply(this,arguments);};
    proto.lineTo=function(x,y){this.__weekTo={x,y};return originals.lineTo.apply(this,arguments);};
    proto.stroke=function(){
      if(this.__weekFrom?.x===70&&this.__weekTo?.x===1170&&
         this.__weekFrom.y===this.__weekTo.y&&this.__weekFrom.y>1008&&this.__weekFrom.y<1660)
        cuts.push(this.__weekFrom.y);
      return originals.stroke.apply(this,arguments);
    };
    proto.fillText=function(value,x,y){
      if(y>1008&&y<1660&&x>=70&&x<1170)
        items.push({text:String(value),x,y,font:this.font});
      return originals.fillText.apply(this,arguments);
    };
    try{
      const days=[
        {day_of_week:"Tuesday",lesson_date:"2026-09-08",
          periods:[{period_start:"08:00",period_end:"08:45"}],
          phase1_starter:"Recall familiar computing devices.",
          phase2_main:"Show computer parts and explain their functions. Assessment: Match the components.",
          phase3_plenary:"Summarise the key computer components."},
        {day_of_week:"Wednesday",lesson_date:"2026-09-09",
          periods:[{period_start:"09:00",period_end:"09:45"}],
          phase1_starter:"Recall Tuesday's component lesson.",
          phase2_main:"Practise identifying components in pairs. Assessment: Label the diagram.",
          phase3_plenary:"Reflect on how computer components work together."}
      ];
      const pdf=await window.EdusentiaTeachingPDF.build({
        schoolName:"Nipe International School",className:"Basic 3",
        subjectName:"Computing (ICT)",yearName:"2026/2027",termName:"Term 1",
        plan:{week_number:1,lesson_date:"2026-09-08",day_of_week:"Tuesday",
          lesson_content:{topic:"Computer parts",strand:"Introduction to computing",
            weekly_days:days}}
      });
      const raw=new TextDecoder("latin1").decode(await pdf.arrayBuffer());
      return {cuts,items,pages:(raw.match(/\/Type \/Page \/Parent/g)||[]).length};
    }finally{Object.assign(proto,originals);}
  });
  assert.equal(weekGeometry.pages,1,"Two ordinary teaching days should share one PDF page");
  assert.equal(weekGeometry.cuts.length,4,"The weekly form retains its four ruled dividers");
  const rules=weekGeometry.cuts.sort((a,b)=>a-b);
  const rows=weekGeometry.items;
  const tue=rows.find(x=>x.text==="Tuesday"),wed=rows.find(x=>x.text==="Wednesday");
  assert.ok(tue&&wed&&tue.y<rules[0]&&wed.y>rules[0]&&wed.y<rules[1],
    "Wednesday must appear in the next ruled row, not inside Tuesday's row");
  for(const date of ["08/09/2026","09/09/2026"])
    assert.ok(rows.some(item=>item.text===date),"Selected teaching date missing: "+date);
  for(const item of rows.filter(i=>i.x>=200)){
    const limit=item.y<rules[0]?rules[0]:item.y<rules[1]?rules[1]:null;
    if(limit){
      const size=Number(item.font.match(/(\d+)px/)?.[1]||18);
      assert.ok(item.y+size<limit,"Teaching text crosses a ruled line: "+item.text);
    }
  }
  await teacher.locator('[data-library-tab="resources"]').click();
  assert.equal(await teacher.locator("#teacherResourceUpload").isVisible(),true);
  await teacher.locator('[data-library-tab="reports"]').click();
  assert.equal(await teacher.locator("#teacherLibraryExportCSV").isVisible(),true);
  const horizontalOverflow=await teacher.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth);
  assert.ok(horizontalOverflow<80,"Mobile workspace must not produce significant horizontal overflow");
  // Exercise the complete weekly review with synthetic AI responses.
  await teacher.evaluate(async()=>{window.TEST_DATA.ai_enabled=true;await window.TEST_VIEW.render();});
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
  await teacher.locator('#weekDrafts textarea[data-plan-field="assessment"]').first().fill("Explain 42 with four tens and two units.");
  await teacher.locator("#weekSave").click();
  const batch=await teacher.evaluate(()=>window.TEST_ACTIONS.find(a=>a.path.endsWith("/plans_batch")).options.body.plans);
  assert.equal(batch.length,1,"One draft should cover all selected teaching days");
  assert.ok(batch.every(p=>p.create_only&&p.scheme_id==="scheme-1"));
  assert.equal(batch[0].lesson_content.weekly_days.length,2,
    "Tuesday and Wednesday must belong to one weekly lesson document");
  assert.notEqual(batch[0].lesson_content.weekly_days[0].phase2_main,
    batch[0].lesson_content.weekly_days[1].phase2_main,
    "Each day must have its own progressive learning phase");
  assert.equal(batch[0].lesson_content.assessment,"Explain 42 with four tens and two units.");
  assert.notEqual(batch[0].lesson_content.weekly_days[0].phase1_starter,
    batch[0].lesson_content.weekly_days[1].phase1_starter);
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
