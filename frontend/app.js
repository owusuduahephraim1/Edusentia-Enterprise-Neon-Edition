// Worker-backed certified shell parity for the Neon Edition.
// Unified blueprint authentication routes platform and tenant identities through the shared public sign-in.
(() => {
  "use strict";

  const byId = id => document.getElementById(id);
  const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[c]));
  const api = () => window.EdusentiaApi;
  const SYSTEM_QUALIFICATIONS=Object.freeze(["PhD","MSc Degree","Bachelor Degree","HND","Diploma","SHS"]);
  window.EdusentiaSystemLists=window.EdusentiaSystemLists||{};
  window.EdusentiaSystemLists.qualifications=SYSTEM_QUALIFICATIONS;
  function qualificationOptions(value=""){
    const legacy=String(value||"").trim(),options=[...SYSTEM_QUALIFICATIONS];
    if(legacy&&!options.includes(legacy))options.unshift(legacy);
    return `<option value="">Select qualification</option>${options.map(item=>`<option value="${escapeHtml(item)}" ${item===legacy?"selected":""}>${escapeHtml(item)}${!SYSTEM_QUALIFICATIONS.includes(item)?" (legacy)":""}</option>`).join("")}`;
  }
  const turnstileSiteKey = String(window.EDS_MASTER_CONFIG?.turnstileSiteKey || "").trim();
  const platformMode = new URLSearchParams(location.search).get("platform")==="1";
  const state = {session:null, boot:null, access:null, view:"dashboard", loginSchool:null, authScope:platformMode?"platform":"tenant", brandLogoUrl:"", initialDashboardBootstrap:false};
  let turnstileToken = "", turnstileWidgetId = null, turnstileCallbackAt = 0, mfaChallenge = "", pendingSession = null, pendingScope = state.authScope;
  let registrationToken = "", registrationWidgetId = null, recoveryTurnstileToken = "", recoveryWidgetId = null;

  const NAV = [
    {id:"dashboard",label:"Dashboard",icon:"▦",subtitle:"Academic performance overview",render:renderDashboard},
    {id:"student_services",nav:false,label:"Student Services",icon:"◎",subtitle:"Admissions, wellbeing, health, communication, boarding and alumni",roles:["principal","class_teacher","subject_teacher"],render:renderStudentServices},
    {id:"academics",label:"Academics",icon:"⌘",subtitle:"Academic structure and assessment",permission:"manage_academics",render:renderAcademics},
    {id:"students",label:"Students",icon:"◉",subtitle:"Student records and enrolment",roles:["system_admin","class_teacher","subject_teacher"],render:renderStudents},
    // Always reserve the academic history navigation entry in the core shell.
    // The workspace implementation below replaces this fallback when its module loads.
    {id:"history",label:"Student Academic History",icon:"▧",subtitle:"Official academic transcripts, cumulative published results, and verification",roles:["system_admin","principal","class_teacher","subject_teacher"],feature:"academic_history",render:()=>{byId("content").innerHTML='<section class="panel pad"><h3>Student Academic History</h3><p>The academic history workspace is not ready. Refresh the application and try again.</p></section>';}},
    {id:"staff",label:"Staff & HR",icon:"♙",subtitle:"Staff directory, employment records and leave",roles:["system_admin","principal"],render:renderStaff},
    {id:"teachers",label:"Teachers",icon:"♜",subtitle:"Teacher records and assignments",permission:"manage_teachers",render:renderTeachers},
    {id:"headteachers",label:"Principals",icon:"★",subtitle:"Principal records and appointments",permission:"manage_headteachers",render:renderPrincipal},
    {id:"school_payments",label:"School Payment Settings",icon:"₵",subtitle:"Verify the school wallet and manage MoMo collections",feature:"finance_fees",roles:["system_admin"],render:()=>renderSchoolPayments()},
    {id:"finance",label:"Finance",icon:"¤",subtitle:"Fees, statements and payroll operations",feature:"finance_fees",roles:["system_admin","accountant","accounts_office","parent_guardian","student","class_teacher","subject_teacher"],nav:false,render:renderFinance},
    {id:"children",label:"My Children",icon:"♥",subtitle:"Published academic records",roles:["parent_guardian"],render:renderChildren},
    {id:"notifications",label:"Notifications",icon:"◆",subtitle:"School and workflow alerts",feature:"notifications",render:renderNotifications}
  ];

  const ROLE_NAV_IDS=Object.freeze({
    system_admin:["dashboard","operations","students","staff","history","teachers","headteachers","academics","school_calendar","timetable","prospectus","delegations","reports","certificates","id_cards","insights","users","compliance","audit","backup_restore","plan_upgrade","license_capacity","notifications","settings"],
    principal:["dashboard","staff","history","attendance_navigator","timetable","delegations","reports","certificates","insights","notifications"],
    class_teacher:["dashboard","teacher_profile","my_class","attendance","my_subjects","students","history","timetable","reports","insights","notifications"],
    subject_teacher:["dashboard","teacher_profile","my_subjects","students","history","timetable","reports","insights","notifications"],
    parent_guardian:["dashboard","children","notifications"],
    accountant:["dashboard","notifications"],
    accounts_office:["dashboard","notifications"],
    student:["dashboard"]
  });
  const LEGACY_LICENSE_FEATURE_FALLBACKS=Object.freeze({id_cards:"core_records",timetable:"core_records",school_prospectus:"core_records"});
  function role(){return String(state.session?.membership?.role || state.boot?.capabilities?.role || "").toLowerCase();}
  function packageSchoolLogo(){return String(window.EDS_MASTER_CONFIG?.logoPath||"assets/school-logo.png");}
  async function resolveTenantLogoSource(tenant=state.boot?.tenant||{}){
    const stored=String(tenant?.settings?.logo_url||tenant?.logo_url||"").trim();
    if(!stored||stored==="assets/school-logo.png")return packageSchoolLogo();
    if(!stored.startsWith("tenants/"))return stored;
    try{
      const blob=await api().downloadFile(stored);
      if(state.brandLogoUrl)URL.revokeObjectURL(state.brandLogoUrl);
      state.brandLogoUrl=URL.createObjectURL(blob);
      return state.brandLogoUrl;
    }catch{return packageSchoolLogo();}
  }
  async function applyTenantBrandLogo(tenant=state.boot?.tenant||{}){
    const source=await resolveTenantLogoSource(tenant),name=tenant?.name||"School";
    const image=byId("brandLogo");if(image){image.src=source;image.alt=name+" official logo";}
    document.querySelectorAll("[data-school-logo]").forEach(node=>{node.src=source;node.alt=name+" official logo";});
    return source;
  }
  async function certified(operation,args={}){const response=await api().certifiedRpc(operation,args);return response?.result??null;}
  function permissionEnabled(code){return Boolean(state.boot?.permissions?.[code]);}
  function featureEnabled(code){
    if(state.boot?.tenant?.verified_ownership==="government"&&["finance_fees","finance_statements","financial_holds"].includes(code))return false;
    if(!code)return true;
    const flags=state.boot?.license?.plan?.feature_flags||{};
    if(Object.prototype.hasOwnProperty.call(flags,code))return flags[code]===true;
    if(code==="staff_id_cards")return Object.prototype.hasOwnProperty.call(flags,"id_cards")?flags.id_cards===true:flags.core_records===true;
    const parent=LEGACY_LICENSE_FEATURE_FALLBACKS[code];
    return parent?flags[parent]===true:false;
  }
  function can(item){
    const r=role();
    if(item.permission&&!permissionEnabled(item.permission)&&r!=="system_admin")return false;
    if(item.roles&&!item.roles.includes(r))return false;
    if(item.hideFor?.includes(r))return false;
    if(item.feature&&!featureEnabled(item.feature)&&r!=="system_admin")return false;
    if(typeof item.when==="function"&&!item.when(state.boot,state.session))return false;
    return true;
  }
  function planUpgradeRequired(item){return role()==="system_admin"&&Boolean(item?.feature)&&!featureEnabled(item.feature);}
  function renderPlanUpgradeRequired(item){
    const plan=state.boot?.license?.plan||{};
    byId("content").innerHTML=`
      <div class="page-head"><div><h3>${escapeHtml(item.label)}</h3><p>${escapeHtml(item.subtitle||"Licensed school module")}</p></div></div>
      <section class="panel pad"><div class="license-banner warning"><div><strong>Plan upgrade required</strong><span>This operational workspace is part of the original Edusentia blueprint, but the <b>${escapeHtml(item.feature)}</b> entitlement is not enabled on the current ${escapeHtml(plan.name||plan.code||"school")} plan.</span></div></div>
      <p class="muted">The navigation section remains visible so the System Administrator has the same blueprint workspace structure. Data-changing operations stay disabled until the required plan entitlement is activated.</p>
      <div class="button-row"><button class="button primary" id="openUpgradePlan" type="button">Open Upgrade Plan</button></div></section>`;
    byId("openUpgradePlan")?.addEventListener("click",()=>navigate("plan_upgrade"));
  }
  function orderedNavItems(){
    if(role()==="student")return window.EdusentiaLearner?.menu()||[];
    const staffItems=items=>state.boot?.tenant?.institution_type==="senior_high"&&window.EdusentiaLearner&&["system_admin","principal","class_teacher","subject_teacher"].includes(role())?
      [...items,{id:"shs_board",label:"Student Portal",subtitle:"Class resources and assignments",icon:"▤",render:window.EdusentiaLearner.staffBoard}]:items;
    if(role()==="parent_guardian"&&window.EdusentiaFamily)return window.EdusentiaFamily.menu();
    let order=ROLE_NAV_IDS[role()]||["dashboard"];
    if(["class_teacher","subject_teacher"].includes(role())){
      // Place this teaching feature directly after My Subjects, as proposed.
      const index=order.indexOf("my_subjects");
      order=index<0?[...order,"teacher_library"]:
        [...order.slice(0,index+1),"teacher_library",...order.slice(index+1)];
      const sbaIndex=order.indexOf("teacher_library");
      order=[...order.slice(0,sbaIndex+1),"sba_scores",...order.slice(sbaIndex+1)];
    }else if(["system_admin","principal"].includes(role())){
      order=[...order,"teacher_library","sba_scores"];
    }
    if(["system_admin","principal"].includes(role())){
      // Ghana readiness is additive; preserve legacy school-calendar and role parity order.
      const anchor=role()==="system_admin"?"school_calendar":"notifications";
      const index=order.indexOf(anchor);
      order=index<0?[...order,"ghana_standards"]:
        [...order.slice(0,index+1),"ghana_standards",...order.slice(index+1)];
    }
    if(order.includes("reports")&&["system_admin","principal","class_teacher","subject_teacher"].includes(role())){
      order=order.flatMap(item=>item==="reports"?[item,"archive_records"]:[item]);
    }
    // School collections have their own role and feature checks, independent of payroll.
    if(role()==="system_admin"){
      order=order.flatMap(id=>id==="insights"?[id,"school_payments"]:[id]);
    }
    if(state.boot?.tenant?.verified_ownership==="government"){
      order=order.filter(id=>!["finance","school_payments"].includes(id));
      const accounts=["accountant","accounts_office"].includes(role());
      if(accounts||["system_admin","principal"].includes(role())){
        const funds=window.EdusentiaFunds?.menu(role())||[];
        const other=order.map(id=>NAV.find(x=>x.id===id)).filter(item=>item&&item.nav!==false&&can(item));
        return accounts?[...funds,...other.filter(x=>x.id!=="dashboard")]:staffItems([...other.slice(0,1),...funds,...other.slice(1)]);
      }
    }
    const byIdMap=new Map(NAV.map(item=>[item.id,item]));
    if(state.boot?.tenant?.institution_type!=="senior_high")return order.map(id=>byIdMap.get(id)).filter(item=>item&&item.nav!==false&&can(item));
    return staffItems(order.map(id=>byIdMap.get(id)).filter(item=>item&&item.nav!==false&&can(item)));
  }
  function navLabel(item){
    if(item.id!=="finance")return item.label;
    const r=role();
    if(["accountant","accounts_office"].includes(r))return "Accounts Office";
    if(r==="parent_guardian")return "Fees";
    if(r==="student")return "My Academics & Fees";
    if(["class_teacher","subject_teacher"].includes(r))return featureEnabled("payroll")?"My Salary":"Finance";
    return featureEnabled("payroll")?"Finance & Payroll":"Finance";
  }
  function canCreateStudent(){return ["system_admin","principal","academic_admin","records_officer"].includes(role());}

  const EXTERNAL_NAV_VIEW_PREFIX="extension:";
  const externalNavRegistry=new Map();
  let externalNavReplay=false,externalNavScanScheduled=false,externalNavObserver=null;
  function externalNavKey(value){
    let hash=2166136261;
    for(const ch of String(value||"external")){hash^=ch.charCodeAt(0);hash=Math.imul(hash,16777619);}
    return (hash>>>0).toString(36);
  }
  function externalNavIdentity(button){
    if(!button)return "";
    if(button.dataset.edusentiaExternalView)return button.dataset.edusentiaExternalView;
    const datasetIdentity=[
      button.dataset.studentModule&&`student:${button.dataset.studentModule}`,
      button.dataset.studentServices&&`student-services:${button.dataset.studentServices}`
    ].filter(Boolean).join("|");
    const classIdentity=[...button.classList].filter(name=>!["nav-item","active","hidden"].includes(name)).sort().join(".");
    const label=String(button.querySelector(".nav-label")?.textContent||button.textContent||"external").trim().replace(/\s+/g," ").slice(0,120);
    const identity=button.id?`id:${button.id}`:datasetIdentity||`class:${classIdentity}|label:${label}`;
    return EXTERNAL_NAV_VIEW_PREFIX+externalNavKey(identity);
  }
  function externalNavForCurrentSession(view){
    if(state.session?.membership?.role==="student")return null;
    if(state.session?.membership?.role==="parent_guardian")return null;
    const item=externalNavRegistry.get(String(view||""));
    const userId=String(state.session?.user?.id||"");
    return item&&item.userId===userId?item:null;
  }
  function syncExternalNavState(view=state.view){
    const nav=byId("mainNav");if(!nav)return;
    nav.querySelectorAll(".nav-item").forEach(button=>{
      if(!button.dataset.edusentiaExternalView)return;
      const active=String(button.dataset.edusentiaExternalView)===String(view||"");
      button.classList.toggle("active",active);
      button.setAttribute("aria-current",active?"page":"false");
    });
  }
  function registerExternalNavButton(button){
    if(!button||button.dataset.view||!button.matches?.(".nav-item"))return null;
    const view=externalNavIdentity(button);if(!view)return null;
    button.dataset.edusentiaExternalView=view;
    const item={view,button,userId:String(state.session?.user?.id||""),label:String(button.querySelector(".nav-label")?.textContent||button.textContent||"Workspace").trim()};
    externalNavRegistry.set(view,item);
    if(state.view===view)syncExternalNavState(view);
    return item;
  }
  function scanExternalNavigation(){
    externalNavScanScheduled=false;
    const nav=byId("mainNav");if(!nav)return;
    nav.querySelectorAll(".nav-item:not([data-view])").forEach(registerExternalNavButton);
    syncExternalNavState();
  }
  function scheduleExternalNavScan(){
    if(externalNavScanScheduled)return;
    externalNavScanScheduled=true;
    requestAnimationFrame(scanExternalNavigation);
  }
  function installExternalNavigationController(){
    const nav=byId("mainNav");if(!nav||nav.dataset.edusentiaExternalNavController==="1")return;
    nav.dataset.edusentiaExternalNavController="1";
    nav.addEventListener("click",event=>{
      if(externalNavReplay)return;
      const button=event.target.closest?.(".nav-item:not([data-view])");
      if(!button||!nav.contains(button)||button.disabled||button.hidden||
         button.getAttribute("aria-hidden")==="true"||button.style.display==="none"||
         event.defaultPrevented)return;
      const item=registerExternalNavButton(button);if(!item)return;
      state.rememberView?.(item.view);state.view=item.view;
      setSchoolMobileNav(false);
      nav.querySelectorAll(".nav-item").forEach(node=>{node.classList.remove("active");node.setAttribute("aria-current","false");});
      button.classList.add("active");button.setAttribute("aria-current","page");
      // Preserve the module's existing DOM and show the same loading surface.
      beginExternalWorkspaceLoading(item.label);
      requestAnimationFrame(()=>{if(state.view===item.view){syncExternalNavState(item.view);byId("content")?.focus({preventScroll:true});}});
    },true);
    externalNavObserver=new MutationObserver(scheduleExternalNavScan);
    externalNavObserver.observe(nav,{childList:true,subtree:true});
    scheduleExternalNavScan();
  }
  function friendly(error){return error?.message || "The requested operation could not be completed.";}
  // Shared non-blocking confirmation. Success clears with a gentle fade;
  // important errors remain available until the user acts or navigates.
  const flashTimers=new WeakMap();
  function flashStatus(node,value,kind="",duration=4100){
    if(!node)return;
    const previous=flashTimers.get(node);
    if(previous){clearTimeout(previous.fade);clearTimeout(previous.clear);}
    node.classList.remove("is-leaving");
    node.classList.add("eds-transient-feedback");
    node.classList.toggle("hidden",!value);
    node.textContent=String(value||"");
    node.dataset.kind=kind;
    const current={fade:null,clear:null};
    flashTimers.set(node,current);
    if(!value||kind==="error")return;
    current.fade=setTimeout(()=>{
      if(flashTimers.get(node)!==current)return;
      node.classList.add("is-leaving");
      current.clear=setTimeout(()=>{
        if(flashTimers.get(node)!==current)return;
        node.textContent="";
        node.dataset.kind="";
        node.classList.remove("is-leaving");
        node.classList.add("hidden");
        flashTimers.delete(node);
      },420);
    },Math.max(1600,Number(duration)||4100));
  }
  function notifyAction(title,detail="",kind="success"){
    let root=byId("toastStack");
    if(!root){root=document.createElement("div");root.id="toastStack";root.className="toast-stack";root.setAttribute("role","status");root.setAttribute("aria-live","polite");document.body.appendChild(root);}
    const tone=["success","error","warning","info"].includes(kind)?kind:"info";
    const symbol={success:"✓",error:"!",warning:"!",info:"i"}[tone];
    const node=document.createElement("div");node.className="toast "+tone;
    node.setAttribute("role",tone==="error"?"alert":"status");
    node.innerHTML='<span class="toast-symbol" aria-hidden="true">'+symbol+'</span>'+
      "<div><strong>"+escapeHtml(title||"Notice")+"</strong>"+(detail?"<span>"+escapeHtml(detail)+"</span>":"")+"</div>";
    root.appendChild(node);
    const timeout=tone==="error"?7400:4700;
    setTimeout(()=>node.classList.add("is-leaving"),timeout);
    setTimeout(()=>node.remove(),timeout+420);
    return node;
  }
  function confirmAction(messageText,{title="Confirm action",confirmLabel="Continue",kind="danger"}={}){
    return new Promise(resolve=>{
      const dialog=document.createElement("dialog");dialog.className="modal small action-confirm-dialog";
      dialog.innerHTML='<div class="modal-frame" role="document"><header class="modal-header"><div><h3>'+escapeHtml(title)+'</h3><p>Please confirm before the system changes this record.</p></div></header><section class="modal-body"><p class="action-confirm-message">'+escapeHtml(messageText||"Continue with this action?")+'</p></section><footer class="modal-footer"><button class="button ghost" type="button" data-action-cancel>Cancel</button><button class="button '+(kind==="danger"?"danger":"primary")+'" type="button" data-action-confirm>'+escapeHtml(confirmLabel)+'</button></footer></div>';
      document.body.appendChild(dialog);let settled=false;
      const finish=value=>{if(settled)return;settled=true;try{if(dialog.open)dialog.close();}catch{}dialog.remove();resolve(value);};
      dialog.querySelector("[data-action-cancel]").addEventListener("click",()=>finish(false));
      dialog.querySelector("[data-action-confirm]").addEventListener("click",()=>finish(true));
      dialog.addEventListener("cancel",event=>{event.preventDefault();finish(false);});
      dialog.addEventListener("click",event=>{if(event.target===dialog)finish(false);});
      if(typeof dialog.showModal==="function")dialog.showModal();else dialog.setAttribute("open","");
      setTimeout(()=>dialog.querySelector("[data-action-cancel]")?.focus(),0);
    });
  }
  function promptAction(messageText,defaultValue="",{title="Provide details",confirmLabel="Continue",required=false}={}){
    return new Promise(resolve=>{
      const dialog=document.createElement("dialog");dialog.className="modal small action-prompt-dialog";
      dialog.innerHTML='<div class="modal-frame" role="document"><header class="modal-header"><div><h3>'+escapeHtml(title)+'</h3><p>'+escapeHtml(messageText||"Enter the requested information.")+'</p></div></header><section class="modal-body"><label class="field"><span>Response</span><textarea data-action-prompt rows="4" '+(required?"required":"")+'>'+escapeHtml(defaultValue||"")+'</textarea></label><p class="form-message hidden" data-action-prompt-message></p></section><footer class="modal-footer"><button class="button ghost" type="button" data-action-cancel>Cancel</button><button class="button primary" type="button" data-action-confirm>'+escapeHtml(confirmLabel)+'</button></footer></div>';
      document.body.appendChild(dialog);let settled=false;const input=dialog.querySelector("[data-action-prompt]");
      const finish=value=>{if(settled)return;settled=true;try{if(dialog.open)dialog.close();}catch{}dialog.remove();resolve(value);};
      dialog.querySelector("[data-action-cancel]").addEventListener("click",()=>finish(null));
      dialog.querySelector("[data-action-confirm]").addEventListener("click",()=>{const value=String(input.value||"");if(required&&!value.trim()){const msg=dialog.querySelector("[data-action-prompt-message]");msg.textContent="A response is required.";msg.classList.remove("hidden");input.focus();return;}finish(value);});
      dialog.addEventListener("cancel",event=>{event.preventDefault();finish(null);});
      if(typeof dialog.showModal==="function")dialog.showModal();else dialog.setAttribute("open","");
      setTimeout(()=>{input.focus();input.select();},0);
    });
  }
  window.EdusentiaConfirm=confirmAction;
  window.EdusentiaPrompt=promptAction;
  window.EdusentiaNotify=notifyAction;
  window.alert=messageText=>notifyAction("Notice",String(messageText||""),"warning");
  function show(view){for(const id of ["loader","authView","appShell","fatalView"])byId(id)?.classList.add("hidden");byId(view)?.classList.remove("hidden");}
  function showAuthStep(step){for(const id of ["loginForm","mfaPanel","recoveryPanel"])byId(id)?.classList.add("hidden");byId(step)?.classList.remove("hidden");}
  function message(text,kind=""){const el=byId("authMessage");if(!el)return;el.textContent=text||"";el.dataset.kind=kind;el.classList.toggle("hidden",!text);}
  function setSync(kind,label){const el=byId("syncIndicator");if(!el)return;el.className=`sync-pill ${kind}`;byId("syncLabel").textContent=label;}
  // Workspace data requests are not connection checks. Keep the connection
  // badge tied to authenticated connectivity, not the loading of a page/photo.
  function setBusy(busy){const content=byId("content");if(content)content.setAttribute("aria-busy",busy?"true":"false");}
  function status(value){const v=String(value||"unknown").toLowerCase().replace(/[^a-z0-9_]+/g,"_");return `<span class="status ${escapeHtml(v)}">${escapeHtml(String(value||"Unknown").replaceAll("_"," "))}</span>`;}
  function fullName(row){return [row.first_name,row.middle_name,row.last_name].filter(Boolean).join(" ");}
  function formatDate(value){if(!value)return "—";const d=new Date(value);return Number.isNaN(d.valueOf())?escapeHtml(value):escapeHtml(new Intl.DateTimeFormat(undefined,{year:"numeric",month:"short",day:"2-digit"}).format(d));}
  function formatDateTime(value){if(!value)return "—";const d=new Date(value);return Number.isNaN(d.valueOf())?escapeHtml(value):escapeHtml(new Intl.DateTimeFormat(undefined,{year:"numeric",month:"short",day:"2-digit",hour:"2-digit",minute:"2-digit"}).format(d));}
  function formatAmount(value){const n=Number(value||0);return Number.isFinite(n)?new Intl.NumberFormat(undefined,{minimumFractionDigits:2,maximumFractionDigits:2}).format(n):"0.00";}
  function empty(messageText){return `<div class="panel pad"><p class="muted">${escapeHtml(messageText)}</p></div>`;}
  // A navigation-owned render is always a full workspace load, even when an
  // older feature calls loading() without explicit options. In-page searches and
  // actions keep their compact feedback after navigation finishes. The override
  // remains available for genuinely local actions during an active navigation.
  function loading(label="Loading records",options={}){
    const page=options?.layout==="page"||
      (!options?.layout&&byId("content")?.getAttribute("aria-busy")==="true");
    const cards=page?'<div class="eds-loading-skeleton" aria-hidden="true">'+
      Array.from({length:3},()=>'<div class="eds-loading-skeleton-card">'+
        '<span class="eds-loading-skeleton-line"></span>'.repeat(4)+'</div>').join("")+'</div>':"";
    const rows=page?'<div class="eds-loading-records" aria-hidden="true">'+
      '<div class="eds-loading-records-toolbar"><span></span><span></span></div>'+
      Array.from({length:4},()=>'<div class="eds-loading-record"><span></span><span></span><span></span></div>').join("")+
      '</div>':"";
    const subtitle=page?'<p class="eds-loading-description">Preparing the information for this workspace.</p>':"";
    return '<section class="eds-loading'+(page?' eds-loading--page':'')+
      '" role="status" aria-live="polite" aria-label="'+escapeHtml(label)+'">'+
      '<div class="eds-loading-heading"><span class="spinner small" aria-hidden="true"></span>'+
      '<span>'+escapeHtml(label)+'</span></div>'+subtitle+cards+rows+'</section>';
  }
  function showWorkspaceNavigationLoading(label,subtitle=""){
    const content=byId("content");if(!content)return;
    const name=String(label||"Workspace");
    const description=String(subtitle||"Preparing your school workspace");
    content.innerHTML='<div class="page-head eds-loading-pagehead"><div><h3>'+escapeHtml(name)+'</h3>'+
      '<p>'+escapeHtml(description)+'</p></div></div>'+
      loading("Loading "+name,{layout:"page"});
  }
  // Extension modules (Student Portal, Accounts Office, Parents and custom
  // school roles) may reuse DOM nodes under #content while rendering. Never
  // destroy those nodes before their own click handlers run.
  let externalLoading=null;
  function endExternalWorkspaceLoading(){
    const pending=externalLoading;
    externalLoading=null;
    if(!pending)return;
    pending.observer?.disconnect();
    if(pending.timeout)clearTimeout(pending.timeout);
    pending.overlay?.remove();
    byId("content")?.setAttribute("aria-busy","false");
  }
  function beginExternalWorkspaceLoading(label){
    endExternalWorkspaceLoading();
    const content=byId("content");if(!content)return;
    const overlay=document.createElement("div");
    overlay.className="eds-navigation-pending";
    overlay.innerHTML=loading("Loading "+String(label||"Workspace"),{layout:"page"});
    content.appendChild(overlay);
    content.setAttribute("aria-busy","true");
    const pending={overlay,observer:null,timeout:null};
    externalLoading=pending;
    pending.observer=new MutationObserver(mutations=>{
      if(externalLoading!==pending)return;
      // Actual module render (including an initial loading placeholder) means
      // the module has taken ownership. Do not leave a stale overlay in place.
      if(mutations.some(m=>m.target!==overlay&&!overlay.contains(m.target)))
        endExternalWorkspaceLoading();
    });
    pending.observer.observe(content,{subtree:true,childList:true});
    // A failed legacy renderer must never leave navigation inaccessible.
    pending.timeout=setTimeout(()=>{
      if(externalLoading===pending)endExternalWorkspaceLoading();
    },12000);
  }
  function pageError(error){return `<div class="panel pad"><div class="verify-state invalid">${escapeHtml(friendly(error))}</div><p class="muted">Use Refresh to retry. If the problem continues, contact the platform administrator.</p></div>`; }

  function resetTurnstile(){
    turnstileToken="";turnstileCallbackAt=0;
    if(window.turnstile&&turnstileWidgetId!=null){
      try{window.turnstile.reset(turnstileWidgetId);}catch{}
    }
  }
  // Cloudflare supports success callbacks, getResponse and a hidden response
  // field inside the HTML form. Read only the active login widget's evidence.
  // Server-side Siteverify still validates every supplied token.
  function currentLoginTurnstileToken(){
    if(!turnstileSiteKey)return "";
    const widget=window.turnstile;
    if(!widget||turnstileWidgetId==null)return "";
    try{
      if(typeof widget.isExpired==="function"&&widget.isExpired(turnstileWidgetId)){
        turnstileToken="";turnstileCallbackAt=0;return "";
      }
    }catch{
      // A failed optional widget method must not discard a form token.
    }
    const normalize=value=>{
      const valueText=String(value||"").trim();
      return valueText.length>0&&valueText.length<=2048?valueText:"";
    };
    let fromApi="";
    try{
      if(typeof widget.getResponse==="function")
        fromApi=normalize(widget.getResponse(turnstileWidgetId));
    }catch{}
    let fromForm="";
    try{
      const fields=byId("loginForm")?.querySelectorAll('input[name="cf-turnstile-response"]');
      if(fields?.length===1)fromForm=normalize(fields[0]?.value);
    }catch{}
    const callbackRecent=turnstileCallbackAt>0&&Date.now()-turnstileCallbackAt<240000;
    const fromCallback=callbackRecent?normalize(turnstileToken):"";
    turnstileToken=fromApi||fromForm||fromCallback;
    return turnstileToken;
  }
  function showWindowsTurnstileRecovery(){
    if(window.__EDUSENTIA_WINDOWS_DESKTOP__!==true)return;
    const box=byId("nativeTurnstileRecovery");if(!box)return;
    box.classList.remove("hidden");
    const address=byId("nativeTurnstileBrowserUrl");
    if(address){
      const url=new URL("https://app.edusentia.com/");
      const code=String(byId("tenantCode")?.value||"").trim().toUpperCase();
      if(/^[A-Z0-9-]{1,64}$/.test(code))url.searchParams.set("school",code);
      address.value=url.toString();
    }
  }
  function hideWindowsTurnstileRecovery(){
    byId("nativeTurnstileRecovery")?.classList.add("hidden");
  }
  function rebuildLoginTurnstile(){
    turnstileToken="";turnstileCallbackAt=0;
    const widget=window.turnstile;
    if(widget&&turnstileWidgetId!=null){
      try{widget.remove(turnstileWidgetId);}catch{}
    }
    turnstileWidgetId=null;
    try{byId("turnstileWidget")?.replaceChildren();}catch{}
    renderTurnstile();
    message("Security check refreshed. Complete the verification before signing in.");
  }
  function renderTurnstile(){
    if(!turnstileSiteKey||!window.turnstile||turnstileWidgetId!=null||!byId("turnstileWidget"))return;
    turnstileWidgetId=window.turnstile.render("#turnstileWidget",{
      sitekey:turnstileSiteKey,action:platformMode?"platform_login":"login",
      theme:"auto",size:"flexible","response-field":true,
      callback:token=>{
        turnstileToken=String(token||"").trim().slice(0,2048);
        turnstileCallbackAt=turnstileToken?Date.now():0;
        if(turnstileToken){hideWindowsTurnstileRecovery();message("");}
      },
      "expired-callback":()=>{
        turnstileToken="";turnstileCallbackAt=0;
        message("Verification expired. Please verify again.","error");
      },
      "timeout-callback":()=>{
        turnstileToken="";turnstileCallbackAt=0;
        message("Verification timed out. Refresh the security check.","error");
      },
      "unsupported-callback":()=>{
        turnstileToken="";turnstileCallbackAt=0;
        showWindowsTurnstileRecovery();
        message("This embedded browser cannot complete Cloudflare verification. Use the secure browser sign-in link below.","error");
      },
      "error-callback":()=>{
        turnstileToken="";turnstileCallbackAt=0;
        showWindowsTurnstileRecovery();
        message("Human verification could not be completed. Refresh the security check or use your browser.","error");
      }
    });
  }
  function renderRegistrationTurnstile(){
    if(!turnstileSiteKey||!window.turnstile||registrationWidgetId!=null||!byId("registrationTurnstile"))return;
    registrationWidgetId=window.turnstile.render("#registrationTurnstile",{sitekey:turnstileSiteKey,action:"school_registration",theme:"auto",size:"flexible",callback:token=>{registrationToken=String(token||"");},"expired-callback":()=>{registrationToken="";const el=byId("registrationMessage");if(el){el.textContent="Verification expired. Please verify again.";el.dataset.kind="error";}}});
  }
  function renderRecoveryTurnstile(){
    if(!turnstileSiteKey||!window.turnstile||recoveryWidgetId!=null||!byId("accessRecoveryTurnstile"))return;
    recoveryWidgetId=window.turnstile.render("#accessRecoveryTurnstile",{sitekey:turnstileSiteKey,action:"access_recovery",theme:"auto",size:"flexible",callback:token=>{recoveryTurnstileToken=String(token||"");const el=byId("accessRecoveryMessage");if(el){el.textContent="";el.dataset.kind="";}},"expired-callback":()=>{recoveryTurnstileToken="";}});
  }
  function normalizeRegistrationAlertPhone(value){return String(value||"").replace(/[^0-9]/g,"");}
  function registrationAlertMessage(payload,registration){
    const school=String(payload?.schoolName||"").trim(),id=String(registration?.id||"").trim();
    const contact=[
      String(payload?.contactName||"").trim(),
      String(payload?.contactEmail||"").trim(),
      String(payload?.contactPhone||"").trim(),
      String(payload?.country||"").trim()
    ].filter(Boolean).join(" · ");
    return `Hello Edusentia Platform Super Administrator, I have successfully submitted a new school registration for ${school}.${id?` Registration ID: ${id}.`:""}${contact?` Primary contact: ${contact}.`:""} Please review the registration for onboarding. Thank you.`;
  }
  function setRegistrationState(success=false){
    byId("registrationForm")?.classList.toggle("hidden",success);
    byId("registrationSuccess")?.classList.toggle("hidden",!success);
  }
  function resetRegistrationSuccess(){
    setRegistrationState(false);
    const school=byId("registrationSuccessSchool"),meta=byId("registrationSuccessMeta"),
      actions=byId("registrationSuccessActions"),title=byId("registrationSuccessTitle"),
      note=byId("registrationSuccessNote"),recovery=byId("registrationRecoveryLink");
    if(school)school.textContent="";
    if(meta)meta.textContent="";
    if(actions)actions.innerHTML="";
    if(title)title.textContent="Your school is now awaiting platform review.";
    if(note)note.textContent="Your registration was submitted successfully. You can alert the Platform Super Administrator immediately using WhatsApp or SMS.";
    if(recovery)recovery.classList.add("hidden");
  }
  function showRegistrationSuccess(payload,result){
    const registration=result?.registration||result||{},id=String(registration?.id||"").trim(),
      verificationRequired=result?.emailVerificationRequired===true;
    const school=byId("registrationSuccessSchool"),meta=byId("registrationSuccessMeta"),
      actions=byId("registrationSuccessActions"),title=byId("registrationSuccessTitle"),
      note=byId("registrationSuccessNote");
    if(school)school.textContent=String(payload?.schoolName||"").trim();
    if(meta)meta.textContent=id?`Registration ID: ${id}`:"Registration submitted";
    if(verificationRequired){
      if(title)title.textContent="Check your email to verify your school application.";
      if(note)note.textContent="A single-use link has been sent to your registered email. Open it within 30 minutes and create your own password before platform review. Check spam or request another link from Application Status after 90 seconds.";
      if(actions)actions.innerHTML='<a class="button secondary" href="./applicant-status.html">Application status and resend link</a>';
    }else{
      if(title)title.textContent="Your school is now awaiting platform review.";
      if(note)note.textContent="Your registration was submitted successfully. You can alert the Platform Super Administrator immediately using WhatsApp or SMS.";
      if(actions){
        const cfg=window.EDS_MASTER_CONFIG||{},e164=normalizeRegistrationAlertPhone(cfg.platformAdminPhoneE164||cfg.platformAdminPhoneDisplay);
        const message=registrationAlertMessage(payload,registration);
        const smsPhone=String(cfg.platformAdminPhoneDisplay||("+"+e164)).replace(/\s+/g,"");
        actions.innerHTML=e164
          ? `<a class="button secondary registration-alert-whatsapp" href="https://wa.me/${encodeURIComponent(e164)}?text=${encodeURIComponent(message)}" target="_blank" rel="noopener noreferrer">Open WhatsApp</a><a class="button ghost registration-alert-sms" href="sms:${escapeHtml(smsPhone)}?body=${encodeURIComponent(message)}">Open SMS</a>`
          : '<p class="muted">Platform administrator contact is not configured.</p>';
      }
    }
    setRegistrationState(true);
    requestAnimationFrame(()=>byId("registrationSuccessClose")?.focus());
  }
  window.onTurnstileLoad=()=>{renderTurnstile();if(byId("registrationDialog")?.open)renderRegistrationTurnstile();if(byId("accessRecoveryDialog")?.open)renderRecoveryTurnstile();};

  // Display only. Never substitute this value into IDs, session keys or payment references.
  function displaySchoolCode(value){
    const tenant=state.boot?.tenant;
    const code=String(value??tenant?.code??"").trim().toUpperCase();
    const alias=String(tenant?.settings?.display_school_code||tenant?.public_school_code||"").trim().toUpperCase();
    if(code!==tenant?.code||!alias.startsWith(code.slice(0,3))||!/^[A-Z]{3}[0-9]{2}(?:-[0-9]{2,6})?$/.test(alias))return code;
    return alias;
  }
  function applyLoginBrand(school){
    const tenant=school||null;state.loginSchool=tenant;const tenantMode=Boolean(tenant?.tenant_code);
    const label=byId("loginIdentifierLabel");
    if(label)label.textContent=tenantMode&&tenant.institution_type==="senior_high"?"Email or SHS admission number":"Email";
    byId("authBrandName").textContent=tenantMode?(tenant.school_name||tenant.short_name||tenant.tenant_code):"Edusentia";
    byId("authBrandTagline").textContent=tenantMode?["Student Academic Service",tenant.public_school_code].filter(Boolean).join(" · "):"The Academic Operations Platform";
    byId("authBrandLogo").alt=tenantMode?(tenant.school_name||"School"):"Edusentia";
    byId("tenantCode").value=tenantMode?String(tenant.public_school_code||tenant.tenant_code):"";
    byId("tenantCodeFallback").value=tenantMode?String(tenant.public_school_code||tenant.tenant_code):"";
    byId("registerSchoolButton")?.classList.toggle("hidden",tenantMode);
    document.body.classList.toggle("tenant-login",tenantMode);
    document.title=tenantMode?String(tenant.school_name||tenant.short_name||tenant.tenant_code)+" · Edusentia":"Edusentia Enterprise";
  }

  function tenantLoginUrl(session=state.session){
    const code=String(
      displaySchoolCode(session?.membership?.tenantCode||state.boot?.tenant?.code)||
      state.loginSchool?.public_school_code||
      state.boot?.tenant?.code||
      state.loginSchool?.tenant_code||
      byId("tenantCode")?.value||
      ""
    ).trim().toUpperCase();
    const target=new URL(location.href);
    target.search="";
    target.hash="";
    if(code)target.searchParams.set("school",code);
    return target.toString();
  }

  async function prepareLoginContext(){
    const params=new URLSearchParams(location.search),email=String(params.get("email")||"").trim();
    if(email&&byId("email"))byId("email").value=email;
    if(platformMode){applyLoginBrand(null);byId("tenantCodeField")?.classList.add("hidden");return;}
    const code=String(params.get("school")||params.get("tenant")||params.get("tenantCode")||"").trim().toUpperCase();
    if(!code){applyLoginBrand(null);return;}
    try{const result=await api().resolveSchool(code);applyLoginBrand(result?.school||null);}
    catch{applyLoginBrand(null);byId("tenantCode").value=code;byId("tenantCodeFallback").value=code;byId("tenantCodeField")?.classList.remove("hidden");message("The requested school workspace could not be resolved. You can still sign in using the institution code.","error");}
  }

  async function boot(){
    if(platformMode){location.replace("./platform-saas-admin.html");return;}
    // Public onboarding links reuse the normal form without replacing a signed-in session.
    if(location.search==="?register=school"){
      applyLoginBrand(null);
      show("authView");
      showAuthStep("loginForm");
      byId("registrationDialog").addEventListener("close",()=>{
        history.replaceState(history.state,"",location.pathname);
        void boot();
      },{once:true});
      byId("registerSchoolButton").click();
      return;
    }
    show("loader");
    try{
      // Authenticated users do not need the public school-lookup request
      // before their protected session can be restored.
      const session=await api().session();
      if(!session?.authenticated){
        await prepareLoginContext();
        show("authView");showAuthStep("loginForm");renderTurnstile();return;
      }
      await enter(session);
    }catch(error){
      show("authView");showAuthStep("loginForm");renderTurnstile();
      if(error?.code!=="unauthenticated")message("The secure API is not reachable yet. Check the Worker configuration.","error");
    }
  }

  function restrictedAccessMessage(){
    switch(state.access?.reason){
      case "expired":return "Your school's subscription has expired. Renew the licence and activate the approved code to restore operational access.";
      case "awaiting_activation":return "Your school licence is awaiting activation. Select a plan, complete the authorized payment and enter the one-time code approved by the Platform Super Administrator.";
      case "not_started":return "Your authorized school licence is not yet within its permitted academic coverage dates.";
      case "suspended":return "School operations have been suspended. Contact the Platform Super Administrator for a review.";
      case "not_approved":return "Your school requires Platform Super Administrator approval before operational access can be granted.";
      default:return "Operational access is unavailable. Contact the Platform Super Administrator for assistance.";
    }
  }

  function renderRestrictedWorkspace(){
    const isAdmin=role()==="system_admin";
    const heading=isAdmin?"Upgrade Plan":"School Access Restricted";
    byId("pageTitle").textContent=heading;
    byId("pageSubtitle").textContent="Your records are preserved while school access is restricted";
    const expiry=state.access?.expiresAt?new Date(state.access.expiresAt):null;
    const expiryText=expiry&&!Number.isNaN(expiry.getTime())?new Intl.DateTimeFormat("en-GH",{dateStyle:"medium",timeZone:"Africa/Accra"}).format(expiry):state.access?.reason==="awaiting_activation"?"Pending activation":"Not available";
    byId("content").innerHTML=`<div class="page-head"><div><h3>${escapeHtml(heading)}</h3><p>Registration, licence and account controls are verified separately.</p></div></div>
      <section class="panel pad eds-restricted-notice" role="status" aria-live="polite">
        <div class="license-banner warning"><div><strong>School operations are temporarily restricted</strong>
        <span>${escapeHtml(restrictedAccessMessage())}</span></div></div>
        <div class="eds-restricted-meta" aria-label="School and licence details">
          <div class="eds-restricted-meta-row"><span>School</span><strong>${escapeHtml(state.session?.membership?.tenantName||"Registered school")}</strong></div>
          <div class="eds-restricted-meta-row"><span>Licence expiry</span><strong>${escapeHtml(expiryText)}</strong></div>
        </div>
        <p class="muted">All school records remain intact. Access to teaching, assessment, finance, reports and administration is unavailable until the school is approved and has an active licence. Contact the Platform Super Administrator if approval is pending or access remains restricted after activation.</p>
      </section>
      ${isAdmin?`<div id="edusentiaBillingMount" aria-live="polite"></div>
        ${state.access?.canActivate?`<section class="panel pad"><div class="section-title"><h4>Activate your authorized school plan</h4></div>
        <form id="restrictedLicenseForm" class="form-stack"><label class="field"><span>One-time activation code</span><input name="code" autocomplete="off" maxlength="40" required></label>
        <div class="button-row"><button class="button primary" type="submit">Verify and activate</button></div>
        <p id="restrictedLicenseMessage" role="status" aria-live="polite"></p></form></section>`:""}`:""}
      <section class="panel pad"><p class="muted">Sign out using the Log out control in the school sidebar. Other navigation items are intentionally unavailable.</p></section>`;
    if(isAdmin){
      window.EdusentiaBilling?.mount(byId("edusentiaBillingMount"));
      byId("restrictedLicenseForm")?.addEventListener("submit",async event=>{
        event.preventDefault();
        const form=event.currentTarget,button=form.querySelector('button[type="submit"]'),notice=byId("restrictedLicenseMessage");
        button.disabled=true;notice.textContent="Verifying your authorized activation code…";
        try{
          const code=String(new FormData(form).get("code")||"").trim();
          await api().activateLicense(code);
          notice.textContent="Activation recorded. Checking your school access…";
          location.reload();
        }catch(error){notice.textContent=friendly(error);button.disabled=false;}
      });
    }
  }

  function enterRestricted(session){
    const userName=session.user?.displayName||session.user?.email||"School administrator";
    byId("userName").textContent=userName;
    byId("userRole").textContent=session.membership?.roleLabel||session.membership?.role||"Member";
    byId("userAvatar").textContent=String(userName).trim().charAt(0).toUpperCase()||"E";
    byId("brandName").textContent=session.membership?.tenantName||"Edusentia Enterprise";
    document.body.classList.add("eds-school-access-restricted");
    byId("notificationButton")?.classList.add("hidden");
    byId("refreshButton")?.classList.add("hidden");
    show("appShell");
    setSync(navigator.onLine?"online":"offline",navigator.onLine?"Connected":"Offline");
    renderNav();
    renderRestrictedWorkspace();
  }

  async function enter(session){
    state.priorViews=[];
    state.session=session;
    state.access=session?.access||null;
    if(state.access?.mode==="restricted"){
      enterRestricted(session);
      return;
    }
    if(typeof document!=="undefined")document.body.classList.remove("eds-school-access-restricted");
    state.boot=await api().bootstrap();
    if(session.membership?.role==="student"&&(state.boot?.tenant?.institution_type!=="senior_high"||!globalThis.EdusentiaLearner))throw Error("Senior High student workspace unavailable.");
    // The initial bootstrap includes dashboard data. A user-initiated revisit
    // still fetches fresh statistics instead of treating these as cached.
    state.initialDashboardBootstrap=true;
    const userName=session.user?.displayName||session.user?.email||"User";
    const roleLabel=session.membership?.roleLabel||session.membership?.role||"Member";
    const tenantName=state.boot.tenant?.name||"Edusentia Enterprise";
    byId("userName").textContent=userName;
    // Keep the existing sidebar and role-specific menus. The profile name
    // opens the shared account view, including for extension workspaces.
    const profileName=byId("userName");
    profileName.setAttribute?.("role","button");
    profileName.setAttribute?.("aria-label",userName+" · My Account");
    profileName.title="My Account";
    profileName.tabIndex=0;
    profileName.onclick=()=>{
      if(state.session&&!state.boot?.profile?.must_change_password&&state.access?.mode!=="restricted")
        void navigate(role()==="parent_guardian"?"family_account":"my_account");
    };
    profileName.onkeydown=event=>{
      if(["Enter"," "].includes(event.key)){event.preventDefault();profileName.click();}
    };
    byId("userRole").textContent=roleLabel;
    byId("userAvatar").textContent=String(userName).trim().charAt(0).toUpperCase()||"E";
    byId("brandName").textContent=tenantName;
    const subtitle=byId("brandSubtitle");
    if(subtitle)subtitle.textContent=["Academic Service",globalThis.EdusentiaShell?.displaySchoolCode?.()].filter(Boolean).join(" · ");
    byId("brandLogo").alt=tenantName;
    show("appShell");
    setSync(navigator.onLine?"online":"offline",navigator.onLine?"Connected":"Offline");
    // School logo and the notification badge are enhancements, not gates
    // that should prevent an authenticated workspace from becoming usable.
    void applyTenantBrandLogo(state.boot.tenant||{}).catch(error=>console.warn("school_logo_background_load_failed",error));
    if(state.boot?.profile?.must_change_password===true){
      openRequiredPasswordChange();
      return;
    }
    renderNav();
    void loadNotificationCount();
    await navigate("dashboard");
  }

  function openRequiredPasswordChange(){
    const dialog=byId("modal");
    byId("mainNav").innerHTML="";
    byId("pageTitle").textContent="Password Change Required";
    byId("pageSubtitle").textContent="Set a private password before continuing";
    byId("content").innerHTML='<section class="panel pad"><div class="verify-state warning"><strong>Your account is secured. Complete the required password change to continue.</strong></div><p class="muted">The temporary password created by the School System Administrator cannot be used as your permanent password.</p></section>';
    byId("modalTitle").textContent="Change Password Required";
    byId("modalSubtitle").textContent="Replace the temporary password before entering your workspace.";
    byId("modalBody").innerHTML=`<form id="requiredPasswordForm" class="form-stack">
      <label class="field"><span>New password</span><span class="password-wrap"><input id="requiredPassword" name="password" type="password" minlength="8" maxlength="128" autocomplete="new-password" required><button id="toggleRequiredPassword" class="icon-button password-toggle" type="button" aria-label="Show new password">◉</button></span></label>
      <label class="field"><span>Confirm new password</span><span class="password-wrap"><input id="requiredPasswordConfirm" name="confirm_password" type="password" minlength="8" maxlength="128" autocomplete="new-password" required><button id="toggleRequiredPasswordConfirm" class="icon-button password-toggle" type="button" aria-label="Show confirmed password">◉</button></span></label>
      <p class="muted">Use at least eight characters and do not reuse the temporary password.</p>
      <p id="requiredPasswordMessage" class="form-message hidden" role="alert"></p>
    </form>`;
    byId("modalFooter").innerHTML='<button class="button ghost" id="requiredPasswordSignOut" type="button">Sign out</button><button class="button primary" id="requiredPasswordSave" type="button">Change password</button>';
    byId("modalClose").classList.add("hidden");

    const bindVisibility=(buttonId,inputId,label)=>{
      const button=byId(buttonId),input=byId(inputId);if(!button||!input)return;
      button.onclick=()=>{const showing=input.type==="text";input.type=showing?"password":"text";button.setAttribute("aria-label",`${showing?"Show":"Hide"} ${label}`);};
    };
    bindVisibility("toggleRequiredPassword","requiredPassword","new password");
    bindVisibility("toggleRequiredPasswordConfirm","requiredPasswordConfirm","confirmed password");

    byId("requiredPasswordSignOut").onclick=async()=>{
      const target=tenantLoginUrl();
      try{await api().logout();}catch{}
      state.session=null;state.boot=null;
      try{if(dialog?.open)dialog.close();}catch{}
      location.replace(target);
    };
    byId("requiredPasswordSave").onclick=async()=>{
      const form=byId("requiredPasswordForm"),button=byId("requiredPasswordSave"),msg=byId("requiredPasswordMessage");
      if(msg){msg.textContent="";msg.classList.add("hidden");}
      if(!form?.reportValidity())return;
      const password=String(form.elements.password.value||""),confirmPassword=String(form.elements.confirm_password.value||"");
      if(password!==confirmPassword){
        if(msg){msg.textContent="The two passwords do not match.";msg.classList.remove("hidden");}
        return;
      }
      if(password.length<8){
        if(msg){msg.textContent="Use at least eight characters.";msg.classList.remove("hidden");}
        return;
      }
      button.disabled=true;button.textContent="Changing";
      try{
        if(msg){msg.textContent="Verifying account security and updating password…";msg.classList.remove("hidden");}
        const result=await api().adminUserManagement("complete_own_required_password_change",{password});
        if(result?.ok!==true||result?.password_changed!==true)throw new Error(result?.message||result?.error||"Password update failed");
        notifyAction("Password changed","Your private password is active. Sign in again with the new password.","success");
        const target=tenantLoginUrl();
        try{await api().logout();}catch{}
        state.session=null;state.boot=null;
        try{if(dialog?.open)dialog.close();}catch{}
        setTimeout(()=>location.replace(target),250);
      }catch(error){
        if(msg){msg.textContent=friendly(error);msg.classList.remove("hidden");}
        notifyAction("Password not changed",friendly(error),"error");
      }finally{
        button.disabled=false;button.textContent="Change password";
      }
    };
    if(typeof dialog?.showModal==="function")dialog.showModal();else dialog?.setAttribute("open","");
    setTimeout(()=>byId("requiredPassword")?.focus(),0);
  }

  // Android WebView delegates system Back to goBack(). Keep a single same-document
  // entry while there is something to dismiss. Route names stay in this session.
  const androidBack=/Android/i.test(window.navigator?.userAgent||"")&&!platformMode;
  state.priorViews=[];
  let returningTo=null,backArmed=false;
  function armBack(){
    if(!androidBack||!state.session||backArmed)return;
    try{
      history.pushState({...history.state,schoolBack:true},"");
      backArmed=true;
    }catch{/* Navigation still works if the host disables the history API. */}
  }
  function rememberView(next){
    if(!androidBack||!state.session||next===state.view)return;
    if(returningTo===next)return;
    if(next==="dashboard"){state.priorViews.length=0;return;}
    state.priorViews.push(state.view);
    if(state.priorViews.length>60)state.priorViews.shift();
    armBack();
  }
  if(androidBack){
    state.rememberView=rememberView;
    const sidebar=byId("sidebar");
    if(sidebar)new MutationObserver(()=>{
      if(sidebar.classList.contains("open"))armBack();
    }).observe(sidebar,{attributes:true,attributeFilter:["class"]});
    const dialog=()=>document.activeElement?.closest("dialog[open]")||Array.from(document.querySelectorAll("dialog[open]")).pop();
    const menu=()=>document.querySelector("#appShell details[open] > summary[aria-haspopup],#appShell details.teacher-menu[open] > summary");
    new MutationObserver(()=>{if(dialog()||menu())armBack()}).observe(document.body,{subtree:true,attributes:true,attributeFilter:["open"]});
    window.addEventListener("popstate",async()=>{
      if(!backArmed||!state.session)return;
      backArmed=false;
      const modal=dialog(),drawer=byId("sidebar")?.classList.contains("open");
      if(modal?.querySelector("#requiredPasswordForm")){armBack();return;}
      if(modal){
        if(typeof modal.requestClose==="function")modal.requestClose();
        else if(modal.dispatchEvent(new Event("cancel",{cancelable:true}))&&modal.open)modal.close();
      }else if(drawer){
        dismissSchoolDrawer();
      }else if(menu()){
        const summary=menu();
        summary.parentElement.open=false;
        summary.focus();
      }else if(state.priorViews.length){
        const session=state.session,view=state.view;
        if(document.querySelector("#sbaGrid .is-dirty")){
          const discard=await confirmAction("Discard unsaved marks and go back?",{confirmLabel:"Discard marks"});
          if(session!==state.session||view!==state.view)return;
          if(!discard){armBack();return;}
        }
        returningTo=state.priorViews.pop();
        try{void navigate(returningTo)}finally{returningTo=null}
      }
      if(state.priorViews.length||dialog()||menu()||byId("sidebar")?.classList.contains("open"))armBack();
    });
  }

  // Keep the school mobile drawer and its accessible state synchronized for
  // every tenant role, including externally registered school workspaces.
  function dismissSchoolDrawer(){
    setSchoolMobileNav(false);
    byId("menuButton")?.focus();
  }
  function setSchoolMobileNav(open=false){
    const sidebar=byId("sidebar"),button=byId("menuButton");
    const active=Boolean(open)&&window.innerWidth<=820;
    sidebar?.classList.toggle("open",active);
    button?.setAttribute("aria-expanded",active?"true":"false");
    button?.setAttribute("aria-label",active?"Close school navigation":"Open school navigation");
  }
  // Older trusted finance and student portal modules still close the sidebar
  // directly. Keep the button's accessible state correct for those closures too.
  function observeSchoolMobileNav(){
    const sidebar=byId("sidebar"),button=byId("menuButton");
    if(!sidebar||!button)return;
    const sync=()=>{
      const active=sidebar.classList.contains("open")&&window.innerWidth<=820;
      button.setAttribute("aria-expanded",active?"true":"false");
      button.setAttribute("aria-label",active?"Close school navigation":"Open school navigation");
    };
    new MutationObserver(sync).observe(sidebar,{attributes:true,attributeFilter:["class"]});
    sync();
  }
  function renderNav(){
    byId("mainNav")?.classList?.toggle("gw-nav",role()==="parent_guardian"||role()==="student");
    const nav=byId("mainNav");
    const items=orderedNavItems();
    if(state.access?.mode==="restricted"){
      const allowed=role()==="system_admin"?"plan_upgrade":"";
      nav.innerHTML=items.map(item=>{
        const active=item.id===allowed;
        return `<button class="nav-item ${active?"":"eds-nav-locked"}" type="button" data-view="${escapeHtml(item.id)}" ${active?"":"disabled aria-disabled=\"true\""} title="${active?"Review school subscription":"Locked until the school is approved and its licence is active"}"><span class="nav-icon" aria-hidden="true">${item.icon}</span><span class="nav-label">${escapeHtml(navLabel(item))}${active?"":'<small class="nav-upgrade-badge">Access restricted</small>'}</span><span class="nav-active-dot" aria-hidden="true"></span></button>`;
      }).join("");
      if(allowed&&!items.some(item=>item.id===allowed)){
        nav.insertAdjacentHTML("beforeend",'<button class="nav-item" type="button" data-view="plan_upgrade"><span class="nav-icon" aria-hidden="true">◇</span><span class="nav-label">Upgrade Plan</span></button>');
      }
      nav.querySelector('[data-view="plan_upgrade"]')?.addEventListener("click",()=>navigate("plan_upgrade"));
      return;
    }
    nav.innerHTML=items.map(item=>`<button class="nav-item ${planUpgradeRequired(item)?"upgrade-required":""}" type="button" data-view="${item.id}" title="${escapeHtml(item.subtitle||item.label)}${planUpgradeRequired(item)?" • Plan upgrade required":""}"><span class="nav-icon" aria-hidden="true">${item.icon}</span><span class="nav-label">${escapeHtml(navLabel(item))}${planUpgradeRequired(item)?'<small class="nav-upgrade-badge">Plan upgrade required</small>':""}</span><span class="nav-active-dot" aria-hidden="true"></span></button>`).join("");
    nav.querySelectorAll("[data-view]").forEach(button=>button.addEventListener("click",()=>navigate(button.dataset.view)));
    // Only a fixed role slug leaves the portal. Never pass school or session identifiers.
    const guideRole=role();
    if(["system_admin","principal","class_teacher","subject_teacher","accountant","parent_guardian","student"].includes(guideRole)){
      const guide=document.createElement("a");
      guide.className="learning-link";
      guide.target="_blank";
      guide.rel="noopener noreferrer";
      guide.href="https://edusentia.com/learn/#"+guideRole;
      guide.innerHTML='<span class="nav-icon" aria-hidden="true">▶</span><span class="nav-label">Learning Centre</span>';
      nav.append(guide);
    }
    installExternalNavigationController();
    scheduleExternalNavScan();
  }

  let navigationRevision=0;
  // Paint the genuine initial workspace skeleton before a cached view can
  // replace it in the same frame. No fixed timer or synthetic progress.
  function navigationPaint(){
    if(document.visibilityState==="hidden")return Promise.resolve();
    return new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  }
  async function navigate(id){
    if(state.access?.mode==="restricted"){
      state.view=role()==="system_admin"?"plan_upgrade":"restricted";
      renderRestrictedWorkspace();
      return;
    }
    const revision=++navigationRevision;
    const external=externalNavForCurrentSession(id);
    if(external){
      state.rememberView?.(external.view);state.view=external.view;
      beginExternalWorkspaceLoading(external.label);
      setSchoolMobileNav(false);
      const selector=`[data-edusentia-external-view="${CSS.escape(external.view)}"]`;
      const live=byId("mainNav")?.querySelector(selector)||external.button;
      if(live){externalNavReplay=true;try{live.click();}finally{externalNavReplay=false;}}
      await new Promise(resolve=>requestAnimationFrame(resolve));
      if(state.view===external.view){syncExternalNavState(external.view);byId("content")?.focus({preventScroll:true});}
      return;
    }
    const ownAccount=id==="my_account"&&state.session&&state.boot&&!state.boot.profile?.must_change_password&&window.EdusentiaMyAccount;
    const item=ownAccount?{id,label:"My Account",subtitle:state.boot.tenant?.name||"",render:ownAccount}:orderedNavItems().find(entry=>entry.id===id)||orderedNavItems()[0]||NAV.find(entry=>entry.id==="dashboard");
    state.rememberView?.(item.id);
    endExternalWorkspaceLoading();
    state.view=item.id;
    byId("pageTitle").textContent=item.label;
    byId("pageSubtitle").textContent=item.subtitle;
    byId("mainNav")?.querySelectorAll(".nav-item").forEach(button=>{const active=button.dataset.view===item.id;button.classList.toggle("active",active);button.setAttribute("aria-current",active?"page":"false");});
    setSchoolMobileNav(false);
    setBusy(true);
    showWorkspaceNavigationLoading(item.label,item.subtitle);
    let failed=false;
    try{
      await navigationPaint();
      if(revision!==navigationRevision)return;
      if(planUpgradeRequired(item))renderPlanUpgradeRequired(item);
      else {
        await item.render();
        if(revision===navigationRevision&&role()==="system_admin"&&["students","users"].includes(item.id)&&orderedNavItems().some(x=>x.id==="shs_board")){
          const action=document.createElement("button");
          action.className="btn secondary";action.textContent="Manage SHS student accounts";
          action.onclick=()=>navigate("shs_board");
          byId("content").prepend(action);
        }
      }
    }catch(error){
      if(revision!==navigationRevision)return;
      failed=true;byId("content").innerHTML=pageError(error);setSync("error","Service issue");
    }finally{
      if(revision===navigationRevision){
        byId("content")?.setAttribute("aria-busy","false");
        if(!failed)setSync(navigator.onLine?"online":"offline",navigator.onLine?"Connected":"Offline");
      }
    }
    if(revision===navigationRevision)byId("content")?.focus({preventScroll:true});
  }

  function registerView(item){
    if(!item||!item.id||typeof item.render!=="function")throw new Error("A valid workspace view is required");
    const existing=NAV.find(entry=>entry.id===item.id);
    // The teacher workspace registers its own academic-history renderer after the
    // canonical administrator/Principal view. Preserve the original roles and
    // route teachers to their scoped implementation, rather than replacing the
    // authorised administrator view and removing its sidebar item.
    const teacherRoles=["class_teacher","subject_teacher"];
    if(existing&&item.id==="history"&&existing.roles?.includes("system_admin")&&
      item.roles?.length===2&&item.roles.every(name=>teacherRoles.includes(name))){
      const schoolHistoryRenderer=existing.render,teacherHistoryRenderer=item.render;
      Object.assign(existing,{
        ...item,
        label:"Student Academic History",
        roles:[...new Set([...existing.roles,...item.roles])],
        render:()=>teacherRoles.includes(role())?teacherHistoryRenderer():schoolHistoryRenderer()
      });
    }else if(existing)Object.assign(existing,item);
    else NAV.push(item);
    if(state.session)renderNav();
    return item;
  }

  // Visible rows are independent of bulk export and full-register fetch sizes.
  const recordPageSize=6;
  // A directory response must contain whole pages up to the 100-row API limit.
  const directoryBatchSize=Math.floor(100/recordPageSize)*recordPageSize;

  window.EdusentiaShell=Object.freeze({
    setUnread,displaySchoolCode,recordPageSize,directoryBatchSize,
    registerView,navigate,api,certified,role,state,escapeHtml,status,formatDate,formatDateTime,formatAmount,
    loading,empty,pageError,fullName,friendly,byId,featureEnabled,permissionEnabled,orderedNavItems,
    confirmAction,promptAction,notifyAction,flashStatus,applyTenantBrandLogo,resolveTenantLogoSource,packageSchoolLogo
  });

  async function renderStudentServices(){
    const runtime=window.EdusentiaStudentServices;
    if(!runtime?.openFromShell)throw new Error("Student Services workspace is not ready. Refresh the page and try again.");
    await runtime.openFromShell();
  }

  async function openParentPublishedReport(reportId){
    const detail=await certified("finance_portal_report_detail",{target_report_id:reportId});
    const dialog=byId("modal"),body=byId("modalBody");
    byId("modalTitle").textContent="Published Academic Result";
    byId("modalSubtitle").textContent="Read-only published academic record";
    byId("modalFooter").innerHTML='<button class="button ghost" id="parentReportClose" type="button">Close</button>';
    if(detail?.locked){
      body.innerHTML=`<div class="verify-state warning"><strong>Grades are currently restricted</strong><span>${escapeHtml(detail?.hold?.reason||"Contact the Accounts Office for financial clearance.")}</span></div>`;
    }else{
      const report=detail?.report||{},subjects=Array.isArray(detail?.subjects)?detail.subjects:[];
      body.innerHTML=`<div class="detail-grid"><div><span>Student</span><strong>${escapeHtml(report.student||report.student_name||"Student")}</strong></div><div><span>Academic period</span><strong>${escapeHtml([report.academic_year_name,report.term_name].filter(Boolean).join(" • ")||"—")}</strong></div><div><span>Class</span><strong>${escapeHtml(report.class_name||"—")}</strong></div><div><span>Average</span><strong>${Number(detail?.average||0).toFixed(1)}%</strong></div><div><span>Position</span><strong>${escapeHtml(report.position??"—")}</strong></div></div><div class="table-wrap" style="margin-top:16px"><table><thead><tr><th>Subject</th><th>Total</th><th>Grade</th><th>Remark</th></tr></thead><tbody>${subjects.length?subjects.map(row=>`<tr><td>${escapeHtml(row.subject||"")}</td><td>${Number(row.total_score||0).toFixed(1)}</td><td><strong>${escapeHtml(row.grade||"")}</strong></td><td>${escapeHtml(row.remark||"")}</td></tr>`).join(""):'<tr><td colspan="4"><div class="empty"><strong>No subject results recorded</strong></div></td></tr>'}</tbody></table></div>`;
    }
    byId("parentReportClose").onclick=()=>dialog.close();
    if(typeof dialog?.showModal==="function")dialog.showModal();else dialog?.setAttribute("open","");
  }

  async function renderChildren(){
    byId("content").innerHTML='<div class="page-head eds-family-children-head"><div><h3>My Children</h3><p>Published academic records for linked students.</p></div></div>'+loading("Loading linked children",{layout:"page"});
    const data=await certified("list_my_children_reports",{}),children=Array.isArray(data?.children)?data.children:[];
    byId("content").innerHTML=`
      <div class="page-head eds-family-children-head"><div><h3>My Children</h3><p>Published academic records for students linked to this Parent or Guardian account.</p></div></div>
      <div class="grid ${children.length>1?"two":""}" id="childrenGrid">
        ${children.length?children.map(child=>`<section class="panel"><div class="panel-header"><div class="cell-copy"><strong>${escapeHtml(child.full_name||"Student")}</strong><small>${escapeHtml(child.admission_no||"—")} • ${escapeHtml(child.class_name||"")}</small></div></div><div class="panel-body">${Array.isArray(child.reports)&&child.reports.length?child.reports.map(report=>`<div class="diff-row"><span><strong>${escapeHtml(report.term_name||"Term")}</strong><br><small>${escapeHtml(report.academic_year_name||"")} • ${Number(report.average||0).toFixed(1)}%</small></span><div class="button-row"><button class="button outline small" type="button" data-parent-report="${escapeHtml(report.id)}">View report</button></div></div>`).join(""):'<div class="empty"><strong>No published reports</strong><span>Published report cards will appear here.</span></div>'}</div></section>`).join(""):'<section class="panel pad"><div class="empty"><strong>No linked student report records</strong><span>Ask the School System Administrator to verify the parent-student link.</span></div></section>'}
      </div>`;
    byId("content").querySelectorAll("[data-parent-report]").forEach(button=>button.onclick=async()=>{button.disabled=true;try{await openParentPublishedReport(button.dataset.parentReport);}catch(error){notifyAction("Report could not be opened",friendly(error),"error");}finally{button.disabled=false;}});
  }

  // Decorative dashboard colours describe the *live* metric, not its position.
  // Missing counts remain API-defined; the visual theme never invents school data.
  function dashboardMetricTone(label,fallback="blue"){
    const value=String(label||"").toLowerCase();
    if(/\b(students?|children|learners?|classes)\b/.test(value))return "blue";
    if(/\b(teachers?|staff|published reports|attendance|completed)\b/.test(value))return "green";
    if(/\b(principals?|users?|subjects?|average|governance|insights?)\b/.test(value))return "purple";
    if(/\b(reports?|reviews?|pending|draft|returned|awaiting|unread notifications?)\b/.test(value))return "gold";
    return ["blue","green","purple","gold"].includes(fallback)?fallback:"blue";
  }

  async function renderDashboard(){
    if(state.initialDashboardBootstrap&&state.boot)state.initialDashboardBootstrap=false;
    else state.boot=await api().bootstrap();
    const data=state.boot,tenant=data.tenant||{};
    if(["class_teacher","subject_teacher"].includes(role())){
      const terms=Array.isArray(data.terms)?data.terms:[],years=Array.isArray(data.academic_years)?data.academic_years:[],term=terms.find(item=>item.is_active)||terms[0]||null,year=years.find(item=>item.is_active)||years.find(item=>String(item.id)===String(term?.academic_year_id))||years[0]||null;
      const metrics=await certified("get_role_dashboard",{target_term_id:term?.id||null}).catch(()=>({})),statuses=metrics?.by_status||{},reports=Number(metrics?.reports||0),published=Number(metrics?.published||0),completion=reports?Math.round(published/reports*100):0;
      const isClassTeacher=role()==="class_teacher",cards=isClassTeacher
        ?[["Assigned Classes",metrics?.assigned_classes??0,"▣","blue"],["Assigned Subjects",metrics?.assigned_subjects??0,"⌘","gold"],["Visible Students",metrics?.active_students??0,"◉","green"],["Draft or Returned",metrics?.draft_returned??0,"✎","purple"]]
        :[["Assigned Subjects",metrics?.assigned_subjects??0,"⌘","blue"],["Assigned Classes",metrics?.assigned_classes??0,"▣","gold"],["Open Reports",metrics?.draft_returned??0,"✎","green"],["Published Average",Number(metrics?.average||0).toFixed(1)+"%","%","purple"]];
      const actions=(isClassTeacher?'<button class="button secondary" data-dashboard-view="my_class">My Class</button><button class="button secondary" data-dashboard-view="attendance">Attendance</button>':"")+'<button class="button secondary" data-dashboard-view="my_subjects">My Subjects</button><button class="button secondary" data-dashboard-view="teacher_library">Teacher Library</button><button class="button primary" data-dashboard-view="reports">Report Cards</button>';
      byId("content").innerHTML=`
        <div class="page-head eds-teacher-dashboard-head"><div><h3>${isClassTeacher?"Class and Subject Teacher Dashboard":"Subject Teacher Dashboard"}</h3><p>${isClassTeacher?"Home-class responsibilities and subject teaching assignments":"Assigned subjects and assessment workload"}</p></div><div class="page-actions">${actions}</div></div>
        <section class="stat-grid">${cards.map(([label,value,icon,tone])=>`<article class="stat-card"><span class="stat-icon ${dashboardMetricTone(label,tone)}" aria-hidden="true">${icon}</span><div><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div></article>`).join("")}</section>
        <div class="grid two">
          <section class="panel"><div class="panel-header"><div><h3>Current Academic Period</h3><p>${escapeHtml(year?.name||"No active academic year")} • ${escapeHtml(term?.name||"No active term")}</p></div></div><div class="panel-body"><div class="metric-row"><div class="metric eds-metric-draft"><span>Draft</span><strong>${Number(statuses.draft||0)}</strong></div><div class="metric eds-metric-submitted"><span>Submitted</span><strong>${Number(statuses.submitted||0)}</strong></div><div class="metric eds-metric-approved"><span>Approved</span><strong>${Number(statuses.approved||0)}</strong></div><div class="metric eds-metric-completion"><span>Completion</span><strong>${completion}%</strong></div></div><div class="progress"><span style="width:${completion}%"></span></div></div></section>
          <section class="panel"><div class="panel-header"><div><h3>Class Performance</h3><p>Published report averages</p></div></div><div class="panel-body"><div class="bar-list">${Array.isArray(metrics?.class_performance)&&metrics.class_performance.length?metrics.class_performance.map(row=>`<div class="bar-item"><label>${escapeHtml(row.class_name||"Class")}</label><div class="bar-track"><span style="width:${Math.min(100,Number(row.average||0))}%"></span></div><b>${Number(row.average||0).toFixed(1)}</b></div>`).join(""):'<div class="empty"><strong>No published results</strong></div>'}</div></div></section>
        </div>
        <section class="panel" style="margin-top:18px"><div class="panel-header"><div><h3>Recent Report Cards</h3><p>Latest authorised activity</p></div><button class="button secondary small" data-dashboard-view="reports">View reports</button></div><div class="table-wrap"><table><thead><tr><th>Student</th><th>Class</th><th>Term</th><th>Status</th><th>Average</th><th>Updated</th></tr></thead><tbody>${Array.isArray(metrics?.recent)&&metrics.recent.length?metrics.recent.map(row=>`<tr><td>${escapeHtml(row.student_name||row.full_name||"—")}</td><td>${escapeHtml(row.class_name||"—")}</td><td>${escapeHtml(row.term_name||"—")}</td><td>${status(row.status||"draft")}</td><td>${row.average==null?"—":escapeHtml(Number(row.average||0).toFixed(1)+"%")}</td><td>${formatDateTime(row.updated_at||row.published_at)}</td></tr>`).join(""):'<tr><td colspan="6"><div class="empty"><strong>No report cards</strong><span>Records will appear here when available.</span></div></td></tr>'}</tbody></table></div></section>`;
      byId("content").querySelectorAll("[data-dashboard-view]").forEach(button=>button.onclick=()=>navigate(button.dataset.dashboardView));
      return;
    }
    if(role()==="principal"){
      const terms=Array.isArray(data.terms)?data.terms:[],years=Array.isArray(data.academic_years)?data.academic_years:[],term=terms.find(item=>item.is_active)||terms[0]||null,year=years.find(item=>item.is_active)||years.find(item=>String(item.id)===String(term?.academic_year_id))||years[0]||null;
      const [metrics,signatureRecord]=await Promise.all([
        certified("get_role_dashboard",{target_term_id:term?.id||null}).catch(()=>({})),
        certified("get_my_headteacher_signature",{}).catch(error=>({linked:false,error:friendly(error)}))
      ]);
      const statuses=metrics?.by_status||{},reports=Number(metrics?.reports||0),published=Number(metrics?.published||0),completion=reports?Math.round(published/reports*100):0;
      const signatureLinked=signatureRecord?.linked!==false&&Boolean(signatureRecord?.id||signatureRecord?.full_name||signatureRecord?.signature_path);
      byId("content").innerHTML=`
        <div class="page-head eds-principal-dashboard-head"><div><h3>Principal Dashboard</h3><p>School performance, approvals, and publication</p></div><div class="page-actions"><button class="button secondary" data-dashboard-view="teacher_library">Review Lesson Plans</button><button class="button secondary" data-dashboard-view="reports">Review Report Cards</button><button class="button secondary" data-dashboard-view="delegations">Emergency Delegation</button></div></div>
        <section class="stat-grid">
          <article class="stat-card"><span class="stat-icon blue">◉</span><div><span>Active Students</span><strong>${Number(metrics?.active_students||0)}</strong></div></article>
          <article class="stat-card"><span class="stat-icon gold">⌛</span><div><span>Awaiting Action</span><strong>${Number(metrics?.pending_review||0)}</strong></div></article>
          <article class="stat-card"><span class="stat-icon green">✓</span><div><span>Published Reports</span><strong>${published}</strong></div></article>
          <article class="stat-card"><span class="stat-icon purple">%</span><div><span>Published Average</span><strong>${Number(metrics?.average||0).toFixed(1)}%</strong></div></article>
        </section>
        <section class="panel signature-panel" style="margin-top:18px"><div class="panel-header"><div><h3>Digital Signature</h3><p>The current signature replaces any signature embedded in report templates</p></div>${status(signatureRecord?.signature_path?"uploaded":"not uploaded")}</div>
          <div class="panel-body signature-layout">
            <div class="signature-preview-wrap">${signatureRecord?.signature_path?'<img id="principalDashboardSignaturePreview" alt="Principal signature">':'<div class="signature-empty">No signature uploaded</div>'}</div>
            <div class="form-stack"><div><strong>${escapeHtml(signatureRecord?.full_name||"Principal")}</strong><p class="muted">${signatureLinked?"Managed by your school System Admin. Contact them to request a change.":escapeHtml(signatureRecord?.error||"Ask the System Administrator to link this account to a Principal record.")}</p></div>

            </div>
          </div>
        </section>
        <div class="grid two" style="margin-top:18px">
          <section class="panel"><div class="panel-header"><div><h3>Current Academic Period</h3><p>${escapeHtml(year?.name||"No active academic year")} • ${escapeHtml(term?.name||"No active term")}</p></div></div><div class="panel-body"><div class="metric-row"><div class="metric eds-metric-draft"><span>Draft</span><strong>${Number(statuses.draft||0)}</strong></div><div class="metric eds-metric-submitted"><span>Submitted</span><strong>${Number(statuses.submitted||0)}</strong></div><div class="metric eds-metric-approved"><span>Approved</span><strong>${Number(statuses.approved||0)}</strong></div><div class="metric eds-metric-completion"><span>Completion</span><strong>${completion}%</strong></div></div><div class="progress"><span style="width:${completion}%"></span></div></div></section>
          <section class="panel"><div class="panel-header"><div><h3>Class Performance</h3><p>Published report averages</p></div></div><div class="panel-body"><div class="bar-list">${Array.isArray(metrics?.class_performance)&&metrics.class_performance.length?metrics.class_performance.map(row=>`<div class="bar-item"><label>${escapeHtml(row.class_name||"Class")}</label><div class="bar-track"><span style="width:${Math.min(100,Number(row.average||0))}%"></span></div><b>${Number(row.average||0).toFixed(1)}</b></div>`).join(""):'<div class="empty"><strong>No published results</strong></div>'}</div></div></section>
        </div>
        <section class="panel" style="margin-top:18px"><div class="panel-header"><div><h3>Recent Report Cards</h3><p>Latest authorised activity</p></div><button class="button secondary small" data-dashboard-view="reports">View reports</button></div><div class="table-wrap"><table><thead><tr><th>Student</th><th>Class</th><th>Term</th><th>Status</th><th>Average</th><th>Updated</th></tr></thead><tbody>${Array.isArray(metrics?.recent)&&metrics.recent.length?metrics.recent.map(row=>`<tr><td>${escapeHtml(row.student_name||row.full_name||"—")}</td><td>${escapeHtml(row.class_name||"—")}</td><td>${escapeHtml(row.term_name||"—")}</td><td>${status(row.status||"draft")}</td><td>${row.average==null?"—":escapeHtml(Number(row.average||0).toFixed(1)+"%")}</td><td>${formatDateTime(row.updated_at||row.published_at)}</td></tr>`).join(""):'<tr><td colspan="6"><div class="empty"><strong>No report cards</strong><span>Records will appear here when available.</span></div></td></tr>'}</tbody></table></div></section>`;
      byId("content").querySelectorAll("[data-dashboard-view]").forEach(button=>button.onclick=()=>navigate(button.dataset.dashboardView));
      if(signatureRecord?.signature_path&&byId("principalDashboardSignaturePreview")){
        try{const blob=await api().downloadFile(signatureRecord.signature_path);byId("principalDashboardSignaturePreview").src=URL.createObjectURL(blob);}catch{}
      }
      return;
    }
    if(role()==="parent_guardian"){
      const terms=Array.isArray(data.terms)?data.terms:[],years=Array.isArray(data.academic_years)?data.academic_years:[],term=terms.find(item=>item.is_active)||terms[0]||null,year=years.find(item=>item.is_active)||years.find(item=>String(item.id)===String(term?.academic_year_id))||years[0]||null;
      const metrics=await certified("get_role_dashboard",{target_term_id:term?.id||null}).catch(()=>({})),statuses=metrics?.by_status||{},reports=Number(metrics?.reports||0),published=Number(metrics?.published||0),completion=reports?Math.round(published/reports*100):0;
      const cards=[["My Children",metrics?.children??0,"♥","blue"],["Published Reports",published,"✓","gold"],["Unread Notifications",metrics?.unread_notifications??0,"◆","green"],["Average",Number(metrics?.average||0).toFixed(1)+"%","%","purple"]];
      byId("content").innerHTML=`
        <div class="page-head eds-family-dashboard-head"><div><h3>Parent and Guardian Dashboard</h3><p>Linked children and published academic records</p></div><div class="page-actions"><button class="button primary" type="button" data-dashboard-view="children">My Children</button></div></div>
        <section class="stat-grid">${cards.map(([label,value,icon,tone])=>`<article class="stat-card"><span class="stat-icon ${dashboardMetricTone(label,tone)}" aria-hidden="true">${icon}</span><div><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div></article>`).join("")}</section>
        <section class="grid two"><article class="panel"><div class="panel-header"><div><h3>Current Academic Period</h3><p>${escapeHtml(year?.name||"No active academic year")} • ${escapeHtml(term?.name||"No active term")}</p></div></div><div class="panel-body"><div class="metric-row"><div class="metric eds-metric-draft"><span>Draft</span><strong>${Number(statuses.draft||0)}</strong></div><div class="metric eds-metric-submitted"><span>Submitted</span><strong>${Number(statuses.submitted||0)}</strong></div><div class="metric eds-metric-approved"><span>Approved</span><strong>${Number(statuses.approved||0)}</strong></div><div class="metric eds-metric-completion"><span>Completion</span><strong>${completion}%</strong></div></div><div class="progress"><span style="width:${completion}%"></span></div></div></article>
        <article class="panel"><div class="panel-header"><div><h3>Class Performance</h3><p>Published report averages</p></div></div><div class="panel-body"><div class="bar-list">${Array.isArray(metrics?.class_performance)&&metrics.class_performance.length?metrics.class_performance.map(row=>`<div class="bar-item"><label>${escapeHtml(row.class_name||"Class")}</label><div class="bar-track"><span style="width:${Math.min(100,Number(row.average||0))}%"></span></div><b>${Number(row.average||0).toFixed(1)}</b></div>`).join(""):'<div class="empty"><strong>No published results</strong></div>'}</div></div></article></section>
        <section class="panel" style="margin-top:18px"><div class="panel-header"><div><h3>Recent Report Cards</h3><p>Latest published academic records</p></div><button class="button secondary small" type="button" data-dashboard-view="children">View children</button></div><div class="table-wrap"><table><thead><tr><th>Student</th><th>Class</th><th>Term</th><th>Status</th><th>Average</th><th>Updated</th></tr></thead><tbody>${Array.isArray(metrics?.recent)&&metrics.recent.length?metrics.recent.map(row=>`<tr><td>${escapeHtml(row.student_name||row.full_name||"—")}</td><td>${escapeHtml(row.class_name||"—")}</td><td>${escapeHtml(row.term_name||"—")}</td><td>${status(row.status||"published")}</td><td>${row.average==null?"—":escapeHtml(Number(row.average||0).toFixed(1)+"%")}</td><td>${formatDateTime(row.updated_at||row.published_at)}</td></tr>`).join(""):'<tr><td colspan="6"><div class="empty"><strong>No published report cards</strong><span>Published records for linked children will appear here.</span></div></td></tr>'}</tbody></table></div></section>`;
      byId("content").querySelectorAll("[data-dashboard-view]").forEach(button=>button.onclick=()=>navigate(button.dataset.dashboardView));
      return;
    }
    if(role()!=="system_admin"){
      const metrics=data.metrics||{},stats=[
        ["Students",metrics.students??0,"◎","blue"],["Staff",metrics.staff??0,"♙","gold"],["Classes",metrics.classes??0,"▦","green"],
        ["Subjects",metrics.subjects??0,"◇","purple"],["Attendance today",metrics.attendanceToday??0,"✓","green"],["Pending reports",metrics.pendingReports??0,"▤","gold"]
      ];
      byId("content").innerHTML=`
        <div class="page-head"><div><h3>Operational overview</h3><p>${escapeHtml(tenant.name||"School workspace")} • ${escapeHtml(displaySchoolCode(tenant.code))}</p></div></div>
        <section class="stat-grid">${stats.map(([label,value,icon,tone])=>`<article class="stat-card"><span class="stat-icon ${dashboardMetricTone(label,tone)}" aria-hidden="true">${icon}</span><div><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div></article>`).join("")}</section>
        <section class="grid two"><article class="panel pad"><div class="panel-header"><div><h3>School workspace</h3><p>Current institution context</p></div></div><div class="panel-body"><div class="detail-grid"><div><span>Institution model</span><strong>${escapeHtml(String(tenant.institution_type||"Not set").replaceAll("_"," "))}</strong></div><div><span>School code</span><strong>${escapeHtml(displaySchoolCode(tenant.code)||"—")}</strong></div></div></div></article><article class="panel pad"><div class="panel-header"><div><h3>Secure session</h3><p>Worker-resolved identity and authorization</p></div></div><div class="panel-body"><div class="detail-grid"><div><span>Role</span><strong>${escapeHtml(state.session?.membership?.roleLabel||state.session?.membership?.role||"Member")}</strong></div><div><span>Assurance level</span><strong>${escapeHtml(data.capabilities?.assuranceLevel||"AAL1")}</strong></div></div></div></article></section>`;
      return;
    }
    const academic=await certified("get_academic_configuration").catch(()=>({})),terms=Array.isArray(academic?.terms)?academic.terms:[],term=terms.find(item=>item.is_active)||terms[0]||null;
    const metrics=await certified("get_role_dashboard",{target_term_id:term?.id||null}).catch(()=>data.metrics||{}),statuses=metrics?.by_status||{},reports=Number(metrics?.reports||0),published=Number(metrics?.published||0),completion=reports?Math.round(published/reports*100):0;
    if(role()==="system_admin" && window.EdusentiaExecutive){
      if(state.view==="dashboard" && state.boot===data)
        window.EdusentiaExecutive.dashboard(byId("content"),academic,term,metrics);
      return;
    }
    const cards=[["Active Students",metrics?.active_students??0,"◉","blue"],["Active Teachers",metrics?.active_teachers??0,"♜","green"],["Active Users",metrics?.active_users??0,"♟","purple"],["Report Cards",reports,"▤","gold"]];
    byId("content").innerHTML=`
      <div class="page-head"><div><h3>System Administration Dashboard</h3><p>Users, records, security, and report operations</p></div><div class="page-actions"><button class="button secondary small" data-dashboard-view="students">Students</button><button class="button secondary small" data-dashboard-view="teachers">Teachers</button><button class="button secondary small" data-dashboard-view="headteachers">Principals</button><button class="button secondary small" data-dashboard-view="delegations">Emergency Delegation</button></div></div>
      <section class="stat-grid">${cards.map(([label,value,icon,tone])=>`<article class="stat-card"><span class="stat-icon ${dashboardMetricTone(label,tone)}" aria-hidden="true">${icon}</span><div><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div></article>`).join("")}</section>
      <section class="grid two">
        <article class="panel"><div class="panel-header"><div><h3>Current Academic Period</h3><p>${escapeHtml(term?.name||"No active term")}</p></div></div><div class="panel-body"><div class="metric-row"><div class="metric eds-metric-draft"><span>Draft</span><strong>${Number(statuses.draft||0)}</strong></div><div class="metric eds-metric-submitted"><span>Submitted</span><strong>${Number(statuses.submitted||0)}</strong></div><div class="metric eds-metric-approved"><span>Approved</span><strong>${Number(statuses.approved||0)}</strong></div><div class="metric eds-metric-completion"><span>Completion</span><strong>${completion}%</strong></div></div><div class="progress"><span style="width:${completion}%"></span></div></div></article>
        <article class="panel"><div class="panel-header"><div><h3>Class Performance</h3><p>Published report averages</p></div></div><div class="panel-body"><div class="bar-list">${Array.isArray(metrics?.class_performance)&&metrics.class_performance.length?metrics.class_performance.map(row=>`<div class="bar-item"><label>${escapeHtml(row.class_name||"Class")}</label><div class="bar-track"><span style="width:${Math.min(100,Number(row.average||0))}%"></span></div><b>${Number(row.average||0).toFixed(1)}</b></div>`).join(""):`<div class="empty"><strong>No published results</strong></div>`}</div></div></article>
      </section>
      <section class="panel" style="margin-top:18px"><div class="panel-header"><div><h3>Recent Report Cards</h3><p>Latest authorised activity</p></div><button class="button secondary small" data-dashboard-view="reports">View reports</button></div><div class="table-wrap"><table><thead><tr><th>Student</th><th>Class</th><th>Term</th><th>Status</th><th>Average</th><th>Updated</th></tr></thead><tbody>${Array.isArray(metrics?.recent)&&metrics.recent.length?metrics.recent.map(row=>`<tr><td>${escapeHtml(row.student_name||row.full_name||"—")}</td><td>${escapeHtml(row.class_name||"—")}</td><td>${escapeHtml(row.term_name||"—")}</td><td>${status(row.status||"draft")}</td><td>${row.average==null?"—":escapeHtml(Number(row.average||0).toFixed(1)+"%")}</td><td>${formatDateTime(row.updated_at||row.published_at)}</td></tr>`).join(""):`<tr><td colspan="6"><div class="empty"><strong>No report cards</strong><span>Records will appear here when available.</span></div></td></tr>`}</tbody></table></div></section>`;
    byId("content").querySelectorAll("[data-dashboard-view]").forEach(button=>button.onclick=()=>navigate(button.dataset.dashboardView));
  }

  async function renderAcademics(){
    byId("content").innerHTML=`<div class="page-head"><div><h3>Academic configuration</h3><p>Certified academic calendar, curriculum and readiness controls.</p></div></div>${loading("Loading academic configuration",{layout:"page"})}`;
    const [config,calendar,readiness]=await Promise.all([
      certified("get_academic_configuration"),
      certified("get_academic_calendar_context"),
      certified("academic_configuration_readiness")
    ]);
    const years=Array.isArray(config?.academic_years)?config.academic_years:[];
    const terms=Array.isArray(config?.terms)?config.terms:[];
    const classes=Array.isArray(config?.classes)?config.classes:[];
    const subjects=Array.isArray(config?.subjects)?config.subjects:[];
    const assignments=Array.isArray(config?.class_subjects)?config.class_subjects:[];
    const schemes=Array.isArray(config?.assessment_schemes)?config.assessment_schemes:[];
    const yearName=calendar?.academic_year?.name||"No active academic year";
    const termName=calendar?.term?.name||"No active term";
    const readinessTone=readiness?.ready?"valid":"invalid";
    const activeYearId=calendar?.academic_year?.id||"";
    const activeTermId=calendar?.term?.id||"";
    byId("content").innerHTML=`
      <div class="page-head"><div><h3>Academic configuration</h3><p>Certified academic calendar, curriculum and readiness controls.</p></div></div>
      <section class="stat-grid">
        <article class="stat-card"><span class="stat-icon blue" aria-hidden="true">◫</span><div><span>Academic years</span><strong>${years.length}</strong></div></article>
        <article class="stat-card"><span class="stat-icon gold" aria-hidden="true">▦</span><div><span>Classes</span><strong>${classes.length}</strong></div></article>
        <article class="stat-card"><span class="stat-icon green" aria-hidden="true">◇</span><div><span>Subjects</span><strong>${subjects.length}</strong></div></article>
        <article class="stat-card"><span class="stat-icon purple" aria-hidden="true">✓</span><div><span>Assessment schemes</span><strong>${schemes.length}</strong></div></article>
      </section>
      <section class="grid two">
        <article class="panel">
          <div class="panel-header"><div><h3>Current academic period</h3><p>Date-aware certified calendar context</p></div></div>
          <div class="panel-body">
            <div class="detail-grid"><div><span>Academic year</span><strong>${escapeHtml(yearName)}</strong></div><div><span>Term</span><strong>${escapeHtml(termName)}</strong></div></div>
            <form id="activePeriodForm" class="form-stack academic-active-period">
              <label class="field"><span>Academic year</span><select id="activeAcademicYear" name="academicYearId" required><option value="">Select academic year</option>${years.map(y=>`<option value="${escapeHtml(y.id)}" ${String(y.id)===String(activeYearId)?"selected":""}>${escapeHtml(y.name||"Academic year")}</option>`).join("")}</select></label>
              <label class="field"><span>Term</span><select id="activeTerm" name="termId" required></select></label>
              <button class="button primary" type="submit">Set active period</button>
              <p id="activePeriodMessage" class="form-message hidden" role="alert"></p>
            </form>
          </div>
        </article>
        <article class="panel">
          <div class="panel-header"><div><h3>Configuration readiness</h3><p>Certified release checks before academic operations</p></div></div>
          <div class="panel-body">
            <div class="verify-state ${readinessTone}">${escapeHtml(readiness?.message|| (readiness?.ready?"Academic configuration is ready.":"Academic configuration needs attention."))}</div>
            <div class="detail-grid"><div><span>Blocking items</span><strong>${escapeHtml(readiness?.blocking_count??0)}</strong></div><div><span>Warnings</span><strong>${escapeHtml(readiness?.warning_count??0)}</strong></div><div><span>Configured terms</span><strong>${escapeHtml(readiness?.term_count??terms.length)}</strong></div><div><span>Enrolled classes</span><strong>${escapeHtml(readiness?.enrolled_class_count??0)}</strong></div></div>
          </div>
        </article>
      </section>
      <section class="grid two academic-config-lists">
        <article class="panel"><div class="panel-header"><div><h3>Classes</h3><p>Active school class structure</p></div><span class="status neutral">${classes.length} records</span></div><div class="table-wrap"><table><thead><tr><th>Class</th><th>Order</th><th>Active</th></tr></thead><tbody>${classes.length?classes.map(row=>`<tr><td><strong>${escapeHtml(row.name||"Unnamed class")}</strong></td><td>${escapeHtml(row.level_order??0)}</td><td>${status(row.active===false?"inactive":"active")}</td></tr>`).join(""):'<tr><td colspan="3">No classes configured.</td></tr>'}</tbody></table></div></article>
        <article class="panel"><div class="panel-header"><div><h3>Subjects</h3><p>Certified curriculum subject directory</p></div><span class="status neutral">${subjects.length} records</span></div><div class="table-wrap"><table><thead><tr><th>Subject</th><th>Code</th><th>Active</th></tr></thead><tbody>${subjects.length?subjects.map(row=>`<tr><td><strong>${escapeHtml(row.name||"Unnamed subject")}</strong></td><td>${escapeHtml(row.code||"—")}</td><td>${status(row.active===false?"inactive":"active")}</td></tr>`).join(""):'<tr><td colspan="3">No subjects configured.</td></tr>'}</tbody></table></div></article>
      </section>
      <section class="panel pad"><div class="panel-header"><div><h3>Curriculum assignment coverage</h3><p>Class-subject assignments exposed by the certified compatibility layer</p></div></div><div class="panel-body"><div class="detail-grid"><div><span>Class-subject assignments</span><strong>${assignments.length}</strong></div><div><span>Active assessment schemes</span><strong>${schemes.filter(s=>s.active!==false).length}</strong></div></div></div></section>`;

    const yearSelect=byId("activeAcademicYear"),termSelect=byId("activeTerm");
    const refreshTerms=()=>{
      const selected=String(yearSelect?.value||"");
      const available=terms.filter(t=>String(t.academic_year_id)===selected);
      termSelect.innerHTML='<option value="">Select term</option>'+available.map(t=>`<option value="${escapeHtml(t.id)}" ${String(t.id)===String(activeTermId)?"selected":""}>${escapeHtml(t.name||`Term ${t.sequence||""}`)}</option>`).join("");
    };
    yearSelect?.addEventListener("change",refreshTerms);refreshTerms();
    byId("activePeriodForm")?.addEventListener("submit",async event=>{
      event.preventDefault();
      const button=event.currentTarget.querySelector('button[type="submit"]'),msg=byId("activePeriodMessage");
      button.disabled=true;msg.classList.add("hidden");
      try{
        await certified("set_active_period",{target_academic_year_id:yearSelect.value,target_term_id:termSelect.value});
        await renderAcademics();
      }catch(error){msg.textContent=friendly(error);msg.classList.remove("hidden");}
      finally{button.disabled=false;}
    });
  }

  async function renderStudents(){
    byId("content").innerHTML=`
      <div class="page-head"><div><h3>Students</h3><p>Search the active student directory.</p></div><div class="page-actions">${canCreateStudent()?'<button id="addStudentButton" class="button primary" type="button">Add student</button>':""}</div></div>
      <section class="panel"><form id="studentSearchForm" class="toolbar"><label class="search"><span class="sr-only">Search students</span><input id="studentSearch" name="q" type="search" placeholder="Search name or student number" autocomplete="off"></label><button class="button secondary" type="submit">Search</button></form><div id="studentResults">${loading("Loading students",{layout:"page"})}</div></section>`;
    byId("studentSearchForm")?.addEventListener("submit",event=>{event.preventDefault();loadStudents(byId("studentSearch").value.trim());});
    byId("addStudentButton")?.addEventListener("click",openStudentDialog);
    await loadStudents("",true);
  }

  async function loadStudents(q,initial=false){
    const box=byId("studentResults");if(!box)return;box.innerHTML=loading("Loading students",initial?{layout:"page"}:{});
    try{
      const result=await api().listStudents({q,limit:50,offset:0});
      const rows=Array.isArray(result.rows)?result.rows:[];
      if(!rows.length){box.innerHTML=empty(q?"No students matched this search.":"No active student records are available yet.");return;}
      box.innerHTML=`<div class="table-wrap"><table><thead><tr><th>Student</th><th>Student no.</th><th>Gender</th><th>Date of birth</th><th>Status</th></tr></thead><tbody>${rows.map(row=>`<tr><td><div class="cell-main"><span class="avatar">${escapeHtml((row.first_name||row.last_name||"S").charAt(0).toUpperCase())}</span><span class="cell-copy"><strong>${escapeHtml(fullName(row)||"Unnamed student")}</strong><small>Created ${formatDate(row.created_at)}</small></span></div></td><td>${escapeHtml(row.student_no||"—")}</td><td>${escapeHtml(row.gender||"—")}</td><td>${formatDate(row.date_of_birth)}</td><td>${status(row.status)}</td></tr>`).join("")}</tbody></table></div>`;
    }catch(error){box.innerHTML=pageError(error);}
  }

  function openStudentDialog(){
    const dialog=byId("modal");
    byId("modalTitle").textContent="Add student";
    byId("modalSubtitle").textContent="Create a student record within the current school tenant.";
    byId("modalBody").innerHTML=`<form id="studentCreateForm" class="form-stack"><div class="form-grid"><label class="field"><span>Student number</span><input name="studentNo" required maxlength="60"></label><label class="field"><span>First name</span><input name="firstName" required maxlength="120"></label><label class="field"><span>Middle name</span><input name="middleName" maxlength="120"></label><label class="field"><span>Last name</span><input name="lastName" required maxlength="120"></label><label class="field"><span>Gender</span><select name="gender"><option value="unspecified">Unspecified</option><option value="male">Male</option><option value="female">Female</option></select></label><label class="field"><span>Date of birth</span><input name="dateOfBirth" type="date"></label></div><p id="studentCreateMessage" class="form-message hidden" role="alert"></p></form>`;
    byId("modalFooter").innerHTML='<button id="studentCancelButton" class="button ghost" type="button">Cancel</button><button id="studentSaveButton" class="button primary" type="submit" form="studentCreateForm">Save student</button>';
    byId("studentCancelButton").onclick=()=>dialog.close();
    byId("studentCreateForm").onsubmit=async event=>{
      event.preventDefault();const form=event.currentTarget,button=byId("studentSaveButton"),msg=byId("studentCreateMessage");button.disabled=true;msg.classList.add("hidden");
      try{const fd=new FormData(form);await api().createStudent(Object.fromEntries(fd.entries()));dialog.close();await renderStudents();}
      catch(error){msg.textContent=friendly(error);msg.classList.remove("hidden");}
      finally{button.disabled=false;}
    };
    if(typeof dialog.showModal==="function")dialog.showModal();else dialog.setAttribute("open","");
  }

  async function renderStaff(){
    const runtime=window.EdusentiaHrStaff;
    if(!runtime?.openFromShell)throw new Error("Staff & HR workspace is not ready. Refresh the page and try again.");
    await runtime.openFromShell();
  }

  async function renderTeachers(){
    byId("content").innerHTML=`
      <div class="page-head"><div><h3>Teachers</h3><p>Certified teacher records, roles, and assignment visibility.</p></div><div class="page-actions"><button id="addTeacherButton" class="button primary" type="button">Add teacher</button></div></div>
      <section class="panel"><form id="teacherSearchForm" class="toolbar"><label class="search"><span class="sr-only">Search teachers</span><input id="teacherSearch" name="q" type="search" placeholder="Search name, staff number, email or phone"></label><select id="teacherStatus" aria-label="Employment status"><option value="">All statuses</option><option value="active">Active</option><option value="leave">Leave</option><option value="suspended">Suspended</option><option value="resigned">Resigned</option><option value="retired">Retired</option></select><button class="button secondary" type="submit">Search</button></form><div id="teacherResults">${loading("Loading teachers",{layout:"page"})}</div></section>`;
    byId("teacherSearchForm")?.addEventListener("submit",event=>{event.preventDefault();loadTeachers();});
    byId("addTeacherButton")?.addEventListener("click",()=>openTeacherDialog());
    await loadTeachers(true);
  }

  async function loadTeachers(initial=false){
    const box=byId("teacherResults");if(!box)return;box.innerHTML=loading("Loading teachers",initial?{layout:"page"}:{});
    try{
      const result=await certified("list_teachers",{search_text:byId("teacherSearch")?.value?.trim()||"",status_filter:byId("teacherStatus")?.value||"",archive_filter:"active",page_number:1,page_size:100});
      const rows=Array.isArray(result?.rows)?result.rows:[];
      if(!rows.length){box.innerHTML=empty("No active teacher records matched the current filters.");return;}
      box.innerHTML=`<div class="table-wrap"><table><thead><tr><th>Teacher</th><th>Staff no.</th><th>Qualification</th><th>Specialization</th><th>Assignments</th><th>Status</th></tr></thead><tbody>${rows.map(row=>`<tr><td><div class="cell-main"><span class="avatar">${escapeHtml(String(row.full_name||"T").charAt(0).toUpperCase())}</span><span class="cell-copy"><strong>${escapeHtml(row.full_name||"Unnamed teacher")}</strong><small>${escapeHtml(row.email||row.profile_email||"No email")}</small></span></div></td><td>${escapeHtml(row.staff_no||"—")}</td><td>${escapeHtml(row.qualification||"—")}</td><td>${escapeHtml(row.specialization||"—")}</td><td>${escapeHtml((Array.isArray(row.class_assignments)?row.class_assignments.length:0)+(Array.isArray(row.subject_assignments)?row.subject_assignments.length:0))}</td><td>${status(row.employment_status|| (row.active===false?"inactive":"active"))}</td></tr>`).join("")}</tbody></table></div>`;
    }catch(error){box.innerHTML=pageError(error);}
  }

  function openTeacherDialog(){
    const dialog=byId("modal");
    byId("modalTitle").textContent="Add teacher";
    byId("modalSubtitle").textContent="Create a certified teacher record. A staff number is generated when left blank.";
    byId("modalBody").innerHTML=`<form id="teacherCreateForm" class="form-stack"><div class="form-grid"><label class="field"><span>Staff number (optional)</span><input name="staff_no" maxlength="60"></label><label class="field"><span>First name</span><input name="first_name" required maxlength="120"></label><label class="field"><span>Middle name</span><input name="middle_name" maxlength="120"></label><label class="field"><span>Last name</span><input name="last_name" required maxlength="120"></label><label class="field"><span>Gender</span><select name="gender"><option value="Other">Other</option><option value="Male">Male</option><option value="Female">Female</option></select></label><label class="field"><span>Email</span><input name="email" type="email" maxlength="254"></label><label class="field"><span>Phone</span><input name="phone" type="tel" maxlength="60"></label><label class="field"><span>Qualification</span><select name="qualification">${qualificationOptions()}</select></label><label class="field"><span>Specialization</span><input name="specialization" maxlength="180"></label><label class="field"><span>Date joined</span><input name="date_joined" type="date"></label></div><p id="teacherCreateMessage" class="form-message hidden" role="alert"></p></form>`;
    byId("modalFooter").innerHTML='<button id="teacherCancelButton" class="button ghost" type="button">Cancel</button><button id="teacherSaveButton" class="button primary" type="submit" form="teacherCreateForm">Save teacher</button>';
    byId("teacherCancelButton").onclick=()=>dialog.close();
    byId("teacherCreateForm").onsubmit=async event=>{
      event.preventDefault();const button=byId("teacherSaveButton"),msg=byId("teacherCreateMessage");button.disabled=true;msg.classList.add("hidden");
      try{const payload=Object.fromEntries(new FormData(event.currentTarget).entries());payload.active=true;payload.employment_status="active";payload.reason="Teacher created from Neon certified UI";await certified("save_teacher",{payload});dialog.close();await renderTeachers();}
      catch(error){msg.textContent=friendly(error);msg.classList.remove("hidden");}
      finally{button.disabled=false;}
    };
    if(typeof dialog.showModal==="function")dialog.showModal();else dialog.setAttribute("open","");
  }

  async function renderPrincipal(){
    byId("content").innerHTML=`
      <div class="page-head"><div><h3>Principal</h3><p>Certified Principal appointment and school leadership record.</p></div><div class="page-actions"><button id="addPrincipalButton" class="button primary" type="button">Add Principal record</button></div></div>
      <section class="panel"><div id="principalResults">${loading("Loading Principal record",{layout:"page"})}</div></section>`;
    byId("addPrincipalButton")?.addEventListener("click",openPrincipalDialog);
    const box=byId("principalResults");
    try{
      const result=await certified("list_headteachers",{search_text:"",status_filter:"",archive_filter:"active",page_number:1,page_size:50});
      const rows=Array.isArray(result?.rows)?result.rows:[];
      if(!rows.length){box.innerHTML=empty("No active Principal appointment is configured yet.");return;}
      box.innerHTML=`<div class="table-wrap"><table><thead><tr><th>Principal</th><th>Staff no.</th><th>Contact</th><th>Qualification</th><th>Appointed</th><th>Status</th></tr></thead><tbody>${rows.map(row=>`<tr><td><div class="cell-main"><span class="avatar">${escapeHtml(String(row.full_name||"P").charAt(0).toUpperCase())}</span><span class="cell-copy"><strong>${escapeHtml(row.full_name||"Unnamed Principal")}</strong><small>${escapeHtml(row.email||row.profile_email||"No linked email")}</small></span></div></td><td>${escapeHtml(row.staff_no||"—")}</td><td>${escapeHtml(row.phone||"—")}</td><td>${escapeHtml(row.qualification||"—")}</td><td>${formatDate(row.date_appointed)}</td><td>${status(row.employment_status|| (row.active===false?"inactive":"active"))}</td></tr>`).join("")}</tbody></table></div>`;
    }catch(error){box.innerHTML=pageError(error);}
  }

  function openPrincipalDialog(){
    const dialog=byId("modal");
    byId("modalTitle").textContent="Add Principal record";
    byId("modalSubtitle").textContent="Create the certified school leadership record. The single-current-Principal rule is enforced by the database.";
    byId("modalBody").innerHTML=`<form id="principalCreateForm" class="form-stack"><div class="form-grid"><label class="field"><span>Staff number (optional)</span><input name="staff_no" maxlength="60"></label><label class="field"><span>Full name</span><input name="full_name" required maxlength="180"></label><label class="field"><span>Contact phone</span><input name="contact" type="tel" required maxlength="60"></label></div><p id="principalCreateMessage" class="form-message hidden" role="alert"></p></form>`;
    byId("modalFooter").innerHTML='<button id="principalCancelButton" class="button ghost" type="button">Cancel</button><button id="principalSaveButton" class="button primary" type="submit" form="principalCreateForm">Save Principal</button>';
    byId("principalCancelButton").onclick=()=>dialog.close();
    byId("principalCreateForm").onsubmit=async event=>{
      event.preventDefault();const button=byId("principalSaveButton"),msg=byId("principalCreateMessage");button.disabled=true;msg.classList.add("hidden");
      try{const payload=Object.fromEntries(new FormData(event.currentTarget).entries());payload.reason="Principal record created from Neon certified UI";await certified("save_headteacher",{payload});dialog.close();await renderPrincipal();}
      catch(error){msg.textContent=friendly(error);msg.classList.remove("hidden");}
      finally{button.disabled=false;}
    };
    if(typeof dialog.showModal==="function")dialog.showModal();else dialog.setAttribute("open","");
  }

  async function renderSchoolPayments(){
    const session=state.session;
    if(!session||role()!=="system_admin"||!featureEnabled("finance_fees")||state.access?.mode==="restricted")return;
    const host=document.createElement("div");
    const current=()=>host.isConnected&&state.session===session&&state.view==="school_payments"&&role()==="system_admin";
    byId("content").replaceChildren(host);
    host.innerHTML=loading("Checking school payment settings",{layout:"page"});
    const slot=document.createElement("div");
    host.append(slot);
    try{
      const setup=document.createElement("div");
      slot.append(setup);
      const available=await window.schoolSettlementSetup?.(setup);
      if(!current())return;
      await window.mountSchoolFees(slot);
      if(current()&&available){host.replaceChildren(slot);return;}
      if(!current())return;
      if(!slot.querySelector(".wallet-settings")){
        host.innerHTML=empty("Payment settings are unavailable. Check that this school has a configured payment destination and that you signed in with MFA. Use Refresh to try again.");
        return;
      }
      host.replaceChildren(slot);
    }catch{
      if(current())host.innerHTML=empty("Could not load payment settings. Refresh the page and try again.");
    }
  }

  async function renderFinance(){
    byId("content").innerHTML='<div class="page-head"><div><h3>Finance</h3><p>Current fee and collection position.</p></div></div>'+loading("Loading finance summary",{layout:"page"});
    const summary=await api().listFinanceSummary();
    byId("content").innerHTML=`<div class="page-head"><div><h3>Finance</h3><p>Current fee and collection position.</p></div></div><section class="stat-grid"><article class="stat-card"><span class="stat-icon gold" aria-hidden="true">¤</span><div><span>Outstanding balance</span><strong>${formatAmount(summary.outstanding)}</strong></div></article><article class="stat-card"><span class="stat-icon green" aria-hidden="true">+</span><div><span>Received today</span><strong>${formatAmount(summary.received_today)}</strong></div></article><article class="stat-card"><span class="stat-icon purple" aria-hidden="true">!</span><div><span>Overdue invoices</span><strong>${escapeHtml(summary.overdue_invoices??0)}</strong></div></article></section><section class="panel pad"><h3>Finance workspace</h3><p class="muted">Detailed fee schedules, invoices, payments, receipts, holds, and guardian follow-up continue through the certified Worker RPC compatibility layer as their UI slices are ported.</p></section>`;
  }

  function setUnread(count){
    const badge=byId("notificationBadge"),nav=byId("mainNav")?.querySelector('[data-view="notifications"]');
    const label=count>99?"99+":String(count);
    if(badge){badge.textContent=label;badge.classList.toggle("hidden",!count);}
    if(!nav)return;
    let indicator=nav.querySelector(".gw-badge");
    if(!count){indicator?.remove();return;}
    if(!indicator){
      indicator=document.createElement("b");
      indicator.className="gw-badge";
      nav.append(indicator);
    }
    indicator.textContent=label;
    indicator.setAttribute("aria-label",count+" unread");
  }

  let countRequest=0;
  async function loadNotificationCount(){
    if(state.session?.membership?.role==="student")return;
    if(state.session?.membership?.role==="parent_guardian")return;
    if(!state.session)return;
    const current=state.session,request=++countRequest;
    try{
      const data=await certified("list_notifications",{page_number:1,page_size:5});
      if(state.session===current&&request===countRequest)setUnread(Number(data?.unread||0));
    }catch{}
  }

  async function notificationConfirm(message){
    return typeof window.EdusentiaConfirm==="function"?Boolean(await window.EdusentiaConfirm(message)):false;
  }

  async function renderNotifications(page=1,previous=[]){
    const session=state.session,revision=navigationRevision,host=byId("content");
    const active=()=>session===state.session&&revision===navigationRevision&&state.view==="notifications";
    const data=await certified("list_notifications",{page_number:page,page_size:100});
    if(!active())return;
    const batch=Array.isArray(data?.rows)?data.rows:[];
    const rows=[...new Map([...previous,...batch].map(item=>[item.id,item])).values()];
    const unread=Number(data?.unread||0),total=Number(data?.total??rows.length);
    countRequest++;
    setUnread(unread);
    let mounted;
    const valid=()=>active()&&mounted?.isConnected;
    window.EdusentiaSchoolInbox(host,rows,unread,batch.length?total:rows.length,valid);
    mounted=host.firstElementChild;
    let busy=false;
    async function act(button,task){
      if(busy||!valid())return;
      busy=true;button.disabled=true;
      try{await task();}
      catch(error){if(valid())notifyAction("Notifications",friendly(error),"error");}
      finally{busy=false;button.disabled=false;}
    }
    function bind(selector,method,id,question){
      mounted.querySelectorAll(selector).forEach(button=>button.addEventListener("click",()=>act(button,async()=>{
        if(question&&!await notificationConfirm(question))return;
        if(!valid())return;
        await certified(method,{notification_ids:id?[button.dataset[id]]:null});
        if(valid())await renderNotifications();
        else if(state.session===session)await loadNotificationCount();
      })));
    }
    bind("#markAllRead","mark_notifications_read");
    bind("[data-notification-read]","mark_notifications_read","notificationRead");
    bind("#clearNotifications","delete_notifications",null,"Delete all notifications for this account?");
    bind("[data-notification-delete]","delete_notifications","notificationDelete","Remove this notification?");
    mounted.querySelectorAll("[data-notification-id]").forEach(card=>{
      const target=card.querySelector("[data-notification-report],[data-notification-read]");
      if(!target)return;
      card.classList.add("notice-open");
      card.addEventListener("click",event=>{
        if(!event.target.closest("button,a")&&!window.getSelection()?.toString())target.click();
      });
    });
    byId("moreNotices")?.addEventListener("click",event=>act(event.currentTarget,()=>renderNotifications(page+1,rows)));
    mounted.querySelectorAll("[data-notification-report]").forEach(button=>button.addEventListener("click",()=>{
      if(!valid())return;
      state.pendingReportId=button.dataset.notificationReport;
      navigate("reports");
    }));
  }

  function beginMfa(result,scope=state.authScope){
    state.authScope=scope;mfaChallenge=String(result.challengeToken||"");showAuthStep("mfaPanel");
    const enrolling=result.mode==="enroll";
    byId("mfaTitle").textContent=enrolling?"Set up two-step verification":"Two-step verification";
    byId("mfaHelp").textContent=enrolling?"Your administrator account requires MFA. Add the setup key to your authenticator app, then enter the current six-digit code.":"Enter the current six-digit code from your authenticator app, or a saved recovery code.";
    byId("mfaSetup").classList.toggle("hidden",!enrolling);byId("mfaSecret").textContent=enrolling?String(result.setup?.secret||""):"";
    byId("mfaCode").value="";byId("mfaCode").focus();
  }

  byId("loginForm")?.addEventListener("submit",async event=>{
    event.preventDefault();message("");const fd=new FormData(event.currentTarget),button=event.currentTarget.querySelector('button[type="submit"]');
    if(turnstileSiteKey&&!currentLoginTurnstileToken()){
      if(turnstileWidgetId==null)renderTurnstile();
      showWindowsTurnstileRecovery();
      message("Cloudflare has not provided a usable verification token. If the widget says Success, select Refresh security check or use the secure browser sign-in link.","error");
      return;
    }
    const tenantCode=String(fd.get("tenantCode")||byId("tenantCodeFallback")?.value||"").trim().toUpperCase();
    button.disabled=true;
    try{
      if(!String(fd.get("email")).includes("@")&&(platformMode||state.loginSchool?.institution_type==="basic_jhs")){
        message("Enter your email address to sign in.","error");byId("email")?.focus();return;
      }
      if(!String(fd.get("email")).includes("@")&&!tenantCode){
        byId("tenantCodeField").classList.remove("hidden");byId("tenantCodeFallback").focus();
        message("Enter your school code to sign in with an SHS admission number.","error");return;
      }
      const result=await api().login(fd.get("email"),fd.get("password"),tenantCode,turnstileToken);
      const scope=result?.authScope==="platform"?"platform":"tenant";
      turnstileToken="";turnstileCallbackAt=0;hideWindowsTurnstileRecovery();state.authScope=scope;
      if(result?.mfaRequired){beginMfa(result,scope);return;}
      if(scope==="platform"){location.replace("./platform-saas-admin.html");return;}
      await enter(result);
    }
    catch(error){if(!platformMode&&error?.code==="tenant_selection_required"){byId("tenantCodeField")?.classList.remove("hidden");byId("tenantCodeFallback")?.focus();}message(friendly(error),"error");resetTurnstile();}
    finally{button.disabled=false;}
  });
  // MFA completion returns an authenticated session but not the entitlement
  // decision. /api/session adds the licence restriction before workspace entry.
  // Without this step, the initial recovery-code acknowledgement attempted the
  // forbidden /api/bootstrap route for a not-yet-activated school.
  async function enterFromVerifiedMfa(){
    const session=await api().session();
    if(session?.authenticated!==true||Number(session?.session?.assuranceLevel)<2){
      throw new Error("The secure MFA session could not be restored. Enable cookies for this staging site and sign in again.");
    }
    await enter(session);
  }
  byId("mfaForm")?.addEventListener("submit",async event=>{
    event.preventDefault();message("");const button=event.currentTarget.querySelector('button[type="submit"]'),code=String(byId("mfaCode").value||"").trim();button.disabled=true;
    try{
      const scope=state.authScope;
      const result=scope==="platform"?await api().platformCompleteMfa(mfaChallenge,code):await api().completeMfa(mfaChallenge,code);
      mfaChallenge="";
      if(Array.isArray(result.recoveryCodes)&&result.recoveryCodes.length){
        pendingSession=result;
        pendingScope=scope;
        byId("recoveryCodes").textContent=result.recoveryCodes.join("\n");
        showAuthStep("recoveryPanel");
      }
      else if(scope==="platform")location.replace("./platform-saas-admin.html");
      else await enterFromVerifiedMfa();
    }
    catch(error){message(friendly(error),"error");byId("mfaCode").select();}
    finally{button.disabled=false;}
  });
  byId("mfaBack")?.addEventListener("click",()=>{mfaChallenge="";state.authScope=platformMode?"platform":"tenant";showAuthStep("loginForm");resetTurnstile();renderTurnstile();message("");});
  byId("recoveryContinue")?.addEventListener("click",async()=>{
    const button=byId("recoveryContinue");
    if(button.disabled)return;
    if(!pendingSession){
      message("Recovery-code confirmation has expired. Refresh the page to restore your secure session. One-time codes cannot be shown again.","error");
      return;
    }
    const scope=pendingScope;
    button.disabled=true;
    button.textContent="Opening school workspace…";
    message("");
    try{
      if(scope==="platform"){
        location.replace("./platform-saas-admin.html");
        return;
      }
      await enterFromVerifiedMfa();
      // Keep codes on-screen if session restoration or navigation fails.
      // Clear only after confirmed entry into the protected workspace.
      pendingSession=null;
      pendingScope=platformMode?"platform":"tenant";
      byId("recoveryCodes").textContent="";
    }catch(error){
      message(friendly(error),"error");
    }finally{
      button.disabled=false;
      button.textContent="I saved these codes";
    }
  });
  byId("nativeTurnstileRetry")?.addEventListener("click",()=>rebuildLoginTurnstile());
  byId("nativeTurnstileOpenBrowser")?.addEventListener("click",async()=>{
    showWindowsTurnstileRecovery();
    const note=byId("nativeTurnstileCopyNotice");
    if(window.__EDUSENTIA_WINDOWS_DESKTOP__!==true){
      if(note)note.textContent="Copy the official link below and open it in your browser.";
      return;
    }
    const invoke=typeof window.__TAURI__?.core?.invoke==="function"
      ?window.__TAURI__.core.invoke
      :typeof window.__TAURI_INTERNALS__?.invoke==="function"
        ?window.__TAURI_INTERNALS__.invoke:null;
    if(!invoke){
      if(note)note.textContent="Install the updated Windows EXE to open your secure browser automatically, or copy the address below.";
      return;
    }
    try{
      // Fixed native command with zero arguments, never forwards credentials,
      // a CAPTCHA token, or the current page's session.
      await invoke("open_secure_browser_workspace");
      if(note)note.textContent="Official Edusentia opened in your browser. Sign in there normally; this does not sign the Windows EXE in.";
    }catch{
      if(note)note.textContent="Windows could not open your browser. Copy the official address below into Edge or Chrome.";
    }
  });
  byId("nativeTurnstileCopy")?.addEventListener("click",async()=>{
    showWindowsTurnstileRecovery();
    const value=String(byId("nativeTurnstileBrowserUrl")?.value||"");
    const notice=byId("nativeTurnstileCopyNotice");
    try{
      if(!value||!window.navigator?.clipboard?.writeText)throw Error("clipboard unavailable");
      await window.navigator.clipboard.writeText(value);
      if(notice)notice.textContent="Secure sign-in address copied. Paste it into Chrome or Edge.";
    }catch{
      const input=byId("nativeTurnstileBrowserUrl");
      input?.focus();input?.select();
      if(notice)notice.textContent="Copy the selected address and paste it into Chrome or Edge.";
    }
  });
  byId("togglePassword")?.addEventListener("click",()=>{const input=byId("password"),showing=input?.type==="text";if(input)input.type=showing?"password":"text";byId("togglePassword").setAttribute("aria-label",showing?"Show password":"Hide password");});
  byId("tenantCodeFallback")?.addEventListener("input",event=>{byId("tenantCode").value=String(event.currentTarget.value||"").trim().toUpperCase();});
  byId("registerSchoolButton")?.addEventListener("click",()=>{const dialog=byId("registrationDialog"),form=byId("registrationForm"),msg=byId("registrationMessage");resetRegistrationSuccess();form?.reset();registrationToken="";if(msg){msg.textContent="";msg.dataset.kind="";}byId("registrationRecoveryLink")?.classList.add("hidden");if(typeof dialog.showModal==="function")dialog.showModal();else dialog.setAttribute("open","");setTimeout(()=>{if(window.turnstile&&registrationWidgetId!=null){try{window.turnstile.reset(registrationWidgetId);}catch{}}renderRegistrationTurnstile();},0);});
  const closeRegistration=()=>{const dialog=byId("registrationDialog");if(dialog?.open)dialog.close();resetRegistrationSuccess();};
  byId("registrationClose")?.addEventListener("click",closeRegistration);byId("registrationCancel")?.addEventListener("click",closeRegistration);byId("registrationSuccessClose")?.addEventListener("click",closeRegistration);byId("registrationDialog")?.addEventListener("click",event=>{if(event.target===event.currentTarget)closeRegistration();});
  byId("registrationForm")?.addEventListener("submit",async event=>{
    event.preventDefault();
    const form=event.currentTarget,button=form.querySelector('button[type="submit"]'),msg=byId("registrationMessage");
    if(button.disabled)return;
    msg.textContent="";msg.dataset.kind="";byId("registrationRecoveryLink")?.classList.add("hidden");
    if(turnstileSiteKey&&!registrationToken){msg.textContent="Complete the human verification before submitting your registration.";msg.dataset.kind="error";renderRegistrationTurnstile();return;}
    button.disabled=true;
    try{
      const fd=new FormData(form),payload={
        schoolName:fd.get("schoolName"),
        institutionType:fd.get("institutionType"),ownership:fd.get("ownership"),
        contactName:fd.get("contactName"),
        contactEmail:fd.get("contactEmail"),
        contactPhone:fd.get("contactPhone"),
        country:fd.get("country"),
        turnstileToken:registrationToken
      };
      const result=await api().registerSchool(payload);
      if(result?.ok!==true||!result.registration?.id)throw new TypeError("Unconfirmed registration");
      form.reset();
      registrationToken="";
      if(window.turnstile&&registrationWidgetId!=null){try{window.turnstile.reset(registrationWidgetId);}catch{}}
      showRegistrationSuccess(payload,result);
      return result;
    }catch(error){
      const recoverable=["applicant_email_unavailable","registration_already_open"].includes(String(error?.code||""))||
        error instanceof TypeError;
      msg.textContent=recoverable
        ?"Registration may already be recorded. Check your inbox and use Application Status to resend a verification email. Do not submit a duplicate registration."
        :friendly(error);
      msg.dataset.kind="error";byId("registrationRecoveryLink")?.classList.toggle("hidden",!recoverable);registrationToken="";
      if(window.turnstile&&registrationWidgetId!=null){try{window.turnstile.reset(registrationWidgetId);}catch{}}
    }finally{button.disabled=false;}
  });
  let schoolResetEmailAvailable=false;
  function refreshSchoolRecoveryControls(){const password=byId("accessRecoveryForm")?.elements.recoveryType?.value==="password",emailMode=password&&schoolResetEmailAvailable;const info=byId("accessRecoveryTypeHelp");if(info)info.textContent=emailMode?"Edusentia will email the registered school administrator a single-use password reset link valid for 30 minutes.":password?"Submit a protected password recovery request for Platform Administrator review.":"MFA and combined password/MFA recovery require protected Platform Super Administrator review.";const submit=byId("accessRecoverySubmit");if(submit)submit.textContent=emailMode?"Request password reset email":"Submit recovery request";}
  byId("accessRecoveryForm")?.elements.recoveryType?.addEventListener("change",refreshSchoolRecoveryControls);
  byId("forgotPasswordButton")?.addEventListener("click",()=>{const dialog=byId("accessRecoveryDialog"),form=byId("accessRecoveryForm"),email=String(byId("email")?.value||"").trim(),tenantCode=String(byId("tenantCode")?.value||"").trim();if(form){form.elements.identifier.value=tenantCode||email||"";form.elements.contactEmail.value=email||"";}byId("accessRecoveryMessage").textContent="";schoolResetEmailAvailable=false;refreshSchoolRecoveryControls();void api().passwordResetCapability().then(r=>{schoolResetEmailAvailable=r?.passwordResetEmailEnabled===true;refreshSchoolRecoveryControls();}).catch(()=>{schoolResetEmailAvailable=false;refreshSchoolRecoveryControls();});if(typeof dialog.showModal==="function")dialog.showModal();else dialog.setAttribute("open","");setTimeout(renderRecoveryTurnstile,0);});
  const closeRecovery=()=>{const dialog=byId("accessRecoveryDialog");if(dialog?.open)dialog.close();};
  byId("accessRecoveryClose")?.addEventListener("click",closeRecovery);byId("accessRecoveryCancel")?.addEventListener("click",closeRecovery);byId("accessRecoveryDialog")?.addEventListener("click",event=>{if(event.target===event.currentTarget)closeRecovery();});
  byId("accessRecoveryForm")?.addEventListener("submit",async event=>{event.preventDefault();const form=event.currentTarget,button=form.querySelector('button[type="submit"]'),msg=byId("accessRecoveryMessage");msg.textContent="";msg.dataset.kind="";if(turnstileSiteKey&&!recoveryTurnstileToken){msg.textContent="Complete the human verification before submitting the recovery request.";msg.dataset.kind="error";renderRecoveryTurnstile();return;}button.disabled=true;try{const fd=new FormData(form),result=await api().requestAccessRecovery({identifier:fd.get("identifier"),contactEmail:fd.get("contactEmail"),recoveryType:fd.get("recoveryType"),turnstileToken:recoveryTurnstileToken});msg.textContent=result?.message||"Recovery request submitted for protected review.";msg.dataset.kind="success";recoveryTurnstileToken="";if(window.turnstile&&recoveryWidgetId!=null){try{window.turnstile.reset(recoveryWidgetId);}catch{}}}catch(error){msg.textContent=friendly(error);msg.dataset.kind="error";recoveryTurnstileToken="";if(window.turnstile&&recoveryWidgetId!=null){try{window.turnstile.reset(recoveryWidgetId);}catch{}}}finally{button.disabled=false;}});
  byId("logoutButton")?.addEventListener("click",async()=>{
    const target=tenantLoginUrl();
    try{await api().logout();}
    finally{location.replace(target);}
  });
  observeSchoolMobileNav();
  byId("menuButton")?.addEventListener("click",()=>setSchoolMobileNav(!byId("sidebar")?.classList.contains("open")));
  document.addEventListener("keydown",event=>{
    if(event.key!=="Escape"||!byId("sidebar")?.classList.contains("open"))return;
    dismissSchoolDrawer();
  });
  window.addEventListener("resize",()=>{
    if(window.innerWidth>820)setSchoolMobileNav(false);
  },{passive:true});
  byId("refreshButton")?.addEventListener("click",()=>navigate(state.view));
  byId("notificationButton")?.addEventListener("click",()=>navigate("notifications"));
  byId("modalClose")?.addEventListener("click",()=>byId("modal")?.close());
  byId("modal")?.addEventListener("click",event=>{if(event.target===event.currentTarget)event.currentTarget.close();});
  window.addEventListener("online",()=>setSync("online","Connected"));
  window.addEventListener("offline",()=>setSync("offline","Offline"));

  if("serviceWorker" in navigator){
    let swReloading=false;
    const refreshServiceWorker=async()=>{
      try{
        const registration=await navigator.serviceWorker.register("./service-worker.js",{updateViaCache:"none"});
        await registration.update();
        return registration;
      }catch{return null;}
    };
    navigator.serviceWorker.addEventListener("controllerchange",()=>{
      if(swReloading)return;
      swReloading=true;
      window.location.reload();
    });
    window.addEventListener("load",()=>{refreshServiceWorker();},{once:true});
    window.addEventListener("online",()=>{refreshServiceWorker();});
    document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")refreshServiceWorker();});
    window.setInterval(()=>{if(!document.hidden&&navigator.onLine)refreshServiceWorker();},60000);
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",boot,{once:true});else boot();
})();
