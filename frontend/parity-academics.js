(() => {
  "use strict";
  const P=window.EdusentiaParity;if(!P)return;
  const {registerView,certified,esc,status,formatDate,loading,pageError,byId,friendly,openModal,closeModal,formValues,optionRows,showMessage}=P;
  const S={tab:"periods",data:null,components:[],assignmentClassSelections:new Set(),assignmentSubjectSelections:new Set(),assignmentExpanded:false};
  const arr=v=>Array.isArray(v)?v:[];
  const num=(v,d=0)=>Number.isFinite(Number(v))?Number(v):d;
  const title=v=>String(v||"").replaceAll("_"," ").replace(/\b\w/g,m=>m.toUpperCase());
  function toast(a,b="",kind="success"){const root=byId("toastStack");if(!root){if(kind==="error")alert(a+(b?": "+b:""));return;}const n=document.createElement("div");n.className="toast "+kind;n.innerHTML="<strong>"+esc(a)+"</strong>"+(b?"<span>"+esc(b)+"</span>":"");root.appendChild(n);setTimeout(()=>n.remove(),4500);}
  const list=(rows,selected="",blank="Select")=>optionRows(arr(rows),"id","name",selected,blank);
  async function refresh(){S.data=await certified("get_academic_configuration",{});renderTab();}
  function activeYear(){return arr(S.data?.academic_years).find(x=>x.is_active)||arr(S.data?.academic_years)[0]||null;}
  function activeTerm(){return arr(S.data?.terms).find(x=>x.is_active)||arr(S.data?.terms)[0]||null;}
  function teacherName(id,recordId){return arr(S.data?.teacher_records).find(x=>x.id===recordId)?.full_name||arr(S.data?.profiles).find(x=>x.id===id)?.full_name||"—";}
  function scopeName(row){const p=[];if(row.academic_year_id)p.push(arr(S.data?.academic_years).find(x=>x.id===row.academic_year_id)?.name);if(row.term_id)p.push(arr(S.data?.terms).find(x=>x.id===row.term_id)?.name);if(row.class_id)p.push(arr(S.data?.classes).find(x=>x.id===row.class_id)?.name);if(row.subject_id)p.push(arr(S.data?.subjects).find(x=>x.id===row.subject_id)?.name);return p.filter(Boolean).join(" • ")||"School-wide";}
  async function renderAcademics(){
    byId("content").innerHTML='<div class="page-head"><div><h3>Academic Configuration</h3><p>Periods, classes, subjects, assessment, and promotion</p></div></div>'+loading("Loading academic configuration");
    try{
      S.data=await certified("get_academic_configuration",{});
      byId("content").innerHTML='<div class="page-head"><div><h3>Academic Configuration</h3><p>Periods, classes, subjects, assessment, and promotion</p></div></div><div class="tabs">'+[["periods","Academic Periods"],["classes","Classes and Subjects"],["assessment","Assessment Schemes"],["grading","Grading Scales"],["promotion","Class Promotion"]].map(([id,label])=>'<button class="tab '+(S.tab===id?"active":"")+'" data-academic-tab="'+id+'">'+label+'</button>').join("")+'</div><div id="academicPanel"></div>';
      byId("content").querySelectorAll("[data-academic-tab]").forEach(b=>b.onclick=()=>{S.tab=b.dataset.academicTab;renderTab();});
      renderTab();
    }catch(e){byId("content").innerHTML=pageError(e);}
  }
  function renderTab(){
    const root=byId("academicPanel");if(!root)return;byId("content").querySelectorAll("[data-academic-tab]").forEach(b=>b.classList.toggle("active",b.dataset.academicTab===S.tab));
    ({periods,classes,assessment,grading,promotion}[S.tab]||periods)();
  }
  function periods(){
    const years=arr(S.data?.academic_years),terms=arr(S.data?.terms);
    byId("academicPanel").innerHTML='<div class="grid two"><section class="panel"><div class="panel-header"><div><h3>Academic Years</h3><p>'+years.length+' configured</p></div><button class="button primary small" id="addYear">Add year</button></div><div class="table-wrap"><table><thead><tr><th>Name</th><th>Dates</th><th>Status</th><th></th></tr></thead><tbody>'+years.map(r=>'<tr><td><strong>'+esc(r.name)+'</strong></td><td>'+formatDate(r.start_date)+' – '+formatDate(r.end_date)+'</td><td>'+(r.is_active?'<span class="status published">Active</span>':'<span class="status draft">Inactive</span>')+'</td><td><div class="table-actions"><button class="button ghost small" data-year-edit="'+esc(r.id)+'">Edit</button>'+(!r.is_active?'<button class="button danger small" data-year-remove="'+esc(r.id)+'">Remove</button>':"")+'</div></td></tr>').join("")+'</tbody></table></div></section><section class="panel"><div class="panel-header"><div><h3>Terms</h3><p>'+terms.length+' configured</p></div><button class="button primary small" id="addTerm">Add term</button></div><div class="table-wrap"><table><thead><tr><th>Term</th><th>Academic Year</th><th>Status</th><th></th></tr></thead><tbody>'+terms.map(r=>'<tr><td><div class="cell-copy"><strong>'+esc(r.name)+'</strong><small>'+formatDate(r.start_date)+' – '+formatDate(r.end_date)+'</small><small>'+(r.next_term_begins?"Next term reopens: "+formatDate(r.next_term_begins):"Next-term reopening date not set")+'</small></div></td><td>'+esc(years.find(x=>x.id===r.academic_year_id)?.name||"")+'</td><td>'+(r.is_active?'<span class="status published">Active</span>':'<span class="status draft">Inactive</span>')+'</td><td><div class="table-actions"><button class="button ghost small" data-term-edit="'+esc(r.id)+'">Edit</button>'+(!r.is_active?'<button class="button success small" data-term-active="'+esc(r.academic_year_id)+'|'+esc(r.id)+'">Activate</button><button class="button danger small" data-term-remove="'+esc(r.id)+'">Remove</button>':"")+'</div></td></tr>').join("")+'</tbody></table></div></section></div>';
    byId("addYear").onclick=()=>yearEditor();byId("addTerm").onclick=()=>termEditor();
    byId("academicPanel").querySelectorAll("[data-year-edit]").forEach(b=>b.onclick=()=>yearEditor(b.dataset.yearEdit));
    byId("academicPanel").querySelectorAll("[data-term-edit]").forEach(b=>b.onclick=()=>termEditor(b.dataset.termEdit));
    byId("academicPanel").querySelectorAll("[data-year-remove]").forEach(b=>b.onclick=()=>archive("academic_year",b.dataset.yearRemove));
    byId("academicPanel").querySelectorAll("[data-term-remove]").forEach(b=>b.onclick=()=>archive("term",b.dataset.termRemove));
    byId("academicPanel").querySelectorAll("[data-term-active]").forEach(b=>b.onclick=async()=>{const [y,t]=b.dataset.termActive.split("|");try{await certified("set_active_period",{target_academic_year_id:y,target_term_id:t});toast("Active academic period updated");await refresh();}catch(e){toast("Period not activated",friendly(e),"error");}});
  }
  function yearEditor(id=""){const row=arr(S.data?.academic_years).find(x=>x.id===id)||{};openModal(id?"Edit Academic Year":"Add Academic Year","",'<form id="academicEntityForm" class="form-grid"><label class="field full"><span>Name</span><input name="name" value="'+esc(row.name||"")+'" required></label><label class="field"><span>Start date</span><input type="date" name="start_date" value="'+esc(String(row.start_date||"").slice(0,10))+'"></label><label class="field"><span>End date</span><input type="date" name="end_date" value="'+esc(String(row.end_date||"").slice(0,10))+'"></label><p id="academicEntityMessage" class="form-message hidden full"></p></form>','<button class="button ghost" id="academicEntityCancel">Cancel</button><button class="button primary" id="academicEntitySave">Save</button>');bindEntitySave("academic_years",id); }
  function termEditor(id=""){const row=arr(S.data?.terms).find(x=>x.id===id)||{};openModal(id?"Edit Term":"Add Term","",'<form id="academicEntityForm" class="form-grid"><label class="field full"><span>Academic year</span><select name="academic_year_id" required>'+list(S.data?.academic_years,row.academic_year_id||activeYear()?.id)+'</select></label><label class="field"><span>Name</span><input name="name" value="'+esc(row.name||"")+'" required></label><label class="field"><span>Sequence</span><input type="number" min="1" max="6" name="sequence" value="'+esc(row.sequence||1)+'" required></label><label class="field"><span>Start date</span><input type="date" name="start_date" value="'+esc(String(row.start_date||"").slice(0,10))+'"></label><label class="field"><span>End date</span><input type="date" name="end_date" value="'+esc(String(row.end_date||"").slice(0,10))+'"></label><label class="field full"><span>Next-term reopening date</span><input type="date" name="next_term_begins" value="'+esc(String(row.next_term_begins||"").slice(0,10))+'"><small>This date is printed on applicable report cards.</small></label><p id="academicEntityMessage" class="form-message hidden full"></p></form>','<button class="button ghost" id="academicEntityCancel">Cancel</button><button class="button primary" id="academicEntitySave">Save</button>');bindEntitySave("terms",id);}
  function bindEntitySave(type,id){byId("academicEntityCancel").onclick=closeModal;byId("academicEntitySave").onclick=async()=>{const form=byId("academicEntityForm");if(!form.reportValidity())return;const v=formValues(form);if(type==="terms"&&v.next_term_begins&&v.end_date&&v.next_term_begins<=v.end_date){showMessage("academicEntityMessage","Next-term reopening date must be after the current term end date.");return;}for(const k of ["sequence","level_order","display_order"])if(k in v)v[k]=num(v[k]);for(const k of ["start_date","end_date","next_term_begins","class_teacher_record_id"])if(k in v&&!v[k])v[k]=null;if(form.elements.active)v.active=form.elements.active.checked;const b=byId("academicEntitySave");b.disabled=true;try{await certified("save_academic_entity",{entity_type:type,payload:{...v,id:id||null,reason:id?"Academic record updated":"Academic record created"}});closeModal();toast("Academic record saved");await refresh();}catch(e){showMessage("academicEntityMessage",friendly(e));}finally{b.disabled=false;}};}
  async function archive(type,id){if(!id){toast("Record not removed","The selected record is missing its identifier.","error");return;}if(!await window.EdusentiaConfirm("Remove this academic record from current configuration? Published historical records remain preserved."))return;try{const removed=await certified("archive_academic_entity",{entity_type:type,target_id:id,reason_text:title(type)+" removed"});if(removed!==true)throw new Error("The remove operation did not complete.");toast("Academic record removed");await refresh();}catch(e){toast("Record not removed",friendly(e),"error");}}

  function classSubjectAssignmentGroups(assignments=[]){
    const groups=new Map();
    assignments.forEach(row=>{
      const key=String(row.teacher_id||"__unassigned__");
      if(!groups.has(key))groups.set(key,{
        key,
        teacher_id:row.teacher_id||null,
        teacher_name:row.teacher_name||"Unassigned",
        rows:[],
        classes:new Map(),
        subjects:new Map(),
        active_count:0,
        inactive_count:0
      });
      const group=groups.get(key);
      group.rows.push(row);
      if(row.class_id||row.class_name)group.classes.set(String(row.class_id||row.class_name),row.class_name||"Class");
      if(row.subject_id||row.subject_name)group.subjects.set(String(row.subject_id||row.subject_name),row.subject_name||"Subject");
      if(row.active===false)group.inactive_count+=1;else group.active_count+=1;
    });
    return [...groups.values()].sort((a,b)=>String(a.teacher_name).localeCompare(String(b.teacher_name),undefined,{sensitivity:"base"}));
  }
  function assignmentCountText(count,singular,plural=singular+"s"){return count+" "+(count===1?singular:plural);}
  function assignmentNamesPreview(values,limit=3){
    const names=[...values.values()];
    if(!names.length)return "—";
    if(names.length<=limit)return names.join(", ");
    return names.slice(0,limit).join(", ")+" +"+(names.length-limit);
  }

  function classes(){
    const classes=arr(S.data?.classes),subjects=arr(S.data?.subjects),assignments=arr(S.data?.class_subjects);
    const assignmentGroups=classSubjectAssignmentGroups(assignments);
    const activeAssignments=assignments.filter(x=>x.active!==false).length;
    const activeTeachers=assignmentGroups.filter(group=>group.active_count>0).length;
    const compactRows=assignmentGroups.length?assignmentGroups.map(group=>'<tr><td><div class="cell-copy"><strong>'+esc(group.teacher_name)+'</strong><small>'+(group.teacher_id?"Assigned teacher":"No teacher selected")+'</small></div></td><td><div class="assignment-count"><strong>'+esc(assignmentCountText(group.classes.size,"class","classes"))+'</strong><small title="'+esc([...group.classes.values()].join(", "))+'">'+esc(assignmentNamesPreview(group.classes))+'</small></div></td><td><div class="assignment-count"><strong>'+esc(assignmentCountText(group.subjects.size,"subject"))+'</strong><small title="'+esc([...group.subjects.values()].join(", "))+'">'+esc(assignmentNamesPreview(group.subjects))+'</small></div></td><td><strong>'+group.rows.length+'</strong></td><td><div class="assignment-status-stack">'+(group.active_count?'<span class="status published">'+group.active_count+' active</span>':"")+(group.inactive_count?'<span class="status withdrawn">'+group.inactive_count+' inactive</span>':"")+'</div></td><td><button class="button ghost small" data-manage-assignment-group="'+esc(group.key)+'">Manage</button></td></tr>').join(""):'<tr><td colspan="6"><div class="empty">No class-subject assignments configured</div></td></tr>';
    const expandedRows=assignments.length?assignments.map(r=>'<tr><td>'+esc(r.teacher_name||"Unassigned")+'</td><td>'+esc(r.class_name||"—")+'</td><td>'+esc(r.subject_name||"—")+'</td><td>1</td><td>'+status(r.active===false?"inactive":"active")+'</td><td><div class="table-actions"><button class="button ghost small" data-assignment-edit="'+esc(r.id)+'">Edit</button>'+(r.active===false?'<button class="button danger small" data-assignment-delete="'+esc(r.id)+'">Delete</button>':'<button class="button danger small" data-assignment-remove="'+esc(r.id)+'">Remove</button>')+'</div></td></tr>').join(""):'<tr><td colspan="6"><div class="empty">No class-subject assignments configured</div></td></tr>';
    byId("academicPanel").innerHTML='<div class="grid two"><section class="panel"><div class="panel-header"><div><h3>Classes</h3><p>'+classes.length+' configured</p></div><button class="button primary small" id="addClass">Add class</button></div><div class="table-wrap academic-list-scroll"><table><thead><tr><th>Class</th><th>Level</th><th>Class Teacher</th><th></th></tr></thead><tbody>'+classes.map(r=>'<tr><td><strong>'+esc(r.name)+'</strong></td><td>'+num(r.level_order)+'</td><td>'+esc(teacherName(r.class_teacher_id,r.class_teacher_record_id))+'</td><td><div class="table-actions"><button class="button ghost small" data-class-edit="'+esc(r.id)+'">Edit</button><button class="button danger small" data-class-remove="'+esc(r.id)+'">Remove</button></div></td></tr>').join("")+'</tbody></table></div></section><section class="panel"><div class="panel-header"><div><h3>Subjects</h3><p>'+subjects.length+' configured</p></div><button class="button primary small" id="addSubject">Add subject</button></div><div class="table-wrap academic-list-scroll"><table><thead><tr><th>Code</th><th>Subject</th><th>Order</th><th></th></tr></thead><tbody>'+subjects.map(r=>'<tr><td><strong>'+esc(r.code||"")+'</strong></td><td>'+esc(r.name)+'</td><td>'+num(r.display_order)+'</td><td><div class="table-actions"><button class="button ghost small" data-subject-edit="'+esc(r.id)+'">Edit</button><button class="button danger small" data-subject-remove="'+esc(r.id)+'">Remove</button></div></td></tr>').join("")+'</tbody></table></div></section><section class="panel" style="grid-column:1/-1"><div class="panel-header"><div><h3>Class Subject Assignments</h3><p>'+activeAssignments+' active assignments across '+esc(assignmentCountText(activeTeachers,"teacher"))+'</p></div><div class="button-row"><button class="button primary small" id="addAssignment">Assign subject</button><button class="button ghost small" id="toggleAssignmentList">'+(S.assignmentExpanded?"Compact list":"Expand list")+'</button></div></div><div class="table-wrap"><table class="compact-assignment-table"><thead><tr><th>Teacher</th><th>'+(S.assignmentExpanded?"Class":"Classes")+'</th><th>'+(S.assignmentExpanded?"Subject":"Subjects")+'</th><th>Assignments</th><th>Status</th><th></th></tr></thead><tbody>'+(S.assignmentExpanded?expandedRows:compactRows)+'</tbody></table></div></section></div>';
    byId("addClass").onclick=()=>classEditor();byId("addSubject").onclick=()=>subjectEditor();byId("addAssignment").onclick=()=>assignmentEditor();
    byId("toggleAssignmentList").onclick=()=>{S.assignmentExpanded=!S.assignmentExpanded;classes();};
    byId("academicPanel").querySelectorAll("[data-manage-assignment-group]").forEach(b=>b.onclick=()=>openAssignmentGroupManager(b.dataset.manageAssignmentGroup));
    byId("academicPanel").querySelectorAll("[data-assignment-edit]").forEach(b=>b.onclick=()=>assignmentEditor(b.dataset.assignmentEdit));
    byId("academicPanel").querySelectorAll("[data-assignment-remove]").forEach(b=>b.onclick=()=>removeClassSubjectAssignment(b.dataset.assignmentRemove));
    byId("academicPanel").querySelectorAll("[data-assignment-delete]").forEach(b=>b.onclick=()=>deleteClassSubjectAssignment(b.dataset.assignmentDelete));
    byId("academicPanel").querySelectorAll("[data-class-edit]").forEach(b=>b.onclick=()=>classEditor(b.dataset.classEdit));byId("academicPanel").querySelectorAll("[data-class-remove]").forEach(b=>b.onclick=()=>archive("class",b.dataset.classRemove));byId("academicPanel").querySelectorAll("[data-subject-edit]").forEach(b=>b.onclick=()=>subjectEditor(b.dataset.subjectEdit));byId("academicPanel").querySelectorAll("[data-subject-remove]").forEach(b=>b.onclick=()=>archive("subject",b.dataset.subjectRemove));
  }
  function openAssignmentGroupManager(groupKey){
    const group=classSubjectAssignmentGroups(arr(S.data?.class_subjects)).find(item=>item.key===String(groupKey));
    if(!group)return;
    const rows=[...group.rows].sort((a,b)=>String(a.class_name||"").localeCompare(String(b.class_name||""),undefined,{numeric:true,sensitivity:"base"})||String(a.subject_name||"").localeCompare(String(b.subject_name||""),undefined,{sensitivity:"base"}));
    openModal("Manage Teacher Assignments",group.teacher_name,
      '<div class="assignment-group-summary"><div><span>Teacher</span><strong>'+esc(group.teacher_name)+'</strong></div><div><span>Classes</span><strong>'+esc(assignmentCountText(group.classes.size,"class","classes"))+'</strong></div><div><span>Subjects</span><strong>'+esc(assignmentCountText(group.subjects.size,"subject"))+'</strong></div><div><span>Assignments</span><strong>'+esc(assignmentCountText(group.rows.length,"assignment"))+'</strong></div></div>'+
      '<div class="assignment-detail-meta"><div><span>Classes:</span> '+esc([...group.classes.values()].join(", ")||"—")+'</div><div><span>Subjects:</span> '+esc([...group.subjects.values()].join(", ")||"—")+'</div></div>'+
      '<div class="table-wrap assignment-detail-table"><table><thead><tr><th>Class</th><th>Subject</th><th>Status</th><th></th></tr></thead><tbody>'+
      rows.map(row=>'<tr><td>'+esc(row.class_name||"—")+'</td><td>'+esc(row.subject_name||"—")+'</td><td>'+status(row.active===false?"inactive":"active")+'</td><td><div class="table-actions"><button class="button ghost small" data-group-edit-assignment="'+esc(row.id)+'">Edit</button>'+(row.active===false?'<button class="button danger small" data-group-delete-assignment="'+esc(row.id)+'">Delete</button>':'<button class="button danger small" data-group-remove-assignment="'+esc(row.id)+'">Remove</button>')+'</div></td></tr>').join("")+
      '</tbody></table></div>',
      '<button class="button ghost" id="assignmentGroupClose" type="button">Close</button>'+(group.teacher_id?'<button class="button primary" id="assignmentGroupAdd" type="button">Assign more</button>':"")
    );
    byId("assignmentGroupClose").onclick=closeModal;
    if(byId("assignmentGroupAdd"))byId("assignmentGroupAdd").onclick=()=>{const teacherId=group.teacher_id;closeModal();assignmentEditor("",teacherId);};
    document.querySelectorAll("[data-group-edit-assignment]").forEach(button=>button.onclick=()=>{const id=button.dataset.groupEditAssignment;closeModal();assignmentEditor(id);});
    document.querySelectorAll("[data-group-remove-assignment]").forEach(button=>button.onclick=()=>{const id=button.dataset.groupRemoveAssignment;closeModal();removeClassSubjectAssignment(id);});
    document.querySelectorAll("[data-group-delete-assignment]").forEach(button=>button.onclick=()=>{const id=button.dataset.groupDeleteAssignment;closeModal();deleteClassSubjectAssignment(id);});
  }

  async function removeClassSubjectAssignment(id){
    if(!id)return;
    if(!await window.EdusentiaConfirm("Remove this subject assignment from the teacher? Historical academic records remain preserved."))return;
    try{
      const removed=await certified("archive_academic_entity",{entity_type:"assignment",target_id:id,reason_text:"Subject assignment removed"});
      if(removed!==true)throw new Error("The remove operation did not complete.");
      toast("Subject assignment removed");
      await refresh();
    }catch(e){toast("Assignment not removed",friendly(e),"error");}
  }

  async function deleteClassSubjectAssignment(id){
    if(!id)return;
    if(!await window.EdusentiaConfirm("Permanently delete this inactive subject assignment? This cannot be undone."))return;
    try{
      const deleted=await certified("delete_class_subject_assignment",{target_id:id,reason_text:"Class subject assignment permanently deleted"});
      if(deleted!==true)throw new Error("The delete operation did not complete.");
      toast("Subject assignment deleted");
      await refresh();
    }catch(e){toast("Assignment not deleted",friendly(e),"error");}
  }

  function classEditor(id=""){const row=arr(S.data?.classes).find(x=>x.id===id)||{},teachers=arr(S.data?.teacher_records).filter(x=>x.active!==false);openModal(id?"Edit Class":"Add Class","",'<form id="academicEntityForm" class="form-grid"><label class="field"><span>Name</span><input name="name" value="'+esc(row.name||"")+'" required></label><label class="field"><span>Level order</span><input type="number" name="level_order" value="'+esc(row.level_order||0)+'"></label><label class="field full"><span>Class teacher</span><select name="class_teacher_record_id"><option value="">Unassigned</option>'+teachers.map(t=>'<option value="'+esc(t.id)+'" '+(String(t.id)===String(row.class_teacher_record_id||"")?"selected":"")+'>'+esc(t.label||t.full_name||"Teacher")+'</option>').join("")+'</select></label><label class="check-field full"><input type="checkbox" name="active" '+(row.active!==false?"checked":"")+'><span>Active class</span></label><p id="academicEntityMessage" class="form-message hidden full"></p></form>','<button class="button ghost" id="academicEntityCancel">Cancel</button><button class="button primary" id="academicEntitySave">Save</button>');bindEntitySave("classes",id);}
  function subjectEditor(id=""){const row=arr(S.data?.subjects).find(x=>x.id===id)||{};openModal(id?"Edit Subject":"Add Subject",id?"The unique subject code remains permanent.":"The code is generated automatically from the subject name.",'<form id="academicEntityForm" class="form-grid"><label class="field"><span>Subject name</span><input id="subjectName" name="name" value="'+esc(row.name||"")+'" required></label><label class="field"><span>Unique code</span><input id="subjectCode" name="code" value="'+esc(row.code||"")+'" readonly placeholder="Generated automatically"></label><label class="field"><span>Display order</span><input type="number" name="display_order" value="'+esc(row.display_order||0)+'"></label><label class="check-field"><input type="checkbox" name="active" '+(row.active!==false?"checked":"")+'><span>Active subject</span></label><p id="academicEntityMessage" class="form-message hidden full"></p></form>','<button class="button ghost" id="academicEntityCancel">Cancel</button><button class="button primary" id="academicEntitySave">Save</button>');if(!id){let timer;byId("subjectName").oninput=()=>{clearTimeout(timer);timer=setTimeout(async()=>{try{byId("subjectCode").value=await certified("generate_subject_code",{subject_name:byId("subjectName").value.trim(),exclude_subject_id:null});}catch{}},350);};}bindEntitySave("subjects",id);}
  function multiSelectSummary(items,selected,emptyLabel){
    const chosen=items.filter(item=>selected.has(String(item.id)));
    if(!chosen.length)return emptyLabel;
    if(chosen.length===1)return chosen[0].name;
    if(chosen.length===2)return chosen[0].name+", "+chosen[1].name;
    return chosen.length+" selected";
  }

  function renderVerticalChecklistDropdown({rootId,label,items,selected,emptyLabel="Select",allLabel="",showCode=false,onChange}){
    const root=byId(rootId);if(!root)return;
    const normalized=items.filter(item=>item?.id).map(item=>({...item,id:String(item.id)}));
    const allSelected=normalized.length>0&&normalized.every(item=>selected.has(item.id));
    root.innerHTML='<details class="vertical-check-dropdown"><summary><span class="vertical-check-title">'+esc(label)+'</span><span class="vertical-check-value">'+esc(multiSelectSummary(normalized,selected,emptyLabel))+'</span></summary><div class="vertical-check-panel">'+
      (allLabel?'<label class="vertical-check-option all-option"><span>'+esc(allLabel)+'</span><input type="checkbox" data-check-all '+(allSelected?"checked":"")+'></label>':"")+
      (normalized.length?normalized.map(item=>'<label class="vertical-check-option"><span><strong>'+esc(item.name)+'</strong>'+(showCode&&item.code?'<small>'+esc(item.code)+'</small>':"")+'</span><input type="checkbox" data-check-id="'+esc(item.id)+'" '+(selected.has(item.id)?"checked":"")+'></label>').join(""):'<div class="vertical-check-empty">No records available</div>')+
      '</div></details>';
    root.querySelectorAll("[data-check-id]").forEach(input=>input.onchange=()=>{
      const id=String(input.dataset.checkId||"");
      if(input.checked)selected.add(id);else selected.delete(id);
      onChange?.();
    });
    const allInput=root.querySelector("[data-check-all]");
    if(allInput)allInput.onchange=()=>{
      if(allInput.checked)normalized.forEach(item=>selected.add(item.id));else selected.clear();
      onChange?.();
    };
  }

  function renderAssignmentVerticalSelectors(){
    const classes=arr(S.data?.classes).filter(item=>item.active!==false);
    const subjects=arr(S.data?.subjects).filter(item=>item.active!==false);
    renderVerticalChecklistDropdown({
      rootId:"assignmentClassDropdown",
      label:"Class",
      items:classes,
      selected:S.assignmentClassSelections,
      emptyLabel:"Select class",
      onChange:renderAssignmentVerticalSelectors
    });
    renderVerticalChecklistDropdown({
      rootId:"assignmentSubjectDropdown",
      label:"Subject",
      items:subjects,
      selected:S.assignmentSubjectSelections,
      emptyLabel:"Select subject",
      allLabel:"All subjects",
      showCode:true,
      onChange:renderAssignmentVerticalSelectors
    });
    const count=S.assignmentClassSelections.size*S.assignmentSubjectSelections.size;
    const summary=byId("assignmentCombinationSummary");
    if(summary)summary.textContent=count
      ?count+" class-subject assignment"+(count===1?"":"s")+" will be saved."
      :"Select one or more classes and one or more subjects.";
  }

  function assignmentEditor(id="",teacherId=""){
    id=typeof id==="string"?id.trim():"";
    teacherId=typeof teacherId==="string"?teacherId.trim():"";
    const row=arr(S.data?.class_subjects).find(x=>String(x.id)===String(id))||{};
    const profileTeachers=arr(S.data?.profiles).filter(x=>["class_teacher","subject_teacher"].includes(String(x.role||"")));
    const profileById=new Map(profileTeachers.map(x=>[String(x.id),x]));
    const linkedTeachers=arr(S.data?.teacher_records).filter(x=>x.active!==false&&x.profile_id).map(x=>{
      const profile=profileById.get(String(x.profile_id));
      return{id:x.profile_id,full_name:profile?.full_name||x.full_name||x.label||x.staff_no||"Teacher",role:profile?.role||"subject_teacher"};
    });
    const teachers=[...new Map([...profileTeachers,...linkedTeachers].filter(x=>x.id).map(x=>[String(x.id),x])).values()].sort((a,b)=>String(a.full_name||"").localeCompare(String(b.full_name||"")));
    S.assignmentClassSelections=new Set(row.class_id?[String(row.class_id)]:[]);
    S.assignmentSubjectSelections=new Set(row.subject_id?[String(row.subject_id)]:[]);
    openModal(id?"Edit Subject Assignment":"Assign Subjects",id?"Update the selected teacher, class, subject, or assignment status.":"Select one or more classes and subjects for the selected teacher.",'<form id="assignmentForm" class="form-stack"><label class="field"><span>Teacher</span><select name="teacher_id" required>'+optionRows(teachers,"id","full_name",row.teacher_id||teacherId||"","Select teacher")+'</select></label><div class="independent-check-grid"><div id="assignmentClassDropdown"></div><div id="assignmentSubjectDropdown"></div></div><p class="help-text" id="assignmentCombinationSummary"></p><p class="help-text">For different subject groups, save one group first, then use Assign more for the next class range.</p><label class="check-field"><input type="checkbox" name="active" '+(row.active===false?"":"checked")+'><span>Active assignments</span></label><p id="assignmentMessage" class="form-message hidden"></p></form>','<button class="button ghost" id="assignmentCancel">Cancel</button><button class="button primary" id="assignmentSave">Save assignments</button>');
    renderAssignmentVerticalSelectors();
    byId("assignmentCancel").onclick=closeModal;
    byId("assignmentSave").onclick=async()=>{
      const form=byId("assignmentForm"),classes=[...S.assignmentClassSelections],subjects=[...S.assignmentSubjectSelections];
      if(!form.reportValidity())return;
      if(!classes.length){showMessage("assignmentMessage","Select at least one class.");return;}
      if(!subjects.length){showMessage("assignmentMessage","Select at least one subject.");return;}
      const v=formValues(form),b=byId("assignmentSave"),selections=classes.flatMap(class_id=>subjects.map(subject_id=>({class_id,subject_id})));
      b.disabled=true;b.textContent="Saving";
      try{
        await certified("save_class_subject_assignments_batch",{payload:{id:id||null,teacher_id:v.teacher_id,active:form.elements.active.checked,selections,reason:id?"Class-subject assignment updated":"Class-subject assignments created"}});
        closeModal();toast(id?"Subject assignment updated":selections.length+" assignment"+(selections.length===1?"":"s")+" saved");await refresh();
      }catch(e){showMessage("assignmentMessage",friendly(e));}
      finally{b.disabled=false;b.textContent="Save assignments";}
    };
  }

  const standard=[
    ["TEST1","Class Test 1",20,10],["TEST2","Class Test 2",20,10],
    ["GROUP","Group Work",40,20],["PROJECT","Project Work",20,10],
    ["EXAM","End-of-Term Examination",100,50]
  ].map(([code,name,maximum_score,weight],i)=>({code,name,maximum_score,weight,display_order:i+1,required:true}));
  const senior=()=>window.EdusentiaShell?.state?.boot?.tenant?.institution_type==="senior_high";
  const matchesStandard=row=>arr(row.components).length===5&&Math.round(row.components.reduce((sum,c)=>sum+Number(c.weight),0)*1000)===100000&&standard.every((s,i)=>{
    const c=row.components[i];
    return c.code===s.code&&(senior()?+c.weight>0:+c.weight===s.weight)&&+c.maximum_score===s.maximum_score&&+c.display_order===i+1&&c.required===true;
  });
  const termOrder=()=>[...arr(S.data.terms)].sort((a,b)=>String(a.start_date||"").localeCompare(String(b.start_date||""))||a.sequence-b.sequence);
  const universal=r=>!r.class_id&&!r.subject_id;
  function termPolicy(term){
    const schemes=arr(S.data.assessment_schemes).filter(r=>!r.academic_year_id||r.academic_year_id===term.academic_year_id);
    const exact=schemes.filter(r=>r.term_id===term.id);
    const configs=exact.filter(universal);
    const legacy=exact.filter(r=>!universal(r)&&r.active);
    const defaults=schemes.filter(r=>!r.term_id&&r.active);
    const row=configs[0],fallback=defaults.find(r=>universal(r)&&matchesStandard(r));
    const review=configs.length>1||legacy.some(r=>!matchesStandard(r))||(row&&!matchesStandard(row))||
      (!row&&defaults.some(r=>!matchesStandard(r)));
    return {row,legacy,fallback,review};
  }
  function assessment(){
    const terms=termOrder(),year=activeYear(),first=activeTerm();
    const root=byId("academicPanel");
    root.innerHTML='<section class="panel"><div class="panel-header"><div><h3>Assessment Schemes</h3><p>One scheme for all classes and subjects in the selected term.</p></div><button class="button primary small" id="addScheme">Add scheme</button></div>'+
      '<div class="toolbar"><label class="field">Academic year<select id="schemeYear">'+list(S.data.academic_years,first?.academic_year_id||year?.id)+'</select></label><label class="field">Term<select id="schemeTerm"></select></label><button class="button secondary small" id="schemeCopy">Copy to next term</button></div><div id="termScheme"></div></section>';
    const yearPicker=byId("schemeYear"),termPicker=byId("schemeTerm");
    const render=()=>{
      const term=terms.find(t=>t.id===termPicker.value),host=byId("termScheme");
      const add=byId("addScheme"),copy=byId("schemeCopy");
      add.hidden=false;add.disabled=!term;copy.disabled=true;
      if(!term){host.innerHTML='<p class="empty">Select an academic year and term in Academic Periods.</p>';return;}
      const {row,legacy,fallback,review}=termPolicy(term);
      const next=terms[terms.indexOf(term)+1];
      const shown=row||fallback;
      add.hidden=!!row||!!legacy.length||!!review;add.disabled=add.hidden;
      add.onclick=()=>schemeEditor(term);
      if(review||(!row&&legacy.length)){
        host.innerHTML='<p class="empty" role="alert">Review required. Existing assessment settings differ or have protected records. No scores have been changed.</p>';return;
      }
      if(!shown){host.innerHTML='<p class="empty">No term scheme yet. Add the standard '+(senior()?'30/70':'50/50')+' scheme.</p>';return;}
      const scope=scopeName({academic_year_id:term.academic_year_id,term_id:term.id});
      const chips=shown.components.map(c=>'<span class="chip weight-'+esc(c.code)+'">'+esc(c.code)+' '+num(c.weight).toFixed(1)+'%</span>').join(" ");
      host.innerHTML='<div class="table-wrap"><table><thead><tr><th>Scheme</th><th>Scope</th><th>Components</th><th>Weight</th><th>Status</th><th>Actions</th></tr></thead><tbody><tr>'+
        '<td><strong>'+esc(row?.name||(senior()?shown.name:"SBA 50/50"))+'</strong>'+(!row?'<small>School default</small>':'')+'</td><td>'+esc(scope)+'</td><td>'+chips+'</td><td><strong>100%</strong></td><td>'+status(shown.active?"active":"inactive")+'</td><td><button class="button ghost small" data-scheme-edit>Edit</button></td></tr></tbody></table></div>'+
        (row&&!row.active?'<p class="muted">The school default applies while this term configuration is inactive.</p>':'');
      host.querySelector("[data-scheme-edit]").onclick=()=>schemeEditor(term,row);
      if(next&&shown.active){
        const dest=termPolicy(next);
        copy.disabled=!!(dest.row||dest.legacy.length||dest.review);
        copy.onclick=()=>schemeEditor(next,null,shown);
      }
    };
    function selectYear(id){
      const options=terms.filter(t=>t.academic_year_id===yearPicker.value);
      termPicker.innerHTML=list(options,options.find(t=>t.id===id)?.id||options[0]?.id);
      render();
    }
    yearPicker.onchange=()=>selectYear();termPicker.onchange=render;
    const selected=terms.find(t=>t.id===S.savedTerm)||first;
    if(selected)yearPicker.value=selected.academic_year_id;
    selectYear(selected?.id);
  }
  function schemeEditor(term,row,source){
    const year=arr(S.data.academic_years).find(y=>y.id===term.academic_year_id);
    const components=standard.map((c,i)=>({...c,weight:(row||source)?.components[i]?.weight??(senior()?[5,5,10,10,70][i]:c.weight),name:(row||source)?.components[i]?.name||c.name}));
    const name=row?.name||source?.name||(senior()?"SHS SBA 30/70":"SBA 50/50");
    const protectedTerm=!!row&&termPolicy(term).legacy.length>0;
    openModal(source?"Copy to next term":row?"Edit Assessment Scheme":"Add Assessment Scheme",senior()?"All classes and subjects • Weights must total 100%":"All classes and subjects • 50% coursework and 50% examination",
      '<form id="schemeForm" class="form-stack"><label class="field">Scheme name<input name="name" value="'+esc(name)+'" required></label>'+
      '<div class="form-grid"><label class="field">Academic year<input readonly value="'+esc(year?.name||"")+'"></label><label class="field">Term<input readonly value="'+esc(term.name)+'"></label></div>'+
      '<div class="section-title"><h4>Components</h4><strong>100%</strong></div><p class="muted">'+(senior()?'Choose a split or edit the weights below. Use a new term for changes after entry begins.</p><label class="field">Class / examination<select id="shsSplit"><option value="">Current or custom weights</option><option>30/70</option><option>40/60</option><option>50/50</option></select></label><p aria-live="polite" id="shsTotal">':'The five SBA codes, maximum scores and weights follow the standard register.')+'</p>'+
      components.map(c=>'<div class="form-grid three component-row"><label class="field">'+c.code+'<input data-key="name" value="'+esc(c.name)+'" required></label>'+
        '<label class="field">Maximum score<input data-key="maximum_score" type="number" min=".01" step=".01" value="'+c.maximum_score+'" readonly></label>'+
        '<label class="field">Weight (%)<input data-key="weight" type="number" min=".001" max="100" step=".001" value="'+c.weight+'" '+(senior()&&!protectedTerm?'':'readonly')+'></label>'+
        '<label class="check-field"><input data-key="required" type="checkbox" checked disabled>Required</label></div>').join("")+
      '<label class="check-field"><input type="checkbox" name="active" '+(row?.active===false?"":"checked")+'>Active scheme</label>'+(protectedTerm?'<small>Existing SBA approvals and results keep this term active.</small>':"")+'<p id="schemeMessage" class="form-message hidden"></p></form>',
      '<button class="button ghost" id="schemeCancel">Cancel</button><button class="button primary" id="schemeSave" type="submit" form="schemeForm">Save scheme</button>');
    const form=byId("schemeForm");
    form.elements.active.disabled=protectedTerm;
    if(senior()){
      const split=byId("shsSplit"),inputs=[...form.querySelectorAll('[data-key="weight"]')];
      split.disabled=protectedTerm;
      const update=()=>{
        const exam=+inputs[4].value,course=+inputs.slice(0,4).reduce((n,i)=>n+Number(i.value),0).toFixed(3);
        byId("shsTotal").textContent="Class "+course+"% · Examination "+exam+"% · Total "+ +(course+exam).toFixed(3)+"%";
        const field=form.elements.namedItem("name");
        if(/^(SHS )?SBA [0-9.]+\/[0-9.]+$/.test(field.value))field.value="SHS SBA "+course+"/"+exam;
      };
      split.onchange=()=>{
        if(!split.value)return;
        const preset={"30/70":[5,5,10,10,70],"40/60":[8,8,16,8,60],"50/50":[10,10,20,10,50]}[split.value];
        inputs.forEach((input,i)=>input.value=preset[i]);update();
      };
      inputs.forEach(input=>input.oninput=()=>{split.value="";update();});update();
    }
    byId("schemeCancel").onclick=closeModal;
    form.onsubmit=async e=>{
      e.preventDefault();
      const b=byId("schemeSave");if(b.disabled)return;
      form.querySelectorAll(".component-row").forEach((el,i)=>el.querySelectorAll("[data-key]").forEach(input=>{
        components[i][input.dataset.key]=input.type==="checkbox"?input.checked:input.type==="number"?num(input.value):input.value.trim();
      }));
      if(!matchesStandard({components}))return showMessage("schemeMessage","Restore the five standard components totalling 100%.");
      b.disabled=true;
      try{
        await certified("save_assessment_scheme",{payload:{id:row?.id||null,name:form.elements.namedItem("name").value.trim(),academic_year_id:term.academic_year_id,
          term_id:term.id,class_id:null,subject_id:null,active:form.elements.active.checked,components,reason:"All classes and subjects • term SBA"}});
        S.savedTerm=term.id;closeModal();toast("Assessment scheme saved");
        await refresh();
      }catch(err){showMessage("schemeMessage",friendly(err));}finally{b.disabled=false;}
    };
  }

  function grading(){const rows=arr(S.data?.grading_scales);byId("academicPanel").innerHTML='<section class="panel"><div class="panel-header"><div><h3>Grading Scales</h3><p>Scope-aware grade ranges and points</p></div><button class="button primary small" id="addGrade">Add grade</button></div><div class="table-wrap"><table><thead><tr><th>Grade</th><th>Range</th><th>Remark</th><th>Interpretation</th><th>Point</th><th>Scope</th><th></th></tr></thead><tbody>'+rows.map(r=>'<tr><td><strong data-edu-result="'+esc(r.remark||"")+'">'+esc(r.grade)+'</strong></td><td>'+num(r.min_mark).toFixed(2)+'–'+num(r.max_mark).toFixed(2)+'</td><td>'+esc(r.remark||"")+'</td><td>'+esc(r.interpretation||"")+'</td><td>'+num(r.grade_point).toFixed(2)+'</td><td>'+esc(scopeName(r))+'</td><td><div class="table-actions"><button class="button ghost small" data-grade-edit="'+esc(r.id)+'">Edit</button><button class="button danger small" data-grade-remove="'+esc(r.id)+'">Remove</button></div></td></tr>').join("")+'</tbody></table></div></section>';byId("addGrade").onclick=()=>gradeEditor();byId("academicPanel").querySelectorAll("[data-grade-edit]").forEach(b=>b.onclick=()=>gradeEditor(b.dataset.gradeEdit));byId("academicPanel").querySelectorAll("[data-grade-remove]").forEach(b=>b.onclick=async()=>{if(!await window.EdusentiaConfirm("Remove this grade from future calculations?"))return;try{await certified("archive_grading_scale",{target_grade_id:b.dataset.gradeRemove,reason_text:"Grading scale removed"});toast("Grade removed");await refresh();}catch(e){toast("Grade not removed",friendly(e),"error");}});}
  function gradeEditor(id=""){const row=arr(S.data?.grading_scales).find(x=>x.id===id)||{};openModal(id?"Edit Grade":"Add Grade","",'<form id="gradeForm" class="form-grid three"><label class="field"><span>Grade</span><input name="grade" value="'+esc(row.grade||"")+'" required></label><label class="field"><span>Minimum mark</span><input type="number" min="0" max="100" step=".01" name="min_mark" value="'+esc(row.min_mark??"")+'" required></label><label class="field"><span>Maximum mark</span><input type="number" min="0" max="100" step=".01" name="max_mark" value="'+esc(row.max_mark??"")+'" required></label><label class="field"><span>Remark</span><input name="remark" value="'+esc(row.remark||"")+'" required></label><label class="field full"><span>Interpretation guide</span><textarea name="interpretation" maxlength="180" required>'+esc(row.interpretation||"")+'</textarea></label><label class="field"><span>Grade point</span><input type="number" step=".01" name="grade_point" value="'+esc(row.grade_point||0)+'"></label><label class="field"><span>Display order</span><input type="number" name="display_order" value="'+esc(row.display_order||0)+'"></label><label class="field"><span>Academic year</span><select name="academic_year_id">'+list(S.data?.academic_years,row.academic_year_id,"All years")+'</select></label><label class="field"><span>Class</span><select name="class_id">'+list(S.data?.classes,row.class_id,"All classes")+'</select></label><label class="field"><span>Subject</span><select name="subject_id">'+list(S.data?.subjects,row.subject_id,"All subjects")+'</select></label><p id="gradeMessage" class="form-message hidden full"></p></form>','<button class="button ghost" id="gradeCancel">Cancel</button><button class="button primary" id="gradeSave">Save</button>');byId("gradeCancel").onclick=closeModal;byId("gradeSave").onclick=async()=>{const form=byId("gradeForm"),v=formValues(form),b=byId("gradeSave");if(!form.reportValidity())return;b.disabled=true;try{await certified("save_grading_scale",{payload:{id:id||null,grade:v.grade,remark:v.remark,interpretation:v.interpretation,min_mark:num(v.min_mark),max_mark:num(v.max_mark),grade_point:num(v.grade_point),display_order:num(v.display_order),academic_year_id:v.academic_year_id||null,class_id:v.class_id||null,subject_id:v.subject_id||null,reason:id?"Grading scale updated":"Grading scale created"}});closeModal();toast("Grading scale saved");await refresh();}catch(e){showMessage("gradeMessage",friendly(e));}finally{b.disabled=false;}};}

  function orderedClasses(){return arr(S.data?.classes).filter(x=>x.active!==false).sort((a,b)=>num(a.level_order)-num(b.level_order));}
  function orderedYears(){return arr(S.data?.academic_years).slice().sort((a,b)=>String(a.start_date||a.name).localeCompare(String(b.start_date||b.name)));}
  function nextClass(id){const rows=orderedClasses(),i=rows.findIndex(x=>x.id===id);return i>=0?rows[i+1]||null:null;}
  function nextYear(id){const rows=orderedYears(),i=rows.findIndex(x=>x.id===id);return i>=0?rows[i+1]||null:null;}
  function promotion(){const cutoff=num(S.data?.school?.promotion_cutoff_score??window.EdusentiaShell?.state?.boot?.school?.promotion_cutoff_score??window.EdusentiaShell?.state?.boot?.tenant?.settings?.promotion_cutoff_score??50,50),years=orderedYears(),source=activeYear()?.id||years[0]?.id||"";byId("academicPanel").innerHTML='<div class="form-stack"><section class="panel pad"><div class="page-head"><div><h3>Automatic Promotion Rule</h3><p>Term 3 promotion is determined from each student’s overall average across all assigned subjects.</p></div></div><div class="promotion-rule-layout"><form id="promotionCutoffForm" class="form-grid promotion-cutoff-form"><label class="field"><span>Promotion cutoff score</span><select name="promotion_cutoff_score" required>'+Array.from({length:21},(_,i)=>40+i).map(x=>'<option value="'+x+'" '+(x===cutoff?"selected":"")+'>'+x+'%</option>').join("")+'</select><small>Allowed range: 40% through 60%.</small></label><div class="field promotion-setting-action"><span>Academic rule</span><button class="button primary" id="savePromotionCutoff" type="button">Save cutoff score</button></div></form><div class="promotion-rule-card"><strong>Current rule: '+cutoff+'% pass mark</strong><span>Term 1 and Term 2 do not promote students. In Term 3, the system calculates the arithmetic mean of all subject totals.</span></div></div></section><section class="panel pad"><div class="page-head"><div><h3>Term 3 Promotion Processing</h3><p>The immediate next academic year is selected automatically. Enrolment is created only after the report reaches the approved publication stage.</p></div></div><form id="promotionForm" class="form-grid"><label class="field"><span>Source academic year</span><select name="source_year" required>'+list(years,source)+'</select></label><label class="field"><span>Source class</span><select name="source_class" required><option value="">Select</option><option value="__all__">All eligible classes</option>'+orderedClasses().map(x=>'<option value="'+esc(x.id)+'">'+esc(x.name)+'</option>').join("")+'</select></label><label class="field"><span>Automatic target academic year</span><input id="promotionTargetYear" readonly></label><label class="field"><span>Automatic target class</span><input id="promotionTargetClass" readonly></label><div class="full promotion-processing-note">Complete Term 3 reports are evaluated. Returned and withdrawn reports are skipped.</div><div class="full"><button class="button primary" id="runPromotion" type="button">Run automatic promotion</button></div><p id="promotionMessage" class="form-message hidden full"></p></form></section></div>';const form=byId("promotionForm"),sync=()=>{const y=nextYear(form.elements.source_year.value),all=form.elements.source_class.value==="__all__",c=all?null:nextClass(form.elements.source_class.value);byId("promotionTargetYear").value=y?.name||"Create the next academic year first";byId("promotionTargetClass").value=all?"Automatic next class for each eligible class":c?.name||"No next class configured";byId("runPromotion").disabled=!y||(!all&&!c);};form.elements.source_year.onchange=sync;form.elements.source_class.onchange=sync;sync();byId("savePromotionCutoff").onclick=async()=>{const score=num(byId("promotionCutoffForm").elements.promotion_cutoff_score.value),b=byId("savePromotionCutoff");b.disabled=true;try{const result=await certified("save_promotion_cutoff",{target_score:score}),saved=num(result?.promotion_cutoff_score??score,score),shellState=window.EdusentiaShell?.state;S.data=S.data||{};S.data.school={...(S.data.school||{}),promotion_cutoff_score:saved};if(shellState?.boot){shellState.boot.school={...(shellState.boot.school||{}),promotion_cutoff_score:saved};if(shellState.boot.tenant){shellState.boot.tenant={...shellState.boot.tenant,settings:{...(shellState.boot.tenant.settings||{}),promotion_cutoff_score:saved}};}}toast("Promotion cutoff saved",saved+"% will be used for Term 3 automatic promotion.");promotion();}catch(e){toast("Cutoff not saved",friendly(e),"error");}finally{b.disabled=false;}};byId("runPromotion").onclick=async()=>{const y=nextYear(form.elements.source_year.value),all=form.elements.source_class.value==="__all__",target=nextClass(form.elements.source_class.value),b=byId("runPromotion");if(!y||(!all&&!target))return;if(!await window.EdusentiaConfirm("Run automatic Term 3 promotion using the current "+cutoff+"% cutoff?"))return;b.disabled=true;try{const result=all?await certified("bulk_promote_all_classes",{source_academic_year_id:form.elements.source_year.value,target_academic_year_id:y.id}):await certified("bulk_promote_class",{source_academic_year_id:form.elements.source_year.value,source_class_id:form.elements.source_class.value,target_academic_year_id:y.id,target_class_id:target.id});toast("Automatic promotion completed",(num(result?.promoted))+" promoted • "+num(result?.not_promoted)+" not promoted • "+num(result?.eligible_pending_approval)+" pending approval");await refresh();}catch(e){showMessage("promotionMessage",friendly(e));}finally{b.disabled=false;}};}
  registerView({id:"academics",label:"Academics",icon:"⌘",subtitle:"Academic structure and assessment",permission:"manage_academics",render:renderAcademics});
})();
