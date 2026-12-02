// Real Chromium smoke for the new Ghana WASSCE evidence review interface.
// All actors, students and evidence below are synthetic; API calls are stubbed.
import assert from "node:assert/strict";
import {chromium} from "playwright";

const STUDENT="00000000-0000-4000-8000-000000000010";
const EVIDENCE="00000000-0000-4000-8000-000000000011";
const baseRecord={
  id:EVIDENCE,exam_year:2027,form_level:1,period_code:"F1S1",
  subject_code:"ENG",evidence_kind:"previous_school_cass",
  evidence_status:"present",source_school_code:"ORIGINAL_SCHOOL",
  reference_label:"Internal reference <img src=x onerror=alert(1)>",
  notes:"Synthetic previous-school evidence",revision:2,
  review_state:"submitted",event_count:2
};
const html='<!doctype html><html><head><meta charset="utf-8"></head><body>'+
  '<main id="content"></main><div id="toastStack"></div>'+
  '<dialog id="modal"><h3 id="modalTitle"></h3><div id="modalBody"></div>'+
  '<footer id="modalFooter"></footer></dialog></body></html>';
const browser=await chromium.launch({headless:true});
async function openHistory(role,levels=["SHS"],record=baseRecord,activated=true){
  const page=await browser.newPage({viewport:{width:390,height:844}});
  await page.setContent(html);
  await page.evaluate(({role,levels,record,studentId,activated})=>{
    const esc=value=>String(value??"").replace(/[&<>"']/g,c=>({
      "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
    })[c]);
    const data={rows:Array.isArray(record)?structuredClone(record):
      (record?[structuredClone(record)]:[]),calls:[],truncated:false,failNext:false};
    window.TEST_DATA=data;
    window.TEST_VIEWS={};
    window.TEST_ROLE=role;
    window.EdusentiaPrompt=async()=>"School document reference corrected by principal.";
    window.EdusentiaShell={state:{boot:{tenant:{settings:{
      ghana_standards:{schemaVersion:1,ownership:"private",levels,
        cassPilot:{enabled:activated,policyReference:"QA-PRIVACY-RETENTION-POLICY-2027",
          approvalReference:"QA-SCHOOL-MANAGEMENT-APPROVAL-2027"}}
    }}}}};
    window.EdusentiaParity={
      registerView:view=>window.TEST_VIEWS[view.id]=view,
      role:()=>window.TEST_ROLE,
      esc,
      api:()=>({
        ghanaCassEvidence:async(student,year)=>{
          data.calls.push({action:"list",student,year});
          return {result:{records:structuredClone(data.rows),truncated:data.truncated}};
        },
        ghanaCassEvidenceAction:async(action,payload)=>{
          data.calls.push({action,payload});
          if(data.failNext){data.failNext=false;throw new Error("Synthetic stale revision conflict");}
          if(action==="create"){
            data.rows.push({id:"00000000-0000-4000-8000-000000000099",
              exam_year:2027,review_state:"draft",revision:1,event_count:1,
              ...payload.data});
          }else{
            const entry=data.rows.find(x=>x.id===payload.id);
            if(!entry)throw new Error("Unknown synthetic record");
            if(payload.expected_revision!==entry.revision)
              throw new Error("The record was changed in another session");
            entry.revision++;
            entry.event_count++;
            if(action==="revise"){
              entry.review_state="draft";
              Object.assign(entry,payload.data);
            }else if(action==="submit")entry.review_state="submitted";
            else if(action==="review")entry.review_state="school_reviewed";
            else if(action==="return")entry.review_state="returned";
          }
          return {ok:true};
        }
      }),
      certifiedAllRows:async()=>({rows:[{id:studentId,
        full_name:"QA Synthetic Learner",admission_no:"QA-001"}]}),
      certified:async(name)=>{
        if(name==="get_student_academic_history")return {transcript:{
          student:{id:studentId,full_name:"QA Synthetic Learner",status:"active"},
          academic_records:[],lifecycle:[]
        },issuances:[],current_issuance:null};
        throw new Error("Unexpected certified request: "+name);
      },
      byId:id=>document.getElementById(id),
      status:value=>'<span>'+esc(value)+'</span>',
      loading:value=>'<p>'+esc(value)+'</p>',
      empty:value=>'<p>'+esc(value)+'</p>',
      pageError:error=>'<p>'+esc(String(error?.message||error))+'</p>',
      friendly:error=>String(error?.message||error),
      formatDate:value=>String(value??""),
      formatDateTime:value=>String(value??""),
      formatAmount:value=>String(value??""),
      academicConfig:async()=>({}),
      openModal:()=>{},
      closeModal:()=>{},
      formValues:()=>({}),
      showMessage:()=>{},
      downloadBlob:()=>{},
      sha256:async()=>"",
    };
  },{role,levels,record,studentId:STUDENT,activated});
  await page.addScriptTag({path:"frontend/parity-enterprise-workspaces.js"});
  await page.evaluate(()=>window.TEST_VIEWS.history.render());
  await page.waitForSelector("#historyStudent");
  return page;
}
try{
  const admin=await openHistory("system_admin");
  assert.equal(await admin.locator("#ghanaCassOpen").count(),1,
    "The SHS administrator sees the on-demand evidence register");
  await admin.locator("#ghanaCassOpen").click();
  await admin.locator("#ghanaCassSave").waitFor({state:"visible"});
  assert.equal(await admin.locator('[data-cass-review]').count(),0,
    "The evidence author does not receive principal approval controls");
  // Submitted evidence must first be returned by the Principal.
  assert.equal(await admin.locator('[data-cass-edit]').count(),0,
    "Submitted evidence must not be editable without an independent return");
  await admin.close();

  const principal=await openHistory("principal");
  await principal.locator("#ghanaCassOpen").click();
  await principal.locator('[data-cass-review]').waitFor({state:"visible"});
  assert.equal(await principal.locator("#ghanaCassSave").count(),0,
    "Principal review has no direct evidence editor");
  assert.equal(await principal.locator('[data-cass-review]').count(),1);
  assert.equal(await principal.locator('[data-cass-submit]').count(),0);
  assert.equal(await principal.locator("#ghanaCassSchoolSummary tbody tr").count(),3,
    "The summary displays Form 1, 2 and 3, even if only one has local evidence");
  const formRows=await principal.locator("#ghanaCassSchoolSummary tbody tr").allTextContents();
  assert.match(formRows[0],/Form 1\s*1\s*1\s*0/,
    "Form 1 has one submitted record, not yet approved by the school");
  assert.match(formRows[1],/Form 2\s*0\s*0\s*0/);
  assert.match(formRows[2],/Form 3\s*0\s*0\s*0/);
  assert.match(await principal.locator("#ghanaCassSchoolSummary").innerText(),/Neither is independently verified with WAEC/);
  assert.equal(await principal.locator("th", {hasText:"Audit events"}).count(),1);
  assert.equal(await principal.locator("#ghanaCassEvidenceResults img").count(),0,
    "Untrusted evidence references must be escaped, not interpreted as HTML");
  await principal.evaluate(()=>{window.TEST_DATA.failNext=true;});
  await principal.locator('[data-cass-review]').click();
  await principal.locator("#ghanaCassPanelStatus").waitFor({state:"visible"});
  assert.match(await principal.locator("#ghanaCassPanelStatus").innerText(),/could not be confirmed.*Refresh school evidence.*stale revision conflict/,
    "A declined Principal action must explain the conflict");
  assert.equal(await principal.locator('[data-cass-review]').isEnabled(),true,
    "Rejected Principal action remains retryable");
  assert.equal(await principal.locator('[data-cass-review]').count(),1,
    "The evidence table must remain intact when the API rejects a review");
  await principal.locator("#ghanaCassReload").click();
  await principal.waitForFunction(()=>window.TEST_DATA.calls.filter(c=>c.action==="list").length>=2);
  assert.equal(await principal.locator('[data-cass-review]').count(),1,
    "A Principal can refresh evidence after an independent correction conflict");
  await principal.locator('[data-cass-review]').click();
  await principal.waitForFunction(()=>window.TEST_DATA.calls.filter(c=>c.action==="review").length>=2);
  const review=await principal.evaluate(()=>window.TEST_DATA.calls.find(c=>c.action==="review"));
  assert.equal(review.payload.id,EVIDENCE);
  assert.equal(review.payload.expected_revision,2);
  await principal.locator('[data-cass-return]').click();
  await principal.waitForFunction(()=>window.TEST_DATA.calls.some(c=>c.action==="return"));
  const returnAction=await principal.evaluate(()=>window.TEST_DATA.calls.find(c=>c.action==="return"));
  assert.ok(returnAction.payload.reason.length>=10);
  await principal.close();

  const returned=await openHistory("system_admin",["SHS"],{
    ...baseRecord,review_state:"returned",revision:4
  });
  await returned.locator("#ghanaCassOpen").click();
  await returned.locator('[data-cass-edit]').click();
  assert.equal(await returned.locator("#ghanaCassReference").inputValue(),baseRecord.reference_label);
  await returned.locator("#ghanaCassCancel").click();
  assert.equal(await returned.locator("#ghanaCassSourceCode").inputValue(),"",
    "Cancel must not leave previous-school transfer details in the new-entry form");
  assert.equal(await returned.locator("#ghanaCassStatus").inputValue(),"unverified",
    "Cancel restores the safe unverified default for a newly entered record");
  await returned.locator('[data-cass-edit]').click();
  assert.equal(await returned.locator("#ghanaCassSourceCode").isEnabled(),true,
    "School source can be corrected only through a revision");
  await returned.locator("#ghanaCassSourceCode").fill("CORRECTED_SCHOOL");
  await returned.locator("#ghanaCassSave").click();
  await returned.waitForFunction(()=>window.TEST_DATA.calls.some(c=>c.action==="revise"));
  const correction=await returned.evaluate(()=>window.TEST_DATA.calls.find(c=>c.action==="revise"));
  assert.equal(correction.payload.expected_revision,4);
  assert.equal(correction.payload.data.source_school_code,"CORRECTED_SCHOOL");
  assert.ok(correction.payload.reason.length>=10);
  await returned.close();

  for(const role of ["class_teacher","subject_teacher","parent_guardian"]){
    const viewer=await openHistory(role);
    assert.equal(await viewer.locator("#ghanaCassOpen").count(),0,
      "The CASS register is not shown to "+role);
    await viewer.close();
  }
  const multi=await openHistory("principal",["SHS"],[
    baseRecord,
    {...baseRecord,id:"00000000-0000-4000-8000-000000000012",
      form_level:2,period_code:"F2S1",review_state:"school_reviewed",
      evidence_kind:"local_assessment"},
    {...baseRecord,id:"00000000-0000-4000-8000-000000000013",
      form_level:3,period_code:"F3S1",review_state:"returned",
      evidence_status:"unverified",evidence_kind:"portal_claim"}
  ]);
  await multi.locator("#ghanaCassOpen").click();
  await multi.locator("#ghanaCassSchoolSummary tbody tr").first().waitFor();
  const multiCounts=await multi.locator("#ghanaCassSchoolSummary tbody tr").allTextContents();
  assert.match(multiCounts[0],/Form 1\s*1\s*1\s*0/);
  assert.match(multiCounts[1],/Form 2\s*1\s*0\s*1/);
  assert.match(multiCounts[2],/Form 3\s*1\s*0\s*0/);
  await multi.evaluate(()=>{window.TEST_DATA.truncated=true;});
  await multi.locator("#ghanaCassOpen").click();
  assert.match(await multi.locator("#ghanaCassEvidenceResults").innerText(),
    /preview is incomplete. Counts below only describe displayed entries/);
  await multi.close();

  const inactive=await openHistory("principal",["SHS"],baseRecord,false);
  assert.equal(await inactive.locator("#ghanaCassOpen").count(),0,
    "No local evidence actions are available before explicit school activation");
  assert.match(await inactive.locator('section[aria-label="WASSCE 2027 school evidence activation"]').innerText(),
    /Not activated.*privacy\/retention policy/,
    "Leadership must see what is needed to activate the evidence register");
  await inactive.close();

  const basicSchool=await openHistory("principal",["JHS"]);
  assert.equal(await basicSchool.locator("#ghanaCassOpen").count(),0,
    "JHS-only schools do not see the SHS CASS register");
  await basicSchool.close();

  // Exercise the actual Ghana Standards opt-in form in Chromium as well.
  const ghanaPilot=await browser.newPage({viewport:{width:390,height:844}});
  await ghanaPilot.setContent(html);
  await ghanaPilot.addStyleTag({content:'.hidden{display:none!important}#content{width:100%;box-sizing:border-box;padding:16px}button{cursor:pointer}'});
  await ghanaPilot.addStyleTag({path:"frontend/ghana-standards.css"});
  await ghanaPilot.evaluate(()=>{
    const profile={schemaVersion:1,revision:0,ownership:"private",levels:["SHS"],
      school:{},curriculumBindings:[],assessmentPolicies:[],evidence:[],
      cassPilot:{enabled:false,policyReference:"",approvalReference:""}};
    window.PILOT_TEST={role:"system_admin",profile,saves:[],view:null};
    window.EdusentiaShell={
      role:()=>window.PILOT_TEST.role,
      state:{boot:{tenant:{settings:{ghana_standards:profile}}}},
      registerView:view=>{window.PILOT_TEST.view=view;},
      loading:label=>'<section role="status">'+label+'</section>',
      flashStatus:(node,message,kind)=>{node.textContent=message;node.dataset.kind=kind;},
      notifyAction:()=>{}, 
      api:()=>({
        ghanaProfile:async()=>({profile:structuredClone(window.PILOT_TEST.profile),
          references:[],evidenceKeys:[]}),
        ghanaReadiness:async()=>({metrics:{},configured:{}}),
        ghanaExamReadiness:async()=>({rows:[]}),
        ghanaAcademicAlignment:async()=>({subjects:[],schemes:[],notice:"certified academic records"}),
        saveGhanaProfile:async(revision,next)=>{
          window.PILOT_TEST.saves.push({revision,profile:structuredClone(next)});
          window.PILOT_TEST.profile={...structuredClone(next),revision:revision+1};
          return {profile:structuredClone(window.PILOT_TEST.profile)};
        }
      })
    };
  });
  await ghanaPilot.addScriptTag({path:"frontend/ghana-standards.js"});
  await ghanaPilot.evaluate(()=>window.PILOT_TEST.view.render());
  await ghanaPilot.locator('input[name="cassPilotEnabled"]').waitFor();
  assert.equal(await ghanaPilot.locator('input[name="cassPilotEnabled"]').isChecked(),false,
    "SHS CASS must be off by default in the Ghana Standards configuration");
  // Nursery is a separate level, not automatically conflated with KG.
  await ghanaPilot.locator('input[name="levels"][value="NURSERY"]').check();
  await ghanaPilot.locator('input[name="cassPilotEnabled"]').check();
  await ghanaPilot.locator('input[name="cassPolicyReference"]').fill("QA-SCHOOL-PRIVACY-RETENTION-2027");
  await ghanaPilot.locator('input[name="cassApprovalReference"]').fill("QA-SCHOOL-APPROVAL-MINUTES-2027");
  const actionGap=async()=>ghanaPilot.locator("#ghSave").evaluate(node=>
    node.closest(".gh-actions").getBoundingClientRect().right-node.getBoundingClientRect().right);
  const mobileGap=await actionGap();
  assert.ok(Math.abs(mobileGap)<3,"Mobile Ghana save must be anchored to the right before saving");
  await ghanaPilot.locator("#ghSave").click();
  await ghanaPilot.waitForFunction(()=>window.PILOT_TEST.saves.length===1);
  const saved=await ghanaPilot.evaluate(()=>window.PILOT_TEST.saves[0]);
  assert.equal(saved.profile.cassPilot.enabled,true);
  assert.ok(saved.profile.levels.includes("NURSERY"));
  assert.ok(saved.profile.levels.includes("SHS"));
  assert.equal(saved.profile.cassPilot.policyReference,"QA-SCHOOL-PRIVACY-RETENTION-2027");
  assert.equal(saved.profile.cassPilot.approvalReference,"QA-SCHOOL-APPROVAL-MINUTES-2027");
  assert.equal(saved.revision,0);
  assert.equal(await ghanaPilot.locator('input[name="cassPilotEnabled"]').isChecked(),true);
  assert.ok(Math.abs((await actionGap())-mobileGap)<2,
    "Mobile Ghana Save button must not move after save confirmation");
  await ghanaPilot.evaluate(()=>document.querySelector("#ghanaStatus")?.classList.add("hidden"));
  assert.ok(Math.abs((await actionGap())-mobileGap)<2,
    "Mobile Ghana Save button must stay right when success feedback fades away");
  await ghanaPilot.setViewportSize({width:1440,height:900});
  const desktopGap=await actionGap();
  assert.ok(Math.abs(desktopGap)<3,
    "Desktop Ghana Save button must remain right-aligned with hidden success");
  await ghanaPilot.evaluate(()=>document.querySelector("#ghanaStatus")?.classList.remove("hidden"));
  assert.ok(Math.abs((await actionGap())-desktopGap)<2,
    "Desktop Ghana Save button must not move when the status message reappears");
  await ghanaPilot.evaluate(async()=>{
    window.PILOT_TEST.role="principal";
    await window.PILOT_TEST.view.render();
  });
  assert.equal(await ghanaPilot.locator('input[name="cassPilotEnabled"]').isEnabled(),false,
    "The Principal may inspect but cannot change the pilot activation");
  assert.equal(await ghanaPilot.locator("#ghSave").count(),0,
    "Only the School System Administrator may save the school privacy decision");
  await ghanaPilot.close();

  console.log("Ghana CASS synthetic Chromium: protected UI, default-off activation, policy references, independent reviews, transfer corrections and XSS escape passed.");
}finally{
  await browser.close();
}
