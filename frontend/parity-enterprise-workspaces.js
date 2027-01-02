(() => {
  "use strict";
  const P=window.EdusentiaParity;
  if(!P)return;
  const {registerView,api,certified,certifiedAllRows,role,esc,status,formatDate,formatDateTime,formatAmount,loading,empty,pageError,byId,academicConfig,openModal,closeModal,formValues,showMessage,friendly,downloadBlob,sha256}=P;
  function personalMfaRole(){
    return ["principal","class_teacher","subject_teacher","teacher"].includes(role());
  }
  async function openPersonalMfa(){
    if(!personalMfaRole()||byId("staffMfaDialog"))return;
    const state=window.EdusentiaShell.state;
    if(byId("sidebar")?.classList.contains("open"))byId("menuButton")?.click();
    const dialog=document.createElement("dialog");
    dialog.id="staffMfaDialog";
    dialog.className="eds-correction-dialog";
    dialog.setAttribute("aria-labelledby","staffSecurityTitle");
    dialog.innerHTML=`<form class="form-stack">
      <h3 id="staffSecurityTitle">Sign-in security</h3>
      <p role="status">Checking your sign-in settings…</p>
      <label class="field hidden"><span>Current password</span>
        <input name="current" type="password" autocomplete="current-password" maxlength="128" required></label>
      <p role="alert" class="form-message hidden"></p>
      <div class="page-actions"><button class="button ghost" type="button">Cancel</button>
        <button class="button primary hidden" type="submit" disabled></button></div>
    </form>`;
    const form=dialog.querySelector("form"),password=form.elements.current;
    const cancel=form.querySelector('[type="button"]'),save=form.querySelector('[type="submit"]');
    const status=form.querySelector('[role="status"]'),message=form.querySelector('[role="alert"]');
    const path="/api/security/personal-mfa",session=state.session;
    let busy=false;
    cancel.onclick=()=>dialog.close();
    dialog.oncancel=e=>{if(busy)e.preventDefault();};
    dialog.onclose=()=>{form.reset();dialog.remove();};
    document.body.append(dialog);
    dialog.showModal();
    form.onsubmit=e=>e.preventDefault();
    try{
      const data=await api().request(path,{cache:"no-store"});
      if(!dialog.open||state.session!==session)return;
      if(typeof data?.enabled!=="boolean")throw Error("Unavailable");
      const enabled=!data.enabled;
      status.textContent=enabled?
        "Two-step sign-in is off. You can keep using your password alone. Turning it on signs you out of all devices. Have your authenticator ready for your next sign-in.":
        "Two-step sign-in is on. Turning it off disconnects your authenticator, cancels recovery codes and signs you out of all devices. You can then sign in with your password.";
      password.closest("label").classList.remove("hidden");
      save.textContent=enabled?"Turn on and sign out":"Turn off and sign out";
      save.classList.remove("hidden");
      save.disabled=false;
      form.onsubmit=async e=>{
        e.preventDefault();
        if(busy||!dialog.open||!personalMfaRole()||session!==state.session)return;
        busy=save.disabled=cancel.disabled=true;
        message.classList.add("hidden");
        try{
          const result=await api().request(path,{method:"POST",body:{enabled,current:password.value}});
          if(result?.ok!==true)throw Error("Unable to confirm the change.");
          form.reset();
          const target=new URL(location.pathname,location.origin);
          const code=session?.membership?.tenantCode||state.boot?.tenant?.code;
          if(code)target.searchParams.set("school",code);
          location.replace(target.toString());
        }catch(error){
          password.value="";
          message.textContent=friendly(error);
          message.classList.remove("hidden");
          busy=save.disabled=cancel.disabled=false;
          password.focus();
        }
      };
    }catch{
      status.textContent="Your sign-in settings could not be loaded. Close this window and try again.";
    }
  }
  function mountStaffMfa(){
    const nav=byId("mainNav"),state=window.EdusentiaShell?.state;
    const avatar=byId("userAvatar");
    const principal=role()==="principal"&&state?.session&&state.access?.mode!=="restricted";
    const profile=avatar?.closest("button#staffSignInSecurity");
    if(profile&&!principal)profile.replaceWith(avatar);
    if(principal){
      if(!avatar||profile||!nav?.querySelector("[data-view]"))return;
      const entry=document.createElement("button");
      entry.type="button";entry.id="staffSignInSecurity";
      entry.title="Sign-in security";
      entry.setAttribute("aria-label",entry.title);
      entry.setAttribute("aria-haspopup","dialog");
      entry.onclick=openPersonalMfa;
      avatar.replaceWith(entry);entry.append(avatar);
      return;
    }
    if(!nav||!state?.session||state.access?.mode==="restricted"||!personalMfaRole()||byId("staffSignInSecurity")||!nav.querySelector("[data-view]"))return;
    const security=document.createElement("button");
    security.className="nav-item";
    security.type="button";
    security.id="staffSignInSecurity";
    // This action opens a native dialog. Keep the active workspace and
    // bypass the external-page loader and route replay.
    security.dataset.view="personal_security";
    security.setAttribute("aria-haspopup","dialog");
    security.innerHTML='<span class="nav-icon" aria-hidden="true">◎</span><span class="nav-label">Sign-in security</span>';
    security.onclick=openPersonalMfa;
    nav.append(security);
  }
  const staffNav=byId("mainNav");
  if(staffNav){
    new MutationObserver(mountStaffMfa).observe(staffNav,{childList:true});
    mountStaffMfa();
  }
  const enrollmentHelp=byId("mfaHelp");
  if(enrollmentHelp)new MutationObserver(()=>{
    if(enrollmentHelp.textContent.startsWith("Your administrator account requires MFA."))
      enrollmentHelp.textContent=enrollmentHelp.textContent.replace("Your administrator account requires MFA.","Set up two-step sign-in for your account.");
  }).observe(enrollmentHelp,{childList:true});
  // End personal MFA controls

  const local={attendance:{},history:{},insights:{},prospectus:{},delegations:{},certificates:{},idCards:{},users:{},compliance:{},backup:{},license:{}};
  const arr=value=>Array.isArray(value)?value:[];
  const obj=value=>value&&typeof value==="object"&&!Array.isArray(value)?value:{};
  const title=value=>String(value||"").replaceAll("_"," ").replace(/\b\w/g,m=>m.toUpperCase());
  const text=value=>value==null||value===""?"—":String(value);
  const simple=value=>value==null||["string","number","boolean"].includes(typeof value);
  const firstArray=data=>{
    if(Array.isArray(data))return data;
    for(const value of Object.values(obj(data)))if(Array.isArray(value))return value;
    return [];
  };
  function sectionHead(name,subtitle,actions=""){
    return '<div class="page-head"><div><h3>'+esc(name)+'</h3><p>'+esc(subtitle)+'</p></div><div class="page-actions">'+actions+'</div></div>';
  }
  function metrics(data){
    const entries=Object.entries(obj(data)).filter(([,v])=>simple(v)).slice(0,8);
    if(!entries.length)return "";
    const metricTone=key=>{
      const k=String(key||"").toLowerCase();
      if(/students?|children|learners?|classes/.test(k))return "blue";
      if(/teachers?|staff|attendance|published|completed/.test(k))return "green";
      if(/principals?|users?|subjects?|average|governance/.test(k))return "purple";
      if(/reports?|review|pending|draft|returned|alerts?/.test(k))return "gold";
      return "blue";
    };
    return '<section class="stat-grid">'+entries.map(([k,v])=>'<article class="stat-card"><span class="stat-icon '+metricTone(k)+'" aria-hidden="true">•</span><div><span>'+esc(title(k))+'</span><strong>'+esc(text(v))+'</strong></div></article>').join("")+'</section>';
  }
  function recordTable(rows,preferred=[]){
    rows=arr(rows);
    if(!rows.length)return empty("No records are available for the current filters.");
    const sample=obj(rows[0]);
    const keys=[...preferred.filter(k=>Object.prototype.hasOwnProperty.call(sample,k)),...Object.keys(sample).filter(k=>simple(sample[k])&&!preferred.includes(k))].slice(0,8);
    if(!keys.length)return '<section class="panel pad"><pre class="json-preview">'+esc(JSON.stringify(rows,null,2))+'</pre></section>';
    return '<section class="panel"><div class="table-wrap"><table><thead><tr>'+keys.map(k=>'<th>'+esc(title(k))+'</th>').join("")+'</tr></thead><tbody>'+
      rows.map(row=>'<tr>'+keys.map(k=>'<td>'+(
        /status/i.test(k)?status(row[k]):/(_at|_date|date_|expires_on|issued_on)$/i.test(k)?formatDate(row[k]):esc(text(row[k]))
      )+'</td>').join("")+'</tr>').join("")+'</tbody></table></div></section>';
  }
  function objectPanels(data){
    data=obj(data);
    const blocks=[];
    const scalar=Object.fromEntries(Object.entries(data).filter(([,v])=>simple(v)));
    if(Object.keys(scalar).length)blocks.push(metrics(scalar));
    for(const [key,value] of Object.entries(data)){
      if(Array.isArray(value))blocks.push('<div class="section-title"><h4>'+esc(title(key))+'</h4></div>'+recordTable(value));
      else if(value&&typeof value==="object"&&!Array.isArray(value)){
        const entries=Object.entries(value).filter(([,v])=>simple(v)).slice(0,16);
        if(entries.length)blocks.push('<section class="panel pad"><div class="section-title"><h4>'+esc(title(key))+'</h4></div><div class="detail-grid">'+entries.map(([k,v])=>'<div><span>'+esc(title(k))+'</span><strong>'+esc(text(v))+'</strong></div>').join("")+'</div></section>');
      }
    }
    return blocks.join("")||empty("No data is available yet.");
  }
  async function config(){
    const c=await academicConfig();
    return {years:arr(c?.academic_years),terms:arr(c?.terms),classes:arr(c?.classes),subjects:arr(c?.subjects)};
  }
  function options(rows,selected,label="name"){
    return '<option value="">Select</option>'+rows.map(r=>'<option value="'+esc(r.id||"")+'" '+(String(r.id||"")===String(selected||"")?"selected":"")+'>'+esc(r[label]||r.name||r.code||r.id)+'</option>').join("");
  }
  function addMonthsToDate(value,months){
    const d=new Date(String(value||"")+"T12:00:00Z");if(Number.isNaN(d.valueOf()))return "";
    d.setUTCMonth(d.getUTCMonth()+Math.max(1,Number(months||1)));
    return d.toISOString().slice(0,10);
  }
  const ROLE_LABELS={system_admin:"System Administrator",principal:"Principal (Headmaster/Headmistress)",class_teacher:"Class Teacher",subject_teacher:"Subject Teacher",parent_guardian:"Parent or Guardian",accountant:"Accounts Office Staff",student:"Student"};
  function notify(titleText,body="",kind="success"){const stack=byId("toastStack");if(!stack){if(kind==="error")alert(titleText+(body?": "+body:""));return;}const node=document.createElement("div");node.className="toast "+kind;node.innerHTML="<strong>"+esc(titleText)+"</strong>"+(body?"<span>"+esc(body)+"</span>":"");stack.appendChild(node);setTimeout(()=>node.remove(),4500);}
  function generatedPassword(length=14){const sets=["ABCDEFGHJKLMNPQRSTUVWXYZ","abcdefghijkmnopqrstuvwxyz","23456789","!@#$%&*"],values=new Uint32Array(length);crypto.getRandomValues(values);const chars=sets.map((set,i)=>set[values[i]%set.length]),all=sets.join("");for(let i=chars.length;i<length;i++)chars.push(all[values[i]%all.length]);for(let i=chars.length-1;i>0;i--){const j=values[i]%(i+1);[chars[i],chars[j]]=[chars[j],chars[i]];}return chars.join("");}
  function capacityPercent(used,limit){const l=Number(limit),u=Number(used||0);return Number.isFinite(l)&&l>0?Math.min(100,Math.max(0,u/l*100)):0;}

  const SCHOOL_LOGO_MAX_BYTES=5*1024*1024,SCHOOL_LOGO_OUTPUT_SIZE=1024,SCHOOL_LOGO_ALLOWED_TYPES=Object.freeze(["image/png","image/jpeg","image/webp"]);
  function loadImage(url){return new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=()=>reject(new Error("Image could not be decoded"));image.src=url;});}
  function drawImageContain(ctx,image,x,y,width,height){const scale=Math.min(width/image.width,height/image.height),drawWidth=image.width*scale,drawHeight=image.height*scale;ctx.drawImage(image,x+(width-drawWidth)/2,y+(height-drawHeight)/2,drawWidth,drawHeight);}
  async function normaliseOfficialSchoolLogo(file){
    if(!file)throw new Error("Select a school logo first.");
    if(!SCHOOL_LOGO_ALLOWED_TYPES.includes(String(file.type||"").toLowerCase()))throw new Error("School logo must be a PNG, JPEG, or WebP image.");
    if(Number(file.size||0)<=0||file.size>SCHOOL_LOGO_MAX_BYTES)throw new Error("School logo must be 5 MB or smaller.");
    const objectUrl=URL.createObjectURL(file);let image;
    try{image=await loadImage(objectUrl);}finally{URL.revokeObjectURL(objectUrl);}
    if(!image?.width||!image?.height)throw new Error("The selected school logo could not be decoded.");
    if(image.width<512||image.height<512)throw new Error("For clear report printing, upload a logo of at least 512 × 512 pixels.");
    const canvas=document.createElement("canvas");canvas.width=SCHOOL_LOGO_OUTPUT_SIZE;canvas.height=SCHOOL_LOGO_OUTPUT_SIZE;
    const ctx=canvas.getContext("2d");if(!ctx)throw new Error("The browser could not prepare the school logo.");
    ctx.clearRect(0,0,canvas.width,canvas.height);ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality="high";drawImageContain(ctx,image,24,24,canvas.width-48,canvas.height-48);
    const blob=await new Promise((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(new Error("The school logo could not be encoded.")),"image/png"));
    canvas.width=1;canvas.height=1;
    if(blob.size>SCHOOL_LOGO_MAX_BYTES)throw new Error("The normalized school logo exceeds 5 MB. Use a simpler PNG, JPEG, or WebP source image.");
    return blob;
  }
  function clearLogoPreviewUrl(){if(local.schoolLogoPreviewUrl){URL.revokeObjectURL(local.schoolLogoPreviewUrl);local.schoolLogoPreviewUrl="";}}
  async function logoPreviewSource(reference){
    const raw=String(reference||"").trim();
    if(!raw||raw==="assets/school-logo.png")return window.EdusentiaShell?.packageSchoolLogo?.()||"assets/school-logo.png";
    if(!raw.startsWith("tenants/"))return raw;
    try{const blob=await api().downloadFile(raw);clearLogoPreviewUrl();local.schoolLogoPreviewUrl=URL.createObjectURL(blob);return local.schoolLogoPreviewUrl;}
    catch{return window.EdusentiaShell?.packageSchoolLogo?.()||"assets/school-logo.png";}
  }
  async function setSchoolLogoPreview(reference){
    const preview=byId("schoolLogoSettingsPreview");if(!preview)return;
    preview.src=await logoPreviewSource(reference);
  }
  async function previewSchoolLogoSelection(){
    const file=byId("schoolLogoFile")?.files?.[0],preview=byId("schoolLogoSettingsPreview");if(!file||!preview)return;
    try{const blob=await normaliseOfficialSchoolLogo(file);clearLogoPreviewUrl();local.schoolLogoPreviewUrl=URL.createObjectURL(blob);preview.src=local.schoolLogoPreviewUrl;}
    catch(error){byId("schoolLogoFile").value="";notify("Logo not accepted",friendly(error),"error");}
  }
  async function refreshPublishedReportPdfsForOfficialLogo(){
    const button=byId("schoolLogoRefreshReports");if(button)button.disabled=true;
    try{
      const data=await certified("list_report_cards_v6",{target_term_id:null,target_class_id:null,target_status:"published",search_text:"",archive_filter:"active",page_number:1,page_size:100});
      const rows=arr(data?.rows).filter(row=>row?.id&&row.status==="published"&&!row.archived);
      if(!rows.length){notify("No published PDFs to refresh","There are no active published report cards in this school.","success");return;}
      const ok=await window.EdusentiaConfirm(rows.length+" published report card"+(rows.length===1?"":"s")+" require regeneration with the current official school logo. Open Report Cards to regenerate and register each official PDF without changing academic records?",{title:"Refresh published report PDFs",confirmLabel:"Open Report Cards",kind:"primary"});
      if(ok)window.EdusentiaShell?.navigate?.("reports");
    }catch(error){notify("Published PDFs not refreshed",friendly(error),"error");}
    finally{if(button)button.disabled=false;}
  }

  async function renderAttendance(){
    byId("content").innerHTML=sectionHead("Attendance","Class daily register and term attendance records")+loading("Loading attendance controls");
    try{
      const c=await config(),termId=local.attendance.termId||c.terms[0]?.id||"",classId=local.attendance.classId||c.classes[0]?.id||"",date=local.attendance.date||new Date().toISOString().slice(0,10);
      local.attendance={termId,classId,date};
      const data=termId&&classId?await certified("get_class_attendance_register",{target_term_id:termId,target_class_id:classId,target_date:date}):null;
      const rows=arr(data?.rows||data?.students||data?.entries||firstArray(data));
      byId("content").innerHTML=sectionHead("Attendance","Class daily register and term attendance records")+
        '<section class="panel pad"><div class="form-grid three"><label class="field"><span>Term</span><select id="attendanceTerm">'+options(c.terms,termId)+'</select></label><label class="field"><span>Class</span><select id="attendanceClass">'+options(c.classes,classId)+'</select></label><label class="field"><span>Date</span><input id="attendanceDate" type="date" value="'+esc(date)+'"></label></div></section>'+
        metrics(data?.summary||{})+recordTable(rows,["full_name","admission_no","attendance_status","status"]);
      for(const id of ["attendanceTerm","attendanceClass","attendanceDate"])byId(id)?.addEventListener("change",()=>{local.attendance.termId=byId("attendanceTerm").value;local.attendance.classId=byId("attendanceClass").value;local.attendance.date=byId("attendanceDate").value;renderAttendance();});
    }catch(e){byId("content").innerHTML=sectionHead("Attendance","Class daily register and term attendance records")+pageError(e);}
  }

  function enterpriseTranscriptCsv(transcript={}){
    const student=obj(transcript.student),records=window.EdusentiaOfficialTranscriptPdf?.published(transcript)??arr(transcript.academic_records),cell=v=>'"'+String(v??"").replaceAll('"','""')+'"',lines=["student,admission_number,academic_year,term,class,report_number,subject,score,grade,remark"];
    for(const record of records){
      const subjects=arr(record.subjects);
      if(!subjects.length)lines.push([student.full_name,student.admission_no,record.academic_year_name,record.term_name,record.class_name,record.report_number,"","","",""].map(cell).join(","));
      for(const subject of subjects)lines.push([student.full_name,student.admission_no,record.academic_year_name,record.term_name,record.class_name,record.report_number,subject.subject_name,subject.total_score,subject.grade,subject.remark].map(cell).join(","));
    }
    return lines.join("\n");
  }
  function transcriptAssets(){
    return {
      readPrivateImage:async path=>{
          const blob=await api().downloadFile(path);
          if(blob.type&&!/^image\/(png|jpeg|webp)$/i.test(blob.type))
            throw new Error("The Principal signature must be a PNG, JPEG, or WebP image.");
          return idCardBlobImage(blob);
        },
        loadSchoolLogo:window.EdusentiaOfficialTranscriptPdf.loadSchoolLogo,
        verificationUrl:officialDocumentVerificationUrl,
        qrCanvas:idCardQrCanvas
      };
  }
  // The official download is derived solely from an immutable valid issuance.
  // This does not overwrite the separate, clearly labelled unofficial preview.
  async function downloadOfficialIssuedTranscript(issuance,button){
    if(!issuance||issuance.status!=="valid"||!issuance.snapshot){
      notify("Official transcript unavailable","Select the current valid issued transcript.","warning");
      return;
    }
    if(!window.EdusentiaOfficialTranscriptPdf){
      notify("Official transcript unavailable","PDF renderer is missing. Refresh the application.","error");
      return;
    }
    if(button?.disabled)return;
    if(button)button.disabled=true;
    try{
      const verification=obj(await certified("verify_transcript",{token:issuance.verification_token}));
      if(!issuance.snapshot_checksum||verification.snapshot_checksum!==issuance.snapshot_checksum||verification.valid!==true||verification.status!=="valid"||String(verification.transcript_number||"")!==String(issuance.transcript_number))
        throw new Error("This transcript no longer verifies as the current authentic issuance. Refresh the academic history before downloading.");
      const deps=transcriptAssets();
      const pdf=await window.EdusentiaOfficialTranscriptPdf.render(issuance,deps);
      const file=idCardFilename(issuance.transcript_number,"transcript")+"_"+idCardFilename(issuance.snapshot?.student?.full_name,"student")+"_Official_Transcript.pdf";
      await downloadBlob(file,pdf);
      notify("Official transcript PDF downloaded","Frozen academic records, Principal signature, and official verification QR are included.","success");
    }catch(error){
      notify("Official transcript PDF unavailable",friendly(error),"error");
    }finally{if(button)button.disabled=false;}
  }

  async function renderGhanaCassEvidencePanel(studentId){
    const root=byId("ghanaCassEvidenceResults");
    if(!root||!studentId||String(local.history.studentId)!==String(studentId))return;
    root.textContent="Loading restricted school CASS evidence…";
    try{
      const result=await api().ghanaCassEvidence(studentId,2027);
      if(!byId("ghanaCassEvidenceResults")||String(local.history.studentId)!==String(studentId))return;
      const data=obj(result?.result),rows=arr(data.records);
      const isAdmin=role()==="system_admin";
      const canEdit=row=>isAdmin&&["draft","returned"].includes(row.review_state);
      const canSubmit=row=>isAdmin&&["draft","returned"].includes(row.review_state);
      const canReview=row=>role()==="principal"&&row.review_state==="submitted"&&row.evidence_status==="present"&&Boolean(row.reference_label);
      const canReturn=row=>role()==="principal"&&["submitted","school_reviewed"].includes(row.review_state);
      // Counts describe only evidence entered into the school ledger. They
      // must never be interpreted as a full WAEC CASS completeness assessment.
      const formRows=[1,2,3].map(form=>{
        const selected=rows.filter(row=>Number(row.form_level)===form);
        const reviewed=selected.filter(row=>row.review_state==="school_reviewed"&&row.evidence_status==="present").length;
        const submitted=selected.filter(row=>row.review_state==="submitted").length;
        return '<tr><td>Form '+form+'</td><td>'+selected.length+'</td><td>'+submitted+
          '</td><td>'+reviewed+'</td></tr>';
      }).join("");
      const transferCount=rows.filter(row=>["previous_school_cass","transfer_authorisation"].includes(row.evidence_kind)).length;
      const portalClaimCount=rows.filter(row=>row.evidence_kind==="portal_claim").length;
      const schoolSummary='<section class="panel pad" id="ghanaCassSchoolSummary" style="margin-top:12px">'+
        '<h5>2027 school evidence recorded by form</h5>'+
        '<p class="muted">These are counts of entered school records, not evidence that all required subjects or periods are complete. Zero means no entry is shown here, not that assessment records do not exist.</p>'+
        '<div class="table-wrap"><table><thead><tr><th>SHS form</th><th>Entered</th><th>Submitted</th><th>School-reviewed and present</th></tr></thead><tbody>'+
        formRows+'</tbody></table></div>'+
        '<p class="muted">Transfer and previous-school references entered: '+transferCount+
        '. School-entered portal claims: '+portalClaimCount+
        '. Neither is independently verified with WAEC.</p></section>';
      const tr=rows.length?rows.map(row=>{
        const buttons=(canEdit(row)?'<button type="button" class="button ghost small" data-cass-edit="'+esc(row.id)+'">Edit</button>':'')+
          (canSubmit(row)?'<button type="button" class="button secondary small" data-cass-submit="'+esc(row.id)+'">Submit for review</button>':'')+
          (canReview(row)?'<button type="button" class="button primary small" data-cass-review="'+esc(row.id)+'">School review</button>':'')+
          (canReturn(row)?'<button type="button" class="button ghost small" data-cass-return="'+esc(row.id)+'">Return for correction</button>':'');
        return '<tr><td>'+esc(row.form_level)+'</td><td>'+esc(row.period_code)+'</td>'+
          '<td>'+esc(row.subject_code)+'</td><td>'+esc(row.evidence_kind)+'</td>'+
          '<td>'+esc(row.evidence_status)+'</td><td>'+esc(row.review_state)+'</td>'+
          '<td>'+esc(row.reference_label||"Not entered")+'</td>'+
          '<td>'+esc(row.event_count||0)+'</td><td><div class="table-actions">'+buttons+'</div></td></tr>';
      }).join(""):'<tr><td colspan="9">No school CASS evidence has been entered for this student and cohort.</td></tr>';
      const options=(items,defaultValue)=>items.map(item=>'<option value="'+esc(item)+'"'+(item===defaultValue?' selected':'')+'>'+esc(item.replaceAll("_"," "))+'</option>').join("");
      const form=isAdmin?
        '<section class="panel pad" style="margin-top:12px" id="ghanaCassEditor">'+
        '<h5 id="ghanaCassFormTitle">Add local school evidence</h5>'+
        '<p class="muted">Do not enter marks, health details, passwords, WAEC portal credentials or another learner’s information. Reference labels are school-entered, not independently authenticated.</p>'+
        '<div class="form-grid">'+
        '<label class="field"><span>SHS form</span><select id="ghanaCassFormLevel"><option value="1">Form 1</option><option value="2">Form 2</option><option value="3">Form 3</option></select></label>'+
        '<label class="field"><span>School period code</span><input maxlength="32" id="ghanaCassPeriodCode" placeholder="F1S1"></label>'+
        '<label class="field"><span>Subject code (ALL for transfer authorisation)</span><input maxlength="40" id="ghanaCassSubjectCode" placeholder="ENGLISH"></label>'+
        '<label class="field"><span>Evidence type</span><select id="ghanaCassKind">'+options(["local_assessment","previous_school_cass","transfer_authorisation","portal_claim"],"local_assessment")+'</select></label>'+
        '<label class="field"><span>Evidence condition</span><select id="ghanaCassStatus">'+options(["present","incomplete","missing","unverified"],"unverified")+'</select></label>'+
        '<label class="field"><span>Previous school code, if applicable</span><input maxlength="40" id="ghanaCassSourceCode"></label>'+
        '<label class="field"><span>Internal document reference</span><input maxlength="100" id="ghanaCassReference" placeholder="School record or receipt identifier"></label>'+
        '<label class="field full"><span>School review notes</span><textarea id="ghanaCassNotes" maxlength="300" rows="2"></textarea></label>'+
        '</div><div class="button-row"><button type="button" class="button secondary" id="ghanaCassSave">Save school evidence</button>'+
        '<button type="button" class="button ghost" id="ghanaCassCancel" hidden>Cancel editing</button></div>'+
        '<p id="ghanaCassEditorStatus" role="status" aria-live="polite"></p></section>':"";
      root.innerHTML='<p class="muted"><strong>WASSCE-SC 2027 only.</strong> This is an internal evidence and review ledger, not WAEC CASS portal confirmation, candidate registration or eligibility. No marks are stored here.</p>'+
        '<p id="ghanaCassPanelStatus" role="alert" aria-live="assertive" hidden></p>'+
        '<button type="button" class="button ghost small" id="ghanaCassReload">Refresh school evidence</button>'+
        (data.truncated?'<p class="muted">More than 150 evidence records exist. This preview is incomplete. Counts below only describe displayed entries.</p>':'')+
        schoolSummary+
        '<div class="table-wrap"><table><thead><tr><th>Form</th><th>Period</th><th>Subject</th><th>Evidence type</th>'+
        '<th>Condition</th><th>School status</th><th>Reference</th><th>Audit events</th><th>Actions</th></tr></thead>'+
        '<tbody>'+tr+'</tbody></table></div>'+form;
      byId("ghanaCassReload")?.addEventListener("click",()=>renderGhanaCassEvidencePanel(studentId));
      const send=async(action,payload,button)=>{
        if(button)button.disabled=true;
        try{
          await api().ghanaCassEvidenceAction(action,payload);
          await renderGhanaCassEvidencePanel(studentId);
        }catch(error){
          const statusNode=byId("ghanaCassPanelStatus");
          if(statusNode){
            statusNode.textContent="The change could not be confirmed. Refresh school evidence before retrying. "+friendly(error);
            statusNode.hidden=false;
          }
          if(button)button.disabled=false;
        }
      };
      let editRow=null;
      const clearEdit=()=>{
        editRow=null;
        if(!isAdmin)return;
        byId("ghanaCassFormTitle").textContent="Add local school evidence";
        for(const id of ["ghanaCassFormLevel","ghanaCassPeriodCode","ghanaCassSubjectCode","ghanaCassKind","ghanaCassSourceCode"])
          byId(id).disabled=false;
        for(const [id,value] of Object.entries({
          ghanaCassFormLevel:"1",ghanaCassPeriodCode:"",ghanaCassSubjectCode:"",
          ghanaCassKind:"local_assessment",ghanaCassSourceCode:"",
          ghanaCassStatus:"unverified",ghanaCassReference:"",ghanaCassNotes:""
        }))byId(id).value=value;
        byId("ghanaCassCancel").hidden=true;
        byId("ghanaCassSave").textContent="Save school evidence";
        byId("ghanaCassEditorStatus").textContent="";
      };
      byId("ghanaCassCancel")?.addEventListener("click",clearEdit);
      root.querySelectorAll("[data-cass-edit]").forEach(button=>button.addEventListener("click",()=>{
        const row=rows.find(v=>v.id===button.dataset.cassEdit);
        if(!row)return;
        editRow=row;
        const values={
          ghanaCassFormLevel:row.form_level,ghanaCassPeriodCode:row.period_code,
          ghanaCassSubjectCode:row.subject_code,ghanaCassKind:row.evidence_kind,
          ghanaCassSourceCode:row.source_school_code,ghanaCassStatus:row.evidence_status,
          ghanaCassReference:row.reference_label,ghanaCassNotes:row.notes
        };
        for(const [id,value] of Object.entries(values))byId(id).value=String(value??"");
        for(const id of ["ghanaCassFormLevel","ghanaCassPeriodCode","ghanaCassSubjectCode","ghanaCassKind"])
          byId(id).disabled=true;
        byId("ghanaCassFormTitle").textContent="Edit school evidence, revision "+row.revision;
        byId("ghanaCassSave").textContent="Save revised evidence";
        byId("ghanaCassCancel").hidden=false;
        byId("ghanaCassEditorStatus").textContent="Corrections are recorded in the append-only history. A Principal must review again.";
      }));
      byId("ghanaCassSave")?.addEventListener("click",async event=>{
        const data={
          form_level:byId("ghanaCassFormLevel").value,
          period_code:byId("ghanaCassPeriodCode").value.trim(),
          subject_code:byId("ghanaCassSubjectCode").value.trim(),
          evidence_kind:byId("ghanaCassKind").value,
          evidence_status:byId("ghanaCassStatus").value,
          source_school_code:byId("ghanaCassSourceCode").value.trim(),
          reference_label:byId("ghanaCassReference").value.trim(),
          notes:byId("ghanaCassNotes").value.trim()
        };
        let correctionReason="";
        if(editRow){
          if(typeof window.EdusentiaPrompt!=="function")return;
          correctionReason=String(await window.EdusentiaPrompt("Explain why this school evidence is being revised (10 to 300 characters):")||"").trim();
          if(correctionReason.length<10||correctionReason.length>300)return;
        }
        const payload=editRow?
          {id:editRow.id,expected_revision:editRow.revision,data,reason:correctionReason}:
          {student_id:studentId,exam_year:2027,data};
        await send(editRow?"revise":"create",payload,event.currentTarget);
      });
      for(const action of ["submit","review","return"]){
        root.querySelectorAll("[data-cass-"+action+"]").forEach(button=>button.addEventListener("click",async()=>{
          const row=rows.find(v=>v.id===button.dataset["cass"+action.charAt(0).toUpperCase()+action.slice(1)]);
          if(!row)return;
          let reason="";
          if(action==="return"){
            if(typeof window.EdusentiaPrompt!=="function")return;
            reason=String(await window.EdusentiaPrompt("Explain why the school evidence must be corrected (at least 10 characters):")||"").trim();
            if(reason.length<10||reason.length>300)return;
          }
          await send(action,{id:row.id,expected_revision:row.revision,reason},button);
        }));
      }
    }catch(error){
      if(byId("ghanaCassEvidenceResults")&&String(local.history.studentId)===String(studentId))
        byId("ghanaCassEvidenceResults").textContent=
          "The school evidence register is unavailable, or additional authentication is required. "+friendly(error);
    }
  }

  function confirmTranscriptRemoval(button,item,student,selected,session){
    const active=()=>button.isConnected&&role()==="system_admin"&&
      window.EdusentiaShell.state.session===session&&String(local.history.studentId)===String(selected)&&
      String(student.id)===String(selected);
    if(!active()||!item?.id)return;
    const reference=item.transcript_number||item.id;
    const dialog=openModal("Delete issued transcript?",
      "This permanently removes this issuance. Its QR code and verification link will stop working.",
      '<div class="form-stack" style="overflow-wrap:anywhere">'+
      '<p><strong>'+esc(student.full_name)+'</strong> · '+esc(student.admission_no||"")+'</p>'+
      '<p><strong>'+esc(reference)+'</strong> · '+esc(formatDateTime(item.issued_at))+' · '+esc(item.status||"")+'</p>'+
      '<p>Published reports and grades will remain unchanged. Previously downloaded files cannot be recalled. This action is logged and cannot be undone.</p>'+
      '<label class="field"><span>Reason for deletion (at least 5 characters)</span><textarea id="transcriptDeleteReason" required maxlength="500" rows="3"></textarea></label>'+
      '<label class="field"><span>Type DELETE to confirm</span><input id="transcriptDeleteWord" required autocomplete="off" spellcheck="false"></label>'+
      '<p role="alert" id="transcriptDeleteError" class="form-message hidden"></p></div>',
      '<button type="button" class="button ghost" id="transcriptDeleteCancel">Cancel</button>'+
      '<button type="button" class="button danger" id="transcriptDeleteSubmit" disabled>Delete permanently</button>');
    const reason=byId("transcriptDeleteReason"),word=byId("transcriptDeleteWord"),
      submit=byId("transcriptDeleteSubmit"),cancel=byId("transcriptDeleteCancel"),close=byId("modalClose");
    let busy=false;
    const valid=()=>reason.value.trim().length>=5&&word.value==="DELETE";
    const validate=()=>{submit.disabled=busy||!valid();};
    const blockClose=event=>{if(busy)event.preventDefault();};
    dialog.addEventListener("cancel",blockClose);
    dialog.addEventListener("close",()=>dialog.removeEventListener("cancel",blockClose),{once:true});
    reason.oninput=word.oninput=validate;
    cancel.onclick=()=>{if(!busy)closeModal();};
    reason.focus();
    submit.onclick=async()=>{
      if(busy||!valid()||!dialog.open)return;
      if(!active()){closeModal();return;}
      busy=true;
      submit.disabled=cancel.disabled=reason.disabled=word.disabled=true;
      if(close)close.disabled=true;
      submit.textContent="Deleting…";
      try{
        const result=await certified("delete_transcript_issuance_permanently",{
          target_issuance_id:item.id,reason_text:reason.value.trim(),confirmation_text:word.value
        });
        if(result?.status!=="deleted"||String(result.id)!==String(item.id)||String(result.student_id)!==String(selected))
          throw Error("Deletion could not be confirmed. Refresh academic history before trying again.");
      }catch(e){
        busy=false;
        cancel.disabled=reason.disabled=word.disabled=false;
        word.value="";
        submit.textContent="Delete permanently";
        if(submit.isConnected&&dialog.open)showMessage("transcriptDeleteError",friendly(e));
        return;
      }finally{
        if(close)close.disabled=false;
      }
      busy=false;
      if(submit.isConnected&&dialog.open)closeModal();
      if(active()){
        notify("Transcript deleted",reference+" can no longer be verified.");
        await renderHistory();
      }
    };
  }

  async function renderHistory(){
    byId("content").innerHTML=sectionHead("Student Academic History","Cumulative records, lifecycle events, transcripts, and public verification")+loading("Loading student history");
    try{
      const search=String(local.history.search||"").trim();
      const found=await certifiedAllRows("search_students_v5",{search_text:search,target_class_id:null,target_status:null,archive_filter:"all"});
      const students=arr(found?.rows).map(row=>({...row,full_name:row.full_name||[row.first_name,row.middle_name,row.last_name].filter(Boolean).join(" ")}));
      if(local.history.studentId&&!students.some(row=>String(row.id)===String(local.history.studentId)))local.history.studentId="";
      const selected=local.history.studentId||students[0]?.id||"";local.history.studentId=selected;
      const data=selected?await certified("get_student_academic_history",{target_student_id:selected}):null,transcript=obj(data?.transcript),student=obj(transcript.student),records=window.EdusentiaOfficialTranscriptPdf?.published(transcript)??arr(transcript.academic_records),lifecycle=arr(transcript.lifecycle),issuances=arr(data?.issuances);
      const currentIssuance=obj(data?.current_issuance),officialPdfAvailable=["system_admin","principal"].includes(role())&&currentIssuance.status==="valid"&&Boolean(currentIssuance.snapshot?.academic_records?.length)&&Boolean(currentIssuance.verification_token);
      const studentOptions='<option value="">Select student</option>'+students.map(row=>'<option value="'+esc(row.id)+'" '+(String(row.id)===String(selected)?"selected":"")+'>'+esc(row.full_name||"Student")+(row.admission_no?" • "+esc(row.admission_no):"")+'</option>').join("");
      const recordHtml=records.length?records.map(record=>'<article class="panel pad" style="margin-top:12px"><div class="section-title"><div><h4>'+esc((record.academic_year_name||"Academic year")+" • "+(record.term_name||"Term"))+'</h4><p>'+esc(record.class_name||"Class")+' • '+esc(record.report_number||"")+'</p></div><strong>'+(record.average==null?"—":Number(record.average).toFixed(1)+"%")+'</strong></div>'+(arr(record.subjects).length?'<div class="table-wrap"><table><thead><tr><th>Subject</th><th>Score</th><th>Grade</th><th>Remark</th></tr></thead><tbody>'+arr(record.subjects).map(subject=>'<tr><td>'+esc(subject.subject_name||"Subject")+'</td><td>'+Number(subject.total_score||0).toFixed(1)+'</td><td data-edu-result="'+esc(subject.remark||"")+'">'+esc(subject.grade||"—")+'</td><td data-edu-result="'+esc(subject.remark||"")+'">'+esc(subject.remark||"")+'</td></tr>').join("")+'</tbody></table></div>':empty("No subject results recorded."))+'</article>').join(""):empty("No cumulative academic record");
      const canReviewGhanaHistory=Boolean(selected)&&["system_admin","principal"].includes(role());
      const ghanaSchool=window.EdusentiaShell?.state?.boot?.tenant||{};
      const ghanaLevels=ghanaSchool.settings?.ghana_standards?.levels;
      const ghanaShsSchool=ghanaSchool.institution_type==="senior_high"||
        (ghanaSchool.academic_paths_enabled===false&&Array.isArray(ghanaLevels)&&ghanaLevels.includes("SHS"));
      const cassPilot=ghanaSchool.settings?.ghana_standards?.cassPilot||{};
      const canReviewGhanaCass=canReviewGhanaHistory&&ghanaShsSchool&&
        cassPilot.enabled===true&&
        String(cassPilot.policyReference||"").trim().length>=12&&
        String(cassPilot.approvalReference||"").trim().length>=12;
      const ghanaCassPanel=canReviewGhanaCass?
        '<section class="panel pad" style="margin-top:18px" aria-label="WASSCE 2027 school evidence register">'+
        '<h3>WASSCE 2027 school evidence register</h3>'+
        '<p class="muted">School-controlled record of assessment evidence, transfer references, correction history and Principal review. It does not submit to WAEC.</p>'+
        '<button type="button" class="button secondary" id="ghanaCassOpen">Open school evidence register</button>'+
        '<div id="ghanaCassEvidenceResults" role="region" aria-live="polite"></div></section>':
        (canReviewGhanaHistory&&ghanaShsSchool?
          '<section class="panel pad" style="margin-top:18px" aria-label="WASSCE 2027 school evidence activation">'+
          '<h3>WASSCE 2027 school evidence register</h3>'+
          '<p class="muted">Not activated. An MFA-authenticated School System Administrator must record the school privacy/retention policy and management approval reference in Ghana School Standards before any CASS evidence can be entered. This is not WAEC or regulator approval.</p></section>':"");
      const ghanaCandidatePanel=canReviewGhanaHistory?
        '<section class="panel pad" style="margin-top:18px" aria-label="Ghana local assessment evidence">'+
        '<h3>Ghana examination record review</h3>'+
        '<p class="muted">Review this learner’s local term and subject records. These are NOT WAEC-confirmed continuous assessment scores, portal submissions or an eligibility decision.</p>'+
        '<button type="button" id="ghanaCandidateReview" class="button secondary">Review local assessment history</button>'+
        '<div id="ghanaCandidateResult" role="status" aria-live="polite"></div></section>':"";
      const issuanceHtml=issuances.length?'<div class="table-wrap"><table><thead><tr><th>Issued</th><th>Purpose</th><th>Verification</th><th>Status</th><th>Actions</th></tr></thead><tbody>'+issuances.map(item=>'<tr><td>'+formatDateTime(item.issued_at)+'</td><td>'+esc(item.purpose||"Academic transcript")+'</td><td><code>'+esc(item.verification_token||"—")+'</code></td><td>'+status(item.revoked_at?"revoked":item.status||"valid")+'</td><td><div class="table-actions" style="flex-wrap:wrap">'+(item.verification_token?'<button class="button ghost small" data-transcript-copy="'+esc(item.verification_token)+'">Copy token</button><button class="button secondary small" data-transcript-verification-link="'+esc(item.verification_token)+'">Copy verification link</button>':"")+(officialPdfAvailable&&String(item.id)===String(currentIssuance.id)?'<button class="button primary small" data-transcript-official-pdf="'+esc(item.id)+'" type="button">Download official PDF</button>':"")+(!item.revoked_at&&role()==="principal"?'<button class="button danger small" data-transcript-revoke="'+esc(item.id)+'">Revoke</button>':"")+(role()==="system_admin"&&item.id?'<button class="button danger small" type="button" data-transcript-delete="'+esc(item.id)+'">Delete transcript</button>':"")+'</div></td></tr>').join("")+'</tbody></table></div>':empty("No official transcript has been issued");
      byId("content").innerHTML=sectionHead("Student Academic History","Cumulative records, lifecycle events, transcripts, and public verification",selected&&["system_admin","principal"].includes(role())?'<button id="issueTranscript" class="button primary" type="button">Issue transcript</button>':"")+
        '<section class="panel pad"><div class="form-grid"><label class="field"><span>Find student</span><input id="historySearch" type="search" value="'+esc(search)+'" placeholder="Search name or admission number"></label><label class="field"><span>Student</span><select id="historyStudent">'+studentOptions+'</select></label></div></section>'+
        (student.id?'<section class="panel pad" style="margin-top:18px"><div class="section-title"><h4>'+esc(student.full_name||"Student")+'</h4>'+status(student.status||"active")+'</div><div class="metric-row wrap"><div class="metric"><span>Admission number</span><strong>'+esc(student.admission_no||"—")+'</strong></div><div class="metric"><span>Academic periods</span><strong>'+records.length+'</strong></div><div class="metric"><span>Transcript issuances</span><strong>'+issuances.length+'</strong></div></div><div class="button-row" style="margin-top:15px"><button class="button ghost" id="enterpriseTranscriptPreview" type="button" '+(records.length?"":"disabled")+'>Preview transcript</button><button class="button outline" id="enterpriseTranscriptDownload" type="button" '+(records.length?"":"disabled")+'>Download transcript preview</button>'+(officialPdfAvailable?'<button class="button primary" id="enterpriseTranscriptOfficialDownload" type="button">Download official transcript PDF</button>':"")+'<button class="button secondary" id="enterpriseTranscriptCsv" type="button">Export Excel / CSV</button></div><div class="template-information" style="margin-top:12px"><span>Transcript rule: latest currently valid published report per term only. Draft, submitted, approved-only, withdrawn, revoked and superseded report versions are excluded.</span></div></section>':"")+
        '<section class="panel pad" style="margin-top:18px"><div class="section-title"><h4>Lifecycle</h4></div>'+(lifecycle.length?'<div class="timeline">'+lifecycle.map(item=>'<div class="timeline-item"><span class="timeline-dot"></span><div class="timeline-copy"><strong>'+esc(title(item.event_type||"Update"))+'</strong><small>'+formatDate(item.effective_date)+(item.reason?" • "+esc(item.reason):"")+'</small></div></div>').join("")+'</div>':'<p class="muted">No transfer, withdrawal, graduation, or reactivation event recorded.</p>')+'</section>'+
        '<section class="panel" style="margin-top:18px"><div class="panel-header"><div><h3>Published Academic Results</h3><p>Official transcript source • currently valid published results organized term by term</p></div></div><div class="panel-body">'+recordHtml+'</div></section>'+
        ghanaCandidatePanel+
        ghanaCassPanel+
        '<section class="panel" style="margin-top:18px"><div class="panel-header"><div><h3>Transcript issuances</h3><p>Only the latest valid issuance verifies as current. Permanent deletion remains restricted to the System Administrator.</p></div></div>'+issuanceHtml+'</section>';
      byId("ghanaCassOpen")?.addEventListener("click",()=>renderGhanaCassEvidencePanel(selected));
      byId("ghanaCandidateReview")?.addEventListener("click",async event=>{
        const button=event.currentTarget,output=byId("ghanaCandidateResult");
        if(!output)return;
        button.disabled=true;
        output.textContent="Checking restricted local assessment records…";
        try{
          const response=await api().ghanaCandidateLocalIndex(selected);
          const index=obj(response?.index),rows=arr(index.records);
          const table=rows.length?'<div class="table-wrap"><table><thead><tr>'+
            '<th>Academic year</th><th>Term</th><th>Class</th><th>Subject</th>'+
            '<th>Report</th><th>Assessment components</th></tr></thead><tbody>'+
            rows.map(x=>'<tr><td>'+esc(x.academic_year||"")+'</td><td>'+esc(x.term_name||"")+'</td>'+
              '<td>'+esc(x.class_name||"")+'</td><td>'+esc(x.subject_name||x.subject_code||"No subject result")+'</td>'+
              '<td>'+esc(x.report_status||"")+'</td><td>'+esc(Number(x.assessment_components_recorded||0))+
              ' / '+esc(Number(x.assessment_components_expected||0))+'</td></tr>').join("")+
            '</tbody></table></div>':
            '<p>No local term-report subject records were found for this learner. This does not establish whether WAEC has CASS records.</p>';
          output.innerHTML='<p class="muted"><strong>Internal school evidence only.</strong> Individual reports and component counts do not prove WAEC portal uploads or BECE/WASSCE eligibility.</p>'+
            (index.truncated?'<p class="muted">Only the first 200 local records are displayed. This review is incomplete.</p>':"")+table;
        }catch(error){
          output.textContent="The protected school history service is unavailable or further authentication is required. "+friendly(error);
        }finally{button.disabled=false;}
      });
      byId("historyStudent")?.addEventListener("change",()=>{local.history.studentId=byId("historyStudent").value;renderHistory();});
      let timer;byId("historySearch")?.addEventListener("input",()=>{clearTimeout(timer);timer=setTimeout(()=>{local.history.search=byId("historySearch").value.trim();local.history.studentId="";renderHistory();},250);});
      window.EdusentiaOfficialTranscriptPdf?.bind(transcript,"enterprise");
      byId("enterpriseTranscriptOfficialDownload")?.addEventListener("click",e=>downloadOfficialIssuedTranscript(currentIssuance,e.currentTarget));
      byId("content").querySelectorAll("[data-transcript-official-pdf]").forEach(button=>button.onclick=()=>downloadOfficialIssuedTranscript(currentIssuance,button));
      byId("enterpriseTranscriptCsv")?.addEventListener("click",()=>downloadBlob((student.full_name||"Student").replace(/[^A-Za-z0-9_-]+/g,"_")+"_academic_history.csv",new Blob([enterpriseTranscriptCsv(transcript)],{type:"text/csv;charset=utf-8"}),{reportTitle:"Student academic history"}));
      byId("issueTranscript")?.addEventListener("click",async()=>{
        if(!transcript.principal?.signature_path){notify("Signature required","Ask the School System Admin to configure the authorized Principal signature.","warning");return;}
        if(!records.some(r=>arr(r.subjects).length)){notify("Transcript unavailable","No eligible published marks.","warning");return;}
        openModal("Issue official transcript","All published academic years will be included. A new issuance supersedes the current transcript.",'<label class="field"><span>Purpose</span><input id="enterpriseTranscriptPurpose" value="Academic transcript"></label>','<button class="button ghost" id="enterpriseTranscriptCancel">Cancel</button><button class="button primary" id="enterpriseTranscriptConfirm">Issue transcript</button>');byId("enterpriseTranscriptCancel").onclick=closeModal;byId("enterpriseTranscriptConfirm").onclick=async()=>{const b=byId("enterpriseTranscriptConfirm");b.disabled=true;try{
          const assets=transcriptAssets(),session=window.EdusentiaShell.state.session;
          // Check readability before replacing a valid issuance.
          await assets.readPrivateImage(transcript.principal.signature_path);
          const seal=transcript.school?.stamp_path||transcript.school?.seal_path;
          if(seal)await assets.readPrivateImage(seal);
          await window.EdusentiaOfficialTranscriptPdf.preview(transcript,assets);
          if(!b.isConnected||session!==window.EdusentiaShell.state.session)return;
          await certified("issue_student_transcript",{target_student_id:selected,purpose_text:byId("enterpriseTranscriptPurpose").value.trim()});closeModal();notify("Transcript issued");await renderHistory();}catch(e){showMessage("enterpriseTranscriptMessage",friendly(e));}finally{b.disabled=false;}};});
      byId("content").querySelectorAll("[data-transcript-copy]").forEach(button=>button.onclick=async()=>{try{await navigator.clipboard.writeText(button.dataset.transcriptCopy);notify("Verification token copied");}catch{notify("Copy unavailable","Select and copy the token manually.","warning");}});
      byId("content").querySelectorAll("[data-transcript-verification-link]").forEach(button=>button.onclick=async()=>{
        try{await copyOfficialVerificationLink(button.dataset.transcriptVerificationLink,"transcript");}
        catch(error){notify("Verification link unavailable",friendly(error),"warning");}
      });
      if(role()==="system_admin"){
        const session=window.EdusentiaShell.state.session;
        byId("content").querySelectorAll("[data-transcript-delete]").forEach(button=>{
          const item=issuances.find(row=>String(row.id)===button.dataset.transcriptDelete);
          button.onclick=()=>confirmTranscriptRemoval(button,item,student,selected,session);
        });
      }
      byId("content").querySelectorAll("[data-transcript-revoke]").forEach(button=>button.onclick=async()=>{const reason=await window.EdusentiaPrompt("Enter the reason for revoking this transcript:")||"";if(reason.trim().length<5)return;try{await certified("revoke_student_transcript",{target_issuance_id:button.dataset.transcriptRevoke,reason_text:reason.trim()});notify("Transcript revoked");await renderHistory();}catch(e){notify("Transcript not revoked",friendly(e),"error");}});
    }catch(e){byId("content").innerHTML=sectionHead("Student Academic History","Cumulative records, lifecycle events, transcripts, and public verification")+pageError(e);}
  }

  async function renderProspectus(){
    byId("content").innerHTML=sectionHead("School Prospectus","Academic-year fees, requirements, transportation, policies, publication revisions, and professional PDF output")+loading("Loading prospectus");
    try{
      const cfg=await config(),yearId=local.prospectus.yearId||cfg.years.find(y=>y.is_active)?.id||cfg.years[0]?.id||"";local.prospectus.yearId=yearId;
      if(!yearId){byId("content").innerHTML=sectionHead("School Prospectus","Academic-year fees, requirements, transportation, policies, publication revisions, and professional PDF output")+empty("Create an academic year before creating a school prospectus.");return;}
      const data=await certified("get_school_prospectus_console",{target_academic_year_id:yearId}),snapshots=arr(data?.prospectuses),ranges=[["early_years","Creche to Kindergarten"],["basic_1_6","Basic 1 to Basic 6"],["basic_7_9","Basic 7 to Basic 9"]],sectionTypes=[["main_fees","Main Fees"],["other_items","Other Items (One-off / Per Term)"],["parent_provided","To Be Provided by Parent"],["transportation","Transportation"],["policies","Important Policy Notes"],["custom","Custom Section"]],chargeBases=[["free","Free"],["one_off","One-off"],["per_day","Per Day"],["per_week","Per Week"],["per_month","Per Month"],["per_term","Per Term"],["per_academic_year","Per Academic Year"],["per_occurrence","Per Occurrence"],["optional","Optional"],["parent_provides","Parent Provides"],["informational","Information Only"]];
      const record=s=>obj(s?.prospectus),findRange=code=>snapshots.find(s=>record(s).class_range===code),findId=id=>snapshots.find(s=>String(record(s).id)===String(id)),countItems=s=>arr(s?.sections).reduce((n,section)=>n+arr(section?.items).length,0),rangeLabel=code=>ranges.find(x=>x[0]===code)?.[1]||title(code),basisLabel=code=>chargeBases.find(x=>x[0]===code)?.[1]||title(code);
      const printDocument=selected=>{const list=arr(selected),tenant=window.EdusentiaShell?.state?.boot?.tenant||{},w=window.open("","_blank","noopener,noreferrer");if(!w){notify("Prospectus preview blocked","Allow pop-ups for this school workspace and try again.","error");return;}const body=list.map(s=>{const p=record(s),school=obj(s.school),sections=arr(s.sections),currency=p.currency_code||"GHS";return '<article class="page"><header><h1>'+esc(school.school_name||tenant.name||"School")+'</h1><p>'+esc(school.motto||tenant.settings?.motto||"")+'</p><h2>School Prospectus</h2></header><div class="meta"><b>Academic Year:</b> '+esc(s.academic_year?.name||"")+' <b>Class Range:</b> '+esc(rangeLabel(p.class_range))+' <b>Status:</b> '+esc(title(p.status||"draft"))+(p.revision_no?' R'+Number(p.revision_no):"")+'</div>'+(p.general_notes?'<div class="note"><b>General Note</b><br>'+esc(p.general_notes)+'</div>':"")+sections.map(section=>'<section><h3>'+esc(section.title||title(section.section_type))+'</h3>'+(section.instructions?'<p>'+esc(section.instructions)+'</p>':"")+'<table><thead><tr><th>Description</th><th>Amount / Quantity</th><th>Basis</th></tr></thead><tbody>'+arr(section.items).map(item=>'<tr><td><b>'+esc(item.item_name||"")+'</b>'+(item.description?'<br><small>'+esc(item.description)+'</small>':"")+'</td><td>'+esc(item.amount!=null&&item.amount!==""?currency+" "+Number(item.amount).toFixed(2):(item.quantity?item.quantity+" "+(item.unit||""):"—"))+'</td><td>'+esc(basisLabel(item.charge_basis))+'</td></tr>').join("")+'</tbody></table></section>').join("")+'</article>';}).join("");w.document.write('<!doctype html><html><head><title>School Prospectus</title><style>@page{size:A4;margin:12mm}body{font:11pt Arial,sans-serif;color:#17233b;margin:0}.page{page-break-after:always}.page:last-child{page-break-after:auto}header{text-align:center;border-bottom:3px solid #123a79;margin-bottom:8mm}h1{font-size:18pt;margin:0}h2{color:#123a79;margin:3mm 0}.meta,.note{padding:3mm;background:#f4f7fb;border:1px solid #d8e0ec;margin-bottom:5mm}.note{background:#fff8df}h3{background:#123a79;color:#fff;padding:2.5mm;font-size:11pt;margin:4mm 0 0}table{border-collapse:collapse;width:100%}th,td{border:1px solid #d8e0ec;padding:2mm;text-align:left;font-size:9pt}th{background:#eef3fa}small{color:#5e6d82}</style></head><body>'+body+'<script>window.onload=()=>setTimeout(()=>window.print(),250)<\/script></body></html>');w.document.close();};
      const cards=ranges.map(([code,label])=>{const snap=findRange(code),p=record(snap);return '<article class="panel prospectus-range-card"><div class="panel-header"><div><span class="eyebrow">'+esc(label)+'</span><h3>'+esc(p.title||"School Prospectus")+'</h3></div>'+(snap?status(p.status||"draft"):'<span class="status draft">Not created</span>')+'</div><div class="panel-body">'+(snap?'<div class="metric-row wrap"><div class="metric"><span>Items</span><strong>'+countItems(snap)+'</strong></div><div class="metric"><span>Revision</span><strong>'+(p.revision_no?"R"+esc(p.revision_no):"Draft")+'</strong></div><div class="metric"><span>Effective</span><strong>'+formatDate(p.effective_date)+'</strong></div></div><p class="muted">'+esc(p.general_notes||"Manage fees, requirements, transportation and policy notes for this class range.")+'</p><div class="button-row wrap"><button class="button primary" data-prospectus-manage="'+esc(p.id)+'">Manage</button><button class="button ghost" data-prospectus-preview="'+esc(p.id)+'">Preview</button><button class="button outline" data-prospectus-pdf="'+esc(p.id)+'">PDF</button><button class="button secondary" data-prospectus-copy="'+esc(p.id)+'">Copy year</button>'+(p.status==="draft"?'<button class="button primary" data-prospectus-publish="'+esc(p.id)+'">Publish</button>':"")+(p.status!=="archived"?'<button class="button warning" data-prospectus-archive="'+esc(p.id)+'">Archive</button>':"")+'</div>':'<div class="empty"><strong>Not configured</strong><span>Create the '+esc(label)+' prospectus for this academic year.</span><button class="button primary" data-prospectus-create="'+esc(code)+'">Create prospectus</button></div>')+'</div></article>'}).join("");
      byId("content").innerHTML=sectionHead("School Prospectus","Academic-year fees, requirements, transportation, policies, publication revisions, and professional PDF output",'<button class="button secondary" id="prospectusCompletePdf" '+(snapshots.length?"":"disabled")+'>Download complete prospectus</button><button class="button primary" id="prospectusCreate">Create prospectus</button>')+
        '<section class="panel pad prospectus-toolbar"><div class="form-grid"><label class="field"><span>Academic year</span><select id="prospectusYear">'+options(cfg.years,yearId)+'</select></label><div class="field"><span>Configuration</span><strong>'+snapshots.length+' of 3 class-range prospectuses configured</strong></div></div></section><div class="grid three prospectus-range-grid">'+cards+'</div>'+
        '<section class="panel pad prospectus-guidance"><h4>Professional calculation rules</h4><div class="grid three"><div><strong>Fixed charges</strong><p>One-off, per-term and academic-year fees can be included directly in calculated totals.</p></div><div><strong>Recurring rates</strong><p>Daily, weekly, monthly and occurrence-based rates remain explicit until calculation units are supplied.</p></div><div><strong>Publication history</strong><p>Every published revision is preserved while the working copy can return to Draft for controlled updates.</p></div></div></section>';
      const openCreate=(rangeCode="")=>{const existing=new Set(snapshots.map(s=>record(s).class_range));openModal("Create School Prospectus","Create an academic-year prospectus for one school class range.",'<form id="prospectusCreateForm" class="form-stack"><div class="form-grid"><label class="field"><span>Academic year</span><select name="academic_year_id" required>'+options(cfg.years,yearId)+'</select></label><label class="field"><span>Class range</span><select name="class_range" required><option value="">Select range</option>'+ranges.filter(([code])=>!existing.has(code)||code===rangeCode).map(([code,label])=>'<option value="'+code+'" '+(code===rangeCode?"selected":"")+'>'+esc(label)+'</option>').join("")+'</select></label><label class="field full"><span>Document title</span><input name="title" value="School Prospectus" maxlength="180" required></label><label class="field"><span>Currency</span><input name="currency_code" value="GHS" maxlength="3" required></label><label class="field"><span>Effective date</span><input type="date" name="effective_date"></label><label class="field full"><span>General note</span><textarea name="general_notes" rows="3"></textarea></label></div><p id="prospectusCreateMessage" class="form-message hidden"></p></form>','<button class="button ghost" id="prospectusCreateCancel">Cancel</button><button class="button primary" id="prospectusCreateSave">Create prospectus</button>');byId("prospectusCreateCancel").onclick=closeModal;byId("prospectusCreateSave").onclick=async()=>{const form=byId("prospectusCreateForm");if(!form.reportValidity())return;const b=byId("prospectusCreateSave");b.disabled=true;try{await certified("save_school_prospectus",{payload:formValues(form)});closeModal();notify("Prospectus created");await renderProspectus();}catch(e){showMessage("prospectusCreateMessage",friendly(e));}finally{b.disabled=false;}};};
      const editSection=(prospectusId,section=null)=>{openModal(section?"Edit Prospectus Section":"Add Prospectus Section","Organize prospectus information into clear printable sections.",'<form id="prospectusSectionForm" class="form-grid"><input type="hidden" name="id" value="'+esc(section?.id||"")+'"><input type="hidden" name="prospectus_id" value="'+esc(prospectusId)+'"><label class="field"><span>Section type</span><select name="section_type">'+sectionTypes.map(([v,l])=>'<option value="'+v+'" '+(v===(section?.section_type||"custom")?"selected":"")+'>'+esc(l)+'</option>').join("")+'</select></label><label class="field"><span>Display order</span><input type="number" name="display_order" min="0" max="10000" value="'+esc(section?.display_order??100)+'"></label><label class="field full"><span>Section title</span><input name="title" maxlength="180" value="'+esc(section?.title||"")+'" required></label><label class="field full"><span>Instructions / introductory note</span><textarea name="instructions" rows="3">'+esc(section?.instructions||"")+'</textarea></label><p id="prospectusSectionMessage" class="form-message hidden full"></p></form>','<button class="button ghost" id="prospectusSectionCancel">Cancel</button><button class="button primary" id="prospectusSectionSave">Save section</button>');byId("prospectusSectionCancel").onclick=closeModal;byId("prospectusSectionSave").onclick=async()=>{const b=byId("prospectusSectionSave");b.disabled=true;try{await certified("save_school_prospectus_section",{payload:formValues(byId("prospectusSectionForm"))});closeModal();notify("Prospectus section saved");await renderProspectus();}catch(e){showMessage("prospectusSectionMessage",friendly(e));}finally{b.disabled=false;}};};
      const editItem=(prospectusId,section,item=null)=>{const basis=item?.charge_basis||(section.section_type==="parent_provided"?"parent_provides":section.section_type==="transportation"?"per_day":section.section_type==="policies"?"informational":"per_term");openModal(item?"Edit Prospectus Item":"Add Prospectus Item","Configure amount, quantity, charging basis, and calculation behavior.",'<form id="prospectusItemForm" class="form-grid"><input type="hidden" name="id" value="'+esc(item?.id||"")+'"><input type="hidden" name="section_id" value="'+esc(section.id)+'"><label class="field full"><span>Item / description</span><input name="item_name" value="'+esc(item?.item_name||"")+'" required></label><label class="field full"><span>Additional description</span><textarea name="description" rows="2">'+esc(item?.description||"")+'</textarea></label><label class="field"><span>Amount</span><input type="number" step="0.01" min="0" name="amount" value="'+esc(item?.amount??"")+'"></label><label class="field"><span>Charging basis</span><select name="charge_basis">'+chargeBases.map(([v,l])=>'<option value="'+v+'" '+(v===basis?"selected":"")+'>'+esc(l)+'</option>').join("")+'</select></label><label class="field"><span>Quantity</span><input type="number" step="0.01" min="0.01" name="quantity" value="'+esc(item?.quantity??"")+'"></label><label class="field"><span>Unit</span><input name="unit" value="'+esc(item?.unit||"")+'"></label><label class="field"><span>Calculation units</span><input type="number" step="0.01" min="0.01" name="calculation_units" value="'+esc(item?.calculation_units??"")+'"></label><label class="field"><span>Display order</span><input type="number" min="0" name="display_order" value="'+esc(item?.display_order??100)+'"></label><label class="check-field"><input type="checkbox" name="include_in_total" '+(item?item.include_in_total!==false:!["per_day","per_week","per_month","per_occurrence","parent_provides","free","informational","optional"].includes(basis)?"checked":"")+'><span>Include in calculated subtotal</span></label><label class="check-field"><input type="checkbox" name="required" '+(item?.required===false?"":"checked")+'><span>Required item / charge</span></label><label class="field full"><span>Notes</span><textarea name="notes" rows="2">'+esc(item?.notes||"")+'</textarea></label><p id="prospectusItemMessage" class="form-message hidden full"></p></form>','<button class="button ghost" id="prospectusItemCancel">Cancel</button><button class="button primary" id="prospectusItemSave">Save item</button>');byId("prospectusItemCancel").onclick=closeModal;byId("prospectusItemSave").onclick=async()=>{const form=byId("prospectusItemForm"),values=formValues(form),b=byId("prospectusItemSave");values.include_in_total=form.elements.include_in_total.checked;values.required=form.elements.required.checked;b.disabled=true;try{await certified("save_school_prospectus_item",{payload:values});closeModal();notify("Prospectus item saved");await renderProspectus();}catch(e){showMessage("prospectusItemMessage",friendly(e));}finally{b.disabled=false;}};};
      const openManage=id=>{const snap=findId(id),p=record(snap);if(!snap)return;const sectionHtml=arr(snap.sections).map(section=>'<section class="panel pad"><div class="section-title"><div><strong>'+esc(section.title||title(section.section_type))+'</strong><p>'+esc(section.instructions||"")+'</p></div><div class="button-row compact"><button class="button ghost small" data-prospectus-section-edit="'+esc(section.id)+'">Edit section</button><button class="button primary small" data-prospectus-item-add="'+esc(section.id)+'">Add item</button><button class="button danger small" data-prospectus-section-delete="'+esc(section.id)+'">Remove</button></div></div>'+(arr(section.items).length?'<div class="table-wrap"><table><thead><tr><th>Item</th><th>Amount / Quantity</th><th>Basis</th><th>Required</th><th></th></tr></thead><tbody>'+arr(section.items).map(item=>'<tr><td><strong>'+esc(item.item_name||"")+'</strong><small class="table-subtext">'+esc(item.description||"")+'</small></td><td>'+esc(item.amount!=null&&item.amount!==""?(p.currency_code||"GHS")+" "+Number(item.amount).toFixed(2):(item.quantity?item.quantity+" "+(item.unit||""):"—"))+'</td><td>'+esc(basisLabel(item.charge_basis))+'</td><td>'+(item.required===false?"Optional":"Required")+'</td><td><div class="table-actions"><button class="button ghost small" data-prospectus-item-edit="'+esc(item.id)+'" data-section-id="'+esc(section.id)+'">Edit</button><button class="button danger small" data-prospectus-item-delete="'+esc(item.id)+'">Remove</button></div></td></tr>').join("")+'</tbody></table></div>':empty("No items. Add the requirements for this section."))+'</section>').join("");openModal("Manage "+rangeLabel(p.class_range)+" Prospectus","Manage fees, requirements, transportation, policies and publication revisions.",'<div class="prospectus-editor"><section class="panel pad"><div class="section-title"><div><h4>Document details</h4><p>'+esc(title(p.status||"draft"))+(p.revision_no?" • Published revision R"+Number(p.revision_no):" • Never published")+'</p></div><div class="button-row"><button class="button secondary" id="prospectusEditorPreview">Preview</button><button class="button outline" id="prospectusEditorPdf">PDF</button></div></div><form id="prospectusEditForm" class="form-grid"><input type="hidden" name="id" value="'+esc(p.id)+'"><input type="hidden" name="academic_year_id" value="'+esc(p.academic_year_id||yearId)+'"><input type="hidden" name="class_range" value="'+esc(p.class_range||"")+'"><label class="field full"><span>Title</span><input name="title" value="'+esc(p.title||"School Prospectus")+'" required></label><label class="field"><span>Currency</span><input name="currency_code" value="'+esc(p.currency_code||"GHS")+'" required></label><label class="field"><span>Effective date</span><input type="date" name="effective_date" value="'+esc(String(p.effective_date||"").slice(0,10))+'"></label><label class="field full"><span>General note</span><textarea name="general_notes" rows="3">'+esc(p.general_notes||"")+'</textarea></label><div class="full button-row"><button class="button primary" id="prospectusEditSave" type="button">Save prospectus</button><button class="button secondary" id="prospectusAddSection" type="button">Add section</button></div><p id="prospectusEditMessage" class="form-message hidden full"></p></form></section>'+sectionHtml+'</div>','<button class="button ghost" id="prospectusEditCancel">Close</button>');byId("prospectusEditCancel").onclick=closeModal;byId("prospectusEditorPreview").onclick=()=>printDocument([snap]);byId("prospectusEditorPdf").onclick=()=>printDocument([snap]);byId("prospectusAddSection").onclick=()=>editSection(p.id);byId("prospectusEditSave").onclick=async()=>{const form=byId("prospectusEditForm"),b=byId("prospectusEditSave");if(!form.reportValidity())return;b.disabled=true;try{await certified("save_school_prospectus",{payload:formValues(form)});closeModal();notify("Prospectus saved");await renderProspectus();}catch(e){showMessage("prospectusEditMessage",friendly(e));}finally{b.disabled=false;}};const sectionById=sid=>arr(snap.sections).find(s=>String(s.id)===String(sid));document.querySelectorAll("[data-prospectus-section-edit]").forEach(b=>b.onclick=()=>editSection(p.id,sectionById(b.dataset.prospectusSectionEdit)));document.querySelectorAll("[data-prospectus-item-add]").forEach(b=>b.onclick=()=>editItem(p.id,sectionById(b.dataset.prospectusItemAdd)));document.querySelectorAll("[data-prospectus-item-edit]").forEach(b=>b.onclick=()=>{const section=sectionById(b.dataset.sectionId),item=arr(section?.items).find(i=>String(i.id)===String(b.dataset.prospectusItemEdit));editItem(p.id,section,item);});document.querySelectorAll("[data-prospectus-item-delete]").forEach(b=>b.onclick=async()=>{if(!await window.EdusentiaConfirm("Remove this item from the working prospectus?"))return;try{await certified("delete_school_prospectus_item",{target_item_id:b.dataset.prospectusItemDelete});closeModal();notify("Prospectus item removed");await renderProspectus();}catch(e){notify("Item not removed",friendly(e),"error");}});document.querySelectorAll("[data-prospectus-section-delete]").forEach(b=>b.onclick=async()=>{if(!await window.EdusentiaConfirm("Remove this section and its current items from the working prospectus?"))return;try{await certified("delete_school_prospectus_section",{target_section_id:b.dataset.prospectusSectionDelete});closeModal();notify("Prospectus section removed");await renderProspectus();}catch(e){notify("Section not removed",friendly(e),"error");}});};
      const copyProspectus=id=>{const snap=findId(id),p=record(snap),years=cfg.years.filter(y=>String(y.id)!==String(yearId));if(!years.length){notify("No target academic year","Create the next academic year before copying this prospectus.","warning");return;}openModal("Copy Prospectus to Academic Year","Create a new editable draft. Publication history is not copied.",'<form id="prospectusCopyForm" class="form-grid"><div class="template-information full"><strong>'+esc(rangeLabel(p.class_range))+'</strong><span>Sections and items are copied into a new Draft.</span></div><label class="field full"><span>Target academic year</span><select name="academic_year_id">'+years.map(y=>'<option value="'+esc(y.id)+'">'+esc(y.name)+'</option>').join("")+'</select></label><p id="prospectusCopyMessage" class="form-message hidden full"></p></form>','<button class="button ghost" id="prospectusCopyCancel">Cancel</button><button class="button primary" id="prospectusCopySave">Copy prospectus</button>');byId("prospectusCopyCancel").onclick=closeModal;byId("prospectusCopySave").onclick=async()=>{const b=byId("prospectusCopySave"),target=formValues(byId("prospectusCopyForm")).academic_year_id;b.disabled=true;try{await certified("copy_school_prospectus",{target_source_id:p.id,target_academic_year_id:target});closeModal();local.prospectus.yearId=target;notify("Prospectus copied","A new draft is ready for the target academic year.");await renderProspectus();}catch(e){showMessage("prospectusCopyMessage",friendly(e));}finally{b.disabled=false;}};};
      byId("prospectusYear").onchange=()=>{local.prospectus.yearId=byId("prospectusYear").value;renderProspectus();};byId("prospectusCreate").onclick=()=>openCreate();byId("prospectusCompletePdf").onclick=()=>printDocument(snapshots);
      byId("content").querySelectorAll("[data-prospectus-create]").forEach(b=>b.onclick=()=>openCreate(b.dataset.prospectusCreate));byId("content").querySelectorAll("[data-prospectus-manage]").forEach(b=>b.onclick=()=>openManage(b.dataset.prospectusManage));byId("content").querySelectorAll("[data-prospectus-preview]").forEach(b=>b.onclick=()=>printDocument([findId(b.dataset.prospectusPreview)]));byId("content").querySelectorAll("[data-prospectus-pdf]").forEach(b=>b.onclick=()=>printDocument([findId(b.dataset.prospectusPdf)]));byId("content").querySelectorAll("[data-prospectus-copy]").forEach(b=>b.onclick=()=>copyProspectus(b.dataset.prospectusCopy));
      byId("content").querySelectorAll("[data-prospectus-publish]").forEach(b=>b.onclick=async()=>{const snap=findId(b.dataset.prospectusPublish),p=record(snap),reason=await window.EdusentiaPrompt(p.revision_no?"Revision reason:":"Publication note:","")??null;if(reason===null)return;if(p.revision_no&&reason.trim().length<3){notify("Publication reason required","Enter a short reason for this revision.","error");return;}if(!await window.EdusentiaConfirm("Publish this prospectus as the next immutable revision?"))return;try{await certified("publish_school_prospectus",{target_prospectus_id:p.id,reason_text:reason.trim()});notify("Prospectus published");await renderProspectus();}catch(e){notify("Prospectus not published",friendly(e),"error");}});
      byId("content").querySelectorAll("[data-prospectus-archive]").forEach(b=>b.onclick=async()=>{const reason=await window.EdusentiaPrompt("Archive reason")||"";if(!reason.trim())return;try{await certified("archive_school_prospectus",{target_prospectus_id:b.dataset.prospectusArchive,reason_text:reason.trim()});notify("Prospectus archived");await renderProspectus();}catch(e){notify("Prospectus not archived",friendly(e),"error");}});
    }catch(e){byId("content").innerHTML=sectionHead("School Prospectus","Academic-year fees, requirements, transportation, policies, publication revisions, and professional PDF output")+pageError(e);}
  }

  async function renderDelegations(){
    byId("content").innerHTML=sectionHead("Emergency Delegation","Temporary academic access and continuity controls")+loading("Loading delegations");
    try{
      const isAdmin=role()==="system_admin",isPrincipal=role()==="principal";
      const data=await certified("get_emergency_delegation_console",{}),rows=arr(data?.delegations),events=arr(data?.events),users=arr(data?.eligible_users),subjects=arr(data?.class_subjects);
      const cfg=isAdmin?await config():{years:[],terms:[],classes:[]},yearId=cfg.years.find(y=>y.is_active)?.id||cfg.years[0]?.id||"",termId=cfg.terms.find(t=>t.is_active)?.id||cfg.terms[0]?.id||"",now=new Date(),later=new Date(now.getTime()+7*86400000),dt=v=>{const d=new Date(v);return Number.isNaN(d.valueOf())?"":new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);};
      const createPanel=isAdmin?'<section class="panel pad"><div class="panel-header"><div><h3>Create Temporary Delegation</h3><p>Use a replacement teacher first. Select System Administrator emergency entry only when no suitable teacher is available.</p></div></div><form id="delegationForm" class="form-stack"><div class="form-grid three"><label class="field"><span>Delegation type</span><select name="delegation_type"><option value="replacement_teacher">Replacement teacher</option><option value="system_admin_override">System Administrator emergency entry</option></select></label><label class="field"><span>Delegate account</span><select name="delegate_user_id" required><option value="">Select delegate</option>'+users.map(u=>'<option value="'+esc(u.id)+'" data-role="'+esc(u.role||"")+'">'+esc(u.full_name||u.email||"User")+' • '+esc(ROLE_LABELS[u.role]||title(u.role))+'</option>').join("")+'</select></label><label class="field"><span>Academic year</span><select name="academic_year_id" required>'+options(cfg.years,yearId)+'</select></label><label class="field"><span>Term</span><select name="term_id" required>'+options(cfg.terms,termId)+'</select></label><label class="field"><span>Class</span><select name="class_id" required>'+options(cfg.classes,"")+'</select></label><label class="field"><span>Subject scope</span><select name="subject_id"><option value="">All assigned subjects</option></select></label><label class="field"><span>Starts</span><input type="datetime-local" name="valid_from" value="'+dt(now)+'" required></label><label class="field"><span>Expires</span><input type="datetime-local" name="valid_until" value="'+dt(later)+'" required></label><div class="field delegation-capabilities"><span>Temporary capabilities</span><label class="check"><input type="checkbox" name="allow_score_entry" checked> Enter assessment scores</label><label class="check"><input type="checkbox" name="allow_class_report_fields"> Edit class report details</label></div><label class="field full"><span>Mandatory reason</span><textarea name="reason" minlength="10" required></textarea></label></div><div class="button-row"><button class="button primary" id="delegationCreate" type="button">Create temporary delegation</button></div><p id="delegationMessage" class="form-message hidden"></p></form></section>':"";
      byId("content").innerHTML=sectionHead("Emergency Academic Delegation","Temporary, term-scoped report entry with Principal oversight and immutable audit history",'<button class="button ghost" id="delegationRefresh">Refresh</button>')+
        '<section class="license-banner warning"><div><strong>Continuity control</strong><span>Emergency access does not transfer submission, approval, or publication authority. The assigned class teacher still submits, and the Principal still approves.</span></div></section>'+
        createPanel+
        '<section class="panel"><div class="panel-header"><div><h3>Delegation Register</h3><p>'+rows.length+' recorded delegation'+(rows.length===1?"":"s")+'</p></div></div><div class="table-wrap"><table><thead><tr><th>Status</th><th>Delegate</th><th>Class and scope</th><th>Capabilities</th><th>Validity</th><th>Reason and oversight</th><th>Action</th></tr></thead><tbody>'+(rows.length?rows.map(row=>'<tr><td>'+status(row.status||"active")+'<small class="table-subtext">'+esc(title(row.delegation_type))+'</small></td><td><strong>'+esc(row.delegate_name||"Unknown")+'</strong><small class="table-subtext">'+esc(ROLE_LABELS[row.delegate_role]||title(row.delegate_role))+'</small></td><td><strong>'+esc(row.class_name||"")+'</strong><small class="table-subtext">'+esc(row.subject_name||"All assigned subjects")+' • '+esc(row.term_name||"")+'</small></td><td>'+esc([row.allow_score_entry?"Score entry":"",row.allow_class_report_fields?"Class report fields":""].filter(Boolean).join(", ")||"No temporary writes")+'<small class="table-subtext">Original: '+esc(row.original_teacher_name||"Unassigned")+'</small></td><td>'+formatDateTime(row.valid_from)+'<small class="table-subtext">to '+formatDateTime(row.valid_until)+'</small></td><td><span>'+esc(row.reason||"")+'</span><small class="table-subtext">'+(row.principal_acknowledged_at?"Acknowledged "+formatDateTime(row.principal_acknowledged_at):"Principal acknowledgement pending")+'</small></td><td>'+(isPrincipal&&row.status==="active"&&!row.principal_acknowledged_at?'<button class="button primary small" data-delegation-ack="'+esc(row.id)+'">Acknowledge</button>':isAdmin&&row.status==="active"?'<button class="button danger small" data-delegation-revoke="'+esc(row.id)+'">Revoke</button>':"")+'</td></tr>').join(""):'<tr><td colspan="7">No emergency delegations recorded.</td></tr>')+'</tbody></table></div></section>'+
        '<section class="panel"><div class="panel-header"><div><h3>Immutable Delegation Activity</h3><p>Creation, acknowledgement, revocation, and delegated report changes</p></div></div><div class="table-wrap"><table><thead><tr><th>Date</th><th>Event</th><th>Actor</th><th>Reason</th><th></th></tr></thead><tbody>'+(events.length?events.slice(0,100).map(event=>'<tr><td>'+formatDateTime(event.created_at)+'</td><td>'+esc(title(event.event_type))+'</td><td>'+esc(event.actor_name||"System")+'</td><td>'+esc(event.event_reason||event.reason||"—")+'</td><td>'+(event.report_id?'<button class="button ghost small" data-delegation-report="'+esc(event.report_id)+'">Open report</button>':"")+'</td></tr>').join(""):'<tr><td colspan="5">No delegation events.</td></tr>')+'</tbody></table></div></section>';
      byId("delegationRefresh").onclick=renderDelegations;
      if(isAdmin){
        const form=byId("delegationForm"),classSelect=form.elements.class_id,subjectSelect=form.elements.subject_id,typeSelect=form.elements.delegation_type,delegateSelect=form.elements.delegate_user_id;
        const syncSubjects=()=>{const rowsForClass=subjects.filter(s=>!classSelect.value||String(s.class_id)===String(classSelect.value));subjectSelect.innerHTML='<option value="">All assigned subjects</option>'+rowsForClass.map(s=>'<option value="'+esc(s.subject_id||s.id)+'">'+esc(s.subject_name||s.name||"Subject")+'</option>').join("");};
        const syncDelegates=()=>{[...delegateSelect.options].forEach(o=>{if(!o.value)return;const r=o.dataset.role||"";o.hidden=typeSelect.value==="replacement_teacher"?!["class_teacher","subject_teacher"].includes(r):r!=="system_admin";});if(delegateSelect.selectedOptions[0]?.hidden)delegateSelect.value="";};
        classSelect.onchange=syncSubjects;typeSelect.onchange=syncDelegates;syncSubjects();syncDelegates();
        byId("delegationCreate").onclick=async()=>{if(!form.reportValidity())return;const values=formValues(form),b=byId("delegationCreate");b.disabled=true;try{await certified("create_emergency_academic_delegation",{payload:{...values,subject_id:values.subject_id||null,allow_score_entry:form.elements.allow_score_entry.checked,allow_class_report_fields:form.elements.allow_class_report_fields.checked,valid_from:new Date(values.valid_from).toISOString(),valid_until:new Date(values.valid_until).toISOString()}});notify("Emergency delegation created");await renderDelegations();}catch(e){showMessage("delegationMessage",friendly(e));}finally{b.disabled=false;}};
      }
      byId("content").querySelectorAll("[data-delegation-revoke]").forEach(b=>b.onclick=async()=>{const reason=await window.EdusentiaPrompt("Revocation reason")||"";if(reason.trim().length<5)return;try{await certified("revoke_emergency_academic_delegation",{target_delegation_id:b.dataset.delegationRevoke,reason_text:reason.trim()});notify("Emergency delegation revoked");await renderDelegations();}catch(e){notify("Delegation not revoked",friendly(e),"error");}});
      byId("content").querySelectorAll("[data-delegation-ack]").forEach(b=>b.onclick=async()=>{const note=await window.EdusentiaPrompt("Acknowledgement note (optional)")||"";try{await certified("acknowledge_emergency_academic_delegation",{target_delegation_id:b.dataset.delegationAck,note_text:note.trim()||null});notify("Delegation acknowledged");await renderDelegations();}catch(e){notify("Acknowledgement not saved",friendly(e),"error");}});
      byId("content").querySelectorAll("[data-delegation-report]").forEach(b=>b.onclick=()=>{window.EdusentiaShell.state.pendingReportId=b.dataset.delegationReport;window.EdusentiaShell.navigate("reports");});
    }catch(e){byId("content").innerHTML=sectionHead("Emergency Delegation","Temporary academic access and continuity controls")+pageError(e);}
  }

  async function renderCertificates(){
    byId("content").innerHTML=sectionHead("Certificates and Awards","Promotion, completion, and teacher-recognition certificates with controlled approval and verification")+loading("Loading certificate console");
    try{
      const cfg=await config(),yearId=local.certificates.yearId||cfg.years.find(y=>y.is_active)?.id||cfg.years[0]?.id||"",typeFilter=local.certificates.type||"";
      const data=await certified("get_certificate_console",{target_academic_year_id:yearId||null,target_certificate_type:typeFilter||null}),batches=arr(data?.batches),templates=arr(data?.templates),categories=arr(data?.award_categories),issued=batches.reduce((sum,item)=>sum+Number(item.issued_count||0),0),pending=batches.filter(item=>["submitted","approved"].includes(String(item.status))).length;
      byId("content").innerHTML=sectionHead("Certificates and Awards","Promotion, completion, and teacher-recognition certificates with Principal approval and public verification",role()==="system_admin"?'<button class="button secondary" id="certificateSettings">Templates and settings</button><button class="button primary" id="newCertificateBatch">Prepare certificate batch</button>':"")+
        '<section class="stat-grid"><article class="stat-card"><span class="stat-icon blue">▧</span><div><span>Certificate batches</span><strong>'+batches.length+'</strong></div></article><article class="stat-card"><span class="stat-icon gold">⌛</span><div><span>Awaiting action</span><strong>'+pending+'</strong></div></article><article class="stat-card"><span class="stat-icon green">✓</span><div><span>Issued certificates</span><strong>'+issued+'</strong></div></article><article class="stat-card"><span class="stat-icon purple">◇</span><div><span>Active templates</span><strong>'+templates.filter(t=>t.active!==false).length+'</strong></div></article></section>'+
        '<section class="panel"><div class="panel-header"><div><h3>Certificate register</h3><p>Every issued certificate keeps a frozen statement, unique number, verification token, revision, and audit history.</p></div><div class="filter-row"><select id="certificateYear">'+options(cfg.years,yearId)+'</select><select id="certificateTypeFilter"><option value="">All certificate types</option><option value="student_promotion" '+(typeFilter==="student_promotion"?"selected":"")+'>Student promotion</option><option value="jhs_completion" '+(typeFilter==="jhs_completion"?"selected":"")+'>JHS 3 Completion</option><option value="teacher_recognition" '+(typeFilter==="teacher_recognition"?"selected":"")+'>Teacher recognition</option></select></div></div><div class="table-wrap"><table><thead><tr><th>Batch</th><th>Academic scope</th><th>Recipients</th><th>Status</th><th>Prepared / approved</th><th>Action</th></tr></thead><tbody>'+(batches.length?batches.map(item=>'<tr><td><strong>'+esc(item.title||item.batch_no||"Certificate batch")+'</strong><small class="table-subtext">'+esc(item.type_label||title(item.certificate_type))+' • '+formatDateTime(item.created_at)+'</small></td><td>'+esc(item.academic_year_name||"")+(item.term_name?'<small class="table-subtext">'+esc(item.term_name)+'</small>':"")+(item.class_name?'<small class="table-subtext">'+esc(item.class_name)+'</small>':"")+'</td><td>'+Number(item.recipient_count||0)+' total<small class="table-subtext">'+Number(item.issued_count||0)+' issued</small></td><td>'+status(item.status||"draft")+'</td><td>'+esc(item.prepared_by_name||"—")+(item.approved_by_name?'<small class="table-subtext">Approved by '+esc(item.approved_by_name)+'</small>':"")+'</td><td><button class="button secondary small" data-certificate-batch="'+esc(item.id)+'">Open</button></td></tr>').join(""):'<tr><td colspan="6">No certificate batches.</td></tr>')+'</tbody></table></div></section>';
      if(role()==="system_admin")byId("certificateYear").register={
        batches,templates,load:item=>certified("get_certificate_batch",{target_batch_id:item.id}),download:downloadIssuedCertificate
      };
      byId("certificateYear").onchange=()=>{local.certificates.yearId=byId("certificateYear").value;renderCertificates();};byId("certificateTypeFilter").onchange=()=>{local.certificates.type=byId("certificateTypeFilter").value;renderCertificates();};
      const openCertificateSettings=()=>{const settings=obj(data?.settings),types=["student_promotion","jhs_completion","teacher_recognition"];openModal("Certificate templates and settings","Configure purpose-specific wording, designed templates, completion settings, and teacher recognition categories.",'<div class="grid two"><section class="panel pad"><h4>School certificate settings</h4><form id="certificateSchoolSettings" class="form-stack"><label class="field"><span>JHS 3 completion class</span><select name="completion_class_id"><option value="">Automatic Basic 9 / JHS 3 detection</option>'+cfg.classes.map(x=>'<option value="'+esc(x.id)+'" '+(String(x.id)===String(settings.completion_class_id||"")?"selected":"")+'>'+esc(x.name)+'</option>').join("")+'</select></label><label class="field"><span>Official footer</span><textarea name="footer_text" rows="3">'+esc(settings.footer_text||"")+'</textarea></label><button class="button primary" type="submit">Save settings</button><p id="certificateSchoolMessage" class="form-message hidden"></p></form></section><section class="panel pad"><h4>Teacher award categories</h4><div class="stack-list">'+categories.map(item=>'<article class="list-card"><div><strong>'+esc(item.name)+'</strong><small>'+esc(item.default_citation||"")+'</small></div></article>').join("")+'</div><form id="newAwardCategory" class="form-stack"><label class="field"><span>New category name</span><input name="name" required></label><label class="field"><span>Default citation</span><textarea name="default_citation" rows="2"></textarea></label><button class="button secondary" type="submit">Add category</button><p id="awardCategoryMessage" class="form-message hidden"></p></form></section></div><section class="panel pad" style="margin-top:16px"><div class="section-title"><div><h4>Purpose-specific certificate templates</h4><p>Each category can use its own wording, colours, and optional landscape PDF or DOCX background.</p></div></div><div class="stack-list">'+types.map(typeCode=>{const item=templates.find(t=>t.certificate_type===typeCode)||{certificate_type:typeCode,title:title(typeCode),subtitle:"",statement_template:"Presented to {{recipient_name}}",footer_text:"",primary_colour:"#0a2f73",accent_colour:"#f1b51c"},hasFile=Boolean(item.storage_path);return '<form class="certificate-template-form list-card" data-certificate-template-type="'+typeCode+'"><input type="hidden" name="id" value="'+esc(item.id||"")+'"><input type="hidden" name="certificate_type" value="'+typeCode+'"><div class="section-title"><div><h5>'+esc(title(typeCode))+'</h5><p>Automatic statement and optional designed background.</p></div><span class="status '+(hasFile?"published":"draft")+'">'+(hasFile?"Uploaded design":"Built-in design")+'</span></div><div class="form-grid"><label class="field"><span>Title</span><input name="title" value="'+esc(item.title||"")+'" required></label><label class="field"><span>Subtitle</span><input name="subtitle" value="'+esc(item.subtitle||"")+'"></label></div><label class="field"><span>Automatic statement template</span><textarea name="statement_template" rows="4" required>'+esc(item.statement_template||"")+'</textarea></label><label class="field"><span>Template footer</span><textarea name="footer_text" rows="2">'+esc(item.footer_text||"")+'</textarea></label><div class="form-grid"><label class="field"><span>Primary colour</span><input type="color" name="primary_colour" value="'+esc(item.primary_colour||"#0a2f73")+'"></label><label class="field"><span>Accent colour</span><input type="color" name="accent_colour" value="'+esc(item.accent_colour||"#f1b51c")+'"></label></div><label class="field"><span>'+(hasFile?"Replace designed template":"Upload designed template")+'</span><input type="file" data-certificate-template-file="'+typeCode+'" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"></label>'+(hasFile?'<div class="template-file-summary"><strong>'+esc(item.original_name||"Uploaded design")+'</strong><span>'+esc(String(item.mime_type||"").includes("pdf")?"PDF":"DOCX")+' • Version '+Number(item.version||1)+'</span></div>':"")+'<div class="button-row"><button class="button primary small" type="submit">Save wording and colours</button><button class="button secondary small" type="button" data-certificate-template-upload="'+typeCode+'">'+(hasFile?"Replace design":"Upload design")+'</button>'+(hasFile?'<button class="button ghost small" type="button" data-certificate-template-download="'+typeCode+'">Download</button><button class="button danger small" type="button" data-certificate-template-remove="'+typeCode+'">Remove design</button>':"")+'</div><p class="form-message hidden" data-certificate-template-message="'+typeCode+'"></p></form>';}).join("")+'</div></section>','<button class="button ghost" id="certificateSettingsClose">Close</button>');
        byId("certificateSettingsClose").onclick=closeModal;
        byId("certificateSchoolSettings").onsubmit=async e=>{e.preventDefault();const b=e.currentTarget.querySelector("button");b.disabled=true;try{await certified("save_certificate_settings",{payload:formValues(e.currentTarget)});notify("Certificate settings saved");}catch(err){showMessage("certificateSchoolMessage",friendly(err));}finally{b.disabled=false;}};
        byId("newAwardCategory").onsubmit=async e=>{e.preventDefault();const b=e.currentTarget.querySelector("button");b.disabled=true;try{await certified("save_teacher_award_category",{payload:formValues(e.currentTarget)});closeModal();notify("Award category added");await renderCertificates();}catch(err){showMessage("awardCategoryMessage",friendly(err));}finally{b.disabled=false;}};
        document.querySelectorAll(".certificate-template-form").forEach(form=>form.onsubmit=async e=>{e.preventDefault();const typeCode=form.dataset.certificateTemplateType,msg=form.querySelector("[data-certificate-template-message]"),b=form.querySelector('button[type="submit"]');b.disabled=true;try{await certified("save_certificate_template",{payload:formValues(form)});notify("Certificate template settings saved");}catch(err){msg.textContent=friendly(err);msg.classList.remove("hidden");}finally{b.disabled=false;}});
        document.querySelectorAll("[data-certificate-template-upload]").forEach(b=>b.onclick=async()=>{const typeCode=b.dataset.certificateTemplateUpload,form=document.querySelector('.certificate-template-form[data-certificate-template-type="'+typeCode+'"]'),file=form.querySelector("[data-certificate-template-file]").files?.[0],msg=form.querySelector("[data-certificate-template-message]");if(!file){msg.textContent="Select a PDF or DOCX design first.";msg.classList.remove("hidden");return;}const mime=file.type||(/\.pdf$/i.test(file.name)?"application/pdf":"application/vnd.openxmlformats-officedocument.wordprocessingml.document");b.disabled=true;try{const uploaded=await api().uploadFile(file,"certificate-templates");await certified("save_certificate_template",{payload:{...formValues(form),storage_path:uploaded.objectKey,original_name:file.name,mime_type:mime,file_size:file.size,checksum:await sha256(file)}});closeModal();notify("Certificate design uploaded");await renderCertificates();}catch(err){msg.textContent=friendly(err);msg.classList.remove("hidden");}finally{b.disabled=false;}});
        document.querySelectorAll("[data-certificate-template-download]").forEach(b=>b.onclick=async()=>{const item=templates.find(t=>t.certificate_type===b.dataset.certificateTemplateDownload);if(!item?.storage_path)return;try{downloadBlob(item.original_name||"certificate-template",await api().downloadFile(item.storage_path));}catch(err){notify("Certificate design not downloaded",friendly(err),"error");}});
        document.querySelectorAll("[data-certificate-template-remove]").forEach(b=>b.onclick=async()=>{if(!await window.EdusentiaConfirm("Remove this uploaded certificate design? Future certificates will use the built-in design."))return;try{await certified("remove_certificate_template_file",{target_certificate_type:b.dataset.certificateTemplateRemove});closeModal();notify("Certificate design removed");await renderCertificates();}catch(err){notify("Certificate design not removed",friendly(err),"error");}});
      };
      byId("certificateSettings")?.addEventListener("click",openCertificateSettings);
      byId("content").querySelectorAll("[data-certificate-batch]").forEach(b=>b.onclick=async()=>{try{const detail=await certified("get_certificate_batch",{target_batch_id:b.dataset.certificateBatch}),batch=detail?.batch||{},certs=arr(detail?.certificates),events=arr(detail?.events),issuedTokens=certs.filter(c=>c.status==="issued"&&c.verification_token&&/^[0-9a-f-]{36}$/i.test(String(c.verification_token))),certificateLinkSection=issuedTokens.length?'<section class="panel pad"><div class="section-title"><h4>Official certificate verification and downloads</h4></div><div class="button-row"><select id="certificateVerifyRecipient" aria-label="Issued certificate">'+issuedTokens.map(c=>'<option value="'+esc(c.verification_token)+'">'+esc(c.recipient_name||c.certificate_number||"Issued certificate")+'</option>').join("")+'</select><button class="button secondary" id="certificateVerifyCopy" type="button">Copy verification link</button><button class="button primary" id="certificateDownloadSingle" type="button">Download certificate PDF</button><button class="button secondary" id="certificateDownloadAll" type="button">Download issued certificates (ZIP)</button></div></section>':"",actions=role()==="system_admin"&&["draft","rejected"].includes(batch.status)?'<button class="button primary" id="certificateSubmitBatch">Submit for Principal approval</button>':role()==="principal"&&batch.status==="submitted"?'<button class="button warning" id="certificateRejectBatch">Reject</button><button class="button primary" id="certificateApproveBatch">Approve all</button>':role()==="system_admin"&&batch.status==="approved"?'<button class="button primary" id="certificateIssueBatch">Issue all</button>':"";openModal(batch.title||"Certificate batch",(batch.type_label||title(batch.certificate_type))+" • "+(batch.academic_year_name||""),'<div class="grid two"><section class="panel pad"><h4>Workflow</h4><div class="detail-grid"><div><span>Status</span><strong>'+esc(title(batch.status))+'</strong></div><div><span>Prepared by</span><strong>'+esc(batch.prepared_by_name||"—")+'</strong></div><div><span>Approved by</span><strong>'+esc(batch.approved_by_name||"—")+'</strong></div><div><span>Issued</span><strong>'+formatDateTime(batch.issued_at)+'</strong></div></div></section><section class="panel pad"><h4>Recipients</h4>'+recordTable(certs,["recipient_name","certificate_number","status","revision_no"])+'</section></div><section class="panel pad"><h4>Immutable certificate history</h4>'+recordTable(events,["created_at","event_type","actor_name","reason"])+'</section>'+certificateLinkSection,'<button class="button ghost" id="certificateBatchClose">Close</button>'+(issuedTokens.length?'<button class="button primary" id="certificateDownloadPrimary" type="button">Download certificate PDF</button>':'')+actions);byId("certificateBatchClose").onclick=closeModal;
      byId("certificateDownloadPrimary")?.addEventListener("click",e=>{const certificate=certs.find(c=>c.status==="issued"&&c.verification_token===byId("certificateVerifyRecipient")?.value);if(certificate)downloadIssuedCertificate(detail,certificate,e.currentTarget);});byId("certificateDownloadSingle")?.addEventListener("click",e=>{const token=byId("certificateVerifyRecipient")?.value;const certificate=certs.find(c=>c.verification_token===token&&c.status==="issued");if(!certificate){notify("Certificate unavailable","Select a valid issued certificate.","warning");return;}downloadIssuedCertificate(detail,certificate,e.currentTarget);});byId("certificateDownloadAll")?.addEventListener("click",e=>downloadIssuedCertificateBatch(detail,e.currentTarget));
      byId("certificateVerifyCopy")?.addEventListener("click",async()=>{
        try{await copyOfficialVerificationLink(byId("certificateVerifyRecipient").value,"certificate",detail.school||{});}
        catch(error){notify("Verification link unavailable",friendly(error),"warning");}
      });const certificateBatchAction=async(buttonId,action,args,successTitle,successBody="")=>{const button=byId(buttonId);if(!button||button.disabled)return;button.disabled=true;try{await certified(action,args);closeModal();notify(successTitle,successBody);await renderCertificates();}catch(error){notify("Certificate workflow not updated",friendly(error),"error");}finally{button.disabled=false;}};byId("certificateSubmitBatch")?.addEventListener("click",()=>certificateBatchAction("certificateSubmitBatch","submit_certificate_batch",{target_batch_id:batch.id},"Certificate batch submitted","Awaiting Principal review."));byId("certificateApproveBatch")?.addEventListener("click",()=>certificateBatchAction("certificateApproveBatch","review_certificate_batch",{target_batch_id:batch.id,decision:"approved",review_note_text:"Approved by Principal"},"Certificate batch approved"));byId("certificateRejectBatch")?.addEventListener("click",async()=>{const note=String(await window.EdusentiaPrompt("Rejection reason")||"").trim();if(note.length<3){notify("Rejection note required","Enter a reason of at least three characters.","warning");return;}await certificateBatchAction("certificateRejectBatch","review_certificate_batch",{target_batch_id:batch.id,decision:"rejected",review_note_text:note},"Certificate batch rejected");});byId("certificateIssueBatch")?.addEventListener("click",()=>certificateBatchAction("certificateIssueBatch","issue_certificate_batch",{target_batch_id:batch.id,target_issue_date:new Date().toISOString().slice(0,10)},"Certificates issued","The immutable certificate records are now issued. PDF files can be generated from their stored snapshot."));}catch(err){notify("Certificate batch unavailable",friendly(err),"error");}});
      byId("newCertificateBatch")?.addEventListener("click",()=>{openModal("Prepare certificate batch","Select the certificate purpose and load recipients who satisfy the eligibility rules.",'<form id="certificateBatchForm" class="form-stack"><div class="form-grid"><label class="field"><span>Certificate type</span><select name="certificate_type" required><option value="student_promotion">Student promotion</option><option value="jhs_completion">JHS 3 Completion</option><option value="teacher_recognition">Teacher recognition</option></select></label><label class="field"><span>Academic year</span><select name="academic_year_id" required>'+options(cfg.years,yearId)+'</select></label><label class="field" id="certificateTermField"><span>Term</span><select name="term_id">'+options(cfg.terms,cfg.terms.find(t=>t.is_active)?.id||"")+'</select></label><label class="field" id="certificateClassField"><span>Class</span><select name="class_id">'+options(cfg.classes,"")+'</select></label><label class="field hidden" id="certificateAwardField"><span>Teacher award category</span><select name="award_category_id"><option value="">Select category</option>'+categories.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.name||"Award")+'</option>').join("")+'</select><small id="certificateAwardHint">'+(categories.length?"Choose an existing recognition category.":"No teacher award categories exist for this school. Create one below before loading recipients.")+'</small><button class="button secondary small" id="certificateAddAwardCategory" type="button">Add teacher award category</button><p class="form-message hidden" id="certificateAwardCreateMessage"></p></label><label class="field full hidden" id="certificateCitationField"><span>Optional personalised citation</span><textarea name="custom_citation" rows="3"></textarea></label><label class="field full"><span>Administrative note</span><textarea name="notes" rows="2"></textarea></label></div><div class="button-row"><button class="button secondary" id="loadCertificateRecipients" type="button">Load eligible recipients</button><button class="button ghost hidden" id="selectCertificateAll" type="button">Select all eligible</button></div><div id="certificateRecipientResults">'+empty("Recipients not loaded. Choose the academic scope, then load eligible recipients.")+'</div><p id="certificateBatchMessage" class="form-message hidden"></p></form>','<button class="button ghost" id="certificateBatchCancel">Cancel</button><button class="button primary" id="createCertificateBatch" disabled>Create batch</button>');const form=byId("certificateBatchForm"),typeSelect=form.elements.certificate_type,termField=byId("certificateTermField"),classField=byId("certificateClassField"),awardField=byId("certificateAwardField"),citationField=byId("certificateCitationField"),sync=()=>{const teacher=typeSelect.value==="teacher_recognition";termField.classList.toggle("hidden",teacher);classField.classList.toggle("hidden",teacher);awardField.classList.toggle("hidden",!teacher);citationField.classList.toggle("hidden",!teacher);form.elements.class_id.required=!teacher;form.elements.award_category_id.required=teacher;};typeSelect.onchange=sync;sync();byId("certificateAddAwardCategory").onclick=async()=>{const name=String(await window.EdusentiaPrompt("Teacher award category name (for example, Excellence in Teaching)")||"").trim();if(!name)return;const button=byId("certificateAddAwardCategory");button.disabled=true;try{await certified("save_teacher_award_category",{payload:{name,default_citation:""}});const latest=await certified("get_certificate_console",{target_academic_year_id:form.elements.academic_year_id.value||null,target_certificate_type:null}),items=arr(latest?.award_categories),select=form.elements.award_category_id;select.innerHTML='<option value="">Select category</option>'+items.map(item=>'<option value="'+esc(item.id)+'">'+esc(item.name||"Award")+'</option>').join("");const saved=items.find(item=>String(item.name).trim().toLowerCase()===name.toLowerCase());if(saved)select.value=String(saved.id);byId("certificateAwardHint").textContent=items.length?"Choose a teacher recognition category.":"No categories returned. Check certificate settings.";notify("Teacher award category saved");}catch(error){showMessage("certificateAwardCreateMessage",friendly(error));}finally{button.disabled=false;}};byId("certificateBatchCancel").onclick=closeModal;byId("loadCertificateRecipients").onclick=async()=>{if(!form.reportValidity())return;const v=formValues(form),b=byId("loadCertificateRecipients");b.disabled=true;try{const result=await certified("list_certificate_eligible_recipients",{target_certificate_type:v.certificate_type,target_academic_year_id:v.academic_year_id,target_term_id:v.term_id||null,target_class_id:v.class_id||null}),rows=arr(result?.rows||result);form.dataset.recipients=JSON.stringify(rows);byId("certificateRecipientResults").innerHTML=rows.length?'<div class="certificate-recipient-results">'+rows.map(item=>'<label class="certificate-recipient-card '+(item.already_issued?"disabled":"")+'"><input type="checkbox" name="certificate_recipient" value="'+esc(item.id)+'" '+(item.already_issued?"disabled":"")+'><span class="certificate-recipient-copy"><strong>'+esc(item.recipient_name||item.full_name||"Recipient")+'</strong><span class="certificate-recipient-meta">'+esc(item.identifier||"")+(item.current_class_name?" • "+esc(item.current_class_name):"")+'</span>'+(item.already_issued?'<span class="form-message">A current certificate already exists.</span>':"")+'</span></label>').join("")+'</div>':empty("No eligible recipients.");const inputs=[...byId("certificateRecipientResults").querySelectorAll('[name="certificate_recipient"]')],syncCount=()=>{byId("createCertificateBatch").disabled=!inputs.some(i=>i.checked)};inputs.forEach(i=>i.onchange=syncCount);byId("selectCertificateAll").classList.toggle("hidden",!inputs.some(i=>!i.disabled));byId("selectCertificateAll").onclick=()=>{inputs.forEach(i=>{if(!i.disabled)i.checked=true});syncCount();};syncCount();}catch(e){showMessage("certificateBatchMessage",friendly(e));}finally{b.disabled=false;}};byId("createCertificateBatch").onclick=async()=>{if(!form.reportValidity())return;const ids=[...form.querySelectorAll('[name="certificate_recipient"]:checked')].map(i=>i.value),v=formValues(form),b=byId("createCertificateBatch");if(!ids.length)return;b.disabled=true;try{if(!templates.some(t=>t.certificate_type===v.certificate_type&&t.active!==false)){const defaults={student_promotion:{name:"Official built-in promotion certificate",title:"Certificate of Promotion",subtitle:"Academic Advancement",statement_template:"This is to certify that {{recipient_name}} has successfully completed {{current_class}} and is promoted to {{next_class}} for the {{academic_year}} academic year."},jhs_completion:{name:"Official built-in completion certificate",title:"Certificate of Completion",subtitle:"Junior High School",statement_template:"This is to certify that {{recipient_name}} has successfully completed {{current_class}} in the {{academic_year}} academic year."},teacher_recognition:{name:"Official built-in teacher recognition certificate",title:"Certificate of Recognition",subtitle:"Excellence in Education",statement_template:"This certificate is presented to {{recipient_name}} in recognition of {{award_category}}. {{custom_citation}}"}};const fallback=defaults[v.certificate_type];if(!fallback)throw new Error("Certificate type is invalid.");await certified("save_certificate_template",{payload:{certificate_type:v.certificate_type,...fallback,footer_text:"Issued by the school administration",primary_colour:"#0a2f73",accent_colour:"#f1b51c"}});notify("Built-in certificate template activated","No active certificate template was configured; the official built-in design has been enabled.");}await certified("create_certificate_batch",{payload:{certificate_type:v.certificate_type,academic_year_id:v.academic_year_id,term_id:v.term_id||"",class_id:v.class_id||"",award_category_id:v.award_category_id||"",custom_citation:v.custom_citation||"",notes:v.notes||""},recipient_ids:ids});closeModal();notify("Certificate batch prepared",ids.length+" recipient"+(ids.length===1?"":"s")+" added.");await renderCertificates();}catch(e){showMessage("certificateBatchMessage",friendly(e));}finally{b.disabled=false;}};});
    }catch(e){byId("content").innerHTML=sectionHead("Certificates","Promotion, completion, and teacher-recognition certificates")+pageError(e);}
  }


  // Issued certificate PDF download. The canonical issued record is read-only.
  // Stored official PDFs are preferred; when absent, render an A4 landscape
  // PDF with the verified token, frozen statement, school logo and audit fields.
  function certificateDownloadName(certificate){
    return idCardFilename(certificate.certificate_number||"Certificate","Certificate")+"_"+idCardFilename(certificate.recipient_name||"Recipient","Recipient")+".pdf";
  }
  // Use the authorized Principal's actual uploaded signature, never a fabricated mark.
  // Follow the certified reference: frozen Principal, batch Principal, then current active signature.
  async function certificatePrincipalSignature(data,certificate){
    const frozen=obj(certificate?.snapshot),candidates=[obj(frozen.principal),obj(data?.principal)];
    const issuedPrincipal=String(obj(frozen.principal).full_name||obj(data?.principal).full_name||"").trim().toLowerCase();
    let lookupError=null;
    try{
      const active=obj(await certified("get_current_principal_signature",{}));
      if(active.signature_path)candidates.push(active);
    }catch(error){lookupError=error;}
    const seen=new Set();let lastError=null;
    for(const principal of candidates){
      const path=String(principal.signature_path||"").trim();
      if(issuedPrincipal&&principal.full_name&&String(principal.full_name).trim().toLowerCase()!==issuedPrincipal)continue;
      if(!path||seen.has(path))continue;
      seen.add(path);
      try{
        const blob=await api().downloadFile(path);
        if(blob.type&&!/^image\/(png|jpeg|webp)$/i.test(blob.type))
          throw new Error("The Principal signature is not a supported image.");
        const image=await idCardBlobImage(blob);
        if(!(image?.naturalWidth||image?.width)||!(image?.naturalHeight||image?.height))
          throw new Error("The Principal signature image could not be decoded.");
        return {image,full_name:String(principal.full_name||"").trim(),signature_path:path};
      }catch(error){lastError=error;}
    }
    if(lastError)
      throw new Error("The Principal signature is configured but could not be loaded: "+friendly(lastError)+". Ask the school System Admin to replace it under Principals if necessary.");
    if(lookupError)
      throw new Error("The Principal signature could not be verified: "+friendly(lookupError));
    throw new Error("No active Principal signature is uploaded. The school System Admin must open Principals and upload a PNG, JPEG, or WebP signature before the certificate can be downloaded.");
  }
  async function certificateDownloadPdf(data,certificate){
    if(!certificate||certificate.status!=="issued")
      throw new Error("Only issued certificates can be downloaded.");
    if(!certificate.certificate_number||!certificate.verification_token)
      throw new Error("The issued certificate is missing its official number or verification token.");
    if(certificate.pdf_storage_path){
      try{
        const stored=await api().downloadFile(certificate.pdf_storage_path);
        if(stored.type==="application/pdf"||String.fromCharCode(...new Uint8Array(await stored.slice(0,5).arrayBuffer()))==="%PDF-")
          return {blob:stored,source:"stored"};
      }catch(_){
        // A missing stored file must not prevent a verified issued certificate download.
      }
    }
    const frozen=obj(certificate.snapshot),school=obj(frozen.school||data.school),template=obj(frozen.template||data.template);
    const signature=await certificatePrincipalSignature(data,certificate);
    const primary=idCardSafeColour(template.primary_colour||school.primary_colour,"#0a2f73");
    const accent=idCardSafeColour(template.accent_colour||school.accent_colour,"#f1b51c");
    const width=1754,height=1240,canvas=document.createElement("canvas");
    canvas.width=width;canvas.height=height;
    const ctx=canvas.getContext("2d");
    if(!ctx)throw new Error("Certificate PDF rendering is unavailable on this device.");
    ctx.fillStyle="#fffdf7";ctx.fillRect(0,0,width,height);
    const wash=ctx.createLinearGradient(0,0,width,height);
    wash.addColorStop(0,"#fff9e9");wash.addColorStop(.55,"#ffffff");wash.addColorStop(1,"#f3f7fc");
    ctx.fillStyle=wash;ctx.fillRect(0,0,width,height);
    ctx.strokeStyle=primary;ctx.lineWidth=20;ctx.strokeRect(30,30,width-60,height-60);
    ctx.strokeStyle=accent;ctx.lineWidth=6;ctx.strokeRect(57,57,width-114,height-114);
    ctx.strokeStyle=primary;ctx.lineWidth=2;ctx.strokeRect(76,76,width-152,height-152);
    ctx.fillStyle=accent;
    for(const [x,y,sx,sy] of [[80,80,1,1],[1674,80,-1,1],[80,1160,1,-1],[1674,1160,-1,-1]]){
      ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+sx*95,y);ctx.lineTo(x,y+sy*95);ctx.closePath();ctx.fill();
    }
    let logo=null;
    try{
      const logoRef=school.logo_url||school.logo_path||window.EdusentiaShell?.state?.boot?.tenant?.logo_url||"";
      logo=await loadImage(await logoPreviewSource(logoRef));
    }catch(_){try{logo=await loadImage(window.EdusentiaShell?.packageSchoolLogo?.()||"assets/school-logo.png");}catch(__){}}
    if(logo)drawImageContain(ctx,logo,782,91,190,170);
    const draw=(value,y,font,color=primary)=>{
      ctx.font=font;ctx.fillStyle=color;ctx.fillText(String(value||""),877,y);
    };
    const fit=(value,initial,min,maxWidth,family="Georgia, serif")=>{
      let size=initial;do{ctx.font="bold "+size+"px "+family;if(ctx.measureText(String(value||"")).width<=maxWidth||size<=min)break;size-=2;}while(true);
      return "bold "+size+"px "+family;
    };
    const schoolName=String(school.school_name||school.name||window.EdusentiaShell?.state?.boot?.tenant?.name||"Issuing school");
    ctx.textAlign="center";
    draw(schoolName.toUpperCase(),300,fit(schoolName.toUpperCase(),45,26,1400));
    draw(String(school.motto||""),345,"italic 24px Georgia, serif","#64748b");
    ctx.fillStyle=accent;ctx.fillRect(502,375,750,5);
    const heading=String(certificate.certificate_title||template.title||"Certificate of Recognition");
    draw(heading,462,fit(heading,66,35,1440));
    draw(String(template.subtitle||data.batch?.type_label||"Official School Certificate"),512,"27px Arial, sans-serif","#58697f");
    draw("THIS CERTIFICATE IS PRESENTED TO",577,"23px Arial, sans-serif","#42516b");
    draw(certificate.recipient_name,666,fit(certificate.recipient_name,69,35,1480));
    ctx.strokeStyle=accent;ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(440,690);ctx.lineTo(1314,690);ctx.stroke();
    const statement=String(certificate.statement_text||"").trim();
    if(!statement)throw new Error("This certificate does not contain its frozen official statement.");
    const wrap=(value,maxWidth)=>{
      const words=value.split(/\s+/).filter(Boolean),lines=[];let line="";
      for(const word of words){
        const next=line?line+" "+word:word;
        if(ctx.measureText(next).width>maxWidth&&line){lines.push(line);line=word;}else line=next;
      }
      if(line)lines.push(line);return lines;
    };
    let lines=[],fontSize=30;
    do{
      ctx.font=fontSize+"px Georgia, serif";lines=wrap(statement,1330);
      if(lines.length<=5)break;
      fontSize-=2;
    }while(fontSize>=21);
    ctx.fillStyle="#263449";ctx.font=fontSize+"px Georgia, serif";
    const lineHeight=fontSize+15,top=752;
    lines.slice(0,6).forEach((line,i)=>ctx.fillText(line,877,top+i*lineHeight));
    const verification=officialDocumentVerificationUrl(certificate.verification_token,"certificate",school);
    const qr=await idCardQrCanvas(verification,170);
    ctx.fillStyle="#fff";ctx.fillRect(1430,900,204,204);
    ctx.drawImage(qr,1447,917,170,170);
    ctx.textAlign="left";
    ctx.font="bold 20px Arial, sans-serif";ctx.fillStyle=primary;
    ctx.fillText("Certificate No.",155,1012);
    ctx.font="20px Arial, sans-serif";ctx.fillStyle="#334155";
    ctx.fillText(String(certificate.certificate_number),155,1044);
    ctx.font="18px Arial, sans-serif";ctx.fillText("Issued: "+String(certificate.issue_date||certificate.issued_at||"").slice(0,10),155,1076);
    const principal=obj(frozen.principal||data.principal),approver=String(signature.full_name||principal.full_name||data.batch?.approved_by_name||"");
    ctx.textAlign="center";
    idCardDrawSignatureOnLine(ctx,signature.image,675,1115,1030,110);
    draw(approver||"Principal",1063,"bold 23px Arial, sans-serif");
    draw("PRINCIPAL / HEAD",1090,"18px Arial, sans-serif","#475569");
    ctx.textAlign="center";draw("Scan to verify current status",1132,"17px Arial, sans-serif","#475569");
    const image=await idCardCanvasBlob(canvas,.96);
    const pdf=await idCardImagesPdf([image],842,595,width,height);
    idCardReleaseCanvas(canvas);
    return {blob:pdf,source:"generated"};
  }
  async function downloadIssuedCertificate(data,certificate,button){
    if(button?.disabled)return;
    if(button)button.disabled=true;
    try{
      const result=await certificateDownloadPdf(data,certificate);
      await downloadBlob(certificateDownloadName(certificate),result.blob);
      notify("Certificate PDF downloaded",result.source==="stored"?"The stored issued certificate was downloaded.":"A verified PDF was generated from the issued record with its QR verification link.","success");
    }catch(error){notify("Certificate PDF unavailable",friendly(error),"error");}
    finally{if(button)button.disabled=false;}
  }
  async function downloadIssuedCertificateBatch(data,button){
    if(button?.disabled)return;
    if(!window.JSZip)throw new Error("Certificate ZIP creation library is unavailable.");
    if(button)button.disabled=true;
    try{
      const issued=arr(data.certificates).filter(c=>c.status==="issued");
      if(!issued.length)throw new Error("There are no issued certificates to download.");
      const zip=new window.JSZip(),manifest=[];
      for(const certificate of issued){
        try{
          const result=await certificateDownloadPdf(data,certificate);
          zip.file(certificateDownloadName(certificate),result.blob);
          manifest.push({number:certificate.certificate_number,status:"included",source:result.source});
        }catch(error){manifest.push({number:certificate.certificate_number,status:"failed",source:friendly(error)});}
      }
      if(!manifest.some(row=>row.status==="included"))throw new Error("No certificate PDFs could be created.");
      zip.file("MANIFEST.txt",manifest.map(row=>[row.number,row.status,row.source].join(" | ")).join("\n"));
      await downloadBlob(idCardFilename(data.batch?.title||"Certificates")+"_Issued_Certificates.zip",
        await zip.generateAsync({type:"blob",compression:"DEFLATE"}));
      notify("Certificate package downloaded",manifest.filter(row=>row.status==="included").length+" issued certificate PDF(s) included.","success");
    }catch(error){notify("Certificate package unavailable",friendly(error),"error");}
    finally{if(button)button.disabled=false;}
  }

  // ID-card issue/expiry date parity release for production.
  // Rendered to the certified reference CR80 front/back contract.
  const ID_CARD_WIDTH=1011,ID_CARD_HEIGHT=638,ID_CARD_A4_WIDTH=2480,ID_CARD_A4_HEIGHT=3508,ID_CARD_BATCH_MAX=50;
  const idCardSignatureCache=new WeakMap();
  function idCardSettingsDefaults(raw={}){return {
    template_code:["classic","modern","minimal"].includes(raw.template_code)?raw.template_code:"modern",
    card_title:String(raw.card_title||"STUDENT ID CARD").slice(0,80),validity_months:Number(raw.validity_months||12),
    show_date_of_birth:raw.show_date_of_birth===true,show_gender:raw.show_gender===true,show_guardian_phone:raw.show_guardian_phone===true,
    show_school_address:raw.show_school_address!==false,show_school_phone:raw.show_school_phone!==false,show_school_email:raw.show_school_email!==false,
    show_principal_signature:raw.show_principal_signature!==false,show_principal_name:raw.show_principal_name!==false,show_principal_title:raw.show_principal_title!==false,
    staff_card_title:String(raw.staff_card_title||"STAFF ID CARD").slice(0,80),staff_validity_months:Number(raw.staff_validity_months||24),
    back_message:String(raw.back_message||"This card remains the property of the school. If found, please return it to the school administration.").slice(0,500)
  }}
  function idCardSafeColour(value,fallback){return /^#[0-9a-f]{6}$/i.test(String(value||""))?String(value):fallback}
  function idCardSchoolName(school={}){return String(school.school_name||school.name||window.EdusentiaShell?.state?.boot?.tenant?.name||"School")}
  function idCardInitials(name){return String(name||"ID").split(/\s+/).filter(Boolean).slice(0,2).map(v=>v[0]?.toUpperCase()||"").join("")||"ID"}
  function idCardFitText(ctx,value,maxWidth,size,minSize=18,weight=700,family="Arial, Helvetica, sans-serif"){let current=size;ctx.font=weight+" "+current+"px "+family;while(current>minSize&&ctx.measureText(String(value||"")).width>maxWidth){current-=1;ctx.font=weight+" "+current+"px "+family}return current}
  function idCardDrawWrapped(ctx,value,x,y,maxWidth,lineHeight,maxLines=3){const words=String(value||"").split(/\s+/);let line="",lines=0;for(const word of words){const test=line?line+" "+word:word;if(ctx.measureText(test).width>maxWidth&&line){ctx.fillText(line,x,y);y+=lineHeight;lines++;line=word;if(lines>=maxLines)return y}else line=test}if(line&&lines<maxLines){ctx.fillText(line,x,y);y+=lineHeight}return y}
  function idCardDrawImageCover(ctx,image,x,y,width,height,staff=false){const scale=Math.max(width/image.width,height/image.height),drawWidth=image.width*scale,drawHeight=image.height*scale,drawX=x+(width-drawWidth)*.5,drawY=y+(height-drawHeight)*(staff?.2:.5);ctx.save();ctx.beginPath();ctx.rect(x,y,width,height);ctx.clip();ctx.drawImage(image,drawX,drawY,drawWidth,drawHeight);ctx.restore()}
  function idCardPreparedSignature(image){if(!image)return null;if(idCardSignatureCache.has(image))return idCardSignatureCache.get(image);try{const width=image.naturalWidth||image.width,height=image.naturalHeight||image.height;if(!width||!height)return image;const source=document.createElement("canvas");source.width=width;source.height=height;const sourceCtx=source.getContext("2d",{willReadFrequently:true});sourceCtx.drawImage(image,0,0,width,height);const pixels=sourceCtx.getImageData(0,0,width,height),data=pixels.data;let minX=width,minY=height,maxX=-1,maxY=-1;for(let y=0;y<height;y++)for(let x=0;x<width;x++){const o=(y*width+x)*4,r=data[o],g=data[o+1],b=data[o+2],a=data[o+3];if(a<=10||(r>246&&g>246&&b>246)){data[o+3]=0;continue}minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y)}if(maxX<minX||maxY<minY){idCardSignatureCache.set(image,image);return image}sourceCtx.putImageData(pixels,0,0);const padding=4,sx=Math.max(0,minX-padding),sy=Math.max(0,minY-padding),sw=Math.min(width-sx,maxX-minX+1+padding*2),sh=Math.min(height-sy,maxY-minY+1+padding*2),cropped=document.createElement("canvas");cropped.width=sw;cropped.height=sh;cropped.getContext("2d").drawImage(source,sx,sy,sw,sh,0,0,sw,sh);idCardSignatureCache.set(image,cropped);return cropped}catch(_){idCardSignatureCache.set(image,image);return image}}
  function idCardDrawSignatureOnLine(ctx,image,left,right,lineY,maxHeight=72){ctx.save();ctx.strokeStyle="#64748b";ctx.lineWidth=1.4;ctx.beginPath();ctx.moveTo(left,lineY);ctx.lineTo(right,lineY);ctx.stroke();if(image){const prepared=idCardPreparedSignature(image),width=prepared.width||image.width,height=prepared.height||image.height;if(width&&height){const scale=Math.min((right-left)*.78/width,maxHeight/height),drawWidth=width*scale,drawHeight=height*scale;ctx.drawImage(prepared,(left+right-drawWidth)/2,lineY-drawHeight+3,drawWidth,drawHeight)}}ctx.restore()}
  function idCardReleaseCanvas(canvas){if(canvas){canvas.width=1;canvas.height=1}}
  function idCardCanvasBlob(canvas,quality=.97){return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error("ID card image could not be encoded")),"image/jpeg",quality))}
  function idCardFilename(value,fallback="id-card"){return String(value||fallback).replace(/[^A-Za-z0-9._-]+/g,"-").replace(/^-+|-+$/g,"").slice(0,100)||fallback}
  const OFFICIAL_VERIFICATION_BASE_URL="https://verify.edusentia.com/";
  function edusentiaVerificationBaseUrl(){
    // The original GitHub Pages / app routes are preserved for printed legacy QR codes.
    // All new public verification links use a separate, read-only hosting origin.
    return OFFICIAL_VERIFICATION_BASE_URL;
  }
  function officialDocumentVerificationUrl(token,kind,school={}){
    const keys={staff:"staffcard",student:"idcard",report:"verify",certificate:"certificate",transcript:"transcript"};
    const queryKey=keys[kind],value=String(token||"").trim();
    if(!queryKey||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value))
      throw new Error("A valid issued document verification reference is required.");
    const url=new URL(edusentiaVerificationBaseUrl());
    url.searchParams.set(queryKey,value);
    const tenant=window.EdusentiaShell?.state?.boot?.tenant||{};
    const code=String(school.tenant_code||school.code||tenant.code||tenant.tenant_code||"").trim().toUpperCase();
    if(/^[A-Z]{3}-\d{6}$/.test(code))url.searchParams.set("school",code);
    return url.toString();
  }
  function idCardVerificationUrl(token,mode,school={}){
    return officialDocumentVerificationUrl(token,mode==="staff"?"staff":"student",school);
  }
  async function copyOfficialVerificationLink(token,kind,school={}){
    const url=officialDocumentVerificationUrl(token,kind,school);
    if(!navigator.clipboard?.writeText){
      if(window.EdusentiaPrompt)await window.EdusentiaPrompt("Select and copy the verification link:",url,{title:"Official verification link",confirmLabel:"Close"});
      else notify("Official verification link",url,"warning");
      return;
    }
    try{
      await navigator.clipboard.writeText(url);
      notify("Official verification link copied","The link opens verify.edusentia.com.","success");
    }catch(_){
      if(window.EdusentiaPrompt)await window.EdusentiaPrompt("Select and copy the verification link:",url,{title:"Official verification link",confirmLabel:"Close"});
      else notify("Official verification link",url,"warning");
    }
  }
  async function idCardBlobImage(blob){const url=URL.createObjectURL(blob);try{return await loadImage(url)}finally{URL.revokeObjectURL(url)}}
  async function idCardAssets(card,mode){const snap=obj(card?.snapshot),person=obj(mode==="staff"?snap.staff:snap.student),school=obj(snap.school),principal=obj(snap.principal);let logo=null,photo=null,signature=null;try{const logoRef=school.logo_url||school.logo_path||window.EdusentiaShell?.state?.boot?.tenant?.logo_url||"";logo=await loadImage(await logoPreviewSource(logoRef))}catch(_){try{logo=await loadImage(window.EdusentiaShell?.packageSchoolLogo?.()||"assets/school-logo.png")}catch(__){}}if(person.photo_url){try{const blob=mode==="staff"?await api().downloadStaffPhoto(person.photo_url):await api().downloadStudentPhoto(person.id||card.student_id,person.photo_url);photo=await idCardBlobImage(blob)}catch(_){}}if(principal.signature_path){try{signature=await idCardBlobImage(await api().downloadFile(principal.signature_path))}catch(_){}}return{logo,photo,signature}}
  async function idCardQrCanvas(value,size=250){if(!window.QRCode)throw new Error("QR rendering library is unavailable. Reload this page and try again.");const host=document.createElement("div");host.className="qr-scratch";document.body.appendChild(host);try{new window.QRCode(host,{text:String(value||""),width:size,height:size,correctLevel:window.QRCode.CorrectLevel.M});await new Promise(resolve=>setTimeout(resolve,90));const rendered=host.querySelector("canvas")||host.querySelector("img");if(!rendered)throw new Error("QR verification code could not be rendered");if(rendered.tagName==="IMG"&&!rendered.complete)await new Promise(resolve=>{rendered.onload=rendered.onerror=resolve;setTimeout(resolve,1000)});const out=document.createElement("canvas");out.width=size;out.height=size;out.getContext("2d").drawImage(rendered,0,0,size,size);return out}finally{host.remove()}}
  async function idCardImagesPdf(jpegBlobs,pageWidth,pageHeight,imageWidth=1240,imageHeight=1754){if(!jpegBlobs?.length)throw new Error("At least one rendered PDF page is required");const images=[];for(const blob of jpegBlobs)images.push(new Uint8Array(await blob.arrayBuffer()));const parts=[],offsets=[0];let length=0;const add=value=>{const bytes=typeof value==="string"?new TextEncoder().encode(value):value;parts.push(bytes);length+=bytes.length};add("%PDF-1.4\n%\xFF\xFF\xFF\xFF\n");const object=(id,body)=>{offsets[id]=length;add(id+" 0 obj\n"+body+"\nendobj\n")};object(1,"<< /Type /Catalog /Pages 2 0 R >>");const pageIds=images.map((_,index)=>3+index*3);object(2,"<< /Type /Pages /Kids ["+pageIds.map(id=>id+" 0 R").join(" ")+"] /Count "+pageIds.length+" >>");images.forEach((jpeg,index)=>{const pageId=3+index*3,imageId=pageId+1,contentId=pageId+2,name="Im"+index;object(pageId,"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 "+pageWidth+" "+pageHeight+"] /Resources << /XObject << /"+name+" "+imageId+" 0 R >> >> /Contents "+contentId+" 0 R >>");offsets[imageId]=length;add(imageId+" 0 obj\n<< /Type /XObject /Subtype /Image /Width "+imageWidth+" /Height "+imageHeight+" /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length "+jpeg.length+" >>\nstream\n");add(jpeg);add("\nendstream\nendobj\n");const content="q\n"+pageWidth+" 0 0 "+pageHeight+" 0 0 cm\n/"+name+" Do\nQ";object(contentId,"<< /Length "+content.length+" >>\nstream\n"+content+"\nendstream")});const totalObjects=2+images.length*3,xref=length;add("xref\n0 "+(totalObjects+1)+"\n0000000000 65535 f \n");for(let i=1;i<=totalObjects;i++)add(String(offsets[i]).padStart(10,"0")+" 00000 n \n");add("trailer\n<< /Size "+(totalObjects+1)+" /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF");return new Blob(parts,{type:"application/pdf"})}
  async function drawParityIdCard(card,mode="student",side="front"){const snap=obj(card?.snapshot),person=obj(mode==="staff"?snap.staff:snap.student),academic=obj(snap.academic),school=obj(snap.school),principal=obj(snap.principal),settings=idCardSettingsDefaults(snap.template||{}),canvas=document.createElement("canvas");canvas.width=ID_CARD_WIDTH;canvas.height=ID_CARD_HEIGHT;const ctx=canvas.getContext("2d"),primary=idCardSafeColour(school.primary_colour,"#0a2f73"),accent=idCardSafeColour(school.accent_colour,"#f1b51c"),verification=idCardVerificationUrl(card.verification_token||snap.card?.verification_token||"",mode,school),assets=await idCardAssets(card,mode),isStaff=mode==="staff",name=person.full_name||card.staff_name||card.student_name||(isStaff?"Staff":"Student"),numberValue=isStaff?(person.staff_no||card.staff_no):(person.admission_no||card.admission_no),schoolName=idCardSchoolName(school);ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.textBaseline="alphabetic";if(settings.template_code==="minimal"){ctx.fillStyle=primary;ctx.fillRect(0,0,22,canvas.height);ctx.fillStyle=accent;ctx.fillRect(22,0,8,canvas.height)}else if(settings.template_code==="classic"){ctx.strokeStyle=primary;ctx.lineWidth=16;ctx.strokeRect(8,8,canvas.width-16,canvas.height-16);ctx.fillStyle=accent;ctx.fillRect(16,104,canvas.width-32,8)}else{ctx.fillStyle=primary;ctx.fillRect(0,0,canvas.width,122);ctx.fillStyle=accent;ctx.fillRect(0,122,canvas.width,13);ctx.fillRect(0,canvas.height-18,canvas.width,18)}if(side==="front"){if(assets.logo)drawImageContain(ctx,assets.logo,46,26,74,74);ctx.fillStyle=settings.template_code==="modern"?"#fff":primary;idCardFitText(ctx,schoolName,650,34,22,800);ctx.fillText(schoolName.toUpperCase(),145,62,650);ctx.font="700 22px Arial";ctx.fillStyle=settings.template_code==="modern"?accent:primary;ctx.fillText((isStaff?settings.staff_card_title:settings.card_title).toUpperCase(),145,96);if(!isStaff&&school.motto){ctx.font="italic 16px Arial";ctx.fillStyle=settings.template_code==="modern"?"#eaf2ff":"#56647a";ctx.fillText(String(school.motto).slice(0,90),145,119,650)}const px=54,py=176,pw=242,ph=316;ctx.fillStyle="#eef3fa";ctx.fillRect(px,py,pw,ph);ctx.strokeStyle="#b9c6d8";ctx.lineWidth=3;ctx.strokeRect(px,py,pw,ph);if(assets.photo)idCardDrawImageCover(ctx,assets.photo,px+(isStaff?0:5),py+(isStaff?0:5),pw-(isStaff?0:10),ph-(isStaff?0:10),isStaff);else{ctx.fillStyle=primary;ctx.font="800 74px Arial";ctx.textAlign="center";ctx.fillText(idCardInitials(name),px+pw/2,py+ph/2+26);ctx.textAlign="left"}let y=196;ctx.fillStyle="#64748b";ctx.font="700 15px Arial";ctx.fillText(isStaff?"STAFF NAME":"STUDENT NAME",330,y);y+=38;ctx.fillStyle="#10213c";idCardFitText(ctx,name,445,34,21,850);ctx.fillText(name,330,y,445);y+=42;const field=(label,value)=>{ctx.fillStyle="#718096";ctx.font="700 14px Arial";ctx.fillText(label,330,y);y+=25;ctx.fillStyle="#132443";idCardFitText(ctx,value||"—",420,23,16,750);ctx.fillText(String(value||"—"),330,y,420);y+=37};if(isStaff){field("STAFF NUMBER",numberValue);field("ROLE",person.role||card.staff_role||card.role_label||title(card.staff_type));if(person.emis_code)field("EMIS CODE",person.emis_code);else if(person.qualification)field("QUALIFICATION",person.qualification);field("ACADEMIC YEAR",academic.academic_year_name||card.academic_year_name)}else{field("ADMISSION NUMBER",numberValue);field("CLASS",academic.class_name||card.class_name);field("ACADEMIC YEAR",academic.academic_year_name||card.academic_year_name);if(settings.show_gender&&person.gender)field("GENDER",person.gender);if(settings.show_date_of_birth&&person.date_of_birth)field("DATE OF BIRTH",formatDate(person.date_of_birth))}const qr=await idCardQrCanvas(verification,230);ctx.fillStyle="#fff";ctx.fillRect(802,350,174,174);ctx.drawImage(qr,811,359,156,156);ctx.fillStyle="#64748b";ctx.font="700 13px Arial";ctx.textAlign="center";ctx.fillText("SCAN TO VERIFY",889,536);ctx.textAlign="left";ctx.fillStyle="#10213c";ctx.font="800 18px monospace";ctx.fillText(card.card_number||snap.card?.card_number||"",54,542,720);ctx.font="600 15px Arial";ctx.fillStyle="#56647a";ctx.fillText("Issued "+formatDate(card.issue_date||snap.card?.issue_date)+"  •  Expires "+formatDate(card.expires_on||snap.card?.expires_on),54,579,720)}else{ctx.fillStyle=primary;ctx.fillRect(0,0,canvas.width,98);ctx.fillStyle="#fff";ctx.font="850 28px Arial";ctx.textAlign="center";ctx.fillText(schoolName.toUpperCase(),canvas.width/2,59,850);ctx.textAlign="left";const qr=await idCardQrCanvas(verification,300),qy=isStaff?150:156;ctx.fillStyle="#fff";ctx.fillRect(62,qy,260,260);ctx.strokeStyle="#d9e0ea";ctx.lineWidth=2;ctx.strokeRect(62,qy,260,260);ctx.drawImage(qr,76,qy+14,232,232);ctx.fillStyle="#132443";ctx.font="850 22px Arial";ctx.fillText(isStaff?"VERIFY THIS STAFF CARD":"VERIFY THIS CARD",364,170);ctx.fillStyle="#56647a";ctx.font="500 17px Arial";idCardDrawWrapped(ctx,isStaff?"Scan the QR code to verify whether this issued staff ID card is valid, expired, revoked, replaced, or permanently removed.":"Scan the QR code to confirm whether this issued student ID card is valid, expired, revoked, or replaced.",364,205,570,25,4);let cy=300;const contact=[];if(settings.show_school_address&&school.address)contact.push(["Address",school.address]);if(settings.show_school_phone&&school.phone)contact.push(["Phone",school.phone]);if(settings.show_school_email&&school.email)contact.push(["Email",school.email]);if(school.website)contact.push(["Website",school.website]);if(!isStaff&&settings.show_guardian_phone&&person.guardian_phone)contact.push(["Guardian contact",person.guardian_phone]);for(const [label,value] of contact.slice(0,4)){ctx.fillStyle="#718096";ctx.font="700 14px Arial";ctx.fillText(label.toUpperCase()+":",364,cy);ctx.fillStyle="#132443";ctx.font="600 16px Arial";ctx.fillText(String(value),485,cy,470);cy+=27}if(settings.show_principal_signature&&(assets.signature||principal.full_name)){idCardDrawSignatureOnLine(ctx,assets.signature,640,936,465,72);ctx.textAlign="center";ctx.fillStyle="#10213c";ctx.font="700 15px Arial";if(settings.show_principal_name&&principal.full_name)ctx.fillText(String(principal.full_name),788,489,300);if(settings.show_principal_title){ctx.fillStyle="#64748b";ctx.font="600 13px Arial";ctx.fillText("Principal's Signature",788,510)}ctx.textAlign="left"}ctx.fillStyle="#334155";ctx.font="500 15px Arial";idCardDrawWrapped(ctx,settings.back_message,62,492,540,22,3);ctx.fillStyle="#64748b";ctx.font="700 13px Arial";ctx.fillText("CARD NUMBER",62,570);ctx.fillStyle="#10213c";ctx.font="800 18px monospace";ctx.fillText(card.card_number||snap.card?.card_number||"",180,570,600);ctx.fillStyle=accent;ctx.fillRect(0,canvas.height-18,canvas.width,18)}return canvas}
  async function createParityIdCardPdf(card,mode){const blobs=[];for(const side of ["front","back"]){const canvas=await drawParityIdCard(card,mode,side);try{blobs.push(await idCardCanvasBlob(canvas,.985))}finally{idCardReleaseCanvas(canvas)}}return idCardImagesPdf(blobs,85.60/25.4*72,53.98/25.4*72,ID_CARD_WIDTH,ID_CARD_HEIGHT)}
  async function createParityIdCardBatchA4Pdf(cards,mode){if(!cards.length)throw new Error("No ID cards are available for batch printing");if(cards.length>ID_CARD_BATCH_MAX)throw new Error("Batch printing is limited to "+ID_CARD_BATCH_MAX+" cards per PDF. Narrow the current filters and try again.");const pages=[];for(let offset=0;offset<cards.length;offset+=10){const group=cards.slice(offset,offset+10);for(const side of ["front","back"]){const sheet=document.createElement("canvas");sheet.width=ID_CARD_A4_WIDTH;sheet.height=ID_CARD_A4_HEIGHT;const ctx=sheet.getContext("2d");ctx.fillStyle="#fff";ctx.fillRect(0,0,sheet.width,sheet.height);const gapX=80,gapY=35,totalW=ID_CARD_WIDTH*2+gapX,totalH=ID_CARD_HEIGHT*5+gapY*4,startX=Math.round((sheet.width-totalW)/2),startY=Math.round((sheet.height-totalH)/2);for(let i=0;i<group.length;i++){const row=Math.floor(i/2),col=i%2,printCol=side==="back"?1-col:col,x=startX+printCol*(ID_CARD_WIDTH+gapX),y=startY+row*(ID_CARD_HEIGHT+gapY),cardCanvas=await drawParityIdCard(group[i],mode,side);ctx.drawImage(cardCanvas,x,y,ID_CARD_WIDTH,ID_CARD_HEIGHT);ctx.strokeStyle="#d8dee8";ctx.lineWidth=2;ctx.strokeRect(x,y,ID_CARD_WIDTH,ID_CARD_HEIGHT);idCardReleaseCanvas(cardCanvas)}try{pages.push(await idCardCanvasBlob(sheet,.97))}finally{idCardReleaseCanvas(sheet)}}await new Promise(resolve=>setTimeout(resolve,15))}return idCardImagesPdf(pages,595.28,841.89,ID_CARD_A4_WIDTH,ID_CARD_A4_HEIGHT)}
  async function previewParityIdCard(card,mode){let front=null,back=null;try{front=await drawParityIdCard(card,mode,"front");back=await drawParityIdCard(card,mode,"back");const frontUrl=front.toDataURL("image/jpeg",.92),backUrl=back.toDataURL("image/jpeg",.92),person=obj(obj(card.snapshot)[mode==="staff"?"staff":"student"]),name=card.staff_name||card.student_name||person.full_name||(mode==="staff"?"Staff":"Student"),prefix=mode==="staff"?"Staff":"Student";idCardReleaseCanvas(front);idCardReleaseCanvas(back);front=back=null;const dialog=openModal(prefix+" ID Card Preview",name+" • "+(card.card_number||""),'<div class="id-card-preview-grid"><figure><img src="'+frontUrl+'" alt="'+prefix+' ID card front"><figcaption>Front</figcaption></figure><figure><img src="'+backUrl+'" alt="'+prefix+' ID card back"><figcaption>Back</figcaption></figure></div>','<button class="button ghost" id="idPreviewClose">Close</button><button class="button primary" id="idPreviewDownload">Download front + back PDF</button>');dialog?.classList.add("wide");dialog?.addEventListener("close",()=>dialog.classList.remove("wide"),{once:true});byId("idPreviewClose").onclick=closeModal;byId("idPreviewDownload").onclick=async()=>{const button=byId("idPreviewDownload");const filename=idCardFilename(card.card_number,prefix.toLowerCase()+"-id")+".pdf",prepared=window.EdusentiaNativeDownloads?.prepareSave(filename,"application/pdf");button.disabled=true;try{const result=await downloadBlob(filename,await createParityIdCardPdf(card,mode),prepared);if(result?.cancelled){notify("Save cancelled","No ID card file was saved.","warning");return}if(!result?.saved)throw new Error(result?.message||"ID card PDF was not saved.");notify("ID card PDF saved","Front and back were saved at CR80 size.")}catch(e){notify("ID card not downloaded",friendly(e),"error")}finally{button.disabled=false}}}catch(e){if(front)idCardReleaseCanvas(front);if(back)idCardReleaseCanvas(back);notify("Preview unavailable",friendly(e),"error")}}

  async function renderIdCards(){
    byId("content").innerHTML=sectionHead("ID Card Management","Professional student and staff cards with QR verification, lifecycle controls, and print-ready issuance")+loading("Loading ID card console");
    try{
      const cfg=await config(),mode=local.idCards.mode||"student",yearId=local.idCards.yearId||cfg.years.find(y=>y.is_active)?.id||cfg.years[0]?.id||"",classId=local.idCards.classId||"",stateFilter=local.idCards.status||"";
      const [student,staff]=await Promise.all([certified("get_id_card_console",{target_academic_year_id:yearId||null,target_class_id:classId||null,target_status:stateFilter||null}),certified("get_staff_id_card_console",{target_staff_type:null,target_status:stateFilter||null})]),data=mode==="staff"?staff:student,cards=arr(data?.cards),stats=obj(data?.stats),settings=obj(data?.settings);
      const statValue=(...keys)=>{for(const key of keys)if(stats[key]!=null)return stats[key];return 0;};
      byId("content").innerHTML=sectionHead("ID Card Management","Professional student and staff cards with QR verification, lifecycle controls, and CR80 printing",'<button class="button outline" id="idCardSettingsButton">Card settings</button><button class="button secondary" id="idCardPrintButton">Download printable A4</button><button class="button primary" id="idCardGenerateButton">Generate '+(mode==="staff"?"staff":"student")+' IDs</button>')+
        '<div class="segmented-tabs id-card-tabs"><button class="'+(mode==="student"?"active":"")+'" data-id-mode="student">Student ID Cards</button><button class="'+(mode==="staff"?"active":"")+'" data-id-mode="staff">Staff ID Cards</button></div>'+
        '<section class="stat-grid"><article class="stat-card"><span class="stat-icon blue">▥</span><div><span>Issued records</span><strong>'+statValue("issued","total","issued_records")+'</strong></div></article><article class="stat-card"><span class="stat-icon green">✓</span><div><span>Active</span><strong>'+statValue("active")+'</strong></div></article><article class="stat-card"><span class="stat-icon gold">⌛</span><div><span>Expired</span><strong>'+statValue("expired")+'</strong></div></article><article class="stat-card"><span class="stat-icon purple">↻</span><div><span>Revoked / replaced</span><strong>'+(Number(statValue("revoked"))+Number(statValue("replaced")))+'</strong></div></article></section>'+
        '<section class="panel"><div class="toolbar"><select id="idCardYear">'+options(cfg.years,yearId)+'</select>'+(mode==="student"?'<select id="idCardClass"><option value="">All classes</option>'+cfg.classes.map(x=>'<option value="'+esc(x.id)+'" '+(String(x.id)===String(classId)?"selected":"")+'>'+esc(x.name||"Class")+'</option>').join("")+'</select>':"")+'<select id="idCardStatus"><option value="">All statuses</option>'+["active","expired","revoked","replaced"].map(v=>'<option value="'+v+'" '+(v===stateFilter?"selected":"")+'>'+esc(title(v))+'</option>').join("")+'</select><div class="id-card-template-chip">Template: <strong>'+esc(title(settings.template_code||"modern"))+'</strong> • '+esc(settings.validity_months||settings.staff_validity_months||12)+' month validity</div></div><div class="table-wrap"><table><thead><tr><th>'+(mode==="staff"?"Staff":"Student")+'</th><th>'+(mode==="staff"?"Role / type":"Class / year")+'</th><th>Card number</th><th>Issue / expiry</th><th>Status</th><th>Revision</th><th>Actions</th></tr></thead><tbody>'+(cards.length?cards.map(card=>'<tr><td><div class="cell-copy"><strong>'+esc(card.staff_name||card.student_name||card.full_name||"")+'</strong><small>'+esc(card.staff_no||card.admission_no||"")+'</small></div></td><td>'+esc(mode==="staff"?(card.role_label||card.staff_type||""):(card.class_name||""))+'<small class="table-subtext">'+esc(card.academic_year_name||"")+'</small></td><td><code>'+esc(card.card_number||"—")+'</code></td><td>'+formatDate(card.issue_date)+'<small class="table-subtext">Expires '+formatDate(card.expires_on)+'</small></td><td>'+status(card.status||"active")+'</td><td>R'+Number(card.revision_no||1)+'</td><td><div class="table-actions"><button class="button ghost small" data-id-preview="'+esc(card.id)+'">Preview</button>'+((card.status||"active")==="active"?'<button class="button secondary small" data-id-replace="'+esc(card.id)+'">Replace</button><button class="button warning small" data-id-revoke="'+esc(card.id)+'">Revoke</button>':'')+(['revoked','replaced'].includes(String(card.status||""))?'<button class="button danger small" data-id-delete="'+esc(card.id)+'">Delete</button>':'')+'</div></td></tr>').join(""):'<tr><td colspan="7">No ID cards in this filter.</td></tr>')+'</tbody></table></div></section>';
      byId("content").querySelectorAll("[data-id-mode]").forEach(b=>b.onclick=()=>{local.idCards.mode=b.dataset.idMode;renderIdCards();});byId("idCardYear").onchange=()=>{local.idCards.yearId=byId("idCardYear").value;renderIdCards();};byId("idCardClass")?.addEventListener("change",()=>{local.idCards.classId=byId("idCardClass").value;renderIdCards();});byId("idCardStatus").onchange=()=>{local.idCards.status=byId("idCardStatus").value;renderIdCards();};
      const cardById=id=>cards.find(card=>String(card.id)===String(id));
      const printButton=byId("idCardPrintButton");
      if(role()==="system_admin")printButton.register={
        student,staff,mode,settings,reset:()=>{local.idCards={mode};renderIdCards();},
        photo:async(card,kind)=>{
          const p=card.snapshot?.[kind];
          if(!p?.photo_url)return;
          const blob=kind==="staff"?await api().downloadStaffPhoto(p.photo_url):await api().downloadStudentPhoto(p.id||card.student_id,p.photo_url);
          return idCardBlobImage(blob);
        },
        artwork:async(card,kind)=>{
          const snap=card.snapshot||{},token=card.verification_token||snap.card?.verification_token;
          const assets=await idCardAssets({...card,snapshot:{...snap,principal:{}}},kind);
          if(token)try{assets.qr=await idCardQrCanvas(idCardVerificationUrl(token,kind,snap.school),180);}catch{}
          return assets;
        },
        preview:previewParityIdCard
      };
      byId("idCardPrintButton").onclick=async()=>{const button=byId("idCardPrintButton"),eligible=cards.filter(card=>["active","expired"].includes(String(card.computed_status||card.status||"active"))&&(!button.inPrintSet||button.inPrintSet(card)));if(!eligible.length){notify("No ID cards to print","Generate cards or adjust the current status filter first.","warning");return}const filename=(mode==="staff"?"staff":"student")+"-id-cards-"+idCardFilename(yearId||"school")+".pdf",prepared=window.EdusentiaNativeDownloads?.prepareSave(filename,"application/pdf");button.disabled=true;const original=button.textContent;button.textContent="Preparing PDF…";try{const pdf=await createParityIdCardBatchA4Pdf(eligible,mode);const result=await downloadBlob(filename,pdf,prepared);if(result?.cancelled){notify("Save cancelled","No printable ID card file was saved.","warning");return}if(!result?.saved)throw new Error(result?.message||"Printable ID cards were not saved.");notify("Printable ID cards saved",eligible.length+" card"+(eligible.length===1?"":"s")+" saved as duplex A4 front/back sheets.")}catch(e){notify("Batch PDF not created",friendly(e),"error")}finally{button.disabled=false;button.textContent=original}};
      byId("content").querySelectorAll("[data-id-preview]").forEach(button=>button.onclick=async()=>{const card=cardById(button.dataset.idPreview);if(!card)return;button.disabled=true;try{await previewParityIdCard(card,mode)}finally{button.disabled=false}});
      byId("content").querySelectorAll("[data-id-replace]").forEach(b=>b.onclick=async()=>{const card=cardById(b.dataset.idReplace),reason=await window.EdusentiaPrompt("Reason for replacing "+(card?.card_number||"this card")+":","Lost or damaged card")||"";if(reason.trim().length<5)return;try{await certified(mode==="staff"?"replace_staff_id_card":"replace_student_id_card",{target_card_id:b.dataset.idReplace,reason_text:reason.trim(),target_issue_date:new Date().toISOString().slice(0,10),target_expires_on:null});notify("ID card replaced");await renderIdCards();}catch(e){notify("ID card not replaced",friendly(e),"error");}});
      byId("content").querySelectorAll("[data-id-revoke]").forEach(b=>b.onclick=async()=>{const reason=await window.EdusentiaPrompt("Reason for revoking this ID card:","")||"";if(reason.trim().length<5)return;try{await certified(mode==="staff"?"revoke_staff_id_card":"revoke_student_id_card",{target_card_id:b.dataset.idRevoke,reason_text:reason.trim()});notify("ID card revoked");await renderIdCards();}catch(e){notify("ID card not revoked",friendly(e),"error");}});
      byId("content").querySelectorAll("[data-id-delete]").forEach(b=>b.onclick=async()=>{const reason=await window.EdusentiaPrompt("Reason for permanently deleting this revoked/replaced card:","")||"";if(reason.trim().length<5)return;const word=await window.EdusentiaPrompt("Type DELETE to confirm permanent deletion:","")||"";if(word.trim().toUpperCase()!=="DELETE")return;try{await certified(mode==="staff"?"delete_staff_id_card_permanently":"delete_student_id_card_permanently",{target_card_id:b.dataset.idDelete,reason_text:reason.trim(),confirmation_text:"DELETE"});notify("ID card deleted permanently");await renderIdCards();}catch(e){notify("ID card not deleted",friendly(e),"error");}});
      byId("idCardSettingsButton").onclick=()=>{const cfgSettings={template_code:settings.template_code||"modern",validity_months:Number(settings.validity_months||12),staff_validity_months:Number(settings.staff_validity_months||12),card_title:settings.card_title||"STUDENT ID CARD",staff_card_title:settings.staff_card_title||"STAFF ID CARD",back_message:settings.back_message||""};openModal("ID Card Settings","Controlled templates keep student and staff cards consistent across web and print.",'<form id="idCardSettingsForm" class="form-stack"><div class="form-grid"><label class="field"><span>Template</span><select name="template_code">'+["modern","classic","minimal"].map(v=>'<option value="'+v+'" '+(cfgSettings.template_code===v?"selected":"")+'>'+title(v)+'</option>').join("")+'</select></label><label class="field"><span>Student validity (months)</span><input name="validity_months" type="number" min="1" max="60" value="'+cfgSettings.validity_months+'" required></label><label class="field"><span>Student card title</span><input name="card_title" value="'+esc(cfgSettings.card_title)+'" required></label><label class="field"><span>Staff validity (months)</span><input name="staff_validity_months" type="number" min="1" max="60" value="'+cfgSettings.staff_validity_months+'" required></label><label class="field full"><span>Staff card title</span><input name="staff_card_title" value="'+esc(cfgSettings.staff_card_title)+'" required></label><label class="field full"><span>Back-of-card message</span><textarea name="back_message" rows="3">'+esc(cfgSettings.back_message)+'</textarea></label></div><p id="idCardSettingsMessage" class="form-message hidden"></p></form>','<button class="button ghost" id="idCardSettingsCancel">Cancel</button><button class="button primary" id="idCardSettingsSave">Save settings</button>');byId("idCardSettingsCancel").onclick=closeModal;byId("idCardSettingsSave").onclick=async()=>{const form=byId("idCardSettingsForm"),v=formValues(form),b=byId("idCardSettingsSave");b.disabled=true;try{await certified("save_id_card_settings",{payload:{...settings,...v,validity_months:Number(v.validity_months),staff_validity_months:Number(v.staff_validity_months)}});closeModal();notify("ID card settings saved");await renderIdCards();}catch(e){showMessage("idCardSettingsMessage",friendly(e));}finally{b.disabled=false;}};};
      byId("idCardGenerateButton").onclick=async()=>{if(mode==="student"){if(!yearId)return notify("Academic year required","","error");{const issueDate=new Date().toISOString().slice(0,10),expiresOn=addMonthsToDate(issueDate,Number(settings.validity_months||12));openModal("Generate Student ID Cards","Choose a class and select learners without an active card.",'<form id="studentIdGenerateForm" class="form-stack"><div class="form-grid"><label class="field"><span>Class</span><select name="class_id" required>'+options(cfg.classes,classId)+'</select></label><label class="field"><span>Issue date</span><input type="date" name="issue_date" value="'+issueDate+'" required></label><label class="field"><span>Expiry date</span><input type="date" name="expires_on" value="'+expiresOn+'" required></label><label class="field"><span>Search</span><input name="search_text" placeholder="Name or admission number"></label></div><div class="button-row"><button class="button secondary" id="studentIdLoad" type="button">Load candidates</button><button class="button ghost hidden" id="studentIdSelectAll" type="button">Select all available</button></div><div id="studentIdCandidates">'+empty("Candidates not loaded.")+'</div><p id="studentIdMessage" class="form-message hidden"></p></form>','<button class="button ghost" id="studentIdCancel">Cancel</button><button class="button primary" id="studentIdIssue" disabled>Issue cards</button>');const form=byId("studentIdGenerateForm");form.elements.issue_date.onchange=()=>{form.elements.expires_on.value=addMonthsToDate(form.elements.issue_date.value,Number(settings.validity_months||12));};byId("studentIdCancel").onclick=closeModal;byId("studentIdLoad").onclick=async()=>{if(!form.elements.class_id.value)return;const b=byId("studentIdLoad");b.disabled=true;try{const rows=arr(await certified("list_id_card_candidates",{target_academic_year_id:yearId,target_class_id:form.elements.class_id.value,search_text:form.elements.search_text.value||null}));byId("studentIdCandidates").innerHTML=rows.length?'<div class="table-wrap"><table><thead><tr><th></th><th>Student</th><th>Class</th><th>Current card</th></tr></thead><tbody>'+rows.map(r=>'<tr><td><input type="checkbox" name="student_id" value="'+esc(r.student_id)+'" '+(r.active_card_id?"disabled":"")+'></td><td><strong>'+esc(r.full_name)+'</strong><small class="table-subtext">'+esc(r.admission_no||"")+'</small></td><td>'+esc(r.class_name||"")+'</td><td>'+esc(r.active_card_number||"Available")+'</td></tr>').join("")+'</tbody></table></div>':empty("No candidates found.");const inputs=[...form.querySelectorAll('[name="student_id"]')],sync=()=>byId("studentIdIssue").disabled=!inputs.some(i=>i.checked);inputs.forEach(i=>i.onchange=sync);byId("studentIdSelectAll").classList.toggle("hidden",!inputs.some(i=>!i.disabled));byId("studentIdSelectAll").onclick=()=>{inputs.forEach(i=>{if(!i.disabled)i.checked=true});sync();};sync();}catch(e){showMessage("studentIdMessage",friendly(e));}finally{b.disabled=false;}};byId("studentIdIssue").onclick=async()=>{const ids=[...form.querySelectorAll('[name="student_id"]:checked')].map(i=>i.value),b=byId("studentIdIssue");if(!ids.length||!form.reportValidity())return;b.disabled=true;try{await certified("issue_student_id_cards",{target_academic_year_id:yearId,target_class_id:form.elements.class_id.value,target_student_ids:ids,target_issue_date:form.elements.issue_date.value,target_expires_on:form.elements.expires_on.value||null});closeModal();notify("Student ID cards issued",ids.length+" card"+(ids.length===1?"":"s")+" created.");await renderIdCards();}catch(e){showMessage("studentIdMessage",friendly(e));}finally{b.disabled=false;}};}}else{const issueDate=new Date().toISOString().slice(0,10),expiresOn=addMonthsToDate(issueDate,Number(settings.staff_validity_months||24));openModal("Generate Staff ID Cards","Select active teachers and Principals without an active card.",'<form id="staffIdGenerateForm" class="form-stack"><div class="form-grid"><label class="field"><span>Academic year</span><select name="academic_year_id" required>'+options(cfg.years,yearId)+'</select></label><label class="field"><span>Staff type</span><select name="staff_type"><option value="">Teachers and Principals</option><option value="teacher">Teachers</option><option value="principal">Principals</option></select></label><label class="field"><span>Issue date</span><input type="date" name="issue_date" value="'+issueDate+'" required></label><label class="field"><span>Expiry date</span><input type="date" name="expires_on" value="'+expiresOn+'" required></label><label class="field"><span>Search</span><input name="search_text" placeholder="Name or staff number"></label></div><div class="button-row"><button class="button secondary" id="staffIdLoad" type="button">Load candidates</button><button class="button ghost hidden" id="staffIdSelectAll" type="button">Select all available</button></div><div id="staffIdCandidates">'+empty("Candidates not loaded.")+'</div><p id="staffIdMessage" class="form-message hidden"></p></form>','<button class="button ghost" id="staffIdCancel">Cancel</button><button class="button primary" id="staffIdIssue" disabled>Issue cards</button>');const form=byId("staffIdGenerateForm");form.elements.issue_date.onchange=()=>{form.elements.expires_on.value=addMonthsToDate(form.elements.issue_date.value,Number(settings.staff_validity_months||24));};byId("staffIdCancel").onclick=closeModal;byId("staffIdLoad").onclick=async()=>{const b=byId("staffIdLoad");b.disabled=true;try{const rows=arr(await certified("list_staff_id_card_candidates",{target_staff_type:form.elements.staff_type.value||null,search_text:form.elements.search_text.value||null}));byId("staffIdCandidates").innerHTML=rows.length?'<div class="table-wrap"><table><thead><tr><th></th><th>Staff</th><th>Role</th><th>Current card</th></tr></thead><tbody>'+rows.map(r=>'<tr><td><input type="checkbox" name="staff_key" value="'+esc(r.staff_key)+'" '+(r.active_card_id?"disabled":"")+'></td><td><strong>'+esc(r.full_name)+'</strong><small class="table-subtext">'+esc(r.staff_no||r.secondary_id||"")+'</small></td><td>'+esc(r.role_label||title(r.staff_type))+'</td><td>'+esc(r.active_card_number||"Available")+'</td></tr>').join("")+'</tbody></table></div>':empty("No candidates found.");const inputs=[...form.querySelectorAll('[name="staff_key"]')],sync=()=>byId("staffIdIssue").disabled=!inputs.some(i=>i.checked);inputs.forEach(i=>i.onchange=sync);byId("staffIdSelectAll").classList.toggle("hidden",!inputs.some(i=>!i.disabled));byId("staffIdSelectAll").onclick=()=>{inputs.forEach(i=>{if(!i.disabled)i.checked=true});sync();};sync();}catch(e){showMessage("staffIdMessage",friendly(e));}finally{b.disabled=false;}};byId("staffIdIssue").onclick=async()=>{const keys=[...form.querySelectorAll('[name="staff_key"]:checked')].map(i=>i.value),b=byId("staffIdIssue");if(!keys.length||!form.reportValidity())return;b.disabled=true;try{await certified("issue_staff_id_cards",{target_academic_year_id:form.elements.academic_year_id.value,target_staff_keys:keys,target_issue_date:form.elements.issue_date.value,target_expires_on:form.elements.expires_on.value||null});closeModal();notify("Staff ID cards issued",keys.length+" card"+(keys.length===1?"":"s")+" created.");await renderIdCards();}catch(e){showMessage("staffIdMessage",friendly(e));}finally{b.disabled=false;}};}};
    }catch(e){byId("content").innerHTML=sectionHead("ID Card Management","Professional student and staff cards with QR verification, lifecycle controls, and print-ready issuance")+pageError(e);}
  }

  async function renderInsights(){
    byId("content").innerHTML=sectionHead("Academic Insights","Privacy-aware class, subject, attendance, and report-completion trends")+loading("Loading academic insights");
    try{
      const c=await config(),termId=local.insights.termId||c.terms.find(x=>x.is_active)?.id||c.terms[0]?.id||"",classId=local.insights.classId||"";local.insights.termId=termId;
      const data=termId?await certified("academic_analytics",{target_term_id:termId,target_class_id:classId||null}):{},summary=obj(data?.summary),subjects=arr(data?.subjects),classes=arr(data?.classes),classOptions='<option value="">All authorised classes</option>'+c.classes.map(r=>'<option value="'+esc(r.id||"")+'" '+(String(r.id||"")===String(classId)?"selected":"")+'>'+esc(r.name||r.label||r.id)+'</option>').join("");
      byId("content").innerHTML=sectionHead("Academic Insights","Privacy-aware class, subject, attendance, and report-completion trends",'<button class="button secondary" id="insightsExport" type="button" '+(termId?"":"disabled")+'>Export summary</button>')+
        (!termId?'<div class="template-information warning"><strong>No academic term is configured</strong><span>Insights will become available after an academic term is created.</span></div>':"")+
        '<section class="panel pad"><div class="form-grid"><label class="field"><span>Term</span><select id="insightsTerm" '+(termId?"":"disabled")+'>'+options(c.terms,termId)+'</select></label><label class="field"><span>Class</span><select id="insightsClass" '+(termId?"":"disabled")+'>'+classOptions+'</select></label></div></section>'+
        '<section class="stat-grid maturity-stat-grid" style="margin-top:18px"><article class="stat-card"><span class="stat-icon blue">◉</span><div><span>Students</span><strong>'+Number(summary.students||0)+'</strong></div></article><article class="stat-card"><span class="stat-icon purple">▤</span><div><span>Reports</span><strong>'+Number(summary.reports||0)+'</strong></div></article><article class="stat-card"><span class="stat-icon gold">%</span><div><span>Average</span><strong>'+Number(summary.average||0).toFixed(1)+'%</strong></div></article><article class="stat-card"><span class="stat-icon green">✓</span><div><span>Attendance</span><strong>'+Number(summary.attendance_rate||0).toFixed(1)+'%</strong></div></article></section>'+
        '<div class="grid two maturity-grid" style="margin-top:18px"><section class="panel pad"><div class="section-title"><h4>Subject performance</h4></div>'+(subjects.length?'<div class="bar-list analytics-bars">'+subjects.map(item=>'<div class="bar-item"><label><strong>'+esc(item.subject_name||"Subject")+'</strong><small>'+Number(item.scored||0)+' records • '+Number(item.lowest||0).toFixed(1)+'–'+Number(item.highest||0).toFixed(1)+'</small></label><div class="bar-track"><span style="width:'+Math.min(100,Math.max(0,Number(item.average||0)))+'%"></span></div><b>'+Number(item.average||0).toFixed(1)+'%</b></div>').join("")+'</div>':empty("No subject results"))+'</section><section class="panel pad"><div class="section-title"><h4>Class overview</h4></div>'+(classes.length?'<div class="table-wrap"><table><thead><tr><th>Class</th><th>Students</th><th>Average</th><th>Attendance</th><th>Published</th></tr></thead><tbody>'+classes.map(item=>'<tr><td>'+esc(item.class_name||"Class")+'</td><td>'+Number(item.students||0)+'</td><td>'+Number(item.average||0).toFixed(1)+'%</td><td>'+Number(item.attendance_rate||0).toFixed(1)+'%</td><td>'+Number(item.published||0)+'</td></tr>').join("")+'</tbody></table></div>':empty("No class analytics"))+'</section></div>';
      byId("insightsTerm")?.addEventListener("change",()=>{local.insights.termId=byId("insightsTerm").value;renderInsights();});
      byId("insightsClass")?.addEventListener("change",()=>{local.insights.classId=byId("insightsClass").value;renderInsights();});
      byId("insightsExport")?.addEventListener("click",()=>{const cell=v=>'"'+String(v??"").replaceAll('"','""')+'"',lines=["class,students,average,attendance_rate,published",...classes.map(item=>[item.class_name,item.students,item.average,item.attendance_rate,item.published].map(cell).join(","))];downloadBlob("academic-insights.csv",new Blob([lines.join("\n")],{type:"text/csv;charset=utf-8"}),{reportTitle:"Academic insights"});});
    }catch(e){byId("content").innerHTML=sectionHead("Academic Insights","Privacy-aware class, subject, attendance, and report-completion trends")+pageError(e);}
  }

  async function renderChildren(){
    byId("content").innerHTML=sectionHead("My Children","Published academic records for linked children")+loading("Loading linked children");
    try{const data=await certified("list_my_children_reports",{});byId("content").innerHTML=sectionHead("My Children","Published academic records for linked children")+objectPanels(data);}
    catch(e){byId("content").innerHTML=sectionHead("My Children","Published academic records for linked children")+pageError(e);}
  }

  async function renderUsers(){
    // Do not create action IDs on the loading header: sticky-banner docking
    // retains it briefly while the asynchronous directory request completes.
    byId("content").innerHTML=sectionHead("Users and Access","Accounts, credentials, roles, classes, and security")+loading("Loading users");
    try{
      const [data,guardianDirectory,portalGuardians]=await Promise.all([
        certified("list_profiles_with_access",{}),
        api().guardianAccountRecords(),
        certified("list_guardian_portal_accounts",{search_text:""})
      ]);
      const profiles=arr(data?.profiles||firstArray(data)),guardians=arr(guardianDirectory?.rows),students=arr(data?.student_records),accountants=arr(data?.accountant_records),classes=arr(data?.classes),portalGuardianRows=arr(portalGuardians?.rows||portalGuardians);
      local.users.data=data;local.users.guardians=guardians;local.users.portalGuardians=portalGuardianRows;local.users.search="";local.users.role="";local.users.status="";
      const currentUserId=()=>String(window.EdusentiaShell?.state?.session?.user?.id||"");
      const roleOptions=["system_admin","principal","class_teacher","subject_teacher","parent_guardian","accountant","student"].filter(r=>r!=="student"||window.EdusentiaShell?.state?.boot?.tenant?.institution_type==="senior_high");
      const childSummary=g=>{const children=arr(g?.children);return children.length?children.slice(0,3).map(x=>(x.student_name||"Student")+(x.class_name?" ("+x.class_name+")":"")).concat(children.length>3?["+"+(children.length-3)+" more"]:[]).join(", "):"No linked active student";};
      byId("content").innerHTML=sectionHead("Users and Access","Accounts, credentials, roles, classes, and security",'<button class="button secondary" id="userCredentials">Credentials</button><button class="button primary" id="userAdd">Create user</button>')+
        '<section class="panel eds-users-directory"><div class="toolbar eds-users-toolbar"><label class="search"><input id="userSearch" type="search" placeholder="Search name or email" aria-label="Search school users by name or email"></label><select id="userRoleFilter" aria-label="Filter school users by role"><option value="">All roles</option>'+roleOptions.map(r=>'<option value="'+r+'">'+esc(ROLE_LABELS[r]||title(r))+'</option>').join("")+'</select><select id="userStatusFilter" aria-label="Filter school users by account status"><option value="">All accounts</option><option value="active">Active</option><option value="inactive">Inactive</option></select></div><div id="userResults" role="region" aria-label="School user directory" tabindex="0"></div><footer class="eds-users-directory-footer"><small id="userDirectoryCount" role="status" aria-live="polite"></small><span>Scroll down to view more users. No horizontal scrolling required.</span></footer></section>';
      const renderClassAccess=items=>{
        const access=arr(items);
        if(!access.length)return "School role";
        const chip=a=>'<span class="chip">'+esc(a.class_name||"Class")+(a.subject_name?" • "+esc(a.subject_name):"")+'</span>';
        if(access.length<=2)return '<div class="chip-list">'+access.map(chip).join("")+'</div>';
        // Keep large teaching allocations compact; expanding the row shows
        // every assignment without a horizontal scrollbar or data loss.
        return '<details class="eds-user-access-details"><summary><span class="chip-list">'+access.slice(0,1).map(chip).join("")+'</span><span class="eds-user-access-more">+'+(access.length-1)+' more</span></summary><div class="chip-list eds-user-access-all">'+access.map(chip).join("")+'</div></details>';
      };
      const renderRows=()=>{
        const q=(byId("userSearch")?.value||"").trim().toLowerCase(),rf=byId("userRoleFilter")?.value||"",sf=byId("userStatusFilter")?.value||"";
        const rows=profiles.filter(u=>(!q||((u.full_name||"")+" "+(u.email||"")+" "+(u.phone||"")).toLowerCase().includes(q))&&(!rf||u.role===rf)&&(!sf||(sf==="active"?u.active!==false:u.active===false)));
        byId("userResults").innerHTML=rows.length?'<div class="table-wrap"><table class="eds-users-responsive-grid"><thead><tr><th>User</th><th>Role</th><th>Account</th><th>MFA</th><th>Password</th><th>Class Access</th><th>Last Seen</th><th></th></tr></thead><tbody>'+rows.map(u=>'<tr><td><div class="cell-copy"><strong>'+esc(u.full_name||"Unnamed user")+'</strong><small>'+esc(u.email||u.phone||"")+(u.staff_no?" • "+esc(u.staff_no):"")+'</small></div></td><td>'+esc(ROLE_LABELS[u.role]||title(u.role))+'</td><td>'+(u.active!==false?'<span class="status published">Active</span>':'<span class="status withdrawn">Inactive</span>')+'</td><td>'+(u.mfa_required?'<span class="status approved">'+(["parent_guardian","principal","class_teacher","subject_teacher","teacher"].includes(u.role)?"Enabled":"Required")+'</span>':'<span class="status draft">Optional</span>')+'</td><td>'+(u.must_change_password?'<span class="status withdrawn">Change required</span>':'<span class="status published">Current</span>')+'</td><td>'+renderClassAccess(u.access)+'</td><td>'+formatDateTime(u.last_seen_at||u.last_sign_in_at)+'</td><td><div class="table-actions"><button class="button ghost small" data-user-edit="'+esc(u.id)+'">Edit</button><button class="button secondary small" data-user-reset="'+esc(u.id)+'">Reset password</button><button class="button ghost small eds-user-details-toggle" type="button" aria-expanded="false" data-user-toggle="'+esc(u.id)+'">More details</button>'+(String(u.id)!==currentUserId()&&u.role!=="accountant"?'<button class="button danger small" data-user-delete="'+esc(u.id)+'">Delete</button>':"")+'</div></td></tr>').join("")+'</tbody></table></div>':empty("No users found");
        byId("userDirectoryCount").textContent="Showing "+rows.length+" of "+profiles.length+" school users";
        byId("userResults").querySelectorAll("[data-user-edit]").forEach(b=>b.onclick=()=>openUserEditor(b.dataset.userEdit));
        byId("userResults").querySelectorAll("[data-user-reset]").forEach(b=>b.onclick=()=>openUserPasswordReset(b.dataset.userReset));
        byId("userResults").querySelectorAll("[data-user-delete]").forEach(b=>b.onclick=()=>deleteUserAccount(b.dataset.userDelete));
        byId("userResults").querySelectorAll("[data-user-toggle]").forEach(b=>b.onclick=()=>{
          const row=b.closest("tr");if(!row)return;
          const expanded=row.classList.toggle("eds-user-row-expanded");
          b.setAttribute("aria-expanded",String(expanded));
          b.textContent=expanded?"Less details":"More details";
        });
      };
      const staffForRole=(roleName,userId="")=>{
        const source=roleName==="principal"?arr(data?.headteacher_records):roleName==="accountant"?accountants:["class_teacher","subject_teacher"].includes(roleName)?arr(data?.teacher_records):[];
        return source.filter(x=>!x.profile_id||String(x.profile_id)===String(userId));
      };
      const directoryRecordFor=(roleName,userId)=>{
        if(roleName==="parent_guardian")return guardians.find(x=>String(x.auth_user_id||"")===String(userId||""));
        if(roleName==="student")return students.find(x=>String(x.profile_id||"")===String(userId||""));
        if(roleName==="accountant")return accountants.find(x=>String(x.profile_id||"")===String(userId||""));
        return null;
      };
      const showCreatedCredentials=(result,password,displayName,phone,roleName)=>{
        if(!result?.email||!password)return;
        openModal("Login credentials created","Copy or share the sign-in details securely.",'<div class="template-information warning"><strong>Temporary credential display</strong><span>The password is shown from this account-creation session only. It cannot be retrieved later.</span></div><div class="form-grid" style="margin-top:14px"><label class="field full"><span>Name</span><input value="'+esc(displayName||"User")+'" readonly></label><label class="field"><span>Role</span><input value="'+esc(ROLE_LABELS[roleName]||title(roleName))+'" readonly></label><label class="field"><span>Telephone</span><input value="'+esc(phone||"Not provided")+'" readonly></label><label class="field full"><span>Email address</span><input id="createdCredentialEmail" value="'+esc(result.email)+'" readonly></label><label class="field full"><span>Temporary password</span><input id="createdCredentialPassword" type="text" value="'+esc(password)+'" readonly></label></div>','<button class="button ghost" id="createdCredentialClose">Done</button><button class="button primary" id="createdCredentialCopy">Copy email & password</button>');
        byId("createdCredentialClose").onclick=closeModal;byId("createdCredentialCopy").onclick=async()=>{const value="Email: "+result.email+"\nPassword: "+password;try{await navigator.clipboard.writeText(value);notify("Credentials copied");}catch{notify("Copy unavailable","Select and copy the credentials manually.","warning");}};
      };
      const directoryOwner=currentUserId();
      const isDirectoryAdmin=()=>role()==="system_admin"&&directoryOwner&&currentUserId()===directoryOwner;
      const openCredentialsWorkspace=()=>{
        if(!isDirectoryAdmin())return notify("Credentials unavailable","Reopen Users and Access with your school administrator session.","error");
        openModal("Credentials","Issue temporary passwords and review account security without exposing stored passwords.",'<div class="toolbar"><label class="search"><input id="credentialSearch" type="search" placeholder="Search user"></label><select id="credentialRole"><option value="">All roles</option>'+roleOptions.map(r=>'<option value="'+r+'">'+esc(ROLE_LABELS[r]||title(r))+'</option>').join("")+'</select></div><div id="credentialRows" style="margin-top:12px"></div>','<button class="button primary" id="credentialClose">Close</button>');
        const draw=()=>{const q=(byId("credentialSearch").value||"").trim().toLowerCase(),rf=byId("credentialRole").value||"",rows=profiles.filter(p=>(!q||((p.full_name||"")+" "+(p.email||"")).toLowerCase().includes(q))&&(!rf||p.role===rf));byId("credentialRows").innerHTML=rows.length?'<div class="table-wrap"><table><thead><tr><th>User</th><th>Role</th><th>MFA</th><th>Password state</th><th></th></tr></thead><tbody>'+rows.map(p=>'<tr><td><strong>'+esc(p.full_name||"User")+'</strong><small class="table-subtext">'+esc(p.email||"")+'</small></td><td>'+esc(ROLE_LABELS[p.role]||title(p.role))+'</td><td>'+(p.mfa_required?(["parent_guardian","principal","class_teacher","subject_teacher","teacher"].includes(p.role)?"Enabled":"Required"):"Optional")+'</td><td>'+(p.must_change_password?"Change required":"Current")+'</td><td><button class="button secondary small" data-credential-reset="'+esc(p.id)+'">Issue temporary password</button></td></tr>').join("")+'</tbody></table></div>':empty("No users found");byId("credentialRows").querySelectorAll("[data-credential-reset]").forEach(b=>b.onclick=()=>{closeModal();openUserPasswordReset(b.dataset.credentialReset);});};byId("credentialSearch").oninput=draw;byId("credentialRole").onchange=draw;byId("credentialClose").onclick=closeModal;draw();
      };
      const openUserEditor=(id="")=>{
        const user=id?profiles.find(x=>String(x.id)===String(id)):{role:"parent_guardian",active:true,mfa_required:false,must_change_password:false,access:[]};if(!user)return;
        const existingDirectory=directoryRecordFor(user.role,id);
        openModal(id?"Edit User Account":"Create User Account",user.email||"",'<form id="userForm" data-neon-directory="1" class="form-stack"><div class="form-grid"><label class="field full hidden" id="userClassField"><span>Class</span><select id="userClassSelect"><option value="">Select class</option></select><small>Select a class first, then choose the student whose login account will be created.</small></label><label class="field full hidden" id="userStaffField"><span id="userStaffLabel">Staff record</span><select name="staff_record_id" id="userStaffSelect"></select><small id="userRecordHelp"></small></label><label class="field"><span>Full name</span><input name="full_name" value="'+esc(user.full_name||"")+'" required></label><label class="field"><span>Sign-in email</span><input name="email" type="email" value="'+esc(user.email||"")+'" readonly placeholder="Generated when the account is created"></label><label class="field"><span>Telephone</span><input name="phone" value="'+esc(user.phone||"")+'"></label><label class="field"><span>Role</span><select id="userRoleSelect" name="role">'+roleOptions.map(r=>'<option value="'+r+'" '+(r===user.role?"selected":"")+'>'+esc(ROLE_LABELS[r]||title(r))+'</option>').join("")+'</select></label>'+(id?'<div class="help-text full">Use the separate <strong>Reset password</strong> action after saving account details.</div>':'<label class="field full"><span>Password</span><div class="password-wrap"><input id="adminUserPassword" name="password" type="password" minlength="8" autocomplete="new-password" required><button id="showUserPassword" class="button ghost small" type="button">Show</button><button id="generateUserPassword" class="button ghost small" type="button">Generate</button></div></label>')+'<label class="check-field"><input name="active" type="checkbox" '+(user.active!==false?"checked":"")+'><span>Active account</span></label><label class="check-field"><input name="mfa_required" type="checkbox" '+(user.mfa_required?"checked":"")+'><span>Require multi-factor authentication</span></label><label class="check-field full"><input name="must_change_password" type="checkbox" '+(user.must_change_password?"checked":"")+'><span>Force password change on next login</span></label></div><div id="userTeachingInfo" class="template-information"><strong>Teaching responsibilities</strong><span>Class-teacher and subject-teaching access is synchronised from Academics.</span></div><p id="userFormMessage" class="form-message hidden" role="alert"></p></form>','<button class="button ghost" id="userCancel" type="button">Cancel</button><button class="button primary" id="userSave" type="button">'+(id?"Save account":"Create account")+'</button>');
        const form=byId("userForm"),roleSelect=byId("userRoleSelect"),staffField=byId("userStaffField"),staffSelect=byId("userStaffSelect"),staffLabel=byId("userStaffLabel"),recordHelp=byId("userRecordHelp"),classField=byId("userClassField"),classSelect=byId("userClassSelect"),teaching=byId("userTeachingInfo");
        let previewTimer,previewVersion=0;
        const syncEmail=()=>{
          if(id)return;
          const name=form.elements.full_name.value.trim(),version=++previewVersion;
          clearTimeout(previewTimer);
          form.elements.email.value="";
          if(!name)return;
          previewTimer=setTimeout(async()=>{
            try{
              const result=await api().adminUserManagement("preview_login",{full_name:name});
              if(version===previewVersion&&form.isConnected&&form.elements.full_name.value.trim()===name)
                form.elements.email.value=result.email||"";
            }catch{ /* Creation always obtains the final login from the server. */ }
          },250);
        };
        const applyRecord=record=>{const directory=["parent_guardian","student","accountant"].includes(roleSelect.value);form.elements.full_name.readOnly=directory&&Boolean(record);form.elements.phone.readOnly=directory&&Boolean(record);if(record){form.elements.full_name.value=record.full_name||"";form.elements.phone.value=record.phone||"";if(!id)syncEmail();}else if(directory&&!id){form.elements.full_name.value="";form.elements.phone.value="";form.elements.email.value="";}};
        const syncStaff=()=>{
          const personalMfa=["parent_guardian","principal","class_teacher","subject_teacher","teacher"].includes(roleSelect.value);
          const mfaControl=form.elements.mfa_required;
          if(mfaControl){
            const mandatory=["accountant","system_admin","admin","platform_super_admin"].includes(roleSelect.value);
            mfaControl.closest("label").hidden=personalMfa;
            mfaControl.closest("label").classList.toggle("hidden",personalMfa);
            mfaControl.disabled=personalMfa||mandatory;
            mfaControl.checked=mandatory||Boolean(id&&user.role===roleSelect.value&&user.mfa_required);
          }
          const r=roleSelect.value,directory=["parent_guardian","student","accountant"].includes(r),staffRequired=["principal","class_teacher","subject_teacher","parent_guardian","accountant","student"].includes(r),selectedDirectory=directoryRecordFor(r,id),selectedGeneric=user.headteacher_id||user.teacher_id||user.accountant_id||user.staff_record_id||"";
          classField.classList.toggle("hidden",r!=="student");classSelect.required=r==="student";staffField.classList.toggle("hidden",!staffRequired);staffSelect.required=staffRequired;staffSelect.disabled=false;teaching.classList.toggle("hidden",!["class_teacher","subject_teacher"].includes(r));
          form.elements.full_name.readOnly=false;form.elements.phone.readOnly=false;
          if(r==="parent_guardian"){
            staffLabel.textContent="Parent / Guardian record";recordHelp.textContent="Choose the guardian already linked to an active student record.";
            const rows=guardians.filter(x=>!x.auth_user_id||String(x.auth_user_id)===String(id));const selected=selectedDirectory?.id||"";
            staffSelect.innerHTML='<option value="">Select Parent or Guardian</option>'+rows.map(x=>'<option value="'+esc(x.id)+'" '+(String(x.id)===String(selected)?"selected":"")+'>'+esc(x.full_name||"Guardian")+' • '+esc(x.relationship||"Parent or Guardian")+' • '+esc(childSummary(x))+'</option>').join("");
            applyRecord(rows.find(x=>String(x.id)===String(staffSelect.value))||selectedDirectory||null);
          }else if(r==="student"){
            staffLabel.textContent="Student record";recordHelp.textContent="Select a class first, then choose the student record.";
            const all=students.filter(x=>!x.profile_id||String(x.profile_id)===String(id)),selected=selectedDirectory?.id||"",selectedClass=classSelect.value||selectedDirectory?.class_id||"";
            classSelect.innerHTML='<option value="">Select class</option>'+classes.filter(x=>x.active!==false&&!x.deleted_at).map(x=>'<option value="'+esc(x.id)+'" '+(String(x.id)===String(selectedClass)?"selected":"")+'>'+esc(x.name||"Class")+'</option>').join("");
            const rows=all.filter(x=>classSelect.value&&String(x.class_id||"")===String(classSelect.value));staffSelect.innerHTML='<option value="">'+(classSelect.value?"Select student":"Select a class first")+'</option>'+rows.map(x=>'<option value="'+esc(x.id)+'" '+(String(x.id)===String(selected)?"selected":"")+'>'+esc(x.label||x.full_name||"Student")+(x.class_name?" • "+esc(x.class_name):"")+'</option>').join("");staffSelect.disabled=!classSelect.value;applyRecord(rows.find(x=>String(x.id)===String(staffSelect.value))||selectedDirectory||null);
          }else if(r==="accountant"){
            staffLabel.textContent="Accounts Office Staff record";recordHelp.textContent="Choose the existing Accounts Office Staff directory record.";
            const rows=staffForRole(r,id),selected=selectedDirectory?.id||selectedGeneric||"";staffSelect.innerHTML='<option value="">Select Accounts Office Staff</option>'+rows.map(x=>'<option value="'+esc(x.id)+'" '+(String(x.id)===String(selected)?"selected":"")+'>'+esc(x.label||x.full_name||x.staff_no||x.id)+'</option>').join("");applyRecord(rows.find(x=>String(x.id)===String(staffSelect.value))||selectedDirectory||null);form.elements.mfa_required.checked=true;form.elements.mfa_required.disabled=true;
          }else if(["principal","class_teacher","subject_teacher"].includes(r)){
            const rows=staffForRole(r,id),selected=staffSelect.value||selectedGeneric||"";staffLabel.textContent=r==="principal"?"Principal record":"Teacher record";recordHelp.textContent="Select the matching school staff record.";staffSelect.innerHTML='<option value="">Select linked record</option>'+rows.map(x=>'<option value="'+esc(x.id)+'" '+(String(x.id)===String(selected)?"selected":"")+'>'+esc(x.label||x.full_name||x.staff_no||x.id)+'</option>').join("");const record=rows.find(x=>String(x.id)===String(staffSelect.value));if(record){form.elements.full_name.value=record.full_name||form.elements.full_name.value;if(record.phone)form.elements.phone.value=record.phone;if(!id)syncEmail();}
          }else{
            staffSelect.innerHTML='<option value="">Not applicable</option>';recordHelp.textContent="";if(!id)syncEmail();
          }
        };
        roleSelect.onchange=()=>{staffSelect.value="";classSelect.value="";syncStaff();};
        classSelect.onchange=()=>{staffSelect.value="";syncStaff();};
        staffSelect.onchange=()=>{const r=roleSelect.value;if(r==="parent_guardian")applyRecord(guardians.find(x=>String(x.id)===String(staffSelect.value))||null);else if(r==="student")applyRecord(students.find(x=>String(x.id)===String(staffSelect.value))||null);else if(r==="accountant")applyRecord(accountants.find(x=>String(x.id)===String(staffSelect.value))||null);else syncStaff();};
        form.elements.full_name.oninput=()=>{if(!id&&!form.elements.full_name.readOnly)syncEmail();};
        byId("generateUserPassword")?.addEventListener("click",()=>{const value=generatedPassword();byId("adminUserPassword").value=value;byId("adminUserPassword").type="text";byId("showUserPassword").textContent="Hide";});
        byId("showUserPassword")?.addEventListener("click",()=>{const p=byId("adminUserPassword"),visible=p.type==="text";p.type=visible?"password":"text";byId("showUserPassword").textContent=visible?"Show":"Hide";});
        byId("userCancel").onclick=closeModal;syncStaff();
        form.addEventListener("submit",event=>{
          event.preventDefault();
          if(roleSelect.value==="parent_guardian")byId("userSave")?.click();
        });
        form.addEventListener("keydown",event=>{
          if(roleSelect.value==="parent_guardian" && event.key==="Enter" && !event.isComposing && event.target instanceof HTMLInputElement){
            event.preventDefault();
            if(!event.repeat)byId("userSave")?.click();
          }
        });
        byId("userSave").onclick=async()=>{
          if(byId("userSave")?.disabled || byId("userForm")!==form)return;
          if(!form.reportValidity())return;const v=formValues(form),button=byId("userSave"),directory=["parent_guardian","accountant","student"].includes(v.role),recordId=staffSelect.value,password=id?"":String(v.password||"");button.disabled=true;
          try{
            if(!id&&password.length<8)throw new Error("Password must contain at least 8 characters");
            let result;
            if(directory){
              if(!recordId)throw new Error("Select the corresponding "+(v.role==="parent_guardian"?"Parent or Guardian":v.role==="student"?"Student":"Accounts Office Staff")+" record");
              const payload={role:v.role,user_id:id||undefined,active:form.elements.active.checked,mfa_required:v.role==="accountant"?true:form.elements.mfa_required.checked,must_change_password:form.elements.must_change_password.checked,password};
              if(v.role==="parent_guardian")payload.guardian_record_id=recordId;else if(v.role==="student")payload.student_id=recordId;else payload.staff_record_id=recordId;
              result=await api().directoryUserManagement(id?"update":"create",payload);
            }else{
              result=await api().adminUserManagement(id?"update":"create",{user_id:id||undefined,full_name:String(v.full_name||"").trim(),phone:String(v.phone||"").trim(),role:v.role,staff_record_id:v.staff_record_id||"",password,active:form.elements.active.checked,mfa_required:form.elements.mfa_required.checked,must_change_password:form.elements.must_change_password.checked,access:arr(user.access).map(a=>({class_id:a.class_id||null,subject_id:a.subject_id||null,access_level:a.access_level||"view"})),reason:id?"User account updated":"User account created"});
            }
            const name=String(v.full_name||form.elements.full_name.value||"").trim(),phone=String(v.phone||form.elements.phone.value||"").trim(),roleName=v.role;closeModal();notify(id?"User account saved":"User account created",result?.email?"Sign-in email: "+result.email:"");await renderUsers();if(!id&&password)showCreatedCredentials(result,password,name,phone,roleName);
          }catch(e){showMessage("userFormMessage",friendly(e));}
          finally{button.disabled=false;}
        };
      };
      const openUserPasswordReset=id=>{const user=profiles.find(x=>String(x.id)===String(id));if(!user)return;openModal("Reset User Password",user.email||user.full_name||"",'<form id="passwordResetForm" class="form-stack"><label class="field"><span>Temporary password</span><div class="password-wrap"><input name="password" type="text" value="'+esc(generatedPassword())+'" minlength="8" required><button class="button ghost small" id="regenerateResetPassword" type="button">Generate</button></div></label><label class="check-field"><input name="force_password_change" type="checkbox" checked><span>Force password change on next login</span></label><p id="passwordResetMessage" class="form-message hidden"></p></form>','<button class="button ghost" id="passwordResetCancel">Cancel</button><button class="button primary" id="passwordResetSave">Reset password</button>');byId("regenerateResetPassword").onclick=()=>{byId("passwordResetForm").elements.password.value=generatedPassword()};byId("passwordResetCancel").onclick=closeModal;byId("passwordResetSave").onclick=async()=>{const form=byId("passwordResetForm"),button=byId("passwordResetSave");if(!form.reportValidity())return;button.disabled=true;try{await api().adminUserManagement("reset_password",{user_id:id,password:form.elements.password.value,force_password_change:form.elements.force_password_change.checked,must_change_password:form.elements.force_password_change.checked,reason:"Password reset by the System Administrator"});closeModal();notify("Password reset",form.elements.force_password_change.checked?"The user must change it at the next login.":"The temporary password is active.");await renderUsers();}catch(e){showMessage("passwordResetMessage",friendly(e));}finally{button.disabled=false;}};};
      let deleting=false;
      const deleteUserAccount=async id=>{
        const user=profiles.find(x=>String(x.id)===String(id));
        if(deleting||!isDirectoryAdmin()||!user||user.role==="accountant"||String(id)===currentUserId())return;
        deleting=true;
        try{
          if(!await window.EdusentiaConfirm("Permanently delete the login for "+(user.full_name||user.email||"this account")+"? The linked school record will remain."))return;
          if(!isDirectoryAdmin()||!credentialsAction.isConnected)return;
          const result=await api().adminUserManagement("delete",{user_id:id,reason:"User account permanently deleted by the System Administrator"});
          if(!isDirectoryAdmin())return;
          if(result?.deleted!==true||String(result.id)!==String(id))throw Error("Deletion could not be confirmed. Refresh the list before retrying.");
          notify("User account deleted");
          if(credentialsAction.isConnected)await renderUsers();
        }catch(e){
          if(!isDirectoryAdmin()||!credentialsAction.isConnected)return;
          if(e?.status===409&&/school history requires|historical audit activity/i.test(e.message)){
            if(user.active===false)return notify("Account already inactive","School history requires this record. Sign-in is disabled.","info");
            if(await window.EdusentiaConfirm("Attendance or audit history requires this account. Open Edit User Account to deactivate sign-in instead? Review the change and select Save to confirm.")&&isDirectoryAdmin()&&credentialsAction.isConnected){
              openUserEditor(id);
              const active=byId("userForm")?.elements.active;
              if(active){active.checked=false;active.focus();}
            }
            return;
          }
          notify("User account not deleted",friendly(e),"error");
        }finally{deleting=false;}
      };
      // Bind only the freshly created banner, not an obsolete copy left in
      // the sticky dock during an in-flight directory render.
      const currentHeader=byId("content").querySelector(":scope > .page-head");
      const createAction=currentHeader?.querySelector("#userAdd");
      const credentialsAction=currentHeader?.querySelector("#userCredentials");
      if(!createAction||!credentialsAction)throw Error("User management actions were not rendered");
      createAction.addEventListener("click",()=>openUserEditor());
      credentialsAction.addEventListener("click",openCredentialsWorkspace);
      // Older cached extensions may still inject a second button after a refresh.
      byId("userResults").closest(".eds-users-directory").addEventListener("click",event=>{
        if(!event.target.closest("#edsCredentialsWorkspaceLauncherV3,#edsCredentialsWorkspaceLauncherPersistentV4,.eds-user-credential-button-v3"))return;
        event.preventDefault();event.stopImmediatePropagation();openCredentialsWorkspace();
      },true);
      ["userSearch","userRoleFilter","userStatusFilter"].forEach(id=>byId(id).addEventListener(id==="userSearch"?"input":"change",renderRows));
      renderRows();
    }catch(e){byId("content").innerHTML=sectionHead("Users and Access","Accounts, credentials, roles, classes, and security")+pageError(e);}
  }

  async function createPrivacyRequest(){
    let students=[];try{students=arr((await certifiedAllRows("search_students_v5",{search_text:"",target_class_id:null,target_status:null,archive_filter:["system_admin","principal"].includes(role())?"all":"active"}))?.rows);}catch{}
    const due=new Date(Date.now()+30*86400000).toISOString().slice(0,16);
    openModal("Create privacy request","Record the request and its response deadline.",'<form id="privacyRequestForm" class="form-stack"><div class="form-grid"><label class="field"><span>Request type</span><select name="request_type">'+["access","correction","export","restriction","anonymisation","deletion","consent_review"].map(value=>'<option value="'+value+'">'+esc(title(value))+'</option>').join("")+'</select></label><label class="field"><span>Student</span><select name="student_id"><option value="">General request</option>'+students.map(item=>'<option value="'+esc(item.id)+'">'+esc(item.full_name||[item.first_name,item.middle_name,item.last_name].filter(Boolean).join(" ")||"Student")+(item.admission_no?" • "+esc(item.admission_no):"")+'</option>').join("")+'</select></label><label class="field"><span>Requester name</span><input name="requester_name" required></label><label class="field"><span>Contact</span><input name="requester_contact"></label><label class="field"><span>Due date</span><input type="datetime-local" name="due_at" value="'+due+'"></label><label class="field full"><span>Request details</span><textarea name="request_details" minlength="10" required></textarea></label></div><p id="privacyRequestMessage" class="form-message hidden"></p></form>','<button class="button ghost" id="privacyRequestCancel">Cancel</button><button class="button primary" id="privacyRequestSave">Save request</button>');
    byId("privacyRequestCancel").onclick=closeModal;byId("privacyRequestSave").onclick=async()=>{const form=byId("privacyRequestForm");if(!form.reportValidity())return;const b=byId("privacyRequestSave");b.disabled=true;try{const v=formValues(form);await certified("create_privacy_request",{payload:{...v,student_id:v.student_id||null,due_at:v.due_at?new Date(v.due_at).toISOString():null}});closeModal();notify("Privacy request recorded");await renderCompliance();}catch(e){showMessage("privacyRequestMessage",friendly(e));}finally{b.disabled=false;}};
  }
  function updatePrivacyRequest(row){
    openModal("Update privacy request",row.requester_name||"Privacy request",'<div class="form-stack"><label class="field"><span>Status</span><select id="privacyRequestStatus">'+["open","in_review","approved","rejected","completed","cancelled"].map(value=>'<option value="'+value+'" '+(row.status===value?"selected":"")+'>'+esc(title(value))+'</option>').join("")+'</select></label><label class="field"><span>Outcome or case note</span><textarea id="privacyRequestOutcome" rows="4">'+esc(row.outcome||"")+'</textarea></label><p id="privacyUpdateMessage" class="form-message hidden"></p></div>','<button class="button ghost" id="privacyUpdateCancel">Cancel</button><button class="button primary" id="privacyUpdateSave">Save</button>');
    byId("privacyUpdateCancel").onclick=closeModal;byId("privacyUpdateSave").onclick=async()=>{const b=byId("privacyUpdateSave");b.disabled=true;try{await certified("update_privacy_request",{target_request_id:row.id,target_status:byId("privacyRequestStatus").value,outcome_text:byId("privacyRequestOutcome").value.trim()||null});closeModal();notify("Privacy request updated");await renderCompliance();}catch(e){showMessage("privacyUpdateMessage",friendly(e));}finally{b.disabled=false;}};
  }
  function editRetentionPolicy(row={}){
    openModal(row?.id?"Edit retention policy":"Add retention policy","Disposition remains subject to authorised review.",'<form id="retentionPolicyForm" class="form-stack"><div class="form-grid"><input type="hidden" name="id" value="'+esc(row?.id||"")+'"><label class="field full"><span>Data category</span><input name="data_category" value="'+esc(row?.data_category||"")+'" required></label><label class="field"><span>Retention years</span><input name="retention_years" type="number" min="1" max="100" value="'+esc(row?.retention_years||"")+'"></label><label class="field"><span>Disposition</span><select name="disposition_action">'+["review","archive","anonymise","delete"].map(value=>'<option value="'+value+'" '+(row?.disposition_action===value?"selected":"")+'>'+esc(title(value))+'</option>').join("")+'</select></label><label class="field full"><span>Legal basis</span><textarea name="legal_basis">'+esc(row?.legal_basis||"")+'</textarea></label><label class="field full"><span>Notes</span><textarea name="notes">'+esc(row?.notes||"")+'</textarea></label><label class="check-field"><input type="checkbox" name="active" '+(row?.active===false?"":"checked")+'><span>Active policy</span></label></div><p id="retentionPolicyMessage" class="form-message hidden"></p></form>','<button class="button ghost" id="retentionPolicyCancel">Cancel</button><button class="button primary" id="retentionPolicySave">Save</button>');
    byId("retentionPolicyCancel").onclick=closeModal;byId("retentionPolicySave").onclick=async()=>{const form=byId("retentionPolicyForm"),v=formValues(form),b=byId("retentionPolicySave");b.disabled=true;try{await certified("save_retention_policy",{payload:{...v,id:v.id||null,retention_years:v.retention_years?Number(v.retention_years):null,active:form.elements.active.checked}});closeModal();notify("Retention policy saved");await renderCompliance();}catch(e){showMessage("retentionPolicyMessage",friendly(e));}finally{b.disabled=false;}};
  }
  function recordSecurityVerification(){
    openModal("Record security verification","Document an OWASP ASVS or equivalent review.",'<form id="securityVerificationForm" class="form-stack"><div class="form-grid"><label class="field"><span>Standard</span><input name="standard_name" value="OWASP ASVS 5.0"></label><label class="field"><span>Status</span><select name="status">'+["planned","in_progress","passed","passed_with_findings","failed"].map(value=>'<option value="'+value+'">'+esc(title(value))+'</option>').join("")+'</select></label><label class="field full"><span>Scope</span><input name="scope" required placeholder="Authentication, RLS, Storage, file uploads"></label><label class="field full"><span>Summary</span><textarea name="summary"></textarea></label><label class="field"><span>Next review</span><input type="datetime-local" name="next_review_at"></label></div><p id="securityVerificationMessage" class="form-message hidden"></p></form>','<button class="button ghost" id="securityVerificationCancel">Cancel</button><button class="button primary" id="securityVerificationSave">Save review</button>');
    byId("securityVerificationCancel").onclick=closeModal;byId("securityVerificationSave").onclick=async()=>{const form=byId("securityVerificationForm"),v=formValues(form),b=byId("securityVerificationSave");b.disabled=true;try{await certified("save_security_verification",{payload:{...v,next_review_at:v.next_review_at?new Date(v.next_review_at).toISOString():null,findings:[]}});closeModal();notify("Security verification recorded");await renderCompliance();}catch(e){showMessage("securityVerificationMessage",friendly(e));}finally{b.disabled=false;}};
  }
  function resolveSecurityEvent(row){
    openModal("Review security event",row.message||"Security event",'<div class="form-stack"><label class="field"><span>Status</span><select id="securityEventStatus"><option value="acknowledged">Acknowledged</option><option value="resolved">Resolved</option><option value="false_positive">False positive</option></select></label><label class="field"><span>Resolution note</span><textarea id="securityResolution" rows="4"></textarea></label><p id="securityEventMessage" class="form-message hidden"></p></div>','<button class="button ghost" id="securityEventCancel">Cancel</button><button class="button primary" id="securityEventSave">Save</button>');
    byId("securityEventCancel").onclick=closeModal;byId("securityEventSave").onclick=async()=>{const b=byId("securityEventSave");b.disabled=true;try{await certified("resolve_security_event",{target_event_id:Number(row.id),target_status:byId("securityEventStatus").value,resolution_text:byId("securityResolution").value.trim()||null});closeModal();notify("Security event updated");await renderCompliance();}catch(e){showMessage("securityEventMessage",friendly(e));}finally{b.disabled=false;}};
  }
  async function renderCompliance(){
    byId("content").innerHTML=sectionHead("Privacy and Security","Data retention, rights requests, security incidents, and formal verification")+loading("Loading privacy and security");
    try{
      const data=await certified("get_compliance_console",{}),policies=arr(data?.retention_policies),requests=arr(data?.privacy_requests),events=arr(data?.security_events),runs=arr(data?.verification_runs),isAdmin=role()==="system_admin";
      byId("content").innerHTML=sectionHead("Privacy and Security","Data retention, rights requests, security incidents, and formal verification",(isAdmin?'<button class="button secondary" id="retentionAdd">Add retention policy</button><button class="button primary" id="verificationAdd">Record security review</button>':"")+'<button class="button outline" id="privacyAdd">New privacy request</button>')+
        '<section class="stat-grid maturity-stat-grid"><article class="stat-card"><span class="stat-icon blue">◈</span><div><span>Open privacy requests</span><strong>'+Number(data?.open_privacy_requests||0)+'</strong></div></article><article class="stat-card"><span class="stat-icon gold">⌛</span><div><span>Overdue requests</span><strong>'+Number(data?.overdue_privacy_requests||0)+'</strong></div></article><article class="stat-card"><span class="stat-icon red">!</span><div><span>High security events</span><strong>'+Number(data?.open_high_security_events||0)+'</strong></div></article><article class="stat-card"><span class="stat-icon green">✓</span><div><span>Verification runs</span><strong>'+runs.length+'</strong></div></article></section>'+
        '<section class="panel" style="margin-top:18px"><div class="panel-header"><div><h3>Data retention policies</h3><p>Review periods and disposition actions; no automatic deletion is performed without governance approval.</p></div></div>'+(policies.length?'<div class="table-wrap"><table><thead><tr><th>Category</th><th>Retention</th><th>Legal basis</th><th>Disposition</th><th>Status</th><th></th></tr></thead><tbody>'+policies.map(item=>'<tr><td>'+esc(item.data_category||"—")+'</td><td>'+(item.retention_years?Number(item.retention_years)+" years":"Indefinite review")+'</td><td>'+esc(item.legal_basis||"—")+'</td><td>'+esc(title(item.disposition_action||"review"))+'</td><td>'+(item.active?"Active":"Inactive")+'</td><td>'+(isAdmin?'<button class="button ghost small" data-retention-edit="'+esc(item.id)+'">Edit</button>':"")+'</td></tr>').join("")+'</tbody></table></div>':empty("No retention policies"))+'</section>'+
        '<section class="panel" style="margin-top:18px"><div class="panel-header"><div><h3>Privacy requests</h3><p>Access, correction, export, restriction, anonymisation, deletion, and consent review</p></div></div>'+(requests.length?'<div class="table-wrap"><table><thead><tr><th>Requester</th><th>Type</th><th>Student</th><th>Due</th><th>Status</th><th>Action</th></tr></thead><tbody>'+requests.map(item=>'<tr><td><div class="cell-copy"><strong>'+esc(item.requester_name||"Requester")+'</strong><small>'+esc(item.requester_contact||"")+'</small></div></td><td>'+esc(title(item.request_type))+'</td><td>'+esc(item.student_name||"General request")+'</td><td>'+formatDateTime(item.due_at)+'</td><td>'+status(item.status||"open")+'</td><td><button class="button ghost small" data-privacy-update="'+esc(item.id)+'">Update</button></td></tr>').join("")+'</tbody></table></div>':empty("No privacy requests"))+'</section>'+
        '<div class="grid two maturity-grid" style="margin-top:18px"><section class="panel"><div class="panel-header"><div><h3>Security events</h3><p>Application and access-control events from the last 180 days</p></div></div>'+(events.length?'<div class="table-wrap"><table><thead><tr><th>Event</th><th>Severity</th><th>Status</th><th></th></tr></thead><tbody>'+events.map(item=>'<tr><td><div class="cell-copy"><strong>'+esc(item.message||"Security event")+'</strong><small>'+formatDateTime(item.created_at)+' • '+esc(item.source||"system")+'</small></div></td><td>'+esc(title(item.severity||"info"))+'</td><td>'+status(item.status||"open")+'</td><td>'+(item.status==="open"?'<button class="button ghost small" data-security-resolve="'+esc(item.id)+'">Review</button>':"")+'</td></tr>').join("")+'</tbody></table></div>':empty("No security events"))+'</section><section class="panel"><div class="panel-header"><div><h3>Security verification history</h3><p>OWASP ASVS or equivalent review evidence</p></div></div>'+(runs.length?'<div class="table-wrap"><table><thead><tr><th>Standard</th><th>Scope</th><th>Status</th><th>Next review</th></tr></thead><tbody>'+runs.map(item=>'<tr><td>'+esc(item.standard_name||"—")+'</td><td>'+esc(item.scope||"—")+'</td><td>'+status(item.status||"planned")+'</td><td>'+formatDateTime(item.next_review_at)+'</td></tr>').join("")+'</tbody></table></div>':empty("No formal security verification recorded"))+'</section></div>';
      byId("privacyAdd").onclick=createPrivacyRequest;
      byId("retentionAdd")?.addEventListener("click",()=>editRetentionPolicy({}));
      byId("verificationAdd")?.addEventListener("click",recordSecurityVerification);
      byId("content").querySelectorAll("[data-retention-edit]").forEach(button=>button.onclick=()=>editRetentionPolicy(policies.find(item=>String(item.id)===String(button.dataset.retentionEdit))||{}));
      byId("content").querySelectorAll("[data-privacy-update]").forEach(button=>button.onclick=()=>updatePrivacyRequest(requests.find(item=>String(item.id)===String(button.dataset.privacyUpdate))||{}));
      byId("content").querySelectorAll("[data-security-resolve]").forEach(button=>button.onclick=()=>resolveSecurityEvent(events.find(item=>String(item.id)===String(button.dataset.securityResolve))||{}));
    }catch(e){byId("content").innerHTML=sectionHead("Privacy and Security","Data retention, rights requests, security incidents, and formal verification")+pageError(e);}
  }

  function backupBytes(value){
    const bytes=Math.max(0,Number(value||0));if(!Number.isFinite(bytes)||bytes<=0)return "—";
    const units=["B","KB","MB","GB","TB"];let n=bytes,i=0;while(n>=1024&&i<units.length-1){n/=1024;i++;}
    return (i===0?Math.round(n):n>=10?n.toFixed(1):n.toFixed(2))+" "+units[i];
  }
  function backupTriggerLabel(row){
    const mode=String(row?.trigger_mode||"").toLowerCase();
    if(mode==="scheduled")return "Automatic";
    if(mode==="pre_restore")return "Pre-restore";
    if(String(row?.verification_notes||"").toLowerCase().includes("scheduled full backup"))return "Automatic";
    return "Manual";
  }
  function backupStatIcon(kind){
    const symbols={history:"↻",automatic:"◷",next:"→",retention:"▣"},tones={history:"blue",automatic:"green",next:"purple",retention:"gold"};
    return '<span class="stat-icon '+(tones[kind]||"blue")+'" aria-hidden="true">'+(symbols[kind]||symbols.history)+'</span>';
  }
  function recoveryHistoryPanels(recovery,restoreJobs){
    const imports=restoreJobs.length
      ? '<h4>ZIP restores</h4>'+recordTable(restoreJobs,["created_at","source_filename","status","completed_at"])
      : "";
    return '<h4>Recovery checks</h4>'+objectPanels(recovery)+imports;
  }
  async function backupNow(){
    const button=byId("backupNow");if(!button)return;button.disabled=true;const previous=button.textContent;button.textContent="Creating backup…";
    try{
      const backup=await api().scheduledBackup("backup_now");
      if(!backup?.id||backup?.ready!==true)throw new Error("The school backup did not finish successfully.");
      notify("Backup complete","Your encrypted school backup is ready. Download the ZIP only when you want an off-site copy.","success");
      await renderBackup();
    }catch(e){
      const message=friendly(e);
      notify("Backup unsuccessful",/sign|session|mfa|auth/i.test(message)?message+" Sign in again if your secure session has expired.":message,"error");
    }finally{if(byId("backupNow")){byId("backupNow").disabled=false;byId("backupNow").textContent=previous;}}
  }
  async function changeBackupSchedule(mode,input){
    const all=[...byId("content").querySelectorAll('input[name="backup_schedule_mode"]')];all.forEach(node=>node.disabled=true);
    try{
      await api().scheduledBackup("set_schedule",{mode});
      notify("Automatic backup updated",mode==="off"?"Automatic backup is off.":title(mode)+" automatic backup is active.","success");
      await renderBackup();
    }catch(e){notify("Backup schedule not changed",friendly(e),"error");await renderBackup();}
    finally{if(input)input.blur();}
  }
  async function verifyBackupAction(id,button){
    button.disabled=true;const previous=button.textContent;button.textContent="Verifying…";
    try{await api().scheduledBackup("verify",{backup_id:id});notify("Backup verified","The encrypted database and protected file inventory passed checksum verification.");await renderBackup();}
    catch(e){notify("Backup verification failed",friendly(e),"error");button.disabled=false;button.textContent=previous;}
  }
  async function recoveryTestAction(id,button){
    button.disabled=true;const previous=button.textContent;button.textContent="Testing…";
    try{
      const result=await api().scheduledBackup("recovery_test",{backup_id:id});
      if(result?.recovery_status!=="passed")
        throw new Error("The recovery test has not confirmed a successful checksum-verified result.");
      notify("Recovery test passed","The backup was reconstructed and checksum-verified without changing live school data.");
      await renderBackup();
    }catch(e){
      const message=friendly(e);
      // A network disconnect does not prove the server-side recovery test failed.
      // Read the actual authorized school recovery history before reporting failure.
      if(/failed to fetch|networkerror|network request failed|load failed/i.test(message)){
        try{
          const recovery=await certified("get_recovery_console",{});
          const latest=arr(recovery?.tests).find(test=>String(test.backup_export_id)===String(id));
          if(latest?.status==="passed"){
            notify("Recovery test passed","The school recovery history confirms successful verification.","success");
            await renderBackup();return;
          }
          if(latest?.status==="processing"){
            notify("Recovery status pending","The browser connection was interrupted. The server recorded a processing attempt, not a completed recovery test. Check Recovery history before trying again.","warning");
            await renderBackup();return;
          }
          if(latest?.status==="failed"){
            notify("Recovery test failed",String(latest.error_message||"The server recorded a failed recovery test."),"error");
            await renderBackup();return;
          }
        }catch{}
        notify("Recovery status unknown","The connection was lost. Refresh Backup & Restore and check Recovery history before starting another test.","warning");
      }else{
        notify("Recovery test failed",message,"error");
      }
    }finally{
      if(button.isConnected){button.disabled=false;button.textContent=previous;}
    }
  }
  async function deleteFailedBackupAction(id,button){
    if(!id||!button)return;
    const confirmed=await window.EdusentiaConfirm("Delete this failed backup attempt and any incomplete encrypted backup files? Completed backups are not affected.",{title:"Delete failed backup",confirmLabel:"Delete failed record",kind:"danger"});
    if(!confirmed)return;
    button.disabled=true;const previous=button.textContent;button.textContent="Deleting…";
    try{
      await api().scheduledBackup("delete_failed",{backup_id:id});
      notify("Failed backup deleted","The failed backup record and any incomplete backup files were removed.","success");
      await renderBackup();
    }catch(e){notify("Failed backup not deleted",friendly(e),"error");button.disabled=false;button.textContent=previous;}
  }
  function openRestoreZip(file){
    if(!file){notify("Choose a backup ZIP","Select an Edusentia encrypted backup ZIP first.","warning");return;}
    if(!/\.zip$/i.test(String(file.name||""))){notify("Invalid restore file","Only Edusentia ZIP backup packages can be restored.","error");return;}
    if(Number(file.size||0)<=0||file.size>500*1024*1024){notify("Invalid restore file","The ZIP must be between 1 byte and 500 MB.","error");return;}
    openModal("Restore school from backup","Simple protected restore",
      '<form id="restoreZipConfirmForm" class="form-stack"><div class="template-information warning"><strong>Restore this school?</strong><span>Edusentia verifies that the backup belongs to this school, creates a safety backup first, verifies checksums, and only then replaces live school data.</span></div><div class="detail-grid"><div><span>Backup file</span><strong>'+esc(file.name)+'</strong></div><div><span>Package size</span><strong>'+esc(backupBytes(file.size))+'</strong></div></div><p class="muted">No restore code is required. Select Restore backup once to continue.</p><p id="restoreZipMessage" class="form-message hidden"></p></form>',
      '<button class="button ghost" id="restoreZipCancel" type="button">Cancel</button><button class="button danger" id="restoreZipExecute" type="button">Restore backup</button>'
    );
    byId("restoreZipCancel").onclick=closeModal;
    byId("restoreZipExecute").onclick=async()=>{
      const button=byId("restoreZipExecute");button.disabled=true;button.textContent="Checking backup…";let prepared=null;
      try{
        const checksum=await sha256(file);
        prepared=await api().scheduledBackup("prepare_restore_import",{file_name:file.name,file_size:file.size,checksum});
        if(!prepared?.job_id||!prepared?.token)throw new Error("Restore upload authorization was not created.");
        button.textContent="Uploading backup…";
        const upload=await fetch(prepared.token,{method:"PUT",headers:{"content-type":"application/zip"},body:file,cache:"no-store"});
        if(!upload.ok)throw new Error("Backup ZIP upload failed ("+upload.status+").");
        button.textContent="Restoring school…";
        const result=await api().scheduledBackup("execute_restore_import",{job_id:prepared.job_id,confirmation:"RESTORE SCHOOL"});
        if(String(result?.status||"")!=="completed")throw new Error("The restore did not complete.");
        closeModal();notify("School restore completed","The selected backup was restored successfully. The automatic pre-restore safety backup was retained.","success");
        const input=byId("restoreZipFile");if(input)input.value="";await renderBackup();
      }catch(e){
        if(prepared?.job_id)await api().scheduledBackup("cancel_restore_import",{job_id:prepared.job_id}).catch(()=>null);
        showMessage("restoreZipMessage",friendly(e));button.disabled=false;button.textContent="Restore backup";
      }
    };
  }
  async function renderBackup(){
    byId("content").innerHTML=sectionHead("Backup & Restore","Create a complete encrypted school backup or restore one safely")+loading("Loading backup and restore");
    try{
      const [dashboard,recovery,restoreConsole,policy]=await Promise.all([
        certified("backup_dashboard",{}),certified("get_recovery_console",{}),
        certified("school_restore_dashboard",{}).catch(()=>({})),api().scheduledBackup("policy")
      ]);
      const backups=arr(dashboard?.backups),completed=backups.filter(row=>String(row.status)==="completed"),last=completed[0]||null,mode=String(policy?.mode||"off"),scheduledAvailable=policy?.scheduled_available===true;
      const restoreJobs=arr(restoreConsole?.jobs||restoreConsole?.restores||restoreConsole?.restore_jobs);
      const rows=backups.length?backups.map(row=>{
        const rowStatus=String(row.status||""),canDownload=rowStatus==="completed",canDeleteFailed=rowStatus==="failed",verified=String(row.verification_status||"not_tested");
        return '<tr><td><div class="cell-copy"><strong>'+esc(row.backup_key||"School backup")+'</strong><small>'+formatDateTime(row.completed_at||row.created_at)+'</small></div></td><td>'+esc(backupTriggerLabel(row))+'</td><td>'+status(row.status||"unknown")+'</td><td>'+status(verified==="passed"?"verified":verified==="failed"?"failed":"not tested")+'</td><td><div class="table-actions">'+
          (canDownload?'<button class="button primary small" type="button" data-backup-download="'+esc(row.id)+'">Download ZIP</button><button class="button ghost small" type="button" data-backup-verify="'+esc(row.id)+'">Verify</button><button class="button outline small" type="button" data-backup-recovery-test="'+esc(row.id)+'">Recovery test</button>':"")+
          (canDeleteFailed?'<button class="button danger small" type="button" data-backup-delete-failed="'+esc(row.id)+'">Delete failed</button>':"")+'</div></td></tr>';
      }).join(""):'<tr><td colspan="5"><div class="empty"><strong>No backups yet</strong><span>Select Create backup to protect the school now.</span></div></td></tr>';
      const scheduleOption=(value,label,description,locked=false)=>'<label class="check-field"><input type="radio" name="backup_schedule_mode" value="'+value+'" '+(mode===value?"checked":"")+' '+(locked?"disabled":"")+'><span><strong>'+label+'</strong><small>'+description+'</small></span></label>';
      const scheduleNotice=scheduledAvailable?'<div class="template-information success"><strong>Automatic backup available</strong><span>Weekly or Monthly backup can run automatically in the background.</span></div>':'<div class="template-information warning"><strong>Automatic backup requires Professional or Enterprise</strong><span>Manual Create backup and Restore backup remain available.</span></div>';
      byId("content").innerHTML=sectionHead("Backup & Restore","Two simple actions: create a protected backup or restore one safely")+
        '<section class="grid two backup-simple-grid">'+
          '<article class="panel pad"><div class="section-title"><div><h4>Create backup</h4><p>One click saves the school database and protected files, encrypts them, and verifies the result.</p></div></div><div class="detail-grid"><div><span>Latest backup</span><strong>'+(last?formatDateTime(last.completed_at||last.created_at):"None yet")+'</strong></div><div><span>Verification</span><strong>'+(last?esc(String(last.verification_status||"not tested").replaceAll("_"," ")):"Ready to create")+'</strong></div></div><div class="button-row" style="margin-top:18px"><button class="button primary" id="backupNow" type="button">Create backup</button>'+(last?'<button class="button ghost" type="button" data-backup-download="'+esc(last.id)+'">Download latest ZIP</button>':"")+'</div></article>'+
          '<article class="panel pad"><div class="section-title"><div><h4>Restore backup</h4><p>Select a downloaded Edusentia ZIP. The system checks the school identity and creates a safety backup before restoring.</p></div></div><label class="field"><span>Backup ZIP</span><input id="restoreZipFile" type="file" accept=".zip,application/zip,application/x-zip-compressed"></label><div class="button-row" style="margin-top:18px"><button class="button danger" id="restoreZipOpen" type="button">Restore backup</button></div></article>'+
        '</section>'+
        '<details class="panel pad" style="margin-top:18px"><summary><strong>Automatic backup & advanced tools</strong><span class="muted"> Schedule, history, verification and recovery tests</span></summary><div style="margin-top:16px">'+scheduleNotice+'<div class="grid three" style="margin-top:14px">'+scheduleOption("off","Off","Only create backups manually.")+scheduleOption("weekly","Weekly","Create a verified backup every 7 days.",!scheduledAvailable)+scheduleOption("monthly","Monthly","Create a verified backup every month.",!scheduledAvailable)+'</div><div class="table-wrap" style="margin-top:18px"><table><thead><tr><th>Backup</th><th>Type</th><th>Status</th><th>Verification</th><th></th></tr></thead><tbody>'+rows+'</tbody></table></div></div></details>'+
        '<details class="panel pad" style="margin-top:18px"><summary><strong>Recovery history</strong></summary><div style="margin-top:16px">'+recoveryHistoryPanels(recovery,restoreJobs)+'</div></details>';
      byId("backupNow").onclick=backupNow;
      byId("content").querySelectorAll('input[name="backup_schedule_mode"]').forEach(input=>input.addEventListener("change",()=>changeBackupSchedule(input.value,input)));
      byId("content").querySelectorAll("[data-backup-verify]").forEach(button=>button.onclick=()=>verifyBackupAction(button.dataset.backupVerify,button));
      byId("content").querySelectorAll("[data-backup-recovery-test]").forEach(button=>button.onclick=()=>recoveryTestAction(button.dataset.backupRecoveryTest,button));
      byId("content").querySelectorAll("[data-backup-delete-failed]").forEach(button=>button.onclick=()=>deleteFailedBackupAction(button.dataset.backupDeleteFailed,button));
      byId("restoreZipOpen").onclick=()=>openRestoreZip(byId("restoreZipFile")?.files?.[0]);
    }catch(e){byId("content").innerHTML=sectionHead("Backup & Restore","Create a complete encrypted school backup or restore one safely")+pageError(e);}
  }

  async function renderLicenseCapacity(){
    byId("content").innerHTML=sectionHead("Licence and Capacity","Signed entitlement, capacity usage, verification health, and storage position",'<button class="button secondary" id="licenseCapacityRefresh">Refresh status</button>')+loading("Loading licence capacity");
    try{
      const data=await certified("get_school_license_capacity_console",{}),snapshot=obj(data?.snapshot),plan=obj(data?.plan),capacity=arr(data?.capacity),storage=arr(data?.storage_buckets),history=arr(data?.verification_history),computed=String(snapshot.computed_status||snapshot.status||"unknown");
      byId("content").innerHTML=sectionHead("Licence and Capacity","Signed entitlement, capacity usage, verification health, and storage position",'<button class="button secondary" id="licenseCapacityRefresh">Refresh status</button>')+
        '<section class="panel pad"><div class="section-title"><div><h4>'+esc(plan.name||plan.code||"School licence")+'</h4><p>'+esc(snapshot.license_reference||"No licence reference")+'</p></div>'+status(computed)+'</div>'+
        (snapshot.warning?'<div class="template-information warning"><strong>Licence attention</strong><span>'+esc(snapshot.warning)+'</span></div>':'<div class="template-information success"><strong>Licence status verified</strong><span>The signed entitlement is verified and the current school access rules are active.</span></div>')+
        '<div class="metric-row wrap" style="margin-top:14px"><div class="metric"><span>Access mode</span><strong>'+esc(title(snapshot.access_mode||"full"))+'</strong><small>'+(snapshot.write_allowed===false?"Writes restricted":"Writes permitted")+'</small></div><div class="metric"><span>Issue date</span><strong>'+formatDate(snapshot.issued_on)+'</strong><small>Activated '+formatDateTime(snapshot.activated_at)+'</small></div><div class="metric"><span>Expiry</span><strong>'+(snapshot.expires_at?formatDateTime(snapshot.expires_at):"No expiry")+'</strong><small>'+(snapshot.days_remaining==null?"—":esc(snapshot.days_remaining)+" days remaining")+'</small></div><div class="metric"><span>Plan revision</span><strong>'+esc(text(plan.revision||snapshot.plan_revision))+'</strong><small>'+esc(plan.billing_cycle||"custom")+' billing</small></div></div></section>'+
        '<section class="panel pad" style="margin-top:18px"><div class="section-title"><div><h4>Capacity usage</h4><p>Current active usage against the signed entitlement. Unlimited limits remain unrestricted.</p></div></div><div class="license-capacity-grid">'+(capacity.length?capacity.map(item=>{const p=capacityPercent(item.used,item.limit),unlimited=item.limit==null,stateClass=unlimited||p<90?"published":p<100?"approved":"withdrawn",remaining=unlimited?"Unlimited":Math.max(Number(item.limit||0)-Number(item.used||0),0);return '<article class="license-capacity-card"><header><div><strong>'+esc(item.label||title(item.key))+'</strong><small>'+esc(item.unit||"records")+'</small></div><span class="status '+stateClass+'">'+(unlimited?"Available":p>=100?"Full":p>=90?"Attention":"Available")+'</span></header><div class="license-capacity-value"><b>'+esc(text(item.used))+'</b><span>of '+(unlimited?"Unlimited":esc(item.limit))+'</span></div><div class="bar-track"><span style="width:'+p+'%"></span></div><small>'+(unlimited?"No signed maximum":esc(remaining)+" remaining • "+p.toFixed(1)+"% used")+'</small></article>';}).join(""):empty("No capacity data is available."))+'</div></section>'+
        '<div class="grid two" style="margin-top:18px"><section class="panel pad"><div class="section-title"><h4>Verification and binding</h4></div><div class="detail-grid"><div><span>Signature</span><strong>'+esc(title(snapshot.signature_status||"unknown"))+'</strong></div><div><span>Authority</span><strong>'+esc(title(snapshot.authority_status||"unknown"))+'</strong></div><div><span>Authority last success</span><strong>'+formatDateTime(snapshot.authority_last_success_at)+'</strong></div><div><span>Binding</span><strong>'+(snapshot.binding_verified===true?"Verified":"Attention required")+'</strong></div><div><span>Tenant code</span><strong>'+esc(snapshot.tenant_code||"—")+'</strong></div><div><span>Package ID</span><strong>'+esc(snapshot.package_id||"—")+'</strong></div></div></section>'+
        '<section class="panel pad"><div class="section-title"><h4>School storage</h4></div><div class="table-wrap"><table><thead><tr><th>Bucket</th><th>Storage MB</th><th>Objects</th></tr></thead><tbody>'+(storage.length?storage.map(row=>'<tr><td>'+esc(row.bucket||row.bucket_id||"—")+'</td><td>'+formatAmount(row.storage_mb||row.size_mb||0)+'</td><td>'+esc(text(row.object_count))+'</td></tr>').join(""):'<tr><td colspan="3">No storage rows</td></tr>')+'</tbody></table></div></section></div>'+
        '<section class="panel" style="margin-top:18px"><div class="panel-header"><div><h3>Verification history</h3><p>Recent authority and signature checks</p></div></div><div class="table-wrap"><table><thead><tr><th>Checked at</th><th>Access mode</th><th>Computed status</th><th>Verification source</th></tr></thead><tbody>'+(history.length?history.slice(0,25).map(row=>'<tr><td>'+formatDateTime(row.checked_at||row.created_at)+'</td><td>'+esc(title(row.access_mode||"—"))+'</td><td>'+esc(title(row.computed_status||row.status||"—"))+'</td><td>'+esc(row.verification_source||row.source||"—")+'</td></tr>').join(""):'<tr><td colspan="4">No verification history</td></tr>')+'</tbody></table></div></section>';
      byId("licenseCapacityRefresh").onclick=renderLicenseCapacity;
    }catch(e){byId("content").innerHTML=sectionHead("Licence and Capacity","Signed entitlement, capacity usage, verification health, and storage position")+pageError(e);}
  }

  async function renderTeacherProfile(){
    byId("content").innerHTML=sectionHead("My Teacher Profile","Official staff details, qualifications, and current teaching assignments")+loading("Loading teacher profile");
    try{
      const data=await certified("get_my_teacher_profile",{});
      if(!data?.linked){byId("content").innerHTML=sectionHead("My Teacher Profile","Official staff details, qualifications, and current teaching assignments")+empty("No linked teacher record. Ask the System Administrator to link your account to a teacher record.");return;}
      const teacher=obj(data.teacher),classes=arr(data.classes),subjects=arr(data.subjects);
      byId("content").innerHTML=sectionHead("My Teacher Profile","Official staff details, qualifications, and current teaching assignments")+
        '<section class="panel pad"><div class="detail-grid">'+Object.entries(teacher).filter(([,v])=>simple(v)).slice(0,18).map(([k,v])=>'<div><span>'+esc(title(k))+'</span><strong>'+esc(text(v))+'</strong></div>').join("")+'</div></section>'+
        '<div class="section-title"><h4>Assigned classes</h4></div>'+recordTable(classes,["class_name","student_count","subject_count"])+
        '<div class="section-title"><h4>Subject assignments</h4></div>'+recordTable(subjects,["class_name","subject_name","subject_code"]);
    }catch(e){byId("content").innerHTML=sectionHead("My Teacher Profile","Official staff details, qualifications, and current teaching assignments")+pageError(e);}
  }

  async function renderMyClass(){
    byId("content").innerHTML=sectionHead("My Class","Assigned learners, subjects, and report completion")+loading("Loading class workspace");
    try{
      const data=await certified("get_role_workspace",{}),rows=arr(data?.classes);
      byId("content").innerHTML=sectionHead("My Class","Assigned learners, subjects, and report completion")+
        recordTable(rows,["class_name","student_count","subject_count","open_reports","review_reports","published_reports","completed_reports","expected_reports"]);
    }catch(e){byId("content").innerHTML=sectionHead("My Class","Assigned learners, subjects, and report completion")+pageError(e);}
  }

  async function renderMySubjects(){
    byId("content").innerHTML=sectionHead("My Subjects","Assigned classes and assessment workload")+loading("Loading subject workspace");
    try{
      const data=await certified("get_role_workspace",{}),rows=arr(data?.subjects);
      byId("content").innerHTML=sectionHead("My Subjects","Assigned classes and assessment workload")+
        recordTable(rows,["class_name","subject_name","subject_code","student_count","open_reports","scored_reports","expected_reports"]);
    }catch(e){byId("content").innerHTML=sectionHead("My Subjects","Assigned classes and assessment workload")+pageError(e);}
  }

  function upgradePlanHeader(){
    return sectionHead("Upgrade Plan","Compare commercial tiers, then renew or activate an authorized Edusentia plan")
      .replace('class="page-head"','class="page-head eds-upgrade-title"');
  }
  function schoolLicenceSummary(capacity,licence){
    const snapshot=obj(capacity?.snapshot),lic=obj(licence?.license),plan=obj(capacity?.plan);
    const rawExpiry=snapshot.expires_at||lic.expires_at;
    const date=rawExpiry?new Date(String(rawExpiry)):null;
    const valid=Boolean(date&&Number.isFinite(date.getTime()));
    const ghDate=valid?new Intl.DateTimeFormat("en-GH",{day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit",hour12:true,timeZone:"Africa/Accra"}).format(date):"Not set";
    const remaining=valid?Math.ceil((date.getTime()-Date.now())/86400000):null;
    const period=String(snapshot.license_period_label||lic.metadata?.period_label||"").trim();
    const currentStatus=String(snapshot.computed_status||snapshot.status||lic.status||"unknown");
    return {plan:plan.name||lic.plan_name||plan.code||lic.plan_code||"Current plan",
      status:currentStatus,
      expires:ghDate+" (Ghana time)",
      remaining:remaining==null?"Not available":remaining<=0?"Expired":remaining===1?"1 day remaining":remaining+" days remaining",
      period:period||"See school academic calendar"};
  }

  async function renderPlanUpgrade(){
    byId("content").innerHTML='<div id="upgradeLoading">'+loading("Loading licence status")+'</div>';
    try{
      const [capacity,licence]=await Promise.all([certified("get_school_license_capacity_console",{}),api().licenseStatus().catch(()=>null)]);
      const plan=obj(capacity?.plan),snapshot=obj(capacity?.snapshot),currentCode=String(plan.code||licence?.license?.plan_code||"").toLowerCase();
      if(!byId("upgradeLoading"))return;
      byId("content").innerHTML=
        '<div id="edusentiaBillingMount" aria-live="polite"></div>'+
        '<section class="panel pad"><div class="section-title"><h4>Activate or renew</h4></div><form id="planUpgradeForm" class="form-stack"><label class="field"><span>Activation code</span><input name="code" autocomplete="off" maxlength="512" required></label><p class="muted">Use only a one-time code issued for this school workspace.</p><p id="planUpgradeMessage" class="form-message hidden" role="alert"></p><div class="button-row"><button class="button primary" type="submit">Verify and activate</button></div></form></section>';
      const target=byId("edusentiaBillingMount");
      const students=arr(capacity?.capacity).find(item=>/student/i.test(item.key||item.label||""));
      target.planContext={code:currentCode,summary:schoolLicenceSummary(capacity,licence),
        start:snapshot.starts_at||licence?.license?.starts_at||snapshot.issued_on||snapshot.activated_at,
        end:snapshot.expires_at||licence?.license?.expires_at,seats:students?.limit,
        tiers:[
          ["Starter","Up to 300 students • 30 teachers • 2 administrators • 2 GB storage",
            "Academic records, assessments, attendance, reports, basic finance and manual encrypted backup."],
          ["Professional","Up to 1,000 students • 100 teachers • 5 administrators • 10 GB storage",
            "Everything in Starter. Student and staff ID cards, certificates, school prospectus, document templates, scheduled backups and priority support. Finance exports and financial-hold controls are included."],
          ["Enterprise","Unlimited configured capacity • Custom commercial terms",
            "Everything in Professional. Custom school branding, Payroll and salary history, statutory payroll rules and deductions."]
        ],reserved:"Advanced Analytics and External Integrations are unavailable on all plans."};
      if(window.EdusentiaBilling){
        byId("planUpgradeForm").closest("section").hidden=true;
        void window.EdusentiaBilling.mount(target);
      }else target.textContent="Refresh this page to load subscription options.";
      byId("planUpgradeForm")?.addEventListener("submit",async event=>{
        event.preventDefault();const form=event.currentTarget,button=form.querySelector('button[type="submit"]'),msg=byId("planUpgradeMessage"),code=String(new FormData(form).get("code")||"").trim();
        button.disabled=true;msg.classList.add("hidden");
        try{await api().activateLicense(code);msg.textContent="Licence activation completed successfully.";msg.dataset.kind="success";msg.classList.remove("hidden");form.reset();setTimeout(()=>{if(form.isConnected)void renderPlanUpgrade();},800);}
        catch(e){msg.textContent=e?.message||"Licence activation failed.";msg.dataset.kind="error";msg.classList.remove("hidden");}
        finally{button.disabled=false;}
      });
    }catch(e){if(byId("upgradeLoading"))byId("content").innerHTML=upgradePlanHeader()+pageError(e);}
  }

  async function renderSettings(){
    byId("content").innerHTML=sectionHead("System Settings","School identity, security, health, and continuity")+loading("Loading system settings");
    try{
      const [boot,health,backup,readiness,templates]=await Promise.all([api().bootstrap(),certified("system_health",{}).catch(()=>null),certified("backup_dashboard",{}).catch(()=>null),certified("validate_operational_readiness",{}).catch(()=>null),certified("list_report_card_templates",{}).catch(()=>[])]);
      const school=obj(boot?.tenant||boot?.school),settings=obj(school.settings),templateRows=arr(templates?.rows||templates),rangeLabels={early_years:"Creche to Kindergarten (KG 1 and KG 2)",basic_1_6:"Basic 1 to Basic 6",basic_7_9:"Basic 7 to Basic 9"},rangeDescriptions={early_years:"Creche, Nursery 1, Nursery 2, Kindergarten KG1, Kindergarten KG2",basic_1_6:"Basic 1, Basic 2, Basic 3, Basic 4, Basic 5, Basic 6",basic_7_9:"Basic 7, Basic 8, Basic 9"},brandingEnabled=boot?.license?.plan?.feature_flags?.custom_branding===true,templateEnabled=boot?.license?.plan?.feature_flags?.uploaded_templates!==false,logoManageDisabled=role()!=="system_admin"||boot?.license?.write_allowed===false,currentLogoReference=String(settings.logo_url||school.logo_url||"").trim(),readableBytes=value=>{const bytes=Number(value||0);if(!bytes)return "0 B";const units=["B","KB","MB","GB"],index=Math.min(units.length-1,Math.floor(Math.log(bytes)/Math.log(1024))),amount=bytes/Math.pow(1024,index);return (index?amount.toFixed(1):Math.round(amount))+" "+units[index];};
      const field=(name,label,value,type="text",extra="")=>'<label class="field"><span>'+esc(label)+'</span><input name="'+name+'" type="'+type+'" value="'+esc(value||"")+'" '+extra+'></label>';
      const policyMode=String(settings.report_principal_approval_mode||"optional");
      const policyEditable=role()==="system_admin"&&boot?.license?.write_allowed!==false;
      const reportPublicationPolicyHtml='<section class="panel pad" style="margin-top:18px" aria-label="Report publication policy">'+
        '<div class="section-title"><div><h4>Report Card Publication Policy</h4><p>Choose whether Principal approval is optional or mandatory before Class Teachers publish report cards.</p></div></div>'+
        '<div class="form-grid"><label class="field full"><span>Principal approval</span><select id="reportApprovalPolicyMode" '+(policyEditable?'':'disabled')+'>'+
        '<option value="optional" '+(policyMode==='optional'?'selected':'')+'>Optional: Class Teacher may publish directly or submit for Principal approval</option>'+
        '<option value="mandatory" '+(policyMode==='mandatory'?'selected':'')+'>Mandatory: Principal must approve reports before publication</option>'+
        '</select></label><p class="help-text full">Direct publication is limited to the assigned Class Teacher and requires complete marks, a saved teacher comment, and the required access verification. Every publication records its method, publisher, and revision. Changing this policy does not alter previously published reports.</p>'+
        '<div class="full button-row"><button class="button primary" id="reportApprovalPolicySave" type="button" '+(policyEditable?'':'disabled')+'>Save publication policy</button></div><p id="reportApprovalPolicyMessage" class="form-message hidden full"></p></div></section>';
      const templateRecordForRange=key=>templateRows.find(row=>row.range_key===key)||null;
      const templateRangeKeys=["early_years","basic_1_6","basic_7_9"];
      const templatePlanNotice=templateEnabled?"":'<div class="template-information warning" data-template-plan-upgrade="1"><strong>PLAN UPGRADE REQUIRED</strong><span>Uploaded report-card designs are available on the Professional and Enterprise plans. The Starter plan continues to use the approved built-in report-card designs.</span></div>';
      const uploadedDesignsHtml='<section class="panel pad report-template-admin" data-template-design-library="1"><div class="section-title"><div><h4>Uploaded Report Card Designs</h4><p>Upload one A4 portrait PDF or DOCX design for each fixed class range. Manage the uploaded design files separately from their class-range assignment.</p></div>'+(templateEnabled?'<span class="status published">Enabled by plan</span>':'<span class="status draft">PLAN UPGRADE REQUIRED</span>')+'</div><div class="template-information"><strong>Protected dynamic header</strong><span>Uploaded designs should follow the approved A4 report-card field positions. Any logo or school identity embedded in the template header is cleared during report generation and replaced with the current official school identity and live student data.</span></div>'+templatePlanNotice+'<div class="grid two" style="margin-top:16px"><div class="template-file-summary"><strong>Upload or replace a design</strong><span>Select the class range that will use the design, then choose the PDF or DOCX file. The design file is managed here while the assignment summary is shown separately below.</span><label class="field" style="margin-top:12px"><span>Assign design to class range</span><select id="reportTemplateDesignRange" '+(templateEnabled?"":"disabled")+'>'+templateRangeKeys.map(key=>'<option value="'+key+'">'+esc(rangeLabels[key])+'</option>').join("")+'</select></label><label class="field"><span>Report-card design file</span><input id="reportTemplateDesignFile" data-template-file="selected" type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" '+(templateEnabled?"":"disabled")+'></label><div class="button-row"><button class="button primary small" id="reportTemplateDesignUpload" type="button" data-template-upload="selected" '+(templateEnabled?"":"disabled")+'>Upload design</button></div></div><div><div class="section-title"><h5>Uploaded designs</h5></div><div class="grid">'+(templateRows.length?templateRows.map(item=>{const key=String(item.range_key||"");return '<article class="report-template-card" data-template-design="'+esc(key)+'"><div class="report-template-card-head"><div><h5>'+esc(item.original_name||"Uploaded template")+'</h5><p>'+esc(rangeLabels[key]||key||"Unassigned range")+'</p></div><span class="status published">Uploaded</span></div><div class="template-file-summary"><span>'+esc(String(item.mime_type||"").includes("pdf")?"PDF":"DOCX")+' • '+readableBytes(item.file_size)+' • Version '+Number(item.version||1)+'</span><small>Updated '+formatDateTime(item.updated_at)+'</small></div><div class="button-row"><button class="button outline small" type="button" data-template-preview="'+esc(key)+'">Preview</button><button class="button secondary small" type="button" data-template-download="'+esc(key)+'">Download</button>'+(key==="basic_1_6"&&/nipe international school/i.test(String(school.name||school.school_name||""))?'<button class="button outline small" type="button" data-template-verify="'+esc(key)+'">Verify A4 match</button>':"")+'<button class="button danger small" type="button" data-template-remove="'+esc(key)+'">Remove design</button>'+'</div>'+(key==="basic_1_6"&&/nipe international school/i.test(String(school.name||school.school_name||""))?'<p class="muted" data-template-verify-result="basic_1_6" role="status" aria-live="polite">Download a backup before permanent removal. Removing the upload restores the built-in A4 master.</p>':"")+'</article>';}).join(""):'<div class="empty"><strong>No uploaded report-card designs</strong><span>Each class range currently uses the approved built-in fallback design.</span></div>')+'</div></div></div></section>';
      const rangeAssignmentHtml='<section class="panel pad report-template-admin" data-template-range-summary="1"><div class="section-title"><div><h4>Report Card Templates by Class Range</h4><p>Class ranges are shown separately from uploaded design-file management. Each range uses its assigned uploaded design, or the approved built-in fallback when no design is assigned.</p></div></div><div class="report-template-grid">'+templateRangeKeys.map(key=>{const item=templateRecordForRange(key);return '<article class="report-template-card" data-template-card="'+key+'"><div class="report-template-card-head"><div><h5>'+esc(rangeLabels[key])+'</h5><p>'+esc(rangeDescriptions[key])+'</p></div><span class="status '+(item?"published":"draft")+'">'+(item?"Assigned":"Built-in fallback")+'</span></div>'+(item?'<div class="template-file-summary"><strong>Assigned design</strong><span>'+esc(item.original_name||"Uploaded template")+'</span><small>Manage this file in Uploaded Report Card Designs above.</small></div>':'<div class="template-file-summary empty-template"><strong>'+(key==='early_years'?'Built-in terminal-report design':'Built-in A4 terminal report')+'</strong><span>No uploaded design is assigned to this class range.</span></div>')+'</article>';}).join("")+'</div></section>';
      byId("content").innerHTML=sectionHead("System Settings","School identity, security, health, and continuity")+
        '<div class="grid two"><section class="panel pad"><div class="section-title"><h4>School Identity</h4></div><form id="schoolIdentityForm" class="form-grid">'+
        '<label class="field full"><span>School name</span><input name="name" value="'+esc(school.name||"")+'" required></label>'+
        field("motto","Motto",settings.motto)+field("address","Address",settings.address)+field("phone","Telephone",settings.phone,"tel")+
        field("email","Email",settings.email,"email")+field("website","Website",settings.website,"text",'inputmode="url" autocomplete="url" placeholder="school.example"')+field("head_name","Principal / Head name",settings.head_name)+
        field("report_number_prefix","Report number prefix",settings.report_number_prefix||school.code)+'<div class="field"><label for="loginDomain">School user email domain</label><input id="loginDomain" type="text" maxlength="180" disabled autocomplete="off" autocapitalize="none" spellcheck="false" aria-describedby="domainHelp domainStatus" placeholder="Loading…"><small id="domainHelp">Leave blank to use the automatic school domain. This applies to new internal sign-ins only and creates no mailbox.</small><small role="status" id="domainStatus" style="overflow-wrap:anywhere"></small></div>'+
        field("timezone","Time zone",settings.timezone||"Africa/Accra")+field("verification_base_url","Verification base URL",settings.verification_base_url||edusentiaVerificationBaseUrl(),"text",'inputmode="url" autocomplete="url" placeholder="https://your-verification-site.example"')+
        '<p class="help-text full">New ID-card QR codes and official document verification links use the secure public portal at https://verify.edusentia.com/. The original printed QR codes remain valid at their legacy destinations. A saved school-specific verification URL is retained for historical compatibility; do not change existing issued tokens.</p>'+
        '<div class="field full school-logo-settings"><span>Official school logo</span><div class="school-logo-settings-grid"><div class="school-logo-settings-preview"><img id="schoolLogoSettingsPreview" src="assets/school-logo.png" alt="'+esc(school.name||"School")+' official logo"></div><div class="school-logo-settings-actions"><strong>Used automatically on official school documents</strong><small>Report Cards, manual report-card templates, School Prospectuses, Certificates, Student ID Cards and Staff ID Cards use this logo. Report-card template artwork cannot override the canonical school header. Uploads are normalized to a print-clear 1024 × 1024 PNG.</small><input id="schoolLogoFile" type="file" accept="image/png,image/jpeg,image/webp" '+(logoManageDisabled?"disabled":"")+'><div class="button-row"><button class="button secondary small" id="schoolLogoSave" type="button" '+(logoManageDisabled?"disabled":"")+'>Upload / Change logo</button><button class="button ghost small" id="schoolLogoReset" type="button" '+(logoManageDisabled?"disabled":"")+'>Restore package logo</button><button class="button outline small" id="schoolLogoRefreshReports" type="button" '+(logoManageDisabled?"disabled":"")+'>Refresh published report PDFs</button></div><small>All licensed Starter, Professional and Enterprise school systems can manage the official logo. Recommended source: square image, at least 512 × 512 pixels, maximum 5 MB. Refreshing published PDFs replaces only the stored PDF file after successful regeneration; scores, comments, report numbers, publication status and verification tokens remain unchanged.</small><p id="schoolLogoMessage" class="form-message hidden"></p></div></div></div>'+
        '<div class="field full"><div class="section-title"><h5>Custom branding</h5><span class="status '+(brandingEnabled?"published":"draft")+'">'+(brandingEnabled?"Enabled by plan":"Plan upgrade required")+'</span></div></div>'+
        '<label class="field"><span>Primary colour</span><input name="primary_colour" type="color" value="'+esc(settings.primary_colour||"#17365d")+'" '+(brandingEnabled?"":"disabled")+'></label><label class="field"><span>Accent colour</span><input name="accent_colour" type="color" value="'+esc(settings.accent_colour||"#d4a72c")+'" '+(brandingEnabled?"":"disabled")+'></label>'+
        '<label class="field"><span>Report body font</span><select name="report_body_font" '+(brandingEnabled?"":"disabled")+'>'+["Arial","Times New Roman","Calibri","Georgia"].map(v=>'<option '+(v===(settings.report_body_font||"Arial")?"selected":"")+'>'+v+'</option>').join("")+'</select></label><label class="field"><span>Report font size</span><input name="report_body_font_size" type="number" min="8" max="24" value="'+esc(settings.report_body_font_size||11)+'" '+(brandingEnabled?"":"disabled")+'></label>'+
        '<div class="full button-row"><button class="button primary" id="schoolIdentitySave" type="button">Save school identity</button></div><p id="schoolIdentityMessage" class="form-message hidden full"></p></form></section>'+
        '<div class="grid"><section class="panel pad"><div class="section-title"><h4>Account Security</h4></div><div class="metric-row"><div class="metric"><span>Role</span><strong>'+esc(ROLE_LABELS[role()]||title(role()))+'</strong></div><div class="metric"><span>MFA policy</span><strong>'+((boot?.capabilities?.assuranceLevel||1)>=2?"Verified":"Required")+'</strong></div></div><div class="template-information"><strong>Protected administrator session</strong><span>School identity and security-sensitive settings require a verified MFA session.</span></div></section>'+
        '<section class="panel pad"><div class="section-title"><h4>System Health</h4><button class="button ghost small" id="healthRefresh">Refresh</button></div><div class="metric-row wrap"><div class="metric"><span>Active users</span><strong>'+Number(health?.active_users||0)+'</strong></div><div class="metric"><span>Active teachers</span><strong>'+Number(health?.active_teachers||0)+'</strong></div><div class="metric"><span>Active students</span><strong>'+Number(health?.active_students||0)+'</strong></div><div class="metric"><span>Pending messages</span><strong>'+Number(health?.pending_notifications||0)+'</strong></div><div class="metric"><span>Errors, 24h</span><strong>'+Number(health?.client_errors_24h||0)+'</strong></div></div><div class="hr"></div><div class="diff-row"><span>Latest full backup</span><b>'+formatDateTime(health?.latest_backup)+'</b></div><div class="diff-row"><span>Latest verified backup</span><b>'+formatDateTime(health?.latest_verified_backup)+'</b></div><div class="diff-row"><span>Latest off-site copy</span><b>'+formatDateTime(health?.latest_offsite_copy)+'</b></div><div class="diff-row"><span>Record save services</span><b>'+(readiness?.ready?"Operational":"Attention required")+'</b></div><div class="diff-row"><span>Data security</span><b>'+(readiness&&Object.values(obj(readiness.rls)).every(Boolean)?"Protected":"Attention required")+'</b></div></section></div></div>'+
        reportPublicationPolicyHtml+
        '<div class="grid two" style="margin-top:18px"><section class="panel pad"><div class="section-title"><h4>Backup and Recovery</h4></div><form id="backupPolicyForm" class="form-grid compact"><label class="field"><span>Retention days</span><input name="retention_days" type="number" min="7" max="365" value="'+esc(backup?.retention_days??backup?.policy?.retention_days??30)+'"></label><label class="field"><span>Minimum retained copies</span><input name="minimum_copies" type="number" min="2" max="90" value="'+esc(backup?.minimum_copies??backup?.policy?.minimum_copies??7)+'"></label><div class="full button-row"><button class="button secondary" id="backupPolicySave" type="button">Save retention policy</button></div><p id="backupPolicyMessage" class="form-message hidden full"></p></form></section>'+
        '<section class="panel pad"><div class="section-title"><h4>Scheduled Operations</h4></div><div class="button-row"><button class="button secondary" id="notifyIncomplete">Queue incomplete-report alerts</button></div><p class="muted">Queues notifications for incomplete reports in the current academic term without modifying report data.</p></section></div>'+
        uploadedDesignsHtml+rangeAssignmentHtml;
      byId("healthRefresh").onclick=renderSettings;
      await setSchoolLogoPreview(currentLogoReference);
      byId("schoolLogoFile")?.addEventListener("change",previewSchoolLogoSelection);
      const domainOutput=byId("loginDomain"),domainStatus=byId("domainStatus");
      const displayDomain=result=>{
        domainOutput.value=domainOutput.defaultValue=result.configured;
        domainOutput.placeholder=result.fallback;
        domainStatus.textContent="Current sign-in domain @"+result.domain;
        domainOutput.disabled=false;
      };
      Promise.resolve().then(()=>api().adminUserManagement("login_domain",{})).then(displayDomain).catch(()=>{
        domainOutput.placeholder="Unavailable";
        domainStatus.textContent="Could not load the domain. Reopen Settings to retry.";
      });
      const saveDomain=async()=>{
        if(domainOutput.disabled||domainOutput.value===domainOutput.defaultValue)return;
        domainOutput.disabled=true;
        try{
          displayDomain(await api().adminUserManagement("save_login_domain",{domain:domainOutput.value.trim()}));
        }catch(error){
          domainStatus.textContent=friendly(error);
          throw error;
        }finally{domainOutput.disabled=false;}
      };
      byId("schoolIdentitySave").onclick=async()=>{const form=byId("schoolIdentityForm"),button=byId("schoolIdentitySave"),normalizeAddress=name=>{const input=form.elements.namedItem(name);if(!input)return;const raw=String(input.value||"").trim();input.value=raw&&!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)?"https://"+raw:raw;};normalizeAddress("website");normalizeAddress("verification_base_url");if(!form.reportValidity())return;button.disabled=true;try{const payload=formValues(form);if(!brandingEnabled){delete payload.primary_colour;delete payload.accent_colour;delete payload.report_body_font;delete payload.report_body_font_size;}await saveDomain();await api().updateSchoolSettings(payload);showMessage("schoolIdentityMessage","School identity saved successfully.","success");notify("School identity saved");}catch(e){showMessage("schoolIdentityMessage",friendly(e));}finally{button.disabled=false;}};
      byId("reportApprovalPolicySave")?.addEventListener("click",async()=>{
        const button=byId("reportApprovalPolicySave"),mode=byId("reportApprovalPolicyMode")?.value;
        if(!policyEditable||!["optional","mandatory"].includes(mode))return;
        if(mode===policyMode)return showMessage("reportApprovalPolicyMessage","This publication policy is already active.","success");
        if(!await window.EdusentiaConfirm("Apply this publication policy to future report actions? Previously published reports and their approval history remain unchanged."))return;
        button.disabled=true;
        try{
          await api().saveReportPublicationPolicy({approval_mode:mode});
          const refreshed=await api().bootstrap();
          window.EdusentiaShell.state.boot=refreshed;
          notify("Report publication policy saved",mode==="optional"?"Assigned Class Teachers can publish directly or submit for Principal approval.":"Principal approval is required before publication.");
          await renderSettings();
        }catch(err){showMessage("reportApprovalPolicyMessage",friendly(err));}
        finally{if(button.isConnected)button.disabled=false;}
      });
      byId("schoolLogoSave").onclick=async()=>{const input=byId("schoolLogoFile"),file=input?.files?.[0],button=byId("schoolLogoSave"),msg=byId("schoolLogoMessage");if(!file){notify("Select a logo","Choose a PNG, JPEG, or WebP school logo first.","warning");return;}button.disabled=true;try{const blob=await normaliseOfficialSchoolLogo(file),normalised=new File([blob],"school-logo.png",{type:"image/png",lastModified:Date.now()}),uploaded=await api().uploadFile(normalised,"school-branding"),result=await certified("set_school_logo_reference",{target_logo_url:uploaded.objectKey});if(input)input.value="";clearLogoPreviewUrl();const refreshed=await api().bootstrap();window.EdusentiaShell.state.boot=refreshed;await window.EdusentiaShell?.applyTenantBrandLogo?.(refreshed.tenant||{});msg.textContent=result?.message||"Official school logo updated successfully.";msg.dataset.kind="success";msg.classList.remove("hidden");notify("Official school logo saved","The new print-clear logo is active for future official school documents.","success");await renderSettings();}catch(e){msg.textContent=friendly(e);msg.dataset.kind="error";msg.classList.remove("hidden");notify("Logo not saved",friendly(e),"error");}finally{button.disabled=false;}};
      byId("schoolLogoReset").onclick=async()=>{if(!await window.EdusentiaConfirm("Use the original school logo embedded in this licensed package for future official documents? Previous uploaded logo files remain retained for historical reproducibility.",{title:"Restore package logo",confirmLabel:"Restore logo",kind:"primary"}))return;const button=byId("schoolLogoReset");button.disabled=true;try{await certified("set_school_logo_reference",{target_logo_url:"assets/school-logo.png"});clearLogoPreviewUrl();const refreshed=await api().bootstrap();window.EdusentiaShell.state.boot=refreshed;await window.EdusentiaShell?.applyTenantBrandLogo?.(refreshed.tenant||{});notify("Package logo restored","Future official documents use the original package logo.");await renderSettings();}catch(e){notify("Logo not restored",friendly(e),"error");}finally{button.disabled=false;}};
      byId("schoolLogoRefreshReports").onclick=refreshPublishedReportPdfsForOfficialLogo;
      byId("backupPolicySave").onclick=async()=>{const form=byId("backupPolicyForm"),v=formValues(form),button=byId("backupPolicySave");button.disabled=true;try{await certified("save_backup_policy",{target_retention_days:Number(v.retention_days),target_minimum_copies:Number(v.minimum_copies)});notify("Backup retention policy saved");await renderSettings();}catch(e){showMessage("backupPolicyMessage",friendly(e));}finally{button.disabled=false;}};
      byId("notifyIncomplete").onclick=async()=>{const button=byId("notifyIncomplete");button.disabled=true;try{const c=await config(),term=c.terms.find(row=>row.is_active)||c.terms[0];if(!term?.id)throw new Error("An academic term is required before queuing report alerts.");const count=await certified("queue_incomplete_report_notifications",{target_term_id:term.id});notify("Incomplete-report alerts queued",Number(count||0)+" notification"+(Number(count||0)===1?"":"s")+" queued.");}catch(e){notify("Alerts were not queued",friendly(e),"error");}finally{button.disabled=false;}};
      const templateByRange=key=>templateRows.find(row=>row.range_key===key);
      const designRange=byId("reportTemplateDesignRange"),designFile=byId("reportTemplateDesignFile"),designUpload=byId("reportTemplateDesignUpload");
      const syncDesignUploadLabel=()=>{if(!designUpload||!designRange)return;designUpload.textContent=templateByRange(designRange.value)?"Replace uploaded design":"Upload design";};
      designRange?.addEventListener("change",syncDesignUploadLabel);
      syncDesignUploadLabel();
      const chooseTemplate=async()=>{const key=String(designRange?.value||""),file=designFile?.files?.[0],button=designUpload;if(!key){notify("Choose a class range","Select the class range that will use this report-card design.","warning");return;}if(!file){notify("Choose a template","Select a PDF or DOCX report-card design first.","warning");return;}const extension=String(file.name||"").split(".").pop().toLowerCase(),mime=extension==="pdf"?"application/pdf":extension==="docx"?"application/vnd.openxmlformats-officedocument.wordprocessingml.document":"";if(!mime){notify("Template not uploaded","Only PDF and DOCX files are accepted.","error");return;}if(file.size<=0||file.size>20*1024*1024){notify("Template not uploaded","The template file must be between 1 byte and 20 MB.","error");return;}button.disabled=true;const priorLabel=button.textContent;button.textContent="Uploading";try{const uploaded=await api().uploadFile(file,"report-card-templates",{subfolder:key});await certified("save_report_card_template",{target_range_key:key,target_storage_path:uploaded.objectKey,target_original_name:file.name,target_mime_type:mime,target_file_size:file.size,target_checksum:await sha256(file)});notify("Report-card design assigned",rangeLabels[key]+" now uses "+file.name+".");await renderSettings();}catch(e){notify("Template not saved",friendly(e),"error");}finally{button.disabled=false;button.textContent=priorLabel;}};
      designUpload?.addEventListener("click",chooseTemplate);
      // Read-only, school-scoped comparison against the owner-approved A4
      // reference. This control never removes/reassigns an uploaded template.
      const ownerNipeA4Sha="ea2f872c368fdec4322d67cbc3a773945ebaa6663ab12e9753eecea903bd02ec";
      byId("content").querySelectorAll("[data-template-verify]").forEach(button=>button.onclick=async()=>{
        const key=button.dataset.templateVerify,item=templateByRange(key);
        const message=byId("content").querySelector('[data-template-verify-result="'+key+'"]');
        if(key!=="basic_1_6"||!/nipe international school/i.test(String(school.name||school.school_name||"")))return;
        const show=text=>{if(message)message.textContent=text;};
        if(!item?.storage_path){show("No approved Basic 1–6 PDF is assigned. Keep existing school records unchanged; upload the owner-approved PDF through the normal template workflow.");return;}
        if(item.mime_type!=="application/pdf"){show("The assigned design is not a PDF. Download a backup and use Replace uploaded design with the approved A4 PDF. Do not remove the existing assignment first.");return;}
        const label=button.textContent;
        button.disabled=true;button.textContent="Verifying...";
        show("Checking the actual stored PDF securely. No records or template assignments will be changed.");
        try{
          if(!globalThis.crypto?.subtle)throw new Error("Secure verification is unavailable in this browser.");
          const blob=await api().downloadFile(item.storage_path);
          const bytes=await blob.arrayBuffer();
          const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)))
            .map(v=>v.toString(16).padStart(2,"0")).join("");
          const stored=String(item.checksum||"").trim().toLowerCase().replace(/^sha256:/,"");
          if(stored&&stored!==digest){
            show("Integrity warning: this protected PDF differs from its recorded upload checksum. Leave it assigned and contact the system owner before replacement.");
          }else if(digest===ownerNipeA4Sha){
            show("Verified: the assigned Basic 1–6 PDF matches your uploaded A4 master exactly. Keep it; no removal or replacement is needed.");
          }else{
            show("This upload differs from the built-in A4 master. Download a backup before removal.");
          }
        }catch(error){
          show("Could not verify the protected PDF: "+friendly(error)+". Leave the current template assigned; no changes were made.");
        }finally{button.disabled=false;button.textContent=label;}
      });
      byId("content").querySelectorAll("[data-template-download]").forEach(b=>b.onclick=async()=>{const item=templateByRange(b.dataset.templateDownload);if(!item?.storage_path)return;try{downloadBlob(item.original_name||"report-template",await api().downloadFile(item.storage_path));}catch(e){notify("Template not downloaded",friendly(e),"error");}});
      byId("content").querySelectorAll("[data-template-preview]").forEach(b=>b.onclick=async()=>{const item=templateByRange(b.dataset.templatePreview);if(!item?.storage_path)return;try{const blob=await api().downloadFile(item.storage_path),url=URL.createObjectURL(blob);window.open(url,"_blank","noopener");setTimeout(()=>URL.revokeObjectURL(url),60000);}catch(e){notify("Template preview unavailable",friendly(e),"error");}});
      byId("content").querySelectorAll("[data-template-remove]").forEach(b=>b.onclick=async()=>{const key=b.dataset.templateRemove;
        const item=templateByRange(key);
        if(!item||b.disabled)return;
        if(!await window.EdusentiaConfirm("Permanently delete "+item.original_name+" for "+(rangeLabels[key]||key)+"? Future reports will use the built-in A4 master. Issued reports will stay unchanged.",{title:"Remove uploaded design?",confirmLabel:"Delete permanently"}))return;
        b.disabled=true;
        try{
          await api().request("/api/reports/template/remove",{method:"POST",body:{range:key,path:item.storage_path,version:item.version}});
          notify("Design removed","The built-in A4 master is available.","success");await renderSettings();
        }catch(e){notify("Removal not confirmed",friendly(e),"error");b.disabled=false;}
      });
    }catch(e){byId("content").innerHTML=sectionHead("System Settings","School identity, security, health, and continuity")+pageError(e);}
  }

  registerView({id:"teacher_profile",label:"My Profile",icon:"♙",subtitle:"Teacher profile, photograph, qualifications, and assignments",roles:["class_teacher","subject_teacher"],render:renderTeacherProfile});
  registerView({id:"my_class",label:"My Class",icon:"▣",subtitle:"Assigned class, learners, and report progress",roles:["class_teacher"],render:renderMyClass});
  registerView({id:"my_subjects",label:"My Subjects",icon:"⌘",subtitle:"Assigned subjects, classes, and assessment progress",roles:["class_teacher","subject_teacher"],render:renderMySubjects});
  registerView({id:"attendance",label:"Attendance",icon:"✓",subtitle:"Daily class attendance and automatic term totals",roles:["class_teacher"],feature:"attendance",render:renderAttendance});
  registerView({id:"history",label:"Student Academic History",icon:"▧",subtitle:"Official academic transcripts, cumulative published results, lifecycle, and verification",roles:["system_admin","principal","class_teacher","subject_teacher"],feature:"academic_history",render:renderHistory});
  registerView({id:"prospectus",label:"School Prospectus",icon:"▤",subtitle:"Academic-year fees, requirements, transportation, policies, revisions, and PDF output",roles:["system_admin"],feature:"school_prospectus",render:renderProspectus});
  registerView({id:"delegations",label:"Emergency Delegation",icon:"⚑",subtitle:"Temporary academic access and continuity",roles:["system_admin","principal"],render:renderDelegations});
  registerView({id:"certificates",label:"Certificates",icon:"✦",subtitle:"Promotion, completion, and teacher recognition awards",roles:["system_admin","principal"],feature:"certificates",render:renderCertificates});
  registerView({id:"id_cards",label:"ID Card Management",icon:"▥",subtitle:"Professional student and staff ID cards, QR verification, printing, and lifecycle",roles:["system_admin"],feature:"id_cards",render:renderIdCards});
  registerView({id:"insights",label:"Insights",icon:"◩",subtitle:"Performance, attendance, completion, and class trends",roles:["system_admin","principal","class_teacher","subject_teacher"],feature:"analytics",render:renderInsights});
  registerView({id:"children",label:"My Children",icon:"♥",subtitle:"Published academic records",roles:["parent_guardian"],render:renderChildren});
  registerView({id:"users",label:"Users and Access",icon:"♟",subtitle:"Roles, classes, and security",permission:"manage_users",render:renderUsers});
  registerView({id:"compliance",label:"Privacy and Security",icon:"◈",subtitle:"Retention, privacy requests, security events, and verification",roles:["system_admin"],feature:"governance",render:renderCompliance});
  registerView({id:"backup_restore",label:"Backup & Restore",icon:"↻",subtitle:"Downloadable full-school continuity and disaster recovery",roles:["system_admin"],render:renderBackup});
  registerView({id:"plan_upgrade",label:"Upgrade Plan",icon:"◇",subtitle:"Verify and activate a platform-authorized plan upgrade",roles:["system_admin"],render:renderPlanUpgrade});
  registerView({id:"settings",label:"Settings",icon:"⚙",subtitle:"School identity, security, and resilience",roles:["system_admin"],render:renderSettings});
  registerView({id:"license_capacity",label:"Licence and Capacity",icon:"◫",subtitle:"Read-only licence status, limits, usage, and verification",roles:["system_admin"],render:renderLicenseCapacity});
})();