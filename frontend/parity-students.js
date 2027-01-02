(() => {
  "use strict";
  const P=window.EdusentiaParity;if(!P)return;
  const {registerView,api,certified,certifiedAllRows,role,esc,status,formatDate,formatDateTime,formatAmount,loading,empty,pageError,byId,friendly,currentRole,isSystemAdmin,modal,openModal,closeModal,formValues,optionRows,yesNo,showMessage,downloadBlob,safeName,sha256,csvParse,academicConfig}=P;
  const shellState=()=>window.EdusentiaShell?.state||{};
  // ---------- Students: reusable admission numbering + protected photo parity ----------
  const studentPhotoUrls=new Map();
  const studentPhotoRequests=new Map();
  const STUDENT_BACKGROUND_CONCURRENCY=4;
  function studentInitials(row={}){
    const parts=[row.first_name,row.middle_name,row.last_name].filter(Boolean);
    const words=(parts.join(" ")||"Student").trim().split(/\s+/).filter(Boolean);
    return esc(((words[0]?.[0]||"S")+(words.length>1?(words.at(-1)?.[0]||""):"")).toUpperCase());
  }
  function studentAvatarHtml(row={}){
    const initials=studentInitials(row);
    return row.photo_url
      ?`<span class="staff-avatar-photo"><img data-student-photo="${esc(row.photo_url)}" data-student-id="${esc(row.id||"")}" alt="Student photograph"><span>${initials}</span></span>`
      :`<span class="avatar">${initials}</span>`;
  }
  async function studentPhotoUrl(studentId,photoPath){
    const id=String(studentId||"").trim(),path=String(photoPath||"").trim();if(!id||!path)return "";
    const cacheKey=id+"|"+path;if(studentPhotoUrls.has(cacheKey))return studentPhotoUrls.get(cacheKey);
    if(studentPhotoRequests.has(cacheKey))return studentPhotoRequests.get(cacheKey);
    const pending=api().downloadStudentPhoto(id,path).then(blob=>{
      const url=URL.createObjectURL(blob);
      studentPhotoUrls.set(cacheKey,url);
      return url;
    }).finally(()=>studentPhotoRequests.delete(cacheKey));
    studentPhotoRequests.set(cacheKey,pending);
    return pending;
  }
  async function hydrateStudentPhotos(root=document){
    const images=[...root.querySelectorAll("[data-student-photo]")];
    let next=0;
    const worker=async()=>{
      while(next<images.length){
        const img=images[next++];
        // A filter change or navigation can remove an older list while
        // protected photographs are still loading.
        if(!img.isConnected)continue;
        const id=img.dataset.studentId,path=img.dataset.studentPhoto;
        if(!id||!path)continue;
        try{
          const url=await studentPhotoUrl(id,path);
          if(!img.isConnected)continue;
          img.onload=()=>img.parentElement?.classList.add("loaded");
          img.src=url;
        }catch(error){console.warn("student_photo_display_failed",error);}
      }
    };
    await Promise.all(Array.from({length:Math.min(STUDENT_BACKGROUND_CONCURRENCY,images.length)},()=>worker()));
  }
  async function hydrateStudentEditPermissions(box){
    const buttons=[...box.querySelectorAll("[data-student-view]")];
    let next=0;
    const worker=async()=>{
      while(next<buttons.length){
        const button=buttons[next++],row=button.closest("tr");
        if(!row?.isConnected)continue;
        try{
          if(!await canEditStudent(button.dataset.studentView)||!row.isConnected)continue;
          const cell=row.querySelector(".table-actions");
          if(!cell||cell.querySelector("[data-student-edit]"))continue;
          const edit=document.createElement("button");
          edit.className="button secondary small";
          edit.textContent="Edit";
          edit.dataset.studentEdit=button.dataset.studentView;
          edit.onclick=async()=>{
            const config=await academicConfig();
            openStudentEditor({config,years:config?.academic_years||[],classes:config?.classes||[]},button.dataset.studentView);
          };
          cell.append(edit);
        }catch(error){console.warn("student_edit_permission_check_failed",error);}
      }
    };
    await Promise.all(Array.from({length:Math.min(STUDENT_BACKGROUND_CONCURRENCY,buttons.length)},()=>worker()));
  }
  const canEditStudent=async id=>Boolean(id)&&Boolean(await certified("can_edit_student_record",{target_student_id:id}));
  async function renderStudents(){
    byId("content").innerHTML=`<div class="page-head"><div><h3>Students</h3><p>Certified student directory, enrolment and bulk admission tools.</p></div></div>${loading("Loading certified student workspace")}`;
    let config;
    try{config=await academicConfig();}catch(error){byId("content").innerHTML=pageError(error);return;}
    const teacherLimit=globalThis.EdusentiaShell?.recordPageSize??6;
    const teacherDirectory=["class_teacher","subject_teacher"].includes(currentRole());
    const classes=teacherDirectory?await window.EdusentiaTeacherClasses():Array.isArray(config?.classes)?config.classes:[],years=Array.isArray(config?.academic_years)?config.academic_years:[];
    const requestedClass=classes.some(c=>String(c.id)===String(shellState().studentClassFilter||""))?String(shellState().studentClassFilter):"";
    if(!requestedClass)shellState().studentClassFilter="";
    const canManage=isSystemAdmin()||["principal","academic_admin","records_officer"].includes(currentRole());
    byId("content").innerHTML=`
      <div class="page-head"><div><h3>Student Directory</h3><p>Secure student, guardian, and enrolment records</p></div>
        <div class="page-actions">${isSystemAdmin()?'<button id="studentImportButton" class="button outline" type="button">Import CSV</button><button id="studentExcelButton" class="button outline" type="button">Export Excel</button><button id="studentExportButton" class="button outline" type="button">Export CSV</button><button id="promotionCutoffButton" class="button ghost" type="button">Promotion cutoff</button>':""}${canManage?'<button id="studentAddButton" class="button primary" type="button">Add student</button>':""}</div></div>
      <section class="panel">
        <form id="studentFilters" class="toolbar">
          <label class="search"><span class="sr-only">Search students</span><input id="studentSearchCertified" type="search" placeholder="Name or admission number"></label>
          <select id="studentClassFilter"><option value="">${["class_teacher","subject_teacher"].includes(currentRole())?"All assigned classes":"All classes"}</option>${classes.map(c=>`<option value="${esc(c.id)}" ${String(c.id)===String(requestedClass)?"selected":""}>${esc(c.name)}</option>`).join("")}</select>
          <select id="studentStatusFilter"><option value="">All statuses</option><option value="active">Active</option><option value="graduated">Graduated</option><option value="withdrawn">Withdrawn</option><option value="suspended">Suspended</option></select>
          ${["system_admin","principal"].includes(currentRole())?'<select id="studentArchiveFilter"><option value="active">Current</option><option value="archived">Archived</option><option value="all">All</option></select>':""}
          <button class="button secondary" type="submit">Search</button>
        </form>
        <div id="studentCertifiedResults">${loading("Loading students")}</div>
      </section>`;
    byId("studentFilters")?.addEventListener("submit",e=>{e.preventDefault();loadCertifiedStudents();});
    byId("studentClassFilter")?.addEventListener("change",()=>{shellState().studentClassFilter=byId("studentClassFilter").value;loadCertifiedStudents();});
    byId("studentStatusFilter")?.addEventListener("change",()=>loadCertifiedStudents());
    byId("studentArchiveFilter")?.addEventListener("change",()=>loadCertifiedStudents());
    byId("studentAddButton")?.addEventListener("click",()=>openStudentEditor({config,years,classes}));
    byId("studentImportButton")?.addEventListener("click",()=>openStudentImport({years,classes}));
    byId("studentExcelButton")?.addEventListener("click",exportStudentsCsv);
    byId("studentExportButton")?.addEventListener("click",exportStudentsCsv);
    byId("promotionCutoffButton")?.addEventListener("click",openPromotionCutoff);
    await loadCertifiedStudents();
  }

  async function loadCertifiedStudents(){
    const teacherLimit=globalThis.EdusentiaShell?.recordPageSize??6;
    const teacherDirectory=["class_teacher","subject_teacher"].includes(currentRole());
    return renderStudentPage();

    async function renderStudentPage(requestedPage=1,lastPage=false){
      const batchSize=isSystemAdmin()?(globalThis.EdusentiaShell?.directoryBatchSize??96):100;
      const directoryPage=(teacherDirectory||isSystemAdmin())&&Number.isInteger(requestedPage)&&requestedPage>0?requestedPage:1;
      const box=byId("studentCertifiedResults");if(!box)return;
      const canManage=isSystemAdmin()||["principal","academic_admin","records_officer"].includes(currentRole());
      box.innerHTML=loading("Loading students");
      try{
        const data=await certified("search_students_v5",{
          search_text:byId("studentSearchCertified")?.value?.trim()||"",
          target_class_id:byId("studentClassFilter")?.value||null,
          target_status:byId("studentStatusFilter")?.value||null,
          archive_filter:byId("studentArchiveFilter")?.value||"active",
          page_number:directoryPage,page_size:teacherDirectory?teacherLimit:batchSize
        });
        const rows=Array.isArray(data?.rows)?data.rows:[];
        if(isSystemAdmin()){
          box.directoryPages={last:lastPage===true,index:directoryPage,size:batchSize,total:Number(data?.total)||rows.length,load:renderStudentPage};
        }
        if(!rows.length){box.innerHTML=empty("No student records match the selected filters.");return;}
        box.innerHTML=`<div class="table-wrap eds-student-directory-scroll" aria-label="Student directory, scroll to view additional students"><table><thead><tr><th>Student</th><th>Admission no.</th><th>Class</th><th>Academic year</th><th>Roll no.</th><th>Status</th><th>Actions</th></tr></thead><tbody>
          ${rows.map(row=>`<tr><td><div class="cell-main">${studentAvatarHtml(row)}<span class="cell-copy"><strong>${esc([row.first_name,row.middle_name,row.last_name].filter(Boolean).join(" "))}</strong><small>${esc(row.gender||"—")} • ${formatDate(row.date_of_birth)}</small></span></div></td><td><strong class="eds-student-public-admission">${esc(row.public_admission_no||row.admission_no||"—")}</strong>${row.public_admission_no?`<small class="eds-student-canonical-id">System: ${esc(row.admission_no||"")}</small>`:""}</td><td>${esc(row.class_name||"—")}</td><td>${esc(row.academic_year_name||"—")}</td><td>${esc(row.roll_number||"—")}</td><td>${status(row.archived?"archived":row.status)}</td><td><div class="table-actions"><button class="button ghost small" data-student-view="${esc(row.id)}">View</button>${row.enrollment_id&&!row.archived&&["class_teacher","subject_teacher"].includes(currentRole())?`<button class="button outline small" data-student-report="${esc(row.enrollment_id)}" data-student-report-class="${esc(row.class_id||"")}">Report</button>`:""}${canManage&&!row.archived?`<button class="button secondary small" data-student-edit="${esc(row.id)}">Edit</button>`:""}${isSystemAdmin()&&!row.archived?`<button class="button danger small" data-student-archive="${esc(row.id)}">Remove</button>`:""}${isSystemAdmin()&&row.archived?`<button class="button success small" data-student-restore="${esc(row.id)}">Restore</button>`:""}</div></td></tr>`).join("")}
        </tbody></table></div>`;
        // Make the visible directory interactive as soon as its verified rows
        // arrive. Neither individual R2 images nor row-level teacher checks
        // may hold the global page-ready or connection indicator open.
        box.querySelectorAll("[data-student-view]").forEach(b=>b.onclick=()=>openStudentRecord(b.dataset.studentView));
        box.querySelectorAll("[data-student-report]").forEach(b=>b.onclick=()=>{shellState().pendingReportEnrollmentId=b.dataset.studentReport;shellState().reportClassFilter=b.dataset.studentReportClass||"";window.EdusentiaShell?.navigate?.("reports");});
        box.querySelectorAll("[data-student-edit]").forEach(b=>b.onclick=async()=>{const config=await academicConfig();openStudentEditor({config,years:config?.academic_years||[],classes:config?.classes||[]},b.dataset.studentEdit);});
        box.querySelectorAll("[data-student-archive]").forEach(b=>b.onclick=()=>archiveStudent(b.dataset.studentArchive));
        box.querySelectorAll("[data-student-restore]").forEach(b=>b.onclick=()=>restoreStudent(b.dataset.studentRestore));
        void hydrateStudentPhotos(box);
        if(currentRole()==="class_teacher")void hydrateStudentEditPermissions(box);
        if(teacherDirectory&&box.querySelector){
          const total=Number(data.total??rows.length),start=(directoryPage-1)*teacherLimit;
          box.querySelector("th:nth-child(2)").textContent="Student ID";
          box.querySelectorAll(".table-actions").forEach((group,i)=>{
            group.replaceWith(window.EdusentiaTeacherActions(rows[i]));
          });
          box.insertAdjacentHTML("beforeend",`<footer class="panel-footer"><span>Showing ${start+1}–${start+rows.length} of ${total}</span><div class="button-row"><button type="button" class="button secondary small" ${directoryPage===1?"disabled":""}>Previous</button><button type="button" class="button primary small" ${start+rows.length>=total?"disabled":""}>Next</button></div></footer>`);
          box.querySelectorAll("footer button").forEach((btn,i)=>btn.onclick=()=>renderStudentPage(directoryPage+(i?1:-1)));
        }
      }catch(error){box.innerHTML=pageError(error);}
    }
  }

  async function openStudentRecord(id){
    try{
      const data=await certified("get_student_record_v5",{target_student_id:id}),student=data?.student||{},enrolments=Array.isArray(data?.enrollments)?data.enrollments:[],guardians=Array.isArray(data?.guardians)?data.guardians:[],reports=Array.isArray(data?.reports)?data.reports:[];
      let photoUrl="";if(student.id&&student.photo_url){try{photoUrl=await studentPhotoUrl(student.id,student.photo_url);}catch(_){}}
      const recordPhoto=photoUrl?`<img class="student-record-photo" src="${esc(photoUrl)}" alt="Student photograph">`:`<span class="avatar large">${studentInitials(student)}</span>`;
      const editable=!student.archived && (await canEditStudent(id));
      openModal([student.first_name,student.middle_name,student.last_name].filter(Boolean).join(" ")||"Student",student.public_admission_no?student.public_admission_no+" · System: "+student.admission_no:student.admission_no||"",`
        <div class="grid two"><section class="panel pad"><div class="cell-main">${recordPhoto}<div class="cell-copy"><strong>${esc([student.first_name,student.middle_name,student.last_name].filter(Boolean).join(" "))}</strong><small>${esc(student.gender||"—")} • ${formatDate(student.date_of_birth)}</small><small>${status(student.archived?"archived":student.status)}</small></div></div><div class="hr"></div><div class="section-title"><h4>Guardians</h4></div>${guardians.length?guardians.map(g=>'<div class="metric"><strong>'+esc(g.full_name||"Guardian")+'</strong><span>'+esc(g.relationship||"Guardian")+' • '+esc(g.phone||"No phone")+' • '+esc(g.email||"No email")+'</span></div>').join(""):'<p class="help-text">No guardian record</p>'}</section>
        <section class="panel pad"><div class="section-title"><h4>Enrolment History</h4></div>${enrolments.length?enrolments.map(e=>'<div class="diff-row"><span>'+esc(e.academic_year_name||"")+' • '+esc(e.class_name||"")+'</span><b>'+(e.active?"Active":"Closed")+'</b></div>').join(""):'<p class="help-text">No enrolment record</p>'}<div class="hr"></div><div class="section-title"><h4>Report Cards</h4></div>${reports.length?reports.slice(0,10).map(r=>'<div class="diff-row"><span>'+esc(r.term_name||r.report_number||"Report")+'</span><b>'+esc(String(r.status||"draft").replaceAll("_"," "))+'</b></div>').join(""):'<p class="help-text">No report cards</p>'}</section></div>`,
        '<button id="studentRecordClose" class="button ghost" type="button">Close</button>'+(editable?'<button id="studentRecordEdit" class="button primary" type="button">Edit student</button>':''));
      byId("studentRecordClose").onclick=closeModal;
      byId("studentRecordEdit")?.addEventListener("click",async()=>{closeModal();const config=await academicConfig();openStudentEditor({config,years:config?.academic_years||[],classes:config?.classes||[]},id);});
    }catch(error){alert(friendly(error));}
  }
  async function archiveStudent(id){
    if(!await window.EdusentiaConfirm("Remove this student from the current directory? Historical records and reports remain preserved."))return;
    try{const removed=await certified("archive_student",{target_student_id:id,reason_text:"Student removed from active records"});if(removed!==true)throw new Error("The remove operation did not complete.");window.EdusentiaNotify("Student removed","The student was removed from the active directory and historical records were preserved.","success");await loadCertifiedStudents();}catch(error){window.EdusentiaNotify("Student not removed",friendly(error),"error");}
  }
  async function restoreStudent(id){
    if(!await window.EdusentiaConfirm("Restore this student to the current directory?"))return;
    try{await certified("restore_student",{target_student_id:id,reason_text:"Student restored to active records"});await loadCertifiedStudents();}catch(error){alert(friendly(error));}
  }
  async function exportStudentsCsv(event){
    if(!isSystemAdmin())return;
    const button=event.currentTarget,excel=button.id==="studentExcelButton";
    const {session,boot}=shellState(),tenant=boot?.tenant;
    const current=()=>session===shellState().session&&tenant===shellState().boot?.tenant&&isSystemAdmin();
    button.disabled=true;
    try{
      const data=await certifiedAllRows("search_students_v5",{search_text:byId("studentSearchCertified")?.value?.trim()||"",target_class_id:byId("studentClassFilter")?.value||null,target_status:byId("studentStatusFilter")?.value||null,archive_filter:byId("studentArchiveFilter")?.value||"active"});
      if(!current())return;
      const rows=Array.isArray(data?.rows)?data.rows:[],cell=v=>'"'+String(v??"").replaceAll('"','""')+'"',lines=[["admission_no","public_admission_no","full_name","gender","date_of_birth","class","academic_year","roll_number","status"].join(",")];
      const records=rows.map(r=>[r.admission_no,r.public_admission_no||"",[r.first_name,r.middle_name,r.last_name].filter(Boolean).join(" "),r.gender,r.date_of_birth,r.class_name,r.academic_year_name,r.roll_number,r.archived?"archived":r.status]);
      if(excel){
        const school={};
        for(const key of ["name","motto","address","phone","website","email","logo_url","logo_path"]){
          school[key]=[data?.school?.[key],tenant?.settings?.[key],tenant?.[key]].map(v=>String(v??"").trim()).find(Boolean)||"";
        }
        school.name=data?.school?.school_name||data?.school?.name||tenant?.name||school.name;
        const ref=school.logo_url||school.logo_path;
        const logo=await window.EdusentiaDirectory.crest(ref);
        if(!current())return;
        if(ref&&!logo&&!confirm("The school logo could not be loaded. Export with a text letterhead only?"))return;
        downloadBlob("student-directory.xlsx",window.EdusentiaDirectory.build(records,school,logo));
        return;
      }
      records.forEach(row=>lines.push(row.map(cell).join(",")));
      downloadBlob("student-directory.csv",new Blob([lines.join("\n")],{type:"text/csv;charset=utf-8"}));
    }catch(error){if(current())alert(friendly(error));}finally{button.disabled=false;}
  }
  function admissionClassPrefix(name){
    const value=String(name||"").trim().toUpperCase().replace(/\s+/g," ");
    if(/^BASIC\s*\d+[A-Z]?$/.test(value))return "BS";
    if(/^KINDERGARTEN\s*KG\s*\d+[A-Z]?$/.test(value)||/^KINDERGARTEN\s*\d+[A-Z]?$/.test(value)||/^KG\s*\d+[A-Z]?$/.test(value))return "KG";
    if(/^NURSERY\s*\d+[A-Z]?$/.test(value))return "NS";
    if(value==="CRECHE"||value==="CRÈCHE")return "CR";
    return value.replace(/[^A-Z0-9]/g,"").slice(0,6)||"CLASS";
  }

  async function openStudentEditor(ctx,id=""){
    let record={student:{status:"active",gender:"Male"},enrollments:[],guardians:[]};
    if(id){if(!await canEditStudent(id))throw new Error("Only the assigned main class teacher or School System Administrator may edit this student.");record=await certified("get_student_record_v5",{target_student_id:id});}
    if(!id&&!isSystemAdmin())throw new Error("Only the School System Administrator may register students.");
    const teacherEdit=currentRole()==="class_teacher";
    let guardians=[],directoryReady=false;
    if(isSystemAdmin()){
      try{
        const accounts=await certified("list_guardian_portal_accounts",{search_text:""});
        if(Array.isArray(accounts)){guardians=accounts;directoryReady=true;}
      }catch{ /* Preserve existing links until the directory can be reloaded. */ }
    }
    const student=record.student||{},latest=record.enrollments?.[0]||{},guardian=record.guardians?.find(g=>g.is_primary)||record.guardians?.[0]||{};
    const previousPortal=String(guardian.auth_user_id||"");
    if(previousPortal&&!guardians.some(g=>String(g.id)===previousPortal)){
      guardians.push({id:previousPortal,full_name:"Existing account (preserve link)"});
    }
    const admission=student.admission_no||"";
    let photoUrl="";if(student.id&&student.photo_url){try{photoUrl=await studentPhotoUrl(student.id,student.photo_url);}catch(_){}}
    const initials=studentInitials(student);
    openModal(id?"Edit Student":"Add Student",id?(student.public_admission_no||admission):"Create a certified student. Both the permanent system admission and any applicable short public code are generated when saved.",`
      <form id="studentCertifiedForm" class="form-stack"><input type="hidden" name="id" value="${esc(student.id||"")}"><input type="hidden" name="updated_at" value="${esc(student.updated_at||"")}">
      <div class="staff-photo-editor">${photoUrl?`<img id="studentPhotoPreview" src="${esc(photoUrl)}" alt="Student photograph">`:`<span id="studentPhotoPreview">${initials}</span>`}<label class="field"><span>Student photograph</span><input id="studentPhotoFile" type="file" accept="image/jpeg,image/png,image/webp" ${teacherEdit?"disabled":""}><small>${teacherEdit?"Photograph changes require the School System Administrator.":"JPEG, PNG or WebP. The photograph is stored privately in the school’s dedicated R2 space."}</small></label></div>
      <div class="form-grid three">
        <label class="field"><span>Admission number</span><input id="studentAdmissionDisplay" value="${esc(id?(student.public_admission_no||admission):"Generated automatically on save")}" readonly aria-readonly="true"><small id="studentAdmissionHint">${id?(student.public_admission_no?"Permanent public ID. System record: "+esc(admission):"Original system admission number. Historical identity is preserved."):"Select the class. A short public ID is created where the school has a public code; canonical admission remains unchanged."}</small></label>
        <label class="field"><span>First name</span><input name="first_name" value="${esc(student.first_name||"")}" required></label>
        <label class="field"><span>Middle name</span><input name="middle_name" value="${esc(student.middle_name||"")}"></label>
        <label class="field"><span>Last name</span><input name="last_name" value="${esc(student.last_name||"")}" required></label>
        <label class="field"><span>Gender</span><select name="gender">${["Male","Female","Other"].map(v=>'<option '+(v===student.gender?"selected":"")+'>'+v+'</option>').join("")}</select></label>
        <label class="field"><span>Date of birth</span><input type="date" name="date_of_birth" value="${esc(String(student.date_of_birth||"").slice(0,10))}"></label>
        <label class="field"><span>Status</span><select name="status">${["active","graduated","withdrawn","suspended"].map(v=>'<option value="'+v+'" '+(v===student.status?"selected":"")+'>'+v.replaceAll("_"," ")+'</option>').join("")}</select></label>
        <label class="field"><span>Academic year</span><select name="academic_year_id" ${teacherEdit?"disabled":""}>${optionRows(ctx.years,"id","name",latest.academic_year_id||"","No enrolment")}</select></label>
        <label class="field"><span>Class</span><select name="class_id" ${teacherEdit?"disabled":""}>${optionRows(ctx.classes,"id","name",latest.class_id||"","No enrolment")}</select></label>
        <label class="field"><span>Roll number</span><input type="number" min="1" name="roll_number" ${teacherEdit?"disabled":""} value="${esc(latest.roll_number||"")}"></label>
      </div>${teacherEdit?'<p class="help-text">Guardian details and class placement can only be changed by the School System Administrator.</p>':""}<fieldset ${teacherEdit?'disabled style="display:none"':""}><div class="section-title"><h4>Primary Guardian</h4></div><div class="form-grid three"><input type="hidden" name="guardian_id" value="${esc(guardian.id||"")}">
        <label class="field"><span>Full name</span><input name="guardian_name" value="${esc(guardian.full_name||student.guardian_name||"")}"></label>
        <label class="field"><span>Relationship</span><input name="relationship" value="${esc(guardian.relationship||"Guardian")}"></label>
        <label class="field"><span>Telephone</span><input name="guardian_phone" value="${esc(guardian.phone||student.guardian_phone||"")}"></label>
        <label class="field"><span>Email</span><input type="email" name="guardian_email" value="${esc(guardian.email||student.guardian_email||"")}"></label>
        <label class="field"><span>Portal account</span><select name="guardian_auth_user_id" ${directoryReady?"":"disabled"}><option value="">No linked account</option>${(Array.isArray(guardians)?guardians:[]).map(item=>'<option value="'+esc(item.id||"")+'" '+(String(item.id||"")===String(guardian.auth_user_id||"")?"selected":"")+'>'+esc(item.full_name||item.email||"Guardian")+(item.email?" • "+esc(item.email):"")+'</option>').join("")}</select><small>${directoryReady?"For siblings, select the same verified parent account on each student record.":"Account list unavailable. The current link will be preserved."}</small></label>
        <label class="field"><span>Address</span><input name="guardian_address" value="${esc(guardian.address||"")}"></label>
        <label class="check-field"><input type="checkbox" name="guardian_notify" ${guardian.can_receive_notifications!==false?"checked":""}><span>Receive notifications</span></label>
      </div></fieldset><p id="studentCertifiedMessage" class="form-message hidden" role="alert"></p></form>`,
      '<button id="studentCertifiedCancel" class="button ghost" type="button">Cancel</button><button id="studentCertifiedSave" class="button primary" type="submit" form="studentCertifiedForm">Save student</button>');
    const studentForm=byId("studentCertifiedForm");
    const refreshAdmissionHint=()=>{
      if(id)return;
      const classId=studentForm.elements.class_id.value;
      const selected=(ctx.classes||[]).find(item=>String(item.id)===String(classId));
      const prefix=selected?admissionClassPrefix(selected.name):"";
      byId("studentAdmissionHint").textContent=selected
        ? "This class uses "+prefix+". The lowest available number is allocated atomically when the student is saved. Numbers released by removed students are reused; an active student's number remains unchanged on promotion."
        : "Select the admission class. Example: Basic 3 → NIS000001-STU-BS003.";
    };
    studentForm.elements.class_id?.addEventListener("change",refreshAdmissionHint);
    refreshAdmissionHint();
    let localPhotoPreview="";
    byId("studentPhotoFile").onchange=e=>{
      const file=e.target.files?.[0];if(!file)return;
      if(!["image/jpeg","image/png","image/webp"].includes(String(file.type||"").toLowerCase())){showMessage("studentCertifiedMessage","Student photographs must be JPEG, PNG or WebP images.");e.target.value="";return;}
      if(file.size>8*1024*1024){showMessage("studentCertifiedMessage","Student photographs must be 8 MB or smaller.");e.target.value="";return;}
      if(localPhotoPreview)URL.revokeObjectURL(localPhotoPreview);localPhotoPreview=URL.createObjectURL(file);
      const current=byId("studentPhotoPreview"),next=document.createElement("img");next.id="studentPhotoPreview";next.alt="Student photograph";next.src=localPhotoPreview;current?.replaceWith(next);
    };
    byId("studentCertifiedCancel").onclick=()=>{if(localPhotoPreview)URL.revokeObjectURL(localPhotoPreview);closeModal();};
    studentForm.onsubmit=async e=>{
      e.preventDefault();const button=byId("studentCertifiedSave");button.disabled=true;
      try{
        // Event.currentTarget is only valid while the event is being dispatched.
        // Use the captured form across the awaited student permission check.
        const v=formValues(studentForm);
        if(id&&!await canEditStudent(id))throw new Error("You are not assigned as this student’s main class teacher.");
        if(Boolean(v.academic_year_id)!==Boolean(v.class_id))throw new Error("Academic year and class must be selected together.");
        if(!id&&(!v.academic_year_id||!v.class_id))throw new Error("Academic year and class are required for a new student so the admission number can be generated.");
        if(!teacherEdit){
          const target=directoryReady?String(v.guardian_auth_user_id??previousPortal):previousPortal;
          if(target!==previousPortal){
            const account=guardians.find(g=>String(g.id)===target);
            if(target&&(!account||!String(v.guardian_name||"").trim()))throw new Error("Enter the guardian name and select an active account.");
            const child=[v.first_name,v.last_name,student.admission_no].filter(Boolean).join(" ");
            const change=target?"I verified that "+[account.full_name,account.email].filter(Boolean).join(" • ")+" is authorised to access "+child+" in the family portal.":"Remove family portal access through this guardian record for "+child+"?";
            if(!await window.EdusentiaConfirm(change+(previousPortal&&target?" This replaces the existing link for this student.":"")))return;
          }
          v.guardian_auth_user_id=target;
        }
        const payload={student:{id:v.id||"",updated_at:v.updated_at||"",admission_no:student.admission_no||"",first_name:String(v.first_name||"").trim(),middle_name:String(v.middle_name||"").trim(),last_name:String(v.last_name||"").trim(),gender:v.gender,date_of_birth:v.date_of_birth||"",status:v.status||"active",photo_url:student.photo_url||""},enrollment:teacherEdit?{}:v.academic_year_id&&v.class_id?{academic_year_id:v.academic_year_id,class_id:v.class_id,roll_number:v.roll_number||"",active:true}:{},guardian:teacherEdit?{}:{id:v.guardian_id||"",full_name:String(v.guardian_name||"").trim(),relationship:String(v.relationship||"Guardian").trim(),phone:String(v.guardian_phone||"").trim(),email:String(v.guardian_email||"").trim(),address:String(v.guardian_address||"").trim(),auth_user_id:v.guardian_auth_user_id||"",is_primary:true,can_view_reports:guardian.can_view_reports!==false,can_receive_notifications:studentForm.elements.guardian_notify?.checked!==false},reason:id?"Student record updated":"Student registered"};
        let saved=await certified("save_student",{payload}),file=byId("studentPhotoFile")?.files?.[0];
        if(file){
          const savedStudent=saved?.student||saved;
          const studentId=savedStudent?.id||student.id;
          if(!studentId)throw new Error("The student photograph owner could not be verified.");
          const uploaded=await api().uploadFile(file,"student-photos",{subfolder:studentId});
          const photoPath=String(uploaded.referencePath||String(uploaded.objectKey||"").split("/student-photos/")[1]||"").trim();
          if(!photoPath||!photoPath.startsWith(studentId+"/"))throw new Error("The student photograph path could not be verified.");
          saved=await certified("set_student_photo",{target_student_id:studentId,target_photo_url:photoPath,expected_updated_at:savedStudent?.updated_at||null});
        }
        if(localPhotoPreview){URL.revokeObjectURL(localPhotoPreview);localPhotoPreview="";}
        closeModal();await loadCertifiedStudents();
      }catch(error){showMessage("studentCertifiedMessage",friendly(error));}
      finally{button.disabled=false;}
    };
  }

  function openStudentImport(ctx){
    openModal("Import students","CSV headers should include first_name, last_name and gender. Admission numbers are generated automatically from the selected class; imported rows are numbered in alphabetical order.",`
      <form id="studentImportForm" class="form-stack"><div class="form-grid">
        <label class="field"><span>Academic year</span><select name="academic_year_id" required>${optionRows(ctx.years,"id","name")}</select></label>
        <label class="field"><span>Class</span><select name="class_id" required>${optionRows(ctx.classes,"id","name")}</select></label>
        <label class="field full"><span>CSV file</span><input name="file" type="file" accept=".csv,text/csv" required></label>
      </div><div id="studentImportPreview" class="muted">Validate the file before importing.</div><p id="studentImportMessage" class="form-message hidden" role="alert"></p></form>`,
      '<button id="studentImportCancel" class="button ghost" type="button">Cancel</button><button id="studentImportValidate" class="button secondary" type="button">Validate</button><button id="studentImportRun" class="button primary" type="button" disabled>Import valid rows</button>');
    let validation=null,fileName="";
    byId("studentImportCancel").onclick=closeModal;
    byId("studentImportValidate").onclick=async()=>{
      const form=byId("studentImportForm"),file=form.elements.file.files?.[0],button=byId("studentImportValidate");showMessage("studentImportMessage","");
      if(!file){showMessage("studentImportMessage","Select a CSV file.");return;}
      button.disabled=true;
      try{
        const v=formValues(form),rows=csvParse(await file.text());
        validation=await certified("validate_student_import",{rows,target_academic_year_id:v.academic_year_id,target_class_id:v.class_id,filename:file.name});
        fileName=file.name;
        byId("studentImportPreview").innerHTML=`<div class="detail-grid"><div><span>Total rows</span><strong>${esc(validation.total||0)}</strong></div><div><span>Valid</span><strong>${esc(validation.valid_count||0)}</strong></div><div><span>Invalid</span><strong>${esc(validation.invalid_count||0)}</strong></div></div>${validation.invalid_count?`<p class="muted">${esc((validation.errors||[]).slice(0,5).map(x=>`Row ${x.row_number}: ${x.message}`).join(" • "))}</p>`:""}`;
        byId("studentImportRun").disabled=!Number(validation.valid_count||0);
      }catch(error){showMessage("studentImportMessage",friendly(error));}
      finally{button.disabled=false;}
    };
    byId("studentImportRun").onclick=async()=>{
      const button=byId("studentImportRun");if(!validation?.valid_count)return;button.disabled=true;
      try{await certified("bulk_import_students",{rows:validation.valid_rows,filename:fileName});closeModal();await loadCertifiedStudents();}
      catch(error){showMessage("studentImportMessage",friendly(error));}
      finally{button.disabled=false;}
    };
  }

  function openPromotionCutoff(){
    openModal("Promotion cutoff","Set the Term 3 automatic promotion threshold. Certified rules allow 40–60%.",`
      <form id="promotionCutoffForm" class="form-stack"><label class="field"><span>Promotion cutoff (%)</span><input name="score" type="number" min="40" max="60" step="1" value="50" required></label><p id="promotionCutoffMessage" class="form-message hidden" role="alert"></p></form>`,
      '<button id="promotionCutoffCancel" class="button ghost" type="button">Cancel</button><button id="promotionCutoffSave" class="button primary" type="submit" form="promotionCutoffForm">Save cutoff</button>');
    byId("promotionCutoffCancel").onclick=closeModal;
    byId("promotionCutoffForm").onsubmit=async e=>{
      e.preventDefault();const button=byId("promotionCutoffSave");button.disabled=true;
      try{const result=await certified("save_promotion_cutoff",{target_score:Number(formValues(e.currentTarget).score)});showMessage("promotionCutoffMessage",`Saved. ${Number(result?.reports_recalculated||0)} reports recalculated.`,"success");}
      catch(error){showMessage("promotionCutoffMessage",friendly(error));}
      finally{button.disabled=false;}
    };
  }

  window.EdusentiaTeacherRecord=id=>{if(["class_teacher","subject_teacher"].includes(currentRole()))return openStudentRecord(id);};
  registerView({id:"students",label:"Students",icon:"◉",subtitle:"Student records and enrolment",roles:["system_admin","class_teacher","subject_teacher"],render:renderStudents});
})();

