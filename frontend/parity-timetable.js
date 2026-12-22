(() => {
  "use strict";
  const P=window.EdusentiaParity;if(!P)return;
  const {registerView,api,certified,role,esc,status,formatDate,formatDateTime,formatAmount,loading,empty,pageError,byId,friendly,currentRole,isSystemAdmin,modal,openModal,closeModal,formValues,optionRows,yesNo,showMessage,downloadBlob,safeName,sha256,csvParse,academicConfig}=P;
  // ---------- Timetable ----------
  async function renderTimetable(){
    byId("content").innerHTML=`<div class="page-head"><div><h3>Timetable</h3><p>Certified class timetable console with collision and assignment enforcement.</p></div></div>${loading("Loading timetable controls")}`;
    try{
      const teacher=["class_teacher","subject_teacher"].includes(currentRole());
      const profile=teacher?await certified("get_my_teacher_profile",{}):null;
      const pending=window.EdusentiaShell.state.teacherTimetable;
      delete window.EdusentiaShell.state.teacherTimetable;
      const config=await academicConfig(),years=Array.isArray(config?.academic_years)?config.academic_years:[],classes=teacher?await window.EdusentiaTeacherClasses(profile):Array.isArray(config?.classes)?config.classes:[],defaultYear=years.find(x=>x.is_active)?.id||years[0]?.id||"",defaultClass=classes.find(c=>teacher&&c.id===pending)?.id||classes[0]?.id||"";
      if(!defaultYear||!defaultClass){
        byId("content").innerHTML=`<div class="page-head"><div><h3>Timetable</h3><p>Class teaching schedule</p></div></div><section class="panel pad">${empty("No accessible class is available for the timetable.")}</section>`;
        return;
      }
      byId("content").innerHTML=`<div class="page-head"><div><h3>Class Timetable</h3><p>View the timetable for your accessible classes.</p></div></div>
        <section class="panel"><form id="timetableSelector" class="toolbar"><select id="timetableYear" required>${optionRows(years,"id","name",defaultYear)}</select><select id="timetableClass" required>${optionRows(classes,"id","name",defaultClass)}</select><button class="button secondary" type="submit">Load timetable</button></form><div id="timetableResults">${loading("Loading timetable")}</div></section>`;
      byId("timetableSelector").onsubmit=e=>{e.preventDefault();loadTimetable();};
      byId("timetableYear").onchange=loadTimetable;
      byId("timetableClass").onchange=loadTimetable;
      if(isSystemAdmin())byId("timetableSelector").academicTerms=config.terms||[];
      if(teacher)byId("timetableResults").ownerTeacher=profile?.teacher?.id||"";
      await loadTimetable();
    }catch(error){byId("content").innerHTML=pageError(error);}
  }
  function roomNotes(notes){
    const match=/^Room: ([^\r\n]+)(?:\r?\n|$)/.exec(notes||"");
    return {room:match?.[1]||"",notes:(notes||"").slice(match?.[0].length||0)};
  }
  function teacherSchedule(box,data,entries){
    const names=["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"];
    const number=e=>names.findIndex((n,i)=>n.toLowerCase()===String(e.day_of_week).trim().toLowerCase()||Number(e.day_of_week)===i+1);
    const today=(new Date().getDay()+6)%7;
    const days=names.map((name,i)=>({name,i,lessons:entries.filter(e=>number(e)===i).sort((a,b)=>String(a.period_start).localeCompare(String(b.period_start)))})).filter(d=>d.i<5||d.lessons.length);
    const extra=entries.filter(e=>number(e)<0);
    if(extra.length)days.push({name:"Other",i:7,lessons:extra});
    const first=days.find(d=>d.i===today&&d.lessons.length)||days.find(d=>d.lessons.length)||days[0];
    box.innerHTML=`<section class="gw teacher-week"><div class="tw-heading"><strong>${esc(data.class?.name||"Class")} · ${esc(data.academic_year?.name||"")}</strong><span>${entries.length} ${entries.length===1?"period":"periods"}</span></div>
      <div class="gw-tabs" aria-label="Teaching day">${days.map(d=>`<button type="button" aria-label="${d.name}">${d.name.slice(0,3)}${d.i===today?'<small>Today</small>':""}</button>`).join("")}</div>
      <div class="tw-day" aria-live="polite"></div></section>`;
    const buttons=box.querySelectorAll(".gw-tabs button");
    function show(day){
      buttons.forEach((b,i)=>b.setAttribute("aria-pressed",String(days[i]===day)));
      box.querySelector(".tw-day").innerHTML='<h3>'+day.name+'</h3>'+ (day.lessons.map((e,i)=>{
        const color=["blue","purple","green","orange","cyan","pink"][(day.i+i)%6];
        return `<article class="gw-period ${color}"><span class="gw-symbol ${color}"><svg class="gw-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M12 6Q7 3 2 5v15q5-2 10 1 5-3 10-1V5q-5-2-10 1v15"/></svg></span><span><strong>${esc(e.subject_name)}</strong>
          <small><svg class="gw-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/></svg> ${esc(String(e.period_start).slice(0,5))} – ${esc(String(e.period_end).slice(0,5))}</small>${e.notes?'<small>'+esc(e.notes)+'</small>':""}</span><span>${esc(e.teacher_name||"")}</span></article>`;
      }).join("")||'<p class="muted">No lessons scheduled for '+day.name+'.</p>');
    }
    buttons.forEach((b,i)=>b.onclick=()=>show(days[i]));
    show(first);
  }
  async function loadTimetable(){
    const box=byId("timetableResults"),year=byId("timetableYear")?.value,clazz=byId("timetableClass")?.value;if(!box||!year||!clazz)return;
    const request=box.request=Symbol();
    box.innerHTML=loading("Loading timetable");
    try{
      const data=await certified("get_class_timetable_console",{target_academic_year_id:year,target_class_id:clazz}),entries=Array.isArray(data?.entries)?data.entries.filter(e=>box.ownerTeacher===undefined||(box.ownerTeacher&&e.teacher_id===box.ownerTeacher)):[];
      if(box.ownerTeacher!==undefined)data.can_manage=false;
      if(!box.isConnected||box.request!==request)return;
      if(box.ownerTeacher!==undefined)return teacherSchedule(box,data,entries);
      box.innerHTML=`<div class="panel-header"><div><h3>${esc(data?.class?.name||"Class")} timetable</h3><p>${esc(data?.academic_year?.name||"Academic year")} • ${entries.length} periods</p></div>${data?.can_manage?'<button id="timetableAdd" class="button primary small" type="button">Add period</button>':""}</div>
        ${entries.length?`<div class="table-wrap"><table><thead><tr><th>Day</th><th>Time</th><th>Subject</th><th>Teacher</th><th>Notes</th>${data?.can_manage?"<th>Actions</th>":""}</tr></thead><tbody>${entries.map(e=>`<tr><td>${esc(e.day_of_week)}</td><td>${esc(String(e.period_start||"").slice(0,5))}–${esc(String(e.period_end||"").slice(0,5))}</td><td>${esc(e.subject_name||"")}</td><td>${esc(e.teacher_name||"")}</td><td>${esc(e.notes||"")}</td>${data?.can_manage?`<td><button class="button secondary small" data-timetable-edit="${esc(e.id)}">Edit</button></td>`:""}</tr>`).join("")}</tbody></table></div>`:empty("No timetable periods have been configured.")}`;
      if(isSystemAdmin())box.firstElementChild.schedule={entries,roomNotes};
      byId("timetableAdd")?.addEventListener("click",()=>openTimetableEntry(data,null));
      box.querySelectorAll("[data-timetable-edit]").forEach(b=>b.onclick=()=>openTimetableEntry(data,entries.find(x=>x.id===b.dataset.timetableEdit)));
    }catch(error){if(box.request===request)box.innerHTML=pageError(error);}
  }
  function openTimetableEntry(data,row){
    const subjects=Array.isArray(data?.subjects)?data.subjects:[],teachers=Array.isArray(data?.teachers)?data.teachers:[];
    const split=isSystemAdmin()?roomNotes(row?.notes):{notes:row?.notes};
    openModal(row?"Edit timetable period":"Add timetable period","Subject assignment and teacher collision rules are enforced by the database.",`
      <form id="timetableEntryForm" class="form-stack"><input type="hidden" name="id" value="${esc(row?.id||"")}"><input type="hidden" name="updated_at" value="${esc(row?.updated_at||"")}"><div class="form-grid">
        <label class="field"><span>Day</span><select name="day_of_week">${["Monday","Tuesday","Wednesday","Thursday","Friday"].map(v=>`<option ${row?.day_of_week===v?"selected":""}>${v}</option>`).join("")}</select></label>
        <label class="field"><span>Start</span><input type="time" name="period_start" value="${esc(String(row?.period_start||"08:00").slice(0,5))}" required></label>
        <label class="field"><span>End</span><input type="time" name="period_end" value="${esc(String(row?.period_end||"09:00").slice(0,5))}" required></label>
        <label class="field"><span>Subject</span><select id="timetableSubject" name="subject_id" required>${optionRows(subjects,"id","name",row?.subject_id)}</select></label>
        <label class="field"><span>Teacher</span><select id="timetableTeacher" name="teacher_id" required>${optionRows(teachers,"id","name",row?.teacher_id)}</select></label>
        ${isSystemAdmin()?'<label class="field full"><span>Room</span><input name="room" maxlength="90" value="'+esc(split.room)+'"><small>Changes apply to all terms in this academic year.</small></label>':""}
        <label class="field full"><span>Notes</span><textarea name="notes">${esc(split.notes||"")}</textarea></label>
      </div><p id="timetableEntryMessage" class="form-message hidden" role="alert"></p></form>`,
      '<button id="timetableEntryCancel" class="button ghost" type="button">Cancel</button><button id="timetableEntrySave" class="button primary" type="submit" form="timetableEntryForm">Save period</button>');
    byId("timetableEntryCancel").onclick=closeModal;
    byId("timetableSubject").onchange=()=>{const s=subjects.find(x=>String(x.id)===String(byId("timetableSubject").value));if(s?.assigned_teacher_id)byId("timetableTeacher").value=s.assigned_teacher_id;};
    byId("timetableEntryForm").onsubmit=async e=>{
      e.preventDefault();const button=byId("timetableEntrySave");button.disabled=true;
      try{const v=formValues(e.currentTarget);
        if(isSystemAdmin()){
          // The shared annual register has a notes column. Preserve the free text after the labelled room.
          if(v.room?.trim())v.notes="Room: "+v.room.trim()+(v.notes?"\n"+v.notes:"");
          delete v.room;
        }
        await certified("save_class_timetable_entry",{payload:{...v,academic_year_id:data.academic_year.id,class_id:data.class.id}});closeModal();await loadTimetable();}
      catch(error){showMessage("timetableEntryMessage",friendly(error));}
      finally{button.disabled=false;}
    };
  }

  registerView({id:"timetable",label:"Timetable",icon:"▦",subtitle:"Class timetable, subjects, teachers, and teaching periods",roles:["system_admin","principal","class_teacher","subject_teacher"],feature:"timetable",render:renderTimetable});
})();
