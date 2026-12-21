(() => {
  "use strict";
  const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const currency=n=>new Intl.NumberFormat("en-GH",{style:"currency",currency:"GHS"}).format(Number(n||0)/100);
  const labels={starter:"Starter",professional:"Professional",enterprise:"Enterprise"};
  const periodLabels={academic_term:"Academic Term",academic_year:"Academic Year"};
  const levels=Object.keys(labels),periods=Object.keys(periodLabels),sessions=new WeakMap();
  const glyphs={
    crown:"M3 6l5 4 4-7 4 7 5-4-3 12H6zM7 21h10",bag:"M3 7h18v14H3zM8 7V4h8v3M3 12q9 4 18 0M12 13v3",
    calendar:"M3 5h18v16H3zM7 3v5m10-5v5M3 11h18M8 15h2m4 0h2m-8 3h2",
    arrow:"M3 12h17m-7-7 7 7-7 7",warning:"M12 2 1 21h22zM12 9v5m0 3v.5",
    renew:"M3 9a9 9 0 0 1 16-3l2 3m0-5v5h-5M21 15a9 9 0 0 1-16 3l-2-3m0 5v-5h5",
    upgrade:"M5 10l7-7 7 7M12 3v14M4 21h16",activation:"M15 3a6 6 0 1 1-2 11l-4 4H7v3H3v-4l7-7a6 6 0 0 1 5-7M16 7h.5",
    history:"M12 2a10 10 0 1 0 .01 0M12 6v6l4 3",check:"M4 12l5 5L20 6",
    people:"M9 4a4 4 0 1 0 .01 0M2 21v-2a7 5 0 0 1 14 0v2M16 4q6 3 0 8M18 15q4 1 4 6",
    shield:"M12 2 3 6v6q0 6 9 10 9-4 9-10V6zM8 12l3 3 5-6",
    phone:"M6 2h12v20H6zM10 18h4",lock:"M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3"
  };
  const icon=name=>`<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${glyphs[name]}"/></svg>`;
  const known=code=>levels.includes(code);
  function currentPlan(context,current){
    const {start,end,summary={},restricted}=context,now=Date.now();
    const finish=Date.parse(end),begin=Date.parse(start),dated=Number.isFinite(finish);
    const days=dated?Math.max(0,Math.ceil((finish-now)/86400000)):null;
    const elapsed=dated&&finish>begin?Math.min(100,Math.max(0,Math.floor(100*(now-begin)/(finish-begin)))):null;
    const date=dated?new Intl.DateTimeFormat("en-GB",{day:"numeric",month:"short",year:"numeric",hour:"numeric",minute:"2-digit",hour12:true,timeZone:"Africa/Accra"}).format(finish):"Not set";
    const status=String(days===0?"Expired":restricted?"Restricted":summary.status||"Unconfirmed").replaceAll("_"," ");
    return `<section class="up-hero" aria-label="Current plan">
      <svg class="up-waves" aria-hidden="true" viewBox="0 0 500 240" preserveAspectRatio="none">
        <defs><linearGradient id="upWave"><stop stop-color="#00cdff" stop-opacity="0"/><stop offset=".56" stop-color="#358dff"/><stop offset="1" stop-color="#e5abff"/></linearGradient></defs>
        <g fill="none" stroke="url(#upWave)" stroke-width="1.5">
          <path d="M0 201C298 225 263 4 503 122"/><path d="M0 230C322 226 305 1 504 92" opacity=".35"/>
          <path d="M40 242C325 215 325 50 505 152" opacity=".65"/><path d="M40 218C315 215 275 -90 505 92" opacity=".4"/>
        </g>
      </svg>
      <div class="up-tag">${icon("crown")} Current plan</div>
      <span class="up-status ${status.toLowerCase()==="active"?"ok":""}">${status.toLowerCase()==="active"?icon("check"):""}${esc(status)}</span>
      <div class="up-identity">
        <div class="up-line"><i>${icon("bag")}</i><div><strong>${esc(known(current)?labels[current]:summary.plan||"School plan")}</strong><span>Enterprise Neon • Licence</span></div></div>
        <div class="up-line"><i>${icon("calendar")}</i><div><span>Expires</span><b>${esc(date)}</b>${dated?"<span>(Ghana time)</span>":""}</div></div>
      </div>
      <div class="up-ring">
       <svg aria-hidden="true" viewBox="0 0 110 110"><defs><linearGradient id="upTime"><stop stop-color="#58eaff"/><stop offset=".65" stop-color="#358bff"/><stop offset="1" stop-color="#644efd"/></linearGradient></defs>
       <circle cx="55" cy="55" r="49" stroke="#254589"/><circle cx="55" cy="55" r="49" pathLength="100" stroke="url(#upTime)" stroke-dasharray="${elapsed??0} 100" stroke-linecap="round" transform="rotate(-90 55 55)"/></svg>
       <div><strong>${days??"—"}</strong><span>${days===0?"Expired":days===1?"day left":"days left"}</span></div>
      </div>
      <div class="up-duration">
        ${days!=null&&days<=14?`<div class="up-warning">${icon("warning")}<div><b>${days?days+(days===1?" day":" days")+" remaining":"Licence expired"}</b><span>${days?"Renew before expiry to keep premium features.":"Renew to restore licensed access."}</span></div></div>`:""}
        ${elapsed!=null?`<div class="up-progress"><div>Licence period <span>${elapsed}% elapsed</span></div><progress max="100" value="${elapsed}" aria-label="Licence period elapsed"></progress></div>`:""}
      </div>
      <button type="button" class="up-cta" data-up="renew" id="upRenew">Renew Now ${icon("arrow")}</button>
    </section>`;
  }
  function comparison(current,chosen,context){
    const right=chosen==="starter"?"professional":chosen;
    const left=right==="enterprise"&&current!=="starter"?"professional":"starter";
    const rows=[["School, student, staff, class, term & enrolment",0],["Assessment, grading, attendance & report cards",0],["Timetable, notifications & analytics",0],["Finance, receipts, balances & statements",0],["Manual encrypted backup",0],["Enhanced finance controls",1],["Branded documents & automation",1],["Priority support & bulk reports",1]];
    if(right==="enterprise")rows.push(["Custom school branding",2],["Payroll & statutory deductions",2],["Unlimited configured capacity",2]);
    else rows.push(["10 GB storage • 100 teachers",1]);
    const mark=yes=>yes?`<span class="up-tick" aria-label="Included">${icon("check")}</span>`:'<span aria-label="Not included">–</span>';
    const limit=context.seats&&right===current?"Up to "+Number(context.seats).toLocaleString("en-GB")+" students":right==="enterprise"?"Unlimited capacity":"Up to 1,000 students";
    return `<section class="up-compare up-paper">
      <div class="up-caption"><div><h3>${labels[left]} vs ${labels[right]}</h3><p>What you keep and unlock</p></div><small>${icon("people")}${esc(limit)}</small></div>
      <div class="up-matrix" role="table" aria-label="Plan comparison">
        <div role="row"><span role="columnheader" aria-label="Feature"></span>${[left,right].map(k=>`<b role="columnheader">${icon("people")}${labels[k]}</b>`).join("")}</div>
        ${rows.map(([name,min])=>`<div role="row"><span role="rowheader">${name}</span><div role="cell">${mark(levels.indexOf(left)>=min)}</div><div role="cell">${mark(levels.indexOf(right)>=min)}</div></div>`).join("")}
      </div>
    </section>`;
  }
  function render(target,data,message="",kind=""){
    const prices=Array.isArray(data.prices)?data.prices:[],orders=Array.isArray(data.orders)?data.orders:[];
    const addOns=Array.isArray(data.addOns)?data.addOns:[];
    const access=window.EdusentiaShell?.state?.access;
    const context=target.planContext||{restricted:access?.mode==="restricted",end:access?.expiresAt};
    const current=String(data.currentPlanCode||context.code||"").toLowerCase();
    const synced=!context.code||!data.currentPlanCode||context.code===current;
    const quote=(plan,period)=>prices.find(p=>p.plan_code===plan&&p.period_type===period);
    const allowed=q=>!!(data.checkoutReady&&q?.enabled&&q.currency==="GHS"&&Number.isSafeInteger(Number(q.amount_minor))&&Number(q.amount_minor)>0);
    const display=q=>allowed(q)?"GHS "+(Number(q.amount_minor)/100).toLocaleString("en-GB",{minimumFractionDigits:2,maximumFractionDigits:2}):"Price pending approval";
    const upgrades=levels.slice(levels.indexOf(current)+1);
    const state=sessions.get(target)||{tab:"renew",plan:known(current)?current:"starter",period:"academic_term",busy:false,requestKey:""};
    sessions.set(target,state);
    if(state.tab==="renew"&&known(current)&&state.plan!==current){state.plan=current;state.requestKey="";}
    if(state.tab==="upgrade"&&!upgrades.includes(state.plan))state.plan=upgrades[0]||current;
    const selected=quote(state.plan,state.period);
    const available=synced&&known(current)&&levels.indexOf(state.plan)>=levels.indexOf(current)&&allowed(selected);
    const price=display(selected),purchase=state.tab==="renew"||state.tab==="upgrade";
    const activation=target.parentElement?.querySelector("#planUpgradeForm,#restrictedLicenseForm")?.closest("section");
    if(activation)activation.hidden=state.tab!=="activation";
    const tabs=[["renew","Renew"],["upgrade","Upgrade"],["activation","Activation Code"],["history","History"]];
    const orderRows=orders.map(o=>{
      const verified=String(o.status)==="paid_awaiting_approval",canVerify=["initiating","pending_payment"].includes(o.status);
      const label=verified?"Payment verified • awaiting Super Admin approval":o.status==="activation_issued"?"Activation code issued":o.status==="active"?"Licence activated":String(o.status||"Unknown").replaceAll("_"," ");
      return `<div class="eds-billing-order"><div><strong>${esc(labels[o.plan_code]||o.plan_code)} • ${esc(periodLabels[o.period_type]||o.period_type)}</strong>
        <small>${esc(o.reference)} · ${esc(currency(o.amount_minor))}</small><span>${esc(label)}</span></div>
        ${canVerify?`<button class="button secondary small" type="button" data-eds-verify="${esc(o.reference)}">Verify payment</button>`:""}</div>`;
    }).join("");
    const addonPreview=addOns.map(item=>`<div class="eds-billing-order eds-billing-addon"><div><strong>${esc(item.name)}</strong><small>${esc(item.description)}</small><span>Proposed price: ${esc(currency(item.amount_minor))}</span></div><span class="eds-billing-unavailable" aria-label="Add-on purchasing is not yet available">Not for sale yet</span></div>`).join("");

    const alternatives=upgrades.filter(code=>allowed(quote(code,state.period))).map(code=>labels[code]+" · "+display(quote(code,state.period)));
    const upgrade=state.tab==="upgrade",disabled=state.busy?"disabled":"";
    const choice=(value,plan)=>{
      const chosen=value===(plan?state.plan:state.period);
      const q=plan?quote(value,state.period):quote(state.plan,value);
      const unit=(plan?state.period:value)==="academic_year"?"year":"term";
      return `<label class="up-choice ${chosen?"picked":""}">
        <input type="radio" name="${plan?"edsBillingPlan":"edsBillingPeriod"}" value="${value}" ${chosen?"checked":""} ${disabled}>
        <span><b>${plan?labels[value]:periodLabels[value]}</b>
        ${allowed(q)?`<strong>${esc(display(q))} <small>/ ${unit}</small></strong>`:"<small>Price pending approval</small>"}</span>
        ${allowed(q)&&(value==="academic_term"||value==="professional")?"<em>Most popular</em>":""}</label>`;
    };
    const buy=`<div class="up-layout">
      <div class="up-choices">
        ${upgrade?`<h3>Choose a higher plan</h3><div class="up-options up-paper">${upgrades.map(v=>choice(v,true)).join("")}</div>`:""}
        <h3>Choose billing period</h3><p>Prices are per licence, verified against your school calendar.</p>
        <div class="up-options up-paper">${periods.map(v=>choice(v,false)).join("")}</div>
      </div>
      ${comparison(current,state.plan,context)}
      <div class="up-assure up-paper"><span>${icon("shield")}Secure payment via Paystack</span><span>${icon("phone")}Mobile Money & card</span><span>${icon("lock")}Verified activation</span></div>
      <div class="up-summary up-paper">
        <div><span>${labels[state.plan]}</span><strong>${esc(price)}</strong><small>/ ${periodLabels[state.period]}</small></div>
        <button type="button" id="edsBillingCheckout" class="up-cta" ${!available||state.busy?"disabled":""}>${icon("lock")}${state.busy?"Preparing secure checkout…":"Proceed to secure payment"}${icon("arrow")}</button>
        <p>${!synced?"The licence and billing records differ. Refresh before paying.":!data.checkoutReady?"Online checkout is not enabled yet. Your current licence is unchanged.":!available?"This selection is unavailable for online purchase.":"Paystack shows eligible payment methods. Activation requires payment verification and platform approval."}</p>
        ${!upgrade&&!available&&alternatives.length?`<p>Available under Upgrade for this period · ${esc(alternatives.join(", "))}</p>`:""}
        ${data.paymentMode==="test"?'<p class="up-note">Paystack test mode. No real funds are collected.</p>':""}
      </div>
      ${context.tiers||upgrade?`<details class="up-paper up-more"><summary>Plan limits and optional upgrades</summary>
        ${(context.tiers||[]).map(([name,limit,benefits])=>`<p><b>${esc(name)}</b> · ${esc(limit)}<br>${esc(benefits)}</p>`).join("")}
        ${context.reserved?`<p>${esc(context.reserved)}</p>`:""}
        ${addonPreview||"<p>No optional upgrades configured.</p>"}</details>`:""}
    </div>`;
    target.innerHTML=`<div class="up-workspace">${currentPlan(context,current)}
      <div class="up-tabs up-paper" role="group" aria-label="Licence actions">
      ${tabs.map(([key,name])=>`<button type="button" data-up="${key}" aria-pressed="${state.tab===key}" ${disabled}>${icon(key)}${name}</button>`).join("")}
      </div>
      ${message?`<div role="status" class="up-feedback ${kind}">${esc(message)}</div>`:""}
      ${state.tab==="activation"?activation?"":'<p class="up-paper up-more">Activation codes are unavailable while this school is awaiting authorisation.</p>':
        state.tab==="history"?`<section class="up-paper up-more"><h3>Payment history</h3><div class="eds-billing-orders">${orderRows||"<p>No subscription purchases have been recorded for this school.</p>"}</div></section>`:
        upgrade&&!upgrades.length?'<section class="up-paper up-more"><h3>Enterprise</h3><p>You already have the highest plan. Choose Renew to extend your licence.</p></section>':buy}
      </div>`;
    const one=s=>target.querySelector(s);
    const restoreFocus=s=>one(s)?.focus?.({preventScroll:true});
    target.querySelectorAll("[data-up]").forEach(b=>b.addEventListener("click",()=>{
      if(state.busy)return;
      const before=state.plan;
      state.tab=b.dataset.up;
      if(state.tab==="renew"&&known(current)&&state.plan!==current){state.plan=current;state.requestKey="";}
      if(state.tab==="upgrade"&&upgrades.length&&!upgrades.includes(state.plan))state.plan=upgrades[0];
      if(before!==state.plan)state.requestKey="";
      if(activation&&state.tab!=="activation")activation.querySelector("form")?.reset();
      render(target,data);
      restoreFocus(`.up-tabs [data-up="${state.tab}"]`);
      if(b.id==="upRenew")one(".up-tabs").scrollIntoView({block:"start",behavior:"smooth"});
    }));
    target.querySelectorAll('input[name="edsBillingPlan"],input[name="edsBillingPeriod"]').forEach(input=>input.addEventListener("change",()=>{
      if(state.busy||!input.checked)return;
      if(input.name==="edsBillingPlan")state.plan=input.value;
      else state.period=input.value;
      state.requestKey="";
      render(target,data);
      restoreFocus(`[name="${input.name}"]:checked`);
    }));
    target.querySelector("#edsBillingCheckout")?.addEventListener("click",async ()=>{
      if(state.busy||!available||!purchase||!target.isConnected)return;
      state.busy=true;state.requestKey ||= crypto.randomUUID();render(target,data);
      try{
        const r=await window.EdusentiaApi.createBillingCheckout({planCode:state.plan,periodType:state.period,requestKey:state.requestKey});
        if(r.checkoutUrl){
          const u=new URL(r.checkoutUrl);
          if(u.protocol!=="https:"||u.hostname!=="checkout.paystack.com")throw new Error("Payment provider returned an invalid address.");
          window.location.assign(u.toString());
          return;
        }
        state.tab="history";await mount(target,"The purchase status has been refreshed.");
      }catch(e){state.busy=false;render(target,data,e?.message||"Checkout could not be prepared.","error");one(".up-feedback")?.scrollIntoView({block:"center"});}
    });
    target.querySelectorAll("[data-eds-verify]").forEach(el=>el.addEventListener("click",async ()=>{
      el.disabled=true;
      try{await window.EdusentiaApi.verifyBillingPayment(el.dataset.edsVerify);await mount(target,"Payment status checked securely with Paystack.");}
      catch(e){render(target,data,e?.message||"Payment verification did not complete.","error");}
    }));

  }
  async function mount(target,message=""){
    if(!target)return;
    const form=target.parentElement?.querySelector("#planUpgradeForm,#restrictedLicenseForm");
    if(form)form.closest("section").hidden=true;
    target.innerHTML='<section class="panel pad"><p class="muted" role="status">Loading authorized school subscription options…</p></section>';
    try{const data=await window.EdusentiaApi.billingCatalog();if(sessions.has(target))sessions.get(target).busy=false;render(target,data,message);}
    catch(e){
      // Catalog infrastructure failures are not school-facing error messages.
      // Never expose SQL table names or database permissions in the UI.
      const panel=target.parentElement?.querySelector("#planUpgradeForm,#restrictedLicenseForm")?.closest("section");
      if(panel)panel.hidden=false;
      target.innerHTML='<section class="panel pad eds-billing-shell"><h4>Subscription options temporarily unavailable</h4><p class="muted" role="alert">We could not load the school plan catalogue. No payment has been started and your current licence is unchanged.</p><button class="button secondary" type="button" id="edsBillingCatalogRetry">Try again</button></section>';
      target.querySelector("#edsBillingCatalogRetry")?.addEventListener("click",()=>{void mount(target);});
    }
  }
  window.EdusentiaBilling=Object.freeze({mount});
})();

