(() => {
  "use strict";
  const P=window.EdusentiaParity;if(!P)return;
  const {registerView,api,role,esc,byId,loading,pageError,downloadBlob}=P;
  const state={context:null,roster:null,year:"",term:"",classId:"",subject:"",statusFilter:"all",search:"",busy:false,activationPreview:null,policyNote:"",manageScopes:false,standardizationPreview:null};
  const arr=value=>Array.isArray(value)?value:[];
  const text=value=>String(value??"");
  const scope=()=>({term_id:state.term,class_id:state.classId,subject_id:state.subject});
  const isLeader=()=>["principal","system_admin"].includes(role());
  const options=(rows,valueField,labelField,current)=>rows.map(r=>'<option value="'+esc(text(r[valueField]))+'"'+(text(r[valueField])===text(current)?' selected':'')+'>'+esc(text(r[labelField]))+'</option>').join("");
  let dismissSuccess;
  const notify=(message,kind="info")=>{
    const el=byId("sbaMessage");
    if(dismissSuccess)clearTimeout(dismissSuccess);
    if(el?.style){el.style.transition="none";el.style.opacity="1";}
    if(el && kind==="success" && typeof setTimeout==="function"){
      dismissSuccess=setTimeout(()=>{
        const delay=window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches?0:350;
        if(el.style){el.style.transition="opacity "+delay+"ms ease-out";el.style.opacity="0";}
        dismissSuccess=setTimeout(()=>{el.hidden=true;el.textContent="";},delay);
      },3200);
    }
    if(el){el.textContent=message;el.dataset.kind=kind;el.hidden=false;el.classList.remove("hidden");}
    // Do not silently swallow API failures just because the inline message
    // is below the fold on the SBA setup screen.
    if(kind==="error"){window.EdusentiaNotify?.("SBA action did not complete",message,"error");el?.scrollIntoView?.({block:"nearest"});}
  };
  const setContent=html=>{byId("content").innerHTML=html;};
  const approvedScopes=()=>arr(state.context?.scopes);
  const allAssignments=()=>arr(state.context?.assignments);
  // The score register is confined to approved scopes, but the administrator
  // must be able to choose an unapproved class/subject while proposing a NEW
  // pilot. Filtering the management form to approved scopes silently reset
  // its selectors to the original Basic 3/Computing pilot on every change.
  const currentAssignments=()=>state.context?.enabled&&!state.manageScopes?
    allAssignments().filter(a=>approvedScopes().some(scope=>
      scope.term_id===state.term&&scope.class_id===a.class_id&&scope.subject_id===a.subject_id)):
    allAssignments();
  const currentTermList=()=>arr(state.context?.terms).filter(t=>
    t.academic_year_id===state.year&&
    (!state.context?.enabled||state.manageScopes||approvedScopes().some(scope=>scope.term_id===t.id)));
  const currentSubjects=()=>currentAssignments().filter(a=>a.class_id===state.classId);
  const required=()=>arr(state.roster?.components).filter(c=>c.required);
  const isFiveColumnScheme=components=>{
    const expected=[["TEST1",20,10],["TEST2",20,10],["GROUP",40,20],["PROJECT",20,10],["EXAM",100,50]];
    const senior=window.EdusentiaShell?.state?.boot?.tenant?.institution_type==="senior_high";
    return arr(components).length===5&&Math.round(components.reduce((n,c)=>n+Number(c?.weight),0)*1000)===100000&&expected.every(([code,max,weight],i)=>{
      const c=components[i];
      return c?.code===code&&Number(c.maximum_score)===max&&
        (senior?Number(c.weight)>0:Number(c.weight)===weight)&&c.required===true;
    });
  };
  // Only the currently mounted register may hold the server-issued key.
  const idleLimit=15*60*1000;
  let entry=null,registerEpoch=0;
  const sameScope=x=>x.term_id===state.term&&x.class_id===state.classId&&x.subject_id===state.subject;
  const activeEntry=()=>entry&&entry.grid===byId("sbaGrid")&&sameScope(entry.scope)&&Date.now()<entry.until;
  function retire(key){
    if(key)void api().request("/api/sba/intervention-end",{method:"POST",body:{entry_key:key},keepalive:true}).catch(()=>{});
  }
  function lockEntry(){
    ++registerEpoch;
    const old=entry;entry=null;
    if(!old)return;
    clearTimeout(old.timer);clearTimeout(old.touch);
    old.observer.disconnect();
    old.grid.removeEventListener("input",recordActivity);
    old.grid.querySelectorAll("[data-sba-component],[data-sba-save]").forEach(x=>x.disabled=true);
    if(byId("sbaGrid")===old.grid){
      byId("sbaSaveAll").disabled=true;
      byId("sbaGate").innerHTML=entryControls();
      bindEntry();
    }
    retire(old.key);
  }
  function expire(reason){
    if(!entry)return;
    lockEntry();
    notify(reason+" Unsaved changes remain locked until you confirm again.","error");
  }
  function recordActivity(){
    const grant=entry;
    if(!grant)return;
    if(!activeEntry()){expire("Administrator entry expired.");return;}
    grant.until=Date.now()+idleLimit;
    clearTimeout(grant.timer);
    grant.timer=setTimeout(()=>{if(entry===grant)expire("Administrator entry expired.");},idleLimit);
    if(!grant.touch)grant.touch=setTimeout(async()=>{
      grant.touch=null;
      if(entry!==grant)return;
      try{
        const status=await call("intervention-touch",{...grant.scope,entry_key:grant.key});
        if(entry===grant&&!status.active)expire("Administrator entry ended.");
      }catch{if(entry===grant)expire("Unable to verify access.");}
    },5000);
  }
  function entryControls(){
    const active=!!activeEntry(),allowed=state.roster?.can_intervene===true;
    return '<div style="display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap;padding:14px 18px;background:'+
      (active?'#fff5df;color:#784500':'#edf5ff;color:#103c70')+'"><div role="status"><strong>'+
      (active?'Administrator entry active':'Read-only mode')+'</strong><br><small>'+
      (active?'Entering marks for an unavailable teacher. Automatic lock after 15 minutes without score activity.':
       allowed?'Confirm teacher unavailability to enter marks for this class and subject.':'This register is locked. Check the submission status and term settings.')+
      '</small></div>'+(active?'<button type="button" class="button secondary" id="sbaFinish">Finish Entry</button>':
      allowed?'<button type="button" class="button primary" id="sbaEnableAdmin">Enable Administrator Score Entry</button>':'')+'</div>';
  }
  function bindEntry(){
    byId("sbaEnableAdmin")?.addEventListener("click",confirmIntervention);
    byId("sbaFinish")?.addEventListener("click",async()=>{
      if(state.busy)return notify("Wait for the current save to finish.","error");
      if(unsaved()&&!await confirmChange("Discard unsaved marks and finish administrator entry?"))return;
      lockEntry();await loadRoster();
    });
  }
  function confirmIntervention(){
    if(role()!=="system_admin"||!state.roster?.can_intervene||entry)return;
    const epoch=registerEpoch,target=scope();let grid=byId("sbaGrid");
    const caption=["sbaYear","sbaTerm","sbaClass","sbaSubject"].map(id=>byId(id).selectedOptions[0]?.textContent).join(" · ");
    P.openModal("Enable Administrator Score Entry?",caption,
      '<p>Your account and changes will appear in the audit trail. Access applies only to this register.</p>'+
      '<label class="field"><span>Reason for intervention</span><select id="sbaReason"><option value="">Choose a reason</option>'+
      ['Teacher absent','Teacher on leave','Medical emergency','Teacher no longer employed','Other'].map(x=>'<option>'+x+'</option>').join("")+'</select></label>'+
      '<div id="sbaOtherWrap" hidden><label class="field"><span>Other reason</span><input id="sbaOther" maxlength="140" placeholder="Brief reason without personal details"></label></div>'+
      '<label class="sba-absence-confirm" for="sbaAbsent"><input type="checkbox" id="sbaAbsent"><span>I confirm that the assigned class or subject teacher is unavailable.</span></label>'+
      '<p role="alert" id="sbaEntryError"></p>',
      '<button type="button" class="button secondary" id="sbaCancelEntry">Cancel</button>'+
      '<button type="button" class="button primary" id="sbaConfirmEntry" disabled>Confirm and Enable Entry</button>');
    const reason=byId("sbaReason"),other=byId("sbaOther"),absent=byId("sbaAbsent"),button=byId("sbaConfirmEntry");
    const note=()=>reason.value==="Other"?other.value.trim():reason.value;
    const valid=()=>absent.checked&&note().length>=4&&/[\p{L}\p{N}]/u.test(note());
    let pending=false;
    reason.onchange=other.oninput=absent.onchange=()=>{
      byId("sbaOtherWrap").hidden=reason.value!=="Other";
      button.disabled=pending||!valid();
    };
    byId("sbaCancelEntry").onclick=P.closeModal;
    button.onclick=async()=>{
      if(pending||!valid()||epoch!==registerEpoch||byId("sbaGrid")!==grid)return;
      pending=true;button.disabled=true;
      try{
        const grant=await call("intervention-start",{...target,confirmed:true,reason:note()});
        if(!grant.entry_key||grant.roster?.writable!==true)throw Error("Register access was not confirmed.");
        if(epoch!==registerEpoch||!sameScope(target)||byId("sbaGrid")!==grid||!button.isConnected||!P.modal()?.open||role()!=="system_admin"){
          retire(grant.entry_key);return;
        }
        P.closeModal();
        // Preserve locked edits after expiry, retaining their original optimistic versions.
        const dirty=unsaved();
        if(!dirty){
          state.roster={...grant.roster,can_intervene:true};
          renderTable();
          grid=byId("sbaGrid");
        }
        const observer=new MutationObserver(()=>{if(entry?.observer===observer&&byId("sbaGrid")!==grid)lockEntry();});
        entry={scope:target,key:grant.entry_key,grid,observer,until:Date.now()+idleLimit};
        observer.observe(byId("content"),{childList:true,subtree:true});
        grid.addEventListener("input",recordActivity);
        grid.querySelectorAll("tr[data-enrollment]").forEach(tr=>{
          const row=rowById(tr.dataset.enrollment);
          formInputs(tr).forEach(input=>{
            input.disabled=!row||!canScore(row);
          });
        });
        byId("sbaGate").innerHTML=entryControls();bindEntry();
        byId("sbaSaveAll").disabled=false;
        byId("sbaMessage").hidden=true;
        recordActivity();filterTable();
      }catch(e){
        if(entry)lockEntry();
        if(button.isConnected)byId("sbaEntryError").textContent=P.friendly(e);
        else notify(P.friendly(e),"error");
      }finally{pending=false;button.disabled=!valid();}
    };
  }
  window.addEventListener?.("pagehide",lockEntry);
  window.addEventListener?.("pageshow",()=>{if(entry&&!activeEntry())expire("Administrator entry expired.");});
  const editable=()=>(role()==="system_admin"?Boolean(activeEntry()):Boolean(state.roster?.writable))&&!["submitted","approved"].includes(state.roster?.submission?.status);
  const canScore=row=>editable()&&["draft","returned"].includes(row.report_status)&&!row.scheme_conflict;
  const formInputs=rowElement=>Array.from(rowElement.querySelectorAll("[data-sba-component]"));
  const rowById=id=>arr(state.roster?.rows).find(r=>r.enrollment_id===id);
  const fmt=n=>Number(n).toLocaleString("en-GH",{maximumFractionDigits:2});
  function escapeCsv(value){
    const source=text(value),safe=/^[=+@\-\t\r]/.test(source)?"'"+source:source;
    return '"'+safe.replace(/"/g,'""')+'"';
  }
  async function call(action,payload){
    const result=await api().request("/api/sba/"+action,{method:"POST",body:payload});
    return result?.result||{};
  }
  async function confirmChange(message){
    if(typeof window.EdusentiaConfirm!=="function"){
      notify("A safe confirmation dialog is unavailable. Refresh before continuing.","error");
      return false;
    }
    return window.EdusentiaConfirm(message);
  }
  function alignApprovedScope(){
    if(!state.context?.enabled)return;
    const scopes=approvedScopes(),terms=arr(state.context?.terms);
    if(!scopes.length){state.year="";state.term="";state.classId="";state.subject="";return;}
    const chosen=scopes.find(sc=>sc.term_id===state.term&&sc.class_id===state.classId&&sc.subject_id===state.subject)||
      scopes.find(sc=>sc.term_id===state.term&&sc.class_id===state.classId)||
      scopes.find(sc=>sc.term_id===state.term)||
      scopes.find(sc=>terms.some(t=>t.id===sc.term_id&&t.academic_year_id===state.year))||
      scopes[0];
    state.term=chosen.term_id;
    state.year=terms.find(t=>t.id===chosen.term_id)?.academic_year_id||"";
    state.classId=chosen.class_id;
    state.subject=chosen.subject_id;
  }
  function chooseDefaults(){
    if(state.context?.enabled&&!state.manageScopes){alignApprovedScope();return;}
    const years=arr(state.context?.academic_years),terms=arr(state.context?.terms);
    if(!years.some(x=>x.id===state.year))
      state.year=(years.find(x=>x.is_active)||years[0]||{}).id||"";
    if(!terms.some(x=>x.id===state.term&&x.academic_year_id===state.year))
      state.term=(terms.find(x=>x.is_active&&x.academic_year_id===state.year)||terms.find(x=>x.academic_year_id===state.year)||{}).id||"";
    const assignments=currentAssignments();
    if(!assignments.some(x=>x.class_id===state.classId))state.classId=assignments[0]?.class_id||"";
    if(!assignments.some(x=>x.class_id===state.classId&&x.subject_id===state.subject))
      state.subject=assignments.find(x=>x.class_id===state.classId)?.subject_id||"";
  }
  async function renderSba(){
    lockEntry();
    setContent('<div class="page-head"><div><h3>SBA Scores Entry</h3><p>Validated classroom assessment and examination marks</p></div></div>'+loading("Loading SBA Scores Entry"));
    try{
      const response=await api().request("/api/sba/context");
      state.context=response?.result||{};
      const shell=window.EdusentiaShell?.state, target=shell?.teacherScoreTarget;
      if(target){
        delete shell.teacherScoreTarget;
        const scope=approvedScopes().find(x=>x.class_id===target.class_id&&x.subject_id===target.subject_id&&
          (target.teacherTerm===undefined||x.term_id===target.teacherTerm));
        if(target.teacherTerm!==undefined&&state.context.enabled&&!scope){
          setContent('<section class="panel pad"><h3>No approved register for this assignment</h3><p>'+esc(target.class_name)+' · '+esc(target.subject_name)+'</p><p>Ask your school administrator to confirm the term and subject assignment.</p><button class="button secondary" id="returnToSubjects">Back to My Subjects</button></section>');
          byId("returnToSubjects").onclick=()=>window.EdusentiaShell.navigate("my_subjects");
          return;
        }
        state.classId=target.class_id;state.subject=target.subject_id;
        if(scope)state.term=scope.term_id;
      }
      chooseDefaults();
      if(!state.context.enabled||state.manageScopes){renderDisabled();return;}
      if(!state.term||!state.classId||!state.subject){
        setContent('<div class="page-head"><div><h3>SBA Scores Entry</h3></div></div><section class="panel pad"><h4>No assigned score-entry scope</h4><p>Ask your School Administrator to set up an academic year, active term and subject assignment.</p></section>');
        return;
      }
      await loadRoster();
    }catch(e){setContent(pageError(e));}
  }
  function header(subtitle){
    return '<section class="sba-banner"><div class="sba-mark"><img src="assets/edusentia-mark.svg" alt="Edusentia E logo"></div>'+
      '<div><span class="sba-eyebrow">EDUSENTIA • ACADEMIC ASSESSMENT</span><h3>SBA Scores Entry</h3><p>'+esc(subtitle)+'</p></div>'+
      '<span class="sba-banner-tag">Secure school workspace</span></section>';
  }
  function selectedScopeCaption(className,subjectName,yearName,termName){
    const shell=window.EdusentiaShell?.state;
    const school=shell?.session?.membership?.tenantName||shell?.boot?.tenant?.name||
      shell?.boot?.tenant?.school_name||shell?.session?.membership?.tenantCode||shell?.boot?.tenant?.code;
    return '<span class="sba-scope-caption">'+esc([school,className,subjectName,yearName,termName]
      .filter(Boolean).join(" · "))+'</span>';
  }
  function renderDisabled(){
    const admin=role()==="system_admin";
    const managing=Boolean(state.context?.enabled&&state.manageScopes);
    const preview=state.activationPreview;
    const years=arr(state.context?.academic_years),terms=currentTermList();
    const classes=[...new Map(allAssignments().map(a=>
      [a.class_id,{id:a.class_id,name:a.class_name}])).values()];
    const subjects=allAssignments().filter(a=>a.class_id===state.classId)
      .map(a=>({id:a.subject_id,name:a.subject_name}));
    const ready=Boolean(preview?.scheme_id)&&isFiveColumnScheme(preview?.components)&&Number(preview?.conflicting_results||0)===0
      &&Number(preview?.locked_reports||0)===0&&Number(preview?.enrolled_learners||0)>0;
    const selectFields='<div class="sba-filter-row">'+
      '<label class="field"><span>Pilot academic year</span><select id="sbaPilotYear">'+options(years,"id","name",state.year)+'</select></label>'+
      '<label class="field"><span>Term</span><select id="sbaPilotTerm">'+options(terms,"id","name",state.term)+'</select></label>'+
      '<label class="field"><span>Assigned class</span><select id="sbaPilotClass">'+options(classes,"id","name",state.classId)+'</select></label>'+
      '<label class="field"><span>Subject</span><select id="sbaPilotSubject">'+options(subjects,"id","name",state.subject)+'</select></label></div>';
    const schoolCode=window.EdusentiaShell?.displaySchoolCode?.()||String(window.EdusentiaShell?.state?.session?.membership?.tenantCode||
      window.EdusentiaShell?.state?.boot?.tenant?.code||"").split("-")[0];
    const className=classes.find(c=>c.id===state.classId)?.name||"";
    const subjectName=subjects.find(sb=>sb.id===state.subject)?.name||"";
    const termName=terms.find(t=>t.id===state.term)?.name||"";
    const yearName=years.find(y=>y.id===state.year)?.name||"";
    const resolvedLabel=preview?.scheme_name==="Edusentia SBA 50:50 Five-Component Default"?
      [schoolCode,className,subjectName,"SBA 50:50 Pilot -",termName,yearName].filter(Boolean).join(" "):
      preview?.scheme_name;
    const previewPanel=preview?'<div class="sba-policy"><strong>'+esc(resolvedLabel||"Assessment scheme")+
      '</strong>'+selectedScopeCaption(className,subjectName,yearName,termName)+'<span>'+esc(text(preview.enrolled_learners))+' enrolled learners · '+arr(preview.components).length+
      ' assessment components · '+esc(text(preview.conflicting_results))+' historical scheme conflicts · '+esc(text(preview.locked_reports||0))+' locked reports</span></div>'+
      '<div class="sba-components">'+arr(preview.components).map(c=>
        '<div class="sba-component"><span>'+esc(c.name)+'</span><strong>Out of '+esc(fmt(c.maximum_score))+
        '</strong><small>Weight '+esc(fmt(c.weight))+'%</small></div>').join("")+'</div>'+
      (!isFiveColumnScheme(preview.components)?
        '<p class="muted">This scope still uses a legacy assessment layout. Apply the five-column standard through the school-wide review before approving score entry. Historical marks remain unchanged.</p>':"")+
      (ready?"":'<p role="alert">Activation is blocked if there are no learners, conflicting historical schemes, or submitted/approved/published report cards.</p>'):
      '<p class="muted">Review the existing assessment scheme and its recorded weights before enabling. Nothing is changed by a preview.</p>';
    setContent(header("School-specific assessment policy must be verified before entry can be enabled.")+
      '<section class="panel pad sba-disabled"><div class="sba-shield">◈</div><div><h4>'+(managing?'Add an approved pilot scope':'SBA Scores Entry is disabled for this school')+'</h4>'+
      '<p>Existing Report Cards and historical results remain unchanged. Each pilot scope is individually approved for one term, class, subject and exact scheme.</p>'+
      (admin?selectFields+'<div class="button-row"><button class="button secondary" type="button" id="sbaPilotPreview">Review current assessment scheme</button></div>'+
      '<div id="sbaPilotPreviewDetail">'+previewPanel+'</div>'+
      '<label class="field"><span>Recorded school approval and assessment policy</span><textarea id="sbaPolicyNote" rows="3" maxlength="600" placeholder="State the authorised term, class, subject, assessment structure and approving school leader.">'+esc(state.policyNote)+'</textarea></label>'+
      '<button class="button primary" id="sbaEnable" type="button"'+(ready?'':' disabled')+'>Approve selected pilot scope</button>'+ 
      (managing?'<button class="button ghost" id="sbaCancelScope" type="button">Back to score register</button>':'')+
      (managing?'<button class="button secondary" id="sbaStandardize" type="button">Apply five-column SBA standard to school subjects</button>':''):
      '<p class="muted">Please contact your School System Administrator to request an approved SBA pilot.</p>')+
      '</div></section><p id="sbaMessage" class="form-message hidden" role="status"></p>');
    if(!admin)return;
    byId("sbaStandardize")?.addEventListener("click",launchStandardization);
    const rerender=(changes)=>{
      state.policyNote=byId("sbaPolicyNote")?.value||"";
      state.activationPreview=null;
      Object.assign(state,changes);
      chooseDefaults();
      renderDisabled();
    };
    byId("sbaPolicyNote").oninput=e=>{state.policyNote=e.target.value;};
    byId("sbaCancelScope")?.addEventListener("click",()=>{state.manageScopes=false;state.activationPreview=null;renderSba();});
    byId("sbaPilotYear").onchange=e=>{
      const year=e.target.value,term=arr(state.context?.terms).find(t=>t.academic_year_id===year&&t.is_active)||
        arr(state.context?.terms).find(t=>t.academic_year_id===year);
      rerender({year,term:term?.id||""});
    };
    byId("sbaPilotTerm").onchange=e=>rerender({term:e.target.value});
    byId("sbaPilotClass").onchange=e=>{
      const classId=e.target.value;
      rerender({classId,subject:allAssignments().find(a=>a.class_id===classId)?.subject_id||""});
    };
    byId("sbaPilotSubject").onchange=e=>rerender({subject:e.target.value});
    byId("sbaPilotPreview").onclick=async()=>{
      const button=byId("sbaPilotPreview");
      if(!state.year||!state.term||!state.classId||!state.subject)
        return notify("Select academic year, term, class and subject first.","error");
      button.disabled=true;
      try{
        const data=await api().request("/api/sba/preview-scope?"+new URLSearchParams(scope()).toString());
        state.policyNote=byId("sbaPolicyNote")?.value||"";
        state.activationPreview=data?.result||null;
        renderDisabled();
      }catch(e){notify(P.friendly(e),"error");}
      finally{if(button.isConnected)button.disabled=false;}
    };
    byId("sbaEnable")?.addEventListener("click",async()=>{
      const note=(byId("sbaPolicyNote")?.value||"").trim();
      if(note.length<15)return notify("Record a specific, school-approved pilot policy before enabling.","error");
      if(!ready||!preview?.scheme_id)return notify("A verified scope preview is required.","error");
      if(!await confirmChange("Enable SBA Entry ONLY for the selected term, class, subject and reviewed scheme?"))return;
      const button=byId("sbaEnable");button.disabled=true;
      try{
        const saved=await call("configure",{...scope(),enabled:true,
          expected_scheme_id:preview.scheme_id,expected_signature:preview.component_signature,policy_note:note});
        if(window.EdusentiaShell?.state?.boot){
          window.EdusentiaShell.state.boot.sba_entry_enabled=true;
          window.EdusentiaShell.state.boot.sba_entry_scopes=
            [...arr(window.EdusentiaShell.state.boot.sba_entry_scopes),saved.scope].filter(Boolean);
        }
        state.activationPreview=null;state.manageScopes=false;
        await renderSba();
        notify("Only the reviewed pilot assessment scope was enabled.","success");
      }catch(e){notify(P.friendly(e),"error");}
      finally{if(button.isConnected)button.disabled=false;}
    });
  }


  // Tenant-wide five-component rollout lists all assignments for the term.
  // Existing marks, submitted scores and locked reports are protected.
  // The school administrator must individually check each eligible scope,
  // record the approved policy, and pass verified MFA. No raw marks are sent.
  async function launchStandardization(){
    if(role()!=="system_admin")return;
    if(state.roster&&unsaved()&&!await confirmChange("Save your unsaved scores before reviewing school assessment schemes?"))return;
    const trigger=byId("sbaStandardize");
    if(!state.term)return notify("Select an academic year and term before reviewing the five-column school standard.","error");
    if(trigger){trigger.disabled=true;trigger.setAttribute("aria-busy","true");}
    try{
      const data=await call("school-standardize",{action:"preview",term_id:state.term});
      state.standardizationPreview=data;
      const rows=arr(data.scopes),eligible=rows.filter(s=>s.status==="eligible");
      const current=rows.filter(s=>s.status==="already_standard");
      const blocked=rows.filter(s=>s.status.startsWith("blocked_"));
      const reason={
        blocked_saved_results:"Recorded marks or historical subject results. Preserved; separate reconciliation required.",
        blocked_locked_reports:"Submitted, approved or published report. Cannot change scheme.",
        blocked_submitted_scores:"Submitted SBA entries. Await authorized review.",
        blocked_scheme_changed:"Assessment scheme or previous approval changed. Review separately.",
        blocked_existing_scoped_scheme:"Another scoped assessment scheme exists. Review separately."
      };
      const list=rows.map((s,index)=>{
        const ready=s.status==="eligible";
        return '<label class="sba-standardize-row'+(ready?'':' is-protected')+'">'+
          '<input type="checkbox" data-sba-standard-scope="'+index+'"'+(ready?'':' disabled')+
          ' aria-label="'+esc(s.class_name+" "+s.subject_name+(ready?" approval":" protected"))+'">'+
          '<span><strong>'+esc(s.class_name)+' · '+esc(s.subject_name)+'</strong>'+
          '<small>'+esc(ready?"Ready: no recorded subject marks":s.status==="already_standard"?
            "Already uses the approved five-component standard":reason[s.status]||"Protected assessment")+
          '</small></span></label>';
      }).join("");
      const components=arr(data.components).map(c=>
        esc(c.name)+" ("+esc(fmt(c.maximum_score))+" marks, "+esc(fmt(c.weight))+"%)").join(" · ");
      P.openModal("Standardize school SBA subjects",
        (String(data.term_name||"Term")+" "+String(data.academic_year||"")+". Review all assigned subjects for the selected term. Existing results are protected."),
        '<div class="sba-standardize-review">'+
          '<p><strong>'+eligible.length+' eligible</strong>, '+current.length+' already standard, '+
          blocked.length+' protected by existing results or policy.</p>'+
          '<p class="muted"><strong>'+(window.EdusentiaShell?.state?.boot?.tenant?.institution_type==="senior_high"?"Approved term weights:":"Five-column 50:50 standard (Computing blueprint):")+'</strong> '+components+'</p>'+
          (eligible.length?'<div class="button-row"><button type="button" class="button secondary" id="sbaSelectEligible">Select eligible subjects (up to 50)</button>'+
          '<button type="button" class="button ghost" id="sbaClearEligible">Clear selection</button></div>':'')+
          '<div class="sba-standardize-list" role="group" aria-label="Review each school SBA scope">'+list+'</div>'+
          '<label class="field"><span>School-approved assessment policy and approver</span>'+
          '<textarea id="sbaStandardizeNote" maxlength="600" rows="3" placeholder="Record the approving school leader, year, term, five-component structure and selected classes and subjects."></textarea></label>'+
          '<p class="muted">Existing student scores, report cards, and two-column schemes are never overwritten. Protected subjects stay unchanged until separately reconciled.</p>'+
          '<p id="sbaStandardizeMessage" class="form-message hidden" role="status"></p>'+
          '</div>',
        '<button class="button ghost" id="sbaStandardizeCancel" type="button">Cancel</button>'+
        '<button class="button primary" id="sbaStandardizeApply" type="button"'+(eligible.length?'':' disabled')+
        '>Approve selected eligible subjects</button>');
      byId("sbaStandardizeCancel").onclick=P.closeModal;
      byId("sbaSelectEligible")?.addEventListener("click",()=>{
        const candidates=Array.from(document.querySelectorAll("[data-sba-standard-scope]:not(:disabled)"));
        candidates.forEach((input,index)=>{input.checked=index<50;});
        if(candidates.length>50)
          P.showMessage("sbaStandardizeMessage","First 50 eligible subjects selected. After approval, review the next group.");
      });
      byId("sbaClearEligible")?.addEventListener("click",()=>{
        document.querySelectorAll("[data-sba-standard-scope]").forEach(input=>{input.checked=false;});
      });
      byId("sbaStandardizeApply").onclick=async()=>{
        const selected=Array.from(document.querySelectorAll("[data-sba-standard-scope]:checked")).map(input=>{
          const s=rows[Number(input.dataset.sbaStandardScope)];
          return {class_id:s.class_id,subject_id:s.subject_id};
        });
        const note=(byId("sbaStandardizeNote")?.value||"").trim();
        if(!selected.length)return P.showMessage("sbaStandardizeMessage","Select at least one eligible class and subject.");
        if(selected.length>50)return P.showMessage("sbaStandardizeMessage","Approve no more than 50 class-subject scopes at once.");
        if(note.length<30)return P.showMessage("sbaStandardizeMessage","Record the actual school policy and approving leader (at least 30 characters).");
        if(!await confirmChange("Apply the same TEST1, TEST2, GROUP, PROJECT and EXAM scheme to "+selected.length+
          " selected class-subject scopes? Existing saved marks are strictly preserved."))return;
        const apply=byId("sbaStandardizeApply");apply.disabled=true;
        try{
          const result=await call("school-standardize",{action:"apply",term_id:state.term,selected_scopes:selected,
            expected_fingerprint:data.fingerprint,policy_note:note,confirm:"APPROVE FIVE-COMPONENT SBA"});
          if(!result.changes_applied||Number(result.changed_scopes)!==selected.length)
            throw new Error("The school database did not confirm the complete approved transition.");
          P.closeModal();
          state.standardizationPreview=null;
          await renderSba();
          notify(result.changed_scopes+" approved subject scopes now use the same five-column SBA register. Existing saved marks remain unchanged.","success");
        }catch(e){
          P.showMessage("sbaStandardizeMessage",P.friendly(e)+
            " No partial marks or policy transition should be assumed. Refresh the preview before retrying.");
        }finally{if(apply.isConnected)apply.disabled=false;}
      };
    }catch(e){notify("Five-column school review could not open: "+P.friendly(e)+". No subject scheme was changed.","error");}
    finally{if(trigger?.isConnected){trigger.disabled=false;trigger.removeAttribute("aria-busy");}}
  }

  async function loadRoster(){
    lockEntry();const epoch=registerEpoch;
    setContent(header("Preparing your assigned class and subject marks.")+loading("Loading enrolled learners and assessments"));
    const query=new URLSearchParams(scope()).toString();
    const response=await api().request("/api/sba/roster?"+query);
    if(epoch!==registerEpoch)return;
    state.roster=response?.result||{};
    renderTable();
  }
  const rowInput=(r,c)=>{
    const v=r.raw_scores?.[c.id],value=(v===null||v===undefined)?"":text(v);
    return '<label class="sba-cell-label"><span class="sr-only">'+esc(r.student_name)+" · "+esc(c.name)+'</span>'+
      '<input data-sba-component="'+esc(c.id)+'" data-raw-original="'+esc(value)+'" aria-label="'+esc(r.student_name+", "+c.name+", maximum "+fmt(c.maximum_score))+
      '" type="number" min="0" max="'+esc(text(c.maximum_score))+'" step="0.01" inputmode="decimal" placeholder="—" value="'+esc(value)+'"'+(canScore(r)?"":" disabled")+'></label>';
  };
  function rowValues(rowEl){
    const values={},errors=[];
    for(const input of formInputs(rowEl)){
      const id=input.dataset.sbaComponent,raw=input.value.trim();
      if(raw===""){if(input.dataset.rawOriginal!=="")errors.push("Previously saved scores cannot be cleared here.");continue;}
      const number=Number(raw),max=Number(input.max);
      if(!Number.isFinite(number)||number<0||number>max||Math.round(number*100)!==number*100)
        errors.push("A component is outside its allowed 0–"+fmt(max)+" range.");
      else values[id]=number;
    }
    return {values,errors};
  }
  function assessmentPreview(rowEl,r){
    const parsed=rowValues(rowEl),components=arr(state.roster.components);
    const count=components.filter(c=>c.required&&Object.hasOwn(parsed.values,c.id)).length;
    const complete=count===required().length&&required().length>0;
    const total=complete?Math.round(components.reduce((sum,c)=>sum+Math.floor(((parsed.values[c.id]??0)/Number(c.maximum_score)*Number(c.weight))*100+0.500000001)/100,0)*100)/100:null;
    const dirty=formInputs(rowEl).some(el=>el.value.trim()!==el.dataset.rawOriginal);
    return {...parsed,complete,total,dirty};
  }
  function refreshRow(rowEl){
    const r=rowById(rowEl.dataset.enrollment),summary=assessmentPreview(rowEl,r);
    const total=rowEl.querySelector("[data-sba-total]");
    const status=rowEl.querySelector("[data-sba-progress]");
    const button=rowEl.querySelector("[data-sba-save]");
    if(total)total.textContent=summary.complete?fmt(summary.total)+"%":"Incomplete";
    const valid=!summary.errors.length;
    const saved=valid&&!summary.dirty&&Object.keys(summary.values).length>0;
    if(status){
      status.textContent=!valid?"Check entries":summary.complete?"Complete":"Incomplete";
      status.dataset.complete=String(valid&&summary.complete);
    }
    if(button){
      button.textContent=rowEl.dataset.saving?"Saving…":saved?"Saved":summary.dirty&&valid?"Save":"Not saved";
      button.dataset.saved=String(saved);
      const hint=rowEl.querySelector("[data-sba-unsaved]");
      if(hint)hint.hidden=!summary.dirty||!valid||Boolean(rowEl.dataset.saving);
    }
    const grade=rowEl.querySelector("[data-sba-grade]");
    if(grade)grade.textContent=summary.dirty||!summary.complete?"—":r.grade||"—";
    rowEl.classList.toggle("is-dirty",summary.dirty);
    rowEl.classList.toggle("is-invalid",summary.errors.length>0);
    if(button)button.disabled=!canScore(r)||!summary.dirty||Boolean(summary.errors.length)||state.busy;
    return summary;
  }
  function unsaved(){
    return Array.from(byId("sbaGrid")?.querySelectorAll("tbody tr[data-enrollment]")||[])
      .some(row=>assessmentPreview(row,rowById(row.dataset.enrollment)).dirty);
  }
  async function changeScope(updates){
    if(unsaved()&&!await confirmChange("Unsaved marks will be discarded when you change class, subject or term. Continue?")){
      byId("sbaYear").value=state.year;byId("sbaTerm").value=state.term;
      byId("sbaClass").value=state.classId;byId("sbaSubject").value=state.subject;return;
    }
    lockEntry();
    Object.assign(state,updates);
    if(state.context?.enabled){
      if("year" in updates)state.term="";
      if("term" in updates){state.classId="";state.subject="";}
      if("classId" in updates)state.subject="";
      alignApprovedScope();
    }else{
      if("year" in updates){
        const list=currentTermList();state.term=(list.find(x=>x.is_active)||list[0]||{}).id||"";
      }
      if("classId" in updates)state.subject=currentSubjects()[0]?.subject_id||"";
    }
    if(state.term&&state.classId&&state.subject)await loadRoster();
    else renderTable();
  }
  function renderTable(){
    const years=arr(state.context.academic_years),terms=currentTermList(),classes=[...new Map(currentAssignments().map(a=>[a.class_id,{id:a.class_id,name:a.class_name}])).values()];
    const subjects=currentSubjects().map(a=>({id:a.subject_id,name:a.subject_name}));
    const components=arr(state.roster.components),rows=arr(state.roster.rows);
    const schemeName=state.roster.scheme?.name||"Assessment scheme";
    const schoolCode=window.EdusentiaShell?.displaySchoolCode?.()||String(window.EdusentiaShell?.state?.session?.membership?.tenantCode||
      window.EdusentiaShell?.state?.boot?.tenant?.code||"").split("-")[0];
    const className=classes.find(c=>c.id===state.classId)?.name||"";
    const subjectName=subjects.find(s=>s.id===state.subject)?.name||"";
    const termName=terms.find(t=>t.id===state.term)?.name||"";
    const yearName=years.find(y=>y.id===state.year)?.name||"";
    const displaySchemeName=schemeName==="Edusentia SBA 50:50 Five-Component Default"?
      [schoolCode,className,subjectName,"SBA 50:50 Pilot -",termName,yearName].filter(Boolean).join(" "):
      schemeName;
    const submission=state.roster.submission||{},reviewed=["approved","submitted"].includes(submission.status);
    const writable=editable(),allReady=rows.length>0&&rows.every(r=>{
      const values=r.raw_scores||{};return required().every(c=>Object.hasOwn(values,c.id));
    });
    const completed=rows.filter(r=>required().every(c=>Object.hasOwn(r.raw_scores||{},c.id))).length;
    let cards=[
      ["Enrolled learners",rows.length,"Roster for selected class"],
      ["Completed",completed,"All required components saved"],
      ["Missing",rows.length-completed,"Learners awaiting entries"],
      ["Assessment scheme",displaySchemeName,"Weights are school configured"]
    ];
    let headerContent=header(role()==="system_admin"?"Review marks by class and subject. Confirm teacher unavailability before making changes.":"Enter each raw mark once. The existing Report Card engine calculates the official total.");
    headerContent+='<section class="panel pad sba-filters"><div class="sba-filter-row">'+
      '<label class="field"><span>Academic year</span><select id="sbaYear">'+options(years,"id","name",state.year)+'</select></label>'+
      '<label class="field"><span>Term</span><select id="sbaTerm">'+options(terms,"id","name",state.term)+'</select></label>'+
      '<label class="field"><span>Assigned class</span><select id="sbaClass">'+options(classes,"id","name",state.classId)+'</select></label>'+
      '<label class="field"><span>Subject</span><select id="sbaSubject">'+options(subjects,"id","name",state.subject)+'</select></label></div>'+
      '<div class="sba-policy"><strong>'+esc(displaySchemeName)+'</strong>'+selectedScopeCaption(className,subjectName,yearName,termName)+
      '<span>All marks use the school-approved component maximums and weights. Blank is missing, not zero.</span></div></section>';
    headerContent+='<div class="sba-metrics">'+cards.map(([label,value,detail])=>
      '<section class="sba-metric"><span>'+esc(text(label))+'</span><strong>'+esc(text(value))+'</strong><small>'+esc(detail)+'</small></section>'
    ).join("")+'</div>';
    headerContent+='<div class="sba-components">'+components.map(c=>
      '<div class="sba-component"><span>'+esc(c.name)+'</span><strong>'+esc(fmt(c.maximum_score))+' marks</strong><small>Weight '+esc(fmt(c.weight))+'%</small></div>'
    ).join("")+'</div>';
    const stateLabel=role()==="system_admin"?"Administrator saves are recorded in the audit trail.":reviewed?"Entry temporarily locked ("+submission.status+")":!state.roster.writable?"Read-only: term closed, restricted role, or assessment deadline reached":submission.status==="changes_requested"?"Correction requested: "+text(submission.review_note):"Entry window open";
    const rowHtml=rows.map((r,i)=>{
      const inputs=components.map(c=>'<td>'+rowInput(r,c)+'</td>').join("");
      return '<tr data-enrollment="'+esc(r.enrollment_id)+'" data-index="'+i+'">'+
        '<th scope="row"><span class="sba-learner">'+esc(r.student_name)+'</span><small>'+esc(r.admission_no||"")+'</small></th>'+
        inputs+'<td class="sba-final" data-sba-total>'+(r.complete?esc(fmt(r.total_score||0))+"%":"Incomplete")+'</td>'+
        '<td data-sba-grade>'+esc(r.grade||"—")+'</td><td><span data-sba-progress>'+(r.complete?"Complete":"Missing marks")+'</span></td>'+
        '<td><button class="button secondary small" data-sba-save="'+esc(r.enrollment_id)+'" type="button" disabled>Save</button><small data-sba-unsaved hidden>Not saved</small></td></tr>';
    }).join("");
    headerContent+='<section class="panel sba-grid-panel">'+
      (role()==="system_admin"?'<div id="sbaGate">'+entryControls()+'</div>':'')+'<div class="sba-grid-toolbar"><div><h4>Score entry register</h4><p>'+esc(stateLabel)+'</p></div>'+
      '<div class="sba-grid-actions"><input id="sbaSearch" aria-label="Find learner" placeholder="Search learner" value="'+esc(state.search)+'">'+
      '<select id="sbaFilter" aria-label="Filter learners"><option value="all">All learners</option><option value="missing">Missing marks</option><option value="ready">Complete</option></select>'+
      '<button class="button secondary" id="sbaExport" type="button">Export scores / CSV template</button>'+
      '<button class="button secondary" id="sbaImport" type="button"'+(editable()?'':' disabled')+'>Import CSV scores</button>'+
      '<input id="sbaImportFile" type="file" accept=".csv,text/csv" hidden aria-label="Choose SBA CSV file">'+
      '<button class="button secondary" id="sbaRefresh" type="button">Refresh</button></div></div>'+
      '<div class="sba-table-scroll" id="sbaGrid"><table><thead><tr><th scope="col">Learner</th>'+
      components.map(c=>'<th scope="col"><span>'+esc(c.code)+'</span><small>Out of '+esc(fmt(c.maximum_score))+'</small></th>').join("")+
      '<th scope="col">Total</th><th scope="col">Grade</th><th scope="col">Entry state</th><th scope="col">Action</th></tr></thead>'+
      '<tbody>'+rowHtml+'</tbody></table></div>'+
      '<div class="sba-bottom"><div><span class="sba-footnote">Raw scores are preserved as entered. Weighted values are calculated on the server.</span></div>'+
      '<div class="sba-footer-actions"><button id="sbaSaveAll" class="button primary" '+(!writable?"disabled":"")+'>Save changed rows</button>'+
      (writable&&role()!=="system_admin"?'<button id="sbaSubmit" class="button secondary" '+(!allReady?"disabled":"")+'>Submit for review</button>':"")+
      (isLeader()&&submission.status==="submitted"?'<button id="sbaReturn" class="button secondary">Request changes</button><button id="sbaApprove" class="button primary">Approve scores</button>':"")+
      (role()==="system_admin"?'<button id="sbaAddScope" class="button secondary">Add pilot scope</button><button id="sbaStandardize" class="button secondary">Apply school-wide five-column SBA standard</button><button id="sbaDisable" class="button ghost">Disable SBA Entry</button>':"")+
      '</div></div></section><p id="sbaMessage" class="form-message hidden" role="status"></p>';
    setContent(headerContent);
    byId("sbaYear").onchange=e=>changeScope({year:e.target.value});
    byId("sbaTerm").onchange=e=>changeScope({term:e.target.value});
    byId("sbaClass").onchange=e=>changeScope({classId:e.target.value});
    byId("sbaSubject").onchange=e=>changeScope({subject:e.target.value});
    byId("sbaRefresh").onclick=async()=>{if(unsaved()&&!await confirmChange("Discard your unsaved changes and refresh?"))return;await loadRoster();};
    byId("sbaSearch").oninput=e=>{state.search=e.target.value;filterTable();};
    byId("sbaFilter").value=state.statusFilter;
    byId("sbaFilter").onchange=e=>{state.statusFilter=e.target.value;filterTable();};
    if(role()==="system_admin"){
      bindEntry();
      for(const id of ["sbaImport","sbaExport","sbaImportFile"]){
        const control=byId(id);if(control){control.disabled=true;control.hidden=true;control.remove?.();}
      }
    }else{
      byId("sbaExport").onclick=exportTemplate;
      byId("sbaImport").onclick=()=>byId("sbaImportFile").click();
      byId("sbaImportFile").onchange=importCsv;
    }
    byId("sbaSaveAll")?.addEventListener("click",saveAll);
    byId("sbaSubmit")?.addEventListener("click",submit);
    byId("sbaApprove")?.addEventListener("click",()=>review("approved"));
    byId("sbaReturn")?.addEventListener("click",()=>review("changes_requested"));
    byId("sbaDisable")?.addEventListener("click",disable);
    byId("sbaStandardize")?.addEventListener("click",launchStandardization);
    byId("sbaAddScope")?.addEventListener("click",async()=>{
      if(unsaved()&&!await confirmChange("Unsaved marks will be discarded when opening pilot management. Continue?"))return;
      state.manageScopes=true;state.activationPreview=null;state.policyNote="";
      renderDisabled();
    });
    byId("sbaGrid").querySelectorAll("[data-sba-component]").forEach(input=>{
      input.addEventListener("input",()=>{refreshRow(input.closest("tr"));filterTable();});
    });
    byId("sbaGrid").querySelectorAll("[data-sba-save]").forEach(button=>{
      button.onclick=()=>saveRow(button.closest("tr"));
    });
    filterTable();
  }
  function filterTable(){
    const find=state.search.toLowerCase().trim(),mode=state.statusFilter;
    for(const tr of Array.from(byId("sbaGrid")?.querySelectorAll("tbody tr[data-enrollment]")||[])){
      const row=rowById(tr.dataset.enrollment),result=refreshRow(tr);
      tr.hidden=!(text(row.student_name).toLowerCase().includes(find)||text(row.admission_no).toLowerCase().includes(find))||
        (mode==="missing"&&result.complete)||(mode==="ready"&&!result.complete);
    }
  }
  async function saveRow(tr){
    const row=rowById(tr.dataset.enrollment),preview=refreshRow(tr);
    if(!canScore(row)||!preview.dirty||state.busy)return;
    if(preview.errors.length)return notify(preview.errors[0],"error");
    const changes=formInputs(tr).filter(x=>x.value.trim()!==x.dataset.rawOriginal).map(x=>({
      component_id:x.dataset.sbaComponent,raw_score:Number(x.value.trim())
    }));
    if(changes.some(x=>!Number.isFinite(x.raw_score)))return notify("Missing and invalid marks cannot be saved.","error");
    if(!changes.length)return;
    const originals=new Map(formInputs(tr).map(input=>[input,input.value.trim()]));
    const grant=entry;
    if(grant)recordActivity();
    state.busy=true;tr.dataset.saving="true";refreshRow(tr);
    try{
      const result=await call("save",{...scope(),enrollment_id:row.enrollment_id,expected_version:Number(row.report_version||0),
        ...(grant?{entry_key:grant.key}:{}),request_id:crypto.randomUUID(),components:changes,reason:role()==="system_admin"?"School administrator SBA entry":"Teacher SBA Scores Entry"});
      if(grant&&grant!==entry)return;
      if(result.entry_locked){expire("Entry expired or the assignment changed.");return;}
      if(!result.saved)throw new Error("The database did not confirm this save.");
      row.report_version=result.report_version;
      row.report_id=result.report_id;
      row.total_score=result.total_score;
      row.grade=result.grade;
      row.raw_scores=row.raw_scores||{};
      for(const change of changes)row.raw_scores[change.component_id]=change.raw_score;
      for(const [input,value] of originals)input.dataset.rawOriginal=value;
      notify("Saved "+row.student_name+" successfully. Report Cards use these same marks.","success");
    }catch(e){notify(P.friendly(e),"error");}
    finally{delete tr.dataset.saving;state.busy=false;if(!grant||grant===entry){refreshRow(tr);filterTable();}}
  }
  async function saveAll(){
    const rows=Array.from(byId("sbaGrid")?.querySelectorAll("tbody tr[data-enrollment]")||[]);
    const original=entry;
    for(const row of rows){
      if(original&&original!==entry)break;
      if(assessmentPreview(row,rowById(row.dataset.enrollment)).dirty){
        await saveRow(row);
        if(assessmentPreview(row,rowById(row.dataset.enrollment)).dirty)break;
      }
    }
  }
  async function submit(){
    if(unsaved())return notify("Save all edited rows before submitting.","error");
    if(!await confirmChange("Submit all completed marks for this class and subject for Principal review?"))return;
    try{await call("submit",scope());await loadRoster();notify("Scores submitted for review.","success");}
    catch(e){notify(P.friendly(e),"error");}
  }
  async function review(decision){
    P.openModal(decision==="approved"?"Approve SBA Scores":"Request SBA Corrections",
      "Review this class and subject submission before recording your decision.",
      '<label class="field"><span>Review note</span><textarea id="sbaReviewNote" maxlength="600" rows="4" placeholder="Add guidance or a reason for the teacher"></textarea></label><p id="sbaReviewMessage" class="form-message hidden" role="alert"></p>',
      '<button class="button ghost" id="sbaCancelReview" type="button">Cancel</button><button class="button primary" id="sbaApplyReview" type="button">Record decision</button>');
    byId("sbaCancelReview").onclick=P.closeModal;
    byId("sbaApplyReview").onclick=async()=>{
      const note=(byId("sbaReviewNote")?.value||"").trim(),button=byId("sbaApplyReview");
      if(decision==="changes_requested"&&!note){P.showMessage("sbaReviewMessage","Explain what the teacher should correct.");return;}
      if(!await confirmChange((decision==="approved"?"Approve":"Return")+" these scores for the selected class and subject?"))return;
      button.disabled=true;
      try{
        await call("review",{...scope(),decision,review_note:note,expected_version:Number(state.roster.submission?.version||0)});
        P.closeModal();await loadRoster();notify("Review decision recorded.","success");
      }catch(e){P.showMessage("sbaReviewMessage",P.friendly(e));}
      finally{if(button.isConnected)button.disabled=false;}
    };
  }
  async function disable(){
    if(!await confirmChange("Disable the SBA Scores Entry workspace for this school? Saved marks remain unchanged."))return;
    try{
      await call("configure",{enabled:false,policy_note:"Feature temporarily disabled by school administrator"});
      if(window.EdusentiaShell?.state?.boot)window.EdusentiaShell.state.boot.sba_entry_enabled=false;
      await renderSba();
    }catch(e){notify(P.friendly(e),"error");}
  }
  async function importCsv(event){
    const file=event.target.files?.[0];event.target.value="";
    if(!file||!editable())return;
    if(file.size<10||file.size>96*1024)return notify("Choose a CSV file smaller than 96 KB.","error");
    if(unsaved())return notify("Save your edited rows before importing a CSV file.","error");
    try{
      const parsed=P.csvParse(await file.text());
      if(!parsed.length||parsed.length>80)return notify("Import 1 to 80 learners per CSV file.","error");
      const years=arr(state.context.academic_years),terms=arr(state.context.terms);
      const yearName=years.find(y=>y.id===state.year)?.name||"";
      const termName=terms.find(t=>t.id===state.term)?.name||"";
      const assignment=currentAssignments().find(a=>a.class_id===state.classId&&a.subject_id===state.subject)||{};
      const codes=arr(state.roster.components).map(c=>String(c.code).toLowerCase());
      const allowed=new Set(["academic_year","term","class","subject","admission_number",...codes]);
      const errors=[];
      const rows=parsed.map((row,index)=>{
        for(const key of Object.keys(row)){
          if(!allowed.has(key))errors.push("Row "+(index+2)+": unknown column "+key);
        }
        if(row.academic_year!==yearName||row.term!==termName||
          row.class!==assignment.class_name||row.subject!==assignment.subject_name)
          errors.push("Row "+(index+2)+": academic year, term, class or subject differs from your selection");
        const marks={};
        for(const code of codes){
          const raw=String(row[code]??"").trim();
          if(raw==="")continue;
          if(!/^\d+(?:\.\d{1,2})?$/.test(raw)){
            errors.push("Row "+(index+2)+": "+code+" must be a number with up to 2 decimal places");
          }else marks[code]=Number(raw);
        }
        return {admission_no:row.admission_number||"",marks};
      });
      if(errors.length){notify(errors.slice(0,3).join(" | ")+(errors.length>3?" and more.":""),"error");return;}
      const preview=await call("import/validate",{...scope(),rows});
      const issues=arr(preview.errors);
      if(!preview.valid){
        P.openModal("SBA CSV validation issues","No marks were saved. Correct the file and try again.",
          '<section class="panel pad"><h4>'+issues.length+' issue(s) detected</h4>'+
          '<ul>'+issues.slice(0,35).map(item=>'<li>Row '+esc(item.row)+': '+esc(item.error)+'</li>').join("")+'</ul></section>',
          '<button id="sbaImportClose" class="button secondary" type="button">Close</button>');
        byId("sbaImportClose").onclick=P.closeModal;
        return;
      }
      P.openModal("Review SBA CSV import","All entries were checked by the school database and are ready to save.",
        '<section class="panel pad"><h4>Validated import</h4><p><strong>'+esc(preview.row_count)+
        ' learners</strong> for '+esc(assignment.class_name)+' · '+esc(assignment.subject_name)+'</p>'+
        '<p class="muted">Only supplied numeric marks will change. Omitted marks remain missing; existing other component scores are preserved. Commit is atomic, so a stale report blocks the entire import.</p>'+
        '<p id="sbaImportMessage" class="form-message hidden" role="alert"></p></section>',
        '<button id="sbaImportCancel" class="button ghost" type="button">Cancel</button>'+
        '<button id="sbaImportCommit" class="button primary" type="button">Save all validated marks</button>');
      byId("sbaImportCancel").onclick=P.closeModal;
      byId("sbaImportCommit").onclick=async()=>{
        if(!await confirmChange("Save "+preview.row_count+" validated learners' marks?"))return;
        const button=byId("sbaImportCommit");button.disabled=true;
        try{
          const saved=await call("import/commit",{preview_id:preview.preview_id,digest:preview.digest});
          if(!Number.isInteger(Number(saved.imported))||Number(saved.imported)!==Number(preview.row_count))
            throw new Error("The database did not confirm the complete import");
          P.closeModal();await loadRoster();
          notify(saved.imported+" learners' marks imported successfully into Report Cards.","success");
        }catch(e){P.showMessage("sbaImportMessage",P.friendly(e));}
        finally{if(button.isConnected)button.disabled=false;}
      };
    }catch(e){notify(P.friendly(e),"error");}
  }
  async function exportTemplate(){
    const components=arr(state.roster?.components),codes=components.map(c=>c.code);
    const header=["academic_year","term","class","subject","admission_number",...codes];
    const y=arr(state.context?.academic_years).find(x=>x.id===state.year)?.name||"";
    const t=arr(state.context?.terms).find(x=>x.id===state.term)?.name||"";
    const a=currentAssignments().find(x=>x.class_id===state.classId&&x.subject_id===state.subject)||{};
    const rows=arr(state.roster?.rows).map(r=>[y,t,a.class_name,a.subject_name,r.admission_no,...codes.map(code=>{
      const c=components.find(x=>x.code===code);return r.raw_scores?.[c.id]??"";
    })]);
    const csv=[header,...rows].map(row=>row.map(escapeCsv).join(",")).join("\r\n");
    const result=await downloadBlob("SBA-"+text(a.class_name).replace(/\W+/g,"-")+"-"+text(a.subject_name).replace(/\W+/g,"-")+".csv",new Blob(["\uFEFF"+csv],{type:"text/csv;charset=utf-8"}),{reportTitle:"SBA scores"});
    if(!result?.cancelled&&result?.saved!==false)notify("Authorized class score template downloaded. Keep student data private.","success");
  }
  window.EdusentiaSbaScores=Object.freeze({preview:(components,values)=>{
    const required=arr(components).filter(c=>c.required);
    if(required.some(c=>!Object.hasOwn(values,c.id)))return {complete:false,total:null};
    return {complete:true,total:Math.round(arr(components).reduce((sum,c)=>sum+Math.floor((Number(values[c.id]||0)/Number(c.maximum_score)*Number(c.weight))*100+0.500000001)/100,0)*100)/100};
  }});
  registerView({id:"sba_scores",label:"SBA Scores Entry",icon:"▤",
    subtitle:"Classroom assessment and examination scores",
    roles:["system_admin","principal","class_teacher","subject_teacher"],
    when:boot=>boot?.sba_entry_enabled===true||role()==="system_admin",
    render:renderSba});
})();
