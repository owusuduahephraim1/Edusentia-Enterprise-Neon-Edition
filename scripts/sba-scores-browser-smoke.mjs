// Real Chromium SBA interface smoke, using synthetic data only.
// No remote URLs, production sessions, school databases or credentials.
import assert from "node:assert/strict";
import {chromium} from "playwright";

const ids={
  year:"00000000-0000-4000-8000-000000000070",
  term:"00000000-0000-4000-8000-000000000080",
  clazz:"00000000-0000-4000-8000-000000000050",
  subject:"00000000-0000-4000-8000-000000000060",
  alternateClass:"00000000-0000-4000-8000-000000000051",
  alternateSubject:"00000000-0000-4000-8000-000000000061",
  alternateSameClassSubject:"00000000-0000-4000-8000-000000000062",
  scheme:"00000000-0000-4000-8000-000000000110"
};
const components=[
  {id:"00000000-0000-4000-8000-000000000111",code:"TEST1",name:"Class Test 1",maximum_score:20,weight:10,required:true},
  {id:"00000000-0000-4000-8000-000000000112",code:"TEST2",name:"Class Test 2",maximum_score:20,weight:10,required:true},
  {id:"00000000-0000-4000-8000-000000000113",code:"GROUP",name:"Group Work",maximum_score:40,weight:20,required:true},
  {id:"00000000-0000-4000-8000-000000000114",code:"PROJECT",name:"Project Work",maximum_score:20,weight:10,required:true},
  {id:"00000000-0000-4000-8000-000000000115",code:"EXAM",name:"End-of-Term Exam",maximum_score:100,weight:50,required:true}
];
const base={
  role:"subject_teacher",
  academic_years:[{id:ids.year,name:"2026/2027",is_active:true}],
  terms:[{id:ids.term,academic_year_id:ids.year,name:"Term 1",is_active:true}],
  assignments:[
    {class_id:ids.clazz,class_name:"QA Basic 3",subject_id:ids.subject,subject_name:"QA Mathematics"},
    {class_id:ids.clazz,class_name:"QA Basic 3",subject_id:ids.alternateSameClassSubject,subject_name:"QA Science"},
    {class_id:ids.alternateClass,class_name:"QA Basic 4",subject_id:ids.alternateSubject,subject_name:"QA Computing"}
  ],
  scopes:[{term_id:ids.term,class_id:ids.clazz,subject_id:ids.subject,scheme_id:ids.scheme}],
  enabled:true,
};
const roster={
  enabled:true,class_id:ids.clazz,term_id:ids.term,subject_id:ids.subject,scheme_id:ids.scheme,
  scheme:{id:ids.scheme,name:"Approved Synthetic 50:50"},components,
  writable:true,submission:null,
  rows:[
    {enrollment_id:"00000000-0000-4000-8000-000000000101",student_name:"QA Learner One",admission_no:"QA-001",report_version:0,report_status:"draft",raw_scores:{},complete:false,grade:"",total_score:null},
    {enrollment_id:"00000000-0000-4000-8000-000000000102",student_name:"QA Learner Two",admission_no:"QA-002",report_version:0,report_status:"draft",raw_scores:{},complete:false,grade:"",total_score:null}
  ]
};
const scriptPath="frontend/sba-scores.js";
const cssPath="frontend/sba-scores.css";
async function makePage(browser,role,enabled,viewport){
  const page=await browser.newPage({viewport});
  const errors=[];page.on("pageerror",err=>errors.push(err.message));
  await page.setContent('<!doctype html><html><head><meta charset="utf-8">'+
    '<style>body{font:14px Arial,sans-serif;margin:12px;background:#f6f9fd}.panel{background:white;border:1px solid #e2e8f0;border-radius:10px}.panel.pad{padding:15px}.field{display:block}.field select,.field textarea{width:100%;box-sizing:border-box}.button{border:1px solid #cbd5e1;border-radius:8px;padding:10px;background:white;cursor:pointer}.button.primary{background:#1557a5;color:white}.button:disabled{opacity:.55}.form-message.hidden{display:none} .sba-filters{margin-top:12px} </style>'+
    '</head><body><main id="content"></main>'+
    '<dialog id="modal"><h3 id="modalTitle"></h3><p id="modalSubtitle"></p>'+
    '<div id="modalBody"></div><footer id="modalFooter"></footer></dialog></body></html>');
  await page.evaluate(({role,enabled,base,roster,ids,components})=>{
    const context=structuredClone(base);context.enabled=enabled;context.role=role;
    if(!enabled)context.scopes=[];
    const scoreRoster=structuredClone(roster);
    window.TEST_ROLE=role;window.TEST_CONTEXT=context;window.TEST_ROSTER=scoreRoster;
    window.TEST_CALLS=[];window.TEST_VIEW=null;
    window.EdusentiaConfirm=async()=>true;
    // about:blank test pages can lack secure-context randomUUID; real Edusentia uses HTTPS.
    if(typeof window.crypto.randomUUID!=="function")
      Object.defineProperty(window.crypto,"randomUUID",{configurable:true,value:()=>ids.year.replace(/0070$/,"0501")});
    window.EdusentiaShell={state:{boot:{sba_entry_enabled:enabled,sba_entry_scopes:context.scopes}}};
    const esc=v=>String(v??"").replaceAll("&","&amp;").replaceAll("<","&lt;")
      .replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;");
    const api={
      request:async(path,options={})=>{
        const payload=options.body||{};
        window.TEST_CALLS.push({path,payload});
        if(path==="/api/sba/context")return {ok:true,result:context};
        if(path.startsWith("/api/sba/preview-scope?"))return {ok:true,result:{
          ...ids,term_id:ids.term,class_id:ids.clazz,subject_id:ids.subject,
          scheme_id:ids.scheme,component_signature:"a".repeat(32),
          scheme_name:"Approved Synthetic 50:50",components, enrolled_learners:2,
          conflicting_results:0,locked_reports:0
        }};
        if(path.startsWith("/api/sba/roster?"))return {ok:true,result:scoreRoster};
        if(path==="/api/sba/school-standardize"){
          const scopes=Array.from({length:31},(_,i)=>({
            class_id:String(ids.clazz)+"-"+i,subject_id:String(ids.subject)+"-"+i,
            class_name:"Basic "+(3+i%6),
            subject_name:i%3===0?"Religious & Moral Education (RME) with extended subject label":
              i%3===1?"Computing (ICT)":"Mathematics",
            status:i===0?"already_standard":i%7===0?"blocked_saved_results":"eligible"
          }));
          if(payload.action==="preview")return {ok:true,result:{
            term_name:"Term 1",academic_year:"2026/2027",scopes,components,
            fingerprint:"a".repeat(32)
          }};
          throw new Error("No score change is permitted in visual-only QA");
        }
        if(path==="/api/sba/configure"){
          context.enabled=Boolean(payload.enabled);
          if(payload.enabled){
            context.scopes=[{term_id:payload.term_id,class_id:payload.class_id,
              subject_id:payload.subject_id,scheme_id:payload.expected_scheme_id}];
          }
          return {ok:true,result:{enabled:context.enabled,scope:context.scopes[0]||null}};
        }
        if(path==="/api/sba/save"){
          const row=scoreRoster.rows.find(x=>x.enrollment_id===payload.enrollment_id);
          if(!row)throw new Error("Unknown synthetic learner");
          for(const item of payload.components)row.raw_scores[item.component_id]=item.raw_score;
          row.report_version+=1;row.report_id="00000000-0000-4000-8000-000000000301";
          const total=components.reduce((sum,c)=>sum+Number(row.raw_scores[c.id]||0)/c.maximum_score*c.weight,0);
          row.total_score=Math.round(total*100)/100;
          row.grade=total>=80?"A":total>=70?"B":"C";
          row.complete=components.every(c=>Object.hasOwn(row.raw_scores,c.id));
          return {ok:true,result:{saved:true,report_id:row.report_id,report_version:row.report_version,
            total_score:row.total_score,grade:row.grade}};
        }
        if(path==="/api/sba/submit"){
          scoreRoster.submission={status:"submitted",version:1};
          return {ok:true,result:{submitted:true,students:2}};
        }
        throw new Error("Unexpected synthetic API "+path);
      }
    };
    window.EdusentiaParity={
      registerView:view=>{window.TEST_VIEW=view;},
      api:()=>api,role:()=>window.TEST_ROLE,esc,
      byId:id=>document.getElementById(id),
      loading:message=>'<div class="panel pad">'+esc(message)+'</div>',
      pageError:error=>'<section role="alert">'+esc(error?.message||error)+'</section>',
      friendly:error=>String(error?.message||error),
      showMessage:(id,message)=>{const el=document.getElementById(id);if(el){el.textContent=message;el.hidden=false;}},
      downloadBlob:async()=>({saved:true}),
      csvParse:()=>[],
      openModal:(title,subtitle,body,footer)=>{
        const d=document.getElementById("modal");
        document.getElementById("modalTitle").textContent=title;
        document.getElementById("modalSubtitle").textContent=subtitle;
        document.getElementById("modalBody").innerHTML=body;
        document.getElementById("modalFooter").innerHTML=footer;
        d.showModal();
      },
      closeModal:()=>document.getElementById("modal").close()
    };
  },{role,enabled,base,roster,ids,components});
  await page.addStyleTag({path:cssPath});
  await page.addScriptTag({path:scriptPath});
  await page.evaluate(async()=>await window.TEST_VIEW.render());
  return {page,errors};
}

