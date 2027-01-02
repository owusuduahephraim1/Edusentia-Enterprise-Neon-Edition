(() => {
  "use strict";
  const P=window.EdusentiaParity;if(!P)return;
  const {registerView,api,certified,certifiedAllRows,role,esc,status,formatDate,formatDateTime,formatAmount,loading,empty,pageError,byId,friendly,currentRole,isSystemAdmin,modal,openModal,closeModal,formValues,optionRows,yesNo,showMessage,downloadBlob,safeName,sha256,csvParse,academicConfig}=P;
  const shellState=()=>window.EdusentiaShell?.state||{};

  // ---------- Report-card student-photo parity ----------
  const reportStudentPhotoUrls=new Map();
  function reportStudentInitials(student={}){
    const words=String(student.full_name||[student.first_name,student.middle_name,student.last_name].filter(Boolean).join(" ")||"Student").trim().split(/\s+/).filter(Boolean);
    return ((words[0]?.[0]||"S")+(words.length>1?(words.at(-1)?.[0]||""):"")).toUpperCase();
  }
  async function reportStudentPhotoUrl(student={}){
    const id=String(student.id||"").trim(),path=String(student.photo_url||"").trim();
    if(!id||!path)return "";
    const key=id+"|"+path;
    if(reportStudentPhotoUrls.has(key))return reportStudentPhotoUrls.get(key);
    const blob=await api().downloadStudentPhoto(id,path);
    const url=URL.createObjectURL(blob);
    reportStudentPhotoUrls.set(key,url);
    return url;
  }
  async function hydrateReportStudentPhoto(student={}){
    const img=byId("reportStudentPhoto");if(!img||!student.photo_url)return;
    try{img.src=await reportStudentPhotoUrl(student);img.onload=()=>img.parentElement?.classList.add("loaded");}
    catch(error){console.warn("report_student_photo_display_failed",error);}
  }
  function blobDataUrl(blob){
    return new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(String(reader.result||""));
      reader.onerror=()=>reject(reader.error||new Error("The photograph could not be prepared for printing."));
      reader.readAsDataURL(blob);
    });
  }
  async function reportStudentPhotoDataUrl(student={}){
    const id=String(student.id||"").trim(),path=String(student.photo_url||"").trim();
    if(!id||!path)return "";
    try{return await blobDataUrl(await api().downloadStudentPhoto(id,path));}
    catch(error){console.warn("report_student_photo_print_failed",error);return "";}
  }
  const hasSavedMark=s=>window.EdusentiaCanonicalA4?.recorded?.(s)??Boolean(s.result_id&&s.has_score_entry!==false);
  function printableReportHtml(editor,photoData="",signer=null){
    const report=editor?.report||{},student=editor?.student||{},subjects=(editor?.subjects||[]).filter(hasSavedMark),school=window.EdusentiaShell?.state?.boot?.tenant||window.EdusentiaShell?.state?.boot?.school||{};
    const studentName=student.full_name||[student.first_name,student.middle_name,student.last_name].filter(Boolean).join(" ")||"Student";
    const reportNumber=report.report_number||"";
    const subjectRows=subjects.map((subject,index)=>`<tr><td>${index+1}</td><td>${esc(subject.subject_name||subject.name||"Subject")}</td><td>${esc(subject.total_score??"")}</td><td>${esc(subject.grade||"")}</td><td>${esc(subject.remark||"")}</td></tr>`).join("");
    const photo=photoData
      ?`<img src="${photoData}" alt="Student photograph">`
      :""; // No photo means nothing: no frame, initials or placeholder.
    const average=subjects.length?(subjects.reduce((sum,item)=>sum+Number(item.total_score||0),0)/subjects.length).toFixed(1):"";
    return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(reportNumber||studentName)} Report Card</title><style>
      @page{size:A4;margin:10mm}*{box-sizing:border-box}body{margin:0;color:#17233b;font:10.5pt Arial,Helvetica,sans-serif;background:#fff}.actions{margin:0 0 12px}.actions button{padding:9px 14px;border:0;border-radius:7px;background:#123a79;color:#fff;font-weight:700;cursor:pointer}.sheet{max-width:190mm;margin:auto;border:1px solid #cbd5e1}.head.no-photo{grid-template-columns:1fr}.head{min-height:37mm;background:#123a79;color:#fff;padding:8mm 7mm;display:grid;grid-template-columns:1fr 31mm;gap:7mm;align-items:center}.school h1{font-size:18pt;margin:0 0 3px;text-transform:uppercase}.school h2{font-size:11pt;margin:0;font-weight:600}.photo{height:34mm;width:28mm;border:2px solid rgba(255,255,255,.9);background:#fff;color:#64748b;display:flex;align-items:center;justify-content:center;text-align:center;font-size:8pt;overflow:hidden}.photo img{width:100%;height:100%;object-fit:cover;object-position:center 20%}.body{padding:6mm}.meta{display:grid;grid-template-columns:2fr 1fr 1fr;gap:3mm 5mm;margin-bottom:5mm}.meta div{border-bottom:1px solid #94a3b8;padding:2mm 0}.meta b{display:block;font-size:7.8pt;text-transform:uppercase;color:#64748b;margin-bottom:1mm}table{width:100%;border-collapse:collapse;margin:3mm 0 5mm}th,td{border:1px solid #94a3b8;padding:2.2mm 2mm}th{background:#eef4fb;text-transform:uppercase;font-size:8pt;text-align:left}td:nth-child(1),td:nth-child(3),td:nth-child(4){text-align:center}.summary{display:grid;grid-template-columns:repeat(3,1fr);gap:3mm;margin:4mm 0}.summary div,.comments section{border:1px solid #cbd5e1;padding:3mm}.summary b{display:block;font-size:8pt;color:#64748b;text-transform:uppercase}.summary strong{font-size:13pt}.comments{display:grid;grid-template-columns:1fr 1fr;gap:4mm}.comments section{min-height:28mm}.comments h3{font-size:9pt;margin:0 0 2mm;text-transform:uppercase;color:#123a79}.footer{margin-top:5mm;border-top:1px solid #cbd5e1;padding-top:3mm;display:flex;justify-content:space-between;color:#64748b;font-size:8pt}@media print{.actions{display:none}.sheet{border:0;max-width:none}}</style></head><body>
      <div class="actions"><button onclick="window.print()">Print / Save as PDF</button></div>
      <article class="sheet"><header class="head ${photoData?"has-photo":"no-photo"}"><div class="school"><h1>${esc(school.name||"School")}</h1><h2>Student Terminal Report</h2></div>${photoData?'<div class="photo">'+photo+'</div>':""}</header><main class="body">
      <section class="meta"><div><b>Student</b>${esc(studentName)}</div><div><b>Admission No.</b>${esc(student.admission_no||"—")}</div><div><b>Report No.</b>${esc(reportNumber||"—")}</div><div><b>Class</b>${esc(student.class_name||"—")}</div><div><b>Academic Year</b>${esc(student.academic_year_name||"—")}</div><div><b>Term</b>${esc(student.term_name||"—")}</div></section>
      <table><thead><tr><th>#</th><th>Subject</th><th>Total</th><th>Grade</th><th>Remark</th></tr></thead><tbody>${subjectRows||'<tr><td colspan="5">No subject results available.</td></tr>'}</tbody></table>
      <section class="summary"><div><b>Average</b><strong>${average?average+"%":"—"}</strong></div><div><b>Days present</b><strong>${esc(report.days_present??"—")}</strong></div><div><b>Days school opened</b><strong>${esc(report.days_school_opened??"—")}</strong></div></section>
      <section class="comments"><section><h3>Class Teacher Comment</h3>${esc(report.teacher_comment||"")}</section><section><h3>Principal's Comment</h3>${esc(report.head_comment||report.direct_principal_comment||"")}</section><section><h3>Conduct</h3>${esc(report.conduct||"")}</section><section><h3>Attitude / Interest</h3>${esc([report.attitude,report.interest].filter(Boolean).join(" • "))}</section></section>
      ${signer?`<section style="text-align:center;break-inside:avoid">${signer.image?`<img style="max-height:48px;max-width:150px" src="${esc(signer.image)}" alt="Principal signature"><br>`:""}<b>${esc(signer.full_name||"Principal")}</b><br>Principal · School signatory</section>`:""}
      <footer class="footer"><span>Status: ${esc(String(report.status||"draft").replaceAll("_"," "))}${report.status==="published"&&(editor.publications||[]).some(p=>!p.revoked_at&&p.approval_method==="teacher_direct")?" (Class Teacher direct publication)":""}</span><span>Generated from the current protected school record</span></footer>
      </main></article></body></html>`;
  }
  function reportPreviewWindow(popup){
    // Create a persistent report viewer before awaiting protected APIs. A
    // failed template/R2/PDF request must never close the only error display.
    popup.document.open();
    popup.document.write(`<!doctype html><html lang="en"><head><meta charset="utf-8">
      <meta name="viewport" content="width=device-width,initial-scale=1">
      <title>Edusentia | Terminal Report</title>
      <style>
        *{box-sizing:border-box}
        html,body{margin:0;min-height:100%;font:14px Arial,sans-serif;color:#152b49;background:#f3f6fb}
        header{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;padding:15px 20px;background:#173d78;color:#fff}
        h1{font-size:18px;margin:0}header small{display:block;font-size:12px;opacity:.86;margin-top:4px}
        .actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
        button{padding:10px 14px;border-radius:8px;border:1px solid #ccdaeb;background:#fff;color:#173d78;font-weight:700;cursor:pointer}
        button:focus-visible{outline:3px solid #ffbe42;outline-offset:2px}
        button:disabled{opacity:.6;cursor:wait}
        #reportPreviewMessage{margin:20px auto;padding:16px 18px;max-width:850px;background:#fff;border:1px solid #c9d7e9;border-radius:10px;line-height:1.5;white-space:pre-wrap}
        #reportPreviewMessage[data-kind="error"]{border-left:5px solid #b91c1c;color:#8b1b1b}
        #reportPreviewMessage[data-kind="success"]{border-left:5px solid #0a8a6e}
        #reportPdfFrame{display:block;margin:0 auto 24px;width:min(99%,880px);height:calc(100vh - 142px);min-height:560px;background:#fff;border:1px solid #c9d7e9}
        [hidden]{display:none!important}
        @media print{header,#reportPreviewMessage{display:none}#reportPdfFrame{margin:0;border:0;width:100%;height:100vh}}
      </style></head><body>
      <header><div><h1>Student Terminal Report</h1><small>Protected school PDF preview</small></div>
        <div class="actions"><button id="reportPreviewSave" type="button" hidden>Save PDF</button>
        <button id="reportPreviewPrint" type="button" hidden>Print</button></div></header>
      <p id="reportPreviewMessage" role="status" aria-live="polite">Preparing the latest report and grading guide…</p>
      <iframe id="reportPdfFrame" title="Generated student terminal report PDF" hidden></iframe>
      </body></html>`);
    popup.document.close();
  }
  function showReportPreviewProblem(popup,message){
    if(!popup||popup.closed)return;
    try{
      const node=popup.document.getElementById("reportPreviewMessage");
      if(node){
        node.hidden=false;
        node.dataset.kind="error";
        node.textContent="This report could not be prepared.\n\n"+message+
          "\n\n"+(/(?:template|uploaded design).*(?:unavailable|not found|missing)/i.test(message)
            ?"Ask your administrator to check School Settings → Uploaded Report Card Designs for this class."
            :"Return to Report Cards and refresh the report. If this continues, share the error with your school administrator.");
      }else{
        popup.document.body.textContent="Report preview error: "+message;
      }
      popup.focus();
    }catch(_){/* The main-window error notice remains available. */}
  }
  async function openPrintableReport(editor){
    const popup=window.open("","_blank");
    if(!popup){window.EdusentiaNotify?.("Report preview blocked","Allow pop-ups for this school workspace and try again.","warning");return;}
    reportPreviewWindow(popup);
    try{
      const reportId=editor?.report?.id;
      const current=reportId?await certified("get_report_editor",{target_report_id:reportId,target_enrollment_id:null,target_term_id:null}):editor;
      if(popup.closed)return;
      const assigned=window.EdusentiaReportTemplate;
      if(assigned?.generate){
        const documentPdf=await assigned.generate(current,{api:api(),certified,school:window.EdusentiaShell?.state?.boot?.tenant||{}});
        if(popup.closed)return;
        if(documentPdf){
          if(documentPdf.type!=="application/pdf"||!documentPdf.size)throw new Error("The generated report PDF is invalid.");
          // Keep this viewer on a stable same-origin page instead of navigating
          // the new window to a blob URL. Native-app popups can close on blob
          // navigation, and closing the window hides genuine renderer errors.
          const previewUrl=URL.createObjectURL(documentPdf);
          const doc=popup.document,frame=doc.getElementById("reportPdfFrame"),
            save=doc.getElementById("reportPreviewSave"),print=doc.getElementById("reportPreviewPrint"),
            status=doc.getElementById("reportPreviewMessage");
          if(!frame||!save||!print||!status)throw new Error("The report PDF viewer could not be initialized.");
          const fileName=safeName(current?.report?.report_number||current?.student?.admission_no||"terminal-report")+".pdf";
          frame.src=previewUrl;frame.hidden=false;
          save.hidden=false;print.hidden=false;status.hidden=true;
          save.onclick=async()=>{
            save.disabled=true;
            try{
              const prepared=window.EdusentiaNativeDownloads?.prepareSave?.(fileName,"application/pdf");
              const result=await downloadBlob(fileName,documentPdf,prepared);
              if(result?.cancelled){status.textContent="Save cancelled. The report preview is still available.";status.dataset.kind="error";status.hidden=false;}
              else if(result?.saved===false)throw new Error(result.message||"The PDF was not saved.");
              else {status.textContent="Report PDF saved or download started.";status.dataset.kind="success";status.hidden=false;}
            }catch(error){status.textContent="Could not save PDF: "+friendly(error);status.dataset.kind="error";status.hidden=false;}
            finally{save.disabled=false;}
          };
          print.onclick=()=>{
            try{frame.contentWindow?.focus();frame.contentWindow?.print();}
            catch(_){status.textContent="Use the PDF viewer's Print control, or save the PDF and print it from your device.";status.dataset.kind="error";status.hidden=false;}
          };
          popup.addEventListener("pagehide",()=>URL.revokeObjectURL(previewUrl),{once:true});
          return;
        }
      }
      // Use HTML only for classes outside the supported PDF ranges.
      const photoData=await reportStudentPhotoDataUrl(current?.student||{});
      const signer=reportId&&["approved","published"].includes(current.report?.status)?
        await certified("get_report_headteacher_signature",{target_report_id:reportId}):null;
      if(signer?.signature_path)signer.image=await blobDataUrl(await api().downloadFile(signer.signature_path));
      if(popup.closed)return;
      popup.document.open();popup.document.write(printableReportHtml(current,photoData,signer));popup.document.close();
    }catch(error){
      const reason=friendly(error);
      showReportPreviewProblem(popup,reason);
      window.EdusentiaNotify?.("Report PDF not generated",reason,"error");
      showMessage("reportEditorMessage",reason);
    }
  }

  // ---------- Reports ----------
  const reportLimit=window.EdusentiaShell?.recordPageSize??6;
  let reportConfig=null,reportPage=1,reportRequest=0;
  let releaseRequest=0;
  async function schoolReadiness(note=""){
    const host=byId("schoolReadiness"),select=byId("reportTerm");
    if(!host||!select||!isSystemAdmin())return;
    const term=select.value,sequence=++releaseRequest;
    const current=()=>sequence===releaseRequest&&byId("schoolReadiness")===host&&select.value===term&&isSystemAdmin();
    if(!term){host.textContent="Choose one term to check all classes for publication.";return;}
    const termName=select.selectedOptions[0].textContent;
    host.innerHTML=loading("Checking all classes for "+esc(termName));
    const retry=()=>{host.querySelector("[data-recheck]").onclick=()=>schoolReadiness();};
    const refresh='<button type="button" class="button secondary small" data-recheck>Refresh readiness</button>';
    try{
      const {result:r}=await api().request("/api/sba/school-readiness?term_id="+encodeURIComponent(term));
      if(!current())return;
      const pending=r.learners-r.published,ready=r.ready===true&&pending>0&&r.blocked===0;
      const label=!r.learners?"No active learners":!pending?"All published":!r.writable?"School licence is read-only":ready?"Ready to publish":"Entries needed";
      const details=r.issues.map(i=>`<li><strong>${esc(i.class_name)} · ${esc(i.subject_name||"Class report")}</strong>
        <span>${esc(i.issue)} (${Number(i.affected)})</span>
        <div>Class teacher · ${esc(i.class_teacher)}${i.subject_name?" · Responsible teacher · "+esc(i.teacher):""}</div></li>`).join("");
      host.innerHTML=`<div class="panel-footer" style="flex-wrap:wrap;gap:12px">
        <div><h4>School publication · ${esc(termName)}</h4>
        <strong role="status">${esc(label)}</strong> · ${Number(r.classes)} classes · ${Number(r.learners)} learners
        <p>${Number(r.published)} published · ${pending-r.blocked} ready · ${Number(r.blocked)} incomplete</p></div>
        <div class="button-row" style="flex-wrap:wrap">${refresh}
        <button type="button" class="button primary" data-release ${ready?"":"disabled"}>Publish all school reports${ready?" ("+pending+")":""}</button></div></div>
        <div style="padding:0 18px 14px">${note?"<p role='status'>"+esc(note)+"</p>":""}
        <small>Includes every class in this term, regardless of list filters. Previously published reports stay unchanged.</small>
        ${details?'<details open><summary>Outstanding work by teacher</summary><ul style="max-height:15rem;overflow:auto;line-height:1.6">'+details+'</ul></details>':""}</div>`;
      host.firstElementChild.publication={r,termName,label};
      retry();
      if(!ready)return;
      host.querySelector("[data-release]").onclick=async e=>{
        const button=e.currentTarget;
        button.disabled=true;
        try{
          if(!await window.EdusentiaConfirm("Publish "+pending+" reports across all classes for "+termName+"? Families will be able to see released reports. This bypasses principal approval."))return;
          if(!current())return;
          select.disabled=true;
          host.innerHTML=loading("Publishing school reports");
          const {result}=await api().request("/api/sba/publish-school",{method:"POST",body:{term_id:term,expected_snapshot:r.snapshot}});
          if(!current())return;
          await schoolReadiness(result.refresh?"Readiness changed. Nothing was published. Review the latest figures.":Number(result.released)+" reports published.");
          if(byId("schoolReadiness")===host)await loadReportList();
        }catch(error){
          if(current())await schoolReadiness("Publication could not be confirmed. Check the refreshed totals before retrying. "+friendly(error));
        }finally{select.disabled=false;button.disabled=false;}
      };
    }catch(error){
      if(!current())return;
      host.innerHTML='<p role="alert">'+esc(note+" Readiness unavailable. "+friendly(error))+'</p>'+refresh;
      retry();
    }
  }
  async function renderReports(){
    reportPage=1;
    byId("content").innerHTML=`<div class="page-head"><div><h3>Report Cards</h3><p>Transactional assessment, review, approval, and publication</p></div></div>${loading("Loading report cards")}`;
    try{
      reportConfig=await academicConfig();
      if(window.EdusentiaTeacherClasses&&["class_teacher","subject_teacher"].includes(currentRole()))reportConfig={...reportConfig,classes:await window.EdusentiaTeacherClasses()};
      const terms=Array.isArray(reportConfig?.terms)?reportConfig.terms:[],classes=Array.isArray(reportConfig?.classes)?reportConfig.classes:[],activeTerm=terms.find(x=>x.is_active)?.id||"",requestedClass=classes.some(x=>String(x.id)===String(shellState().reportClassFilter||""))?String(shellState().reportClassFilter):"";
      if(!requestedClass)shellState().reportClassFilter="";
      byId("content").innerHTML=`
        <div class="page-head"><div><h3>Report Cards</h3><p>Transactional assessment, review, approval, and publication</p></div>
          <div class="page-actions">${isSystemAdmin()?'<button id="reportTemplate" class="button outline" type="button">Manage template</button>':currentRole()==="principal"?'<button id="reportManualTemplate" class="button outline" type="button">Manual template</button>':""}<button id="reportExport" class="button outline" type="button">Export list</button>${currentRole()==="principal"?'<button id="reportBulkApprove" class="button success" type="button">Approve class reports</button>':'<button id="reportBulkDownload" class="button secondary" type="button">Bulk class PDFs</button>'}${currentRole()==="class_teacher"?'<button id="reportBulkSubmit" class="button outline" type="button">Submit class reports for approval</button>':""}${["system_admin","class_teacher"].includes(currentRole())?'<button id="reportBulkPublish" class="button success" type="button">Publish class reports</button>':""}${["system_admin","class_teacher","subject_teacher"].includes(currentRole())?'<button id="reportNew" class="button primary" type="button">New report</button>':""}</div></div>
        ${isSystemAdmin()?'<section class="panel" id="schoolReadiness" aria-label="School publication"></section>':""}
        <section class="panel"><div class="toolbar"><label class="search"><input id="reportSearch" type="search" placeholder="Search student or report number"></label><select id="reportTerm"><option value="">All terms</option>${terms.map(x=>`<option value="${esc(x.id)}" ${String(x.id)===String(activeTerm)?"selected":""}>${esc(isSystemAdmin()?[reportConfig.academic_years?.find(y=>y.id===x.academic_year_id)?.name,x.name].filter(Boolean).join(" · "):x.name)}</option>`).join("")}</select><select id="reportClass"><option value="">${["class_teacher","subject_teacher"].includes(currentRole())?"All assigned classes":"All classes"}</option>${classes.map(x=>`<option value="${esc(x.id)}" ${String(x.id)===String(requestedClass)?"selected":""}>${esc(x.name)}</option>`).join("")}</select><select id="reportStatus"><option value="">All statuses</option>${["draft","submitted","class_reviewed","approved","published","returned","withdrawn"].map(v=>`<option value="${v}">${esc(v.replaceAll("_"," "))}</option>`).join("")}</select></div>${currentRole()==="class_teacher"?'<div class="eds-remark-launch"><button id="reportBatchRemarks" type="button" class="button outline">Batch attitude and conduct</button></div>':""}<div id="reportResults">${loading("Loading report cards")}</div></section>
        `;
      byId("reportTemplate")?.addEventListener("click",()=>window.EdusentiaShell?.navigate?.("settings"));
      byId("reportManualTemplate")?.addEventListener("click",openManualReportTemplate);
      byId("reportExport").onclick=exportReportList;
      byId("reportBulkDownload")?.addEventListener("click",bulkDownloadPublishedReports);
      byId("reportBulkApprove")?.addEventListener("click",()=>bulkTransitionReports("approved"));
      byId("reportBulkSubmit")?.addEventListener("click",()=>bulkTransitionReports("submitted"));
      byId("reportBatchRemarks")?.addEventListener("click",openBatchRemarks);
      byId("reportBulkPublish")?.addEventListener("click",()=>bulkTransitionReports("published"));
      byId("reportNew")?.addEventListener("click",openNewReportPicker);
      if(shellState().teacherReportSearch){byId("reportSearch").value=shellState().teacherReportSearch;delete shellState().teacherReportSearch;}
      let timer;byId("reportSearch").oninput=()=>{clearTimeout(timer);timer=setTimeout(()=>{reportPage=1;loadReportList();},250);};
      ["reportTerm","reportStatus"].forEach(id=>byId(id).onchange=()=>{reportPage=1;loadReportList();});byId("reportClass").onchange=()=>{reportPage=1;shellState().reportClassFilter=byId("reportClass").value;loadReportList();};
      if(isSystemAdmin()){
        byId("reportTerm").addEventListener("change",()=>schoolReadiness());
        void schoolReadiness();
      }
      await loadReportList();
      const pendingReportId=String(shellState().pendingReportId||""),pendingEnrollmentId=String(shellState().pendingReportEnrollmentId||"");
      delete shellState().pendingReportId;delete shellState().pendingReportEnrollmentId;
      if(pendingReportId)await openReportEditor(pendingReportId,null,null);
      else if(pendingEnrollmentId)await openNewReportPicker(pendingEnrollmentId);
    }catch(error){byId("content").innerHTML=pageError(error);}
  }
  async function loadReportList(){
    const request=++reportRequest,page=reportPage;
    const box=byId("reportResults");if(!box)return;box.innerHTML=loading("Loading report cards");
    try{
      const data=await certified("list_report_cards_v6",{target_term_id:byId("reportTerm")?.value||null,target_class_id:byId("reportClass")?.value||null,target_status:byId("reportStatus")?.value||null,search_text:byId("reportSearch")?.value?.trim()||"",archive_filter:"active",page_number:page,page_size:reportLimit});
      if(request!==reportRequest||!box.isConnected)return;
      const rows=Array.isArray(data?.rows)?data.rows:[],total=Number(data?.total??rows.length);
      const last=Math.max(1,Math.ceil(total/reportLimit));
      if(page>last){reportPage=last;return loadReportList();}
      const start=rows.length?(page-1)*reportLimit+1:0,end=rows.length?start+rows.length-1:0;
      box.innerHTML=(rows.length?`<div class="table-wrap"><table><thead><tr><th>Student</th><th>Class</th><th>Term</th><th>Average</th><th>Status</th><th>Updated</th><th></th></tr></thead><tbody>${rows.map(row=>`<tr><td><div class="cell-copy"><strong>${esc(row.student_name||"Student")}</strong><small>${esc(row.report_number||row.admission_no||"")}</small></div></td><td>${esc(row.class_name||"—")}</td><td>${esc(row.term_name||"—")}</td><td><strong>${row.average==null?"—":Number(row.average).toFixed(1)+"%"}</strong></td><td>${status(row.status||"draft")}</td><td>${formatDateTime(row.updated_at)}</td><td><button class="button secondary small" data-report-open="${esc(row.id)}">Open</button>${(!["class_teacher","subject_teacher"].includes(currentRole())||row.status==="draft")&&["draft","returned"].includes(String(row.status||""))&&!row.published_at&&currentRole()!=="principal"?'<button class="button danger small" data-report-delete="'+esc(row.id)+'">Delete</button>':""}</td></tr>`).join("")}</tbody></table></div>`:empty("No report cards match the current filters."))+`<div class="panel-footer"><span role="status">Showing ${start?start+"–"+end:0} of ${total}</span><div class="button-row"><button class="button ghost small" id="reportPrevious" type="button" ${reportPage<=1?"disabled":""}>Previous</button><span class="reg-page-no" aria-current="page">${page}</span><button class="button ghost small" id="reportNext" type="button" ${end>=total?"disabled":""}>Next</button></div></div>`;
      byId("reportPrevious")?.addEventListener("click",()=>{if(reportPage>1){reportPage-=1;loadReportList();}});
      byId("reportNext")?.addEventListener("click",()=>{if(end<total){reportPage+=1;loadReportList();}});
      box.querySelectorAll("[data-report-open]").forEach(b=>b.onclick=()=>openReportEditor(b.dataset.reportOpen,null,null));
      box.querySelectorAll("[data-report-delete]").forEach(b=>b.onclick=async()=>{if(!await window.EdusentiaConfirm("Permanently delete this never-approved draft report?"))return;try{await certified("delete_report_card_permanently",{target_report_id:b.dataset.reportDelete,reason_text:"Draft report deleted by authorised school user"});await loadReportList();}catch(error){alert(friendly(error));}});
    }catch(error){if(request===reportRequest&&box.isConnected)box.innerHTML=pageError(error);}
  }
  function openManualReportTemplate(){
    const years=Array.isArray(reportConfig?.academic_years)?reportConfig.academic_years:[],terms=Array.isArray(reportConfig?.terms)?reportConfig.terms:[],classes=Array.isArray(reportConfig?.classes)?reportConfig.classes:[],subjects=Array.isArray(reportConfig?.subjects)?reportConfig.subjects.filter(x=>x.active!==false):[];
    const activeYear=years.find(x=>x.is_active)?.id||years[0]?.id||"",activeTerm=terms.find(x=>x.is_active)?.id||terms[0]?.id||"";
    openModal("Manual Report Card Template","Prepare a professionally formatted blank report card for manual completion.",`
      <form id="manualReportTemplateForm" class="form-stack"><div class="form-grid">
        <label class="field"><span>Academic year</span><select name="academic_year_id"><option value="">Leave blank</option>${optionRows(years,"id","name",activeYear).replace('<option value="">Select</option>',"")}</select></label>
        <label class="field"><span>Term</span><select name="term_id"><option value="">Leave blank</option>${optionRows(terms,"id","name",activeTerm).replace('<option value="">Select</option>',"")}</select></label>
        <label class="field full"><span>Class</span><select name="class_id"><option value="">Leave blank</option>${optionRows(classes,"id","name","").replace('<option value="">Select</option>',"")}</select></label>
      </div><div class="template-information"><strong>${subjects.length} active subject${subjects.length===1?"":"s"} will be included.</strong><span>Student details, scores, grades, positions, comments, attendance and conduct fields remain blank for manual completion.</span></div></form>`,
      '<button class="button ghost" id="manualTemplateCancel" type="button">Cancel</button><button class="button primary" id="manualTemplateOpen" type="button">Open printable template</button>');
    byId("manualTemplateCancel").onclick=closeModal;
    byId("manualTemplateOpen").onclick=()=>{
      if(!subjects.length){showMessage("reportEditorMessage","At least one active subject is required.");return;}
      const form=byId("manualReportTemplateForm"),v=formValues(form),year=years.find(x=>String(x.id)===String(v.academic_year_id)),term=terms.find(x=>String(x.id)===String(v.term_id)),clazz=classes.find(x=>String(x.id)===String(v.class_id)),school=window.EdusentiaShell?.state?.boot?.tenant||{},win=window.open("","_blank");
      if(!win){window.EdusentiaNotify?.("Template preview blocked","Allow pop-ups for this school workspace and try again.","warning");return;}
      const rows=subjects.map((s,i)=>'<tr><td>'+(i+1)+'</td><td>'+esc(s.name||s.subject_name||"Subject")+'</td><td></td><td></td><td></td><td></td></tr>').join("");
      win.document.write('<!doctype html><html><head><meta charset="utf-8"><title>Manual Report Card Template</title><style>@page{size:A4;margin:12mm}body{font:11pt Arial,sans-serif;color:#17233b;margin:0}header{text-align:center;border-bottom:3px solid #123a79;margin-bottom:6mm}h1{font-size:18pt;margin:0}h2{font-size:14pt;color:#123a79}.meta{display:grid;grid-template-columns:repeat(2,1fr);gap:8px;margin:12px 0}.blank{border-bottom:1px solid #334155;min-height:20px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #b7c2d1;padding:6px;height:22px}th{background:#eef3fa}.notes{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:16px}.box{border:1px solid #b7c2d1;min-height:70px;padding:8px}.actions{margin:0 0 15px}@media print{.actions{display:none}}</style></head><body><div class="actions"><button onclick="window.print()">Print / Save as PDF</button></div><header><h1>'+esc(school.name||"School")+'</h1><h2>Manual Report Card Template</h2></header><div class="meta"><div><strong>Academic year:</strong> '+esc(year?.name||"________________")+'</div><div><strong>Term:</strong> '+esc(term?.name||"________________")+'</div><div><strong>Class:</strong> '+esc(clazz?.name||"________________")+'</div><div><strong>Admission no.:</strong> ____________________</div><div><strong>Student:</strong> ______________________________</div><div><strong>Attendance:</strong> ______ / ______</div></div><table><thead><tr><th>#</th><th>Subject</th><th>Class score</th><th>Exam</th><th>Total</th><th>Grade</th></tr></thead><tbody>'+rows+'</tbody></table><div class="notes"><div><strong>Class Teacher Comment</strong><div class="box"></div></div><div><strong>Principal Comment</strong><div class="box"></div></div><div><strong>Conduct / Attitude</strong><div class="box"></div></div><div><strong>Promotion / Next Class</strong><div class="box"></div></div></div></body></html>');
      win.document.close();closeModal();
    };
  }


  async function openNewReportPicker(preselectedEnrollmentId=""){
    try{
      const terms=Array.isArray(reportConfig?.terms)?reportConfig.terms:[];
      const activeTerm=terms.find(t=>t.is_active);
      const configuredClasses=Array.isArray(reportConfig?.classes)?reportConfig.classes.filter(c=>c.active!==false):[];
      const teacherScoped=["class_teacher","subject_teacher"].includes(currentRole());
      const mainClassIds=new Set();
      let permitted=configuredClasses;
      if(teacherScoped){
        // One person can be the main class teacher in one class and teach subjects in other classes.
        // The server returns only subject assignments authorized for this teacher and active term.
        const workspace=await certified("get_role_workspace",{});
        const subjectClassIds=new Set((Array.isArray(workspace?.subjects)?workspace.subjects:[]).map(s=>String(s.class_id)));
        if(currentRole()==="class_teacher"){
          const assigned=await certified("list_my_attendance_classes",{target_term_id:activeTerm?.id||null});
          (Array.isArray(assigned)?assigned:[]).forEach(c=>mainClassIds.add(String(c.id)));
        }
        const allowed=new Set([...mainClassIds,...subjectClassIds]);
        permitted=configuredClasses.filter(c=>allowed.has(String(c.id)));
      }
      const classes=permitted;
      if(!classes.length){alert("No eligible classes are assigned for report creation.");return;}
      const selectedFilter=String(shellState().reportClassFilter||byId("reportClass")?.value||"");
      const initialClass=classes.some(c=>String(c.id)===selectedFilter)?selectedFilter:(teacherScoped&&classes.length===1?String(classes[0].id):"");
      const html=[
        '<form id="newReportForm" class="form-stack">',
        '<label class="field"><span>Class</span><select name="class_id" required><option value="">Select a class</option>',
        classes.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+(currentRole()==="class_teacher"?(mainClassIds.has(String(c.id))?" • Main class":" • Subject class"):"")+'</option>').join(""),
        '</select></label>',
        '<label class="field"><span>Find student</span><input name="student_search" type="search" placeholder="Search by name or admission number" autocomplete="off"></label>',
        '<label class="field"><span>Student</span><select name="enrollment_id" required disabled><option value="">Select a class first</option></select></label>',
        '<p id="newReportStudentCount" class="muted" aria-live="polite">Select a class to load current students.</p>',
        '<label class="field"><span>Term</span><select name="term_id" required disabled><option value="">Select a student first</option></select></label>',
        '<p id="newReportMessage" class="form-message hidden" role="alert"></p></form>'
      ].join("");
      openModal("New Report Card","Choose a class, then a current student and matching academic term.",html,
        '<button class="button ghost" id="newReportCancel" type="button">Cancel</button><button class="button primary" id="newReportOpen" type="button" disabled>Open report</button>');
      const form=byId("newReportForm"),openButton=byId("newReportOpen");
      byId("newReportCancel").onclick=closeModal;
      let rows=[],requestToken=0;
      const syncTerms=()=>{
        const selected=form.elements.enrollment_id.selectedOptions[0];
        const year=selected?.dataset.year||"";
        const filtered=terms.filter(t=>year&&String(t.academic_year_id)===String(year));
        form.elements.term_id.innerHTML='<option value="">Select term</option>'+
          filtered.map(t=>'<option value="'+esc(t.id)+'">'+esc(t.name)+'</option>').join("");
        const preferred=filtered.find(t=>t.is_active)||filtered[0];
        if(preferred)form.elements.term_id.value=preferred.id;
        form.elements.term_id.disabled=!filtered.length;
        openButton.disabled=!selected?.value||!form.elements.term_id.value;
      };
      const renderStudents=(preferredId="")=>{
        const search=String(form.elements.student_search.value||"").toLocaleLowerCase().trim();
        const matching=rows.filter(st=>[st.first_name,st.middle_name,st.last_name,st.admission_no].join(" ").toLocaleLowerCase().includes(search));
        const previous=preferredId||form.elements.enrollment_id.value;
        form.elements.enrollment_id.innerHTML='<option value="">Select student</option>'+
          matching.map(st=>'<option value="'+esc(st.enrollment_id)+'" data-year="'+esc(st.academic_year_id)+'">'+esc([st.first_name,st.middle_name,st.last_name].filter(Boolean).join(" "))+' • '+esc(st.admission_no||"")+'</option>').join("");
        if(matching.some(st=>String(st.enrollment_id)===String(previous)))form.elements.enrollment_id.value=previous;
        form.elements.enrollment_id.disabled=!matching.length;
        byId("newReportStudentCount").textContent=matching.length+' of '+rows.length+' current student(s) in the selected class';
        syncTerms();
      };
      const loadClass=async()=>{
        const classId=form.elements.class_id.value,token=++requestToken;
        rows=[];form.elements.enrollment_id.disabled=true;
        form.elements.enrollment_id.innerHTML='<option value="">Loading students...</option>';
        form.elements.term_id.disabled=true;openButton.disabled=true;
        if(!classId){form.elements.enrollment_id.innerHTML='<option value="">Select a class first</option>';byId("newReportStudentCount").textContent="Select a class to load current students.";return;}
        byId("newReportStudentCount").textContent="Loading current enrolments...";
        try{
          const data=await certifiedAllRows("search_students_v5",{search_text:"",target_class_id:classId,target_status:"active",archive_filter:"active"});
          if(token!==requestToken||!form.isConnected)return;
          const activeYear=reportConfig?.academic_years?.find(y=>y.is_active)?.id;
          rows=(Array.isArray(data?.rows)?data.rows:[]).filter(st=>st.enrollment_id&&String(st.class_id)===String(classId)&&(!activeYear||String(st.academic_year_id)===String(activeYear)));
          rows.sort((a,b)=>[a.first_name,a.last_name].join(" ").localeCompare([b.first_name,b.last_name].join(" ")));
          renderStudents(preselectedEnrollmentId);
        }catch(error){
          if(token!==requestToken||!form.isConnected)return;
          form.elements.enrollment_id.innerHTML='<option value="">Unable to load students</option>';
          byId("newReportStudentCount").textContent=friendly(error);
        }
      };
      form.elements.class_id.onchange=()=>{preselectedEnrollmentId="";loadClass();};
      form.elements.student_search.oninput=()=>renderStudents();
      form.elements.enrollment_id.onchange=syncTerms;
      form.elements.term_id.onchange=()=>{openButton.disabled=!form.elements.enrollment_id.value||!form.elements.term_id.value;};
      if(initialClass){form.elements.class_id.value=initialClass;await loadClass();}
      openButton.onclick=async()=>{
        if(!form.reportValidity())return;
        const v=formValues(form);
        closeModal();
        await openReportEditor(null,v.enrollment_id,v.term_id);
      };
    }catch(error){alert(friendly(error));}
  }
  // Teacher-selected observations only. Never infer behaviour from marks or attendance.
  const remarkChoices={
    attitude:[
      "Shows interest in learning","Works hard and takes initiative","Works well independently",
      "Perseveres with difficult tasks","Participates actively in class","Asks thoughtful questions",
      "Responds well to feedback","Takes pride in neat work","Completes tasks on time",
      "Needs to stay focused in class","Needs to participate more often","Needs to finish assigned tasks"
    ],
    conduct:[
      "Respectful and hardworking","Honest and trustworthy","Polite and considerate",
      "Follows school rules","Shows respect for others","Works well with classmates",
      "Takes care of school property","Punctual and dependable","Helps others willingly",
      "Needs to improve on punctuality","Needs to listen to others","Needs to take turns in class"
    ]
  };
  const remarkLabels={attitude:"Attitude",conduct:"Conduct"};
  function remarkOptions(key,placeholder,current=""){
    return `<option value="">${esc(placeholder)}</option>`+remarkChoices[key].map(text=>
      `<option value="${esc(text)}" ${current===text?"selected":""}>${esc(text)}</option>`).join("");
  }
  function remarkField(key,report,editable,teacher){
    const label=remarkLabels[key],value=report[key]||"";
    return `<div class="field eds-remark-field"><label for="report-${key}">${label}</label>
      ${editable&&teacher?`<select data-remark="${key}" aria-label="${label} suggestions">${remarkOptions(key,"Choose a remark or type below",value)}</select>`:""}
      <input id="report-${key}" name="${key}" value="${esc(value)}" ${editable?"": "disabled"} placeholder="${editable?"Enter your own remark":""}"></div>`;
  }
  function bindRemarkFields(form){
    form.querySelectorAll("select[data-remark]").forEach(select=>{
      const input=form.elements[select.dataset.remark];
      select.onchange=()=>{
        if(!select.value){input.focus();return;}
        input.value=select.value;
        input.dispatchEvent(new Event("input",{bubbles:true}));
      };
      input.addEventListener("input",()=>{
        select.value=remarkChoices[input.name].includes(input.value)?input.value:"";
      });
    });
  }

  async function openBatchRemarks(){
    const view=byId("reportResults");
    if(currentRole()!=="class_teacher"||!view||byId("reportRemarksDialog"))return;
    const dialog=document.createElement("dialog");
    dialog.id="reportRemarksDialog";
    dialog.setAttribute("aria-labelledby","batchRemarksTitle");
    dialog.innerHTML=`<header><h3 id="batchRemarksTitle">Class remarks</h3>
      <button type="button" class="button ghost small" data-close>Close</button></header>
      <div class="remark-body"><div role="status" aria-live="polite">Finding your assigned classes…</div>
      <div data-step></div></div><footer></footer>`;
    document.body.append(dialog);
    const find=selector=>dialog.querySelector(selector);
    const step=find("[data-step]"),footer=find("footer"),notice=find('[role="status"]'),close=find("[data-close]");
    const valid=()=>dialog.open&&view.isConnected&&currentRole()==="class_teacher";
    close.onclick=()=>dialog.close();
    dialog.oncancel=event=>{if(close.disabled)event.preventDefault();};
    dialog.onclose=()=>dialog.remove();
    dialog.showModal();
    function action(label,handler,primary=true){
      const btn=document.createElement("button");
      btn.type="button";
      btn.className="button "+(primary?"primary":"outline");
      btn.textContent=label;
      btn.onclick=handler;
      footer.append(btn);
      return btn;
    }
    function message(text){
      notice.textContent=text;
      notice.parentElement.scrollTop=0;
    }
    const terms=reportConfig?.terms||[],years=reportConfig?.academic_years||[];
    let classes;
    try{
      classes=await certified("list_my_attendance_classes",{target_term_id:byId("reportTerm")?.value||null});
    }catch(error){message(friendly(error));return;}
    if(!valid())return;
    if(!classes?.length||!terms.length){message("No assigned class or term is available.");return;}
    const termName=t=>[years.find(y=>y.id===t.academic_year_id)?.name,t.name].filter(Boolean).join(" · ");
    const options=(items,current,label)=>items.map(x=>
      `<option value="${esc(x.id)}" ${String(x.id)===current?"selected":""}>${esc(label(x))}</option>`).join("");
    const scope=document.createElement("div");
    scope.className="remark-grid";
    scope.innerHTML=`<label class="field">Term<select data-term><option value="">Choose term</option>${options(terms,byId("reportTerm").value,termName)}</select></label>
      <label class="field">Class<select data-class><option value="">Choose class</option>${options(classes,classes.length===1?String(classes[0].id):byId("reportClass").value,c=>c.name)}</select></label>`;
    function chooseClass(){
      message("Load all editable draft and returned reports in one class. Report list filters do not limit this selection.");
      step.replaceChildren(scope);
      footer.replaceChildren();
      action("Load reports",load);
    }
    chooseClass();
    async function load(){
      const term=find("[data-term]"),group=find("[data-class]");
      const termId=term.value,classId=group.value;
      if(!termId||!classId){message("Choose a term and class first.");return;}
      const title=group.selectedOptions[0].textContent+" · "+term.selectedOptions[0].textContent;
      step.replaceChildren();
      footer.replaceChildren();
      message("Loading "+title+"…");
      let list;
      try{
        list=await certifiedAllRows("list_report_cards_v6",{target_term_id:termId,target_class_id:classId,target_status:null,search_text:"",archive_filter:"active"});
        if(!Array.isArray(list?.rows))throw Error("Could not read the class list.");
      }catch(error){chooseClass();message(friendly(error));return;}
      if(!valid())return;
      const eligible=r=>r.id&&r.term_id===termId&&!r.deleted_at&&!r.archived&&!r.archived_status&&["draft","returned"].includes(r.status);
      const rows=[...new Map(list.rows.filter(r=>r.class_id===classId&&eligible(r)).map(r=>[r.id,r])).values()];
      const records=new Array(rows.length),unread=[];
      let next=0,done=0;
      // Limit simultaneous reads and retain only the identifiers, version and two remarks.
      async function read(){
        while(valid()&&next<rows.length){
          const index=next++,row=rows[index];
          try{
            const editor=await certified("get_report_editor",{target_report_id:row.id,target_enrollment_id:null,target_term_id:null});
            const r=editor.report;
            if(editor.can_edit&&editor.can_edit_fields&&editor.student?.class_id===classId&&
               r?.id===row.id&&eligible(r)&&r.enrollment_id&&Number.isInteger(r.version)&&r.version>0){
              records[index]={id:r.id,enrollment:r.enrollment_id,version:r.version,
                name:[editor.student.full_name,editor.student.admission_no].filter(Boolean).join(" · "),
                attitude:r.attitude||"",conduct:r.conduct||""};
            }
          }catch{unread.push(row.student_name);}
          notice.textContent=`Checking ${++done} of ${rows.length} reports…`;
        }
      }
      await Promise.all(Array.from({length:Math.min(rows.length,3)},read));
      if(!valid())return;
      const learners=records.filter(Boolean);
      const summary=`${title} · ${learners.length} editable of ${list.rows.length} reports.`+
        (unread.length?" Could not load: "+unread.join(", ")+".":"");
      if(!learners.length){chooseClass();message(summary+" Check the term or create drafts first.");return;}
      const picker=document.createElement("div");
      picker.innerHTML=`<div class="remark-grid">${Object.keys(remarkLabels).map(key=>
        `<label class="field">${remarkLabels[key]}<select data-pick="${key}">${remarkOptions(key,"Leave unchanged")}</select></label>`).join("")}</div>
        <label class="remark-check"><input type="checkbox" data-replace>Replace existing remarks in the chosen fields</label>
        <label class="remark-check"><input type="checkbox" data-all><strong>Select all editable reports</strong></label>
        ${learners.map((r,i)=>`<label class="remark-check remark-row"><input type="checkbox" data-learner="${i}">
          <span><strong>${esc(r.name)}</strong><small>Attitude: ${esc(r.attitude||"—")} · Conduct: ${esc(r.conduct||"—")}</small></span></label>`).join("")}`;
      const checks=[...picker.querySelectorAll("[data-learner]")],all=picker.querySelector("[data-all]");
      all.onchange=()=>checks.forEach(c=>{c.checked=all.checked;});
      function chooseLearners(){
        message(summary+" Choose remarks based on your observations. Existing remarks are kept by default.");
        step.replaceChildren(picker);
        footer.replaceChildren();
        action("Change class",chooseClass,false);
        const preview=action("Review changes",review);
        function update(){
          const count=checks.filter(c=>c.checked).length;
          all.checked=count===checks.length;
          all.indeterminate=count>0&&!all.checked;
          preview.textContent=`Review selection (${count})`;
          preview.disabled=!count||!picker.querySelector("[data-pick] option:checked:not([value=''])");
        }
        picker.onchange=update;
        update();
      }
      chooseLearners();
      function review(){
        const replace=find("[data-replace]").checked;
        const plan=[];
        checks.forEach((check,i)=>{
          if(!check.checked)return;
          const r=learners[i],fields={};
          for(const key of Object.keys(remarkLabels)){
            const value=find(`[data-pick="${key}"]`).value;
            if(value&&value!==r[key]&&(replace||!r[key].trim()))fields[key]=value;
          }
          if(Object.keys(fields).length)plan.push({r,fields});
        });
        if(!plan.length){message("No changes. Selected remarks are already filled or identical.");return;}
        const skipped=checks.filter(c=>c.checked).length-plan.length;
        message(`${title} · ${plan.length} to update, ${skipped} unchanged. Review each change before saving. Nothing will be published.`);
        step.innerHTML=plan.map(({r,fields})=>`<div class="remark-row"><strong>${esc(r.name)}</strong>`+
          Object.entries(fields).map(([key,value])=>`<small>${remarkLabels[key]}: ${esc(r[key]||"Blank")} → <b>${esc(value)}</b></small>`).join("")+"</div>").join("");
        footer.replaceChildren();
        action("Back",chooseLearners,false);
        action(`Apply to ${plan.length} ${plan.length===1?"report":"reports"}`,()=>apply(plan));
      }
      async function apply(plan){
        if(!valid()||close.disabled)return;
        close.disabled=true;
        footer.replaceChildren();
        const failures=[];
        let saved=0;
        for(const {r,fields} of plan){
          if(!valid())break;
          message(`Saving ${saved+failures.length+1} of ${plan.length}…`);
          try{
            const result=await certified("save_report_card",{payload:{report_id:r.id,enrollment_id:r.enrollment,term_id:termId,
              fields,subjects:[],reason:"Class teacher batch remarks"},expected_version:r.version});
            if(result?.report?.id!==r.id||Object.keys(fields).some(key=>result.report[key]!==fields[key]))
              throw Error("Check the saved report before trying again.");
            saved++;
          }catch(error){failures.push(`${r.name}: ${friendly(error)}`);}
        }
        close.disabled=false;
        if(!valid()){dialog.close();return;}
        message(`${title} · Saved ${saved} of ${plan.length} reports.`+(failures.length?" Check the reports below before retrying.":""));
        step.innerHTML=failures.map(f=>`<div class="remark-row">${esc(f)}</div>`).join("");
        action("Done",()=>dialog.close());
        if(saved||failures.length)await loadReportList();
      }
    }
  }

  async function exportReportList(){
    const state=window.EdusentiaShell?.state,session=state?.session,tenant=state?.boot?.tenant;
    try{
      const data=await certifiedAllRows("list_report_cards_v6",{target_term_id:byId("reportTerm")?.value||null,target_class_id:byId("reportClass")?.value||null,target_status:byId("reportStatus")?.value||null,search_text:byId("reportSearch")?.value?.trim()||"",archive_filter:"active"}),rows=Array.isArray(data?.rows)?data.rows:[],cell=v=>'"'+String(v??"").replaceAll('"','""')+'"',lines=["report_number,student,class,term,average,status,updated_at"];
      rows.forEach(r=>lines.push([r.report_number,r.student_name,r.class_name,r.term_name,r.average,r.status,r.updated_at].map(cell).join(",")));
      if(state?.session!==session||state?.boot?.tenant!==tenant)return;
      downloadBlob("report-cards.csv",new Blob([lines.join("\n")],{type:"text/csv;charset=utf-8"}),{reportTitle:"Report cards"});
    }catch(error){alert(friendly(error));}
  }
  async function bulkTransitionReports(targetStatus){
    const termId=byId("reportTerm")?.value||"",classId=byId("reportClass")?.value||"";if(!termId||!classId){alert("Select one term and one class before using a bulk workflow action.");return;}
    const confirmation=targetStatus==="published"
      ?"Publish eligible class reports? Approved reports publish normally. If this school permits optional Principal approval, complete draft/returned reports can also be published directly by their assigned Class Teacher. Incomplete reports remain unpublished."
      :targetStatus==="submitted"
        ?"Submit completed class reports for Principal approval? Incomplete reports remain unchanged."
        :"Approve eligible submitted class reports? Incomplete or ineligible reports remain unchanged.";
    const comment=targetStatus==="published"&&currentRole()==="class_teacher"
      ?await confirmReportCorrection({class_name:byId("reportClass").selectedOptions[0]?.textContent,term_name:byId("reportTerm").selectedOptions[0]?.textContent},false,{direct:true,bulk:true,impact:confirmation})
      :await window.EdusentiaConfirm(confirmation)?"Bulk "+targetStatus+" from Report Cards workspace":null;
    if(!comment)return;
    try{
      const result=await certified("bulk_transition_class_reports",{target_term_id:termId,target_class_id:classId,target_status:targetStatus,comment_text:comment});
      const success=Number(result?.transitioned_reports||0),failed=Number(result?.failed_reports||0);
      const firstError=(result?.failures||[])[0]?.error;
      alert(success+" report(s) "+targetStatus+"."+(failed?" "+failed+" could not be processed."+(firstError?" First error: "+firstError:""):""));
      await loadReportList();
    }catch(error){alert(friendly(error));}
  }
  async function bulkDownloadPublishedReports(event){
    const button=event.currentTarget,term=byId("reportTerm"),group=byId("reportClass");
    const termId=term?.value,classId=group?.value;
    if(!termId||!classId){alert("Select one term and one class before downloading a class package.");return;}
    if(button.disabled)return;
    const boot=shellState().boot,school=boot?.tenant,initialRole=currentRole();
    const current=()=>button.isConnected&&term.isConnected&&group.isConnected&&
      shellState().boot===boot&&currentRole()===initialRole&&term.value===termId&&group.value===classId;
    const original=button.textContent;
    const scope={target_term_id:termId,target_class_id:classId,target_status:"published",search_text:"",archive_filter:"active"};
    const eligible=r=>r?.id&&r.status==="published"&&r.term_id===termId&&!r.archived&&!r.deleted_at&&!r.archived_status;
    async function publishedRows(){
      const data=await certifiedAllRows("list_report_cards_v6",scope);
      if(!Array.isArray(data?.rows))throw Error("The published class list could not be loaded.");
      return new Map(data.rows.filter(r=>eligible(r)&&r.class_id===classId).map(r=>[r.id,r]));
    }
    button.disabled=true;
    button.setAttribute("aria-busy","true");
    button.textContent="Preparing PDFs…";
    try{
      if(!window.JSZip||!window.EdusentiaReportTemplate?.generate||!school?.name)
        throw Error("Reload the school workspace to prepare class PDFs.");
      const base=("Reports-"+safeName(group.selectedOptions[0].textContent)+"-"+safeName(term.selectedOptions[0].textContent)).slice(0,110);
      const rows=await publishedRows();
      if(!current())return;
      if(!rows.size){alert("No published reports are available for this class and term.");return;}
      const failures=[],included=[];
      const deps={api:api(),certified,school};
      let index=0;
      // Render sequentially so only one learner's A4 canvases are in memory.
      for(const row of rows.values()){
        if(!current())return;
        button.textContent="PDF "+(++index)+" of "+rows.size;
        const number=safeName(row.report_number||row.id);
        try{
          const editor=await certified("get_report_editor",{target_report_id:row.id,target_enrollment_id:null,target_term_id:null});
          if(!current())return;
          const report=editor?.report;
          if(!eligible(report)||report.id!==row.id||editor.student?.class_id!==classId||
             !editor.publications?.some(p=>!p.revoked_at&&p.verification_token))
            throw Error("No active publication for this class and term.");
          // The same authorized renderer as Print / Save PDF. A class without
          // a mapped design can still use the built-in A4 renderer.
          const pdf=await window.EdusentiaReportTemplate.generate(editor,deps)
            ??await window.EdusentiaCanonicalA4.generate(editor,deps);
          if(!current())return;
          if(pdf?.type!=="application/pdf"||!pdf.size)throw Error("Invalid report PDF.");
          const path=String(index).padStart(3,"0")+"-"+number+"-"+safeName(editor.student.full_name||"Student")+".pdf";
          included.push({id:row.id,version:report.version,path,number,pdf});
        }catch(error){failures.push(number+" · "+friendly(error));}
      }
      if(!current())return;
      button.textContent="Checking reports…";
      // A teacher may have withdrawn or revised a report during the export.
      const latest=included.length?await publishedRows():new Map();
      if(!current())return;
      // Stay below the native 64 MiB per-file limit, allowing room for ZIP metadata.
      const native=window.EdusentiaNativeDownloads;
      const limit=native?.supported?60*1024*1024:Infinity;
      const parts=[];
      let count=0,bytes=0;
      for(const item of included){
        if(!latest.has(item.id)||latest.get(item.id).version!==item.version){
          failures.push(item.number+" · Publication changed. Try again.");
          continue;
        }
        if(!parts.length||bytes+item.pdf.size>limit){parts.push([]);bytes=0;}
        parts.at(-1).push(item);
        bytes+=item.pdf.size;
        count++;
      }
      if(!count)throw Error("No PDFs were prepared. "+failures[0]);
      const message=count+" of "+rows.size+" published reports included.";
      async function savePart(items,index){
        const zip=new window.JSZip();
        for(const item of items)zip.file(item.path,item.pdf);
        if(failures.length)zip.file("Skipped reports.txt",failures.join("\r\n"));
        const blob=await zip.generateAsync({type:"blob",mimeType:"application/zip"});
        if(!current())return;
        const filename=base+(parts.length>1?"-part-"+(index+1):"")+".zip";
        // WebView2 needs a fresh gesture. Ask where to save only once the ZIP exists.
        let result;
        if(native?.windowsPickerAvailable||parts.length>1){
          const dialog=openModal("Class PDFs ready",message,
            '<p>'+esc(filename)+'</p>'+(failures.length?'<p>See Skipped reports.txt in the ZIP for details.</p>':""),
            '<button type="button" class="button primary" id="saveClassZip">Save ZIP'+
            (parts.length>1?" "+(index+1)+" of "+parts.length:"")+'</button>');
          result=await new Promise((resolve,reject)=>{
            const save=byId("saveClassZip");
            dialog.addEventListener("close",()=>{
              save.onclick=null;
              resolve({cancelled:true});
            },{once:true});
            save.onclick=async()=>{
              save.disabled=true;
              try{resolve(current()?await downloadBlob(filename,blob):{cancelled:true});}
              catch(error){reject(error);}
              finally{if(save.isConnected&&dialog.open)closeModal();}
            };
          });
        }else result=await downloadBlob(filename,blob);
        if(!current()||result?.cancelled)return false;
        if(!result?.saved)throw Error(result?.message||"The class package could not be saved.");
        return true;
      }
      for(const [i,items] of parts.entries()){
        if(!await savePart(items,i))return;
      }
      if(failures.length)alert(message+" See Skipped reports.txt in the ZIP for details.");
      else window.EdusentiaNotify?.("Class PDFs ready",message,"success");
    }catch(error){if(current())alert(friendly(error));}
    finally{
      button.disabled=false;
      button.removeAttribute("aria-busy");
      button.textContent=original;
    }
  }

  async function openReportEditor(reportId,enrollmentId,termId){
    const menu=window.EdusentiaReportWorkspaceMenu;
    const dialog=menu?.ensure?.(),box=byId("reportWorkspace");
    if(!dialog||!box){
      window.EdusentiaNotify?.("Report workspace unavailable","Reload Edusentia and try opening this report again.","error");
      return;
    }
    menu.open(dialog);
    box.innerHTML=loading("Opening the protected report card");
    try{
      const editor=await certified("get_report_editor",{target_report_id:reportId,target_enrollment_id:enrollmentId,target_term_id:termId});
      if(!dialog.isConnected||!dialog.open)return;
      renderReportEditor(editor);
    }catch(error){if(dialog.isConnected)box.innerHTML=pageError(error);}
  }

  // Role-specific drafts only. These bands do not determine official grades.
  const commentBands=[
    {min:90,teacher:[
      "Outstanding work. Try solving problems in more than one way.",
      "Excellent results. Challenge yourself with more advanced tasks.",
      "Outstanding results. Explain your solutions to deepen your understanding."
    ],principal:[
      "An exceptional academic performance. Well done!",
      "Outstanding achievement. Keep setting ambitious goals.",
      "Congratulations on these exceptional results."
    ]},
    {min:80,teacher:[
      "Excellent work. Check your answers to catch small errors.",
      "Strong results. Practise applying ideas to unfamiliar questions.",
      "Excellent performance. Keep testing yourself on new topics."
    ],principal:[
      "Excellent results. Maintain this high standard.",
      "A commendable achievement. Aim even higher next term.",
      "Congratulations on a strong academic performance."
    ]},
    {min:70,teacher:[
      "Very good work. Revisit questions you found difficult.",
      "Very good results. Practise explaining each step clearly.",
      "Strong performance. Review corrected exercises each week."
    ],principal:[
      "Very good results. Keep striving for excellence.",
      "A very good performance. Aim higher next term.",
      "Commendable results. Keep building on your strengths."
    ]},
    {min:60,teacher:[
      "Good results. Review difficult topics after each lesson.",
      "Good work. Practise questions that need more than one step.",
      "Good performance. Use corrections to guide your revision."
    ],principal:[
      "Good academic performance. Aim for greater consistency.",
      "A good result. Build on it next term.",
      "Good work. Set a higher target for next term."
    ]},
    {min:50,teacher:[
      "Fair results. Revise one topic at a time.",
      "Fair performance. Ask for help with difficult questions.",
      "Practise regularly and correct mistakes after each lesson."
    ],principal:[
      "Fair results. A regular study routine will support progress.",
      "There is room to improve. Set clear goals for next term.",
      "Fair performance. Make time for study each day."
    ]},
    {min:40,teacher:[
      "Review the basics and practise with worked examples.",
      "Repeat difficult exercises with guidance from your teacher.",
      "Practise core skills daily and ask questions in class."
    ],principal:[
      "Regular academic support is recommended next term.",
      "Improvement is needed. Arrange regular revision with your teacher.",
      "A structured study plan can help strengthen these results."
    ]},
    {min:0,teacher:[
      "Work with your teacher to practise essential skills daily.",
      "Start with short, guided exercises and review each correction.",
      "Revisit basic concepts with your teacher before tackling harder tasks."
    ],principal:[
      "Focused support and frequent progress checks are needed.",
      "An individual learning plan is recommended next term.",
      "Regular support from school and home is strongly recommended."
    ]}
  ];
  function suggestedReportComments(editor){
    const subjects=Array.isArray(editor?.subjects)?editor.subjects:[];
    const recorded=subjects.filter(s=>s.result_id&&hasSavedMark(s)&&
      (typeof s.total_score==="number"||typeof s.total_score==="string")&&
      String(s.total_score).trim()!==""&&Number.isFinite(Number(s.total_score))&&
      Number(s.total_score)>=0&&Number(s.total_score)<=100);
    if(!recorded.length)return {teacher:"",principal:"",note:"Save subject scores to get academic suggestions."};
    const average=recorded.reduce((n,s)=>n+Number(s.total_score),0)/recorded.length;
    const band=commentBands.find(item=>average>=item.min);
    // Stable per learner and term. Reopening a draft never randomizes its text.
    const report=editor.report||{};
    const key=[report.enrollment_id||editor.student?.id||report.id,report.term_id||editor.student?.term_id].join("/");
    let seed=0;
    for(const char of key)seed=(Math.imul(31,seed)+char.charCodeAt(0))>>>0;
    const teacher=band.teacher[seed%band.teacher.length];
    const principal=band.principal[(seed>>>8)%band.principal.length];
    const note="Suggestions use "+recorded.length+" saved subject "+(recorded.length===1?"result":"results")+
      " ("+average.toFixed(1)+"% average). "+(recorded.length<subjects.length?"Some subjects have no recorded score. ":"")+"Review before saving.";
    return {teacher,principal,band,note};
  }
  function bindCommentSuggestion(button,field,options,initial){
    if(!button||!options)return;
    const label=()=>{button.textContent=options.includes(field.value)?"Try another suggestion":"Use academic suggestion";};
    label();
    field.addEventListener("input",label);
    button.addEventListener("click",async()=>{
      const current=field.value,index=options.indexOf(current);
      if(current.trim()&&index<0){
        const replace=await window.EdusentiaConfirm("Replace your current comment with an academic suggestion? The saved report will stay unchanged until you save.");
        if(!replace||!field.isConnected||field.value!==current)return;
      }
      field.value=index<0?initial:options[(index+1)%options.length];
      field.dispatchEvent(new Event("input",{bubbles:true}));
    });
  }
  // Display only. The workbook uses saved contributions, except for the
  // original exam mark. Never submit these values as assessment inputs.
  function sbaWorkbookReference(subject){
    if(!hasSavedMark(subject)||!Array.isArray(subject.components))return "";
    const number=value=>(typeof value==="number"||typeof value==="string")&&
      String(value).trim()!==""&&Number.isFinite(Number(value))?Number(value):null;
    const components=subject.components.map(c=>{
      const raw=c.entered===false?null:number(c.raw_score);
      const weighted=raw===null?null:number(c.weighted_score);
      const code=String(c.code||"").toUpperCase().replace(/[\s_-]/g,"");
      const exam=/exam|end.?term|end.?of.?term|final.?assessment|final.?test/i.test(code+" "+(c.name||""));
      const label=({TEST1:"Test1",TEST2:"Test2",GROUP:"Group",PROJECT:"Project"})[code]||c.name||c.code||"Classwork";
      return {raw,weighted,exam,label,weight:number(c.weight)};
    });
    const coursework=components.filter(c=>!c.exam),exams=components.filter(c=>c.exam);
    if(!coursework.length||!exams.length)return "";
    const sum=(rows,key,scale=100)=>rows.every(c=>c[key]!==null)?
      rows.reduce((n,c)=>n+Math.round(c[key]*scale),0)/scale:null;
    const a=sum(coursework,"weighted"),b=sum(exams,"weighted");
    const label=(rows,letter)=>{
      const weight=sum(rows,"weight",1000);
      return weight===null?letter:weight+"% "+letter;
    };
    const item=(title,value,red=false)=>'<span class="eds-workbook-item'+(red?' eds-workbook-total':'')+'">'+
      esc(title)+' <b>('+(value===null?"—":value)+')</b></span>';
    const total=a===null||b===null?null:number(subject.total_score);
    const values=[
      ...coursework.map(c=>item(c.label,c.weighted)),
      item("= "+label(coursework,"A"),a,true),
      ...exams.map(c=>item(exams.length===1?"Term Exams":c.label,c.raw)),
      item(label(exams,"B"),b),
      item("Total A+B",total,true)
    ];
    return '<div class="eds-workbook-reference" role="group" aria-label="SBA Workbook Reference">'+
      '<strong>SBA Workbook Reference <small>(for manual entry)</small></strong>'+
      '<div class="eds-workbook-values">'+values.join("")+'</div></div>';
  }
  // A second native dialog keeps focus and Escape inside the confirmation,
  // above the report workspace in the browser and Windows WebView.
  function confirmReportCorrection(student,republish=false,options={}){
    const issuing=republish||options.direct;
    const title=republish?"Republish corrected report?":options.bulk?"Publish class reports?":options.direct?"Publish report directly?":"Undo publication for correction?";
    const action=republish?"Republish Report":options.bulk?"Publish class reports":options.direct?"Publish directly":"Undo Publication";
    return new Promise(resolve=>{
      const dialog=document.createElement("dialog");
      dialog.className="eds-correction-dialog";
      dialog.setAttribute("aria-labelledby","edsCorrectionTitle");
      dialog.setAttribute("aria-describedby","edsCorrectionImpact");
      dialog.innerHTML=`<form method="dialog">
        <h3 id="edsCorrectionTitle">${title}</h3>
        <strong>${esc([student.full_name,student.class_name,student.term_name].filter(Boolean).join(" · "))}</strong>
        <p id="edsCorrectionImpact">${options.direct&&!republish?esc(options.impact):republish?
          "The saved version will be available to linked guardians again. Edusentia will record you as its publisher and queue the usual family alert.":
          "Only this report will be hidden from guardians. Edusentia keeps the previous version and records your reason in History. Copies already downloaded cannot be recalled."}</p>
        ${issuing?options.authored?"<small>The saved Principal comment will be retained.</small>":`
          <label class="eds-direct-choice">
            <input type="checkbox" name="include_auto" checked>
            <span>Include automatic Principal’s comment</span>
          </label>
          <small data-preview>${esc(options.preview||"Edusentia calculates an academic remark for each learner from the saved marks. Existing Principal comments stay unchanged.")}</small>
          <small>The Principal is the school signatory. Direct publication records you as the publisher.</small>`:`<label class="field"><span>Reason for correction</span>
          <textarea name="reason" rows="3" minlength="10" maxlength="500" required autofocus aria-describedby="edsReasonHint"></textarea>
          <small id="edsReasonHint">Use 10 to 500 characters. Your reason will appear in the workflow history.</small></label>`}
        <div class="page-actions">
          <button type="button" class="button secondary" data-cancel>Cancel</button>
          <button type="submit" class="button ${issuing?"success":"danger"}">${action}</button>
        </div></form>`;
      const choice=dialog.querySelector('[name="include_auto"]');
      if(choice)choice.onchange=()=>{dialog.querySelector("[data-preview]").hidden=!choice.checked;};
      const reason=dialog.querySelector("textarea");
      const confirm=dialog.querySelector('[type="submit"]');
      if(reason){
        confirm.disabled=true;
        reason.oninput=()=>{confirm.disabled=reason.value.trim().replace(/\s+/g," ").length<10;};
      }
      let result=null;
      dialog.querySelector("[data-cancel]").onclick=()=>dialog.close();
      dialog.querySelector("form").onsubmit=event=>{
        event.preventDefault();
        if(confirm.disabled)return;
        result=reason?"Teacher correction: "+reason.value.trim():
          (republish?"Corrected report republished":options.bulk?"Bulk published from Report Cards workspace":"Direct publication by assigned Class Teacher")+
          (choice&&!choice.checked?" [omit automatic principal comment]":"");
        dialog.close();
      };
      dialog.onclose=()=>{dialog.remove();resolve(result);};
      document.body.append(dialog);
      dialog.showModal();
    });
  }

  function renderReportEditor(editor){
    const box=byId("reportWorkspace");if(!box)return;
    const report=editor?.report||{},student=editor?.student||{},subjects=Array.isArray(editor?.subjects)?editor.subjects:[],publication=(editor?.publications||[]).find(p=>!p.revoked_at);
    const sbaMode=window.EdusentiaShell?.state?.boot?.sba_entry_enabled===true;
    const sbaScopes=Array.isArray(window.EdusentiaShell?.state?.boot?.sba_entry_scopes)?
      window.EdusentiaShell.state.boot.sba_entry_scopes:[];
    const sbaSubjectMode=subject=>sbaMode&&sbaScopes.some(scope=>
      String(scope.term_id)===String(report.term_id)&&
      String(scope.class_id)===String(student.class_id)&&
      String(scope.subject_id)===String(subject.subject_id));
    const visibleSubjects=subjects.filter(s=>hasSavedMark(s)||(s.can_score&&!sbaSubjectMode(s)));
    const hasSbaSubjects=visibleSubjects.some(sbaSubjectMode);
    const classTeacher=currentRole()==="class_teacher";
    const teacherRecall=classTeacher&&report.status==="published";
    const correction=report.status==="returned"&&(editor.workflow||[]).some((entry,index)=>
      index===0&&entry.from_status==="published"&&entry.to_status==="returned"&&String(entry.comment||"").startsWith("Teacher correction: "));
    const showWorkbook=["class_teacher","subject_teacher"].includes(currentRole());
    // SBA report columns show canonical weighted contributions, not raw
    // marks. Only manually managed subjects use editable raw-score controls.
    // Never send displayed weighted values back as raw assessment entries.
    const renderReportComponent=(component,index,fromSba,canEditManual)=>{
      const label=String(component.code||component.name||"Component");
      const source=component.entered===false||!subjects[index].result_id?"":component.raw_score??"";
      const maximum=component.maximum_score??0;
      const weighted=component.weighted_score;
      const converted=weighted===null||weighted===undefined?
        (Number(maximum)>0?Math.round(Number(source)/Number(maximum)*Number(component.weight||0)*100)/100:0):
        Number(weighted);
      const shown=source===''?'':fromSba?converted:source;
      const cap=fromSba?component.weight:maximum;
      const description=fromSba?
        label+" weighted contribution: "+shown+" of "+cap+
        " (original "+source+" of "+maximum+" in SBA Scores Entry)":
        label+" raw mark out of "+maximum;
      return '<label class="chip'+(fromSba?' sba-weighted-component':'')+'">'+
        esc(label)+(fromSba?'<small class="sba-weighted-label">Weighted / '+esc(cap)+'</small>':'')+
        ' <input class="score-input" data-report-subject="'+index+'" data-component-id="'+esc(component.component_id)+
        '" aria-label="'+esc(description)+'" title="'+esc(description)+'" type="number" min="0" max="'+esc(cap)+
        '" step=".01" value="'+esc(shown)+'" '+(!fromSba&&canEditManual?' data-raw-report-score="true"':'disabled readonly')+'></label>';
    };
    const canTeacherComment=Boolean(editor?.can_edit_teacher_comment);
    const canPrincipalComment=Boolean(editor?.can_edit_principal_comment);
    const suggestions=suggestedReportComments(editor);
    const proposedTeacher=canTeacherComment&&!String(report.teacher_comment||"").trim()?suggestions.teacher:report.teacher_comment||"";
    const proposedPrincipal=canPrincipalComment&&!String(report.head_comment||"").trim()?suggestions.principal:report.head_comment||report.direct_principal_comment||"";
    const reportPhoto=student.photo_url?`<span class="staff-avatar-photo"><img id="reportStudentPhoto" alt="Student photograph"><span>${esc(reportStudentInitials(student))}</span></span>`:`<span class="avatar">${esc(reportStudentInitials(student))}</span>`;
    box.innerHTML=`<div class="panel-header"><div class="cell-main">${reportPhoto}<span class="cell-copy"><h3>${esc(student.full_name||"Student report")}</h3><p>${esc(student.admission_no||"")} • ${esc(student.class_name||"")} • ${esc(student.term_name||"")} • ${status(report.status||"draft")}${correction?" • Hidden from guardians during correction":""}</p></span></div><div class="page-actions">${report.id?'<button id="reportRefresh" class="button ghost small" type="button">Refresh</button><button id="reportPrintLatest" class="button outline small" type="button">Print / Save PDF</button>':""}${publication?'<button id="reportPdfDownload" class="button secondary small" type="button">Download official PDF</button>':""}${report.id&&report.status==="published"?'<button id="reportPdfUpload" class="button secondary small" type="button">Upload official PDF</button>':""}</div></div>
      <div class="panel-body"><form id="reportEditorForm" class="form-stack"><div class="form-grid">
        <label class="field"><span>Days school opened</span><input name="days_school_opened" type="number" min="0" readonly aria-readonly="true" value="${esc(report.days_school_opened??0)}"></label>
        <label class="field"><span>Days present</span><input name="days_present" type="number" min="0" readonly aria-readonly="true" value="${esc(report.days_present??0)}"></label><p class="muted form-grid full" style="grid-column:1/-1">Automatically calculated from saved class attendance for this student and term. Present and late count as days present; attendance cannot be edited through report cards.</p>
        ${remarkField("attitude",report,editor.can_edit_fields,classTeacher)}
        ${remarkField("conduct",report,editor.can_edit_fields,classTeacher)}
        <label class="field full"><span>Interest / talent</span><input name="interest" value="${esc(report.interest||"")}" ${editor.can_edit_fields?"":"disabled"}></label>
        <label class="field full"><span>Class teacher comment ${canTeacherComment&&suggestions.teacher?'<button id="reportSuggestTeacher" type="button" class="button ghost small">Use academic suggestion</button>':""}</span><textarea name="teacher_comment" ${canTeacherComment?"":"disabled"}>${esc(proposedTeacher)}</textarea></label>
        <label class="field full"><span>Principal comment ${canPrincipalComment&&suggestions.principal?'<button id="reportSuggestPrincipal" type="button" class="button ghost small">Use academic suggestion</button>':""}</span><textarea name="head_comment" ${canPrincipalComment?"":"disabled"}>${esc(proposedPrincipal)}</textarea></label><p class="muted" style="grid-column:1/-1">${canTeacherComment||canPrincipalComment?esc(suggestions.note):""}${canPrincipalComment?" Save the principal’s comment separately before approval.":""}</p>
      </div>
      <div class="section-title"><h4>Subject results</h4><span class="chip">${subjects.filter(hasSavedMark).length} recorded</span></div>
      ${hasSbaSubjects?'<div class="panel pad" style="margin:8px 0;background:#eff6ff;border-left:3px solid #2563a8"><strong>Marks managed in SBA Scores Entry</strong><p class="muted">These columns show weighted contributions, not the original raw marks. Open SBA Scores Entry to view or correct raw marks. Report comments and conduct fields can still be saved without rewriting scores.</p></div>':""}
      <div class="table-wrap eds-report-subjects-list" role="list" aria-label="Subject assessment results">
        ${visibleSubjects.length?"":'<p class="muted">No recorded subject marks yet.</p>'}
          ${subjects.map((s,i)=>!visibleSubjects.includes(s)?"":`<article class="eds-report-subject-card${sbaSubjectMode(s)?" eds-report-subject-card--sba":""}" role="listitem" aria-label="${esc(s.subject_name||"Subject")} assessment results">
          <header class="eds-report-subject-heading"><div class="eds-report-subject-name">
            <h5>${esc(s.subject_name||"Subject")}</h5><small>${esc(s.subject_code||"")}</small>
          </div><span class="eds-report-subject-kind">${sbaSubjectMode(s)?"SBA weighted marks":"Report assessment"}</span></header>
          <div class="eds-report-subject-body">
            <div class="eds-report-component-grid" role="group" aria-label="${esc(s.subject_name||"Subject")} assessment components">
              ${(s.components||[]).length?(s.components||[]).map(c=>renderReportComponent(c,i,sbaSubjectMode(s),s.can_score)).join(""):'<p class="muted">No assessment components configured for this subject.</p>'}
              ${showWorkbook&&sbaSubjectMode(s)?sbaWorkbookReference(s):""}
            </div>
            <div class="eds-report-subject-summary" aria-label="Final subject results">
              <div class="eds-report-subject-summary-item"><span>Total</span><strong>${esc(hasSavedMark(s)?s.total_score??"—":"—")}</strong></div>
              <div class="eds-report-subject-summary-item"><span>Grade</span><strong data-edu-result="${esc(hasSavedMark(s)?s.remark||'':'Missing')}">${esc(hasSavedMark(s)?s.grade||"—":"—")}</strong></div>
              <label class="eds-report-subject-summary-item eds-report-subject-initials"><span>Teacher initials</span>
                <input class="score-input" data-report-initials="${i}" aria-label="${esc(s.subject_name||"Subject")} teacher initials" value="${esc(s.teacher_initials||"")}" ${s.can_score&&!sbaSubjectMode(s)?"":"disabled"}>
              </label>
            </div>
          </div>
        </article>`).join("")}
      </div>
      <div class="page-actions">${editor.can_edit?'<button id="reportSaveAdvanced" class="button primary" type="submit">Save report</button>':""}${canPrincipalComment?'<button id="reportSavePrincipalComment" class="button primary" type="button">Save principal comment</button>':""}${(editor.allowed_transitions||[]).map(t=>{const direct=t==="published"&&["draft","returned"].includes(String(report.status||""));const label=teacherRecall&&t==="returned"?"Undo Publication & Correct Report":correction&&direct?"Republish Report":t==="submitted"?"Submit for Principal approval":direct?"Publish directly (no approval)":t==="published"?"Publish approved report":String(t).replaceAll("_"," ");return `<button class="button ${teacherRecall&&t==="returned"?"danger":direct?"success":"secondary"} report-transition" type="button" data-transition="${esc(t)}">${esc(label)}</button>`;}).join("")}${report.id&&!report.published_at&&!editor.publications?.length&&["draft","returned"].includes(report.status||"")?'<button id="reportDeleteDraft" class="button danger" type="button">Delete draft</button>':""}</div><p id="reportEditorMessage" class="form-message hidden" role="alert"></p></form></div>
      ${report.id?`<section class="panel pad"><h4>Workflow history</h4><div class="timeline">${(editor.workflow||[]).slice(0,10).map(w=>`<div class="timeline-item"><span class="timeline-dot"></span><div class="timeline-copy"><strong>${esc(w.to_status||w.action||"Update")}</strong><small>${formatDateTime(w.created_at)}${w.comment?` • ${esc(w.comment)}`:""}</small></div></div>`).join("")||'<p class="muted">No workflow events.</p>'}</div></section>`:""}`;
    window.EdusentiaReportWorkspaceMenu?.enhance?.(box,editor);
    if(correction&&classTeacher){
      const note=document.createElement("p");
      note.className="eds-correction-note";
      note.textContent=(editor.allowed_transitions||[]).includes("published")?
        "Review the saved changes, then choose Republish Report.":
        "Save corrections here or in SBA Scores Entry. Refresh after SBA changes. Republication requires a saved revision and an open publication window.";
      box.querySelector('[data-report-pane="comments"]')?.prepend(note);
    }
    const collect=()=>{
      const v=formValues(byId("reportEditorForm"));
      const scored=subjects.filter(s=>s.can_score&&!sbaSubjectMode(s)).flatMap(s=>{
        const i=subjects.indexOf(s);
        const components=(s.components||[]).flatMap(c=>{
          const field=byId("reportWorkspace").querySelector(`[data-report-subject="${i}"][data-component-id="${c.component_id}"]`);
          if(!field||field.value.trim()===""){
            if(c.entered===true)throw Error("Enter a score for "+s.subject_name+" or refresh to keep the saved mark.");
            return [];
          }
          return [{component_id:c.component_id,raw_score:Number(field.value)}];
        });
        return components.length?[{subject_id:s.subject_id,scheme_id:s.scheme_id,teacher_initials:byId("reportWorkspace").querySelector(`[data-report-initials="${i}"]`)?.value?.trim()||"",components}]:[];
      });
      return {report_id:report.id||null,enrollment_id:report.enrollment_id,term_id:report.term_id,fields:editor.can_edit_fields?{attitude:v.attitude||"",conduct:v.conduct||"",interest:v.interest||"",teacher_comment:canTeacherComment?v.teacher_comment||"":report.teacher_comment||"",promoted_to_class_id:report.promoted_to_class_id||null}:{},subjects:scored,reason:"Report assessment updated from Neon testing workspace"};
    };
    byId("reportEditorForm").onsubmit=async e=>{e.preventDefault();const button=byId("reportSaveAdvanced");if(button)button.disabled=true;try{const saved=await certified("save_report_card",{payload:collect(),expected_version:Number(report.version||0)});renderReportEditor(saved);}catch(error){showMessage("reportEditorMessage",friendly(error));}finally{if(button)button.disabled=false;}};
    bindRemarkFields(byId("reportEditorForm"));
    const fields=byId("reportEditorForm").elements;
    bindCommentSuggestion(byId("reportSuggestTeacher"),fields.teacher_comment,suggestions.band?.teacher,suggestions.teacher);
    bindCommentSuggestion(byId("reportSuggestPrincipal"),fields.head_comment,suggestions.band?.principal,suggestions.principal);
    byId("reportSavePrincipalComment")?.addEventListener("click",async()=>{
      const button=byId("reportSavePrincipalComment");button.disabled=true;
      try{
        const updated=await certified("save_report_comments",{target_report_id:report.id,head_comment_text:byId("reportEditorForm").elements.head_comment.value,expected_version:Number(report.version||0)});
        renderReportEditor(updated);
      }catch(error){showMessage("reportEditorMessage",friendly(error));}finally{if(button.isConnected)button.disabled=false;}
    });
    box.querySelectorAll(".report-transition").forEach(button=>button.onclick=async()=>{
      button.disabled=true;
      try{
        const next=button.dataset.transition,direct=next==="published"&&["draft","returned"].includes(String(report.status||""));
        if(next==="approved"&&canPrincipalComment&&byId("reportEditorForm").elements.head_comment.value!==String(report.head_comment||""))throw new Error("Save the Principal comment before approving the report.");
        const undo=teacherRecall&&next==="returned",reissue=correction&&direct;
        let confirmation;
        if(undo||direct){
          if(box.closest("dialog")?.dataset.dirty==="true"){
            showMessage("reportEditorMessage","Save your changes before continuing.");
            return;
          }
          confirmation=await confirmReportCorrection(student,reissue,{
            direct,authored:Boolean(String(report.head_comment||"").trim()),
            preview:suggestions.band?.principal?.[0],
            impact:"Publish this saved report without Principal approval? Complete marks and a saved Class Teacher comment are required."
          });
          if(!confirmation||!button.isConnected)return;
        }else if(next==="published"){
          const question="Publish this Principal-approved report?";
          if(!await window.EdusentiaConfirm(question))return;
        }
        const commentText=direct?"Direct publication by assigned Class Teacher":next==="submitted"?"Submitted for Principal approval":next==="published"?"Published after Principal approval":"Report workflow transition";
        const updated=await certified("transition_report_status",{target_report_id:report.id,target_status:next,comment_text:confirmation||commentText,expected_version:Number(report.version||0)});
        renderReportEditor(updated);
        if(undo||reissue){
          if(undo)window.EdusentiaReportWorkspaceMenu?.activeTab?.(box.closest("dialog"),"comments");
          window.EdusentiaNotify?.(undo?"Publication undone":"Report republished",
            undo?"Save the correction here or in SBA Scores Entry. Refresh after an SBA change, then republish.":"The corrected version is now available to linked guardians.","success");
        }
        await loadReportList();
      }catch(error){showMessage("reportEditorMessage",friendly(error));}
      finally{button.disabled=false;}
    });
    hydrateReportStudentPhoto(student);
    byId("reportRefresh")?.addEventListener("click",()=>openReportEditor(report.id,null,null));
    byId("reportPrintLatest")?.addEventListener("click",()=>openPrintableReport(editor));
    byId("reportDeleteDraft")?.addEventListener("click",async()=>{if(!await window.EdusentiaConfirm("Permanently delete this never-approved draft report?"))return;try{await certified("delete_report_card_permanently",{target_report_id:report.id,reason_text:"Draft report deleted from Neon testing workspace"});window.EdusentiaReportWorkspaceMenu?.requestClose?.(box.closest("dialog"),true);await loadReportList();}catch(error){showMessage("reportEditorMessage",friendly(error));}});
    byId("reportPdfDownload")?.addEventListener("click",async()=>{try{downloadBlob(`${safeName(report.report_number||"report")}.pdf`,await api().downloadReportPdf(report.id));}catch(error){showMessage("reportEditorMessage",friendly(error));}});
    byId("reportPdfUpload")?.addEventListener("click",()=>openReportPdfUpload(report,editor));
  }
  function openReportPdfUpload(report,editor){
    openModal("Upload official report PDF",report.report_number||"Published report",`<form id="reportPdfForm" class="form-stack"><label class="field"><span>PDF file</span><input id="reportPdfFile" type="file" accept="application/pdf" required></label><p id="reportPdfMessage" class="form-message hidden" role="alert"></p></form>`,
      '<button id="reportPdfCancel" class="button ghost" type="button">Cancel</button><button id="reportPdfSave" class="button primary" type="submit" form="reportPdfForm">Upload and register</button>');
    byId("reportPdfCancel").onclick=closeModal;
    byId("reportPdfForm").onsubmit=async e=>{e.preventDefault();const file=byId("reportPdfFile").files?.[0],button=byId("reportPdfSave");if(!file)return;button.disabled=true;let objectKey="";try{const uploaded=await api().uploadReportPdf(report.id,file);objectKey=uploaded.objectKey;await certified("register_report_pdf",{target_report_id:report.id,target_storage_path:objectKey,target_checksum:await sha256(file),target_page_count:1});closeModal();await openReportEditor(report.id,null,null);}catch(error){if(objectKey)await api().deleteReportPdfObject(report.id,objectKey).catch(()=>{});showMessage("reportPdfMessage",friendly(error));}finally{button.disabled=false;}};
  }

  registerView({id:"reports",label:"Report Cards",icon:"▤",subtitle:"Assessment, approval, and publication",hideFor:["parent_guardian"],feature:"report_cards",render:renderReports});
})();
