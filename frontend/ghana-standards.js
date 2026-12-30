(() => {
"use strict";
const P=window.EdusentiaShell;
if(!P)return;
const api=()=>P.api();
const el=id=>document.getElementById(id);
const esc=x=>String(x??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const choices=(items,value)=>items.map(([k,label])=>'<option value="'+esc(k)+'"'+(value===k?' selected':'')+'>'+esc(label)+'</option>').join("");
const legacySchool=()=>P.state.boot?.tenant?.academic_paths_enabled===false;
const verifiedSector=()=>P.state.boot?.tenant?.verified_ownership;
const seniorSchool=()=>P.state.boot?.tenant?.institution_type==="senior_high";
const levelsForSchool=()=>legacySchool()?LEVELS:LEVELS.filter(([value])=>(value==="SHS")===seniorSchool());
const LEVELS=[["NURSERY","Nursery (1–2)"],["KG","Kindergarten (KG 1–2)"],["PRIMARY","Primary (Basic 1–6)"],["JHS","Junior High (Basic 7–9)"],["SHS","Senior High (SHS 1–3)"]];
const STATUS=[["not_started","Not started"],["in_progress","In progress"],["review_needed","Needs review"],["documented","Evidence recorded"]];
const TASKS={
 nasia_licensing:"NaSIA licensing and registration",
 school_governance:"School governance and leadership",
 safeguarding:"Safeguarding and learner wellbeing",
 curriculum_planning:"Approved curriculum and lesson plans",
 assessment_quality:"Assessment and reporting quality",
 inspection_readiness:"School inspection evidence",
 staff_licensing_cpd:"Teacher licensing and CPD",
 learner_data_protection:"Student data privacy and retention",
 school_improvement:"School improvement plan",
 waec_candidate_readiness:"BECE/WASSCE candidate records",
 school_finance_controls:"Appropriate school financial controls"
};
let profile=null,reference=[],evidenceKeys=[],metrics=null,examReadiness=null,academicAlignment={subjects:[],schemes:[]},tab="school",working=false;
const canWrite=()=>P.role()==="system_admin";
const msg=(value,kind="")=>{const box=el("ghanaStatus");if(box)P.flashStatus(box,value,kind)};
function formInput(name,label,value="",info=""){
  return '<label class="field"><span>'+esc(label)+'</span><input name="'+esc(name)+'" value="'+esc(value)+'" maxlength="120">'+(info?'<small>'+esc(info)+'</small>':'')+'</label>';
}
function detail(s){return '<p class="muted gh-help">'+s+'</p>';}
function badge(ok,label){return '<span class="gh-chip '+(ok?"gh-ok":"")+'">'+esc(label)+'</span>';}
function notice(){return '<div class="gh-caution" role="note"><strong>Official standards, local records</strong><p>These records help your school prepare. Edusentia does not certify a school, submit data to WAEC or NaSIA, or replace the official portals. All school-entered claims require independent verification.</p></div>';}
function profileTab(){
  const s=profile.school||{};
  return '<section class="panel pad gh-panel"><h4>School identity and operating model</h4>'+
    detail("Select ownership and levels for your registered school type. No public-school status is assumed until the administrator confirms it.")+
    '<div class="form-grid"><label class="field"><span>School ownership</span><select name="ownership" '+(verifiedSector()?'disabled':'')+'>'+choices([
      ["unconfigured","Select school type"],["government","Government / public school"],["private","Private school"]],verifiedSector()||profile.ownership)+'</select></label>'+
    formInput("region","GES region",s.region)+formInput("district","District / municipality",s.district)+
    formInput("circuit","Circuit (where applicable)",s.circuit)+
    formInput("gesCode","GES school code (if assigned)",s.gesCode)+
    formInput("emisCode","EMIS / official school identifier (if assigned)",s.emisCode)+
    formInput("nasiaReference","NaSIA registration / licence reference",s.nasiaReference)+
    formInput("waecCentreCode","WAEC centre code (if assigned)",s.waecCentreCode)+
    '</div><fieldset class="gh-levels"><legend>Which school levels do you operate?</legend>'+
    levelsForSchool().map(x=>'<label class="gh-check"><input type="checkbox" name="levels" value="'+x[0]+'"'+((profile.levels||[]).includes(x[0])?' checked':'')+'> '+esc(x[1])+'</label>').join("")+
    '</fieldset>'+
    ((legacySchool()||seniorSchool())?'<section class="panel pad" aria-label="WASSCE 2027 evidence activation">'+
    '<h5>WASSCE 2027 local evidence pilot</h5>'+
    detail('Off by default. Before activation, the school must document a lawful processing and retention policy and its internal approval. This is not approval from WAEC or the Data Protection Commission.')+
    '<label class="gh-check"><input type="checkbox" name="cassPilotEnabled"'+
       (profile.cassPilot?.enabled===true?' checked':'')+'> Enable the school-only CASS evidence register for SHS leadership</label>'+
    '<div class="form-grid">'+
    formInput("cassPolicyReference","School privacy and retention policy reference",profile.cassPilot?.policyReference||"",
      "At least 12 characters. Keep the approved policy in the school’s records.")+
    formInput("cassApprovalReference","School management approval reference",profile.cassPilot?.approvalReference||"",
      "At least 12 characters. Enter the decision or minute reference; this is self-attested.")+
    '</div></section>':'')+
    detail('The Ghana profile does not overwrite existing class lists, grading schemes, fee records or school permissions. Public-sector billing restrictions require a separately approved policy rollout.')+
    '</section>';
}
function referencesFor(level){return reference.filter(x=>(x.levels||[]).includes(level));}
function linkOptions(level,selected){return '<option value="">Choose official source</option>'+referencesFor(level).map(x=>'<option value="'+esc(x.url)+'"'+(selected===x.url?' selected':'')+'>'+esc(x.label)+'</option>').join("");}
function curriculumTab(){
  const list=profile.curriculumBindings||[];
  const subjects=academicAlignment.subjects||[];
  const mapped=new Set(list.filter(x=>x.reviewed).map(x=>String(x.subjectCode).trim().toLowerCase()));
  const unmapped=subjects.filter(s=>!mapped.has(String(s.code).trim().toLowerCase()));
  return '<section class="panel pad gh-panel"><h4>Curriculum reference register</h4>'+
    detail('Map your existing subject codes to a real NaCCA publication. The system retains the source and review status. It does not invent standards or change lesson plans automatically.')+
    (academicAlignment.unavailable?
      '<div class="gh-caution" role="status"><strong>Live subject alignment temporarily unavailable</strong>'+
      '<p>Coverage counts will appear after the certified school academic service is active.</p></div>':
      '<div class="gh-caution"><strong>Existing subjects not yet linked to a reviewed source: '+esc(unmapped.length)+'</strong>'+
      '<p>'+esc(unmapped.slice(0,12).map(x=>x.name+' ('+x.code+')').join(', ')||'All currently listed subjects have at least one school-reviewed source.')+
      (unmapped.length>12?' and '+esc(unmapped.length-12)+' more.':'')+'</p>'+
      '<p>Reference coverage is advisory. A subject may require different sources by class level and academic year.</p></div>')+
    '<div class="gh-table-wrap"><table><thead><tr><th>Level</th><th>Subject code</th><th>Reference</th><th>Edition</th><th>School review</th><th></th></tr></thead><tbody>'+
    list.map((x,i)=>'<tr><td>'+esc(x.level)+'</td><td>'+esc(x.subjectCode)+'</td><td><a href="'+esc(x.sourceUrl)+'" target="_blank" rel="noopener noreferrer">Open reference</a></td><td>'+esc(x.edition||"Unspecified")+'</td><td>'+badge(x.reviewed,x.reviewed?"Reviewed internally":"Review needed")+'</td><td><button class="button ghost small" data-remove-curr="'+i+'">Remove</button></td></tr>').join("")+
    '</tbody></table></div>'+
    '<h5>Add a curriculum reference</h5><div class="form-grid three">'+
    '<label class="field"><span>Education level</span><select id="ghCurrLevel">'+choices(levelsForSchool(),profile.levels?.[0]||"PRIMARY")+'</select></label>'+
    '<label class="field"><span>Existing school subject</span>'+
    (subjects.length?'<select id="ghCurrSubject"><option value="">Choose active subject</option>'+
      subjects.map(x=>'<option value="'+esc(x.code)+'">'+esc(x.name+' ('+x.code+')')+'</option>').join('')+'</select>':
      '<input id="ghCurrSubject" maxlength="60" placeholder="Add subjects in Academics first">')+'</label>'+
    '<label class="field"><span>Curriculum edition / year</span><input id="ghCurrEdition" maxlength="70" placeholder="As printed in the publication"></label>'+
    '<label class="field full"><span>Official published source</span><select id="ghCurrSource">'+linkOptions(profile.levels?.[0]||"PRIMARY","")+'</select></label>'+
    '</div><label class="gh-check"><input type="checkbox" id="ghCurrReviewed"> I checked this reference against the official source</label>'+
    '<div class="button-row"><button class="button secondary" id="ghAddCurr">Add reference</button></div></section>';
}
function componentSignature(components){
  if(!Array.isArray(components)||!components.length)return "";
  return components.map(c=>String(c.name||"").trim().toLowerCase().replace(/\s+/g," ")+
    ":"+Number(c.weight||0).toFixed(2)).sort().join("|");
}
function liveAssessmentSchemes(){
  const schemes=academicAlignment.schemes||[];
  const recorded=profile.assessmentPolicies||[];
  if(academicAlignment.unavailable)return '<div class="gh-caution" role="status">The certified academic comparison is not available yet. Recorded policies remain accessible, but their weights are not being compared to live school scores.</div>';
  if(!schemes.length)return '<p class="help-text">No active assessment schemes were returned from the school Academics workspace.</p>';
  return '<h5>Live assessment scheme cross-check</h5>'+
    detail('These components and totals come from the school’s current Edusentia assessment schemes. The recorded policy above is only a documented reference, not a scoring change.')+
    '<div class="gh-table-wrap"><table><thead><tr><th>Active scheme</th><th>Actual components</th><th>Total weight</th><th>Recorded policy comparison</th></tr></thead><tbody>'+
    schemes.map(s=>{
      const weights=Number(s.weight_total||0);
      const signature=componentSignature(s.components);
      const sameName=recorded.filter(p=>String(p.label).trim().toLowerCase()===String(s.name).trim().toLowerCase());
      const exact=sameName.filter(p=>signature&&componentSignature(p.components)===signature);
      let message='No recorded policy with this scheme name';
      let matched=false;
      if(sameName.length){
        if(exact.some(p=>p.state==="internally_reviewed")){
          message='Component weights match an internally reviewed policy';matched=true;
        }else if(exact.length){
          message='Component weights match a draft policy; review pending';
        }else message='Component names or weights differ from recorded policy';
      }
      return '<tr><td>'+esc(s.name)+'</td><td>'+
        esc((s.components||[]).map(c=>c.name+' '+c.weight+'%').join(', ')||'No components')+
        '</td><td>'+badge(Math.abs(weights-100)<.001,weights+'%')+'</td><td>'+
        badge(matched,message)+'</td></tr>';
    }).join('')+'</tbody></table></div>'+
    detail('Matching component weights does not establish that a policy applies to this class level, academic year or subject. School leadership must confirm applicability before using the comparison to support decisions.');
}
function assessmentsTab(){
  return '<section class="panel pad gh-panel"><h4>Assessment policy register</h4>'+
    detail('Assessment weights vary by applicable level, curriculum, cohort and school policy. Never assume one percentage formula is mandatory across all schools.')+
    '<div class="gh-records">'+(profile.assessmentPolicies||[]).map((x,i)=>'<article class="gh-record"><div><strong>'+esc(x.label)+'</strong> '+badge(x.state==="internally_reviewed",x.state==="internally_reviewed"?"Internally reviewed":"Draft")+'<p>'+esc(x.level)+' · '+esc(x.academicYear)+' · '+x.components.map(c=>esc(c.name)+' '+esc(c.weight)+'%').join(' + ')+'</p><small><a href="'+esc(x.sourceUrl)+'" target="_blank" rel="noopener noreferrer">Reference</a></small></div><button class="button ghost small" data-remove-policy="'+i+'">Remove</button></article>').join("")+'</div>'+
    '<h5>Record a reviewed school assessment policy</h5><div class="form-grid">'+
    '<label class="field"><span>Education level</span><select id="ghPolLevel">'+choices(levelsForSchool(),profile.levels?.[0]||"PRIMARY")+'</select></label>'+
    '<label class="field"><span>Academic year / cohort</span><input id="ghPolYear" placeholder="e.g., 2026/2027" maxlength="40"></label>'+
    '<label class="field"><span>Policy name</span><input id="ghPolName" placeholder="School approved scheme" maxlength="100"></label>'+
    '<label class="field"><span>Component weights</span><input id="ghPolWeights" placeholder="Classwork:40, Examination:60" maxlength="300"><small>Example format only. Enter the actual approved weights, totalling 100%.</small></label>'+
    '<label class="field full"><span>Supporting source URL (HTTPS)</span><input id="ghPolSource" type="url" placeholder="https://..." maxlength="500"></label>'+
    '<label class="field"><span>Internal review status</span><select id="ghPolState">'+choices([["draft","Draft"],["internally_reviewed","Internally reviewed by school"]],"draft")+'</select></label>'+
    '</div><div class="button-row"><button id="ghAddPolicy" class="button secondary">Add assessment policy</button></div>'+
    detail('Recording a policy does not modify score calculations. School leadership must validate and apply its matching scheme in Academics before using it for official reporting.')+
    liveAssessmentSchemes()+'</section>';
}
function evidenceTab(){
  const records=new Map((profile.evidence||[]).map(x=>[x.key,x]));
  return '<section class="panel pad gh-panel"><h4>School inspection and compliance evidence</h4>'+
    detail('Track local preparation for GES administration, NaSIA inspection, WAEC candidate records and NTC professional development. “Documented” means entered by your school, not verified by an external regulator.')+
    '<div class="gh-evidence-list">'+evidenceKeys.map(key=>{
      const x=records.get(key)||{};
      return '<div class="gh-evidence-item" data-evidence-key="'+esc(key)+'"><div class="gh-evidence-head"><strong>'+esc(TASKS[key]||key)+'</strong>'+
        '<select aria-label="Evidence status for '+esc(TASKS[key]||key)+'" data-evidence="status">'+choices(STATUS,x.status||"not_started")+'</select></div>'+
        '<div class="form-grid three"><label class="field"><span>Evidence notes</span><input data-evidence="note" maxlength="400" value="'+esc(x.note||"")+'" placeholder="What is ready or missing?"></label>'+
        '<label class="field"><span>Document link (HTTPS)</span><input data-evidence="referenceUrl" maxlength="500" value="'+esc(x.referenceUrl||"")+'" placeholder="Optional secure reference"></label>'+
        '<label class="field"><span>Review due date</span><input data-evidence="dueOn" type="date" value="'+esc(x.dueOn||"")+'"></label></div></div>';
    }).join("")+'</div></section>';
}
function examsTab(){
  const rows=examReadiness?.rows||[];
  return '<section class="panel pad gh-panel"><h4>Term report readiness for examination preparation</h4>'+
    (examReadiness?.unavailable?'<div class="gh-caution" role="status">The report-readiness service is not yet available. The other Ghana Standards sections remain usable. Reopen this workspace to retry.</div>':'')+
    detail('This view compares active class enrolments with published internal term reports. It is useful for identifying missing school records, but it does not determine BECE/WASSCE eligibility or verify three-year WAEC continuous assessment (CASS).')+
    (!rows.length?(examReadiness?.unavailable?'':'<p class="help-text">No active term or class records were found. Activate an academic term under Academics and enrol students before checking report completeness.</p>'):
      '<div class="gh-table-wrap"><table><thead><tr><th>Class</th><th>Current term</th><th>Active enrolments</th><th>Published reports</th><th>Potential gap</th></tr></thead><tbody>'+
      rows.map(x=>'<tr><td>'+esc(x.class_name)+'</td><td>'+esc(x.term_name)+'</td>'+
        '<td>'+esc(x.enrolled)+'</td><td>'+esc(x.published)+'</td>'+
        '<td>'+esc(Math.max(0,Number(x.enrolled||0)-Number(x.published||0)))+'</td></tr>').join('')+
      '</tbody></table></div>')+
    (examReadiness?.truncated?'<p class="help-text">Only the first 200 class-term rows are included. Request a scoped export for larger school populations.</p>':'')+
    '<div class="button-row"><button type="button" id="ghExamExport" class="button secondary"'+(examReadiness?.unavailable?' disabled':'')+'>Export aggregate CSV</button></div>'+
    ((legacySchool()||seniorSchool())&&profile.levels?.includes("SHS")?
      '<h5>WASSCE-SC 2027: three-year CASS evidence review</h5>'+
      detail('For the 2027 school-candidate cohort only. School staff must independently verify WAEC portal records; Edusentia does not determine exam eligibility.')+
      '<ul><li>Full Form 1–3 programme in a recognised public or private SHS</li>'+
      '<li>Continuous Assessment Scores for every applicable term or semester, Form 1–3</li>'+
      '<li>Four core and three or four elective CASS subjects under the September 2026 WAEC notice</li>'+
      '<li>Verified transfer authorisation and previous-school CASS where applicable</li>'+
      '<li>Review candidate biodata and previous WASSCE-SC attempts under the official notice</li></ul>'+
      '<p><a href="https://stpshs.waecgh.org/index.html" target="_blank" rel="noopener noreferrer">Official WAEC Student Transcript Portal guidance</a></p>':'')+
    ((legacySchool()||!seniorSchool())&&profile.levels?.includes("JHS")?
      '<h5>BECE: Junior High assessment preparation</h5>'+
      detail('Verify JHS 3 candidate registration and school continuous-assessment records. WAEC describes a 30% internal and 70% external examination contribution. The report-count table above is not a BECE eligibility check.')+
      '<p><a href="https://waecgh.org/home/bece-school/" target="_blank" rel="noopener noreferrer">Official WAEC BECE school information</a></p>':'')+
    '<h5>For school leadership</h5>'+
    detail('Review subject-level results, validate candidate biodata and check applicable WAEC notices separately. Current-term counts cannot establish historical Form 1–3 CASS completeness or school candidate registration eligibility.')+
    '<a href="https://waecgh.org/2026/09/04/important-notice-2/" target="_blank" rel="noopener noreferrer">Read WAEC candidate and CASS guidance</a>'+
    '</section>';
}
function exportExams(){
  const rows=examReadiness?.rows||[];
  const values=[["Class","Term","Active enrolments","Published term reports","Potential gap"]].concat(
    rows.map(x=>[x.class_name,x.term_name,x.enrolled,x.published,Math.max(0,Number(x.enrolled||0)-Number(x.published||0))]));
  const csv=values.map(row=>row.map(v=>{
    const raw=String(v??"");
    // A malicious school-entered class name must not execute as a formula in Excel.
    const safe=/^\s*[=+\-@]/.test(raw)?"'"+raw:raw;
    return '"'+safe.replace(/"/g,'""')+'"';
  }).join(",")).join("\r\n")+"\r\n";
  const u=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));
  const a=document.createElement("a");a.href=u;a.download="edusentia-school-term-report-readiness.csv";a.click();
  setTimeout(()=>URL.revokeObjectURL(u),500);
}
function officialTab(){
  return '<section class="panel pad gh-panel"><h4>Official source directory</h4>'+detail('Use these regulatory sources to verify the guidance applicable to your school and academic year.')+
  '<div class="gh-resources">'+reference.map(x=>'<a href="'+esc(x.url)+'" target="_blank" rel="noopener noreferrer"><strong>'+esc(x.label)+'</strong><small>'+esc((x.levels||[]).join(', '))+'</small></a>').join("")+'</div>'+
  '<div class="button-row"><button class="button secondary" id="ghExport">Export school readiness JSON</button></div>'+
  detail('Export is for internal school review. It is not a WAEC CASS upload, NaSIA SLIMS submission, NTC licence check, or government certification.')+'</section>';
}
function recordTab(){
  if(tab==="school")return profileTab();
  if(tab==="curriculum")return curriculumTab();
  if(tab==="assessment")return assessmentsTab();
  if(tab==="evidence")return evidenceTab();
  if(tab==="exams")return examsTab();
  return officialTab();
}
function stats(){
  if(!metrics)return '';
  const m=metrics.metrics||{},g=metrics.configured||{};
  return '<div class="gh-stats">'+[
    ["Students",m.students||0],["Teachers",m.teachers||0],["Classes",m.classes||0],
    ["Assessment schemes",m.assessment_schemes||0],["Grading scales",m.grading_scales||0],
    ["Evidence documented",String(g.evidenceDocumented||0)+"/"+String(g.evidenceTotal||11)]
  ].map(x=>'<div class="gh-stat"><strong>'+esc(x[1])+'</strong><span>'+esc(x[0])+'</span></div>').join('')+'</div>';
}
function draw(){
  const content=el("content");if(!content||!profile)return;
  const nav=[["school","School setup"],["curriculum","Curriculum"],["assessment","Assessments"],["evidence","Inspection evidence"],["exams","Exam records"],["sources","Official sources"]];
  const stage=(profile.ownership!=="unconfigured"&&profile.levels?.length)?'School profile saved':'School profile incomplete';
  content.innerHTML='<div class="page-head"><div><h3>Ghana School Standards</h3><p>'+(legacySchool()?'One workspace for government and private schools, Nursery through SHS.':'School profile, curriculum and assessment standards.')+'</p></div></div>'+
    '<div class="gh-intro"><div><strong>'+esc(stage)+'</strong><p>School records are private to your institution. Leadership can review standards without accessing learner medical or personal records.</p></div>'+
    '<span class="gh-chip">'+esc(canWrite()?"System administrator":"Read-only school leadership")+'</span></div>'+
    stats()+notice()+
    '<div class="gh-tabs" role="tablist" aria-label="Ghana standards sections">'+nav.map(x=>'<button type="button" role="tab" aria-selected="'+(x[0]===tab)+'" class="'+(x[0]===tab?'active':'')+'" data-gh-tab="'+x[0]+'">'+esc(x[1])+'</button>').join('')+'</div>'+
    '<form id="ghForm" novalidate>'+recordTab()+
    '<div class="gh-actions"><div id="ghanaStatus" role="status" aria-live="polite"></div>'+
    (canWrite()&&tab!=="sources"?'<button type="submit" class="button primary" id="ghSave">Save school standards</button>':'')+'</div></form>';
  content.querySelectorAll('[data-gh-tab]').forEach(b=>b.onclick=()=>{
    if(canWrite()&&(tab==="school"||tab==="evidence"))collect();
    tab=b.dataset.ghTab;draw();
  });
  content.querySelectorAll('[data-remove-curr]').forEach(b=>b.onclick=()=>{profile.curriculumBindings.splice(Number(b.dataset.removeCurr),1);draw()});
  content.querySelectorAll('[data-remove-policy]').forEach(b=>b.onclick=()=>{profile.assessmentPolicies.splice(Number(b.dataset.removePolicy),1);draw()});
  const currLevel=el("ghCurrLevel");
  if(currLevel)currLevel.onchange=()=>{el("ghCurrSource").innerHTML=linkOptions(currLevel.value,"")};
  if(el("ghAddCurr"))el("ghAddCurr").onclick=addCurriculum;
  if(el("ghAddPolicy"))el("ghAddPolicy").onclick=addPolicy;
  if(el("ghExport"))el("ghExport").onclick=exportJson;
  if(tab==="exams" && window.EdusentiaSHS?.eligible())window.EdusentiaSHS.examPanel(content);
  if(el("ghExamExport"))el("ghExamExport").onclick=exportExams;
  if(el("ghForm"))el("ghForm").onsubmit=async e=>{e.preventDefault();await save()};
  if(!canWrite())content.querySelectorAll('#ghForm input,#ghForm select,#ghForm button:not(#ghExport):not(#ghExamExport)').forEach(x=>x.disabled=true);
}
function addCurriculum(e){
  e.preventDefault();
  const level=el("ghCurrLevel").value,subjectCode=el("ghCurrSubject").value.trim(),
    sourceUrl=el("ghCurrSource").value,edition=el("ghCurrEdition").value.trim();
  if(!profile.levels?.includes(level))return msg("Enable this level under School setup first.","error");
  if(!subjectCode||!sourceUrl)return msg("Enter the subject code and choose a real curriculum source.","error");
  profile.curriculumBindings.push({level,subjectCode,sourceUrl,edition,reviewed:el("ghCurrReviewed").checked,note:""});
  draw();msg("Reference added locally. Save school standards to keep it.","success");
}
function addPolicy(e){
  e.preventDefault();
  const level=el("ghPolLevel").value,label=el("ghPolName").value.trim(),
    academicYear=el("ghPolYear").value.trim(),sourceUrl=el("ghPolSource").value.trim(),
    state=el("ghPolState").value;
  if(!profile.levels?.includes(level))return msg("Enable this level under School setup first.","error");
  if(!label||!academicYear||!sourceUrl)return msg("Enter a policy name, academic year and HTTPS supporting source.","error");
  const components=el("ghPolWeights").value.split(",").map(v=>v.trim()).filter(Boolean).map(v=>{
    const match=v.match(/^(.+):\s*(\d+(?:\.\d+)?)$/);
    return match?{name:match[1].trim(),weight:Number(match[2])}:null;
  });
  if(!components.length||components.some(x=>!x||x.weight<=0)||Math.abs(components.reduce((s,x)=>s+x.weight,0)-100)>.001)
    return msg("Use Name:Weight pairs separated by commas, with weights totalling exactly 100%.","error");
  profile.assessmentPolicies.push({level,label,academicYear,sourceUrl,state,components,note:""});
  draw();msg("Assessment policy added locally. Save to keep it.","success");
}
function collect(){
  if(tab==="school"){
    const f=new FormData(el("ghForm"));
    profile.ownership=String(verifiedSector()||f.get("ownership")||"unconfigured");
    profile.levels=f.getAll("levels").map(String);
    profile.school=Object.fromEntries(["region","district","circuit","gesCode","emisCode","nasiaReference","waecCentreCode"].map(k=>[k,String(f.get(k)||"").trim()]));
    profile.cassPilot={
      enabled:f.has("cassPilotEnabled"),
      policyReference:String(f.get("cassPolicyReference")||"").trim(),
      approvalReference:String(f.get("cassApprovalReference")||"").trim()
    };
  }
  if(tab==="evidence"){
    profile.evidence=[...el("ghForm").querySelectorAll("[data-evidence-key]")].map(row=>({
      key:row.dataset.evidenceKey,
      status:row.querySelector('[data-evidence="status"]').value,
      note:row.querySelector('[data-evidence="note"]').value,
      referenceUrl:row.querySelector('[data-evidence="referenceUrl"]').value,
      dueOn:row.querySelector('[data-evidence="dueOn"]').value
    }));
  }
}
async function save(){
  if(working||!canWrite())return;
  working=true;const button=el("ghSave");if(button)button.disabled=true;
  try{
    collect();
    const result=await api().saveGhanaProfile(profile.revision,profile);
    profile=result.profile;
    if(P.state?.boot?.tenant?.settings)P.state.boot.tenant.settings.ghana_standards=profile;
    // A secondary counter refresh must never falsely report that a committed
    // profile save failed. Revisit counters on the next navigation if offline.
    const latest=await api().ghanaReadiness().catch(()=>null);
    if(latest)metrics=latest;
    draw();msg("School standards saved successfully.","success");
    P.notifyAction("School standards saved",latest?"Profile and readiness settings updated.":"Profile saved. Readiness counts will refresh when connected.","success");
  }catch(e){msg(e.message||"Could not save school configuration.","error")}
  finally{working=false;if(el("ghSave"))el("ghSave").disabled=false}
}
function exportJson(){
  const json=JSON.stringify({exportedAt:new Date().toISOString(),profile,readiness:metrics,
    notice:"Internal school records. Not a regulator submission or certificate."},null,2);
  const u=URL.createObjectURL(new Blob([json],{type:"application/json"}));
  const a=document.createElement("a");a.href=u;a.download="edusentia-ghana-school-readiness.json";a.click();
  setTimeout(()=>URL.revokeObjectURL(u),500);
}
async function render(){
  const content=el("content");if(!content)return;
  content.innerHTML='<div class="page-head"><div><h3>Ghana School Standards</h3><p>Preparing your school readiness workspace</p></div></div>'+ P.loading("Loading Ghana School Standards",{layout:"page"});
  try {
    const [result,readiness,exams,alignment]=await Promise.all([
      api().ghanaProfile(),api().ghanaReadiness(),
      api().ghanaExamReadiness().catch(()=>({rows:[],unavailable:true})),
      api().ghanaAcademicAlignment().catch(()=>({subjects:[],schemes:[],unavailable:true}))
    ]);
    profile=result.profile;reference=result.references||[];evidenceKeys=result.evidenceKeys||[];
    metrics=readiness;examReadiness=exams;
    // Reject the previous API's unrelated foundation-table comparison.
    academicAlignment=String(alignment?.notice||"").includes("certified academic records")
      ?alignment:{subjects:[],schemes:[],unavailable:true};
    draw();
  }catch(e){
    content.innerHTML='<div class="page-head"><h3>Ghana School Standards</h3></div>'+
      '<section class="panel pad"><h4>Cannot open school standards</h4><p>'+esc(e.message||"Service unavailable")+'</p><button class="button secondary" id="ghRetry">Retry</button></section>';
    if(el("ghRetry"))el("ghRetry").onclick=render;
  }
}
P.registerView({id:"ghana_standards",label:"Ghana School Standards",icon:"▧",
  subtitle:"National curriculum, school profiles and regulatory readiness",
  roles:["system_admin","principal"],render});
window.EdusentiaGhanaReadiness=Object.freeze({render});
})();
