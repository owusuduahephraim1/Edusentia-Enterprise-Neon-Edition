"use strict";
// Developed by Nana K IT Solutions Consult
// Super Admin presentation only. Mutations remain in the authenticated console.
window.EdusentiaPlatformWorkspace = function({
  state, api, packageApi, esc:e, setView, openModal, closeModal, copy, tenantById, planByCode,
  registrationById, renderBillingConsole, mountRenewals, billingGhs
}) {
  const root=document.getElementById("paContent");
  const paths={
    school:"M2 21h20M4 21V10h4v11m8 0V10h4v11M7 10V7l5-3 5 3v3M12 4V1m-2 20v-6h4v6M12 9v2",
    users:"M15 21v-3a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v3m20 0v-3a5 5 0 0 0-4-5M9 3a4 4 0 1 0 .01 0M16 3a4 4 0 0 1 0 8",
    building:"M3 21h18M5 21V3h10v18m0-13h5v13M8 7h.5M12 7h.5M8 11h.5M12 11h.5M8 15h.5M12 15h.5",
    check:"M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M7 12l3 3 7-7",
    clock:"M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2",
    alert:"M10 4 2 18q-1 3 2 3h16q3 0 2-3L14 4q-2-3-4 0M12 9v5m0 3v.2",
    mail:"M2 5h20v14H2zM2 6l10 8 10-8",
    bell:"M3 18h18l-2-4V9a7 7 0 0 0-14 0v5zM10 21q2 2 4 0",
    search:"M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6",
    package:"m12 2 10 5v10l-10 5-10-5V7zM2 7l10 5 10-5M12 12v10M7 4.5l10 5",
    crown:"M3 6l5 5 4-8 4 8 5-5-2 11H5zM5 21h14",
    leaf:"M3 21 15 9M6 18C0 4 13 6 21 3c0 12-4 19-15 15",
    copy:"M9 9h12v12H9zM15 5V3H3v12h2",
    arrow:"M4 12h16m-6-6 6 6-6 6",
    chart:"M3 3v18h18M7 16v-4m5 4V6m5 10V9",
    key:"M15 3a6 6 0 1 1-2 11L6 21H2v-4l7-7a6 6 0 0 1 6-7m2 5h.1"
  };
  const icon=k=>`<svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[k]}"/></svg>`;
  const palette=["blue","green","violet","amber","cyan"];
  const tile=(k,t="blue")=>`<span class="pw-icon ${t}">${icon(k)}</span>`;
  const num=v=>Number(v).toLocaleString("en-GH",{maximumFractionDigits:1});
  const date=(v,time=false)=>v&&Number.isFinite(Date.parse(v))?new Date(v).toLocaleString("en-GB",{timeZone:"Africa/Accra",day:"numeric",month:"short",year:"numeric",...(time?{hour:"numeric",minute:"2-digit",hour12:true}:{})}):"—";
  const label=v=>String(v||"Unknown").replace(/[._-]+/g," ").replace(/^./,c=>c.toUpperCase());
  const colors={active:"green",accepted:"green",healthy:"green",ready:"green",approved:"green",provisioned:"green",completed:"green",suspended:"violet",pending:"amber",sending:"amber",draft:"amber",failed:"red",dead:"red",unhealthy:"red",degraded:"red",expired:"red",denied:"red",revoked:"red"};
  const tag=(v,t=colors[v]||"neutral")=>`<span class="pw-tag ${t}">${e(label(v))}</span>`;
  const button=(txt,attrs,kind="")=>`<button type="button" class="pw-btn ${kind}" ${attrs}>${txt}</button>`;
  const cmd=(txt,key,val="",kind="")=>button(txt,`data-pw="${key}" data-value="${e(val)}"`,kind);
  const jump=(txt,view)=>button(txt,`data-view-jump="${view}"`);
  const action=(txt,key,id="",kind="",attrs="")=>button(txt,`data-action="${key}" data-id="${e(id)}" ${attrs}`,kind);
  const muted=s=>`<small>${e(s)}</small>`;
  const empty=s=>`<div class="pw-empty">${e(s)}</div>`;
  const row=(...items)=>`<div class="pw-line">${items.join("")}</div>`;
  const title=(s,actions="")=>`<div class="pw-heading"><h3>${e(s)}</h3>${actions}</div>`;
  const card=body=>`<section class="pw-card">${body}</section>`;
  const metrics=(...items)=>`<div class="pw-metrics ${items.length===4?"four":""}">${items.map(([name,value,k,t,sub,link])=>`<${link?'button type="button" data-view-jump="'+link+'"':'article'} class="pw-card pw-stat ${t}">${tile(k,t)}<div><span>${e(name)}</span><b>${e(value)}</b>${sub?muted(sub):""}</div></${link?"button":"article"}>`).join("")}</div>`;
  const plan=t=>tag(planByCode(t.plan_code)?.name||t.plan_code,t.plan_code==="professional"?"violet":t.plan_code==="starter"?"green":"amber");
  const schoolCode=t=>t.public_school_code||t.tenant_code||"";
  const school=(t,i=0,sub=schoolCode(t))=>`<div class="pw-school">${tile("school",palette[i%5])}<div><strong>${e(t.school_name||"School")}</strong>${sub?muted(sub):""}</div></div>`;
  const ready=t=>t.database_state==="isolated_ready";
  const used=t=>Number(t.student_active_count||0);
  const limit=t=>t.student_capacity_limit==null?null:Number(t.student_capacity_limit);
  const places=n=>n==null?"Unlimited":num(n);
  const percent=(a,b)=>b>0?a/b*100:0;
  const meter=(a,b)=>`<div class="pw-bar ${a>b?"over":""}"><span style="width:${Math.min(100,Math.max(0,percent(a,b)))}%"></span></div>`;
  function usage(t,count=true){
    const a=used(t),b=limit(t);
    return `<div class="pw-usage">${count?`<strong>${num(a)} / ${places(b)}</strong>`:""}${b==null?muted("No fixed limit"):meter(a,b)+muted(num(percent(a,b))+"% used")}</div>`;
  }
  // Copy values stay outside the visible markup and reset with the view.
  let copies=[],tab="Overview",selectedJob="",mailModel,mailRequest,epoch=0;
  function short(v){
    if(!v)return "—";
    const key=copies.push(String(v))-1;
    return row(`<code>${e(String(v).slice(0,6))}…${e(String(v).slice(-5))}</code>`,cmd(icon("copy")+" Copy","copy",key));
  }
  const filters=new Map();
  function table(headers,rows,opts={}){
    const {key="",search="",pills=[],message="No records yet.",extra=""}=opts;
    const controls=search?`<div class="pw-tools"><label>${icon("search")}<input type="search" aria-label="${e(search)}" placeholder="${e(search)}" maxlength="120" data-pw-search></label>${extra}</div>`:"";
    const tabs=pills.length?`<div class="pw-pills">${pills.map(p=>cmd(label(p)+` <span>${rows.filter(r=>p==="all"||r.status===p).length}</span>`,"filter",p)).join("")}</div>`:"";
    return `<div class="pw-list" data-list="${e(key)}">${controls}${tabs}${rows.length?`<table class="pw-table"><thead><tr>${headers.map(h=>`<th scope="col">${e(h)}</th>`).join("")}</tr></thead><tbody>${rows.map(r=>`<tr data-status="${e(r.status)}">${(r.cells||r).map((v,i)=>`<td data-label="${e(headers[i])}">${v}</td>`).join("")}</tr>`).join("")}</tbody></table>`:empty(message)}${key&&rows.length?'<footer class="pw-pager"></footer>':""}</div>`;
  }
  function filter(list,change={}){
    const key=list.dataset.list;
    const f={query:"",status:"all",page:0,...filters.get(key),...change};
    const input=list.querySelector("input");
    if(input&&input.value!==f.query)input.value=f.query;
    list.querySelectorAll('[data-pw="filter"]').forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.value===f.status)));
    const rows=[...list.querySelectorAll("tbody tr")],size=6;
    const matches=rows.filter(r=>(f.status==="all"||r.dataset.status===f.status)&&r.textContent.toLowerCase().includes(f.query.trim().toLowerCase()));
    f.page=Math.max(0,Math.min(f.page,Math.ceil(matches.length/size)-1));
    filters.set(key,f);
    const start=f.page*size,shown=new Set(matches.slice(start,start+size));
    rows.forEach(r=>r.hidden=!shown.has(r));
    const footer=list.querySelector("footer");
    if(footer)footer.innerHTML=`<span role="status">${matches.length?`${start+1}–${start+shown.size} of ${matches.length}`:"No matching records"}</span>${matches.length>size?row(button("Previous",`data-pw="page" data-value="${f.page-1}" ${start?"":"disabled"}`),button("Next",`data-pw="page" data-value="${f.page+1}" ${start+size>=matches.length?"disabled":""}`)):""}`;
  }
  function paint(html){
    root.innerHTML=`<div class="pw-root">${html}</div>`;
    root.querySelectorAll('[data-list]:not([data-list=""])').forEach(l=>filter(l));
  }
  const more=t=>button("•••",`aria-label="More actions for ${e(t.school_name)}" data-pw="more" data-value="${e(t.tenant_id)}"`);
  function overview(m){
    const tenants=m.tenants||[],active=tenants.filter(t=>t.status==="active");
    const count=tenants.reduce((n,t)=>n+used(t),0);
    const summary=metrics(["Total schools",num(tenants.length),"school","blue","All schools","tenants"],
      ["Active schools",num(active.length),"check","green",num(percent(active.length,tenants.length))+"% of total","tenants"],
      ["Active students",num(count),"users","violet","Recorded usage","capacity"],
      ["Active tenants",num(m.summary?.activeTenants??active.length),"building","amber","Across "+tenants.length+" schools","tenants"]);
    const cards=tenants.map((t,i)=>card(`<div class="pw-between">${school(t,i)}<div class="pw-flags">${plan(t)}${tag(t.status)}</div></div>
      <div class="pw-divider pw-between"><span>Student capacity</span>${limit(t)!=null?muted(num(Math.max(0,limit(t)-used(t)))+" remaining"):""}</div>${usage(t)}
      <div class="pw-end">${cmd("View school "+icon("arrow"),"more",t.tenant_id)}</div>`)).join("");
    const ranking=tenants.slice().sort((a,b)=>used(b)-used(a)).slice(0,5);
    return summary+title("Schools & tenants",jump("View tenants "+icon("arrow"),"tenants"))+
      (cards?`<div class="pw-three">${cards}</div>`:empty("No schools have been set up yet."))+
      `<div class="pw-split">${card(title("Platform usage",tile("chart"))+muted("Active student counts by school")+ranking.map(t=>`<div class="pw-between pw-item"><strong>${e(t.school_name)}</strong><b>${num(used(t))}</b></div>${meter(used(t),count)}`).join(""))}
      ${card(title("Quick insights")+[
        ["health","check",m.releaseGate?.ready?"Release gate ready":"Review release readiness",m.releaseGate?.ready?"green":"amber"],
        ["registrations","school",num(m.summary?.pendingRegistrations||0)+" pending registration"+(m.summary?.pendingRegistrations===1?"":"s"),"blue"],
        ["provisioning","clock",num(m.summary?.failedJobs||0)+" failed setup jobs","violet"]
      ].map(([v,k,txt,t])=>button(tile(k,t)+e(txt)+icon("arrow"),`data-view-jump="${v}"`,"insight")).join("")+action("Run release gate","release-gate"))}</div>`;
  }
  function tenants(m){
    return card(table(["Code","School","Status","Plan","Capacity","Actions"],(m.tenants||[]).map((t,i)=>({status:t.status,cells:[
      `<code>${e(schoolCode(t))}</code>`,school(t,i,t.admin_email),tag(t.status),plan(t),usage(t),
      row(ready(t)?action("Admin setup","setup",t.tenant_id):action("Provision","provision",t.tenant_id),more(t))
    ]})),{key:"tenants",search:"Search by code or school name",pills:["all","active","suspended"]}));
  }
  function details(t){
    const request=state.model.recoveryRequests?.find(r=>r.tenant_id===t.tenant_id);
    const next=t.status==="active"?"suspended":"active";
    openModal("School details",`<div class="pw-root">${school(t)}${row(plan(t),tag(t.status),e(t.admin_email))}
      ${muted("Licence · "+label(t.license_status)+" · "+date(t.license_expires_at))}${usage(t)}
      ${row(...(ready(t)?[action("Admin setup","setup",t.tenant_id),action("Check health","health",t.tenant_id),
        action(request?"Recovery request":"Reset admin access","recovery",t.tenant_id,"",`data-request="${e(request?.id)}"`),action("Set allowance","capacity",t.tenant_id)]:[action("Run provisioning","provision",t.tenant_id)]),
        ["active","suspended"].includes(t.status)?action(next==="active"?"Activate":"Suspend","status",t.tenant_id,"",`data-next="${next}"`):"",
        ready(t)?action("Delete school","delete-tenant",t.tenant_id,"danger"):"")}
      <div id="schoolSettlementReview"></div></div>`);
    const slot=document.getElementById("schoolSettlementReview");
    if(slot&&ready(t))void window.schoolSettlementSetup?.(slot,t.tenant_id);
  }
  function registrations(m){
    const byReg=new Map((m.tenants||[]).map(t=>[t.registration_id,t]));
    const rows=(m.registrations||[]).map((r,i)=>{
      const status=byReg.get(r.id)?.status||r.status;
      return {status,cells:[school(r,i,label(r.institution_type)),`<strong>${e(r.contact_name)}</strong>${muted(r.contact_email)}`,tag(status),date(r.created_at),cmd("Review "+icon("arrow"),"review",r.id,"review")]};
    });
    return card(table(["School","Primary contact","Status","Submitted","Action"],rows,{key:"registrations",search:"Search school, contact or email",pills:["all","pending","active","suspended"]}));
  }
  function review(r){
    const tenant=state.model.tenants?.find(t=>t.registration_id===r.id);
    const controls=r.status==="pending"?row(action("Approve","approve",r.id,"primary"),action("Deny","deny",r.id,"danger")):
      ["denied","rejected","cancelled"].includes(r.status)?action("Delete permanently","delete-registration",r.id,"danger"):tenant?cmd("View school","more",tenant.tenant_id):"";
    openModal("Review registration",`<div class="pw-root">${school(r,0,label(r.institution_type))}${row(tag(r.status),e(date(r.created_at)),e(r.country))}
      <div><strong>${e(r.contact_name)}</strong>${muted(r.contact_email)}${muted(r.contact_phone)}</div>${controls}</div>`);
  }
  function capacity(m){
    const all=m.tenants||[],fixed=all.filter(t=>limit(t)!=null);
    const a=fixed.reduce((n,t)=>n+used(t),0),b=fixed.reduce((n,t)=>n+limit(t),0);
    const summary=card(`<div class="pw-highlight">${tile("users","violet")}<div><span>Licensed places used</span><h2>${num(a)} / ${num(b)}</h2></div>
      <div class="pw-grow">${meter(a,b)}${muted(num(Math.max(0,b-a))+" places remaining")}</div>
      <b class="pw-number">${num(percent(a,b))}%</b></div>${fixed.length!==all.length?muted("Excludes "+(all.length-fixed.length)+" schools without a fixed allowance."):""}`);
    const rows=all.map((t,i)=>[school(t,i),plan(t),places(limit(t)),num(used(t)),limit(t)==null?"Unlimited":num(Math.max(0,limit(t)-used(t))),
      usage(t,false)+muted(date(t.student_capacity_checked_at,true))+(t.student_admissions_blocked?tag("Admissions paused","red"):""),
      row(action("Set allowance","capacity",t.tenant_id),action("Refresh usage","refresh-capacity",t.tenant_id))]);
    return summary+card(table(["School","Plan","Allowed","Used","Remaining","Usage","Actions"],rows,{key:"capacity",search:"Search schools or plans"}));
  }
  function licenceSummary(schools,proposals){
    const days=t=>t.license_expires_at?Math.ceil((Date.parse(t.license_expires_at)-Date.now())/86400000):NaN;
    const due=t=>days(t)<=14;
    const rows=schools.map((t,i)=>{
      const open=proposals.find(p=>p.tenant_id===t.tenant_id&&["approved","draft"].includes(p.status));
      const d=days(t),expired=Date.parse(t.license_expires_at)<Date.now();
      const notice=expired?"Expired":due(t)?`Expires in ${d} day${d===1?"":"s"}`:label(t.license_status);
      return [school(t,i),plan(t),tag(notice,due(t)?"red":colors[t.license_status]),date(t.license_expires_at),e(t.license_period_label||"—"),
        open?tag(open.status):button("Prepare renewal",`data-renewal-action="draft" data-renewal-id="${e(t.tenant_id)}"`,"primary")];
    });
    return metrics(["Active schools",schools.length,"school","green"],["Renewal drafts",proposals.filter(p=>p.status==="draft").length,"mail","violet"],
      ["Expiring soon",schools.filter(t=>due(t)&&Date.parse(t.license_expires_at)>=Date.now()).length,"clock","red","Next 14 days"])+
      card(title("Active school licences")+table(["School","Plan","Status","Expires","Academic period","Actions"],rows,{message:"No active schools are ready for renewal."}));
  }
  function licensing(m){
    const tabs=["Overview","Authorizations","Prices"];
    const auths=(m.planAuthorizations||[]).map((a,i)=>{
      const t=tenantById(a.tenant_id)||{};
      const attrs=`data-authorization="${e(a.id)}"`;
      return [school(t,i),e(label(a.authorization_type)),e(a.from_plan_code&&a.to_plan_code?label(a.from_plan_code)+" → "+label(a.to_plan_code):label(a.to_plan_code||t.plan_code)),`<code>•••• ${e(String(a.code_hint||"").slice(-4))}</code>`,tag(a.status),date(a.expires_at),
        a.status==="issued"?action("Revoke","revoke-license",a.tenant_id,"danger",attrs):a.status==="revoked"?action("Delete permanently","delete-license",a.tenant_id,"danger",attrs):"—"];
    });
    const upgrades=(m.tenants||[]).filter(ready).map((t,i)=>{
      const can=(m.plans||[]).some(p=>p.active!==false&&Number(p.sort_order)>Number(planByCode(t.plan_code)?.sort_order||0));
      return [school(t,i),plan(t),t.requires_paid_activation&&t.license_status==="pending_activation"?tag("Awaiting paid activation","amber"):tag(t.license_status),date(t.license_expires_at),can?action("Plan upgrade","license",t.tenant_id):"Highest plan"];
    });
    paint(`<div class="pw-tabs">${tabs.map(v=>cmd(v,"tab",v)).join("")}</div>
      <div data-panel="Overview" id="paRenewalPanel" class="pw-stack">Loading renewal proposals…</div>
      <div data-panel="Authorizations" class="pw-stack">
        ${card(title("Licence authorizations")+muted("Reveal and copy a new code when it is issued. Only its last characters are retained for display.")+
        table(["School","Type","Plan","Code","Status","Expires","Actions"],auths,{key:"codes",search:"Search authorizations"}))}
        ${card(title("School licences & upgrades")+table(["School","Plan","Licence","Expires","Actions"],upgrades,{key:"upgrades",search:"Search schools"}))}
        <div id="pwOrders"></div>
      </div><div data-panel="Prices" class="pw-stack"><div id="paBillingPanel">Loading prices…</div></div>`);
    showTab(tab);
    mountRenewals(m,licenceSummary);
    void renderBillingConsole();
  }
  function showTab(v){
    tab=v;
    root.querySelectorAll("[data-panel]").forEach(p=>p.hidden=p.dataset.panel!==v);
    root.querySelectorAll('[data-pw="tab"]').forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.value===v)));
  }
  function labelTables(container){
    for(const table of container.querySelectorAll("table.pa-table")){
      const names=[...table.querySelectorAll("thead th")].map(el=>el.textContent);
      for(const row of table.querySelectorAll("tbody tr")){
        [...row.cells].forEach((td,i)=>td.dataset.label=names[i]||"");
      }
    }
  }
  function billingReady(shell){
    labelTables(shell);
    const orders=root.querySelector("#pwOrders");
    if(orders&&shell.isConnected&&shell.firstElementChild)orders.replaceChildren(shell.firstElementChild);
  }
  const bell=document.createElement("button");
  bell.type="button";bell.id="pwBell";
  bell.addEventListener("click",()=>setView("notifications"));
  document.querySelector(".pa-top-actions").prepend(bell);
  const navIcon=document.querySelector('[data-view="notifications"] .pa-nav-icon');
  function badge(jobs){
    const n=jobs.filter(j=>j.status==="dead").length;
    const html=icon("bell")+(n?`<b>${n}</b>`:"");
    bell.innerHTML=html;navIcon.innerHTML=html;
    bell.setAttribute("aria-label","Email notifications"+(n?", "+n+" need attention":""));
  }
  badge([]);
  function mailbox(m,force=false){
    if(mailModel!==m||force){
      mailModel=m;
      const request=Promise.resolve().then(()=>packageApi().emailNotifications()).then(r=>r.jobs||[]);
      mailRequest=request;
      request.then(jobs=>{if(request===mailRequest)badge(jobs);},()=>{if(request===mailRequest)badge([]);});
    }
    return mailRequest;
  }
  const attempts=n=>num(n||0)+(Number(n)===1?" attempt":" attempts");
  async function notifications(force=true){
    const ticket=++epoch;
    paint(card("Loading email deliveries…"));
    const refresh=cmd("Refresh deliveries","email");
    try{
      const jobs=await mailbox(state.model,force);
      if(ticket!==epoch||state.view!=="notifications")return;
      const count=(...states)=>jobs.filter(j=>states.includes(j.status)).length;
      const rows=jobs.map((j,i)=>[school(j,i,""),row(tile("mail","violet"),e(label(j.event_type))),e(j.recipient_email)+muted(label(j.recipient_role)),
        j.status==="dead"?row(tag("Needs attention","red"),action("Retry delivery","email-retry",j.id)):tag(j.status),
        j.accepted_at?date(j.accepted_at,true):"—"+muted("Queued "+date(j.created_at,true)),attempts(j.attempts)]);
      paint(metrics(["Provider accepted",count("accepted"),"check","green"],["Awaiting dispatch",count("pending","sending"),"clock","amber"],["Needs attention",count("dead"),"alert","red"])+
        card(table(["School","Event","Recipient","Status","Sent","Attempts"],rows,{key:"email",search:"Search by school, event or recipient",extra:refresh,message:"No emails have been queued."})+
          muted("Latest 100 messages. Provider acceptance does not confirm inbox delivery.")));
    }catch{
      if(ticket===epoch&&state.view==="notifications")paint(card(empty("Email history is unavailable.")+refresh));
    }
  }
  const stages={queued:"Waiting for setup",database_create:"Create database",tenant_initialize:"Set up school",release_verify:"Verify release",ready:"Ready",failed:"Setup failed"};
  function provisioning(m){
    const jobs=m.jobs||[];
    if(!jobs.length)return card(empty("No school setup jobs yet."));
    const current=jobs.find(j=>j.id===selectedJob)||jobs[0];
    const tenant=tenantById(current.tenant_id);
    const queue=jobs.map((j,i)=>{
      const t=tenantById(j.tenant_id),done=t&&ready(t);
      const run=t&&!done&&["queued","failed","ready"].includes(j.status);
      return `<article class="pw-job ${j===current?"selected":""}">
        <button type="button" class="pw-pick" data-pw="job" data-value="${e(j.id)}" aria-pressed="${j===current}">${school(t||{},i)}
          ${row(tag(done&&j.status==="ready"?"provisioned":j.status),done&&t.last_health_status?tag(t.last_health_status):"",muted("Stage · "+(stages[j.stage]||label(j.stage))),muted(attempts(j.attempts)))}</button>
        ${run?action(j.status==="failed"?"Resume setup":"Run provisioning",j.status==="failed"?"provision-resume":"provision",j.tenant_id,"primary"):t?cmd("View school","more",t.tenant_id):""}</article>`;
    }).join("");
    const events=(m.events||[]).filter(x=>x.tenant_id&&x.tenant_id===current.tenant_id);
    const initialized=tenant&&ready(tenant)&&current.status==="ready";
    const confirmed=re=>events.some(x=>re.test(x.event_type)&&!/failed|cancelled|rejected/.test(x.event_type));
    const steps=[["Create tenant",initialized||confirmed(/tenant_created|tenant_ready/)],["Create admin",initialized||confirmed(/admin_created|admin_setup_completed/)],
      ["Seed academic periods",confirmed(/academic_periods_seeded/)],["Send welcome email",confirmed(/welcome_email_(sent|accepted)/)]];
    const log=[[date(current.updated_at,true),e(stages[current.stage]||label(current.stage)),tag(current.status)],
      ...events.map(x=>[date(x.created_at,true),e(label(x.event_type)),tag(/failed/.test(x.event_type)?"failed":"Recorded")])];
    return `<div class="pw-split">${card(title("Provisioning queue")+`<div class="pw-scroll">${queue}</div>`)}
      ${card(title("Provisioning steps")+muted(tenant?.school_name)+steps.map(([name,done])=>`<div class="pw-item pw-line">${tile(done?"check":"clock",done?"green":"neutral")}<div><strong>${name}</strong>${muted(done?"Completed":"Awaiting confirmation")}</div></div>`).join(""))}</div>`+
      card(title("Provisioning log")+table(["Time","Step","Status"],log,{key:"events"}));
  }
  async function plans(m){
    const ticket=epoch,items=m.plans||[];
    const max=(p,k)=>places(p.limits?.[k]);
    function view(prices){
      const cards=items.map(p=>{
        const pro=p.code==="professional",rates=prices?.filter(x=>x.plan_code===p.code&&x.enabled);
        const price=rates?.length?rates.map(x=>`<div class="pw-price">${e(billingGhs(x.amount_minor))} ${muted(x.period_type==="academic_year"?"per academic year":"per term")}</div>`).join(""):muted(prices?"No active price":prices===null?"Price unavailable":"Loading prices…");
        return `<article class="pw-card pw-plan ${pro?"popular":""}">${pro?'<span class="pw-ribbon">★ Most popular</span>':""}
          ${row(tile(pro?"crown":p.code==="starter"?"leaf":"building",pro?"violet":p.code==="starter"?"blue":"amber"),`<h3>${e(p.name)}</h3>`,tag(p.active?"active":"inactive"))}
          ${muted(p.description)}<div class="pw-divider pw-between"><div>${muted("Code")}<strong>${e(p.code)}</strong></div><div>${muted("Billing")}<strong>${e(label(p.billing_cycle))}</strong></div></div>
          ${price}${tag(max(p,"max_students")+" students","blue")}
          ${prices?cmd("Edit","edit",p.code,pro?"primary":""):muted(prices===null?"Refresh to retry editing.":"")}</article>`;
      }).join("");
      const flags=[...new Set(items.flatMap(p=>Object.keys(p.feature_flags||{})))].filter(k=>items.some(p=>typeof p.feature_flags?.[k]==="boolean"));
      const rows=[["Students",...items.map(p=>max(p,"max_students"))],["Teacher accounts",...items.map(p=>max(p,"max_teachers"))],
        ...flags.map(k=>[e(label(k)),...items.map(p=>p.feature_flags?.[k]===true?'<span class="pw-yes" aria-label="Included">✓</span>':"—")])];
      paint(cards?`<div class="pw-three pw-plans">${cards}</div>`+card(title("Plan comparison")+table(["Feature",...items.map(p=>p.name)],rows)):empty("No plans configured."));
    }
    view();
    try{
      const result=await api().platformBillingOverview();
      if(ticket===epoch&&state.view==="plans"){state.billing=result;view(result.prices||[]);}
    }catch{if(ticket===epoch&&state.view==="plans")view(null);}
  }
  function editPlan(code){
    const p=planByCode(code);
    if(!p)return;
    openModal("Edit "+p.name,`<div class="pw-root">${muted("Select a billing period to prepare a price draft. Approve revisions in Licensing under Prices.")}
      ${["academic_term","academic_year"].map(period=>button("Edit "+label(period).toLowerCase()+" price",`data-action="billing-price" data-plan="${e(code)}" data-period="${period}"`)).join("")}
      ${cmd("Review prices","prices")}</div>`);
  }
  function packages(m){
    const p=state.packageModel,templates=p.templates||[],a=templates.find(t=>t.active);
    const bytes=t=>num(t.file_size)+" bytes";
    const activated=t=>date(t.activated_at||t.uploaded_at||t.created_at,true);
    const active=`<section class="pw-card pw-feature"><div class="pw-highlight">${tile("package","violet")}<div class="pw-grow">
      ${a?`${row(tag("active"),"School template")}<h2>${e(a.package_version)}</h2>${row("SHA-256",short(a.sha256),e(bytes(a)))}`:"No active template"}</div>
      <div>${muted("Signing identity")}<strong>${p.signing_configured?"Configured":"Awaiting setup"}</strong>${muted(num((p.reconciliation||[]).filter(x=>x.status!=="resolved").length)+" storage issues")}</div></div></section>`;
    const controls=card(row('<label class="pw-grow">Template ZIP · 1 KB to 48 MB<input type="file" id="paPackageTemplateFile" accept=".zip,application/zip"></label>',
      action("Validate and activate","package-template-upload","","primary"),action("Reconcile R2","package-maintain")));
    const history=table(["Version","Size","Status","Activated"],templates.map(t=>[e(t.package_version),bytes(t),tag(t.active?"active":"Superseded"),activated(t)]),{key:"versions",search:"Search versions"});
    const generated=(p.artifacts||[]).map((a,i)=>[school(a,i),e(a.package_version),tag(a.status),short(a.sha256),short(a.signing_key_id),date(a.generated_at,true),num(a.download_count||0),
      a.status==="ready"?row(action("Download","package-download",a.id),action("Revoke","package-revoke",a.id,"danger")):
      a.status==="revoked"?row(action("Restore","package-restore",a.id),action("Delete","package-delete",a.id,"danger")):"—"]);
    return active+controls+card(title("Package history")+history)+
      card(title("Generate school package")+table(["School","Plan","Status","Action"],(m.tenants||[]).map((t,i)=>[school(t,i),plan(t),tag(t.status),action("Generate package","package-generate",t.tenant_id)]),{key:"generate",search:"Search schools"}))+
      card(title("Generated packages")+table(["School","Version","Status","SHA-256","Signing key","Generated","Downloads","Actions"],generated,{key:"generated",search:"Search generated packages"}))+
      card(title("Signing identity")+table(["Key","Fingerprint","Status"],(p.signing_keys||[]).map(k=>[short(k.key_id),short(k.public_fingerprint),tag(k.active?"active":"inactive")])));
  }
  function serviceChecks(h){
    let s=h.services;
    if(typeof s==="string"){try{s=JSON.parse(s);}catch{s=[];}}
    const services=Array.isArray(s)?s:[];
    return ["database","storage","release"].map(k=>{
      const ok=services.find(x=>x?.service===k)?.healthy??s?.[k]?.healthy??s?.[k];
      return {k,ok};
    });
  }
  function checks(h){
    const list=serviceChecks(h);
    const healthy=list.every(x=>x.ok===true);
    return (healthy?muted("All services healthy"):"")+row(...list.map(({k,ok})=>{
      return tag(label(k)+(ok===true?" ✓":ok===false?" failed":" unchecked"),ok===true?"green":ok===false?"red":"neutral");
    }));
  }
  function health(m){
    const g=m.releaseGate,c=g?.checks||{};
    const release=card(`<div class="pw-highlight">${tile(g?.ready?"check":"alert",g?.ready?"green":"amber")}<div class="pw-grow">
      ${muted("Release gate")}<h2>${g?g.ready?"Ready":"Attention required":"Awaiting evaluation"}</h2>${muted("Release "+(g?.release_version||"—")+" · "+(g?.tenant_release_code||""))}</div>
      ${[["Unhealthy",c.unhealthy_tenants],["Stale",c.stale_tenant_health],["Failed",c.failed_provisioning_jobs]].map(([s,n])=>`<div><b class="pw-number">${n==null?"—":num(n)}</b>${muted(s)}</div>`).join("")}${action("Run release gate","release-gate","","primary")}</div>`);
    const latest=new Map(),history=m.tenantHealth||[],tenants=(m.tenants||[]).filter(ready);
    for(const h of history)if(!latest.has(h.tenant_id)||Date.parse(latest.get(h.tenant_id).checked_at)<Date.parse(h.checked_at))latest.set(h.tenant_id,h);
    const records=tenants.map(t=>{
      const h=latest.get(t.tenant_id);
      if(h)return serviceChecks(h).some(x=>x.ok===false)?{...h,healthy:false}:h;
      return {healthy:t.last_health_status==="healthy"?true:["degraded","unhealthy"].includes(t.last_health_status)?false:null,checked_at:t.last_health_checked_at};
    });
    const green=records.filter(h=>h.healthy===true).length,red=records.filter(h=>h.healthy===false).length;
    const result=h=>h.healthy===true?tag("healthy"):h.healthy===false?tag("unhealthy"):tag("Unchecked");
    const rows=tenants.map((t,i)=>{
      const h=records[i];
      return [school(t,i),result(h)+checks(h),date(h.checked_at,true),action("Check health","health",t.tenant_id)];
    });
    const ring=`<div class="pw-ring" style="--green:${percent(green,records.length)}%;--red:${percent(green+red,records.length)}%"><strong>${green}</strong></div>`;
    const summary=card(title("Overview")+ring+row(tag("Healthy","green"),num(green))+row(tag("Unhealthy","red"),num(red))+row(tag("Unchecked"),num(records.length-green-red)));
    const logs=history.map((h,i)=>[tenantById(h.tenant_id)?school(tenantById(h.tenant_id),i):short(h.tenant_id),result(h),checks(h),date(h.checked_at,true)]);
    const removed=(m.deletionJobs||[]).map((j,i)=>[school(j,i),tag(j.status),j.database_deleted_at?"Deleted":"Pending",j.r2_deleted_at?"Deleted":"Pending",date(j.created_at,true)]);
    return release+`<div class="pw-split health">${card(title("Tenant health")+table(["School","Services","Checked","Actions"],rows,{key:"health",search:"Search schools or services"}))}${summary}</div>`+
      card(title("Check history")+`<div class="pw-scroll">${table(["School","Status","Services","Checked"],logs,{key:"history"})}</div>`)+
      card(title("Permanent deletion jobs")+`<div class="pw-scroll">${table(["School","Status","Database","Storage","Created"],removed,{key:"deletion"})}</div>`);
  }
  function snapshot(r,id){
    const h=r.health||{};
    const latest=state.model.tenantHealth?.find(x=>x.tenant_id===id);
    openModal("School health",`<div class="pw-root">${school(tenantById(id)||r.tenant||{})}
      ${checks(latest||{services:{database:h.ok,release:h.releaseHealthy}})}
      ${muted(latest?"Checked "+date(latest.checked_at,true):"Storage status awaits a new check.")}</div>`);
  }
  function render(m){
    epoch++;copies=[];
    if(state.view==="notifications")return notifications(true);
    if(mailModel!==m)mailbox(m);
    if(state.view==="licensing")return licensing(m);
    if(state.view==="plans")return plans(m);
    const view={overview,tenants,registrations,capacity,provisioning,packages,health}[state.view];
    paint((view||overview)(m));
  }
  root.addEventListener("input",ev=>{
    if(ev.target.matches("[data-pw-search]"))filter(ev.target.closest("[data-list]"),{query:ev.target.value,page:0});
  });
  function click(ev){
    const b=ev.target.closest("[data-pw]");
    if(!b)return;
    const {pw,value:v}=b.dataset,list=b.closest("[data-list]");
    switch(pw){
      case "filter":filter(list,{status:v,page:0});break;
      case "page":filter(list,{page:Number(v)});list.scrollIntoView({block:"start"});break;
      case "tab":showTab(v);break;
      case "more":if(tenantById(v))details(tenantById(v));break;
      case "review":if(registrationById(v))review(registrationById(v));break;
      case "edit":editPlan(v);break;
      case "prices":closeModal();tab="Prices";setView("licensing");break;
      case "copy":void copy(copies[Number(v)]);break;
      case "email":void notifications();break;
      case "job":selectedJob=v;{
        const top=root.querySelector(".pw-scroll").scrollTop;
        paint(provisioning(state.model));
        root.querySelector(".pw-scroll").scrollTop=top;
        root.querySelector('.pw-pick[aria-pressed="true"]')?.focus({preventScroll:true});
      }break;
    }
  }
  root.addEventListener("click",click);
  document.getElementById("paModal").addEventListener("click",click);
  document.getElementById("paConsole").classList.add("pw-ready");
  return {render,notifications,billingReady,snapshot,labelTables};
};
