(() => {
  "use strict";
  if(window.__EDUSENTIA_CLASS_TEACHER_WORKSPACE_PARITY_V1__)return;
  window.__EDUSENTIA_CLASS_TEACHER_WORKSPACE_PARITY_V1__=true;

  const P=window.EdusentiaParity,S=window.EdusentiaShell;
  if(!P||!S)return;
  const {registerView,api,certified,certifiedAllRows,role,esc,formatDate,formatDateTime,status,loading,empty,pageError,byId,friendly,downloadBlob,academicConfig,openModal,closeModal}=P;
  const local={attendance:{},insights:{},history:{},calendar:{}};
  const arr=value=>Array.isArray(value)?value:[];
  const obj=value=>value&&typeof value==="object"&&!Array.isArray(value)?value:{};
  const state=()=>S.state||{};
  const nav=view=>S.navigate?.(view);
  const writable=()=>state().boot?.license?.write_allowed!==false;
  const n=(value,digits=0)=>{const x=Number(value||0);return Number.isFinite(x)?(digits?x.toFixed(digits):String(Math.round(x))):"0";};
  const progress=(done,total)=>{const t=Number(total||0);return t?Math.max(0,Math.min(100,Math.round(Number(done||0)/t*100))):0;};
  const initials=name=>String(name||"Teacher").trim().split(/\s+/).filter(Boolean).slice(0,2).map(x=>x[0]||"").join("").toUpperCase()||"T";
  const currentRoleLabel=()=>({class_teacher:"Class Teacher",subject_teacher:"Subject Teacher"})[role()]||"Teacher";
  const notify=(title,body="",kind="success")=>{
    if(window.EdusentiaNotify){window.EdusentiaNotify(title,body,kind);return;}
    const stack=byId("toastStack");if(!stack){if(kind==="error")alert(title+(body?": "+body:""));return;}
    const node=document.createElement("div");node.className="toast "+kind;node.innerHTML="<strong>"+esc(title)+"</strong>"+(body?"<span>"+esc(body)+"</span>":"");stack.appendChild(node);setTimeout(()=>node.remove(),4500);
  };
  const sectionHead=(title,subtitle,actions="")=>'<div class="page-head"><div><h3>'+esc(title)+'</h3><p>'+esc(subtitle)+'</p></div><div class="page-actions">'+actions+'</div></div>';
  const stat=(tone,icon,label,value)=>'<article class="stat-card"><span class="stat-icon '+esc(tone)+'" aria-hidden="true">'+esc(icon)+'</span><div><span>'+esc(label)+'</span><strong>'+esc(value)+'</strong></div></article>';
  const csv=value=>'"'+String(value??"").replaceAll('"','""')+'"';
  const uniqueSubjectNames=rows=>{const seen=new Set(),out=[];for(const row of arr(rows)){const name=String(row?.subject_name||"").trim(),key=name.toLowerCase();if(name&&!seen.has(key)){seen.add(key);out.push(name);}}return out;};
  const localDateValue=(date=new Date())=>{const offset=date.getTimezoneOffset()*60000;return new Date(date.getTime()-offset).toISOString().slice(0,10);};
  const termDate=term=>{const today=localDateValue();if(term?.start_date&&today<term.start_date)return term.start_date;if(term?.end_date&&today>term.end_date)return term.end_date;return today;};

  function ownTeacherIdentity(session,field){
    const member=session?.membership;
    const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
    if(session?.authenticated!==true || !["class_teacher","subject_teacher"].includes(member?.role) ||
       !uuid.test(member.tenantId) || !uuid.test(session.user?.id))return "";
    const assurance=session.session?.assuranceLevel;
    return '<details><summary>Verify my signed-in account</summary><div class="profile-detail-grid">'+
      field("School code",(globalThis.EdusentiaShell?.displaySchoolCode?.(member.tenantCode)||member.tenantCode))+field("School ID",member.tenantId)+
      field("Teacher account ID",session.user.id)+field("Current role",member.roleLabel||member.role)+
      field("Session assurance",Number(assurance)>=2?"MFA verified":"MFA not confirmed")+
      '</div></details>';
  }

  async function renderTeacherProfile(){
    byId("content").innerHTML=sectionHead("My Teacher Profile","Your official staff details, photograph, qualifications, and current teaching assignments")+loading("Loading teacher profile");
    try{
      const data=await certified("get_my_teacher_profile",{});
      if(!data?.linked){byId("content").innerHTML=sectionHead("My Teacher Profile","Your official staff details, photograph, qualifications, and current teaching assignments")+empty("No linked teacher record. Ask the System Administrator to link your account to a teacher record.");return;}
      const teacher=obj(data.teacher),classes=await window.EdusentiaTeacherClasses(data),subjects=arr(data.subjects),subjectNames=uniqueSubjectNames(subjects);
      const workload=await certified("get_role_workspace",{}).catch(()=>({}));
      let photo="";
      if(teacher.photo_url){try{photo=URL.createObjectURL(await api().downloadStaffPhoto(teacher.photo_url));}catch{}}
      const metric=(label,value)=>'<div class="metric maturity-metric"><span>'+esc(label)+'</span><strong>'+esc(value==null||value===""?"—":value)+'</strong></div>';
      const field=(label,value)=>'<div class="verify-field"><span>'+esc(label)+'</span><strong>'+esc(value==null||value===""?"—":value)+'</strong></div>';
      byId("content").innerHTML=sectionHead("My Teacher Profile","Your official staff details, photograph, qualifications, and current teaching assignments")+
        '<div class="grid two teacher-profile-layout"><section class="panel pad"><div class="teacher-profile-hero">'+
          (photo?'<img src="'+esc(photo)+'" alt="Teacher photograph">':'<span>'+esc(initials(teacher.full_name))+'</span>')+
          '<div><h3>'+esc(teacher.full_name||"Teacher")+'</h3><p>'+esc(teacher.staff_no||"")+(teacher.emis_code?" • EMIS "+esc(teacher.emis_code):"")+'</p><span class="status published">● '+esc(currentRoleLabel())+'</span></div></div>'+
          '<div class="metric-row wrap">'+metric("Assigned classes",Number(data.assigned_class_count||classes.length||0))+metric("Subject assignments",subjectNames.length)+metric("Qualification",teacher.qualification||"—")+'</div>'+
          '<div class="profile-detail-grid">'+field("Date of birth",formatDate(teacher.date_of_birth))+field("Gender",teacher.gender||"—")+field("Telephone",teacher.phone||"—")+field("Email",teacher.email||teacher.profile_email||"—")+field("Specialization",teacher.specialization||"—")+field("Date joined",formatDate(teacher.date_joined))+'</div>'+ownTeacherIdentity(state().session,field)+
        '<div class="teacher-photo-actions">'+
          '<label class="field"><span>Choose photograph</span><input id="myTeacherPhoto" type="file" accept="image/jpeg,image/png,image/webp"></label><div class="button-row"><button class="button primary" id="myTeacherPhotoSave" type="button">Save / replace photo</button>'+(teacher.photo_url?'<button class="button danger" id="myTeacherPhotoRemove" type="button">Remove current photo</button>':"")+'</div>'+
          '</div></section><section class="panel pad"><div class="section-title"><h4>Assigned classes</h4></div><div class="chip-list">'+(classes.map(row=>'<span class="chip">'+esc(row.name||row.class_name||"Class")+'<button class="button secondary small" data-profile-class="'+esc(row.id)+'">View class</button></span>' ).join("")||'<span class="muted">No class-teacher assignment</span>')+'</div>'+
          '</section><section class="panel pad"><div class="section-title"><h4>Subject assignments</h4></div><div class="chip-list">'+(subjects.map(r=>{const group=[...arr(workload.subjects),...arr(workload.classes)].find(c=>c.class_id===r.class_id&&(!c.subject_id||c.subject_id===r.subject_id));return '<span class="chip">'+esc(r.subject_name)+'<small>'+esc(r.class_name)+' • '+esc(group?.student_count??"—")+' learners</small></span>';}).join("")||'<span class="muted">No subject assignment</span>')+'</div></section></div>';
      byId("content").querySelectorAll("[data-profile-class]").forEach(btn=>btn.onclick=()=>{state().studentClassFilter=btn.dataset.profileClass;nav("students");});
      byId("myTeacherPhotoSave")?.addEventListener("click",async()=>{
        const file=byId("myTeacherPhoto")?.files?.[0];if(!file){notify("Choose a photograph first","Select a JPEG, PNG, or WebP image before saving.","warning");return;}
        const button=byId("myTeacherPhotoSave");button.disabled=true;
        try{
          const uploaded=await api().uploadFile(file,"staff-photos",{subfolder:teacher.id});
          const photoPath=String(uploaded?.referencePath||String(uploaded?.objectKey||"").split("/staff-photos/")[1]||"").trim();
          if(!photoPath)throw new Error("The uploaded photograph reference was not returned.");
          await certified("set_teacher_photo",{target_teacher_id:teacher.id,target_photo_url:photoPath,expected_updated_at:teacher.updated_at||null});
          notify("Profile photograph updated");await renderTeacherProfile();
        }catch(error){notify("Photograph not saved",friendly(error),"error");}
        finally{button.disabled=false;}
      });
      byId("myTeacherPhotoRemove")?.addEventListener("click",async()=>{
        const ok=await window.EdusentiaConfirm("Remove your current profile photograph?");if(!ok)return;
        try{await certified("set_teacher_photo",{target_teacher_id:teacher.id,target_photo_url:"",expected_updated_at:teacher.updated_at||null});notify("Profile photograph removed");await renderTeacherProfile();}
        catch(error){notify("Photograph not removed",friendly(error),"error");}
      });
    }catch(error){byId("content").innerHTML=sectionHead("My Teacher Profile","Your official staff details, photograph, qualifications, and current teaching assignments")+pageError(error);}
  }

  const isTeacher=()=>["class_teacher","subject_teacher"].includes(S.role());
  window.EdusentiaTeacherClasses=async profile=>{
    if(!isTeacher())return [];
    profile??=await certified("get_my_teacher_profile",{});
    const classes=new Map();
    for(const item of [...arr(profile.classes),...arr(profile.subjects)]){
      const id=item.class_id||item.id;
      if(id&&!classes.has(id))classes.set(id,{id,name:item.class_name||item.name});
    }
    return [...classes.values()];
  };
  function menu(items){
    const details=document.createElement("details");
    details.className="teacher-menu";
    details.innerHTML='<summary>Manage •••</summary>';
    for(const [label,action] of items){
      const button=document.createElement("button");
      button.type="button";button.textContent=label;
      button.onclick=()=>{details.open=false;action();};
      details.append(button);
    }
    details.onkeydown=e=>{if(e.key==="Escape"){details.open=false;details.firstChild.focus();}};
    return details;
  }
  window.EdusentiaTeacherActions=row=>menu([
    ["View profile",()=>window.EdusentiaTeacherRecord(row.id)],
    ["View history",()=>{local.history.search="";local.history.studentId=row.id;nav("history");}],
    ["View report card",()=>{
      state().reportClassFilter=row.class_id;
      state().teacherReportSearch=row.full_name||[row.first_name,row.middle_name,row.last_name].filter(Boolean).join(" ");
      nav("reports");
    }]
  ]);
  async function learners(item,host){
    try{
      const result=await certifiedAllRows("search_students_v5",{search_text:"",target_class_id:item.class_id,target_status:null,archive_filter:"active"});
      if(!host.isConnected)return;
      const rows=arr(result.rows).filter(r=>r.class_id===item.class_id);
      host.innerHTML='<div class="panel-header"><h3>Class register</h3></div><table><thead><tr><th>Student</th><th>Roll no.</th><th>Status</th><th>Action</th></tr></thead><tbody>'+rows.map(r=>'<tr><td>'+esc(r.full_name||[r.first_name,r.middle_name,r.last_name].filter(Boolean).join(" "))+'</td><td>'+esc(r.roll_number??"—")+'</td><td>'+status(r.status)+'</td><td></td></tr>').join("")+'</tbody></table>';
      host.querySelectorAll("tbody tr").forEach((tr,i)=>tr.lastChild.append(window.EdusentiaTeacherActions(rows[i])));
      paginate(host,rows.length);
    }catch(error){host.innerHTML=pageError(error);}
  }
  const recordLimit=window.EdusentiaShell?.recordPageSize??6;
  function paginate(host,count,index=0){
    if(count<=recordLimit)return;
    const footer=document.createElement("footer"),rows=host.querySelectorAll("tbody tr");
    footer.className="panel-footer";host.append(footer);
    function draw(start){
      rows.forEach((row,i)=>row.hidden=i<start||i>=start+recordLimit);
      footer.innerHTML='<span>Showing '+(start+1)+'–'+Math.min(start+recordLimit,count)+' of '+count+'</span><div class="tw-pager"><button class="button secondary small">Previous</button><button class="button primary small">Next</button></div>';
      const [prev,next]=footer.querySelectorAll("button");
      prev.disabled=!start;next.disabled=start+recordLimit>=count;
      prev.onclick=()=>draw(start-recordLimit);next.onclick=()=>draw(start+recordLimit);
    }
    draw(Math.floor(index/recordLimit)*recordLimit);
  }
  async function renderMyClass(){
    byId("content").innerHTML=sectionHead("My Class","Assigned learners, subjects, and report completion")+loading("Loading class workspace");
    try{
      const data=await certified("get_role_workspace",{}),rows=arr(data?.classes);
      byId("content").innerHTML=sectionHead("My Class","Assigned learners, subjects, and report completion")+
        (rows.length?'<div class="teacher-classes">'+rows.map(item=>{const completion=progress(item.completed_reports,item.expected_reports);return '<section class="panel pad"><div class="panel-header"><div><h3>'+esc(item.class_name||"Class")+'</h3><p>'+Number(item.student_count||0)+' learners • '+Number(item.subject_count||0)+' subjects</p></div><span class="status '+(completion===100?"published":"draft")+'">● '+completion+'% Complete</span></div><div class="metric-row"><div class="metric"><span>Draft or returned</span><strong>'+Number(item.open_reports||0)+'</strong></div><div class="metric"><span>In review</span><strong>'+Number(item.review_reports||0)+'</strong></div><div class="metric"><span>Published</span><strong>'+Number(item.published_reports||0)+'</strong></div></div><div class="progress"><span style="width:'+completion+'%"></span></div><div class="button-row" style="margin-top:15px"><button class="button secondary small" data-workspace-students="'+esc(item.class_id)+'">Students</button><button class="button primary small" data-workspace-reports="'+esc(item.class_id)+'">Report Cards</button></div></section><section class="panel teacher-roster"></section>';}).join("")+'</div>':empty("No assigned class"));
      byId("content").querySelectorAll(".teacher-roster").forEach((host,i)=>learners(rows[i],host));
      byId("content").querySelectorAll("[data-workspace-students]").forEach(button=>button.addEventListener("click",()=>{state().studentClassFilter=button.dataset.workspaceStudents;nav("students");}));
      byId("content").querySelectorAll("[data-workspace-reports]").forEach(button=>button.addEventListener("click",()=>{state().reportClassFilter=button.dataset.workspaceReports;nav("reports");}));
    }catch(error){byId("content").innerHTML=sectionHead("My Class","Assigned learners, subjects, and report completion")+pageError(error);}
  }

  async function renderMySubjects(){
    const root=byId("content"), session=state().session;
    root.innerHTML=loading("Loading subject workspace");
    const marker=root.firstElementChild, live=()=>state().view==="my_subjects"&&session===state().session;
    try{
      const term=arr(state().boot?.terms).find(t=>t.is_active);
      const [data,profile]=await Promise.all([certified("get_role_workspace",{}).catch(()=>({})),certified("get_my_teacher_profile",{})]);
      if(!live()||marker!==root.firstElementChild)return;
      const groups=new Map(),allowed=new Set(S.orderedNavItems().map(o=>o.id));
      for(const item of [...arr(profile.subjects),...arr(data.subjects)]){
        const key=item.class_id+":"+(item.subject_id||item.subject_name);
        groups.set(key,{...groups.get(key),...item});
      }
      const rows=[...groups.values()], host=document.createElement("section");
      host.className="ta-assignments";host.ariaLabel="Assigned subjects";
      root.replaceChildren(host);
      if(!rows.length){host.innerHTML=empty("No teaching assignments for this academic period.");return;}
      const colors=["#165edc","#008265","#7545d4","#bd590a","#c33258","#007796"];
      const pending=new Map();
      function draw(start){
        host.innerHTML='<div class="ta-tiles"></div>';
        const grid=host.firstChild;
        rows.slice(start,start+recordLimit).forEach((r,i)=>{
          const group=arr(data.classes).find(c=>c.class_id===r.class_id),name=r.class_name||group?.class_name||"Assigned class";
          const card=document.createElement("article");
          card.className="ta-tile";card.style.setProperty("--tone",colors[(i+start)%6]);
          card.innerHTML='<header><span>'+vector("book")+'</span><h3>'+esc(r.subject_name||"Subject")+'</h3></header>'+
            '<div class="ta-pad"><strong></strong><div class="ta-meter"><div>Mean score <b>—</b></div><div class="ta-track"><i></i></div></div><div class="td-actions"></div></div>';
          grid.append(card);
          function count(total){card.querySelector("strong").textContent=name+(total==null?"":" · "+total+(Number(total)===1?" learner":" learners"));}
          const size=r.student_count??group?.student_count;
          count(size);
          const actions=card.querySelector(".td-actions");
          function link(id,label,icon){
            if(!allowed.has(id))return;
            const button=document.createElement("button");button.type="button";button.className="button "+(icon?"primary":"secondary");
            button.innerHTML=(icon?vector(icon):"")+label;
            button.onclick=()=>{
              if(!live())return;
              if(id==="sba_scores")state().teacherScoreTarget={...r,teacherTerm:term?.id||""};
              else state().teacherLessonTarget={classId:r.class_id,subject:r.subject_id,term:term?.id,session};
              nav(id);
            };
            actions.append(button);
          }
          link("sba_scores","Enter scores","edit");link("teacher_library","Lessons");
          const extra=[];
          if(allowed.has("reports"))extra.push(["View report cards",()=>{state().reportClassFilter=r.class_id;nav("reports");}]);
          if(allowed.has("timetable"))extra.push(["View timetable",()=>{state().teacherTimetable=r.class_id;nav("timetable");}]);
          if(extra.length){
            const more=menu(extra);more.firstChild.textContent="•••";more.firstChild.setAttribute("aria-label","More actions for "+r.subject_name+" "+name);
            card.querySelector("header").append(more);
          }
          const value=card.querySelector("b");
          if(!term||!r.class_id||!allowed.has("insights")){value.textContent="Unavailable";return;}
          if(!pending.has(r.class_id))pending.set(r.class_id,assignedInsights(profile,[{id:r.class_id,name}],term.id,r.class_id).catch(()=>null));
          value.textContent="Loading…";
          pending.get(r.class_id).then(result=>{
            if(!live()||!card.isConnected)return;
            if(size==null)count(result?.classes[0]?.students);
            const match=result?.subjects.find(s=>s.subject_id&&r.subject_id?s.subject_id===r.subject_id:s.subject_name===r.subject_name);
            const score=match?.average;
            if(!Number.isFinite(score)||score<0||score>100){value.textContent=result?"No scores yet":"Unavailable";return;}
            value.textContent=score.toFixed(1)+"%";card.querySelector("i").style.width=score+"%";
          });
        });
        if(rows.length<=recordLimit)return;
        const footer=document.createElement("footer");
        footer.className="panel-footer";
        footer.innerHTML='<span>Showing '+(start+1)+'–'+Math.min(start+recordLimit,rows.length)+' of '+rows.length+'</span><div class="tw-pager"><button class="button secondary small">Previous</button><button class="button primary small">Next</button></div>';
        host.append(footer);
        footer.querySelectorAll("button").forEach((b,i)=>{
          const next=start+(i?recordLimit:-recordLimit);
          b.disabled=next<0||next>=rows.length;
          b.onclick=()=>{draw(next);host.scrollIntoView({block:"start"});};
        });
      }
      draw(0);
    }catch(error){if(live()&&marker===root.firstElementChild)root.innerHTML=pageError(error);}
  }

  const attendanceStatusOptions=selected=>[["present","Present"],["absent","Absent"],["late","Late"],["excused","Excused"]].map(([value,label])=>'<option value="'+value+'" '+(selected===value?"selected":"")+'>'+label+'</option>').join("");
  const attendanceStatusButtons=row=>[["present","Present"],["absent","Absent"],["late","Late"],["excused","Excused"]].map(([value,label])=>'<button type="button" class="attendance-status-button '+(row.attendance_status===value?"active":"")+'" data-attendance-button="'+esc(row.enrollment_id)+'" data-status="'+value+'" aria-pressed="'+String(row.attendance_status===value)+'">'+label+'</button>').join("");
  function attendanceSelector(id){return byId("attendanceResults")?.querySelector('[data-attendance-enrollment="'+String(id).replaceAll('"','\\"')+'"]');}
  function setAttendanceStatus(id,value){
    const root=byId("attendanceResults"),select=attendanceSelector(id);if(!root||!select)return;select.value=value;
    root.querySelectorAll('[data-attendance-button="'+String(id).replaceAll('"','\\"')+'"]').forEach(button=>{const active=button.dataset.status===value;button.classList.toggle("active",active);button.setAttribute("aria-pressed",String(active));});
    updateAttendanceSummary();
  }
  function updateAttendanceSummary(){
    const root=byId("attendanceResults");if(!root)return;
    const counts={present:0,absent:0,late:0,excused:0,unmarked:0},selects=[...root.querySelectorAll("[data-attendance-enrollment]")];
    selects.forEach(select=>{
      const state=counts[select.value]!==undefined?select.value:"unmarked";
      select.dataset.status=state;
      counts[state]++;
    });
    Object.entries(counts).forEach(([key,value])=>{const el=byId("attendanceCount-"+key);if(el)el.textContent=String(value);});
    const disabled=!writable()||counts.unmarked>0||!selects.length;
    for(const id of ["attendanceSave","attendanceSaveTop"]){const b=byId(id);if(b)b.disabled=disabled;}
    const label=byId("attendanceSaveState");if(label)label.textContent=counts.unmarked?counts.unmarked+" student"+(counts.unmarked===1?"":"s")+" unmarked":"All students marked and ready to save";
  }
  async function loadAttendanceRegister(){
    const root=byId("attendanceResults"),a=local.attendance;if(!root||!a.termId||!a.classId||!a.date)return;
    root.innerHTML=loading("Loading attendance register");
    try{
      const data=await certified("get_class_attendance_register",{target_term_id:a.termId,target_class_id:a.classId,target_date:a.date}),rows=arr(data?.students),opened=Number(data?.days_school_opened||0),marked=Boolean(data?.register?.id);
      if(data?.closed_date){
        root.innerHTML='<div class="panel-header"><div><h3>'+esc(data?.class?.name||"Class Attendance")+'</h3>'+
          '<p>'+esc(formatDate(a.date))+' · No teaching session</p></div></div>'+
          '<div class="panel-body"><div class="attendance-closure-notice"><strong>School closed for this date</strong>'+
          '<p>'+esc(data?.closure?.reason||"Weekend or non-teaching day")+'</p>'+
          '<span>No attendance is required or permitted. This date is excluded from attendance totals.</span></div></div>';
        return;
      }
      root.innerHTML='<div class="panel-header attendance-header"><div><h3>'+esc(data?.class?.name||"Assigned Class")+'</h3><p>'+esc(formatDate(a.date))+' • '+(marked?"Attendance already recorded":"New attendance register")+'</p></div><div class="button-row"><button class="button outline small" id="attendanceAllPresent" type="button" '+(rows.length&&writable()?"":"disabled")+'>Mark all present</button><button class="button primary attendance-desktop-save" id="attendanceSaveTop" type="button" '+(rows.length&&writable()?"":"disabled")+'>Save attendance</button></div></div>'+
        '<div class="panel-body attendance-body"><div class="metric-row attendance-summary"><div class="metric"><span>Students</span><strong>'+rows.length+'</strong></div><div class="metric"><span>School days recorded</span><strong>'+opened+'</strong></div><div class="metric"><span>Selected date</span><strong>'+(marked?"Recorded":"Not recorded")+'</strong></div></div>'+
        (rows.length?'<div class="attendance-live-summary" aria-live="polite"><span class="attendance-summary-chip" data-attendance-state="present">Present <b id="attendanceCount-present">0</b></span><span class="attendance-summary-chip" data-attendance-state="absent">Absent <b id="attendanceCount-absent">0</b></span><span class="attendance-summary-chip" data-attendance-state="late">Late <b id="attendanceCount-late">0</b></span><span class="attendance-summary-chip" data-attendance-state="excused">Excused <b id="attendanceCount-excused">0</b></span><span class="attendance-summary-chip" data-attendance-state="unmarked">Unmarked <b id="attendanceCount-unmarked">0</b></span></div>'+
        '<label class="field attendance-search-field"><span>Find student</span><input id="attendanceSearch" type="search" placeholder="Name or admission number" autocomplete="off"></label>'+
        '<div class="attendance-mobile-list">'+rows.map(row=>'<article class="attendance-student-card" data-attendance-card data-search="'+esc((String(row.full_name||"")+" "+String(row.admission_no||"")).toLowerCase())+'"><div class="attendance-student-identity"><div class="student-avatar-placeholder" aria-hidden="true">'+esc(String(row.full_name||"?").slice(0,1).toUpperCase())+'</div><div><strong>'+esc(row.full_name||"Student")+'</strong><small>'+esc(row.admission_no||"")+(row.roll_number?" • Roll "+esc(row.roll_number):"")+'</small></div></div><div class="attendance-status-buttons">'+attendanceStatusButtons(row)+'</div><div class="attendance-term-total">Term total: <strong>'+Number(row.days_present||0)+' / '+Number(row.days_school_opened||0)+'</strong> days present</div></article>').join("")+'</div>'+
        '<div class="table-wrap attendance-desktop-table"><table><thead><tr><th>Student</th><th>Admission No.</th><th>Daily status</th><th>Term attendance</th></tr></thead><tbody>'+rows.map(row=>'<tr><td><div class="cell-copy"><strong>'+esc(row.full_name||"Student")+'</strong><small>'+(row.roll_number?"Roll "+esc(row.roll_number):"")+'</small></div></td><td>'+esc(row.admission_no||"")+'</td><td><select class="attendance-status-select" data-attendance-enrollment="'+esc(row.enrollment_id)+'">'+attendanceStatusOptions(row.attendance_status||"")+'</select></td><td><strong>'+Number(row.days_present||0)+' / '+Number(row.days_school_opened||0)+'</strong><small class="attendance-term-label"> days present</small></td></tr>').join("")+'</tbody></table></div>'+
        '<label class="field attendance-notes"><span>Attendance note (optional)</span><textarea id="attendanceNotes">'+esc(data?.register?.notes||"")+'</textarea></label><div class="attendance-sticky-save"><div><strong>'+esc(data?.class?.name||"Class attendance")+'</strong><small id="attendanceSaveState">Review all students before saving</small></div><button class="button primary" id="attendanceSave" type="button">Save attendance</button></div>':
        '<div class="empty"><strong>No students found</strong><span>No active students are enrolled in this class for the selected term.</span></div>')+'</div>';
      byId("attendanceAllPresent")?.addEventListener("click",()=>root.querySelectorAll("[data-attendance-enrollment]").forEach(select=>setAttendanceStatus(select.dataset.attendanceEnrollment,"present")));
      byId("attendanceSave")?.addEventListener("click",saveAttendance);byId("attendanceSaveTop")?.addEventListener("click",saveAttendance);
      root.querySelectorAll("[data-attendance-button]").forEach(button=>button.addEventListener("click",()=>setAttendanceStatus(button.dataset.attendanceButton,button.dataset.status)));
      root.querySelectorAll("[data-attendance-enrollment]").forEach(select=>select.addEventListener("change",()=>setAttendanceStatus(select.dataset.attendanceEnrollment,select.value)));
      byId("attendanceSearch")?.addEventListener("input",()=>{const q=String(byId("attendanceSearch")?.value||"").trim().toLowerCase();root.querySelectorAll("[data-attendance-card]").forEach(card=>card.hidden=Boolean(q&&!String(card.dataset.search||"").includes(q)));});
      updateAttendanceSummary();
    }catch(error){root.innerHTML=pageError(error);}
  }
  const weekMonday=value=>{
    if(!/^\d{4}-\d{2}-\d{2}$/.test(String(value||"")))return "";
    const date=new Date(value+"T12:00:00Z");
    if(Number.isNaN(date.getTime()))return "";
    const weekday=date.getUTCDay();
    date.setUTCDate(date.getUTCDate()-(weekday===0?6:weekday-1));
    return date.toISOString().slice(0,10);
  };
  // Attendance reporting weeks are Monday-Friday even when the API uses seven-day calendar boundaries.
  const teachingWeekEnd=(weekStart,rangeEnd)=>{
    const monday=weekMonday(weekStart);
    if(!monday)return rangeEnd||"";
    const friday=new Date(monday+"T12:00:00Z");
    friday.setUTCDate(friday.getUTCDate()+4);
    const last=friday.toISOString().slice(0,10);
    return rangeEnd&&rangeEnd<last?rangeEnd:last;
  };
  const isTeachingDay=value=>{
    if(!/^\d{4}-\d{2}-\d{2}$/.test(String(value||"")))return false;
    const day=new Date(value+"T12:00:00Z").getUTCDay();
    return day>=1&&day<=5;
  };
  async function loadWeeklyAttendanceHistory(){
    const root=byId("attendanceWeeklyHistory"),a=local.attendance;
    if(!root||!a.termId||!a.classId)return;
    const loadId=(a.historyLoadId||0)+1;a.historyLoadId=loadId;
    root.innerHTML=loading("Loading weekly attendance records");
    try{
      const data=await certified("get_attendance_weekly_history",{
        target_term_id:a.termId,target_class_id:a.classId,target_week_start:a.weekStart||null
      });
      if(a.historyLoadId!==loadId||!root.isConnected)return;
      a.weekStart=String(data?.week_start||a.weekStart||"");
      const weeks=arr(data?.weeks),days=arr(data?.days).filter(day=>isTeachingDay(day.date)),students=arr(data?.students);
      const selectedWeek=weeks.find(w=>String(w.week_start)===String(a.weekStart));
      // The weekly API returns the range in "weeks" rather than on the top-level
      // object. Prefer the term-clipped range (important for the first and last week).
      const displayedWeekStart=selectedWeek?.start_date||days[0]?.date||data?.week_start||"";
      const displayedWeekEnd=teachingWeekEnd(a.weekStart,selectedWeek?.end_date||days[days.length-1]?.date||data?.week_end||"");
      const weekOptions=weeks.map(w=>'<option value="'+esc(w.week_start)+'" '+(String(w.week_start)===String(a.weekStart)?"selected":"")+'>'+
        'Week '+Number(w.week_number||0)+' · '+esc(formatDate(w.start_date))+' – '+esc(formatDate(teachingWeekEnd(w.week_start,w.end_date)))+'</option>').join("");
      const daysMarkup=days.map(day=>{
        const type=String(day.day_status||"unrecorded");
        const text={recorded:"Recorded",unrecorded:"Not recorded",closed:"School closed",weekend:"Weekend",upcoming:"Upcoming"}[type]||"Not recorded";
        const note=type==="closed"?(day.closure_reason||"School holiday"):
          type==="recorded"?"Present "+Number(day.present||0)+" · Absent "+Number(day.absent||0)+" · Late "+Number(day.late||0)+" · Excused "+Number(day.excused||0):
          type==="unrecorded"?"No attendance register saved":"";
        const selectable=["recorded","unrecorded"].includes(type);
        return '<button class="attendance-week-day" type="button" data-week-day="'+esc(day.date||"")+
          '" data-week-state="'+esc(type)+'" '+(selectable?"":"disabled")+
          ' aria-label="'+esc(formatDate(day.date)+": "+text+(day.closure_reason?", "+day.closure_reason:""))+'">'+
          '<strong>'+esc(formatDate(day.date))+'</strong><span>'+esc(text)+'</span>'+
          (note?'<small>'+esc(note)+'</small>':"")+'</button>';
      }).join("");
      const studentsMarkup=students.length?'<div class="table-wrap attendance-week-students"><table><thead><tr><th>Student</th><th>Days present</th><th>Absent</th><th>Late</th><th>Excused</th></tr></thead><tbody>'+
        students.map(st=>'<tr><td><strong>'+esc(st.student_name||"Student")+'</strong><small class="muted">'+esc(st.admission_no||"")+'</small></td>'+
          '<td><span class="attendance-week-ratio" aria-label="'+Number(st.days_present||0)+' of '+Number(data?.recorded_days||0)+' recorded school days">'+
            '<span class="attendance-week-value attendance-week-value--present">'+Number(st.days_present||0)+'</span>'+
            '<span class="attendance-week-ratio-divider" aria-hidden="true">/</span>'+
            '<span class="attendance-week-value attendance-week-value--recorded">'+Number(data?.recorded_days||0)+'</span></span></td>'+
          '<td><span class="attendance-week-value attendance-week-value--absent">'+Number(st.absent||0)+'</span></td>'+
          '<td><span class="attendance-week-value attendance-week-value--late">'+Number(st.late||0)+'</span></td>'+
          '<td><span class="attendance-week-value attendance-week-value--excused">'+Number(st.excused||0)+'</span></td></tr>').join("")+'</tbody></table></div>':
        '<p class="muted">No active students are enrolled in this class for this term.</p>';
      root.innerHTML='<div class="panel-header attendance-week-header"><div><h3>Weekly Attendance History</h3><p>Week '+Number(data?.week_number||0)+' · '+esc(formatDate(displayedWeekStart))+' to '+esc(formatDate(displayedWeekEnd))+'</p></div>'+
        '<label class="field attendance-week-picker"><span>Attendance week</span><select id="attendanceWeekSelect" aria-label="Select attendance week">'+weekOptions+'</select></label>'+
        '<div class="button-row attendance-week-export-actions">'+
        '<button class="button secondary small" id="attendanceWeekPdf" type="button">Download selected week PDF</button>'+
        '<button class="button outline small" id="attendanceTermPdf" type="button">Download term-to-date PDF</button></div></div>'+
        '<div class="panel-body attendance-week-body"><div class="attendance-week-totals">'+
        '<div class="attendance-week-total attendance-week-total--scheduled"><span>Scheduled teaching days</span><strong>'+Number(data?.scheduled_days||0)+'</strong></div>'+
        '<div class="attendance-week-total attendance-week-total--recorded"><span>Days recorded</span><strong>'+Number(data?.recorded_days||0)+'</strong></div>'+
        '<div class="attendance-week-total attendance-week-total--closed"><span>School closure days</span><strong>'+Number(data?.closed_days||0)+'</strong></div>'+
        '<div class="attendance-week-total attendance-week-total--unrecorded"><span>Unrecorded past days</span><strong>'+Number(data?.unrecorded_days||0)+'</strong></div></div>'+
        '<div class="attendance-week-days">'+daysMarkup+'</div>'+
        '<div class="section-title"><h4>Student attendance for selected week</h4></div>'+studentsMarkup+
        '<p class="muted attendance-week-footnote">Scheduled days exclude weekends and school holidays. Unrecorded days are not absences. Attendance totals use saved daily registers only.</p></div>';
      byId("attendanceWeekSelect")?.addEventListener("change",()=>{a.weekStart=byId("attendanceWeekSelect").value;loadWeeklyAttendanceHistory();});
      async function exportAttendancePdf(allWeeks){
        const button=byId(allWeeks?"attendanceTermPdf":"attendanceWeekPdf");
        if(!button)return;
        const original=button.textContent;button.disabled=true;button.textContent="Preparing PDF...";
        try{
          const exportData=await certified("get_attendance_register_export",{
            target_term_id:a.termId,target_class_id:a.classId,
            target_through_week_start:allWeeks?null:a.weekStart
          });
          const available=arr(exportData?.weeks),from=allWeeks?available[0]?.week_start:a.weekStart;
          const to=allWeeks?available[available.length-1]?.week_start:a.weekStart;
          if(!from||!to)throw new Error("Attendance weeks are not available for this class.");
          const name=await window.EdusentiaAttendancePdf.download(exportData,{fromWeek:from,toWeek:to});
          notify("Attendance PDF downloaded",name);
        }catch(error){notify("Attendance PDF could not be generated",friendly(error),"error");}
        finally{if(button.isConnected){button.disabled=false;button.textContent=original;}}
      }
      byId("attendanceWeekPdf")?.addEventListener("click",()=>exportAttendancePdf(false));
      byId("attendanceTermPdf")?.addEventListener("click",()=>exportAttendancePdf(true));

      root.querySelectorAll("[data-week-day]").forEach(btn=>btn.addEventListener("click",()=>{
        a.date=btn.dataset.weekDay;
        if(byId("attendanceDate"))byId("attendanceDate").value=a.date;
        loadAttendanceRegister();
      }));
    }catch(error){
      if(a.historyLoadId===loadId)root.innerHTML=pageError(error);
    }
  }

  async function saveAttendance(){
    const root=byId("attendanceResults"),a=local.attendance;if(!root)return;
    const entries=[...root.querySelectorAll("[data-attendance-enrollment]")].map(select=>({enrollment_id:select.dataset.attendanceEnrollment,attendance_status:select.value}));if(!entries.length)return;
    const buttons=[byId("attendanceSave"),byId("attendanceSaveTop")].filter(Boolean);buttons.forEach(b=>{b.disabled=true;b.dataset.oldText=b.textContent;b.textContent="Saving";});
    try{
      const data=await certified("save_class_attendance",{target_term_id:a.termId,target_class_id:a.classId,target_date:a.date,entries,notes_text:String(byId("attendanceNotes")?.value||"").trim()});
      notify("Attendance saved",Number(data?.days_school_opened||0)+" school day"+(Number(data?.days_school_opened||0)===1?"":"s")+" recorded for this term.");await loadAttendanceRegister();await loadWeeklyAttendanceHistory();
    }catch(error){notify("Attendance not saved",friendly(error),"error");}
    finally{buttons.forEach(b=>{b.disabled=false;b.textContent=b.dataset.oldText||"Save attendance";});}
  }
  async function renderAttendance(){
    byId("content").innerHTML=sectionHead("Class Attendance","Mark daily attendance for your assigned class. Term totals update report cards automatically.")+loading("Loading attendance controls");
    try{
      if(role()!=="class_teacher")throw new Error("Attendance is available only to assigned class teachers");
      const cfg=await academicConfig(),terms=arr(cfg?.terms),termId=local.attendance.termId||terms.find(t=>t.is_active)?.id||terms[0]?.id||"",term=terms.find(t=>String(t.id)===String(termId))||terms[0]||null;
      const classes=termId?arr(await certified("list_my_attendance_classes",{target_term_id:termId})):[];
      let classId=local.attendance.classId;if(!classes.some(x=>String(x.id)===String(classId)))classId=classes[0]?.id||"";
      const today=localDateValue(),maxDate=term?.end_date&&term.end_date<today?term.end_date:today;let date=local.attendance.date||termDate(term);
      if(term?.start_date&&date<term.start_date)date=term.start_date;if(date>maxDate)date=maxDate;
      const weekStart=local.attendance.weekStart||weekMonday(date);
      local.attendance={termId:term?.id||termId,classId,date,weekStart};
      const options=(rows,selected)=>rows.map(x=>'<option value="'+esc(x.id)+'" '+(String(x.id)===String(selected)?"selected":"")+'>'+esc(x.name||x.class_name||"")+'</option>').join("");
      byId("content").innerHTML=sectionHead("Class Attendance","Mark daily attendance for your assigned class. Term totals update report cards automatically.")+
        '<section class="panel pad"><div class="form-grid three attendance-controls"><label class="field"><span>Academic term</span><select id="attendanceTerm">'+options(terms,local.attendance.termId)+'</select></label><label class="field"><span>Assigned class</span><select id="attendanceClass">'+(classes.length?options(classes,classId):'<option value="">No assigned class</option>')+'</select></label><label class="field"><span>School date</span><input id="attendanceDate" type="date" value="'+esc(date)+'" '+(term?.start_date?'min="'+esc(term.start_date)+'"':"")+' max="'+esc(maxDate)+'"></label></div></section>'+
        '<section class="panel" id="attendanceResults">'+loading("Loading attendance register")+'</section>' +
        '<section class="panel attendance-weekly-panel" id="attendanceWeeklyHistory">'+loading("Loading weekly attendance records")+'</section>';
      byId("attendanceTerm").addEventListener("change",()=>{local.attendance.termId=byId("attendanceTerm").value;local.attendance.classId="";local.attendance.date="";local.attendance.weekStart="";renderAttendance();});
      byId("attendanceClass").addEventListener("change",()=>{local.attendance.classId=byId("attendanceClass").value;loadAttendanceRegister();loadWeeklyAttendanceHistory();});
      byId("attendanceDate").addEventListener("change",()=>{local.attendance.date=byId("attendanceDate").value;local.attendance.weekStart=weekMonday(local.attendance.date);loadAttendanceRegister();loadWeeklyAttendanceHistory();});
      if(classId){await Promise.all([loadAttendanceRegister(),loadWeeklyAttendanceHistory()]);}
      else {byId("attendanceWeeklyHistory").innerHTML="";byId("attendanceResults").innerHTML='<div class="empty"><strong>No class-teacher assignment</strong><span>Ask the System Administrator to assign you as a class teacher.</span></div>';}
    }catch(error){byId("content").innerHTML=sectionHead("Class Attendance","Mark daily attendance for your assigned class. Term totals update report cards automatically.")+pageError(error);}
  }

  function historyRecordHtml(record={}){
    const subjects=arr(record.subjects),opened=Number(record.days_school_opened||0),present=Number(record.days_present||0),attendance=opened?Math.round(present/opened*100):0;
    return '<article class="academic-period-card"><header><div><strong>'+esc((record.academic_year_name||"Academic year")+" • "+(record.term_name||"Term"))+'</strong><span>'+esc(record.class_name||"Class")+(record.report_number?" • "+esc(record.report_number):"")+'</span></div><div><b>'+(record.average==null?'—':n(record.average,1)+'%')+'</b><small>'+present+' / '+opened+' days ('+attendance+'%)</small></div></header>'+
      (subjects.length?'<div class="table-wrap"><table><thead><tr><th>Subject</th><th>Score</th><th>Grade</th><th>Remark</th></tr></thead><tbody>'+subjects.map(subject=>'<tr><td>'+esc(subject.subject_name||"Subject")+'</td><td>'+n(subject.total_score,1)+'</td><td data-edu-result="'+esc(subject.remark||"")+'">'+esc(subject.grade||"—")+'</td><td data-edu-result="'+esc(subject.remark||"")+'">'+esc(subject.remark||"")+'</td></tr>').join("")+'</tbody></table></div>':'<div class="panel-body"><p class="muted">No subject results recorded.</p></div>')+
    '</article>';
  }
  function safeTranscriptName(value){
    return String(value||"Student").replace(/[^A-Za-z0-9._-]+/g,"_").replace(/^_+|_+$/g,"").slice(0,100)||"Student";
  }
  function transcriptCsvLines(transcript={}){
    const student=obj(transcript.student),records=window.EdusentiaOfficialTranscriptPdf?.published(transcript)??arr(transcript.academic_records);
    const lines=[["student","admission_number","academic_year","term","class","report_number","subject","score","grade","remark"].join(",")];
    for(const record of records){
      const subjects=arr(record.subjects);
      if(!subjects.length){
        lines.push([student.full_name,student.admission_no,record.academic_year_name,record.term_name,record.class_name,record.report_number,"","","",""].map(csv).join(","));
        continue;
      }
      for(const subject of subjects){
        lines.push([student.full_name,student.admission_no,record.academic_year_name,record.term_name,record.class_name,record.report_number,subject.subject_name,subject.total_score,subject.grade,subject.remark].map(csv).join(","));
      }
    }
    return lines;
  }
  function exportTeacherTranscriptCsv(transcript={}){
    const student=obj(transcript.student),lines=transcriptCsvLines(transcript);
    downloadBlob(safeTranscriptName(student.full_name)+"_academic_history.csv",new Blob([lines.join("\n")],{type:"text/csv;charset=utf-8"}),{reportTitle:"Student academic history"});
  }
  async function renderTeacherHistory(){
    const generation=Symbol(),session=state().session;
    local.historyRequest=generation;
    const valid=()=>local.historyRequest===generation&&session===state().session&&state().view==="history";
    byId("content").innerHTML=sectionHead("Student Academic History","Cumulative records, lifecycle events, transcripts, and public verification")+loading("Loading student history");
    try{
      const search=String(local.history.search||"").trim();
      const found=await certifiedAllRows("search_students_v5",{search_text:search,target_class_id:null,target_status:null,archive_filter:"active"});
      if(!valid())return;
      const students=arr(found?.rows).map(row=>({...row,full_name:row.full_name||[row.first_name,row.middle_name,row.last_name].filter(Boolean).join(" ")}));
      if(local.history.studentId&&!students.some(row=>String(row.id)===String(local.history.studentId)))local.history.studentId="";
      const selected=local.history.studentId||students[0]?.id||"";local.history.studentId=selected;
      const data=selected?await certified("get_student_academic_history",{target_student_id:selected}):null;
      if(!valid())return;
      const transcript=obj(data?.transcript),student=obj(transcript.student),records=window.EdusentiaOfficialTranscriptPdf?.published(transcript)??arr(transcript.academic_records),lifecycle=arr(transcript.lifecycle),issuances=arr(data?.issuances);
      const hasRecords=records.length>0,disabled=hasRecords?"":" disabled";
      byId("content").innerHTML=sectionHead("Student Academic History","Cumulative records, lifecycle events, transcripts, and public verification")+
        '<section class="panel ta-records"><div class="panel-header"><h3>Academic records</h3></div><div class="form-grid"><label class="field"><span>Find student</span><input id="teacherHistorySearch" type="search" value="'+esc(search)+'" placeholder="Search learner or ID"></label></div></section>'+
        (student.id?'<section class="panel pad transcript-profile" style="margin-top:18px"><div class="section-title"><span class="teacher-avatar">'+esc(initials(student.full_name))+'</span><h4>'+esc(student.full_name||"Student")+'</h4>'+status(student.status||"active")+'</div><div class="metric-row wrap"><div class="metric"><span>Admission number</span><strong>'+esc(student.admission_no||"—")+'</strong></div><div class="metric"><span>Academic periods</span><strong>'+records.length+'</strong></div><div class="metric"><span>Transcript issuances</span><strong>'+issuances.length+'</strong></div></div><div class="button-row" style="margin-top:15px"><button class="button ghost" id="teacherTranscriptPreview" type="button"'+disabled+'>Preview transcript</button><button class="button outline" id="teacherTranscriptDownload" type="button"'+disabled+'>Download transcript preview</button><button class="button secondary" id="teacherTranscriptCsv" type="button">Export Excel / CSV</button></div><div class="eds-tr-rule" style="margin-top:12px;padding:10px 12px;border-radius:10px;background:#f8fafc;border:1px solid #dbe4ef;color:#475569;font-size:13px">Transcript includes only approved and published results. Transcript rule: latest currently valid published report per term only.</div></section>'+
        '<section class="panel" style="margin-top:18px"><div class="panel-header"><div><h3>Published Academic Results</h3><p>Official transcript source • currently valid published results organized term by term</p></div></div><div class="panel-body">'+(records.length?records.map(historyRecordHtml).join(""):empty("No cumulative academic record is available yet."))+'</div></section>'+
        '<section class="panel pad" style="margin-top:18px"><div class="section-title"><h4>Lifecycle</h4><span class="status">'+lifecycle.length+' events</span></div>'+(lifecycle.length?'<div class="timeline">'+lifecycle.map(item=>'<div class="timeline-item"><span class="timeline-dot"></span><div class="timeline-copy"><strong>'+esc(String(item.event_type||"Update").replaceAll("_"," "))+'</strong><small>'+esc(formatDate(item.effective_date))+(item.from_class_name?" • "+esc(item.from_class_name):"")+(item.to_class_name?" → "+esc(item.to_class_name):"")+(item.reason?" • "+esc(item.reason):"")+'</small></div></div>').join("")+'</div>':'<p class="help-text">No lifecycle events recorded.</p>')+'</section>'+
        '<section class="panel" style="margin-top:18px"><div class="panel-header"><div><h3>Transcript issuances</h3><p>Official transcript history is read-only in the teacher workspace.</p></div></div>'+(issuances.length?'<div class="table-wrap"><table><thead><tr><th>Issued</th><th>Purpose</th><th>Status</th></tr></thead><tbody>'+issuances.map(item=>'<tr><td>'+esc(formatDateTime(item.issued_at))+'</td><td>'+esc(item.purpose||"Academic transcript")+'</td><td>'+status(item.status||"valid")+'</td></tr>').join("")+'</tbody></table></div>':'<div class="panel-body"><p class="muted">No official transcript has been issued.</p></div>')+'</section>':
        '<section class="panel pad" style="margin-top:18px">'+empty("Select an accessible student to view academic history.")+'</section>');
      const list=byId("teacherHistorySearch").closest(".ta-records");
      const register=document.createElement("div");list.append(register);
      register.className="table-wrap";
      register.innerHTML=students.length?'<table><thead><tr><th>Student</th><th>Class</th><th>Status</th><th>Action</th></tr></thead><tbody>'+students.map(r=>'<tr><td><strong>'+esc(r.full_name)+'</strong><small>'+esc(r.admission_no||"")+'</small></td><td>'+esc(r.class_name||"—")+'</td><td>'+status(r.status||"active")+'</td><td><button class="button secondary small" type="button">Open</button></td></tr>').join("")+'</tbody></table>':empty("No matching students.");
      register.querySelectorAll("button").forEach((b,i)=>b.onclick=async()=>{
        local.history.studentId=students[i].id;
        await renderTeacherHistory();
        byId("content").querySelector(".transcript-profile")?.scrollIntoView({block:"start"});
      });
      paginate(list,students.length,Math.max(0,students.findIndex(r=>r.id===selected)));
      window.EdusentiaOfficialTranscriptPdf?.bind(transcript,"teacher");
      byId("teacherTranscriptCsv")?.addEventListener("click",()=>exportTeacherTranscriptCsv(transcript));
      let timer;byId("teacherHistorySearch")?.addEventListener("input",()=>{clearTimeout(timer);timer=setTimeout(()=>{if(!valid())return;local.history.search=byId("teacherHistorySearch").value.trim();local.history.studentId="";renderTeacherHistory();},250);});
    }catch(error){if(!valid())return;byId("content").innerHTML=sectionHead("Student Academic History","Cumulative records, lifecycle events, transcripts, and public verification")+pageError(error);}
  }

  // The unfiltered analytics summary covers the whole school. Teachers use
  // only class-scoped responses, including the per-class attendance ratio.
  async function assignedInsights(profile,classes,termId,classId){
    const selected=classes.filter(c=>!classId||c.id===classId);
    const groups=new Map(),rows=[];
    for(const c of selected){
      const data=await certified("academic_analytics",{target_term_id:termId,target_class_id:c.id});
      const summary=obj(data?.summary);
      const assigned=arr(profile.subjects).filter(a=>a.class_id===c.id);
      const subjects=arr(data?.subjects).filter(s=>assigned.some(a=>
        a.subject_id&&s.subject_id?a.subject_id===s.subject_id:a.subject_name===s.subject_name));
      for(const item of subjects){
        const key=item.subject_id||item.subject_name,prior=groups.get(key);
        const scored=Number(item.scored||0),count=(prior?.scored||0)+scored;
        if(!count||item.average==null||!Number.isFinite(Number(item.average)))continue;
        groups.set(key,{...item,scored:count,average:((prior?.average||0)*(prior?.scored||0)+Number(item.average)*scored)/count,
          lowest:Math.min(prior?.lowest??item.lowest,item.lowest),highest:Math.max(prior?.highest??item.highest,item.highest)});
      }
      const attendance=summary.attendance_rate;
      rows.push({...summary,class_name:c.name,average:scoreMean(subjects),
        attendance_rate:attendance!=null&&attendance>=0&&attendance<=100?Number(attendance):null});
    }
    function scoreMean(items){
      const count=items.reduce((n,s)=>n+Number(s.scored||0),0);
      return count?items.reduce((n,s)=>n+Number(s.average)*Number(s.scored||0),0)/count:null;
    }
    const rates=rows.map(r=>r.attendance_rate).filter(r=>r!=null);
    const sum=key=>rows.reduce((n,r)=>n+Number(r[key]||0),0);
    const subjects=[...groups.values()];
    return {classes:rows,subjects,summary:{students:sum("students"),reports:sum("reports"),average:scoreMean(subjects),
      attendance_rate:rates.length?rates.reduce((a,b)=>a+b,0)/rates.length:null}};
  }
  function insightCharts(rows){
    const published=rows.reduce((n,r)=>n+Number(r.published||0),0);
    const reports=rows.reduce((n,r)=>n+Number(r.reports||0),0);
    const pct=reports?Math.round(100*published/reports):0;
    const bar=(value,kind)=>'<div class="tw-measure '+kind+'"><span><i style="width:'+Math.max(0,Math.min(100,Number(value)||0))+'%"></i></span><b>'+(value==null?"—":n(value,1)+"%")+'</b></div>';
    return '<div class="tw-charts"><section class="panel pad"><div class="section-title"><h4>Class comparison</h4></div>'+
      '<div class="tw-key"><span>Average score</span><span>Attendance</span></div>'+
      (rows.map(r=>'<div class="tw-pair"><strong>'+esc(r.class_name)+'</strong><div>'+bar(r.average,"score")+bar(r.attendance_rate,"attendance")+'</div></div>').join("")||empty("No classes to compare"))+
      '</section><section class="panel pad"><div class="section-title"><h4>Report publication</h4></div>'+
      '<div class="tw-ring" style="--rate:'+pct+'%"><strong>'+(reports?pct+"%":"—")+'</strong></div>'+
      '<div class="tw-key"><span>Published <b>'+published+'</b></span><span>Unpublished <b>'+Math.max(0,reports-published)+'</b></span></div></section></div>';
  }
  // School leadership uses the same authorised aggregates as the old register.
  // Keep drill-downs separate from teacher assignment and administrator views.
  function principalInsights(cfg,termId,data,request){
    const host=byId("content"),session=state().session;
    const valid=()=>role()==="principal"&&session===state().session&&state().view==="insights"&&request===local.insightsRequest;
    if(!valid())return;
    const terms=arr(cfg.terms),summary=obj(data?.summary),classes=arr(data?.classes);
    const term=terms.find(t=>t.id===termId),year=arr(cfg.academic_years).find(y=>y.id===term?.academic_year_id);
    const number=v=>v==null||v===""||!Number.isFinite(Number(v))?null:Number(v);
    const pct=v=>number(v)!=null&&v>=0&&v<=100?Number(v).toFixed(1)+"%":"—";
    const name=r=>r.class_name||r.subject_name||"Unnamed";
    const options=classes.map((r,i)=>'<option value="'+i+'">'+esc(name(r))+'</option>').join("");
    const option=t=>'<option value="'+esc(t.id)+'" '+(termId===t.id?"selected":"")+'>'+esc(t.name||"Term")+'</option>';
    const metric=(label,value,hint)=>'<div class="metric"><span>'+label+'</span><strong>'+esc(value??"—")+'</strong><small>'+esc(hint)+'</small></div>';
    const resolveId=(r,choices)=>{
      if(r.class_id)return r.class_id;
      const matches=choices.filter(c=>(c.name||c.class_name)===r.class_name);
      return matches.length===1?matches[0].id:null;
    };
    const ids=classes.map(r=>resolveId(r,arr(cfg.classes)));
    let tab="Overview",scope=null,search="",serial=0,subjects=arr(data?.subjects),busy=false,failed=false;
    host.innerHTML=`<div class="pi-top"><div class="pr-period"><span>${esc(year?.name||"Academic period")}</span>
      <select id="insightsTerm" aria-label="Term">${terms.map(option).join("")}</select></div>
      <button class="button outline small" id="insightsExport" type="button">Export summary</button></div>
      <div class="pr-tabs pi-tabs" role="group" aria-label="Insights views">${["Overview","Classes","Subjects"].map(t=>'<button type="button" aria-pressed="'+(t===tab)+'">'+t+'</button>').join("")}</div>
      <div class="metric-row pr-overview" id="piTiles"></div>
      <div class="pr-columns" id="piCharts">
        <section class="panel pad"><div class="section-title"><h4>Academic performance</h4></div><div id="piGraph"></div></section>
        <section class="panel pad"><div class="section-title"><h4>Report publication</h4></div><div id="piPublication" aria-live="polite">Loading report totals…</div></section>
      </div>
      <section class="panel pi-register"><div class="panel-header"><h3 id="piHeading">Class performance</h3>
        <div class="pi-tools"><input type="search" aria-label="Search records" placeholder="Search records" id="piSearch">
        <button type="button" class="button outline" id="piFilters" aria-expanded="false" aria-controls="piFields">Filters</button></div></div>
        <div id="piFields" hidden><label>Class <select id="insightsClass"><option value="">All authorised classes</option>${options}</select></label>
        <button class="button ghost small" type="button" id="piReset">Reset filters</button></div>
        <div id="piRecords"></div></section>`;
    const select=byId("insightsClass"),fields=byId("piFields"),filter=byId("piFilters"),input=byId("piSearch");
    function showFilters(open){fields.hidden=!open;filter.setAttribute("aria-expanded",String(open));}
    filter.onclick=()=>showFilters(fields.hidden);
    byId("insightsTerm").onchange=e=>{
      local.insights={termId:e.target.value,classId:""};void renderInsights();
    };
    const selected=()=>scope===null?null:classes[scope];
    const selectedRows=()=>selected()?[selected()]:classes;
    function graph(){
      const plot=byId("piGraph");
      const bySubject=!!selected()||tab==="Subjects";
      const entries=(bySubject?subjects:classes).filter(r=>pct(r.average)!=="—");
      const caption=bySubject?"Mean score by subject (%)":"Mean score by class (%)";
      if(!entries.length){plot.textContent=busy?"Loading scores…":failed?"Subject scores unavailable.":"No scores recorded for this selection.";return;}
      const width=Math.max(450,entries.length*88+55);
      const points=entries.map((r,i)=>[entries.length===1?width/2:65+(width-115)*i/(entries.length-1),156-1.24*Number(r.average)]);
      const coords=points.map(pt=>pt.join(",")).join(" ");
      plot.innerHTML='<small>'+caption+'</small><div class="pi-plot" tabindex="0" aria-label="'+caption+'"><svg role="img" aria-label="'+esc(entries.map(r=>name(r)+" "+pct(r.average)).join(", "))+'" viewBox="0 0 '+width+' 192" width="'+width+'" style="min-width:'+Math.max(0,(entries.length-1)*62)+'px">'+
        '<defs><linearGradient id="piFade" x2="0%" y2="100%"><stop stop-color="#81baff" stop-opacity=".6"/><stop offset="1" stop-color="#f1f8ff" stop-opacity=".2"/></linearGradient></defs>'+
        [0,25,50,75,100].map(v=>'<path d="M30 '+(156-v*1.24)+' H'+width+'" stroke="#dfe7f1"/><text x="1" y="'+(160-v*1.24)+'">'+v+'</text>').join("")+
        '<polygon points="'+points[0][0]+',156 '+coords+' '+points.at(-1)[0]+',156" fill="url(#piFade)"/><polyline points="'+coords+'" stroke="#0c5ed8" stroke-width="3.3" stroke-linejoin="round" fill="none"/>'+
        points.map(([x,y],i)=>'<g text-anchor="middle"><title>'+esc(name(entries[i]))+' · '+pct(entries[i].average)+'</title><circle cx="'+x+'" cy="'+y+'" r="5" fill="#0c5ed8" stroke="white"/><text x="'+x+'" y="'+(y-11)+'">'+pct(entries[i].average)+'</text><text x="'+x+'" y="181">'+esc(name(entries[i]).length>12?name(entries[i]).slice(0,11)+"…":name(entries[i]))+'</text></g>').join("")+'</svg></div>';
    }
    function publication(m){
      const total=number(m?.reports),published=number(m?.published),draft=number(m?.by_status?.draft)??0;
      const panel=byId("piPublication");
      if(total==null||published==null||published+draft>total||Math.min(total,published,draft)<0){panel.textContent="Report breakdown unavailable for this selection.";return;}
      if(!total){panel.textContent="No reports recorded for this term.";return;}
      const share=published/total*100,other=total-published-draft;
      const review=["submitted","class_reviewed","approved"].reduce((sum,k)=>sum+(number(m.by_status?.[k])??0),0);
      panel.innerHTML='<div class="pr-publication"><div class="pr-ring" style="--published:'+share+'%;--tracked:'+((total-draft)*100/total)+'%"><div><strong>'+Math.round(share)+'%</strong>published</div></div>'+
        '<div class="pr-key"><span>Published <b>'+published+'</b></span><span>'+(review===other?"In review":"Other stages")+' <b>'+other+'</b></span><span>Draft <b>'+draft+'</b></span></div></div><small>All classes · '+total+' reports</small>';
    }
    function records(){
      const box=byId("piRecords"),isSubject=tab==="Subjects";
      const list=(isSubject?subjects:selectedRows()).filter(r=>name(r).toLowerCase().includes(search));
      if(!list.length){box.innerHTML=empty(busy&&isSubject?"Loading subjects…":failed&&isSubject?"Subject records unavailable. Try another class.":"No records match this view.");return;}
      const columns=isSubject?["Subject","Scores","Mean score","Lowest","Highest"]:["Class","Students","Mean score","Attendance","Action"];
      box.innerHTML='<div class="table-wrap" data-tenant-scroll-ignore="1"><table><thead><tr>'+columns.map(t=>'<th>'+t+'</th>').join("")+'</tr></thead><tbody>'+
        list.map(r=>'<tr><td><strong>'+esc(name(r))+'</strong>'+(isSubject?'':'<small class="pi-sub">'+esc(r.published??"—")+' published</small>')+'</td><td>'+esc((isSubject?r.scored:r.students)??"—")+'</td><td>'+pct(r.average)+'</td>'+
          (isSubject?'<td>'+esc(r.lowest??"—")+'</td><td>'+esc(r.highest??"—")+'</td>':'<td><span class="pi-rate">'+pct(r.attendance_rate)+'</span></td><td><button type="button" class="button secondary small" data-pi-class="'+classes.indexOf(r)+'">View class</button>'+(ids[classes.indexOf(r)]?'<button type="button" class="button secondary small" data-pi-subject="'+classes.indexOf(r)+'">View subjects</button>':'')+'</td>')+'</tr>').join("")+'</tbody></table></div>';
      if(list.length<=recordLimit)box.insertAdjacentHTML("beforeend",'<div class="sa-pages"><span>Showing 1–'+list.length+' of '+list.length+'</span><div><button type="button" disabled class="button small">Previous</button><button type="button" aria-current="page" class="button small">1</button><button type="button" disabled class="button small">Next</button></div></div>');
      for(const b of box.querySelectorAll("[data-pi-class],[data-pi-subject]"))b.onclick=()=>{
        const subject=b.hasAttribute("data-pi-subject");
        select.value=b.dataset.piClass??b.dataset.piSubject;
        tab=subject?"Subjects":"Classes";showFilters(true);changeScope();
        host.scrollIntoView({block:"start"});
      };
    }
    function draw(){
      const current=selected()||summary;
      for(const b of host.querySelectorAll(".pi-tabs button"))b.setAttribute("aria-pressed",String(b.textContent===tab));
      byId("piTiles").innerHTML=metric("Mean score",pct(current.average),"Academic results")+metric("Attendance",pct(current.attendance_rate),"Selected term")+metric("Students",current.students,"Enrolled this term")+metric("Classes",selectedRows().length,selected()?name(current):"Across the school");
      byId("piCharts").hidden=tab!=="Overview";
      if(tab==="Overview")graph();
      const h=byId("piHeading");h.replaceChildren(tab==="Subjects"?"Subject performance":"Class performance");
      records();
    }
    async function changeScope(){
      const turn=++serial;scope=select.value===""?null:Number(select.value);
      input.value=search="";subjects=scope===null?arr(data.subjects):[];failed=scope!==null&&!ids[scope];busy=scope!==null&&!failed;
      draw();
      if(!busy)return;
      try{
        const result=await certified("academic_analytics",{target_term_id:termId,target_class_id:ids[scope]});
        if(!valid()||turn!==serial)return;
        subjects=arr(result?.subjects);
      }catch{if(!valid()||turn!==serial)return;failed=true;}
      busy=false;draw();
    }
    select.onchange=changeScope;
    byId("piReset").onclick=()=>{select.value="";changeScope();};
    for(const b of host.querySelectorAll(".pi-tabs button"))b.onclick=()=>{tab=b.textContent;input.value=search="";draw();};
    input.oninput=()=>{search=input.value.trim().toLowerCase();records();};
    byId("insightsExport").onclick=()=>{
      const lines=["class,students,average,attendance_rate,published",...selectedRows().map(r=>[r.class_name,r.students,r.average,r.attendance_rate,r.published].map(csv).join(","))];
      downloadBlob("academic-insights.csv",new Blob([lines.join("\n")],{type:"text/csv;charset=utf-8"}),{reportTitle:"Academic insights"});
    };
    draw();
    if(ids.some(id=>!id)&&S.orderedNavItems().some(item=>item.id==="attendance_navigator")){
      void certified("list_attendance_export_classes",{target_term_id:termId}).then(rows=>{
        if(!valid())return;
        classes.forEach((r,i)=>{ids[i] ||= resolveId(r,arr(rows));});
        if(failed&&ids[scope])void changeScope();
        else if(tab!=="Subjects")records();
      }).catch(()=>{ /* Name-only class records remain filterable. */ });
    }
    void certified("get_role_dashboard",{target_term_id:termId}).then(m=>{if(valid())publication(m);}).catch(()=>{if(valid())publication(null);});
  }
  async function renderInsights(){
    const request=Symbol();
    const isPrincipalView=role()==="principal",session=state().session;
    local.insightsRequest=request;
    byId("content").innerHTML=sectionHead("Academic Insights","Privacy-aware class, subject, attendance, and report-completion trends")+loading("Loading academic insights");
    try{
      const cfg=await academicConfig(),terms=arr(cfg?.terms);
      const profile=isTeacher()?await certified("get_my_teacher_profile",{}):null;
      const classes=profile?await window.EdusentiaTeacherClasses(profile):isTeacher()?[]:arr(cfg?.classes);
      const termId=terms.find(t=>t.id===local.insights.termId)?.id||terms.find(t=>t.is_active)?.id||terms[0]?.id||"";
      const classId=!isPrincipalView&&classes.some(c=>c.id===local.insights.classId)?local.insights.classId:"";
      if(local.insightsRequest!==request||state().session!==session||state().view!=="insights")return;
      local.insights={termId,classId};
      if(!termId){byId("content").innerHTML=sectionHead("Academic Insights","Privacy-aware class, subject, attendance, and report-completion trends")+empty("No academic term is configured.");return;}
      const data=isTeacher()?await assignedInsights(profile,classes,termId,classId):await certified("academic_analytics",{target_term_id:termId,target_class_id:classId||null}),summary=obj(data?.summary),subjects=arr(data?.subjects),classRows=arr(data?.classes);
      if(local.insightsRequest!==request||state().session!==session||state().view!=="insights")return;
      if(role()==="principal")return principalInsights(cfg,termId,data,request);
      const percent=value=>value==null?"—":n(value,1)+"%";
      const termOptions=terms.map(x=>'<option value="'+esc(x.id)+'" '+(String(x.id)===String(termId)?"selected":"")+'>'+esc(x.name||"Term")+'</option>').join("");
      const classOptions='<option value="">All authorised classes</option>'+classes.map(x=>'<option value="'+esc(x.id)+'" '+(String(x.id)===String(classId)?"selected":"")+'>'+esc(x.name||x.class_name||"Class")+'</option>').join("");
      byId("content").innerHTML=sectionHead("Academic Insights","Privacy-aware class, subject, attendance, and report-completion trends",'<button class="button secondary" id="insightsExport" type="button">Export summary</button>')+
        '<section class="panel pad"><div class="form-grid"><label class="field"><span>Term</span><select id="insightsTerm">'+termOptions+'</select></label><label class="field"><span>Class</span><select id="insightsClass">'+classOptions+'</select></label></div></section>'+
        '<section class="stat-grid maturity-stat-grid" style="margin-top:18px">'+stat("blue","◉","Students",n(summary.students))+stat("purple","▤","Reports",n(summary.reports))+stat("gold","%","Average",percent(summary.average))+stat("green","✓",isTeacher()&&!classId?"Mean class attendance":"Attendance",percent(summary.attendance_rate))+'</section>'+
        (isTeacher()?insightCharts(classRows):"")+
        '<div class="grid two maturity-grid"><section class="panel pad"><div class="section-title"><h4>Subject performance</h4></div>'+
          (subjects.length?'<div class="bar-list analytics-bars">'+subjects.map(item=>{const avg=Math.max(0,Math.min(100,Number(item.average||0)));return '<div class="bar-item"><label><strong>'+esc(item.subject_name||"Subject")+'</strong><small>'+Number(item.scored||0)+' records • '+n(item.lowest,1)+'–'+n(item.highest,1)+'</small></label><div class="bar-track"><span style="width:'+avg+'%"></span></div><b>'+n(item.average,1)+'%</b></div>';}).join("")+'</div>':empty("No subject results"))+
        '</section><section class="panel pad"><div class="section-title"><h4>Class overview</h4></div>'+
          (classRows.length?'<div class="table-wrap"><table><thead><tr><th>Class</th><th>Students</th><th>Average</th><th>Attendance</th><th>Published</th></tr></thead><tbody>'+classRows.map(item=>'<tr><td>'+esc(item.class_name||"Class")+'</td><td>'+Number(item.students||0)+'</td><td>'+percent(item.average)+'</td><td>'+percent(item.attendance_rate)+'</td><td>'+Number(item.published||0)+'</td></tr>').join("")+'</tbody></table></div>':empty("No class analytics"))+
        '</section></div>';
      byId("insightsTerm").addEventListener("change",()=>{local.insights.termId=byId("insightsTerm").value;local.insights.classId=byId("insightsClass").value;renderInsights();});
      byId("insightsClass").addEventListener("change",()=>{local.insights.classId=byId("insightsClass").value;renderInsights();});
      byId("insightsExport").addEventListener("click",()=>{const lines=[["class","students","average","attendance_rate","published"].join(","),...classRows.map(item=>[item.class_name,item.students,item.average,item.attendance_rate,item.published].map(csv).join(","))];downloadBlob("academic-insights.csv",new Blob([lines.join("\n")],{type:"text/csv;charset=utf-8"}),{reportTitle:"Academic insights"});});
    }catch(error){if(local.insightsRequest!==request||state().session!==session||state().view!=="insights")return;byId("content").innerHTML=sectionHead("Academic Insights","Privacy-aware class, subject, attendance, and report-completion trends")+pageError(error);}
  }


  async function renderSchoolCalendar(){
    byId("content").innerHTML=sectionHead("School Calendar","Manage public holidays, mid-term breaks and non-teaching days")+loading("Loading school calendar");
    try{
      if(role()!=="system_admin")throw new Error("Only the School System Administrator may manage school closures.");
      const cfg=await academicConfig(),terms=arr(cfg?.terms).filter(t=>t.deleted_at==null),
        chosenId=local.calendar.termId||terms.find(t=>t.is_active)?.id||terms[0]?.id||"",
        term=terms.find(t=>String(t.id)===String(chosenId))||terms[0];
      if(!term){byId("content").innerHTML=sectionHead("School Calendar","Manage public holidays, mid-term breaks and non-teaching days")+empty("Configure an academic term before adding holidays.");return;}
      local.calendar.termId=term.id;
      const records=arr(await certified("list_school_closures",{target_term_id:term.id}));
      const types=[["public_holiday","Public holiday"],["midterm_break","Mid-term break"],["school_break","School holiday"],["emergency_closure","Emergency closure"],["other","Other non-teaching day"]];
      const current=records.find(c=>String(c.id)===String(local.calendar.editId||""));
      const min=String(term.start_date||""),max=String(term.end_date||"");
      const fmtDate=value=>value?esc(formatDate(value)):"—";
      const rows=records.map(c=>{
        const label=types.find(t=>t[0]===c.closure_type)?.[1]||"Closure";
        return '<tr data-start="'+esc(c.start_date)+'" data-end="'+esc(c.end_date)+'"><td><strong>'+esc(label)+'</strong><small class="muted">'+esc(c.reason||"")+'</small></td>'+
          '<td>'+fmtDate(c.start_date)+'</td><td>'+fmtDate(c.end_date)+'</td>'+
          '<td><div class="button-row"><button type="button" class="button ghost small" data-calendar-edit="'+esc(c.id)+'">Edit</button>'+
          '<button type="button" class="button outline small" data-calendar-remove="'+esc(c.id)+'">Remove</button></div></td></tr>';
      }).join("");
      byId("content").innerHTML=sectionHead("School Calendar","Public holidays, mid-term breaks and approved non-teaching days")+
        '<section class="panel pad"><div class="section-title"><h4>Select academic term</h4></div>'+
        '<label class="field"><span>Academic term</span><select id="calendarTermSelect">'+terms.map(t=>'<option value="'+esc(t.id)+'" '+(String(t.id)===String(term.id)?"selected":"")+'>'+esc(t.name||"Term")+' · '+esc(t.start_date||"")+'</option>').join("")+'</select></label>'+
        '<p class="muted">Teaching weeks start from the opening date '+fmtDate(term.start_date)+'. Weekends and saved closure days are excluded from expected attendance.</p></section>'+
        '<section class="panel pad"><div class="section-title"><h4>'+(current?"Edit school closure":"Record a school closure")+'</h4></div>'+
        '<form id="schoolClosureForm" class="form-stack"><div class="form-grid">'+
        '<label class="field"><span>Closure type</span><select name="closure_type" required>'+types.map(([v,n])=>'<option value="'+v+'" '+(current?.closure_type===v?"selected":"")+'>'+n+'</option>').join("")+'</select></label>'+
        '<label class="field"><span>Start date</span><input type="date" name="start_date" required min="'+esc(min)+'" max="'+esc(max)+'" value="'+esc(current?.start_date||"")+'"></label>'+
        '<label class="field"><span>End date</span><input type="date" name="end_date" required min="'+esc(min)+'" max="'+esc(max)+'" value="'+esc(current?.end_date||"")+'"></label>'+
        '<label class="field full"><span>Reason or holiday name</span><input name="reason" required minlength="3" maxlength="240" placeholder="e.g., Mid-term break or officially announced public holiday" value="'+esc(current?.reason||"")+'"></label></div>'+
        '<div class="page-actions"><button class="button primary" id="calendarSave" type="submit">'+(current?"Update closure":"Save closure")+'</button>'+
        (current?'<button class="button ghost" id="calendarReset" type="button">Cancel edit</button>':"")+'</div>'+
        '<p class="form-message hidden" id="schoolCalendarMessage" role="alert"></p></form></section>'+
        '<section class="panel"><div class="panel-header"><div><h3>Recorded closures</h3><p>'+records.length+' recorded period'+(records.length===1?"":"s")+' for this term</p></div></div>'+
        (records.length?'<div class="table-wrap"><table><thead><tr><th>Type and reason</th><th>From</th><th>Until</th><th>Actions</th></tr></thead><tbody>'+rows+'</tbody></table></div>':
          '<div class="panel-body"><p class="muted">No school closures have been recorded for this term. Regular weekdays remain scheduled school days.</p></div>')+
        '</section>';
      byId("calendarTermSelect").addEventListener("change",()=>{local.calendar.termId=byId("calendarTermSelect").value;local.calendar.editId="";renderSchoolCalendar();});
      byId("schoolClosureForm").addEventListener("submit",async event=>{
        event.preventDefault();const form=event.currentTarget,button=byId("calendarSave");if(!form.reportValidity())return;
        const values=Object.fromEntries(new FormData(form).entries());
        if(values.end_date<values.start_date){notify("Invalid dates","Closure end date must be on or after its start date.","error");return;}
        button.disabled=true;
        try{
          await certified("save_school_closure",{
            target_term_id:term.id,target_start_date:values.start_date,target_end_date:values.end_date,
            target_type:values.closure_type,reason_text:String(values.reason||"").trim(),
            target_closure_id:current?.id||null
          });
          notify("School calendar updated","Non-teaching dates will not count towards school attendance.");
          local.calendar.editId="";await renderSchoolCalendar();
        }catch(error){notify("Closure not saved",friendly(error),"error");}
        finally{if(button.isConnected)button.disabled=false;}
      });
      byId("calendarReset")?.addEventListener("click",()=>{local.calendar.editId="";renderSchoolCalendar();});
      byId("content").querySelectorAll("[data-calendar-edit]").forEach(btn=>btn.addEventListener("click",()=>{
        local.calendar.editId=btn.dataset.calendarEdit;renderSchoolCalendar();
      }));
      byId("content").querySelectorAll("[data-calendar-remove]").forEach(btn=>btn.addEventListener("click",()=>{
        const closure=records.find(c=>String(c.id)===String(btn.dataset.calendarRemove));if(!closure)return;
        openModal("Remove school closure","Explain why this calendar entry should be removed.",
          '<form id="removeClosureForm" class="form-stack"><p>'+esc(closure.reason)+' · '+fmtDate(closure.start_date)+' – '+fmtDate(closure.end_date)+'</p>'+
          '<label class="field"><span>Reason for removal</span><textarea id="calendarRemoveReason" required minlength="3" maxlength="240" placeholder="Why is this closure being removed?"></textarea></label>'+
          '<p class="form-message hidden" id="calendarRemoveMessage" role="alert"></p></form>',
          '<button class="button ghost" id="calendarRemoveCancel" type="button">Cancel</button>'+
          '<button class="button danger" id="calendarRemoveConfirm" type="submit" form="removeClosureForm">Remove closure</button>');
        byId("calendarRemoveCancel").onclick=closeModal;
        byId("removeClosureForm").onsubmit=async e=>{
          e.preventDefault();const reason=String(byId("calendarRemoveReason")?.value||"").trim();
          if(reason.length<3){notify("A removal reason is required","Enter at least three characters.","error");return;}
          const b=byId("calendarRemoveConfirm");b.disabled=true;
          try{
            await certified("archive_school_closure",{target_closure_id:closure.id,reason_text:reason});
            closeModal();notify("Closure removed","The calendar entry was archived.");await renderSchoolCalendar();
          }catch(error){notify("Cannot remove closure",friendly(error),"error");}
          finally{if(b.isConnected)b.disabled=false;}
        };
      }));
    }catch(error){byId("content").innerHTML=sectionHead("School Calendar","Manage non-teaching days")+pageError(error);}
  }

  registerView({id:"school_calendar",label:"School Calendar",icon:"▦",subtitle:"Public holidays, mid-term breaks and non-teaching days",roles:["system_admin"],feature:"attendance",render:renderSchoolCalendar});
  registerView({id:"teacher_profile",label:"My Profile",icon:"♙",subtitle:"Teacher profile, photograph, qualifications, and assignments",roles:["class_teacher","subject_teacher"],render:renderTeacherProfile});
  registerView({id:"my_class",label:"My Class",icon:"▣",subtitle:"Assigned class, learners, and report progress",roles:["class_teacher"],render:renderMyClass});
  registerView({id:"attendance",label:"Attendance",icon:"✓",subtitle:"Daily class attendance and automatic term totals",roles:["class_teacher"],feature:"attendance",render:renderAttendance});
  registerView({id:"my_subjects",label:"My Subjects",icon:"⌘",subtitle:"Assigned subjects, classes, and assessment progress",roles:["class_teacher","subject_teacher"],render:renderMySubjects});
  registerView({id:"history",label:"Academic History",icon:"▧",subtitle:"Cumulative transcripts, lifecycle, transfers, and verification",roles:["class_teacher","subject_teacher"],feature:"academic_history",render:renderTeacherHistory});
  registerView({id:"insights",label:"Insights",icon:"◩",subtitle:"Performance, attendance, completion, and class trends",roles:["system_admin","principal","class_teacher","subject_teacher"],feature:"analytics",render:renderInsights});
  const teacherPages={
    archive_records:["Archive Records","Historical reports, assessments and attendance"],
    insights:["Insights","Performance, attendance and class trends"],
    notifications:["Notifications","School and workflow alerts"],
    dashboard:["Dashboard","Class and Subject Teacher Dashboard"],teacher_profile:["My Profile","My Teacher Profile"],
    my_class:["My Class","Assigned learners"],attendance:["Attendance","Class Attendance"],
    my_subjects:["My Subjects","My assigned subjects"],teacher_library:["Teacher Library","Schemes, lesson plans and resources"],
    sba_scores:["SBA Scores Entry","Assessment register"],students:["Students","Visible students"],
    student_services:["Student Services","Student Services Overview"],history:["Student Academic History","Transcript and published results"],
    timetable:["Timetable","Class Timetable"],reports:["Report Cards","Draft, approval and publication"]
  };
  const paths={
    edit:"M12 4H4v16h16v-8M10 14l1-4 8-8 3 3-8 8z",
    group:"M9 12a4 4 0 1 0 0-8 4 4 0 1 0 0 8M2 21v-2q0-4 7-4t7 4v2M16 4q6 4 0 8m3 4q3 1 3 5",
    book:"M12 6Q7 3 2 5v15q5-2 10 1 5-3 10-1V5q-5-2-10 1v15",
    school:"M3 21V9l9-6 9 6v12H3m6 0v-7h6v7M12 8v2",
    paper:"M5 2h10l4 4v16H5zM9 10h6m-6 4h6m-6 4h4",
    chart:"M3 3v18h18M8 16v-4m5 4V6m5 10V9",
    calendar:"M3 5h18v16H3zM7 3v4m10-4v4M3 10h18M8 15l3 3 5-5",
    bell:"M5 10a7 7 0 1 1 14 0q0 5 2 7H3q2-2 2-7M10 21q2 2 4 0",
    published:"M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M7 12l3 3 7-7",
    pending:"M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2",
    copy:"M9 9h12v12H9zM15 6V3H3v12h3"
  };
  const vector=key=>'<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[key]+'"/></svg>';
  const teachingArt= `<svg class="td-art" viewBox="0 0 420 210" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
<defs><linearGradient id="td-bk" x2="1" y2="1"><stop stop-color="#5b96ff"/><stop offset="1" stop-color="#1146c3"/></linearGradient><linearGradient id="td-ap" x2="1" y2="1"><stop stop-color="#ff9482"/><stop offset=".6" stop-color="#f94e52"/><stop offset="1" stop-color="#cc284c"/></linearGradient><linearGradient id="td-v" x2=".3" y2="1"><stop stop-color="#b795ff"/><stop offset="1" stop-color="#6647dc"/></linearGradient></defs>
<circle cx="252" cy="141" r="143" fill="#fff" opacity=".37"/><g fill="none" stroke="#fff" opacity=".7"><circle cx="252" cy="141" r="159"/><circle cx="252" cy="141" r="171"/></g>
<ellipse cx="234" cy="181" rx="150" ry="12" fill="#253fbc" opacity=".09"/>
<g stroke="#7498eb" stroke-width="2" fill="none" stroke-linecap="round"><path d="M50 114q-29-57 24-46t5 12Q41 62 118 36" stroke-dasharray="4 6"/><path d="m105 32 39-12-19 31-5-12z" fill="#fff"/><path d="m120 39 24-19M360 47v15m-8-7h16m9 75v10m-5-5h10"/></g>
<g transform="translate(309 24) rotate(17)"><path fill="#fb9e18" d="M0 9h24v131L12 166 0 140z"/><path fill="#ffdf74" d="M3 15h9v127H3z"/><path fill="#d07907" d="M18 15h6v127h-6z"/><rect width="24" height="22" rx="7" fill="#ff727c"/><path fill="#96b5dc" d="M0 15h24v12H0z"/><path fill="#ffe4c2" d="m0 140 6-4 6 4 6-4 6 4-12 26z"/><path fill="#193766" d="M7 155h10l-5 11z"/></g>
<g transform="translate(94 99) rotate(-5)"><rect y="44" width="207" height="43" rx="10" fill="#1848bd"/><rect y="40" width="209" height="42" rx="10" fill="url(#td-bk)"/><path fill="#f5f9ff" d="M54 47h155q-7 14 0 28H54q-14-15 0-28"/><path stroke="#c6d8f0" stroke-width="2" d="M61 55h144M54 65h149"/><path stroke="#89baff" stroke-width="4" d="M17 44v35m10-35v35"/><path fill="#ffbd2e" d="M163 61v37l10-8 10 8V61z"/></g>
<g transform="translate(112 99) rotate(3)"><rect width="187" height="37" rx="9" fill="#008e81"/><rect y="-4" width="187" height="36" rx="9" fill="#18bd9c"/><path fill="white" d="M0 2h142q12 13 0 24H0Q8 13 0 2"/><path stroke="#d9e4f5" stroke-width="2" d="M5 9h132M6 17h135"/><path stroke="#9df2d8" stroke-width="3" d="M160-1v31m8-31v31"/></g>
<g transform="translate(118 78) rotate(-3)"><rect width="153" height="29" rx="8" fill="#5737c3"/><rect y="-4" width="154" height="30" rx="7" fill="url(#td-v)"/><path fill="#fff" d="M31 1h123q-4 9 0 20H31q-7-11 0-20"/><path stroke="#d1daf7" d="M33 9h118m-111 5h111"/></g>
<g transform="translate(198 43)"><path fill="url(#td-ap)" d="M0-7C-49-26-34 34-14 33Q-1 30 8 33C35 37 47-25 0-7"/><path stroke="#653939" stroke-width="5" d="M0-5q-1-14-8-20"/><path fill="#009977" d="M0-10q0-25 29-22Q25-11 0-10"/><path stroke="#ffb9ad" stroke-linecap="round" stroke-width="5" d="M-17 0q-8 2-7 11" fill="none"/></g>
<path fill="#fff" d="M75 119q2 11 12 12-10 2-12 13-2-11-13-13 11-1 13-12M281 25q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9"/></svg>`;
  // A private checklist for the life of this login. Never treat a check as a register write.
  const dailyLists=new WeakMap();
  function teacherDay(root,grid,period,links,allowed){
    const session=state().session,teacherRole=role(),boot=state().boot;
    const term=arr(boot?.terms).find(t=>t.is_active),year=term?.academic_year_id;
    const now=new Date(),date=now.toISOString().slice(0,10),hour=now.getUTCHours();
    const weekday=now.toLocaleDateString("en-GB",{weekday:"long",timeZone:"Africa/Accra"});
    const calendar=now.toLocaleDateString("en-GB",{weekday:"long",day:"numeric",month:"long",year:"numeric",timeZone:"Africa/Accra"});
    const inTerm=!!term&&(!term.start_date||date>=term.start_date)&&(!term.end_date||date<=term.end_date);
    const week=inTerm&&term.start_date?1+Math.floor((Date.parse(date)-Date.parse(term.start_date))/604800000):null;
    const hero=document.createElement("section"),pair=document.createElement("div");
    hero.className="td-welcome";pair.className="grid two td-pair";
    const action=(id,label,key)=>allowed.has(id)?'<button type="button" class="button secondary" data-td="'+id+'">'+vector(key)+label+'</button>':"";
    hero.innerHTML='<div class="td-copy"><div class="td-date">'+vector("calendar")+esc(calendar)+'</div><h2></h2><p></p><div class="td-actions">'+
      (teacherRole==="class_teacher"?action("attendance","Take attendance","calendar"):action("my_subjects","My subjects","book"))+
      action("sba_scores","Enter scores","chart")+action("teacher_library","Lesson plans","paper")+'</div></div>'+teachingArt;
    const title=hero.querySelector("h2"),intro=hero.querySelector("p");
    const greet=hour<12?"Good morning":hour<17?"Good afternoon":"Good evening";
    title.textContent=greet+"!";
    intro.textContent="Loading your teaching day…";
    pair.innerHTML='<section class="panel"><div class="panel-header"><h3>Today’s lessons</h3>'+action("timetable","Timetable","calendar")+'</div><div class="td-schedule" aria-live="polite"></div></section>'+
      '<section class="panel"><div class="panel-header"><h3>My tasks</h3><span class="td-total"></span></div><div class="td-list"></div></section>';
    const schedule=pair.querySelector(".td-schedule"),list=pair.querySelector(".td-list");
    const scores=document.createElement("section");
    scores.className="panel td-performance";
    scores.innerHTML='<div class="panel-header"><h3>Subject performance</h3>'+action("insights","Insights","chart")+'</div><div class="td-results"></div>';
    const results=scores.lastElementChild;
    const summary=root.querySelector(".teach-summary");
    const chooser=document.createElement("select");
    chooser.setAttribute("aria-label","Dashboard class");
    const sender=document.createElement("div");sender.className="td-context";
    sender.append(period);if(week>0)period.append(" · Week "+week);
    root.prepend(sender);sender.after(hero);grid.after(pair);
    const tools=document.createElement("section");tools.className="panel td-tools";
    tools.innerHTML='<div class="panel-header"><h3>Teaching tools</h3></div>';
    links.replaceWith(tools);tools.append(links);root.append(tools);
    const live=()=>hero.isConnected&&state().view==="dashboard"&&state().session===session&&role()===teacherRole;
    let chosen=null,token=0;
    const navigate=id=>{
      if(!live()||!allowed.has(id))return;
      if(chosen&&id==="students")state().studentClassFilter=chosen.id;
      if(chosen&&id==="attendance")local.attendance={termId:term?.id,classId:chosen.id};
      if(chosen&&id==="timetable")state().teacherTimetable=chosen.id;
      if(chosen&&id==="reports")state().reportClassFilter=chosen.id;
      if(chosen&&id==="insights")local.insights={termId:term?.id,classId:chosen.id};
      nav(id);
    };
    for(const host of [hero,pair,scores])host.addEventListener("click",e=>{
      const id=e.target.closest("[data-td]")?.dataset.td;if(id)navigate(id);
    });
    if(hero.querySelector("button"))hero.querySelector("button").className="button primary";
    const tasks=[
      ["sba_scores","Review SBA scores","Check the assessment register","Assessments"],
      ["reports","Review report cards","Check drafts and returned work","Reports"],
      ["teacher_library","Prepare the next lesson","Open lesson plans and resources","Planning"],
      teacherRole==="class_teacher"?["attendance","Check attendance","Review the class register","Class"]:["my_subjects","Review assignments","Check classes and subjects","Subjects"]
    ].filter(([id])=>allowed.has(id));
    function checklist(){
      const key=[date,teacherRole,term?.id,chosen?.id].join(":");
      if(!dailyLists.has(session))dailyLists.set(session,new Map());
      const day=dailyLists.get(session);
      if(!day.has(key))day.set(key,new Set());
      const done=day.get(key);
      list.innerHTML='<progress aria-label="Tasks completed" max="'+Math.max(1,tasks.length)+'"></progress>'+
        tasks.map(([id,label,note,tag])=>'<div class="td-task"><input type="checkbox" aria-label="'+label+'" value="'+id+'"><button type="button" data-td="'+id+'"><strong>'+label+'</strong><small>'+note+'</small></button><span>'+tag+'</span></div>').join("")+
        '<small>Personal checklist · This session only</small>';
      function paint(){
        pair.querySelector(".td-total").textContent=done.size+" of "+tasks.length+" done";
        list.firstElementChild.value=done.size;
      }
      list.querySelectorAll("input").forEach(input=>{
        input.checked=done.has(input.value);
        input.onchange=()=>{if(input.checked)done.add(input.value);else done.delete(input.value);paint();};
      });paint();
    }
    function showLessons(rows){
      const minute=hour*60+now.getUTCMinutes(),mins=v=>Number(String(v).slice(0,2))*60+Number(String(v).slice(3,5));
      const today=rows.filter(e=>String(e.day_of_week).trim().toLowerCase()===weekday.toLowerCase()||Number(e.day_of_week)===(now.getUTCDay()||7))
        .sort((a,b)=>String(a.period_start).localeCompare(String(b.period_start)));
      intro.textContent=chosen.name+" · "+(today.length?today.length+" scheduled lesson"+(today.length===1?"":"s")+" today.":"No lessons scheduled today.");
      schedule.innerHTML=today.slice(0,recordLimit).map(e=>{
        const past=minute>=mins(e.period_end),active=!past&&minute>=mins(e.period_start);
        return '<button type="button" data-td="timetable" class="td-lesson '+(active?"now":past?"past":"")+'"><span>'+esc(String(e.period_start).slice(0,5))+'<small>'+esc(String(e.period_end).slice(0,5))+'</small></span><span>'+esc(e.subject_name||"Lesson")+'<small>'+esc(chosen.name)+'</small></span><b>'+(active?"Now":past?"Ended":"Upcoming")+'</b></button>';
      }).join("")||'<p>No lessons for '+esc(weekday)+'. Open the timetable to see the week.</p>';
      if(today.length>recordLimit)schedule.insertAdjacentHTML("beforeend","<small>Showing "+recordLimit+" of "+today.length+" periods. Open Timetable for the full day.</small>");
    }
    function showResults(data){
      const a=data.summary,subjects=data.subjects.filter(s=>Number.isFinite(s.average)&&s.average>=0&&s.average<=100);
      const kpi=(label,value,detail,id)=>'<article class="stat-card"><div><span>'+esc(label)+'</span><strong>'+esc(value)+'</strong><small>'+esc(detail)+'</small></div>'+(allowed.has(id)?'<button class="td-hit" data-td="'+id+'" aria-label="Open '+esc(label)+'"></button>':"")+'</article>';
      const students=data.classes[0]?.students;
      const first=teacherRole==="class_teacher"?kpi("Class size",students??"—",chosen.name,"my_class")+kpi("Attendance",a.attendance_rate==null?"—":n(a.attendance_rate,1)+"%","Term to date","attendance"):
        kpi("Assigned classes",chooser.options.length,"Teaching assignments","my_subjects")+kpi("Learners",students??"—",chosen.name,"students");
      grid.innerHTML=first+kpi("Mean score",a.average==null?"—":n(a.average,1)+"%",chosen.name,"insights")+kpi("Reports",data.classes[0]?.reports??"—",chosen.name+" · This term","reports");
      grid.onclick=e=>{const id=e.target.closest("[data-td]")?.dataset.td;if(id)navigate(id);};
      results.innerHTML='<p>'+esc(chosen.name)+' · '+esc(term.name)+' · Assigned subjects</p>'+(subjects.length?
        '<div class="td-bars">'+subjects.slice(0,8).map(s=>'<div><b>'+n(s.average,1)+'%</b><i style="height:'+Math.min(100,Math.round(s.average))+'px"></i><small>'+esc(s.subject_name)+'</small></div>').join("")+'</div>'+
        (subjects.length>8?'<small>Showing 8 of '+subjects.length+'. Open Insights for all subjects.</small>':""):'<p>No scored subjects yet.</p>');
    }
    const initial=grid.innerHTML;
    async function start(){
      const profile=await certified("get_my_teacher_profile",{});
      if(!live())return;
      const classes=await window.EdusentiaTeacherClasses(profile);
      if(!live())return;
      const name=String(profile?.teacher?.full_name||"").trim().split(/\s+/)[0];
      if(name)title.textContent=greet+", "+name+"!";
      if(!profile?.linked||!classes.length){intro.textContent="No class assigned yet.";schedule.textContent="Your lessons will appear after class assignment.";return;}
      for(const c of classes)chooser.add(new Option(c.name||"Class",c.id));
      sender.append(chooser);
      if(term&&allowed.has("insights")){
        const old=summary.lastElementChild,details=document.createElement("details");
        details.className="td-extra";
        details.innerHTML="<summary>Class performance across assignments</summary>";
        summary.after(details);details.append(old);summary.prepend(scores);
      }
      function update(){
        const request=++token,valid=()=>live()&&request===token;
        chosen=classes[chooser.selectedIndex];checklist();
        intro.textContent=chosen.name+" · "+currentRoleLabel();
        grid.innerHTML=initial;
        schedule.textContent="Loading timetable…";
        if(!inTerm)schedule.textContent="No academic term is in session today.";
        else if(!allowed.has("timetable")||!profile?.teacher?.id||!year)schedule.textContent="No timetable available.";
        else certified("get_class_timetable_console",{target_academic_year_id:year,target_class_id:chosen.id}).then(data=>{
          if(valid())showLessons(arr(data?.entries).filter(e=>e.teacher_id===profile.teacher.id));
        }).catch(()=>{if(valid())schedule.textContent="Timetable unavailable. Open Timetable to retry.";});
        if(!term||!allowed.has("insights"))return;
        results.textContent="Loading assigned subjects…";
        assignedInsights(profile,classes,term.id,chosen.id).then(data=>{if(valid())showResults(data);})
          .catch(()=>{if(valid())results.textContent="Scores unavailable. Open Insights to retry.";});
      }
      chooser.onchange=update;update();
    }
    checklist();
    start().catch(()=>{if(live()){intro.textContent=currentRoleLabel();schedule.textContent="Unable to load teaching assignments. Refresh to retry.";}});
  }

  // Reuse the shell's role-scoped metrics and wired buttons on each new dashboard.
  function styleTeacherDashboard(root){
    const head=root.querySelector(".eds-teacher-dashboard-head");
    const grid=root.querySelector(".stat-grid");
    const summary=grid?.nextElementSibling;
    const period=summary?.querySelector(".panel-header p");
    const chart=summary?.querySelector(".metric-row");
    const progress=summary?.querySelector(".progress");
    if(!head||!grid||!period||!chart||!progress||!state().session)return;
    const shell=window.EdusentiaShell;
    const allowed=new Set(shell.orderedNavItems().map(item=>item.id));
    const links=document.createElement("section");
    links.className="teach-links";
    links.setAttribute("aria-label","Quick actions");
    const icons={my_class:"group",attendance:"calendar",my_subjects:"book",teacher_library:"school",sba_scores:"chart",reports:"paper"};
    for(const id of Object.keys(icons)){
      if(!allowed.has(id))continue;
      let button=head.querySelector('[data-dashboard-view="'+id+'"]');
      if(!button&&id==="sba_scores"){
        button=document.createElement("button");
        button.textContent="SBA Scores Entry";
        button.onclick=()=>shell.navigate(id);
      }
      if(!button)continue;
      button.className="";
      button.type="button";
      button.dataset.teacherIcon=icons[id];
      button.insertAdjacentHTML("afterbegin",'<span class="teacher-icon">'+vector(icons[id])+'</span>');
      links.append(button);
    }
    period.className="teach-period";
    head.replaceWith(period);
    if(links.childElementCount)grid.after(links);
    summary.classList.add("teach-summary");
    const title=summary.querySelector(".panel-header h3");
    if(title)title.textContent="Report publication";
    const rate=chart.querySelector(".eds-metric-completion strong")?.textContent;
    if(!rate)return;
    const body=document.createElement("div");
    body.className="teach-progress";
    body.innerHTML='<div class="teach-ring" style="--published:'+Math.min(100,Math.max(0,parseFloat(rate)||0))+'%"><strong>'+esc(rate)+'</strong></div><dl></dl>';
    for(const metric of chart.querySelectorAll(".metric")){
      const label=metric.querySelector("span")?.textContent;
      const value=metric.querySelector("strong")?.textContent;
      if(label&&value)body.lastElementChild.insertAdjacentHTML("beforeend","<div><dt>"+esc(label)+"</dt><dd>"+esc(value)+"</dd></div>");
    }
    chart.replaceWith(body);
    progress.remove();
    title?.insertAdjacentHTML("afterend","<p>Across all assignments</p>");
    teacherDay(root,grid,period,links,allowed);
  }
  // Shared academic context, kept separate from the application's page banner.
  function teacherDetails(root,view){
    const allowed=id=>S.orderedNavItems().some(x=>x.id===id);
    const action=(host,id,icon,name,hint,run)=>{
      const el=document.createElement("button");el.dataset.destination=id;el.type="button";el.className="ta-row";
      el.innerHTML=vector(icon)+"<span><b>"+esc(name)+"</b><small>"+esc(hint)+"</small></span><span aria-hidden='true'>›</span>";
      el.onclick=run;host.append(el);
    };
    if(view==="teacher_library"){
      const tab=root.querySelector(".teacher-workspace-tab[aria-selected=true]");
      if(tab&&!tab.dataset.positioned){
        tab.dataset.positioned="1";
        const area=tab.parentElement;
        area.scrollLeft=Math.max(0,tab.offsetLeft-area.offsetLeft-12);
      }
    }
    if(view==="teacher_profile"){
      const profile=root.querySelector(".teacher-profile-layout");
      if(!profile||profile.querySelector(".ta-links"))return;
      const host=document.createElement("section");host.className="panel ta-links";
      host.innerHTML='<div class="panel-header"><h3>Teaching responsibilities</h3></div>';
      profile.firstElementChild.after(host);
      if(allowed("my_subjects"))action(host,"my_subjects","book","Subject allocations","Assigned subjects and classes",()=>nav("my_subjects"));
      if(allowed("timetable"))action(host,"timetable","calendar","Weekly schedule","View teaching periods",()=>nav("timetable"));
      if(allowed("notifications"))action(host,"notifications","bell","Notification preferences","School and academic updates",async()=>{
        await nav("notifications");
        if(state().view==="notifications")root.querySelector(".school-inbox .gw-tabs button:last-child")?.click();
      });
    }
    if(view==="archive_records"){
      const main=root.querySelector("#ar-main"),term=root.querySelector('select[data-field="term"]');
      if(!main||!term||main.previousElementSibling?.classList.contains("ta-links"))return;
      const prior=[...term.options].filter(o=>o.value&&!o.selected&&!o.textContent.includes("· Current"));
      if(!prior.length)return;
      const host=document.createElement("section");host.className="panel ta-links";
      host.innerHTML='<div class="panel-header"><h3>Other archived terms</h3></div>';
      main.before(host);
      const year=root.querySelector('select[data-field="year"]')?.selectedOptions[0]?.textContent;
      for(const option of prior)action(host,"archive","paper",[year,option.textContent].filter(Boolean).join(" · "),"View archived records",()=>{
        term.value=option.value;term.dispatchEvent(new Event("change",{bubbles:true}));
      });
    }
    if(view!=="insights"||!allowed("sba_scores"))return;
    const chart=root.querySelector(".tw-charts");
    if(!chart||root.querySelector(".ta-breakdown"))return;
    const term=byId("insightsTerm")?.value,group=byId("insightsClass")?.value;
    if(!term)return;
    const holder=document.createElement("section");holder.className="panel ta-breakdown";
    holder.innerHTML='<div class="panel-header"><h3>Assessment breakdown</h3><button class="button secondary small">Score register</button></div><div class="ta-pad"><label class="field"><span>Class and subject</span><select></select></label><div role="status">Loading assigned assessments…</div></div>';
    chart.after(holder);
    const select=holder.querySelector("select"),display=holder.querySelector("[role=status]"),link=holder.querySelector("button");
    link.disabled=true;select.disabled=true;
    const active=()=>holder.isConnected&&state().view==="insights";
    api().request("/api/sba/context").then(({result:c})=>{
      if(!active())return;
      const list=arr(c?.assignments).filter(a=>c.enabled&&(!group||group===a.class_id)&&arr(c.scopes).some(s=>
        s.term_id===term&&s.subject_id===a.subject_id&&s.class_id===a.class_id));
      if(!list.length){display.textContent="No approved assessments for this selection.";select.parentElement.hidden=true;return;}
      list.forEach((a,i)=>select.add(new Option(a.class_name+" · "+a.subject_name,String(i))));
      select.disabled=link.disabled=false;
      link.onclick=()=>{state().teacherScoreTarget={...list[select.selectedIndex],teacherTerm:term};nav("sba_scores");};
      let token=0;
      select.onchange=async()=>{
        const current=++token,a=list[select.selectedIndex];
        display.textContent="Loading component scores…";
        try{
          const query=new URLSearchParams({term_id:term,class_id:a.class_id,subject_id:a.subject_id});
          const {result}=await api().request("/api/sba/roster?"+query);
          if(!active()||current!==token)return;
          display.innerHTML=arr(result?.components).map(c=>{
            const maximum=Number(c.maximum_score);
            const marks=arr(result.rows).map(r=>r.raw_scores?.[c.id]).filter(v=>v!=null&&v!==""&&maximum>0&&v>=0&&v<=maximum);
            const pct=marks.length?100*marks.reduce((sum,v)=>sum+Number(v),0)/marks.length/maximum:null;
            return '<div class="ta-meter"><div>'+esc(c.code||c.name)+' · '+esc(c.weight)+'% weight<b>'+(pct==null?"No scores yet":pct.toFixed(1)+"%")+'</b></div><div class="ta-track"><i style="width:'+(pct||0)+'%"></i></div></div>';
          }).join("")||"No assessment components available.";
        }catch{if(active()&&current===token)display.textContent="Assessment scores unavailable.";}
      };
      select.onchange();
    }).catch(()=>{if(active())display.textContent="Assessment breakdown unavailable.";});
  }

  function teacherRegisters(root,view){
    teacherDetails(root,view);
    if(["notifications","dashboard","student_services"].includes(view))return;
    if(!root.querySelector(".panel,.ta-assignments,.ar-root,.ssp"))return;
    const boot=state().boot;
    const select=root.querySelector("#reportTerm,#insightsTerm,#attendanceTerm,#sbaTerm,#teacherLibraryTerm");
    const terms=arr(boot?.terms),term=terms.find(t=>select?t.id===select.value:t.is_active);
    const year=arr(boot?.academic_years).find(y=>y.id===term?.academic_year_id);
    const label=[year?.name,term?.name||select?.selectedOptions[0]?.textContent].filter(Boolean).join(" · ");
    let strip=root.querySelector(":scope > .ta-period");
    if(!strip&&view!=="archive_records"){
      strip=document.createElement("div");strip.className="ta-period";
      strip.innerHTML=vector("calendar")+"<span></span>";root.prepend(strip);
    }
    if(strip){
      const period=view==="timetable"?byId("timetableYear")?.selectedOptions[0]?.textContent:label;
      strip.hidden=!period;if(strip.lastChild.textContent!==(period||""))strip.lastChild.textContent=period||"";
    }
    const heading=(parent,title)=>{
      if(!parent||parent.querySelector(":scope > .ta-title"))return;
      const head=document.createElement("div");head.className="panel-header ta-title";
      head.innerHTML="<h3>"+esc(title)+"</h3>";parent.prepend(head);
    };
    if(view==="teacher_profile")heading(root.querySelector(".teacher-profile-hero")?.parentElement,"Teacher details");

    if(!["reports","students"].includes(view))return;
    const reports=view==="reports";
    const panel=root.querySelector(reports?"#reportResults":"#studentCertifiedResults")?.closest(".panel");
    if(!panel)return;
    heading(panel,reports?"Term reports":"Learner directory");
    const key=reports?select?.value:term?.id;
    let slot=root.querySelector(".ta-summary");
    if(slot?.dataset.scope===view+key)return;
    slot?.remove();
    if(!key)return;
    slot=document.createElement("div");slot.className="ta-summary";slot.dataset.scope=view+key;
    panel.before(slot);
    certified("get_role_dashboard",{target_term_id:key}).then(m=>{
      if(!slot.isConnected||state().view!==view||!m)return;
      const total=Number(m.reports),published=Number(m.published);
      if(reports){
        if(!Number.isFinite(total)||!Number.isFinite(published)||published>total||published<0)return;
        const percent=progress(published,total);
        const metric=(icon,title,value)=>'<div class="ta-count ta-count-'+icon+'">'+
          vector(icon)+'<dl><dt>'+title+'</dt><dd>'+value+'</dd></dl></div>';
        slot.innerHTML='<section class="panel ta-publication" aria-label="Report publication">'+
          '<div class="ta-overview"><div class="teach-ring" style="--published:'+percent+'%;--rest:'+(total?'#ffb640':'#dce6f3')+'">'+
          '<strong>'+(total?percent+"%":"—")+'</strong></div>'+
          '<div><h3>Report publication</h3><p>All assigned classes<br>'+esc(label)+'</p></div></div>'+
          '<div class="ta-counts">'+metric("published","Published",published)+metric("pending","Unpublished",total-published)+
          metric("paper","Total reports",total)+'</div></section>';
      }else{
        slot.innerHTML='<div class="stat-grid">'+stat("blue","","Assigned classes",m.assigned_classes??"—")+stat("green","","Learners",m.active_students??"—")+stat("purple","","Assigned subjects",m.assigned_subjects??"—")+stat("gold","","Open reports",m.draft_returned??"—")+'</div>';
      }
    }).catch(()=>slot.hidden=true);
  }

  function teacherPresentation(){
    const shell=byId("appShell"),root=byId("content");
    if(!shell||!root||typeof MutationObserver==="undefined")return;
    const observer=new MutationObserver(paint);
    function paint(){
      observer.disconnect();
      try{
        const view=state().view,meta=teacherPages[view],enabled=isTeacher();
        shell.classList.toggle("teacher-portal",enabled&&!!meta);
        const bell=byId("notificationButton")?.querySelector("span");
        if(!enabled){
          if(bell?.dataset.teacherBell){bell.textContent="◆";delete bell.dataset.teacherBell;}
          return;
        }
        if(bell&&!bell.dataset.teacherBell){bell.innerHTML=vector("bell");bell.dataset.teacherBell="1";}
        const navLabel=shell.querySelector('[data-view="history"] .nav-label')?.firstChild;
        if(navLabel?.nodeType===3&&navLabel.nodeValue!=="Student Academic History")navLabel.nodeValue="Student Academic History";
        const notice=shell.querySelector('[data-view="notifications"] .nav-icon');
        if(notice&&!notice.querySelector("svg"))notice.innerHTML=vector("bell");
        if(!meta)return;
        shell.dataset.teacherView=view;
        let subtitle=meta[1];
        if(view==="notifications")subtitle=state().boot?.tenant?.name||subtitle;
        if(view==="my_class")subtitle=root.querySelector(".teacher-classes h3")?.textContent||subtitle;
        if(view==="students")subtitle=(root.querySelector("#studentCertifiedResults footer span")?.textContent.split(" of ")[1]||"")+" visible students";
        if(view==="sba_scores")subtitle=["sbaYear","sbaTerm","sbaClass","sbaSubject"].map(id=>byId(id)?.selectedOptions[0]?.textContent).filter(Boolean).join(" • ")||subtitle;
        for(const [id,val] of [["pageTitle",meta[0]],["pageSubtitle",subtitle],["sbaSaveAll","Save draft"],["sbaSubmit","Submit for approval"]]){
          const el=byId(id);if(el&&el.textContent!==val)el.textContent=val;
        }
        if(view==="dashboard")styleTeacherDashboard(root);
        else teacherRegisters(root,view);
        if(byId("studentSearchCertified"))byId("studentSearchCertified").placeholder="Search by name, student ID, or class";
        
        root.querySelectorAll(".stat-card,.teacher-library-metric,.sba-metric,.ssm,.panel-header h3,.section-title h4,.ssp h3,.ar-metrics>div,.ar-card h3").forEach(el=>{
          if(el.dataset.teacherIcon)return;
          const label=el.textContent.toLowerCase();
          const key=el.closest("[data-notification-id]")?"bell":/student|learner|wellbeing|enrolled/.test(label)?"group":/subject|resource|scheme/.test(label)?"book":/period|day|attendance|timetable|completed/.test(label)?"calendar":/performance|progress|average/.test(label)?"chart":/class/.test(label)?"school":"paper";
          const icon=el.querySelector(".stat-icon")||document.createElement("span");
          icon.className="teacher-icon";icon.innerHTML=vector(key);el.prepend(icon);el.dataset.teacherIcon=key;
        });
        root.querySelectorAll(".ss .ssa").forEach(group=>{
          if(group.querySelector("details")||group.children.length<2)return;
          const actions=menu([]);actions.append(...group.children);group.append(actions);
        });
        root.querySelectorAll("table").forEach(table=>{
          const headings=[...table.querySelectorAll("thead tr:last-child th")].map(th=>th.textContent.trim().replace(/(\S)Out of/,"$1 • Out of"));
          table.querySelectorAll("tbody tr").forEach(row=>{
            [...row.cells].forEach((cell,i)=>cell.dataset.teacherLabel=cell.colSpan===1?headings[i]||"":"");
            const cell=row.cells[0];
            if(cell&&cell.colSpan===1&&/^(student|learner)$/i.test(headings[0])&&!cell.querySelector("img,.cell-main,.teacher-avatar,input")){
              const name=(cell.querySelector("strong")||cell).textContent;
              cell.insertAdjacentHTML("afterbegin",'<span aria-hidden="true" class="teacher-avatar">'+esc(initials(name))+'</span>');
            }
          });
        });
        root.querySelectorAll(".teacher-profile-hero p,.transcript-profile .metric:first-child strong").forEach(el=>{
          if(el.querySelector("button"))return;
          const value=el.textContent.split(" • ")[0];if(!value||value==="—")return;
          const button=document.createElement("button");button.className="teacher-copy";button.type="button";button.ariaLabel="Copy identifier";button.innerHTML=vector("copy");
          button.onclick=async()=>{try{await navigator.clipboard.writeText(value);notify("Copied");}catch{notify("Copy unavailable",value,"warning");}};
          el.append(button);
        });
      }finally{
        for(const el of [root,byId("mainNav"),byId("pageTitle")])if(el)observer.observe(el,{childList:true,subtree:true});
      }
    }
    paint();
  }
  if(typeof document!=="undefined"&&document.getElementById)teacherPresentation();
})();
