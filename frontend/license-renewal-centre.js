// Production-safe Platform Super Administrator renewal planning.
// This client NEVER stores codes, creates payments, or updates licences.
// The master RPCs independently check the authenticated platform admin.
(()=>{
"use strict";
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const fmt=v=>{if(!v)return "—";const d=new Date(v);return Number.isNaN(d.getTime())?"—":d.toLocaleString("en-GH",{dateStyle:"medium",timeStyle:"short"});};
const day=v=>{const d=new Date(v);return Number.isNaN(d.getTime())?"":d.toISOString().slice(0,10);};
const iso=(s,end=false)=>new Date(s+(end?"T23:59:59.999Z":"T00:00:00.000Z")).toISOString();
const statusTag=s=>`<span class="pa-badge ${esc(s)}">${esc(s)}</span>`;
const state={root:null,tenants:[],audit:[],proposals:[]};
const actions={
  load:"refresh",draft:"draft",approve:"approve",cancel:"cancel",issue:"issue",close:"close",copy:"copy"
};
function daysLeft(t){const v=new Date(t.license_expires_at).getTime();return Number.isFinite(v)?Math.ceil((v-Date.now())/86400000):null;}
function issuanceReady(p){
  const start=new Date(p.starts_at).getTime(),end=new Date(p.expires_at).getTime(),now=Date.now();
  return p.status==="approved"&&Number.isFinite(start)&&Number.isFinite(end)&&now>=start-48*3600000&&now<=end;
}
function button(action,id,label,kind="secondary",disabled=false){
  return `<button type="button" class="pa-btn ${kind} small" data-renewal-action="${action}" data-renewal-id="${esc(id)}" ${disabled?"disabled":""}>${esc(label)}</button>`;
}
function render(){
  const root=state.root;if(!root)return;
  const schools=state.tenants.filter(t=>t.status==="active"&&t.database_state==="isolated_ready");
  const caution=schools.filter(t=>{const d=daysLeft(t);return d!==null&&d<=14;});
  const pending=state.proposals.filter(p=>p.status==="approved");
  const prepared=state.proposals.filter(p=>p.status==="draft");
  const schoolRows=schools.map(t=>{
    const days=daysLeft(t),notice=days===null?"Unknown expiry":days<0?"Expired":days<=14?"Expires in "+days+" day(s)":"Active";
    const open=state.proposals.find(p=>p.tenant_id===t.tenant_id&&["draft","approved"].includes(p.status));
    return `<tr><td><strong>${esc(t.school_name)}</strong><br><code>${esc(t.public_school_code||t.tenant_code)}</code></td>
      <td>${esc(t.plan_code)}</td><td>${fmt(t.license_expires_at)}<br><small>${esc(notice)}</small></td>
      <td>${open?statusTag(open.status):button("draft",t.tenant_id,"Prepare renewal")}</td></tr>`;
  });
  const proposalRows=state.proposals.map(p=>{
    let controls="";
    if(p.status==="draft")controls=button("draft",p.tenant_id,"Edit draft")+button("approve",p.id,"Approve terms")+button("cancel",p.id,"Cancel","ghost");
    if(p.status==="approved")controls=issuanceReady(p)?button("issue",p.id,"Issue one-time code")+button("cancel",p.id,"Cancel","ghost"):
      '<span class="muted">Issuance available from '+esc(fmt(new Date(new Date(p.starts_at).getTime()-48*3600000)))+'</span> '+button("cancel",p.id,"Cancel","ghost");
    if(p.status==="issued")controls='<span class="muted">Code '+esc(p.authorization_status||"issued")+', expires '+esc(fmt(p.code_valid_until))+'</span>';
    return `<tr><td><strong>${esc(p.school_name)}</strong><br><code>${esc(state.tenants.find(t=>t.tenant_id===p.tenant_id)?.public_school_code||p.tenant_code)}</code></td>
      <td>${esc(p.plan_code)} · ${esc(p.period_label)}</td>
      <td>${fmt(p.starts_at)}<br><small>to ${fmt(p.expires_at)}</small></td>
      <td>${Number(p.grace_days)} day(s)</td><td>${statusTag(p.status)}</td>
      <td><div class="pa-actions">${controls}</div></td></tr>`;
  });
  const relevant=state.audit.filter(a=>String(a.action||"").startsWith("platform.licence.renewal_")).slice(0,8);
  const auditRows=relevant.map(a=>`<tr><td>${esc(a.action.replace("platform.licence.","").replaceAll("_"," "))}</td><td>${fmt(a.created_at)}</td><td><code>${esc(String(a.target_id||"").slice(0,8))}…</code></td></tr>`);
  const table=(names,rows,label)=>`<div class="pa-health-scroll" role="region" tabindex="0" aria-label="${esc(label)}"><table class="pa-table"><thead><tr>${names.map(n=>`<th scope="col">${esc(n)}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>`;
  root.innerHTML=`${state.summary?state.summary(schools,state.proposals):""}<section class="pa-panel pa-renewal-centre" aria-label="Licence Renewal Management Centre">
    <header class="pa-panel-head"><div><h4>Licence Renewal Management Centre</h4>
      <small>Prepare draft, approve exact coverage, issue a short-lived code, then arrange school MFA redemption.</small></div>
      <span class="pa-badge ${caution.length?"warning":"active"}">${caution.length} expiring soon</span></header>
    <div class="pa-panel-body">
      ${state.summary?"":`<div class="pa-metric-grid">
        <div class="pa-metric"><span>Active schools</span><strong>${schools.length}</strong></div>
        <div class="pa-metric"><span>Renewal drafts</span><strong>${prepared.length}</strong></div>
        <div class="pa-metric"><span>Approved, awaiting code</span><strong>${pending.length}</strong></div>
      </div>`}
      <div class="pa-info warning"><strong>Licence protection</strong><span>Saving or approving a draft never changes the current licence or collects a payment. One-time codes expire after 72 hours and may be issued only within 48 hours of coverage start. The school administrator must redeem using MFA.</span></div>
      ${state.summary?"":`<h5>Active school licences</h5>
      ${schoolRows.length?table(["School","Plan","Expires","Renewal"],schoolRows,"Active school licences"):'<p class="muted">No active school licence is ready for renewal.</p>'}`}
      <h5 style="margin-top:20px">Saved renewal proposals</h5>
      ${proposalRows.length?table(["School","Approved plan","Coverage","Grace","Status","Actions"],proposalRows,"Saved renewal proposals"):'<p class="muted">No renewal proposals have been saved.</p>'}
      <h5 style="margin-top:20px">Recent renewal history</h5>
      ${auditRows.length?table(["Event","Time","Proposal"],auditRows,"Recent renewal history"):'<p class="muted">No renewal events have been recorded.</p>'}
    </div></section>
    <dialog id="paRenewalDialog" class="pa-modal"><section class="pa-modal-card">
      <header><h3 id="paRenewalDialogTitle">Licence renewal</h3>
        <button type="button" class="pa-modal-close" data-renewal-action="close" aria-label="Close">×</button></header>
      <div id="paRenewalDialogContent" class="pa-modal-body"></div>
    </section></dialog>`;
  state.labelTables?.(root);
}
function showModal(title,body){
  const d=state.root?.querySelector("#paRenewalDialog");if(!d)return;
  d.querySelector("#paRenewalDialogTitle").textContent=title;
  d.querySelector("#paRenewalDialogContent").innerHTML=body;
  d.onclose=()=>{d.querySelector("#paRenewalDialogContent").replaceChildren();};
  d.showModal();
}
function closeModal(){const d=state.root?.querySelector("#paRenewalDialog");if(d?.open)d.close();}
async function reload(root=state.root){
  try{
    const response=await window.EdusentiaApi.platformRenewalProposals();
    if(root!==state.root)return;
    state.proposals=Array.isArray(response.proposals)?response.proposals:[];
    render();
  }catch(err){
    if(root!==state.root)return;
    root.innerHTML='<section class="pa-panel"><div class="pa-panel-body"><div class="pa-info warning"><strong>Renewal Centre unavailable</strong><span>'+esc(err?.message||"Protected renewal service not ready. No licence changes made.")+'</span></div></div></section>';
  }
}
function prepare(t){
  const active=state.proposals.find(p=>p.tenant_id===t.tenant_id&&p.status==="approved");
  if(active){alert("This renewal has already been approved. Cancel it with an audit reason before revising its coverage.");return;}
  const draft=state.proposals.find(p=>p.tenant_id===t.tenant_id&&p.status==="draft");
  const numbered=Number(String(t.license_period_label||"Term 1").match(/^Term ([1-3])$/)?.[1]||1);
  const suggested=draft?.period_label||(numbered===3?"Term 1":"Term "+(numbered+1));
  const periodType=draft?.period_type||"academic_term",grace=Number(draft?.grace_days??t.license_grace_days??0);
  const graceChoices=[0,7,14,30,60].map(n=>`<option value="${n}" ${n===grace?"selected":""}>${n} day(s)</option>`).join("");
  showModal("Save a licence renewal draft",`<div class="pa-modal-summary"><strong>${esc(t.school_name)}</strong><span>${esc(t.public_school_code||t.tenant_code)} · current plan: ${esc(t.plan_code)} · expires ${fmt(t.license_expires_at)}</span></div>
    <div class="pa-info warning"><strong>Draft only</strong><span>No code is created. Enter the school-approved coverage end, never assume a 120-day term or the 14-day grace default.</span></div>
    <form id="paRenewalForm" class="pa-form">
      <label class="pa-field"><span>Renewal plan</span><input name="planCode" value="${esc(t.plan_code)}" readonly></label>
      <label class="pa-field"><span>Period type</span><select name="periodType"><option value="academic_term" ${periodType==="academic_term"?"selected":""}>Academic Term</option><option value="academic_year" ${periodType==="academic_year"?"selected":""}>Academic Year</option></select></label>
      <label class="pa-field"><span>Period name</span><input name="periodLabel" maxlength="80" minlength="3" required value="${esc(suggested)}"></label>
      <div class="pa-form-grid"><label class="pa-field"><span>Coverage starts</span><input name="startsAt" type="date" value="${esc(draft?day(draft.starts_at):day(t.license_expires_at))}" required></label>
        <label class="pa-field"><span>Coverage ends (calendar-confirmed)</span><input name="expiresAt" type="date" value="${esc(draft?day(draft.expires_at):"")}" required></label></div>
      <label class="pa-field"><span>Grace period</span><select name="graceDays" required>${graceChoices}</select></label>
      <label class="pa-field"><span>Commercial approval note</span><textarea name="reason" minlength="10" maxlength="500" required>${esc(draft?.reason||"")}</textarea></label>
      <div class="pa-modal-actions"><button class="pa-btn ghost" type="button" data-renewal-action="close">Cancel</button><button class="pa-primary" type="submit">Save draft only</button></div>
    </form>`);
}
async function onClick(event){
  const button=event.target.closest("[data-renewal-action]");if(!button)return;
  event.preventDefault();event.stopPropagation();
  const act=button.dataset.renewalAction,id=button.dataset.renewalId;
  if(act==="close"){closeModal();if(state.codeJustIssued){state.codeJustIssued=false;await reload();}return;}
  if(act==="copy"){
    const value=state.root?.querySelector("#paRenewalPlainCode")?.value;
    try{if(value)await navigator.clipboard.writeText(value);}catch{alert("Copy was unavailable. Select the code field to copy it manually.");}
    return;
  }
  const p=state.proposals.find(p=>p.id===id);
  const t=state.tenants.find(t=>t.tenant_id===id);
  if(act==="draft"&&t){selectDraft(t);return;}
  if(!p)return;
  button.disabled=true;
  try{
    if(act==="approve"){
      if(!confirm("Approve this exact renewal for "+p.school_name+"?\n"+p.plan_code+" / "+p.period_label+"\n"+fmt(p.starts_at)+" through "+fmt(p.expires_at)+"\nGrace "+p.grace_days+" days\n\nNo code or licence change will occur."))return;
      await window.EdusentiaApi.approveLicenseRenewalProposal(id);
      await reload();return;
    }
    if(act==="cancel"){
      const reason=prompt("Enter a reason for cancelling this unissued renewal (8 or more characters):");
      if(reason===null)return;
      if(reason.trim().length<8){alert("A reason of at least eight characters is required.");return;}
      await window.EdusentiaApi.cancelLicenseRenewalProposal(id,reason.trim());
      await reload();return;
    }
    if(act==="issue"){
      if(!issuanceReady(p)){alert("Code issuance is not permitted outside the final 48-hour window.");return;}
      if(!confirm("Issue a single-use code for "+p.school_name+"?\nIt expires in 72 hours. This cannot be undone by closing the dialog. It will NOT change the school licence or initiate payment."))return;
      const result=await window.EdusentiaApi.issueApprovedLicenseRenewal(id);
      showModal("One-time code issued",`<div class="pa-info warning"><strong>Private one-time delivery</strong><span>Code expires ${fmt(result.validUntil)}. Copy now; only its hash is retained. The School System Administrator must redeem using MFA after the approved coverage starts.</span></div>
        <label class="pa-field"><span>Renewal authorization code</span><div class="pa-copy-field"><input type="password" autocomplete="off" readonly id="paRenewalPlainCode" value="${esc(result.authorizationCode||"")}"><button type="button" class="pa-btn secondary" data-pw-reveal>Reveal</button><button type="button" class="pa-btn secondary" data-renewal-action="copy">Copy</button></div></label>
        <div class="pa-modal-actions"><button type="button" class="pa-btn ghost" data-renewal-action="close">Done</button></div>`);
      state.codeJustIssued=true;
    }
  }catch(err){alert(err?.message||"The protected renewal action failed. No other change was attempted.");}
  finally{button.disabled=false;}
}
async function onSubmit(event){
  if(event.target?.id!=="paRenewalForm")return;
  event.preventDefault();event.stopPropagation();
  const form=event.target,button=form.querySelector('button[type="submit"]');
  const v=Object.fromEntries(new FormData(form));
  const t=state.tenants.find(t=>t.tenant_id===state.selectedTenant);
  if(!t){alert("Select a valid school.");return;}
  const start=new Date(String(v.startsAt)+"T00:00:00.000Z"),end=new Date(String(v.expiresAt)+"T23:59:59.999Z");
  if(!Number.isFinite(start.getTime())||!Number.isFinite(end.getTime())||end<=start){alert("Use valid chronological coverage dates.");return;}
  button.disabled=true;
  try{
    await window.EdusentiaApi.saveLicenseRenewalProposal({
      tenantId:t.tenant_id,planCode:t.plan_code,periodType:v.periodType,
      periodLabel:String(v.periodLabel||"").trim(),startsAt:start.toISOString(),expiresAt:end.toISOString(),
      graceDays:Number(v.graceDays),reason:String(v.reason||"").trim()
    });
    closeModal();await reload();
  }catch(err){alert(err?.message||"Renewal draft was not saved.");}
  finally{button.disabled=false;}
}
async function mount(root,model,summary,labelTables){
  if(!root)return;
  // Reopening or refreshing Licensing must not bind duplicate action handlers.
  // In particular, code-issuance clicks must never be dispatched twice.
  if(state.boundRoot!==root){
    state.boundRoot?.removeEventListener("click",onClick);
    state.boundRoot?.removeEventListener("submit",onSubmit);
    root.addEventListener("click",onClick);
    root.addEventListener("submit",onSubmit);
    state.boundRoot=root;
  }
  state.summary=summary;state.labelTables=labelTables;
  state.root=root;state.tenants=model?.tenants||[];state.audit=model?.auditEvents||[];state.codeJustIssued=false;
  await reload(root);
}
// The selected tenant is transient state, never stored outside this view.
const oldPrepare=prepare;
function selectDraft(t){state.selectedTenant=t.tenant_id;oldPrepare(t);}
window.EdusentiaRenewalCenter={mount};
})();
