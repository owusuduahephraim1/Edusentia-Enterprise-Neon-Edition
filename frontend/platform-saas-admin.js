(() => {
"use strict";
const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const api=()=>window.EdusentiaApi;
const packageApi=()=>window.EdusentiaPlatformApi;
const cfg=window.EDS_MASTER_CONFIG||{};
const state={view:"overview",model:null,session:null,tableFilters:Object.create(null),mfaChallenge:"",pendingSession:null,turnstileToken:"",turnstileId:null,loading:false,capacitySyncing:false,packageModel:{templates:[],artifacts:[],reconciliation:[],signing_keys:[],signing_configured:false,signing_bootstrap_available:false}};
function setMobileDrawer(open=false){
  const drawer=$("#paPlatformSidebar")||$(".pa-sidebar"),backdrop=$("#paMobileDrawerBackdrop"),button=$("#paMobileMenuButton"),active=Boolean(open);
  if(active){
    drawer?.classList.add("pa-drawer-open");
    backdrop?.classList.add("open");
    document.body.classList.add("pa-mobile-drawer-open");
  }else{
    drawer?.classList.remove("pa-drawer-open");
    backdrop?.classList.remove("open");
    document.body.classList.remove("pa-mobile-drawer-open");
  }
  backdrop?.setAttribute("aria-hidden",active?"false":"true");
  button?.setAttribute("aria-expanded",active?"true":"false");
  button?.setAttribute("aria-label",active?"Close platform navigation":"Open platform navigation");
}
function toggleMobileDrawer(){setMobileDrawer(!($("#paPlatformSidebar")||$(".pa-sidebar"))?.classList.contains("pa-drawer-open"));}

const titles={
  overview:["Platform Overview","At a glance across all schools"],
  registrations:["School Registrations","Review and approve new school onboarding"],
  tenants:["Tenants","School accounts, access and capacity"],
  capacity:["Student Capacity","Student places and usage by school"],
  licensing:["Licensing","Academic-period licence authorization and activation"],
  notifications:["Email Notifications","Delivery status for school emails"],
  provisioning:["Provisioning","New school setup and verification"],
  plans:["Plans","Subscription plans for schools"],
  packages:["Package Distribution","Signed Neon tenant packages and Cloudflare R2 lifecycle"],
  security:["Security Centre","Administrator assurance, recovery requests and school access"],
  health:["Platform Health","Release gate, tenant health and operational audit"]
};
let paStatusFade=null,paStatusClear=null;
function status(message="",kind=""){
  const n=$("#paStatus");if(!n)return;
  clearTimeout(paStatusFade);clearTimeout(paStatusClear);
  n.className=`pa-status ${kind}`.trim();
  n.textContent=message;
  n.classList.toggle("hidden",!message);
  if(message&&kind==="success"){
    paStatusFade=setTimeout(()=>{
      n.classList.add("is-leaving");
      paStatusClear=setTimeout(()=>{
        if(n.textContent!==message)return;
        n.textContent="";
        n.classList.add("hidden");
        n.classList.remove("is-leaving");
      },420);
    },4100);
  }
}
function authMessage(message=""){const n=$("#paMessage");if(n)n.textContent=message;}
function mfaMessage(message=""){const n=$("#paMfaMessage");if(n)n.textContent=message;}
function fmt(v){if(!v)return "—";const d=new Date(v);return Number.isNaN(d.getTime())?String(v):d.toLocaleString("en-GH",{year:"numeric",month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"});}
function dateValue(v){const d=v?new Date(v):new Date();if(Number.isNaN(d.getTime()))return"";return d.toISOString().slice(0,10);}
function plusDays(v,n){const d=v instanceof Date?new Date(v):new Date(v||Date.now());d.setUTCDate(d.getUTCDate()+n);return d;}
function badge(v){const x=String(v||"unknown");return `<span class="pa-badge ${esc(x)}">${esc(x.replaceAll("_"," "))}</span>`;}
function schoolLabel(t){
  const code=t?.tenant_code;
  return t?.public_school_code||(code&&state.model?.tenants?.find(x=>x.tenant_code===code)?.public_school_code)||code||"";
}
function publicSchoolIdentity(tenant){
  const publicCode=String(tenant?.public_school_code||"");
  return '<strong class="pa-public-school-code">'+esc(publicCode||schoolLabel(tenant))+'</strong>';
}
function money(v,c="USD"){if(v==null||v==="")return"Custom";try{return new Intl.NumberFormat("en",{style:"currency",currency:c,maximumFractionDigits:0}).format(Number(v));}catch{return String(v);}}
function showAuth(mode="login"){
  state.session=null;setMobileDrawer(false);
  $("#paConsole")?.classList.add("hidden");
  $("#paAuthView")?.classList.remove("hidden");
  $("#paAuthView")?.setAttribute("aria-hidden","false");
  $("#paLogin")?.classList.toggle("hidden",mode!=="login");
  $("#paMfa")?.classList.toggle("hidden",mode!=="mfa");
  $("#paRecoveryCodes")?.classList.toggle("hidden",mode!=="recovery");
  if(mode==="login"){requestAnimationFrame(()=>{renderTurnstile();$("#paEmail")?.focus();});}
}
function showConsole(session){
  state.session=session;setMobileDrawer(false);$("#paAuthView")?.classList.add("hidden");$("#paAuthView")?.setAttribute("aria-hidden","true");$("#paConsole")?.classList.remove("hidden");
  $("#paAdminIdentity").textContent=session?.user?.displayName||session?.user?.email||"Platform Administrator";
}
function renderTurnstile(){
  const key=String(cfg.turnstileSiteKey||"").trim();
  if(!key||!window.turnstile||state.turnstileId!=null||!$("#paTurnstile"))return;
  state.turnstileId=window.turnstile.render("#paTurnstile",{sitekey:key,action:"platform_login",theme:"auto",size:"flexible",
    callback:t=>{state.turnstileToken=String(t||"");authMessage("");},
    "expired-callback":()=>{state.turnstileToken="";authMessage("Verification expired. Please verify again.");},
    "error-callback":()=>{state.turnstileToken="";authMessage("Human verification could not be completed. Please retry.");}
  });
}
function resetTurnstile(){state.turnstileToken="";if(window.turnstile&&state.turnstileId!=null){try{window.turnstile.reset(state.turnstileId);}catch{}}}
window.onPlatformTurnstileLoad=renderTurnstile;
function renderQr(root,text){if(!root)return;root.innerHTML="";if(!text||!window.QRCode){root.classList.add("hidden");return;}new window.QRCode(root,{text,width:196,height:196,correctLevel:window.QRCode.CorrectLevel.M});root.classList.remove("hidden");}
function beginMfa(result){
  state.mfaChallenge=String(result.challengeToken||"");showAuth("mfa");mfaMessage("");
  const setup=result.mode==="enroll"?result.setup:null,box=$("#paMfaSetup");
  if(setup?.secret){box.innerHTML=`<strong>Set up your authenticator</strong><span>Scan the QR code or enter this manual key in a TOTP authenticator.</span><code style="display:block;margin-top:8px;word-break:break-all">${esc(setup.secret)}</code>`;box.classList.remove("hidden");renderQr($("#paMfaQr"),setup.otpauthUri);}
  else{box.classList.add("hidden");renderQr($("#paMfaQr"),"");}
  $("#paMfaCode").value="";$("#paMfaCode").focus();
}
async function enter(session){showConsole(session);setView(state.view);await load(true);if(state.view==="capacity")await reconcileCapacitySnapshots();}
async function boot(){
  try{
    const savedView=String(sessionStorage.getItem("edusentia.platform.view.v1")||"");
    if(titles[savedView])state.view=savedView;
  }catch{}
  try{const session=await api().platformSession();if(session?.authenticated){await enter(session);return;}showAuth();}
  catch(e){showAuth();}
}
function platformWorkspaceLoading(view=state.view){
  const [title,subtitle]=titles[view]||titles.overview;
  // Match the complete school workspace layout: header, accessible spinner,
  // three shimmer cards, and a table preview. Never simulate a progress value.
  const card=()=>'<div class="eds-loading-skeleton-card">'+
    '<span class="eds-loading-skeleton-line"></span>'.repeat(4)+'</div>';
  const rows=Array.from({length:4},()=>'<div class="eds-loading-record">'+
    '<span></span><span></span><span></span></div>').join("");
  return '<section class="pa-workspace-loading eds-loading eds-loading--page" role="status" aria-live="polite" aria-label="Loading '+esc(title)+'">'+

    '<div class="eds-loading-heading"><span class="spinner small" aria-hidden="true"></span>'+
      '<span>Loading '+esc(title)+'</span></div>'+
    '<p class="eds-loading-description">Preparing the information for this workspace.</p>'+
    '<div class="pa-workspace-loading-grid eds-loading-skeleton" aria-hidden="true">'+card()+card()+card()+'</div>'+
    '<div class="eds-loading-records" aria-hidden="true">'+
      '<div class="eds-loading-records-toolbar"><span></span><span></span></div>'+
      rows+'</div></section>';
}
async function load(force=false){
  if(state.loading&&!force)return;state.loading=true;$("#paConnection").textContent="Refreshing…";
  if(force&&state.view==='packages'&&state.model)void loadPackages().catch(()=>status('Could not refresh packages.','error'));
  if($("#paContent"))$("#paContent").innerHTML=platformWorkspaceLoading();
  try{state.model=await api().platformOverview();$("#paConnection").textContent="Connected";render();}
  catch(e){$("#paConnection").textContent="Disconnected";status(e?.message||"Could not load Platform Administration.","error");}
  finally{state.loading=false;}
}
async function reconcileCapacitySnapshots(){
  if(state.capacitySyncing||!state.model)return;
  const tenants=(state.model.tenants||[]).filter(t=>t.database_state==="isolated_ready"&&t.tenant_id);
  if(!tenants.length)return;
  state.capacitySyncing=true;
  try{
    const results=await Promise.allSettled(tenants.map(t=>api().refreshTenantCapacity(t.tenant_id)));
    state.model=await api().platformOverview();
    if(state.view==="capacity")render();
    const failed=results.filter(r=>r.status==="rejected").length;
    if(failed)status(`${failed} tenant capacity snapshot${failed===1?"":"s"} could not be refreshed.`,"error");
  }finally{state.capacitySyncing=false;}
}
function setView(view){
  if(!titles[view])view="overview";
  state.view=view;
  try{sessionStorage.setItem("edusentia.platform.view.v1",view);}catch{}
  setMobileDrawer(false);
  document.querySelectorAll(".pa-nav [data-view]").forEach(b=>b.classList.toggle("active",b.dataset.view===view));
  const [title,subtitle]=titles[view];$("#paPageTitle").textContent=title;$("#paPageSubtitle").textContent=subtitle;
  // Every platform navigation section uses the shared skeleton, including cached views.
  // A requestAnimationFrame hands rendering back immediately; no artificial delay.
  if($("#paContent"))$("#paContent").innerHTML=platformWorkspaceLoading(view);
  if(state.model)requestAnimationFrame(()=>requestAnimationFrame(()=>{if(state.view===view)render();}));
  if(view==="packages")loadPackages().catch(e=>status(e?.message||"Package service could not be loaded.","error"));
  if(view==="capacity"&&state.model)reconcileCapacitySnapshots().catch(e=>status(e?.message||"Capacity usage could not be refreshed.","error"));
  requestAnimationFrame(()=>{
    const content=$("#paContent");
    try{content?.focus({preventScroll:true});}catch{content?.focus();}
    window.scrollTo({top:0,left:0,behavior:"auto"});
  });
}
function pageHead(title,subtitle,actions="",variant=""){
  const extra=variant==="licensing"?" pa-licensing-head":"";
  return `<div class="pa-page-head${extra}"><div><h3>${esc(title)}</h3><p>${esc(subtitle)}</p></div><div class="pa-actions">${actions}</div></div>`;
}
function empty(text){return `<div class="pa-empty">${esc(text)}</div>`;}
let paTableFilterSerial=0;
// Non-destructive client-side search for sizeable Super Admin record tables.
// Filters rows already returned under the current authenticated/authorized
// scope; does not issue additional queries or alter action button handlers.
function table(headers,rows){
  const id="paTableSearch"+(++paTableFilterSerial),total=rows.length,searchable=total>=4;
  const key=state.view+"|"+headers.join("|"),remembered=String(state.tableFilters[key]||"");
  const controls=searchable?`<div class="pa-table-tools"><label class="pa-table-search-label" for="${id}"><span>Find a record</span><input id="${id}" type="search" data-pa-table-query maxlength="120" value="${esc(remembered)}" placeholder="Search visible records" autocomplete="off" aria-label="Search current table records"></label><span class="pa-table-count" data-pa-table-count role="status" aria-live="polite">Showing ${total} of ${total} records</span></div>`:"";
  return `<section class="pa-table-shell" data-pa-table-shell data-pa-table-key="${esc(key)}">${controls}<div class="pa-table-wrap" role="region" tabindex="0" aria-label="Scroll to inspect records"><table class="pa-table"><thead><tr>${headers.map(h=>`<th scope="col">${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div><p class="pa-table-scroll-hint">Swipe or scroll horizontally to view additional columns and actions.</p>${searchable?'<p class="pa-table-no-matches" data-pa-table-no-matches hidden>No matching records. Clear the search to view all records.</p>':""}</section>`;
}
function filterPlatformTable(event){
  renderPlatformPage(event.target,0);
}
function renderPlatformPage(target,page){
  const input=target?.closest?.("input[data-pa-table-query]");
  if(!input)return;
  const shell=input.closest("[data-pa-table-shell]");
  if(!shell)return;
  const all=Array.from(shell.querySelectorAll(".pa-table tbody > tr"));
  const key=shell.dataset.paTableKey;
  if(key)state.tableFilters[key]=input.value.slice(0,120);
  const query=input.value.trim().toLocaleLowerCase();
  const size=6;
  const matches=all.filter(row=>!query||String(row.textContent||"").toLocaleLowerCase().includes(query));
  const count=matches.length;
  page=Math.max(0,Math.min(page,Math.ceil(count/size)-1));
  const start=page*size,shown=new Set(matches.slice(start,start+size));
  for(const row of all)row.hidden=!shown.has(row);
  let pager=shell.querySelector("[data-pa-pages]");
  if(!pager&&count>size){
    pager=document.createElement("div");
    pager.dataset.paPages="";
    pager.className="pa-actions";
    for(const step of [-1,1]){
      const button=document.createElement("button");
      button.type="button";button.className="pa-btn secondary small";
      button.textContent=step<0?"Previous":"Next";
      button.onclick=()=>{
        renderPlatformPage(input,Number(pager.dataset.paPages)+step);
        shell.scrollIntoView({block:"nearest"});
      };
      pager.append(button);
    }
    shell.append(pager);
  }
  if(pager){
    pager.dataset.paPages=String(page);
    pager.hidden=count<=size;
    pager.firstElementChild.disabled=page===0;
    pager.lastElementChild.disabled=start+size>=count;
  }
  const label=shell.querySelector("[data-pa-table-count]");
  if(label)label.textContent=count>size?`Showing ${start+1}–${start+shown.size} of ${count} records`:`Showing ${count} of ${all.length} records`;
  const empty=shell.querySelector("[data-pa-table-no-matches]");
  if(empty)empty.hidden=count!==0;
}
// Preserve filters through background control-plane refreshes without persisting
// administrator queries to session storage, logs or server-side APIs.
function restorePlatformTableFilters(){
  $("#paContent")?.querySelectorAll("input[data-pa-table-query]").forEach(input=>{
    const key=input.closest("[data-pa-table-shell]")?.dataset.paTableKey;
    const remembered=key?state.tableFilters[key]:"";
    input.value=remembered||"";
    filterPlatformTable({target:input});
  });
}
function tenantById(id){return state.model?.tenants?.find(t=>String(t.tenant_id)===String(id));}
function registrationById(id){return state.model?.registrations?.find(r=>String(r.id)===String(id));}
function planByCode(code){return state.model?.plans?.find(p=>String(p.code)===String(code));}
function openModal(title,html){$("#paModalTitle").textContent=title;$("#paModalBody").innerHTML=html;const d=$("#paModal");if(!d.open)d.showModal();}
function closeModal(){const d=$("#paModal");if(d?.open)d.close();if($("#paModalBody"))$("#paModalBody").innerHTML="";}
async function copy(value){try{await navigator.clipboard.writeText(String(value||""));status("Copied to clipboard.","success");}catch{status("Clipboard access was unavailable. Select the value and copy it manually.","error");}}
function render(){
  const m=state.model;if(!m||!$("#paContent"))return;
  if(workspace)return workspace.render(m);
  if(state.view==="overview")renderOverview(m);
  if(state.view==="registrations")renderRegistrations(m);
  if(state.view==="tenants")renderTenants(m);
  if(state.view==="capacity")renderCapacity(m);
  if(state.view==="licensing")renderLicensing(m);
  if(state.view==="notifications")void renderEmailNotifications();
  if(state.view==="provisioning")renderProvisioning(m);
  if(state.view==="plans")renderPlans(m);
  if(state.view==="packages")renderPackages(m);
  if(state.view==="health")renderHealth(m);
  restorePlatformTableFilters();
}
async function digestFile(file){const d=new Uint8Array(await crypto.subtle.digest("SHA-256",await file.arrayBuffer()));return Array.from(d,b=>b.toString(16).padStart(2,"0")).join("");}
async function downloadPlatformPackage(id){
  const session=state.session;
  if(!session)return;
  const native=window.EdusentiaNativeDownloads;
  let destination;
  if(native?.supported && native.windowsPickerAvailable && native.prepareSave){
    // WebView2 requires user activation. Request the short-lived link only after selection.
    const artifact=state.packageModel?.artifacts?.find(a=>a.id===id && a.status==="ready");
    const suggested=artifact?.filename||"Edusentia-Neon-Package.zip";
    destination=native.prepareSave(suggested,"application/zip");
    if(destination.waitForPicker && !await destination.waitForPicker()){
      if(session===state.session)status("Package save cancelled.");
      return;
    }
    if(session!==state.session)return;
  }
  const result=await packageApi().packageAction("download",{artifact_id:id});
  if(session!==state.session)return;
  let url;
  try{url=new URL(result.url);}
  catch{throw new Error("Unexpected package download link.");}
  const base=new URL(cfg.apiBaseUrl||location.origin);
  if(result.artifact_id!==id||url.protocol!=="https:"||url.origin!==base.origin||
     url.pathname!=="/api/platform/package-transfer"||url.username||url.password||url.hash||
     !url.searchParams.get("token")||[...url.searchParams].length!==1)
    throw new Error("Unexpected package download link.");
  const filename=result.filename||"Edusentia-Neon-Package.zip";
  if(!native?.supported){
    const a=document.createElement("a");
    a.href=url.href;a.download=filename;a.rel="noopener noreferrer";
    document.body.appendChild(a);a.click();a.remove();return;
  }
  if(!/^[a-f0-9]{64}$/i.test(result.sha256))throw new Error("Missing package checksum.");
  let response;
  try{
    response=await fetch(url.href,{credentials:"omit",cache:"no-store",redirect:"error",referrerPolicy:"no-referrer"});
  }catch{
    throw new Error("Package download failed. Request a new link.");
  }
  const limit=48*1024*1024;
  if(session!==state.session||!response.ok||!response.body||
     response.headers.get("content-type")?.split(";")[0]!=="application/zip"||
     Number(response.headers.get("content-length"))>limit){
    try{await response.body?.cancel();}catch{}
    if(session!==state.session)return;
    throw new Error("Package download failed. Request a new link.");
  }
  const reader=response.body.getReader(),chunks=[];
  let size=0;
  try{
    for(;;){
      let chunk;
      try{chunk=await reader.read();}
      catch{throw new Error("Package transfer interrupted. Request a new link.");}
      if(session!==state.session){await reader.cancel().catch(()=>{});return;}
      const {done,value}=chunk;
      if(done)break;
      size+=value.byteLength;
      if(size>limit){await reader.cancel().catch(()=>{});throw new Error("Package exceeds 48 MiB.");}
      chunks.push(value);
    }
  }finally{reader.releaseLock();}
  const blob=new Blob(chunks,{type:"application/zip"});
  if(!blob.size||blob.size>limit||await digestFile(blob)!==result.sha256.toLowerCase())
    throw new Error("Package integrity check failed. No file was saved.");
  if(session!==state.session)return;
  const saved=destination ? await destination.saveBlob(blob) : await native.saveBlob(filename,blob);
  if(session!==state.session)return;
  if(saved?.cancelled){status("Package save cancelled.");return;}
  if(!saved?.saved)throw new Error("Could not save the package.");
  status("Verified package saved.","success");
}
function packageActionButton(label,action,id="",kind="secondary"){return `<button class="pa-btn ${kind} small" type="button" data-action="${esc(action)}"${id?` data-id="${esc(id)}"`:""}>${esc(label)}</button>`;}
function packageMetric(label,value,icon,kind=""){return `<article class="pa-stat ${kind}"><div class="pa-stat-icon">${icon}</div><div><span>${esc(label)}</span><strong>${esc(value)}</strong></div></article>`;}
function renderPackages(m){
  if(workspace)return workspace.render(m);
  const p=state.packageModel||{},active=(p.templates||[]).find(x=>x.active),open=(p.reconciliation||[]).filter(x=>x.status!=="resolved");
  const tenants=(m.tenants||[]).map(t=>`<tr><td><code>${esc(schoolLabel(t))}</code></td><td>${esc(t.school_name)}</td><td>${esc(t.plan_code||"—")}</td><td>${badge(t.status)}</td><td>${packageActionButton("Generate package","package-generate",t.tenant_id)}</td></tr>`);
  const artifacts=(p.artifacts||[]).map(a=>{const actions=[];if(a.status==="ready"){actions.push(packageActionButton("Download","package-download",a.id));actions.push(packageActionButton("Revoke","package-revoke",a.id,"warning"));}if(a.status==="revoked"){actions.push(packageActionButton("Restore","package-restore",a.id));actions.push(packageActionButton("Delete","package-delete",a.id,"danger"));}return `<tr><td><code>${esc(schoolLabel(a))}</code><br><small>${esc(a.school_name)}</small></td><td>${esc(a.filename)}</td><td>${badge(a.status)}</td><td><code>${esc(String(a.sha256||"").slice(0,16))}…</code></td><td>${esc(a.signing_key_id||"—")}</td><td>${fmt(a.generated_at)}</td><td>${Number(a.download_count||0)}</td><td><div class="pa-actions">${actions.join("")||"—"}</div></td></tr>`;});
  $("#paContent").innerHTML=`${pageHead("Package Distribution","Protected repository templates, signed tenant releases and Cloudflare R2 lifecycle")}
  <section class="pa-stat-grid">
    ${packageMetric("Active template",active?active.package_version:"Not installed","⬢",active?"green":"gold")}
    ${packageMetric("Signing identity",p.signing_configured?"Persisted":"Bootstrap ready",p.signing_configured?"✓":"◇",p.signing_configured?"green":"gold")}
    ${packageMetric("Ready packages",(p.artifacts||[]).filter(a=>a.status==="ready").length,"▣")}
    ${packageMetric("R2 reconciliation",open.length,open.length?"!":"●",open.length?"red":"green")}
  </section>
  <div class="pa-grid two">
    <section class="pa-panel"><header class="pa-panel-head"><h4>Protected Neon package template</h4></header><div class="pa-panel-body">
      ${active?`<div class="pa-info success"><strong>${esc(active.package_version)}</strong><span>SHA-256 ${esc(active.sha256)} · ${esc(active.file_size)} bytes</span></div>`:'<div class="pa-info warning"><strong>No active template</strong><span>Upload a ZIP of the certified Neon repository before generating tenant packages.</span></div>'}
      <label class="pa-field"><span>Repository template ZIP</span><input id="paPackageTemplateFile" type="file" accept=".zip,application/zip"></label>
      <div class="pa-actions">${packageActionButton("Validate & activate","package-template-upload")}${packageActionButton("Reconcile R2","package-maintain","","ghost")}</div>
    </div></section>
    <section class="pa-panel"><header class="pa-panel-head"><h4>Signing continuity</h4></header><div class="pa-panel-body pa-card-list">${(p.signing_keys||[]).map(k=>`<article class="pa-event"><strong>${esc(k.key_id)}</strong><small>${esc(k.public_fingerprint)} · ${k.active?"active":"inactive"}</small></article>`).join("")||'<div class="pa-empty">The signing identity will be created securely on first package generation.</div>'}</div></section>
  </div>
  <section class="pa-panel" style="margin-top:17px"><header class="pa-panel-head"><h4>Generate tenant package</h4></header><div class="pa-panel-body">${tenants.length?table(["Tenant","School","Plan","Status","Action"],tenants):empty("No tenants are available for package generation.")}</div></section>
  <section class="pa-panel" style="margin-top:17px"><header class="pa-panel-head"><h4>Generated packages</h4></header><div class="pa-panel-body">${artifacts.length?table(["Tenant","Artifact","Status","SHA-256","Signing key","Generated","Downloads","Actions"],artifacts):empty("No generated tenant packages yet.")}</div></section>`;
  restorePlatformTableFilters();
}
async function loadPackages(){state.packageModel=await packageApi().packageStatus();if(state.view==="packages")renderPackages(state.model||{tenants:[]});}
function renderOverview(m){
  const gate=m.releaseGate||{},checks=gate.checks||{},pending=(m.registrations||[]).filter(r=>r.status==="pending").slice(0,6),health=(m.tenants||[]).slice(0,8);
  $("#paContent").innerHTML=`${pageHead("Platform Overview","Control-plane status and tenant operations")}
  <section class="pa-stat-grid">
    <article class="pa-stat gold"><div class="pa-stat-icon">✓</div><div><span>Pending registrations</span><strong>${Number(m.summary?.pendingRegistrations||0)}</strong></div></article>
    <article class="pa-stat green"><div class="pa-stat-icon">▦</div><div><span>Active tenants</span><strong>${Number(m.summary?.activeTenants||0)}</strong></div></article>
    <article class="pa-stat"><div class="pa-stat-icon">↻</div><div><span>Provisioning</span><strong>${Number(m.summary?.provisioningTenants||0)}</strong></div></article>
    <article class="pa-stat red"><div class="pa-stat-icon">!</div><div><span>Failed jobs</span><strong>${Number(m.summary?.failedJobs||0)}</strong></div></article>
  </section>
  <div class="pa-grid two">
    <section class="pa-panel"><header class="pa-panel-head"><h4>Registrations awaiting review</h4><button class="pa-btn secondary small" data-view-jump="registrations">Open registrations</button></header><div class="pa-panel-body">${pending.length?pending.map(r=>`<article class="pa-event"><strong>${esc(r.school_name)}</strong><small>${esc(r.contact_name)} · ${esc(r.contact_email)} · ${fmt(r.created_at)}</small></article>`).join(""):empty("No school registrations are waiting for review.")}</div></section>
    <section class="pa-panel"><header class="pa-panel-head"><h4>Release readiness</h4><button class="pa-btn secondary small" data-action="release-gate">Run gate</button></header><div class="pa-panel-body">
      <div class="pa-info ${gate.ready?"success":"warning"}"><strong>${gate.ready?"Release gate ready":"Release gate requires attention"}</strong><span>Tenant release: ${esc(gate.tenant_release_code||"not registered")} · Active tenants: ${Number(checks.active_tenants||0)} · Drift: ${Number(checks.tenant_release_drift||0)+Number(checks.tenant_schema_drift||0)}</span></div>
    </div></section>
  </div>
  <section class="pa-panel" style="margin-top:17px"><header class="pa-panel-head"><h4>Tenant control status</h4><button class="pa-btn secondary small" data-view-jump="tenants">Open tenants</button></header><div class="pa-panel-body">${health.length?health.map(t=>`<article class="pa-event"><strong>${esc(t.school_name)} · ${esc(t.public_school_code||t.tenant_code)}</strong><small>${esc(t.database_state)} · ${esc(t.plan_code)} · health ${esc(t.last_health_status)} · capacity ${esc(t.student_capacity_status)}</small></article>`).join(""):empty("No tenant schools have been approved yet.")}</div></section>`;
}
function renderRegistrations(m){
  const rows=(m.registrations||[]).map(r=>{
    const pending=r.status==="pending";
    const destructive=["denied","rejected","cancelled"].includes(String(r.status||""));
    const actions=pending
      ?`<button class="pa-btn secondary small" data-action="approve" data-id="${r.id}">Approve</button><button class="pa-btn danger small" data-action="deny" data-id="${r.id}">Deny</button>`
      :destructive
        ?`<button class="pa-btn danger small" data-action="delete-registration" data-id="${r.id}">Delete permanently</button>`
        :"";
    return `<tr><td><strong>${esc(r.school_name)}</strong><br><small>${esc(r.institution_type)}</small></td><td>${esc(r.contact_name)}<br><small>${esc(r.contact_email)}</small></td><td>${badge(r.status)}</td><td>${fmt(r.created_at)}</td><td><div class="pa-actions">${actions}</div></td></tr>`;
  });
  $("#paContent").innerHTML=`${pageHead("School Registrations","Approve only after reviewing the registered school and licence period.")}<section class="pa-panel"><div class="pa-panel-body">${rows.length?table(["School","Primary contact","Status","Submitted","Actions"],rows):empty("No registrations have been submitted.")}</div></section>`;
}
function renderTenants(m){
  const recovery=new Map((m.recoveryRequests||[]).map(r=>[String(r.tenant_id),r]));
  const rows=(m.tenants||[]).map(t=>{
    const req=recovery.get(String(t.tenant_id)),ready=t.database_state==="isolated_ready",next=t.status==="active"?"suspended":"active";
    const licenseLabel=t.requires_paid_activation&&t.license_status==="pending_activation"
      ?'<span class="pa-badge warning">Awaiting paid activation</span>'
      :badge(String(t.license_status||"unknown"));
    return `<tr><td>${publicSchoolIdentity(t)}</td><td><strong>${esc(t.school_name)}</strong><br><small>${esc(t.admin_email)}</small></td><td>${badge(t.status)}</td><td>${esc(t.plan_code)}<br><small>${t.license_expires_at?fmt(t.license_expires_at):"No expiry"}</small><br>${licenseLabel}</td><td>${ready?'<span class="pa-badge ready">isolated ready</span>':badge(t.database_state)}<br><small>${esc(t.database_name||"not created")}</small></td><td><strong>${Number(t.student_active_count||0)} / ${t.student_capacity_limit??"∞"}</strong><br><small>${esc(String(t.student_capacity_status||"unknown").replaceAll("_"," "))}${t.student_capacity_checked_at?` · checked ${fmt(t.student_capacity_checked_at)}`:" · not checked"}</small></td><td><div class="pa-actions">
      ${!ready?`<button class="pa-btn secondary small" data-action="provision" data-id="${t.tenant_id}">Provision</button>`:""}
      ${ready?`<button class="pa-btn secondary small" data-action="setup" data-id="${t.tenant_id}">Admin setup</button><button class="pa-btn ghost small" data-action="health" data-id="${t.tenant_id}">Health</button>`:""}
      ${ready?`<button class="pa-btn ${req?"warning":"ghost"} small" data-action="recovery" data-id="${t.tenant_id}" data-request="${req?.id||""}">${req?"Recovery request":"Reset admin access"}</button>`:""}
      ${["active","suspended"].includes(t.status)?`<button class="pa-btn ghost small" data-action="status" data-id="${t.tenant_id}" data-next="${next}">${next==="active"?"Activate":"Suspend"}</button>`:""}
      ${ready?`<button class="pa-btn danger small" data-action="delete-tenant" data-id="${t.tenant_id}">Delete</button>`:""}
    </div></td></tr>`;
  });
  $("#paContent").innerHTML=`${pageHead("Tenants","Each active school owns an isolated Neon database and tenant-scoped R2 namespace.")}<section class="pa-panel"><div class="pa-panel-body">${rows.length?table(["Code","School","Status","Licence","Database","Capacity","Actions"],rows):empty("No tenants have been approved.")}</div></section>`;
}
function renderCapacity(m){
  const rows=(m.tenants||[]).map(t=>{
    const active=Number(t.student_active_count||0),limit=t.student_capacity_limit==null?"∞":Number(t.student_capacity_limit),total=Number(t.student_total_count||0);
    return `<tr><td><strong>${esc(t.school_name)}</strong><br><code>${esc(schoolLabel(t))}</code></td><td>${esc(t.plan_code)}</td><td><strong>${active} / ${limit}</strong><br><small>${total} total student record${total===1?"":"s"}</small></td><td>${t.student_capacity_base??"Unlimited"}</td><td>${t.student_capacity_limit??"Unlimited"}</td><td>${badge(t.student_capacity_status)}<br><small>${t.student_capacity_checked_at?fmt(t.student_capacity_checked_at):"Not checked yet"}</small></td><td><div class="pa-actions"><button class="pa-btn secondary small" data-action="capacity" data-id="${t.tenant_id}">Set allowance</button><button class="pa-btn ghost small" data-action="refresh-capacity" data-id="${t.tenant_id}">Refresh usage</button></div></td></tr>`;
  });
  $("#paContent").innerHTML=`${pageHead("Student Capacity","Live licensed usage is synchronized after student changes. Example: 2 / 300 means 2 active students out of 300 licensed places.")}<section class="pa-panel"><div class="pa-panel-body">${rows.length?table(["School","Plan","Usage","Plan base","Licensed","State / checked","Actions"],rows):empty("No tenant capacity records are available.")}</div></section>`;
}
function renderLicensing(m){
  const auths=(m.planAuthorizations||[]),tenants=new Map((m.tenants||[]).map(t=>[String(t.tenant_id),t]));
  const tenantRows=(m.tenants||[]).filter(t=>t.database_state==="isolated_ready").map(t=>{const current=planByCode(t.plan_code),canUpgrade=(m.plans||[]).some(p=>p.active!==false&&Number(p.sort_order)>Number(current?.sort_order||0));return `<tr><td><strong>${esc(t.school_name)}</strong><br><code>${esc(schoolLabel(t))}</code></td><td>${esc(t.plan_code)}</td><td>${badge(t.license_status)}</td><td>${esc(t.license_period_label||"—")}</td><td>${fmt(t.license_expires_at)}</td><td><div class="pa-actions">${canUpgrade?`<button class="pa-btn secondary small" data-action="license" data-id="${esc(t.tenant_id)}">Plan upgrade</button>`:""}<span class="muted">Renewal Centre below</span></div></td></tr>`;});
  const authRows=auths.map(a=>{const t=tenants.get(String(a.tenant_id));return `<tr><td><strong>${esc(t?.school_name||"Tenant")}</strong><br><code>${esc(schoolLabel(t))}</code></td><td>${esc(a.authorization_type)}</td><td>${esc(a.from_plan_code)} → ${esc(a.to_plan_code)}</td><td>••••-${esc(a.code_hint||"")}</td><td>${badge(a.status)}</td><td>${fmt(a.expires_at)}</td><td><div class="pa-actions">${a.status==="issued"?`<button class="pa-btn warning small" data-action="revoke-license" data-id="${a.tenant_id}" data-authorization="${a.id}">Revoke</button>`:""}${a.status==="revoked"?`<button class="pa-btn danger small" data-action="delete-license" data-id="${a.tenant_id}" data-authorization="${a.id}">Delete permanently</button>`:""}</div></td></tr>`});
  $("#paContent").innerHTML=`${pageHead("Licensing","Academic-term and academic-year licence authorization codes","","licensing")}
  <section class="pa-panel"><header class="pa-panel-head"><h4>School licence register</h4></header><div class="pa-panel-body">${tenantRows.length?table(["School","Plan","Status","Period","Expires","Actions"],tenantRows):empty("No isolated tenant licences are ready.")}</div></section>
  <div id="paRenewalPanel" style="margin-top:16px"><section class="pa-panel"><div class="pa-panel-body">Loading renewal proposals…</div></section></div>
  <section class="pa-panel pa-upgrade-register"><header class="pa-panel-head"><div><h4>Licence authorizations</h4><small>Codes appear once. Paid purchases use encrypted email delivery. Check each payment for its delivery history.</small></div></header><div class="pa-panel-body">${authRows.length?table(["School","Type","Plan","Code","Status","Valid until","Actions"],authRows):empty("No licence authorization codes have been issued.")}</div></section><div id="paBillingPanel" style="margin-top:16px"><section class="pa-panel"><div class="pa-panel-body">Loading subscription payments…</div></section></div>`;
  void window.EdusentiaRenewalCenter?.mount($("#paRenewalPanel"),m);
  void renderBillingConsole();
}

function billingGhs(minor){return new Intl.NumberFormat("en-GH",{style:"currency",currency:"GHS"}).format(Number(minor||0)/100);}
function activationHistory(o){
  const jobs=Array.isArray(o.activation_emails)?o.activation_emails:[];
  const current=jobs.find(j=>j.current);
  const redeemed=["used","redeemed","redeemed_pending_activation"].includes(o.activation_status)||o.status==="active";
  const title=redeemed?"Code redeemed":["expired","revoked"].includes(o.activation_status)?"Code "+o.activation_status:"";
  const label={pending:"Queued",sending:"Sending",sent:"Sent",delivered:"Delivered",failed:"Failed",held:"Held",cancelled:"Cancelled"};
  const detail={verify_registered_address:"Verify the registration, payment and school administrator emails before replacing this code.",status_unavailable:"The provider accepted the email. Delivery is unconfirmed.",bounced:"Address bounced",suppressed:"Address suppressed",complained:"Recipient complaint",integrity_error:"Replace the unused code",provider_rejected:"Rejected by email provider",retry_limit:"Retry limit reached",retry:"Temporary delivery failure"};
  let out=title?"<br><strong>"+esc(title)+"</strong>":"";
  if(!jobs.length)return out+(o.activation_status?"<br><small>No email history</small>":"");
  out+='<details><summary style="cursor:pointer">Email · '+esc(label[current?.status]||"History")+'</summary>';
  for(const job of jobs){
    out+='<div style="margin:8px 0;white-space:normal;max-width:26em"><strong>'+esc((job.current?"":"Earlier code · ")+(job.resend?"Resend":"Original"))+'</strong> · '+esc(label[job.status]||"Unknown")+
    '<br><small>'+fmt(job.at)+' · Attempts '+esc(job.attempts)+'<br>Updated '+fmt(job.updated)+'</small>';
    if(detail[job.detail])out+='<br><small>'+esc(detail[job.detail])+'</small>';
    if(job===current&&job.canResend&&!title)out+='<br><button type="button" class="pa-btn secondary small" data-action="activation-resend" data-order="'+esc(o.id)+'" data-job="'+esc(job.id)+'">Resend code</button>';
    out+='</div>';
  }
  return out+'</details>';
}
async function renderBillingConsole(){
  const shell=$("#paBillingPanel");if(!shell)return;
  try{
    const [billing,reconciliation]=await Promise.all([
      api().platformBillingOverview(),
      api().platformBillingReconciliation().catch(()=>null)
    ]);
    if(state.view!=="licensing"||shell!==$("#paBillingPanel"))return;
    state.billing=billing;
    const prices=Array.isArray(billing.prices)?billing.prices:[],addOns=Array.isArray(billing.addOns)?billing.addOns:[],orders=Array.isArray(billing.orders)?billing.orders:[],
      all=[...["starter","professional","enterprise"].flatMap(plan=>["academic_term","academic_year"].map(period=>({plan,period})))];
    const draftPrices=Array.isArray(billing.draftPrices)?billing.draftPrices:[],
      pricing=billing.pricingControl||{},preview=pricing.preview||{},
      pendingCount=draftPrices.length;
    const pricesHtml=all.map(item=>{
      const p=prices.find(p=>p.plan_code===item.plan&&p.period_type===item.period);
      const draft=draftPrices.find(x=>x.plan_code===item.plan&&x.period_type===item.period);
      return `<tr><td><strong>${esc(item.plan)}</strong></td>
        <td>${item.period==="academic_term"?"Academic Term":"Academic Year"}</td>
        <td>${p?esc(billingGhs(p.amount_minor)):"Not configured"}</td>
        <td>${draft?esc(billingGhs(draft.amount_minor)):"—"}</td>
        <td>${p?.enabled?badge("active"):badge("disabled")}${draft?`<small>Draft: ${draft.enabled?"available":"disabled"}</small>`:""}</td>
        <td><button class="pa-btn secondary small" type="button" data-action="billing-price" data-plan="${item.plan}" data-period="${item.period}">Edit draft</button></td></tr>`;
    });
    const pricingSummary=`<div class="pa-info ${pendingCount?"warning":"success"}" style="margin-bottom:12px">
      <strong>${pendingCount?`${pendingCount} unpublished price change(s)`:"Live prices are unchanged"} · Approval revision ${Number(pricing.revision||0)}</strong>
      <span>Edits are saved as drafts and do not interrupt live checkout. Activation requires a new authenticator code, a written reason, a review of all six prices, and one atomic approval. Existing paid orders are never repriced.</span></div>
      ${pendingCount?`<div class="pa-actions" style="margin-bottom:12px"><button class="pa-primary" type="button" data-action="billing-activate-prices" ${preview.valid===true?"":"disabled"}>Review and activate revised prices</button>
        ${preview.valid===true?"":'<small>At least one approved option and six valid GHS prices are required.</small>'}</div>`:""}`;
    const rows=orders.map(o=>{
      const canApprove=o.status==="paid_awaiting_approval";
      const canReissue=o.status==="activation_issued"&&["issued","expired"].includes(String(o.activation_status||""));
      const canReconcile=["initiating","pending_payment","failed"].includes(String(o.status||""));
      return `<tr><td><strong>${esc(o.school_name||"School")}</strong><br><code>${esc(schoolLabel(o))}</code></td>
        <td>${esc(o.reference)}</td><td>${esc(o.plan_code)}<br><small>${o.period_type==="academic_term"?"Academic Term":"Academic Year"}</small></td>
        <td>${esc(billingGhs(o.amount_minor))}</td><td>${badge(o.status)}${activationHistory(o)}</td><td>${fmt(o.verified_at||o.created_at)}</td>
        <td>${canApprove?`<button class="pa-btn secondary small" type="button" data-action="billing-authorize" data-order="${esc(o.id)}">Approve &amp; issue code</button>`:canReissue?`<button class="pa-btn secondary small" type="button" data-action="billing-reissue" data-order="${esc(o.id)}">Replace unused code</button>`:canReconcile?`<button class="pa-btn secondary small" type="button" data-action="billing-reconcile" data-order="${esc(o.id)}">Recheck provider</button>`:esc(o.activation_status||"—")}</td></tr>`;
    });
    const report=reconciliation?.report||null;
    const alerts=Array.isArray(report?.issues)?report.issues:[];
    const reconciliationPanel=`<section class="pa-panel" style="margin-top:16px" aria-label="Billing ledger reconciliation">
      <header class="pa-panel-head"><div><h4>Billing reconciliation and exceptions</h4>
      <small>Internal order and licence audit only; these totals do not establish Paystack or bank settlement.</small></div></header>
      <div class="pa-panel-body">
      ${report?`<div class="pa-metric-grid">
        <div class="pa-metric"><span>Recorded verified payment value</span><strong>${esc(billingGhs(report.confirmedRecordedMinor))}</strong></div>
        <div class="pa-metric"><span>Unconfirmed purchase value</span><strong>${esc(billingGhs(report.unconfirmedRecordedMinor))}</strong></div>
        <div class="pa-metric"><span>Audit exceptions</span><strong>${Number(report.exceptionCount||0)}</strong></div></div>
        <p class="muted">Last ${Number(report.sampledOrders||0)} orders examined, including ${Number(report.criticalCount||0)} critical inconsistencies. Complete the provider settlement review separately.</p>
        ${alerts.length?table(["Purchase reference","Review level","Issues"],alerts.slice(0,25).map(item=>`<tr><td><code>${esc(item.reference)}</code></td><td>${badge(item.severity)}</td><td>${esc((item.codes||[]).join(", ").replaceAll("_"," "))}</td></tr>`)):'<div class="pa-info success"><strong>No internal ledger inconsistencies found in the reviewed records.</strong><span>This does not constitute bank or gateway reconciliation.</span></div>'}`:
        '<p class="muted">The protected reconciliation report is not yet available in this deployment.</p>'}
      </div></section>`;
    const addonRows=addOns.map(a=>`<tr><td><strong>${esc(a.name)}</strong><br><small>${esc(a.description)}</small></td>
      <td>${esc(billingGhs(a.amount_minor))}</td><td>${a.fulfilment_ready?badge(a.enabled?"active":"disabled"):'<span class="pa-badge">Not yet available</span>'}</td>
      <td><button class="pa-btn secondary small" type="button" data-action="billing-addon" data-addon="${esc(a.code)}">Configure proposal</button></td></tr>`);
    shell.innerHTML=`<section class="pa-panel"><header class="pa-panel-head"><div><h4>Verified subscription purchases</h4><small>Approving a verified purchase queues email to the registered administrator when addresses match. Sent means provider acceptance. Refresh after two minutes for eligible resends.</small><br><button type="button" class="pa-btn secondary small" data-action="activation-refresh">Refresh delivery status</button></div><span class="pa-billing-state">${billing.checkoutReady?"Merchant checkout configured":"Checkout currently disabled"}</span></header>
      <div class="pa-panel-body">${rows.length?table(["School","Reference","Plan","Amount","Payment status","Updated","Action"],rows):empty("No subscription purchases have been recorded.")}</div></section>
      <section class="pa-panel" style="margin-top:16px"><header class="pa-panel-head"><div><h4>GHS subscription prices and controlled approval</h4><small>Active prices remain in effect while revisions are drafted. Review drafts before activating them.</small></div></header>
      <div class="pa-panel-body">${pricingSummary}${table(["Plan","Licence duration","Active price","Draft price","Availability","Action"],pricesHtml)}</div></section>
      <section class="pa-panel" style="margin-top:16px"><header class="pa-panel-head"><div><h4>Optional upgrades (not for sale)</h4><small>Proposed prices can be adjusted. Storage and SMS purchases stay disabled until verified provider, quota, fulfilment, accounting and release controls are installed.</small></div></header>
        <div class="pa-panel-body">${addonRows.length?table(["Optional upgrade","Proposed GHS price","Sales availability","Action"],addonRows):empty("No optional upgrades configured.")}</div></section>${reconciliationPanel}`;
    workspace?.billingReady(shell);
    restorePlatformTableFilters();
  }catch(e){
    if(!shell.isConnected)return;
    if($("#pwOrders"))$("#pwOrders").textContent="Purchase history unavailable. Refresh to retry.";
    if($("#paBillingPanel"))$("#paBillingPanel").innerHTML=`<section class="pa-panel"><div class="pa-panel-body"><strong>Subscription purchasing is not yet installed.</strong><p>${esc(e?.message||"Unable to load the billing register.")}</p></div></section>`;
  }
}
function openBillingPrice(plan,period){
  const p=state.billing?.prices?.find(p=>p.plan_code===plan&&p.period_type===period);
  const draft=state.billing?.draftPrices?.find(x=>x.plan_code===plan&&x.period_type===period);
  const selected=draft||p;
  openModal("Stage subscription price change",`<form id="paBillingPriceForm" class="pa-form">
    <div class="pa-modal-summary"><strong>${esc(plan)} · ${period==="academic_term"?"Academic Term":"Academic Year"}</strong><span>Saving creates a draft only. Current Paystack prices and school purchases remain unchanged until you approve the reviewed schedule with MFA.</span></div>
    <label class="pa-field"><span>Price (GH₵)</span><input name="amount" type="number" min="1" max="1000000" step=".01" value="${selected?(Number(selected.amount_minor)/100).toFixed(2):""}" required></label>
    <label class="pa-field"><span><input name="enabled" type="checkbox" ${selected?.enabled?"checked":""}> Available for purchase after approval</span></label>
    <div class="pa-modal-actions"><button class="pa-btn ghost" type="button" data-modal-close>Cancel</button><button class="pa-primary" type="submit">Save price draft</button></div>
  </form>`);
  $("#paBillingPriceForm").onsubmit=async e=>{
    e.preventDefault();const f=e.currentTarget,b=f.querySelector('[type="submit"]'),v=Object.fromEntries(new FormData(f));
    const moneyAmount=Number(v.amount),minor=Math.round(moneyAmount*100);
    if(!Number.isSafeInteger(minor)||minor<100||Math.abs(moneyAmount*100-minor)>.01){status("Enter a valid GHS amount to two decimal places.","error");return;}
    b.disabled=true;
    try{await api().platformSetBillingPrice({planCode:plan,periodType:period,amountMinor:minor,enabled:v.enabled==="on"});closeModal();status("Price draft saved. Live checkout is unchanged until approved.","success");if(state.view==="plans")render();else await renderBillingConsole();}
    catch(err){status(err.message||String(err),"error");}finally{b.disabled=false;}
  };
}
function openPricingApproval(){
  const pricing=state.billing?.pricingControl||{},preview=pricing.preview||{};
  const items=Array.isArray(preview.items)?preview.items:[];
  if(!state.billing?.draftPrices?.length||preview.valid!==true||items.length!==6){
    return status("Review and save a valid price draft before approval.","error");
  }
  const rows=items.map(p=>`<tr><td>${esc(p.planCode)}</td><td>${p.periodType==="academic_term"?"Academic Term":"Academic Year"}</td>
    <td>${esc(billingGhs(p.amountMinor))}</td><td>${p.enabled?"Available":"Disabled"}</td></tr>`);
  openModal("Review and approve live subscription prices",`
    <div class="pa-info warning"><strong>Financial approval</strong><span>These six entries will replace the active price schedule together, immediately after successful MFA confirmation. Existing paid orders retain their original amounts. No Paystack charge is created.</span></div>
    ${table(["Plan","Period","New price","Availability"],rows)}
    <form class="pa-form" id="paPricingApprovalForm" style="margin-top:16px">
      <div class="pa-modal-summary"><span>Current approved revision: ${Number(pricing.revision||0)}</span>
        <small>Proposal SHA-256: <code>${esc(String(preview.digest||"").slice(0,6))}…${esc(String(preview.digest||"").slice(-5))}</code> <button class="pa-btn secondary" id="paCopyProposal" type="button">Copy</button></small></div>
      <label class="pa-field"><span>Approval reason (30–500 characters)</span>
        <textarea name="reason" minlength="30" maxlength="500" rows="3" placeholder="Explain the business-approved tariff revision and effective decision." required></textarea></label>
      <label class="pa-field"><span>Type APPROVE LIVE GHS PRICES</span>
        <input name="confirmText" type="text" autocomplete="off" required></label>
      <label class="pa-field"><span>Fresh six-digit authenticator code</span>
        <input name="mfaCode" type="text" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code" required></label>
      <div class="pa-modal-actions"><button class="pa-btn ghost" type="button" data-modal-close>Cancel</button>
        <button class="pa-primary" type="submit">Approve and activate prices</button></div>
    </form>`);
  $("#paCopyProposal").onclick=()=>copy(preview.digest);
  $("#paPricingApprovalForm").onsubmit=async e=>{
    e.preventDefault();const f=e.currentTarget,b=f.querySelector('[type="submit"]');
    const form=Object.fromEntries(new FormData(f));
    if(form.confirmText!=="APPROVE LIVE GHS PRICES"){
      return status("Enter the exact approval confirmation.","error");
    }
    b.disabled=true;
    try{
      const result=await api().platformActivateBillingPrices({
        expectedRevision:Number(pricing.revision||0),
        expectedDigest:String(preview.digest||""),
        reason:String(form.reason||"").trim(),
        confirm:String(form.confirmText),
        mfaCode:String(form.mfaCode||"").trim()
      });
      closeModal();
      status(`Approved price revision ${Number(result?.approval?.revision||0)} is now active. No workflow needed for future changes.`,"success");
      await renderBillingConsole();
    }catch(err){status(err?.message||"Prices were not activated. Refresh and review before trying again.","error");}
    finally{b.disabled=false;}
  };
}
function openBillingAddOnPrice(code){
  const item=state.billing?.addOns?.find(item=>item.code===code);
  if(!item)return status("Optional upgrade has not been configured.","error");
  openModal("Configure optional upgrade price",`<form class="pa-form" id="paBillingAddOnForm">
    <div class="pa-modal-summary"><strong>${esc(item.name)}</strong><span>${esc(item.description)}</span></div>
    <div class="pa-info warning"><strong>Not yet purchasable</strong><span>Changing a price does not enable collection or unlock storage/SMS features. Fulfilment and finance checks must be certified first.</span></div>
    <label class="pa-field"><span>Proposed price (GH₵)</span><input name="amount" type="number" min="1" max="1000000" step=".01" required value="${(Number(item.amount_minor)/100).toFixed(2)}"></label>
    <div class="pa-modal-actions"><button type="button" class="pa-btn ghost" data-modal-close>Cancel</button><button type="submit" class="pa-primary">Save proposed price</button></div>
  </form>`);
  $("#paBillingAddOnForm").onsubmit=async event=>{
    event.preventDefault();const form=event.currentTarget,button=form.querySelector('[type="submit"]');
    const input=Number(new FormData(form).get("amount")),amountMinor=Math.round(input*100);
    if(!Number.isSafeInteger(amountMinor)||amountMinor<100||amountMinor>100_000_000||Math.abs(input*100-amountMinor)>.01){
      status("Use a valid GH₵ amount with no more than two decimal places.","error");return;
    }
    button.disabled=true;
    try{
      await api().platformSetBillingAddOn({code,amountMinor,enabled:false});
      closeModal();status("Proposed upgrade price updated. Sales remain disabled.","success");
      await renderBillingConsole();
    }catch(error){status(error?.message||"Price could not be saved.","error");}
    finally{button.disabled=false;}
  };
}
function showPaidAuthorizationCode(result,o){
      openModal("Paid licence authorization issued",`<div class="pa-info success"><strong>Approved and generated</strong><span>${result.emailState==="held"?"Email held. Verify the registration, payment and school administrator addresses before replacing the code.":result.emailState==="pending"?"Email queued for the verified school administrator. Check delivery under Verified subscription purchases.":"Check delivery history before sharing this code manually."} This code appears only once and expires in 72 hours.</span></div>
        <label class="pa-field"><span>One-time licence code</span><div class="pa-copy-field"><input type="password" autocomplete="off" id="paPaidGeneratedCode" readonly value="${esc(result.authorizationCode||"")}"><button type="button" class="pa-btn secondary" data-pw-reveal>Reveal</button><button id="paCopyPaidCode" type="button" class="pa-btn secondary">Copy code</button></div></label>
        <label class="pa-field"><span>Verified school recipient telephone (international format)</span><input id="paPaidRecipientPhone" type="tel" autocomplete="off" placeholder="+233XXXXXXXXX"></label>
        <div class="pa-actions"><button id="paPaidWhatsApp" class="pa-btn secondary" type="button">Prepare WhatsApp draft</button><button id="paPaidSms" class="pa-btn secondary" type="button">Prepare SMS draft</button></div>
        <p id="paPaidMessageNotice" role="status" aria-live="polite" hidden></p>
        <div id="paPaidMessageDraft" class="pa-actions hidden" hidden><a id="paPaidMessageReadyLink" class="pa-btn secondary" target="_blank" rel="noopener noreferrer">Open prepared message draft</a><button id="paPaidMessageCopy" class="pa-btn secondary" type="button">Copy message</button></div>
        <div class="pa-info warning"><strong>Recipient verification required</strong><span>Verify the school's authorized administrator and telephone number before opening a messaging application. The message is not sent until you approve it in the selected application.</span></div>
        <div class="pa-modal-actions"><button class="pa-btn ghost" data-modal-close type="button">Done</button></div>`);
      $("#paCopyPaidCode").onclick=()=>copy(result.authorizationCode||"");
      const recipientInput=$("#paPaidRecipientPhone");
      const draft=$("#paPaidMessageDraft"),draftLink=$("#paPaidMessageReadyLink");
      const notice=$("#paPaidMessageNotice");
      let preparedMessage="";
      const clearDraft=()=>{
        preparedMessage="";
        draftLink.removeAttribute("href");
        draft.hidden=true;
        draft.classList.add("hidden");
        notice.textContent="";
        notice.hidden=true;
      };
      recipientInput.addEventListener("input",clearDraft);
      const openPaidMessage=channel=>{
        clearDraft();
        const phone=String(recipientInput.value||"").trim().replace(/[\s()-]/g,"");
        if(!/^\+[1-9]\d{7,14}$/.test(phone)){
          notice.textContent="Enter the verified school administrator's telephone number in international format (for example +233XXXXXXXXX).";
          notice.hidden=false;
          return;
        }
        if(!confirm("Confirm that "+phone+" belongs to the authorized school administrator before sharing the single-use licence code."))return;
        preparedMessage="Edusentia school licence approval for "+String(o.school_name||"your school")+
          ". Plan: "+String(o.plan_code)+". Purchase reference: "+String(o.reference)+
          ". Your one-time activation code: "+String(result.authorizationCode||"")+
          ". Redeem only on or after the approved coverage start date, and before the code expires (72 hours after issue). If it expires, request a replacement. Do not pay again or share this code with others.";
        const link=channel==="whatsapp"
          ?"https://wa.me/"+phone.slice(1)+"?text="+encodeURIComponent(preparedMessage)
          :"sms:"+phone+"?body="+encodeURIComponent(preparedMessage);
        // A real, explicit second click opens the draft. Programmatic anchor.click()
        // after confirm() can be suppressed as a popup and gives no visible feedback.
        draftLink.href=link;
        draftLink.textContent=channel==="whatsapp"?"Open verified WhatsApp draft":"Open verified SMS draft";
        draft.hidden=false;
        draft.classList.remove("hidden");
        notice.textContent="Recipient confirmed. Select the link below to open the prepared draft; review it in your messaging application before sending.";
        notice.hidden=false;
        draftLink.focus();
      };
      $("#paPaidWhatsApp").onclick=()=>openPaidMessage("whatsapp");
      $("#paPaidSms").onclick=()=>openPaidMessage("sms");
      $("#paPaidMessageCopy").onclick=()=>{if(preparedMessage)void copy(preparedMessage);};

}

function paidCoverageDefaults(o,t,today){
  // A new school already has provisional dates but no paid term to extend.
  if(o.initial_paid_coverage===true && t?.license_period_type===o.period_type &&
     t.license_started_at && new Date(t.license_expires_at)>today &&
     new Date(t.license_started_at)<new Date(t.license_expires_at)){
    return {start:dateValue(t.license_started_at),end:dateValue(t.license_expires_at),
      label:t.license_period_label,grace:Number(t.license_grace_days??14)};
  }
  const extend=o.initial_paid_coverage!==true && t?.license_expires_at && new Date(t.license_expires_at)>today;
  const start=dateValue(extend?plusDays(t.license_expires_at,1):today);
  return {start,end:dateValue(plusDays(start,o.period_type==="academic_year"?365:120)),label:"",grace:14};
}
function openBillingApproval(orderId){
  const o=state.billing?.orders?.find(o=>String(o.id)===String(orderId));
  if(!o||o.status!=="paid_awaiting_approval")return status("This order is not available for approval.","error");
  const t=tenantById(o.tenant_id),today=new Date();
  const {start,end,label,grace}=paidCoverageDefaults(o,t,today);
  openModal("Approve verified school purchase",`<div class="pa-modal-summary"><strong>${esc(o.school_name||t?.school_name||"School")} · ${esc(o.plan_code)}</strong>
    <span>${esc(o.reference)} · ${esc(billingGhs(o.amount_minor))} · Verified ${fmt(o.verified_at)}</span></div>
    <form class="pa-form" id="paPaidLicenseForm">
      <div class="pa-info success"><strong>Provider payment verified</strong><span>Authorize only the purchased ${esc(o.plan_code)} plan for an ${o.period_type==="academic_term"?"Academic Term":"Academic Year"} licence. Confirm the institution's actual calendar dates.</span></div>
      <label class="pa-field"><span>Academic period</span><select name="periodLabel">${periodLabelOptions(o.period_type,label)}</select></label>
      <div class="pa-form-grid"><label class="pa-field"><span>Coverage starts</span><input name="startsAt" type="date" value="${start}" required></label>
        <label class="pa-field"><span>Coverage ends</span><input name="expiresAt" type="date" value="${end}" required></label></div>
      <label class="pa-field"><span>Grace period</span><select name="graceDays">${[...new Set([0,7,14,30,60,grace])].filter(n=>Number.isInteger(n)&&n>=0&&n<=90).map(n=>`<option ${n===grace?"selected":""}>${n}</option>`).join("")}</select></label>
      <label class="pa-field"><span>Authorization reason</span><textarea name="reason" minlength="5" maxlength="500" required>Verified school subscription payment ${esc(o.reference)}</textarea></label>
      <div class="pa-info warning"><strong>One-time code delivery</strong><span>Approval queues email from info@edusentia.com to the verified school administrator. Mismatched or unverified addresses will be held for review.</span></div>
      <div class="pa-modal-actions"><button type="button" class="pa-btn ghost" data-modal-close>Cancel</button><button class="pa-primary" type="submit">Approve and issue activation code</button></div>
    </form>`);
  $("#paPaidLicenseForm").onsubmit=async e=>{
    e.preventDefault();const form=e.currentTarget,b=form.querySelector('[type="submit"]'),v=Object.fromEntries(new FormData(form));b.disabled=true;
    try{
      const result=await api().platformAuthorizeBillingOrder(o.id,{
        periodLabel:v.periodLabel,
        startsAt:new Date(String(v.startsAt)+"T00:00:00.000Z").toISOString(),
        expiresAt:new Date(String(v.expiresAt)+"T23:59:59.999Z").toISOString(),
        graceDays:Number(v.graceDays),reason:String(v.reason||"")
      });
      showPaidAuthorizationCode(result,o);
      await load(true);
    }catch(err){status(err?.message||String(err),"error");b.disabled=false;}
  };
}

function openBillingReissue(orderId){
  const o=state.billing?.orders?.find(x=>String(x.id)===String(orderId));
  if(!o||o.status!=="activation_issued"||!["issued","expired"].includes(o.activation_status))
    return status("Only unused activation codes for verified paid orders can be replaced.","error");
  openModal("Replace unused paid licence code",`<div class="pa-modal-summary">
      <strong>${esc(o.school_name||"School")} · ${esc(o.plan_code)}</strong>
      <span>Purchase ${esc(o.reference)} · ${esc(billingGhs(o.amount_minor))}</span>
    </div>
    <div class="pa-info warning"><strong>This invalidates the previous unused code.</strong>
      <span>No additional payment is collected. The replacement will be emailed if the registered address matches the verified purchase. It preserves the approved plan and academic coverage dates. An activation already claimed or completed cannot be replaced.</span></div>
    <form class="pa-form" id="paPaidReissueForm">
      <label class="pa-field"><span>Reason for replacing the code</span>
        <textarea name="reason" minlength="10" maxlength="300" required placeholder="Example: Original code expired before school administrator redeemed it"></textarea></label>
      <p id="paPaidReissueError" class="pa-status error" role="alert" hidden></p>
      <div class="pa-modal-actions"><button class="pa-btn ghost" type="button" data-modal-close>Cancel</button>
        <button class="pa-primary" type="submit">Revoke old code and issue replacement</button></div>
    </form>`);
  $("#paPaidReissueForm").onsubmit=async e=>{
    e.preventDefault();
    const form=e.currentTarget,button=form.querySelector('[type="submit"]');
    const reason=String(new FormData(form).get("reason")||"").trim();
    const inlineError=$("#paPaidReissueError");
    inlineError.hidden=true;inlineError.textContent="";
    if(reason.length<10){inlineError.textContent="Please provide at least 10 characters explaining why replacement is required.";inlineError.hidden=false;return;}
    if(!confirm("Replace the unused licence code for "+String(o.school_name||"this school")+"? The previous code will no longer work."))return;
    button.disabled=true;
    try{
      const result=await api().platformReissueBillingOrder(o.id,{reason});
      showPaidAuthorizationCode(result,o);
      await load(true);
    }catch(err){
      const message=err?.message||String(err);
      inlineError.textContent=message;
      inlineError.hidden=false;
      status(message,"error");
      button.disabled=false;
    }
  };
}

function renderProvisioning(m){
  const tenantMap=new Map((m.tenants||[]).map(t=>[String(t.tenant_id),t]));
  const rows=(m.jobs||[]).map(j=>{const t=tenantMap.get(String(j.tenant_id));return `<tr><td><strong>${esc(t?.school_name||"Tenant")}</strong><br><code>${esc(schoolLabel(t))}</code></td><td>${badge(j.status)}</td><td>${esc(j.stage)}</td><td>${Number(j.attempts||0)}</td><td>${esc(j.last_error||"")}</td><td>${fmt(j.updated_at)}</td><td>${j.status==="failed"?`<button class="pa-btn secondary small" data-action="provision-resume" data-id="${j.tenant_id}">Resume</button>`:""}</td></tr>`});
  $("#paContent").innerHTML=`${pageHead("Provisioning","Dedicated Neon database creation and release verification")}<section class="pa-panel"><div class="pa-panel-body">${rows.length?table(["School","Status","Stage","Attempts","Last error","Updated","Actions"],rows):empty("No provisioning jobs exist.")}</div></section>`;
}
function renderPlans(m){
  const cards=(m.plans||[]).map(p=>`<article class="pa-plan"><h4>${esc(p.name)}</h4><p>${esc(p.description||"")}</p><div class="pa-plan-meta"><div><span>Code</span><strong>${esc(p.code)}</strong></div><div><span>Billing</span><strong>${esc(p.billing_cycle)}</strong></div><div><span>Price</span><strong>${esc(money(p.price_amount,p.currency))}</strong></div><div><span>Students</span><strong>${p.limits?.max_students??"Unlimited"}</strong></div><div><span>Status</span><strong>${p.active?"Active":"Inactive"}</strong></div></div></article>`);
  $("#paContent").innerHTML=`${pageHead("Plans","Reference plan entitlements used for isolated tenant licences")}<section class="pa-plan-grid">${cards.join("")||empty("No plans are configured.")}</section>`;
}
async function renderEmailNotifications(){
  if(workspace)return workspace.notifications();
  const root=$("#paContent");
  if(!root||state.view!=="notifications")return;
  root.innerHTML=pageHead("Email Notifications","Protected platform registration, payment and licence email delivery",
    '<button class="pa-btn secondary" data-action="email-refresh" type="button">Refresh deliveries</button>')+
    '<section class="pa-panel" aria-label="Notification history"><div class="pa-panel-body">Loading the protected email delivery register…</div></section>';
  try{
    const response=await packageApi().emailNotifications();
    if(state.view!=="notifications"||!$("#paContent"))return;
    const jobs=Array.isArray(response.jobs)?response.jobs:[];
    const accepted=jobs.filter(j=>j.status==="accepted").length;
    const queued=jobs.filter(j=>j.status==="pending"||j.status==="sending").length;
    const dead=jobs.filter(j=>j.status==="dead").length;
    const rows=jobs.map(j=>{
      const retry=j.status==="dead"
        ?'<button type="button" class="pa-btn warning small" data-action="email-retry" data-id="'+esc(j.id)+'">Retry delivery</button>'
        :'<span class="muted">—</span>';
      return '<tr><td><strong>'+esc(j.school_name)+'</strong><br><small>'+esc(j.event_type.replaceAll("_"," "))+'</small></td>'+
        '<td>'+esc(j.recipient_role.replaceAll("_"," "))+'<br><small>'+esc(j.recipient_email)+'</small></td>'+
        '<td>'+badge(j.status)+'</td><td>'+Number(j.attempts||0)+'</td>'+
        '<td>'+fmt(j.created_at)+'<br><small>'+esc(j.last_error_code||"")+'</small></td>'+
        '<td>'+retry+'</td></tr>';
    });
    $("#paContent").innerHTML=pageHead("Email Notifications",
      "Resend acceptance is not proof of inbox delivery. Provider delivery/bounces require Resend review.",
      '<button class="pa-btn secondary" type="button" data-action="email-refresh">Refresh deliveries</button>')+
      '<section class="pa-stat-grid">'+
      '<article class="pa-stat"><div><span>Provider accepted</span><strong>'+accepted+'</strong></div></article>'+
      '<article class="pa-stat"><div><span>Awaiting dispatch</span><strong>'+queued+'</strong></div></article>'+
      '<article class="pa-stat"><div><span>Needs attention</span><strong>'+dead+'</strong></div></article>'+
      '</section><section class="pa-panel" aria-label="Email notification history"><div class="pa-panel-body pa-health-scroll">'+
      (rows.length?table(["School and event","Recipient","State","Attempts","Created and error","Action"],rows)
        :empty("No platform transactional emails have been queued. New verified events will appear here."))+
      '</div></section>';
    restorePlatformTableFilters();
  }catch(err){
    if(state.view!=="notifications"||!$("#paContent"))return;
    const disabled=err?.code==="notification_service_disabled";
    $("#paContent").innerHTML=pageHead("Email Notifications",
      "Protected system-wide registration, payment and licence communication")+
      '<section class="pa-panel"><div class="pa-panel-body">'+
      (disabled?empty("Notifications are awaiting owner-protected production activation. No emails have been sent by this page.")
        :empty("Unable to retrieve email delivery history. Check the protected platform connection."))+
      '</div></section>';
    if(!disabled)status(err?.message||"Could not load email notifications.","error");
  }
}
function renderHealth(m){
  const g=m.releaseGate||{},checks=g.checks||{},jobs=m.deletionJobs||[];
  const hRows=(m.tenantHealth||[]).slice(0,80).map(h=>`<tr><td><code>${esc(String(h.tenant_id).slice(0,8))}…</code></td><td>${h.healthy?badge("healthy"):badge("degraded")}</td><td>${h.healthy?"Checks passed":"Review services"}</td><td>${fmt(h.checked_at)}</td></tr>`);
  const dRows=jobs.map(j=>`<tr><td><strong>${esc(j.school_name)}</strong><br><code>${esc(j.tenant_code)}</code></td><td>${badge(j.status)}</td><td>${j.database_deleted_at?"Deleted":"Pending"}</td><td>${j.r2_deleted_at?"Deleted":"Pending"}</td><td>${esc(j.last_error||"")}</td><td>${fmt(j.created_at)}</td></tr>`);
  $("#paContent").innerHTML=`${pageHead("Platform Health","Release gate and durable operational health",'<button class="pa-btn secondary" data-action="release-gate">Run release gate</button>')}
  <section class="pa-panel"><header class="pa-panel-head"><h4>Release gate</h4></header><div class="pa-panel-body"><div class="pa-info ${g.ready?"success":"warning"}"><strong>${g.ready?"Ready":"Attention required"}</strong><span>Release ${esc(g.release_version||"—")} · tenant release ${esc(g.tenant_release_code||"—")} · unhealthy ${Number(checks.unhealthy_tenants||0)} · stale health ${Number(checks.stale_tenant_health||0)} · failed provisioning ${Number(checks.failed_provisioning_jobs||0)}</span></div></div></section>
  <div class="pa-grid two pa-health-grid" style="margin-top:17px"><section class="pa-panel"><header class="pa-panel-head"><h4>Tenant health history</h4></header><div class="pa-panel-body pa-health-scroll">${hRows.length?table(["Tenant","Status","Services","Checked"],hRows):empty("No tenant health checks have been recorded.")}</div></section>
  <section class="pa-panel"><header class="pa-panel-head"><h4>Permanent deletion jobs</h4></header><div class="pa-panel-body pa-health-scroll">${dRows.length?table(["School","Status","Database","R2","Error","Created"],dRows):empty("No permanent school deletion jobs have run.")}</div></section></div>`;
}
function periodLabelOptions(type,selected=""){
  if(type==="academic_year"){const y=Math.max(2026,new Date().getUTCFullYear());return Array.from({length:12},(_,i)=>`${y+i}/${y+i+1}`).map(v=>`<option value="${v}" ${v===selected?"selected":""}>${v}</option>`).join("");}
  return ["Term 1","Term 2","Term 3"].map(v=>`<option value="${v}" ${v===selected?"selected":""}>${v}</option>`).join("");
}
function openApproval(reg){
  const start=dateValue(new Date()),end=dateValue(plusDays(new Date(),120));
  openModal("Approve school and set initial licence",`<div class="pa-modal-summary"><strong>${esc(reg.school_name)}</strong><span>Initial plan: Starter · ${esc(reg.contact_name)}</span></div>
  <form id="paApprovalForm" class="pa-form">
  <p>Declared ownership · ${esc(reg.requested_ownership||"Not provided")}. Check the school's official documentation before approval.</p>
  <label class="pa-field"><span>Verified ownership</span><select name="ownership" required><option value="">Choose verified sector</option><option value="government">Government / public</option><option value="private">Private</option></select></label>
  <label class="pa-field"><span>Verification document reference</span><input required minlength="6" maxlength="120" name="reference"></label><label class="pa-field"><span>Licence period type</span><select name="periodType"><option value="academic_term">Academic Term</option><option value="academic_year">Academic Year</option></select></label>
  <label class="pa-field"><span>Period name</span><select name="periodLabel">${periodLabelOptions("academic_term")}</select></label>
  <div class="pa-form-grid"><label class="pa-field"><span>Coverage starts</span><input name="startsAt" type="date" value="${start}" required></label><label class="pa-field"><span>Coverage ends</span><input name="expiresAt" type="date" value="${end}" required></label></div>
  <label class="pa-field"><span>Grace period</span><select name="graceDays"><option ${Number(reg.initial_license_grace_days??14)===0?"selected":""}>0</option><option ${Number(reg.initial_license_grace_days??14)===7?"selected":""}>7</option><option ${Number(reg.initial_license_grace_days??14)===14?"selected":""}>14</option><option>30</option><option>60</option></select></label>
  <div class="pa-info warning"><strong>Approval queues an isolated tenant database.</strong><span>The school starts on Starter and receives no plaintext database credentials.</span></div>
  <div class="pa-modal-actions"><button class="pa-btn ghost" data-modal-close type="button">Cancel</button><button class="pa-primary" type="submit">Approve and queue provisioning</button></div></form>`);
  const form=$("#paApprovalForm"),type=form.elements.periodType,label=form.elements.periodLabel;
  type.addEventListener("change",()=>label.innerHTML=periodLabelOptions(type.value));
  form.addEventListener("submit",async e=>{e.preventDefault();const b=form.querySelector('button[type="submit"]'),v=Object.fromEntries(new FormData(form));b.disabled=true;try{
    const startIso=new Date(String(v.startsAt)+"T00:00:00.000Z").toISOString(),endIso=new Date(String(v.expiresAt)+"T23:59:59.999Z").toISOString();
    if(reg.requested_ownership&&v.ownership!==reg.requested_ownership)throw Error("Ownership differs from the application. Resolve the discrepancy before approval.");
    await api().configureInitialLicense(reg.id,{periodType:v.periodType,periodLabel:v.periodLabel,startsAt:startIso,expiresAt:endIso,graceDays:Number(v.graceDays)});
    const approval=await api().approveRegistration(reg.id,{ownership:v.ownership,reference:v.reference});closeModal();
    const publicCode=String(approval?.public_school_code||"").trim();
    status(publicCode
      ?"School "+publicCode+" registered automatically. Isolated provisioning queued."
      :"Registration approved and isolated provisioning queued.","success");
    await load(true);
  }catch(err){status(err.message||String(err),"error");}finally{b.disabled=false;}});
}
function openCapacity(t){
  openModal("Student capacity control",`<div class="pa-modal-summary"><strong>${esc(t.school_name)}</strong><span>${esc(schoolLabel(t))} · ${esc(t.plan_code)} plan</span></div>
  <div class="pa-capacity-summary"><div><span>Verified active students</span><strong>${Number(t.student_active_count||0)}</strong></div><div><span>Plan base</span><strong>${t.student_capacity_base??"Unlimited"}</strong></div><div><span>Licensed allowance</span><strong>${t.student_capacity_limit??"Unlimited"}</strong></div><div><span>Last verified</span><strong>${fmt(t.student_capacity_checked_at)}</strong></div></div>
  <form id="paCapacityForm" class="pa-form"><label class="pa-field"><span>Licensed active-student capacity</span><input name="limit" type="number" min="1" max="1000000" value="${esc(t.student_capacity_limit??"")}"><small>Leave blank to restore the plan default.</small></label>
  <label class="pa-field"><span>Commercial authorization reason</span><textarea name="reason" required minlength="5" maxlength="500"></textarea></label>
  <div class="pa-info warning"><strong>Data-safe enforcement</strong><span>Existing students are never removed. New active admissions stop at the licensed boundary.</span></div>
  <div class="pa-modal-actions"><button class="pa-btn ghost" data-modal-close type="button">Cancel</button><button class="pa-primary" type="submit">Save capacity</button></div></form>`);
  $("#paCapacityForm").addEventListener("submit",async e=>{e.preventDefault();const form=e.currentTarget,b=form.querySelector('button[type="submit"]'),v=Object.fromEntries(new FormData(form));b.disabled=true;try{const limit=String(v.limit||"").trim()===""?null:Number(v.limit);await api().setTenantCapacity(t.tenant_id,limit,String(v.reason||""));closeModal();status("Student capacity authorization saved.","success");await load(true);}catch(err){status(err.message||String(err),"error");}finally{b.disabled=false;}});
}
function openLicense(t){
  const current=planByCode(t.plan_code),targets=(state.model.plans||[]).filter(p=>p.active!==false&&Number(p.sort_order)>Number(current?.sort_order||0));
  if(!targets.length){status("No higher plan is available. Use the Renewal Centre to extend the current plan.","error");return;}
  const start=dateValue(t.license_expires_at&&new Date(t.license_expires_at)>new Date()?plusDays(t.license_expires_at,1):new Date()),end=dateValue(plusDays(start,120));
  openModal("Issue licence authorization",`<div class="pa-modal-summary"><strong>${esc(t.school_name)}</strong><span>${esc(schoolLabel(t))} · Current plan: ${esc(current?.name||t.plan_code)}</span></div>
  <form id="paLicenseForm" class="pa-form"><label class="pa-field"><span>Authorized plan</span><select name="planCode">${targets.map(p=>`<option value="${esc(p.code)}">${esc(p.name)}${p.code===t.plan_code?" · renewal":""}</option>`).join("")}</select></label>
  <label class="pa-field"><span>Licence period type</span><select name="periodType"><option value="academic_term">Academic Term</option><option value="academic_year">Academic Year</option></select></label>
  <label class="pa-field"><span>Period name</span><select name="periodLabel">${periodLabelOptions("academic_term")}</select></label>
  <div class="pa-form-grid"><label class="pa-field"><span>Coverage starts</span><input name="startsAt" type="date" value="${start}" required></label><label class="pa-field"><span>Coverage ends</span><input name="expiresAt" type="date" value="${end}" required></label></div>
  <label class="pa-field"><span>Grace period</span><select name="graceDays"><option>0</option><option>7</option><option selected>14</option><option>30</option><option>60</option></select></label>
  <label class="pa-field"><span>Commercial authorization note</span><textarea name="reason" required minlength="5" maxlength="500"></textarea></label>
  <div class="pa-info"><strong>Manual delivery only</strong><span>This manual authorization has no linked payment. Copy the code now for verified manual delivery.</span></div>
  <div class="pa-modal-actions"><button class="pa-btn ghost" data-modal-close type="button">Cancel</button><button class="pa-primary" type="submit">Generate secure code</button></div></form>`);
  const form=$("#paLicenseForm"),type=form.elements.periodType,label=form.elements.periodLabel;type.addEventListener("change",()=>label.innerHTML=periodLabelOptions(type.value));
  form.addEventListener("submit",async e=>{e.preventDefault();const b=form.querySelector('button[type="submit"]'),v=Object.fromEntries(new FormData(form));b.disabled=true;try{
    const result=await api().issueTenantLicense(t.tenant_id,{planCode:v.planCode,periodType:v.periodType,periodLabel:v.periodLabel,startsAt:new Date(String(v.startsAt)+"T00:00:00.000Z").toISOString(),expiresAt:new Date(String(v.expiresAt)+"T23:59:59.999Z").toISOString(),graceDays:Number(v.graceDays),reason:String(v.reason||"")});
    openModal("Licence code generated",`<div class="pa-info success"><strong>Copy this code now</strong><span>The plaintext value is displayed only in this response.</span></div><label class="pa-field"><span>One-time licence activation code</span><div class="pa-copy-field"><input type="password" autocomplete="off" id="paGeneratedCode" value="${esc(result.authorizationCode||"")}" readonly><button type="button" class="pa-btn secondary" data-pw-reveal>Reveal</button><button id="paCopyCode" class="pa-btn secondary" type="button">Copy code</button></div></label><div class="pa-modal-actions"><button class="pa-btn ghost" data-modal-close type="button">Done</button></div>`);
    $("#paCopyCode").onclick=()=>copy(result.authorizationCode||"");await load(true);
  }catch(err){status(err.message||String(err),"error");b.disabled=false;}});
}
function openSetup(t){
  openModal("Create administrator setup link",`<div class="pa-modal-summary"><strong>${esc(t.school_name)}</strong><span>${esc(schoolLabel(t))} · ${esc(t.admin_email)}</span></div><div class="pa-info warning"><strong>One-time link</strong><span>The link expires after 30 minutes and invalidates any previous unused setup link.</span></div><div class="pa-modal-actions"><button class="pa-btn ghost" data-modal-close type="button">Cancel</button><button id="paCreateSetup" class="pa-primary" type="button">Generate link</button></div>`);
  $("#paCreateSetup").onclick=async e=>{e.currentTarget.disabled=true;try{const r=await api().tenantAdminSetupLink(t.tenant_id);openModal("Administrator setup link",`<div class="pa-info success"><strong>Link generated</strong><span>Deliver this link only to the registered school administrator.</span></div><label class="pa-field"><span>One-time link</span><div class="pa-copy-field"><input id="paSetupLink" value="${esc(r.setupLink||"")}" readonly><button id="paCopySetup" class="pa-btn secondary" type="button">Copy</button></div></label><div class="pa-modal-actions"><button class="pa-btn ghost" data-modal-close type="button">Done</button></div>`);$("#paCopySetup").onclick=()=>copy(r.setupLink||"");}catch(err){status(err.message||String(err),"error");e.currentTarget.disabled=false;}};
}
function openRecovery(t,requestId){
  const req=(state.model.recoveryRequests||[]).find(r=>String(r.id)===String(requestId));
  if(!req){status("No public recovery request is pending for this tenant. Use the administrator setup link for a password reset, or submit a protected recovery request from the sign-in page.","error");return;}
  const requested=String(req.recovery_type||"mfa");
  openModal("Reset tenant System Administrator access",`<div class="pa-modal-summary"><strong>${esc(t.school_name)}</strong><span>${esc(schoolLabel(t))} · ${esc(t.admin_email)}</span></div><div class="pa-info warning"><strong>Pending protected request</strong><span>${esc(requested.replaceAll("_"," "))} · ${esc(req.requester_contact_email)} · ${fmt(req.requested_at)}</span></div>
  <form id="paRecoveryForm" class="pa-form"><label class="pa-field"><span>Recovery action</span><select name="mode"><option value="password" ${requested==="password"?"selected":""}>Reset password</option><option value="mfa" ${requested==="mfa"?"selected":""}>Reset authenticator</option><option value="both" ${requested==="both"?"selected":""}>Reset password and authenticator</option></select></label>
  <label class="pa-field"><span>Denial reason</span><textarea name="denyReason" placeholder="Used only if you deny this request"></textarea></label>
  <div class="pa-modal-actions"><button class="pa-btn danger" type="button" id="paDenyRecovery">Deny request</button><button class="pa-primary" type="submit">Apply protected recovery</button></div></form>`);
  $("#paRecoveryForm").addEventListener("submit",async e=>{e.preventDefault();const form=e.currentTarget,b=form.querySelector('button[type="submit"]');b.disabled=true;try{const r=await api().resolveRecovery(req.id,form.elements.mode.value);if(r.setupLink){openModal("Protected password recovery link",`<div class="pa-info success"><strong>Recovery prepared</strong><span>MFA changes were applied where requested. Deliver the single-use password link only to the registered administrator.</span></div><label class="pa-field"><span>Recovery link</span><div class="pa-copy-field"><input id="paRecoveryLink" value="${esc(r.setupLink)}" readonly><button id="paCopyRecovery" class="pa-btn secondary" type="button">Copy</button></div></label><div class="pa-modal-actions"><button class="pa-btn ghost" data-modal-close type="button">Done</button></div>`);$("#paCopyRecovery").onclick=()=>copy(r.setupLink);}else{closeModal();status("Protected MFA recovery completed. The administrator must enroll a new factor at next sign-in.","success");}await load(true);}catch(err){status(err.message||String(err),"error");b.disabled=false;}});
  $("#paDenyRecovery").onclick=async()=>{const reason=String($("#paRecoveryForm").elements.denyReason.value||"").trim();if(reason.length<5){status("Enter a clear denial reason of at least five characters.","error");return;}try{await api().denyRecovery(req.id,reason);closeModal();status("Recovery request denied.","success");await load(true);}catch(err){status(err.message||String(err),"error");}};
}
function openDeleteRegistration(r){
  const tenant=(state.model?.tenants||[]).find(t=>String(t.registration_id||"")===String(r.id)||String(t.tenant_id||"")===String(r.tenant_id||""));
  const expected=tenant?.tenant_code||r.school_name;
  const linked=Boolean(tenant?.tenant_id);
  openModal("Permanently delete registration",`<div class="pa-info warning"><strong>Irreversible deletion</strong><span>${linked?"This denied school already has a tenant. Its dedicated Neon database, tenant R2 objects, and master registration records will be permanently removed.":"This permanently removes the denied registration from the control plane. The platform audit record remains."}</span></div>
  <div class="pa-modal-summary"><strong>${esc(r.school_name)}</strong><span>${esc(r.status)}${tenant?.tenant_code?` · ${esc(tenant.tenant_code)}`:""}</span></div>
  <form id="paDeleteRegistrationForm" class="pa-form"><label class="pa-field"><span>Reason for permanent deletion</span><textarea name="reason" minlength="8" maxlength="1000" required></textarea></label><label class="pa-field"><span>Type exactly: ${esc(expected)}</span><input name="confirmation" autocomplete="off" required></label><div class="pa-modal-actions"><button class="pa-btn ghost" data-modal-close type="button">Cancel</button><button class="pa-btn danger" type="submit">Delete permanently</button></div></form>`);
  $("#paDeleteRegistrationForm").addEventListener("submit",async e=>{
    e.preventDefault();
    const form=e.currentTarget,b=form.querySelector('button[type="submit"]'),v=Object.fromEntries(new FormData(form));
    if(String(v.confirmation)!==expected){status("Deletion confirmation does not match the required text.","error");return;}
    b.disabled=true;b.textContent=linked?"Deleting school data…":"Deleting registration…";
    try{
      await api().deleteRegistration(r.id,String(v.confirmation),String(v.reason));
      closeModal();
      status(linked?"School, isolated database and tenant R2 objects were permanently deleted.":"Denied school registration permanently deleted.","success");
      await load(true);
    }catch(err){
      status(err.message||String(err),"error");
      b.disabled=false;b.textContent="Delete permanently";
      await load(true);
    }
  });
}

function openDelete(t){
  const expected=`DELETE ${t.tenant_code}`;
  openModal("Permanently delete school",`<div class="pa-info warning"><strong>Irreversible tenant destruction</strong><span>This removes the dedicated Neon database, every object under the tenant R2 prefix, and the master tenant/registration records. The deletion audit job remains.</span></div>
  <div class="pa-modal-summary"><strong>${esc(t.school_name)}</strong><span>School code ${esc(schoolLabel(t))} · System: <code>${esc(t.tenant_code)}</code> · ${esc(t.database_name)}</span></div>
  <form id="paDeleteTenantForm" class="pa-form"><label class="pa-field"><span>Reason for permanent deletion</span><textarea name="reason" minlength="8" maxlength="1000" required></textarea></label><label class="pa-field"><span>Type exactly: ${esc(expected)}</span><input name="confirmation" autocomplete="off" required></label><div class="pa-modal-actions"><button class="pa-btn ghost" data-modal-close type="button">Cancel</button><button class="pa-btn danger" type="submit">Delete school permanently</button></div></form>`);
  $("#paDeleteTenantForm").addEventListener("submit",async e=>{e.preventDefault();const form=e.currentTarget,b=form.querySelector('button[type="submit"]'),v=Object.fromEntries(new FormData(form));if(String(v.confirmation)!==expected){status("Deletion confirmation does not match the required text.","error");return;}b.disabled=true;b.textContent="Deleting database and R2 objects…";try{await api().deleteTenant(t.tenant_id,String(v.confirmation),String(v.reason));closeModal();status("School, isolated database and tenant R2 objects were permanently deleted.","success");await load(true);}catch(err){status(err.message||String(err),"error");b.disabled=false;b.textContent="Delete school permanently";await load(true);}});
}
async function openMfaManager(){
  openModal("Security & MFA",'<div class="pa-loading">Loading authenticator security…</div>');
  try{const d=await api().platformMfaFactors(),f=d.factors||[],verified=f.filter(x=>x.verified).length;
    $("#paModalBody").innerHTML=`<div class="pa-mfa-manager"><section class="pa-mfa-manager-hero"><div><span class="eyebrow">Account resilience</span><h4>Authenticator security</h4><p>Keep at least two authenticators on independent devices. The final verified factor cannot be removed.</p></div><div class="pa-mfa-count"><strong>${verified}</strong><span>verified factor${verified===1?"":"s"}</span></div></section><div id="paMfaManagerMessage" class="pa-mfa-manager-message"></div><section class="pa-mfa-manager-section"><div class="pa-mfa-factor-list">${f.length?f.map(x=>`<article class="pa-mfa-factor-card"><div class="pa-mfa-factor-icon">${x.verified?"✓":"…"}</div><div class="pa-mfa-factor-main"><div class="pa-mfa-factor-title"><strong>${esc(x.friendlyName)}</strong><span class="pa-mfa-factor-state ${x.verified?"verified":"pending"}">${x.verified?"Verified":"Incomplete"}</span></div><small>Added ${fmt(x.createdAt)}</small><code>${esc(x.id.slice(0,8))}…</code></div><button class="pa-btn ${x.verified?"danger":"ghost"} small" data-mfa-remove="${x.id}" ${x.verified&&verified<=1?"disabled title='Add and verify a backup factor first'":""}>Remove</button></article>`).join(""):empty("No authenticator factors are registered.")}</div></section><section class="pa-mfa-add-card"><div><h5>Add backup authenticator</h5><p>Use a different physical device or secure authenticator.</p></div><div class="pa-mfa-add-controls"><label class="pa-field"><span>Authenticator name</span><input id="paMfaNewName" maxlength="64" placeholder="Backup authenticator"></label><button id="paMfaAdd" class="pa-btn secondary" type="button">Add authenticator</button></div></section></div>`;
    $$("[data-mfa-remove]",$("#paModalBody")).forEach(b=>b.onclick=async()=>{if(!confirm("Remove this authenticator?"))return;b.disabled=true;try{await api().platformMfaRemove(b.dataset.mfaRemove);await openMfaManager();status("Authenticator removed.","success");}catch(err){status(err.message||String(err),"error");b.disabled=false;}});
    $("#paMfaAdd").onclick=async()=>{const name=String($("#paMfaNewName").value||"").trim();if(name.length<3){status("Give the authenticator a clear name of at least three characters.","error");return;}try{const r=await api().platformMfaEnroll(name);renderMfaEnrollment(r.enrollment);}catch(err){status(err.message||String(err),"error");}};
  }catch(err){$("#paModalBody").innerHTML=`<div class="pa-status error">${esc(err.message||String(err))}</div>`;}
}
function renderMfaEnrollment(e){
  $("#paModalTitle").textContent="Add backup authenticator";
  $("#paModalBody").innerHTML=`<div class="pa-mfa-enroll"><button id="paMfaEnrollBack" class="pa-btn ghost small" type="button">← Cancel setup</button><span class="eyebrow">New backup factor</span><h4>Scan the authenticator QR code</h4><p>Scan the QR code on the independent device, or use the manual setup key, then enter its six-digit code.</p><div class="pa-mfa-enroll-grid"><div id="paMfaEnrollQr" class="pa-mfa-qr-large"></div><div class="pa-mfa-enroll-details"><label class="pa-field"><span>Manual setup key</span><div class="pa-copy-field"><input id="paMfaEnrollSecret" value="${esc(e.secret||"")}" readonly><button id="paMfaCopySecret" class="pa-btn ghost small" type="button">Copy</button></div></label><label class="pa-field"><span>Authenticator code</span><input id="paMfaEnrollCode" inputmode="numeric" maxlength="6"></label><button id="paMfaVerifyNew" class="pa-btn secondary" type="button">Verify authenticator</button></div></div></div>`;
  renderQr($("#paMfaEnrollQr"),e.otpauthUri);$("#paMfaCopySecret").onclick=()=>copy(e.secret||"");$("#paMfaEnrollBack").onclick=openMfaManager;
  $("#paMfaVerifyNew").onclick=async b=>{const button=b.currentTarget;button.disabled=true;try{await api().platformMfaVerify(e.factorId,$("#paMfaEnrollCode").value.trim());status("Backup authenticator added and verified.","success");await openMfaManager();}catch(err){status(err.message||String(err),"error");button.disabled=false;}};
}
async function action(event){
  const close=event.target.closest("[data-modal-close]");if(close){closeModal();return;}
  const jump=event.target.closest("[data-view-jump]");if(jump){setView(jump.dataset.viewJump);return;}
  const b=event.target.closest("[data-action]");if(!b)return;
  const id=b.dataset.id,action=b.dataset.action,t=tenantById(id),r=registrationById(id);
  if(action==="email-refresh"){
    await renderEmailNotifications();
    return;
  }
  if(action==="email-retry"){
    b.disabled=true;
    try{
      await packageApi().retryEmailNotification(id);
      status("The exhausted email has been queued for another bounded delivery attempt.","success");
      await renderEmailNotifications();
    }catch(err){
      status(err?.message||"This email cannot be retried.","error");
      b.disabled=false;
    }
    return;
  }
  if(action==="approve"&&r){openApproval(r);return;}
  if(action==="capacity"&&t){openCapacity(t);return;}
  if(action==="license"&&t){openLicense(t);return;}
  if(action==="billing-price"){openBillingPrice(b.dataset.plan,b.dataset.period);return;}
  if(action==="billing-activate-prices"){openPricingApproval();return;}
  if(action==="billing-addon"){openBillingAddOnPrice(b.dataset.addon);return;}
  if(action==="activation-refresh"){b.disabled=true;await renderBillingConsole();return;}
  if(action==="activation-resend"){
    const order=state.billing?.orders?.find(o=>o.id===b.dataset.order);
    if(!order||!confirm("Resend the same unused code to the verified registered administrator for "+order.school_name+"? No additional payment will be taken."))return;
    b.disabled=true;
    try{
      await api().request("/api/platform/billing/orders/"+encodeURIComponent(order.id)+"/activation-email/"+encodeURIComponent(b.dataset.job)+"/resend",{method:"POST",body:{}});
      status("Resend queued. Check the payment for delivery status.","success");
    }catch(err){status(err?.message||"Resend unavailable. Check payment and code status.","error");}
    await renderBillingConsole();return;
  }
  if(action==="billing-authorize"){openBillingApproval(b.dataset.order);return;}
  if(action==="billing-reissue"){openBillingReissue(b.dataset.order);return;}
  if(action==="billing-reconcile"){
    b.disabled=true;
    try{
      const result=await api().platformReconcileBillingOrder(b.dataset.order);
      const statusValue=String(result?.order?.status||"unknown");
      status(statusValue==="paid_awaiting_approval"
        ?"Payment verified. The paid order is awaiting Super Admin approval."
        :"Provider recheck finished. Current order state: "+statusValue.replaceAll("_"," "),"success");
      await renderBillingConsole();
    }catch(err){
      status(err?.message||"Provider payment recheck could not be completed.","error");
    }finally{b.disabled=false;}
    return;
  }
  if(action==="setup"&&t){openSetup(t);return;}
  if(action==="recovery"&&t){openRecovery(t,b.dataset.request);return;}
  if(action==="delete-tenant"&&t){openDelete(t);return;}
  if(action==="delete-registration"&&r){openDeleteRegistration(r);return;}
  if(action==="status"&&!confirm((b.dataset.next==="active"?"Activate ":"Suspend ")+(t?.school_name||"this school")+"?"))return;
  if(action==="provision"&&!confirm("Run provisioning for "+(t?.school_name||"this school")+"?"))return;
  if(b.closest("#paModal")&&["deny","status","provision"].includes(action))closeModal();
  b.disabled=true;
  try{
    if(action==="deny"&&r){const reason=prompt("Reason for denying this registration");if(reason===null)return;await api().denyRegistration(r.id,reason);}
    if(action==="provision")await api().provisionTenant(id,"complete");
    if(action==="provision-resume")await api().provisionTenant(id,"resume");
    if(action==="status")await api().setTenantStatus(id,b.dataset.next);
    if(action==="refresh-capacity")await api().refreshTenantCapacity(id);
    if(action==="health"){const h=await api().tenantHealth(id);if(workspace){await load(true);workspace.snapshot(h,id);}else openModal("Tenant health",h.health?.healthy?"Healthy":"Review school services");return;}
    if(action==="revoke-license"){const reason=prompt("Reason for revoking this unused authorization code");if(reason===null)return;await api().revokeLicenseAuthorization(id,b.dataset.authorization,reason);}
    if(action==="delete-license"){if(prompt("Type DELETE to permanently remove this revoked authorization")!=="DELETE")return;await api().deleteRevokedLicenseAuthorization(id,b.dataset.authorization);}
    if(action==="release-gate"){const g=await api().runReleaseGate();status(g.ready?"Release gate passed.":"Release gate found conditions requiring attention.",g.ready?"success":"error");}
    if(action==="package-template-upload"){const file=$("#paPackageTemplateFile")?.files?.[0];if(!file)throw new Error("Choose a Neon repository ZIP first.");if(file.size<1024||file.size>48*1024*1024)throw new Error("Template ZIP must be between 1 KB and 48 MB.");if(!confirm("Validate and activate this ZIP for future school packages?"))return;status("Hashing and validating package template…");const hash=await digestFile(file),ticket=await packageApi().packageAction("create_template_upload",{filename:file.name,file_size:file.size});const uploaded=await fetch(ticket.token,{method:"PUT",headers:{"content-type":"application/zip"},body:file});if(!uploaded.ok)throw new Error("R2 template upload failed ("+uploaded.status+")");await packageApi().packageAction("activate_template_upload",{storage_path:ticket.storage_path,filename:file.name,client_validation_receipt:{archive_sha256:hash}});await loadPackages();status("Protected Neon package template activated.","success");return;}
    if(action==="package-generate"){if(!confirm("Generate a new signed package for this tenant? Any previous ready package for the tenant will be revoked."))return;await packageApi().packageAction("generate",{tenant_id:id});await loadPackages();status("Signed tenant package generated in R2.","success");return;}
    if(action==="package-download"){await downloadPlatformPackage(id);return;}
    if(action==="package-revoke"){const reason=prompt("Reason for revocation:","Superseded package");if(reason===null)return;await packageApi().packageAction("revoke",{artifact_id:id,reason});await loadPackages();status("Package revoked.","success");return;}
    if(action==="package-restore"){if(!confirm("Restore this revoked package as the tenant's ready package?"))return;await packageApi().packageAction("restore",{artifact_id:id});await loadPackages();status("Package restored.","success");return;}
    if(action==="package-delete"){if(!confirm("Permanently delete this revoked package object from R2?"))return;await packageApi().packageAction("delete",{artifact_id:id});await loadPackages();status("Revoked package deleted.","success");return;}
    if(action==="package-maintain"){const result=await packageApi().packageAction("repair_package_storage",{});await loadPackages();status(result.ok?"Package R2 reconciliation passed.":"Package reconciliation found missing objects.",result.ok?"success":"error");return;}
    await load(true);if(action!=="release-gate")status("Platform operation completed.","success");
  }catch(err){status(err.message||String(err),"error");}
  finally{b.disabled=false;}
}
function wire(){
  $("#paLogin")?.addEventListener("submit",async e=>{e.preventDefault();authMessage("");const b=e.currentTarget.querySelector('button[type="submit"]');if(cfg.turnstileSiteKey&&!state.turnstileToken){authMessage("Complete the human verification before signing in.");renderTurnstile();return;}b.disabled=true;try{const r=await api().platformLogin($("#paEmail").value.trim(),$("#paPassword").value,state.turnstileToken);state.turnstileToken="";beginMfa(r);}catch(err){authMessage(err.message||String(err));resetTurnstile();}finally{b.disabled=false;}});
  $("#paMfaForm")?.addEventListener("submit",async e=>{e.preventDefault();mfaMessage("");const b=e.currentTarget.querySelector('button[type="submit"]');b.disabled=true;try{const r=await api().platformCompleteMfa(state.mfaChallenge,$("#paMfaCode").value.trim());state.mfaChallenge="";if(Array.isArray(r.recoveryCodes)&&r.recoveryCodes.length){state.pendingSession=r;$("#paRecoveryCodeList").textContent=r.recoveryCodes.join("\n");showAuth("recovery");}else await enter(r);}catch(err){mfaMessage(err.message||String(err));}finally{b.disabled=false;}});
  $("#paMfaBack")?.addEventListener("click",()=>{state.mfaChallenge="";showAuth("login");resetTurnstile();renderTurnstile();});
  $("#paRecoveryContinue")?.addEventListener("click",async()=>{if(!state.pendingSession)return;const s=state.pendingSession;state.pendingSession=null;$("#paRecoveryCodeList").textContent="";await enter(s);});
  $("#paRefresh")?.addEventListener("click",()=>load(true));$("#paSignOut")?.addEventListener("click",async()=>{try{await api().platformLogout();}finally{location.replace("./platform-saas-admin.html");}});
  $("#paMfaManage")?.addEventListener("click",openMfaManager);
  $("#paMobileMenuButton")?.addEventListener("click",toggleMobileDrawer);
  $("#paMobileDrawerBackdrop")?.addEventListener("click",()=>setMobileDrawer(false));
  document.addEventListener("keydown",event=>{if(event.key==="Escape")setMobileDrawer(false);});
  window.addEventListener("resize",()=>{if(window.innerWidth>820)setMobileDrawer(false);},{passive:true});
  $("#paPlatformNav")?.addEventListener("click",event=>{
    const button=event.target.closest("button[data-view]");
    if(!button)return;
    event.preventDefault();
    setView(button.dataset.view);
  });
  $("#paContent")?.addEventListener("click",action);$("#paContent")?.addEventListener("input",filterPlatformTable);$("#paModal")?.addEventListener("click",action);$("#paModal")?.addEventListener("close",()=>$("#paModalBody").innerHTML="");
  window.setInterval(()=>{
    // A focused search should not be destroyed by the periodic refresh.
    if(state.session&&!$("#paModal")?.open&&!document.hidden&&["capacity","tenants"].includes(state.view)&&
       !document.activeElement?.matches?.("input[data-pa-table-query],input[data-pw-search]"))load();
  },30000);
  // A background tab may outlive a session or another tab may switch accounts.
  let checkRevision=0;
  async function confirmPlatformSession(){
    const before=state.session;
    if(!before||document.hidden)return;
    const revision=++checkRevision;
    const panel=$("#paConsole");
    panel.inert=true;
    const timeout=setTimeout(()=>{if(revision===checkRevision&&state.session===before)location.reload()},15000);
    try{
      const current=await api().platformSession();
      if(revision!==checkRevision||state.session!==before)return;
      if(!current?.authenticated||!current.session?.id||!current.user?.id||current.session.id!==before.session?.id||
         current.user?.id!==before.user?.id||Number(current.session?.assuranceLevel)!==2||
         current.platform?.role!=="platform_super_admin"){
        panel.classList.add("hidden");
        location.reload();
        return;
      }
      panel.inert=false;
      if(state.view==="capacity")reconcileCapacitySnapshots().catch(()=>{});
      else if(["tenants","security"].includes(state.view))void load(true);
    }catch{
      if(revision===checkRevision&&state.session===before)location.reload();
    }finally{clearTimeout(timeout)}
  }
  document.addEventListener("visibilitychange",confirmPlatformSession);
  window.addEventListener("pageshow",event=>{if(event.persisted)void confirmPlatformSession()});
}
const workspace=window.EdusentiaPlatformWorkspace?.({
  state,api,packageApi,esc,setView,openModal,closeModal,copy,tenantById,planByCode,registrationById,
  renderBillingConsole,billingGhs,
  mountRenewals:(m,summary)=>window.EdusentiaRenewalCenter?.mount($("#paRenewalPanel"),m,summary,workspace.labelTables)
});
document.addEventListener("click",event=>{
  const b=event.target.closest("[data-pw-reveal]");
  if(!b)return;
  const field=b.closest(".pa-copy-field").querySelector("input");
  field.type=field.type==="password"?"text":"password";
  b.textContent=field.type==="password"?"Reveal":"Hide";
});
wire();boot();
})();