const browser=await chromium.launch({headless:true});
try{
  // Desktop teacher route: rendered components, missing state, canonical single-row save.
  const desk=await makePage(browser,"subject_teacher",true,{width:1320,height:900});
  await desk.page.getByRole("heading",{name:"SBA Scores Entry"}).waitFor();
  assert.equal(await desk.page.locator("#sbaGrid tbody tr").count(),2);
  assert.equal(await desk.page.locator("#sbaGrid thead th").count(),10);
  assert.equal(await desk.page.locator("#sbaGrid input[data-sba-component]").count(),10);
  assert.equal(await desk.page.locator("#sbaGrid tbody tr").first().locator("[data-sba-total]").innerText(),"Incomplete");
  await desk.page.locator("#sbaGrid tbody tr").first().locator("input[data-sba-component]").first().fill("16");
  assert(await desk.page.locator("#sbaGrid tbody tr").first().locator("[data-sba-save]").isEnabled(),
    "Changed test mark must enable the row save button");
  await desk.page.locator("#sbaGrid tbody tr").first().locator("[data-sba-save]").click();
  await desk.page.waitForFunction(()=>window.TEST_CALLS.some(c=>c.path==="/api/sba/save"),null,{timeout:6000});
  const saved=await desk.page.evaluate(()=>window.TEST_CALLS.find(c=>c.path==="/api/sba/save"));
  assert.equal(saved.payload.components.length,1,"Only one edited component should be submitted");
  assert.equal(saved.payload.components[0].raw_score,16);
  assert.deepEqual(desk.errors,[]);
  await desk.page.close();

  // Mobile teacher route must use readable learner cards without horizontal page overflow.
  const phone=await makePage(browser,"subject_teacher",true,{width:390,height:844});
  const mobile=await phone.page.evaluate(()=>{
    const card=document.querySelector("#sbaGrid tbody tr");
    const field=document.querySelector("#sbaGrid tbody tr .sba-cell-label");
    return {
      display:getComputedStyle(card).display,
      labelDisplay:getComputedStyle(field).display,
      cardWidth:Math.round(card.getBoundingClientRect().width),
      viewport:window.innerWidth,
      bodyScrollWidth:document.body.scrollWidth
    };
  });
  assert.equal(mobile.display,"block","Mobile learner rows should be cards");
  assert.equal(mobile.labelDisplay,"flex");
  assert(mobile.cardWidth<=mobile.viewport,"Learner card must fit mobile viewport");
  assert(mobile.bodyScrollWidth<=mobile.viewport+3,
    "Mobile SBA page should not overflow horizontally");
  assert.deepEqual(phone.errors,[]);
  await phone.page.close();

  // Disabled school admin must inspect the exact scheme before MFA-gated activation.
  const admin=await makePage(browser,"system_admin",false,{width:1280,height:850});
  assert(await admin.page.locator("#sbaEnable").isDisabled(),
    "Enable button must stay disabled before scheme preview");
  await admin.page.locator("#sbaPilotPreview").click();
  await admin.page.getByText("Approved Synthetic 50:50").first().waitFor();
  await admin.page.locator("#sbaPolicyNote").fill("Approved synthetic one-term QA pilot, 50:50 school policy");
  await admin.page.locator("#sbaEnable").click();
  await admin.page.waitForFunction(()=>window.TEST_CALLS.some(c=>c.path==="/api/sba/configure"));
  const enabled=await admin.page.evaluate(()=>window.TEST_CALLS.find(c=>c.path==="/api/sba/configure"));
  assert.equal(enabled.payload.expected_scheme_id,ids.scheme);
  assert.equal(enabled.payload.expected_signature,"a".repeat(32));
  assert.equal(enabled.payload.term_id,ids.term);
  assert.equal(enabled.payload.class_id,ids.clazz);
  assert.equal(enabled.payload.subject_id,ids.subject);
  assert(await admin.page.locator("#sbaGrid tbody tr").count()===2);
  // Regression: an authorized admin adding an unapproved scope must NOT be
  // returned to the first approved Basic 3 / Mathematics context.
  await admin.page.locator("#sbaAddScope").click();
  await admin.page.locator("#sbaPilotClass").selectOption(ids.alternateClass);
  assert.equal(await admin.page.locator("#sbaPilotClass").inputValue(),ids.alternateClass,
    "Selecting Basic 4 must remain Basic 4 after re-render");
  assert.equal(await admin.page.locator("#sbaPilotSubject").inputValue(),ids.alternateSubject,
    "Basic 4 must use its available subject");
  await admin.page.locator("#sbaPilotClass").selectOption(ids.clazz);
  await admin.page.locator("#sbaPilotSubject").selectOption(ids.alternateSameClassSubject);
  assert.equal(await admin.page.locator("#sbaPilotClass").inputValue(),ids.clazz);
  assert.equal(await admin.page.locator("#sbaPilotSubject").inputValue(),ids.alternateSameClassSubject,
    "Selecting a different subject in Basic 3 must persist");
  assert(await admin.page.locator("#sbaEnable").isDisabled(),
    "Changing scope must invalidate a prior scheme preview");
  await admin.page.locator("#sbaPilotClass").selectOption(ids.alternateClass);
  await admin.page.locator("#sbaPilotPreview").click();
  const previewCall=await admin.page.evaluate(()=>
    window.TEST_CALLS.filter(x=>x.path.startsWith("/api/sba/preview-scope?")).at(-1).path);
  const previewUrl=new URL(previewCall,"https://staging.invalid");
  assert.equal(previewUrl.searchParams.get("class_id"),ids.alternateClass);
  assert.equal(previewUrl.searchParams.get("subject_id"),ids.alternateSubject,
    "Pilot preview must request selected new subject, not the prior approved one");
  assert.deepEqual(admin.errors,[]);
  await admin.page.close();
  // Approval modal regression: application-wide input{width:100%} previously
  // stretched each checkbox across its row, forcing subject names offscreen.
  // Use 31 synthetic scopes, including marked/disabled rows, on real Chromium
  // desktop and mobile. No school records, credentials or writes involved.
  for(const viewport of [{width:1320,height:900},{width:390,height:844}]){
    const layout=await makePage(browser,"system_admin",true,viewport);
    await layout.page.addStyleTag({content:
      'dialog{box-sizing:border-box;width:min(920px,calc(100vw - 20px));max-width:calc(100vw - 20px);padding:12px;border:1px solid #dbe4ef;border-radius:16px}'+
      '#modalBody{max-height:75vh;overflow:auto;padding:10px}'+
      'dialog input{box-sizing:border-box;width:100%;padding:10px;border:1px solid #ccc}'+
      'dialog .button-row{display:flex;flex-wrap:wrap;gap:10px}'
    });
    await layout.page.locator("#sbaStandardize").click();
    await layout.page.locator(".sba-standardize-list .sba-standardize-row").first().waitFor();
    const result=await layout.page.evaluate(()=>{
      const list=document.querySelector(".sba-standardize-list");
      const row=list.querySelector(".sba-standardize-row:not(.is-protected)");
      const check=row.querySelector('input[type="checkbox"]');
      const info=row.querySelector("span");
      const box=list.getBoundingClientRect(),rowBox=row.getBoundingClientRect();
      const checkBox=check.getBoundingClientRect(),infoBox=info.getBoundingClientRect();
      return {
        rows:list.querySelectorAll(".sba-standardize-row").length,
        checkboxWidth:checkBox.width,
        listClientWidth:list.clientWidth,listScrollWidth:list.scrollWidth,
        listClientHeight:list.clientHeight,listScrollHeight:list.scrollHeight,
        rowLeft:rowBox.left,rowRight:rowBox.right,
        boxLeft:box.left,boxRight:box.right,
        infoLeft:infoBox.left,infoRight:infoBox.right,
        checkboxRight:checkBox.right,
        horizontalOverflow:getComputedStyle(list).overflowX
      };
    });
    assert.equal(result.rows,31);
    assert(result.checkboxWidth>=18&&result.checkboxWidth<=24,
      "Standardization checkbox must be a legible fixed-size target: "+JSON.stringify(result));
    assert(result.listScrollWidth<=result.listClientWidth+2,
      "Approval rows must not require horizontal scrolling: "+JSON.stringify(result));
    assert(result.rowLeft>=result.boxLeft-2&&result.rowRight<=result.boxRight+2,
      "Each selection card must stay inside the list");
    assert(result.infoLeft>=result.checkboxRight+4&&result.infoRight<=result.boxRight+1,
      "Subject names and status must remain visible beside their checkbox");
    assert(result.listScrollHeight>result.listClientHeight,
      "Long school subject inventories should scroll vertically");
    assert.equal(result.horizontalOverflow,"hidden");
    const selectable=layout.page.locator(".sba-standardize-row:not(.is-protected)").first();
    const box=selectable.locator('input[type="checkbox"]');
    assert.equal(await box.isChecked(),false);
    await selectable.click();
    assert.equal(await box.isChecked(),true,"Entire subject row should be selectable");
    assert(await layout.page.locator(".sba-standardize-row.is-protected input").first().isDisabled(),
      "Historical scores remain protected");
    await layout.page.locator("#sbaClearEligible").click();
    assert.equal(await layout.page.locator("[data-sba-standard-scope]:checked").count(),0);
    await layout.page.locator("#sbaSelectEligible").click();
    assert.equal(await layout.page.locator("[data-sba-standard-scope]:checked").count(),26,
      "Select all must include only eligible school subjects");
    assert.deepEqual(layout.errors,[]);
    await layout.page.close();
  }
  console.log("SBA real Chromium synthetic UI: desktop row-save, mobile learner cards, admin scope preview/approval and compact 31-scope schoolwide approval modal PASS");
}finally{
  await browser.close();
}
