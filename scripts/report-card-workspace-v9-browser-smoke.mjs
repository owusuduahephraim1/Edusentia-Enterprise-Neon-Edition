// Real Chromium synthetic acceptance: report list Open -> native tabbed
// popup, authorized form saving, SBA read-only marks and unsaved warning.
import assert from "node:assert/strict";
import {readFileSync,mkdirSync} from "node:fs";
import http from "node:http";
import path from "node:path";
import {chromium} from "playwright";

const root=path.resolve("frontend");
const fixture=readFileSync("tests/fixtures/report-card-workspace-v9.html");
const allowed=new Set(["enterprise-sticky-headers-v7.css","enterprise-sticky-headers-v8.css",
 "enterprise-sticky-headers-v7.js","enterprise-sticky-headers-v8.js","style.css","enterprise-design-system.css",
 "enterprise-academic-roles-v3.css","enterprise-accessibility-v5.css",
 "report-card-workspace-menu-v9.css","report-card-subject-cards-v10.css","report-card-workspace-menu-v9.js",
 "parity-reports.js","assets/edusentia-mark.svg"]);
const server=http.createServer((req,res)=>{
 const pathname=new URL(req.url,"http://127.0.0.1").pathname;
 if(pathname==="/"){
  res.writeHead(200,{"content-type":"text/html;charset=utf-8"});
  res.end(fixture);
  return;
 }
 if(pathname.startsWith("/asset/")){
  const name=pathname.slice(7);
  if(!allowed.has(name)){res.writeHead(404);res.end();return;}
  try{
    res.writeHead(200,{"content-type":name.endsWith(".css")?"text/css":
      name.endsWith(".js")?"text/javascript":"image/svg+xml"});
    res.end(readFileSync(path.join(root,name)));
  }catch(error){res.writeHead(500);res.end(String(error));}
  return;
 }
 res.writeHead(404);res.end();
});
await new Promise(ok=>server.listen(0,"127.0.0.1",ok));
const browser=await chromium.launch({headless:true});
try{
 mkdirSync("artifacts/report-card-workspace-v9",{recursive:true});
 for(const width of [320,390,768,1180,1440]){
  const page=await browser.newPage({viewport:{width,height:900},deviceScaleFactor:1});
  const errors=[];
  page.on("pageerror",e=>errors.push(String(e)));
  await page.goto("http://127.0.0.1:"+server.address().port,{waitUntil:"networkidle"});
  await page.evaluate(()=>window.qaReportView.render());
  const open=page.locator('[data-report-open="report1"]');
  await open.waitFor({state:"visible"});
  assert.equal(await page.locator('#content > section#reportWorkspace').count(),0,
    "The report editor must no longer expand underneath the list");
  const banner=page.locator("#appShell .eds-banner-dock > .page-head");
  assert(await banner.isVisible(),"Report Cards banner should start above the toolbar");
  const original=await banner.elementHandle();
  const actions=["reportExport","reportBulkDownload","reportBulkSubmit","reportBulkPublish","reportNew"];
  await open.click();
  const dialog=page.locator("#reportWorkspaceDialog");
  await dialog.waitFor({state:"visible"});
  assert(await dialog.evaluate(el=>el.open),"Use a real modal dialog");
  assert.equal(await dialog.locator("#reportEditorForm").count(),1,
    "Re-use the original authorized report editor form");
  assert.equal(await dialog.locator('[role="tab"]').count(),4);
  assert.equal(await dialog.locator(".eds-report-metric").count(),4);
  assert.match(await dialog.locator(".eds-report-metrics").innerText(),/45\.5%/);
  assert.match(await dialog.locator(".eds-report-metrics").innerText(),/59 \/ 60/);
  assert.equal(await dialog.locator('[data-report-pane="overview"]').isVisible(),true);
  assert.equal(await dialog.locator('[data-report-pane="subjects"]').isVisible(),false);
  const preset=dialog.locator('[data-remark="attitude"]');
  await preset.selectOption("Works well independently");
  assert.equal(await dialog.locator('[name="attitude"]').inputValue(),"Works well independently");
  await dialog.locator('[name="attitude"]').fill("Works well in small groups");
  assert.equal(await preset.inputValue(),"");
  await dialog.locator('[data-remark="conduct"]').selectOption("Respectful and hardworking");
  const rect=await dialog.boundingBox();
  assert(rect.x>=0&&rect.x+rect.width<=width+2,"Dialog horizontal bounds "+width);
  assert(rect.y>=0&&rect.y+rect.height<=902,"Dialog vertical bounds "+width);
  await dialog.locator('[data-report-tab="subjects"]').click();
  assert.equal(await dialog.locator('[data-report-pane="subjects"]').isVisible(),true);
  assert.equal(await dialog.locator('[data-report-pane="overview"]').isVisible(),false);
  assert.equal(await dialog.locator('[data-report-subject="0"]').first().isDisabled(),true,
    "SBA-managed marks must remain read-only");

  // Regression: no left/right scrolling or clipped component/total fields
  // at narrow phones, tablets, standard laptops or desktop resolutions.
  assert.equal(await dialog.locator(".eds-report-subject-card").count(),2,
    "Each recorded subject must occupy its own responsive accessible card");
  assert.doesNotMatch(await dialog.locator('[data-report-pane="subjects"]').innerText(),/Mathematics/,"Unrecorded subject must be omitted");
  for(const selector of [
    ".eds-report-tabs",'[data-report-pane="subjects"]',
    ".eds-report-subjects-list",".eds-report-subject-card",
    ".eds-report-subject-body",".eds-report-component-grid",
    ".eds-report-subject-summary",".eds-workbook-reference",".eds-workbook-values"
  ]){
    const geometries=await dialog.locator(selector).evaluateAll(nodes=>
      nodes.map(el=>({
        width:el.clientWidth,
        scrollWidth:el.scrollWidth,
        visible:el.getBoundingClientRect().width>0
      })));
    assert(geometries.length>0,"Missing responsive region "+selector);
    for(const item of geometries){
      assert(item.visible,selector+" must be visible at "+width);
      assert(item.scrollWidth<=item.width+2,
        selector+" must not scroll horizontally at "+width+"px; overflow="+
        (item.scrollWidth-item.width));
    }
  }
  const bounds=await dialog.locator('[data-report-pane="subjects"]').evaluate(pane=>{
    const p=pane.getBoundingClientRect();
    return [...pane.querySelectorAll(".eds-report-component-grid .score-input,.eds-report-subject-initials .score-input")].map(el=>{
      const r=el.getBoundingClientRect();
      return {inside:r.left>=p.left-2&&r.right<=p.right+2,width:r.width};
    });
  });
  assert(bounds.length>=7,"Both SBA and manual report entries must remain visible");
  assert(bounds.every(x=>x.inside&&x.width>0),
    "All assessment values and teacher initials must fit horizontally at "+width);
  assert.equal(await dialog.locator(".eds-report-subject-kind").first().innerText(),
    "SBA weighted marks");
  assert.equal(await dialog.locator('[data-report-initials="0"]').isDisabled(),true,
    "SBA initials remain protected");
  assert(await dialog.locator(".eds-report-subject-summary").first().innerText()
    .then(text=>/Total/.test(text)&&/Grade/.test(text)&&/Teacher initials/.test(text)),
    "Total, grade and teacher initials must remain in view");
  const strip=dialog.locator(".eds-workbook-reference");
  const items=strip.locator(".eds-workbook-item");
  assert.equal(await strip.count(),1,"Only the SBA-managed subject gets a reference");
  assert.equal(await strip.locator("input,button,select,textarea,[contenteditable]").count(),0);
  assert.deepEqual(await items.allTextContents(),[
    "Test1 (10)","Test2 (10)","Group (19)","Project (6.5)","= 50% A (45.5)",
    "Term Exams (0)","50% B (0)","Total A+B (45.5)"
  ]);
  const blue="rgb(0, 60, 145)",red="rgb(173, 0, 27)";
  assert.deepEqual(await items.evaluateAll(nodes=>nodes.map(n=>getComputedStyle(n).color)),
    [blue,blue,blue,blue,red,blue,blue,red]);
  assert(await strip.evaluate(node=>{
    const rect=node.closest(".eds-report-subject-card").getBoundingClientRect();
    return [...node.querySelectorAll(".eds-workbook-item")].every(item=>{
      const r=item.getBoundingClientRect();
      return r.left>=rect.left&&r.right<=rect.right&&r.width>0;
    });
  }));
  await page.emulateMedia({media:"print"});
  assert.equal(await strip.isVisible(),false);
  await page.emulateMedia({media:"screen"});
  // Weighted values are a display-only view of canonical SBA data.
  // Raw teacher marks (20/20, 38/40, 13/20) must remain unmodified.
  for(const [id,value,max] of [
    ["c1","10","10"],["c3","10","10"],["c4","19","20"],
    ["c5","6.5","10"],["c6","0","50"]
  ]){
    const field=dialog.locator('[data-component-id="'+id+'"]');
    assert.equal(await field.inputValue(),value,"Weighted value for "+id);
    assert.equal(await field.getAttribute("max"),max,"Weighted maximum for "+id);
    assert.equal(await field.isDisabled(),true,"SBA marks must stay read-only");
  }
  assert.match(await dialog.locator('[data-component-id="c1"]').getAttribute("title"),
    /original 20 of 20 in SBA Scores Entry/);
  const before=await page.evaluate(()=>JSON.stringify(window.qaEditor.subjects[0].components));
  assert.match(before,/"raw_score":20/);
  assert(await dialog.locator("#reportPrintLatest").isVisible(),
    "Print / Save PDF must be available inside report popup");
  assert(await dialog.locator("#reportSaveAdvanced").isVisible(),
    "Save report must be accessible in the persistent footer");
  await dialog.locator('[data-report-tab="overview"]').click();
  await dialog.locator('[data-report-tab="overview"]').focus();
  await page.keyboard.press("ArrowRight");
  assert.equal(await dialog.locator('[data-report-tab="comments"]').getAttribute("aria-selected"),"true");
  assert.equal(await dialog.locator('[data-report-pane="comments"]').isVisible(),true);
  const teacher=dialog.locator('textarea[name="teacher_comment"]');
  const principal=dialog.locator('textarea[name="head_comment"]');
  assert.equal(await teacher.inputValue(),"A promising learner.");
  assert(await principal.isDisabled());
  assert.equal(await principal.inputValue(),"");
  await dialog.locator("#reportSuggestTeacher").click();
  assert.equal(await teacher.inputValue(),"A promising learner.","Declining must keep manual text");
  await dialog.locator('textarea[name="teacher_comment"]').fill("Revised school progress comment.");
  await dialog.locator('[data-report-close]').click();
  assert(await dialog.evaluate(el=>el.open),
    "Refusing the unsaved edits confirmation must keep the report dialog open");
  await dialog.locator("#reportSaveAdvanced").click();
  await page.waitForFunction(()=>window.qaSaves.length===1);
  assert.equal(await dialog.locator('[data-report-tab="comments"]').getAttribute("aria-selected"),"true",
    "Saving should preserve current report tab");
  const saved=await page.evaluate(()=>window.qaSaves[0]);
  assert.equal(saved.payload.fields.attitude,"Works well in small groups");
  assert.equal(saved.payload.fields.conduct,"Respectful and hardworking");
  assert.equal(saved.payload.fields.teacher_comment,"Revised school progress comment.");
  assert.deepEqual(saved.payload.subjects,[],
    "SBA-managed marks must not be resubmitted through the report editor");
  assert.equal(await dialog.locator("#reportEditorMessage").count(),1);
  await dialog.locator('[data-report-tab="history"]').click();
  assert(await dialog.locator('[data-report-pane="history"]').isVisible());
  if(width===1440||width===390||width===320)
   await page.screenshot({path:"artifacts/report-card-workspace-v9/report-dialog-"+width+".png"});
  await page.evaluate(()=>{window.qaAllowClose=true});
  await dialog.locator('[data-report-close]').click();
  await page.waitForFunction(()=>!document.querySelector("#reportWorkspaceDialog")?.open);
  assert(await open.isVisible(),"List remains present after closing report");
  assert(await original.evaluate(node=>node.isConnected),"Opening a report must keep the original banner");
  await open.click();
  await dialog.waitFor({state:"visible"});
  await page.keyboard.press("Escape");
  await dialog.waitFor({state:"hidden"});
  assert(await banner.isVisible());
  assert.equal(await banner.count(),1);
  for(const id of actions)assert(await banner.locator("#"+id).isVisible(),"Missing report action "+id);
  await banner.locator("#reportExport").click();
  assert.deepEqual(await page.evaluate(()=>window.qaExports),["report-cards.csv"]);
  assert(await original.evaluate(node=>node.isConnected&&node.getBoundingClientRect().height>0));
  console.log("PASS live Report Cards banner after close and Escape",width);
  if(width===1440){
    const reopen=async()=>{
      await open.click();
      await dialog.locator('[data-report-tab="subjects"]').click();
    };
    const closeReport=()=>dialog.locator('[data-report-close]').click();
    await page.evaluate(()=>{
      window.qaRole="subject_teacher";
      const s=window.qaEditor.subjects[0];
      s.total_score=90;
      s.components.forEach((c,i)=>{
        c.entered=true;
        c.raw_score=[20,20,40,20,80][i];
        c.weighted_score=[10,10,20,10,40][i];
      });
    });
    await reopen();
    assert.deepEqual(await items.allTextContents(),[
      "Test1 (10)","Test2 (10)","Group (20)","Project (10)","= 50% A (50)",
      "Term Exams (80)","50% B (40)","Total A+B (90)"
    ]);
    await closeReport();
    await page.evaluate(()=>{
      Object.assign(window.qaEditor.subjects[0].components[2],{entered:false,raw_score:0,weighted_score:0});
    });
    await reopen();
    assert.deepEqual((await items.allTextContents()).slice(2),
      ["Group (—)","Project (10)","= 50% A (—)","Term Exams (80)","50% B (40)","Total A+B (—)"]);
    await closeReport();
    for(const name of ["parent_guardian","student","system_admin","principal"]){
      await page.evaluate(role=>{window.qaRole=role},name);
      await reopen();
      assert.equal(await strip.count(),0);
      await closeReport();
    }
  }
  await page.evaluate(()=>{window.qaRole="class_teacher"});
  if(width===1440||width===390){
    const comments=async()=>{
      await open.click();
      await dialog.locator('[data-report-tab="comments"]').click();
    };
    const close=()=>dialog.locator('[data-report-close]').click();
    await page.evaluate(()=>{window.qaEditor.report.teacher_comment="";});
    await comments();
    const auto=await teacher.inputValue();
    assert(auto&&auto.split(/\s+/).length<=12);
    await dialog.locator("#reportSuggestTeacher").click();
    assert.notEqual(await teacher.inputValue(),auto);
    assert.equal(await dialog.getAttribute("data-dirty"),"true");
    await close();
    await page.evaluate(()=>{
      Object.assign(window.qaEditor,{can_edit:false,can_edit_fields:false,can_edit_teacher_comment:false,can_edit_principal_comment:true,allowed_transitions:["approved"]});
      Object.assign(window.qaEditor.report,{teacher_comment:"Saved teacher feedback.",status:"submitted"});
    });
    await comments();
    assert(await teacher.isDisabled());
    assert.equal(await teacher.inputValue(),"Saved teacher feedback.");
    const initial=await principal.inputValue();
    assert(initial&&initial!==auto);
    await dialog.locator("#reportSuggestPrincipal").click();
    const choice=await principal.inputValue();
    assert.notEqual(choice,initial);
    await dialog.locator("#reportSavePrincipalComment").click();
    await page.waitForFunction(()=>window.qaPrincipalSave);
    assert.equal(await page.evaluate(()=>window.qaPrincipalSave.head_comment_text),choice);
    assert.equal(await teacher.inputValue(),"Saved teacher feedback.");
    await close();
    await page.evaluate(()=>{window.qaEditor.subjects=[];window.qaEditor.report.head_comment=""});
    await comments();
    assert.equal(await principal.inputValue(),"");
    assert.equal(await dialog.locator("#reportSuggestPrincipal").count(),0);
    await close();
  }
  if([320,390,1440].includes(width)){
    await page.evaluate(()=>{
      window.qaRole="class_teacher";
      window.qaTransitions=[];
      Object.assign(window.qaEditor,{can_edit:false,can_edit_fields:false,can_edit_teacher_comment:false,
        can_edit_principal_comment:false,allowed_transitions:[],workflow:[],
        publications:[{approval_method:"teacher_direct",revoked_at:null}]});
      Object.assign(window.qaEditor.report,{status:"published",version:7,published_at:"2026-12-07"});
    });
    const undo=dialog.getByRole("button",{name:"Undo Publication & Correct Report",exact:true});
    const reissue=dialog.getByRole("button",{name:"Republish Report",exact:true});
    const prompt=page.locator("dialog.eds-correction-dialog[open]");
    const proceed=prompt.locator('button[type="submit"]');
    const count=()=>page.evaluate(()=>window.qaTransitions.length);
    await open.click();
    assert.equal(await undo.count(),0);
    await dialog.locator("[data-report-close]").click();
    await page.evaluate(()=>{window.qaEditor.allowed_transitions=["returned"]});
    await open.click();
    await undo.click({timeout:5000});
    assert(await proceed.isDisabled());
    await prompt.locator("textarea").fill("    too    short   ");
    assert(await proceed.isDisabled());
    await prompt.locator("[data-cancel]").click();
    await page.locator("dialog.eds-correction-dialog").waitFor({state:"detached"});
    assert.equal(await count(),0);
    await undo.click();
    assert(await prompt.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await prompt.locator("textarea").fill("Correct the teacher feedback");
    await proceed.click();
    // Comments may already be visible when a previous editor tab was restored.
    // Wait for the native dialog close event and the actual transition.
    await page.waitForFunction(()=>window.qaTransitions.length===1,null,{timeout:5000});
    await teacher.waitFor({state:"visible",timeout:5000});
    assert.deepEqual(await page.evaluate(()=>window.qaTransitions[0]),{
      target_report_id:"report1",target_status:"returned",expected_version:7,
      comment_text:"Teacher correction: Correct the teacher feedback"
    });
    assert.equal(await dialog.locator("#reportDeleteDraft").count(),0);
    assert.equal(await reissue.count(),0);
    await teacher.fill("Corrected teacher feedback.");
    await dialog.locator("#reportSaveAdvanced").click();
    await reissue.waitFor({state:"visible",timeout:5000});
    await teacher.fill("An unsaved change");
    await reissue.click();
    assert.equal(await count(),1);
    assert.equal(await prompt.count(),0);
    await dialog.locator("#reportRefresh").click();
    await reissue.click();
    await page.keyboard.press("Escape");
    await page.locator("dialog.eds-correction-dialog").waitFor({state:"detached"});
    assert.equal(await count(),1);
    await reissue.click();
    const automatic=prompt.locator('input[name="include_auto"]');
    assert(await automatic.isChecked());
    await automatic.uncheck();
    assert(await prompt.locator("[data-preview]").isHidden());
    await proceed.click();
    await undo.waitFor({state:"visible",timeout:5000});
    const result=await page.evaluate(()=>window.qaTransitions[1]);
    assert.equal(result.target_status,"published");
    assert.equal(result.expected_version,9);
    assert.match(result.comment_text,/\[omit automatic principal comment\]$/);
    await dialog.locator("[data-report-close]").click();
    await page.evaluate(()=>{
      Object.assign(window.qaEditor.report,{status:"draft",head_comment:"",published_at:null});
      Object.assign(window.qaEditor,{allowed_transitions:["published"],publications:[],workflow:[]});
    });
    await open.click();
    await dialog.locator('[data-transition="published"]').click();
    assert(await automatic.isChecked());
    assert(await prompt.locator("[data-preview]").isVisible());
    await proceed.click();
    await page.waitForFunction(()=>window.qaTransitions.length===3);
    assert.doesNotMatch(await page.evaluate(()=>window.qaTransitions[2].comment_text),/omit automatic/);
    await dialog.locator("[data-report-close]").click();
    console.log("PASS confirmed teacher correction and republication "+width+"px");
  }
  if([320,390,1440].includes(width)){
    await page.evaluate(async()=>{
      window.qaRole="class_teacher";
      window.qaBatchWrites=[];window.qaReads=[];
      window.qaClassRows=["draft","returned","unchosen","complete","locked","published","submitted","archived","other","past"].map(id=>({
        id,term_id:id==="past"?"term2":"term1",class_id:id==="other"?"class2":"class1",
        status:["returned","published","submitted"].includes(id)?id:"draft",archived:id==="archived",
        version:4,student_name:"Learner "+id,enrollment_id:"e-"+id,
        conduct:id==="complete"?"Polite":"",attitude:["complete","draft"].includes(id)?"Individual observation":""
      }));
      await window.qaReportView.render();
    });
    await page.locator("#reportBatchRemarks").click();
    const batch=page.locator("#reportRemarksDialog");
    const button=name=>batch.getByRole("button",{name,exact:true});
    await button("Load reports").click();
    const all=batch.locator("[data-all]");
    await all.waitFor();
    assert.equal(await batch.locator("[data-learner]").count(),4);
    assert.deepEqual(await page.evaluate(()=>window.qaReads.sort()),["complete","draft","locked","returned","unchosen"]);
    assert.deepEqual(await page.evaluate(()=>window.qaBatchScope),{target_term_id:"term1",target_class_id:"class1",target_status:null,search_text:"",archive_filter:"active"});
    const attitude="Shows interest in learning",conduct="Needs to improve on punctuality";
    await batch.locator('[data-pick="attitude"]').selectOption(attitude);
    await batch.locator('[data-pick="conduct"]').selectOption(conduct);
    await all.check();
    await batch.locator('[data-learner="2"]').uncheck();
    assert(await batch.locator(".remark-body").evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await button("Review selection (3)").click();
    assert.equal(await batch.locator(".remark-row").count(),2);
    assert.doesNotMatch(await batch.innerText(),/Individual observation/);
    await button("Back").click();
    await batch.locator("[data-replace]").check();
    await button("Review selection (3)").click();
    assert.equal(await batch.locator(".remark-row").count(),3);
    assert.match(await batch.innerText(),/Individual observation/);
    assert.deepEqual(await page.evaluate(()=>window.qaBatchWrites),[]);
    await button("Back").click();
    await batch.locator("[data-replace]").uncheck();
    await button("Review selection (3)").click();
    await page.evaluate(()=>{window.qaClassRows[1].version++;});
    await button("Apply to 2 reports").click();
    await button("Done").waitFor();
    assert.match(await batch.innerText(),/Saved 1 of 2 reports/);
    assert.match(await batch.innerText(),/Learner returned: Changed since preview/);
    const writes=await page.evaluate(()=>window.qaBatchWrites);
    assert.equal(writes.length,2);
    assert.deepEqual(writes[0],{payload:{report_id:"draft",enrollment_id:"e-draft",term_id:"term1",fields:{conduct},subjects:[],reason:"Class teacher batch remarks"},expected_version:4});
    assert.deepEqual(writes[1].payload.fields,{attitude,conduct});
    await button("Done").click();
    await page.evaluate(async()=>{window.qaRole="subject_teacher";await window.qaReportView.render();});
    assert.equal(await page.locator("#reportBatchRemarks").count(),0);
    console.log("PASS class remarks, preview, selected fields, role and stale version "+width+"px");
  }
  assert.deepEqual(errors,[],"Browser errors at "+width+": "+errors.join("; "));
  console.log("PASS report dialog "+width+"px: native popup, tabs, protected SBA, save, keyboard, unsaved guard");
  await page.close();
 }
 // Exercise both Windows packages' WebView2 host flag, including a shell
 // whose automatic dialog sizing would otherwise collapse on tab switch.
 const desktop=await browser.newPage({viewport:{width:1920,height:986},deviceScaleFactor:1.25});
 await desktop.addInitScript(()=>Object.defineProperty(window,"__EDUSENTIA_WINDOWS_DESKTOP__",{value:true}));
 await desktop.goto("http://127.0.0.1:"+server.address().port);
 await desktop.evaluate(async()=>{
   const subject=window.qaEditor.subjects[0];
   window.qaEditor.subjects=Array.from({length:10},(_,i)=>({...subject,subject_id:"s"+i,result_id:"r"+i,subject_name:"Subject "+(i+1)}));
   await window.qaReportView.render();
 });
 await desktop.locator("[data-report-open]").first().click();
 const win=desktop.locator("#reportWorkspaceDialog[data-windows-report]");
 const pane=win.locator('[data-report-pane="subjects"]');
 await desktop.addStyleTag({content:"dialog#reportWorkspaceDialog[open][data-active-tab=subjects]{height:auto!important}"});
 for(const [width,height] of [[1920,986],[1280,720],[1000,620],[1600,900]]){
   await desktop.setViewportSize({width,height});
   await win.locator('[data-report-tab="overview"]').click();
   await win.locator('[data-report-tab="subjects"]').click();
   assert((await win.boundingBox()).height>=height-40);
   assert(await pane.evaluate(el=>el.clientHeight>175&&el.scrollHeight>el.clientHeight&&el.scrollWidth<=el.clientWidth+1));
   assert(await win.locator(".eds-report-actions-footer").isVisible());
   await pane.focus();
   await desktop.keyboard.press("Home");
   await pane.hover();
   await desktop.mouse.wheel(0,300);
   await desktop.waitForFunction(()=>document.querySelector('[data-report-pane="subjects"]').scrollTop>0);
   const y=await pane.evaluate(el=>el.scrollTop);
   await win.locator(".eds-results-paging button").last().click();
   assert(await pane.evaluate(el=>el.scrollTop)>y);
   await pane.focus();
   await desktop.keyboard.press("End");
   assert(await pane.evaluate(el=>{const end=el.querySelector(".eds-report-subject-card:last-child")||[...el.querySelectorAll(".eds-report-subject-card")].pop();return end.getBoundingClientRect().bottom<=el.getBoundingClientRect().bottom+1;}));
   console.log("PASS Windows host report height, resize, wheel and paging",width,height);
 }
 await win.locator("[data-report-close]").click();
 await win.waitFor({state:"hidden"});
 const dock=desktop.locator("#appShell .eds-banner-dock");
 assert(await dock.locator("#reportNew").isVisible());
 await desktop.evaluate(()=>document.querySelector("#reportWorkspaceDialog").remove());
 assert(await dock.locator("#reportNew").isVisible(),"Removing only the dialog must keep the banner");
 await desktop.evaluate(()=>{
   const main=document.querySelector("#content");
   main.append(document.createElement("dialog"));
   main.replaceChildren(document.createElement("section"));
 });
 assert(await dock.isHidden(),"A real navigation in the same batch must clear old actions");
 console.log("PASS Windows report banner and fresh navigation");
 await desktop.close();
}finally{
 await browser.close();
 await new Promise(resolve=>server.close(resolve));
}
