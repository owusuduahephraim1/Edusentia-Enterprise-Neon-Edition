(()=>{
"use strict";
const api=()=>window.EdusentiaApi;
const esc=x=>String(x??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const eligible=()=>{
 const t=window.EdusentiaShell?.state?.boot?.tenant,g=t?.settings?.ghana_standards;
 return t?.institution_type==="senior_high"||g?.schemaVersion===1&&["private","government"].includes(g.ownership)&&Array.isArray(g.levels)&&g.levels.includes("SHS");
};
const name=s=>[s.admission_no,s.first_name,s.last_name].filter(Boolean).join(" ");
const options=(list,key=x=>x.name)=>'<option value="">Select…</option>'+list.map(x=>'<option value="'+esc(x.id)+'">'+esc(key(x))+'</option>').join("");
const select=(label,id,rows,key)=>`<label class="field"><span>${esc(label)}</span><select required name="${id}">${options(rows,key)}</select></label>`;
const choices=xs=>xs.map(x=>({id:x,name:x.replace(/_/g," ")}));
const text=(label,id,attrs="")=>`<label class="field"><span>${label}</span><input name="${id}" ${attrs}></label>`;
const stats=items=>'<div class="sp-stats">'+items.map(([title,n])=>`<div><b>${esc(n)}</b><span>${esc(title)}</span></div>`).join("")+'</div>';
const action=(title)=>`<button type="submit" class="button primary">${title}</button>`;
function paged(node,rows,render){
 let page=0;
 function paint(){
  const i=page*6;
  node.innerHTML=rows.length?rows.slice(i,i+6).map(render).join(""):"<p class='help-text'>No matching records yet.</p>";
  if(rows.length<=6)return;
  node.insertAdjacentHTML("beforeend",`<div class="sp-pages"><button type="button" class="button ghost" ${i?"":"disabled"}>Previous</button><span>${i+1}–${Math.min(i+6,rows.length)} of ${rows.length}</span><button type="button" class="button ghost" ${i+6<rows.length?"":"disabled"}>Next</button></div>`);
  node.querySelectorAll(".sp-pages button").forEach((b,j)=>b.onclick=()=>{page+=j?1:-1;paint()});
 }
 paint();
}
let lastTab="";
function mount(root,d,run){
 const stack=root.querySelector(".institution-academic-stack"),panels=[...stack.children];
 const {programmes,levels,mappings,plans,classes,teachers,years,subjects,students,enrollments,placements,links}=d;
 const get=(list,id)=>list.find(x=>x.id===id)||{};
 const byPlan=p=>get(enrollments,p.programme_enrollment_id);
 const subject=id=>get(subjects,id).name||id;
 const student=id=>name(get(students,id));
 const labels=list=>list.map(x=>esc(x)).filter(Boolean).join(" · ");
 const active=plans.filter(p=>byPlan(p).status==="active");
 const missing=active.filter(p=>p.needs_review||Object.keys(p.subjects).some(id=>!links.some(l=>l.class_id===p.class_id&&l.subject_id===id&&l.teacher_id)));
 stack.classList.add("sp");
 panels[3].remove();
 const head=document.createElement("div");
 head.innerHTML=`<div class="sp-heading"><div><small>SENIOR HIGH SCHOOL</small><h3>Programmes &amp; learning</h3><p>Place learners, plan lessons and review academic progress.</p></div><span>SHS</span></div>
 ${stats([["Programmes",programmes.length],["Active plans",active.length],["Needs review",missing.length]])}
 <div class="sp-tabs">${["Structure","Placement","Teaching","Exam records"].map((t,i)=>`<button type="button" data-step="${i}">${t}</button>`).join("")}</div>`;
 stack.prepend(head);
 const screens=[null,...["place","schedule","exam"].map(k=>{const el=document.createElement("section");el.className="panel pad sp-screen";el.dataset.screen=k;stack.append(el);return el})];
 const [,place,schedule,exam]=screens;
 const programs=programmes.filter(p=>p.active!==false);
 const group=select("Academic year","academic_year_id",years)+select("Programme","programme_id",programs);
 place.innerHTML=`<h4>Student programme assignment</h4><p>Choose a registered student. Core and required subjects are included automatically. For repeaters or transfers, choose the destination year, class and level.</p>
 <form class="form-stack"><div class="form-grid">${select("Student","student_id",students.filter(s=>!s.status||s.status==="active"),name)+group+select("Level","level_id",[])+select("Class","class_id",classes)}</div>
 <div class="sp-options"></div><p class="sp-note">Only use an SHS class. Placing the first learner restricts programme subjects to the learners who take them in this class and year.</p>
 <div class="button-row">${action("Save placement")}</div></form><hr><h4>Study plans</h4>${text("Find a learner","lookup",'type="search" placeholder="Name or admission number"')}<div class="sp-list"></div>`;
 const f=place.querySelector("form"),v=f.elements,box=place.querySelector(".sp-options");
 function update(){
  const pid=v.programme_id.value,yr=v.academic_year_id.value,st=v.student_id.value,lid=v.level_id.value;
  const enrolled=placements.find(x=>x.year_id===yr&&x.student_id===st);
  if(enrolled)v.class_id.value=enrolled.class_id;
  const existing=plans.find(x=>x.enrollment_id===enrolled?.id);
  const pool=new Map();
  for(const row of mappings.filter(x=>x.programme_id===pid&&(!x.level_id||x.level_id===lid)).sort((a,b)=>Number(!!a.level_id)-Number(!!b.level_id)))pool.set(row.subject_id,row);
  box.innerHTML=lid&&pool.size?`<strong>Subject combination</strong><div class="sp-checks">${[...pool.values()].map(m=>{
    const fixed=m.required||m.subject_category==="core";
    return `<label><input type="checkbox" name="choices" value="${esc(m.subject_id)}" ${fixed?"checked disabled":existing?.subjects?.[m.subject_id]?"checked":""}><span>${esc(subject(m.subject_id))}<small>${esc(m.subject_category)}${fixed?" · required":""}</small></span></label>`;
  }).join("")}</div>`:"Choose a programme and level with mapped subjects.";
  f.querySelector("button").disabled=!lid||!pool.size;
 }
 function sync(){
  v.level_id.innerHTML=options(levels.filter(x=>x.programme_id===v.programme_id.value&&x.active!==false));update();
 }
 v.programme_id.onchange=sync;
 for(const el of [v.student_id,v.academic_year_id,v.level_id])el.onchange=update;
 sync();
 f.onsubmit=ev=>{
   ev.preventDefault();const fd=new FormData(f),payload={...Object.fromEntries(fd),choices:fd.getAll("choices")};
   save(f,"place",payload,"Placement saved");
 };
 function save(form,kind,payload,message){
   const btn=form.querySelector("button");btn.disabled=true;
   run(async()=>{try{await api().shsAction(kind,payload)}finally{btn.disabled=false}},message);
 }
 const list=place.querySelector(".sp-list"),search=place.querySelector("input[type=search]");
 const show=()=>paged(list,enrollments.filter(x=>student(x.student_id).toLowerCase().includes(search.value.toLowerCase())),x=>{
   const plan=plans.find(p=>p.programme_enrollment_id===x.id);
   return `<div class="sp-row"><div><strong>${esc(student(x.student_id))}</strong><p>${labels([get(programmes,x.programme_id).name,get(levels,x.level_id).name,get(classes,plan?.class_id).name,get(years,x.academic_year_id).name])}</p>
   <small>${plan?labels(Object.keys(plan.subjects).map(subject)):"Class placement required"}</small></div><span class="sp-tag">${esc(plan?.needs_review?"Review choices":x.status)}</span>
   ${x.status==="active"?`<button class="button ghost small" data-load="${esc(x.id)}">Review</button>`:""}</div>`;
 });
 search.oninput=show;show();
 list.addEventListener("click",e=>{
   const x=get(enrollments,e.target.dataset.load);if(!x.id)return;
   for(const k of ["student_id","academic_year_id","programme_id"])v[k].value=x[k];
   sync();v.level_id.value=x.level_id||"";update();f.scrollIntoView({block:"center"});
 });
 schedule.innerHTML=`<h4>Teacher &amp; timetable</h4><p>Select a programme to see its placed classes and subjects. A class subject has one assigned teacher. Use Timetable to edit existing lessons.</p><form class="form-stack"><div class="form-grid">
 ${group+select("Class","class_id",[])+select("Subject","subject_id",[])+select("Teacher","teacher_id",teachers)+select("Day","day_of_week",choices(["Monday","Tuesday","Wednesday","Thursday","Friday"]))+text("Start","period_start",'type="time" required')+text("End","period_end",'type="time" required')}</div>
 <p class="sp-note"></p><div class="button-row">${action("Assign teacher and save lesson")}</div></form>`;
 const lesson=schedule.querySelector("form"),w=lesson.elements;
 const scope=()=>active.filter(p=>p.year_id===w.academic_year_id.value&&byPlan(p).programme_id===w.programme_id.value&&!p.needs_review);
 function syncTeacher(){
  const link=links.find(x=>x.subject_id===w.subject_id.value&&x.class_id===w.class_id.value);
  w.teacher_id.value=teachers.find(t=>t.profile_id===link?.teacher_id)?.id||"";
  schedule.querySelector(".sp-note").textContent=link?"Current teacher selected where available. Changes to existing assignments belong in Classes and Subjects.":"Only subjects from confirmed study plans are available.";
 }
 function syncSubjects(){
   const ids=new Set(scope().filter(p=>p.class_id===w.class_id.value).flatMap(p=>Object.keys(p.subjects)));
   w.subject_id.innerHTML=options(subjects.filter(s=>ids.has(s.id)));syncTeacher();
 }
 w.programme_id.onchange=w.academic_year_id.onchange=()=>{w.class_id.innerHTML=options(classes.filter(c=>scope().some(p=>p.class_id===c.id)));syncSubjects()};
 w.class_id.onchange=syncSubjects;w.subject_id.onchange=syncTeacher;syncTeacher();
 lesson.onsubmit=e=>{e.preventDefault();save(lesson,"schedule",Object.fromEntries(new FormData(lesson)),"Teacher and lesson saved")};
 const mapForm=panels[2].querySelector("form");
 mapForm.elements.subject_category.onchange=()=>{mapForm.elements.required.checked=mapForm.elements.subject_category.value==="core"};
 const tabs=[...head.querySelectorAll("button")];
 function open(i){
  lastTab=String(i);
  tabs.forEach((b,j)=>b.setAttribute("aria-pressed",String(i===j)));
  panels.slice(0,3).forEach(p=>p.hidden=i!==0);
  screens.slice(1).forEach((p,j)=>p.hidden=i!==j+1);
  if(i===3&&!exam.children.length)dashboard(exam,d);
 }
 tabs.forEach((b,i)=>b.onclick=()=>open(i));
 open(Number(lastTab||0));
}

function dashboard(host,d){
 const role=window.EdusentiaShell.role(),admin=role==="system_admin";
 if(!eligible()||(!admin&&role!=="principal")){host.replaceChildren();return}
 const assigned=new Set(d.enrollments.map(e=>e.student_id));
 const candidates=d.students.filter(s=>assigned.has(s.id));
 host.innerHTML=`<h4>WASSCE-SC 2027 · CASS review</h4>
 <p>School records only. WAEC determines eligibility and receives official submissions separately.</p>
 <p class="help-text">Only students with an SHS programme assignment appear here. ${admin?"Record evidence and send it to the principal for review.":"Review evidence independently or return it for correction."}</p>
 ${candidates.length?select("Candidate","candidate",candidates,name):"<p>Assign a learner under Academics → SHS Programmes to begin.</p>"}
 <div class="sp-evidence"></div>`;
 const pick=host.querySelector("select"),target=host.querySelector(".sp-evidence");
 if(!pick)return;
 let seq=0;
 async function load(){
  const student_id=pick.value,id=++seq;
  target.textContent=student_id?"Checking school records…":"";
  if(!student_id)return;
  try{
   const {result}=await api().ghanaCassEvidence(student_id,2027);
   if(id!==seq||!host.isConnected)return;
   const rows=result.records,reviewed=rows.filter(r=>r.review_state==="school_reviewed"&&r.evidence_status==="present");
   const plans=d.plans.filter(p=>d.enrollments.some(e=>e.id===p.programme_enrollment_id&&e.student_id===student_id));
   const plan=plans.sort((a,b)=>String(d.years.find(y=>y.id===b.year_id)?.start_date||"").localeCompare(String(d.years.find(y=>y.id===a.year_id)?.start_date||"")))[0];
   const kinds=Object.values(plan?.subjects||{}),core=kinds.filter(k=>k==="core").length,elective=kinds.filter(k=>k==="elective").length;
   target.innerHTML=`${stats([["Reviewed records",reviewed.length],["Awaiting review",rows.filter(r=>r.review_state==="submitted").length],["Missing or incomplete",rows.filter(r=>r.evidence_status!=="present").length]])}
    <p class="sp-note">${result.truncated?"Partial records. Review the full register before proceeding. ":""}${plan?esc(plan.programme_name)+" · "+core+" core · "+elective+" electives":"No individual study plan."}
    ${core===4&&[3,4].includes(elective)?"Check the exact approved subject combination.":"Review the requirement for four core and three or four elective subjects."}</p>
    ${stats([1,2,3].map(n=>["Form "+n+" · reviewed periods",new Set(reviewed.filter(r=>r.form_level===n&&["local_assessment","previous_school_cass"].includes(r.evidence_kind)).map(r=>r.period_code)).size]))}
    <p>Check every term or semester for Forms 1–3, transfer documents, prior attempts, candidate details and WAEC portal confirmation. Counts alone cannot establish completeness.</p>
    <div class="sp-actions"></div><div class="sp-list"></div><p role="status"></p>`;
   const list=target.querySelector(".sp-list"),area=target.querySelector(".sp-actions"),msg=target.querySelector('[role="status"]');
   const send=async(kind,payload)=>{
    if(pick.disabled||seq!==id)return;
    pick.disabled=true;msg.textContent="Saving…";
    try{await api().ghanaCassEvidenceAction(kind,payload);await load()}
    catch(err){msg.textContent=err.message}finally{pick.disabled=false}
   };
   function edit(r,kind){
    const revise=kind==="revise",create=kind==="create";
    area.innerHTML=`<form class="form-stack"><h5>${esc(kind.toUpperCase())} · ${esc(r?.subject_code||"School evidence")}</h5><div class="form-grid">
    ${create?select("Form","form_level",choices(["1","2","3"]))+text("Period code","period_code",'required placeholder="T1" maxlength="32"')+text("Subject code","subject_code",'required placeholder="Use ALL for transfer authorisation" maxlength="40"')+select("Record type","evidence_kind",choices(["local_assessment","previous_school_cass","transfer_authorisation","portal_claim"])):""}
    ${create||revise?select("Evidence status","evidence_status",choices(["present","incomplete","missing","unverified"]))+text("Reference label","reference_label",'required maxlength="100"')+text("Source school code","source_school_code",'maxlength="40"')+text("Notes","notes",'maxlength="300"'):""}
    ${revise||kind==="return"?text("Reason","reason",'required minlength="10" maxlength="300"'):""}</div>
    <div class="button-row">${action(create?"Save draft":kind==="review"?"Confirm independent review":kind==="submit"?"Submit for school review":revise?"Save revision":"Return for correction")}<button type="button" class="button ghost">Cancel</button></div></form>`;
    const form=area.querySelector("form");
    if(create){
     const fields=form.elements;
     fields.evidence_kind.onchange=()=>{
      fields.source_school_code.required=fields.evidence_kind.value==="previous_school_cass";
      const transfer=fields.evidence_kind.value==="transfer_authorisation";
      if(transfer){fields.subject_code.dataset.previous=fields.subject_code.value;fields.subject_code.value="ALL"}
      else if(fields.subject_code.readOnly)fields.subject_code.value=fields.subject_code.dataset.previous||"";
      fields.subject_code.readOnly=transfer;
     };
    }
    if(revise&&r.evidence_kind==="previous_school_cass")form.elements.source_school_code.required=true;
    if(revise)for(const field of form.querySelectorAll("input,select"))field.value=r[field.name]||"";
    form.querySelector('[type="button"]').onclick=reset;
    form.onsubmit=ev=>{
     ev.preventDefault();
     const {reason,...data}=Object.fromEntries(new FormData(form));
     send(kind,create?{student_id,exam_year:2027,data}:{id:r.id,expected_revision:r.revision,reason,...(revise?{data}:{})});
    };
    form.scrollIntoView({block:"nearest"});
   }
   function reset(){
    area.innerHTML=admin?'<button type="button" class="button primary">Add evidence</button>':"";
    if(admin)area.firstChild.onclick=()=>edit(null,"create");
   }
   reset();
   paged(list,rows,r=>{
    const ops=admin?(["draft","returned"].includes(r.review_state)?["revise","submit"]:[]):r.review_state==="submitted"?(r.evidence_status==="present"&&r.reference_label?.trim()?["review","return"]:["return"]):r.review_state==="school_reviewed"?["return"]:[];
    return `<div class="sp-row"><div><strong>Form ${esc(r.form_level)} · ${esc(r.period_code)} · ${esc(r.subject_code)}</strong><p>${esc([r.evidence_kind,r.reference_label,r.source_school_code,r.notes].filter(Boolean).join(" · "))}</p><small>${esc(r.evidence_status)} · ${esc(r.review_state.replace(/_/g," "))}</small></div>${ops.map(op=>`<button type="button" class="button ghost" data-evidence="${esc(r.id)}" data-op="${op}">${op==="review"?"Review":op[0].toUpperCase()+op.slice(1)}</button>`).join("")}</div>`;
   });
   list.addEventListener("click",ev=>{const {op,evidence}=ev.target.dataset;if(op)edit(rows.find(r=>r.id===evidence),op)});
  }catch(err){if(seq===id)target.textContent=err.message+" Check your MFA session and the school’s CASS activation in Ghana School Standards."}
 }
 pick.onchange=load;
}
async function examPanel(content){
 if(!eligible()||!["system_admin","principal"].includes(window.EdusentiaShell.role()))return;
 const host=document.createElement("section");host.className="panel pad sp sp-screen";content.append(host);
 host.innerHTML='<button type="button" class="button primary">Open WASSCE and CASS review</button>';
 host.firstChild.onclick=async()=>{try{dashboard(host,await api().shsPaths())}catch(e){host.textContent=e.message}};
}
window.EdusentiaSHS={mount,eligible,examPanel};
})();
