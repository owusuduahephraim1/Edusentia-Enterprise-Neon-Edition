(() => {
  "use strict";
  const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const currency=n=>new Intl.NumberFormat("en-GH",{style:"currency",currency:"GHS"}).format(Number(n||0)/100);
  const labels={starter:"Starter",professional:"Professional",enterprise:"Enterprise"};
  const periodLabels={academic_term:"Academic Term",academic_year:"Academic Year"};
  const state={plan:"professional",period:"academic_term",busy:false,requestKey:""};
  function render(target,data,message="",kind=""){
    const prices=Array.isArray(data.prices)?data.prices:[],orders=Array.isArray(data.orders)?data.orders:[];
    const addOns=Array.isArray(data.addOns)?data.addOns:[];
    const rank={starter:1,professional:2,enterprise:3},current=String(data.currentPlanCode||"starter").toLowerCase();
    if((rank[state.plan]||0)<(rank[current]||0))state.plan=rank[current]?current:"starter";
    const selected=prices.find(p=>p.plan_code===state.plan&&p.period_type===state.period);
    // Never advertise pilot/disabled GHS amounts to an approved-but-unpaid
    // school while commercial checkout is disabled for the platform.
    const available=Boolean(selected?.enabled&&data.checkoutReady),
      price=available?currency(selected.amount_minor):"Price pending approval";
    const options=Object.entries(labels).map(([code,name])=>{
      const quoted=prices.find(p=>p.plan_code===code&&p.period_type===state.period),blocked=(rank[code]||0)<(rank[current]||0);
      return `<label class="eds-plan-pick ${state.plan===code?"is-selected":""}"><input type="radio" name="edsBillingPlan" value="${code}" ${state.plan===code?"checked":""} ${blocked?"disabled":""}>
        <span class="eds-plan-pick-title"><strong>${name}</strong><small>${blocked?"Not available below your current plan":data.checkoutReady&&quoted?.enabled?currency(quoted.amount_minor):"Price pending approval"}</small></span>
        <span class="eds-plan-radio" aria-hidden="true"></span></label>`;
    }).join("");
    const orderRows=orders.slice(0,8).map(o=>{
      const verified=String(o.status)==="paid_awaiting_approval",canVerify=["initiating","pending_payment"].includes(o.status);
      const label=verified?"Payment verified • awaiting Super Admin approval":o.status==="activation_issued"?"Activation code issued":o.status==="active"?"Licence activated":String(o.status||"Unknown").replaceAll("_"," ");
      return `<div class="eds-billing-order"><div><strong>${esc(labels[o.plan_code]||o.plan_code)} • ${esc(periodLabels[o.period_type]||o.period_type)}</strong>
        <small>${esc(o.reference)} · ${esc(currency(o.amount_minor))}</small><span>${esc(label)}</span></div>
        ${canVerify?`<button class="button secondary small" type="button" data-eds-verify="${esc(o.reference)}">Verify payment</button>`:""}</div>`;
    }).join("");
    const addonPreview=addOns.map(item=>`<div class="eds-billing-order eds-billing-addon"><div><strong>${esc(item.name)}</strong><small>${esc(item.description)}</small><span>Proposed price: ${esc(currency(item.amount_minor))}</span></div><span class="eds-billing-unavailable" aria-label="Add-on purchasing is not yet available">Not for sale yet</span></div>`).join("");
    target.innerHTML=`<section class="panel pad eds-billing-shell" aria-label="Purchase school subscription">
      <div class="eds-billing-head"><div><h4>Purchase or renew a school plan</h4><p>Select a package and the licence duration used by your academic calendar.</p></div><span class="chip">Secure checkout</span></div>
      <div class="eds-billing-layout">
        <div class="eds-billing-selections">
          <fieldset class="eds-billing-fieldset"><legend>Choose a subscription</legend><div class="eds-billing-plan-list">${options}</div></fieldset>
          <fieldset class="eds-billing-fieldset"><legend>Licence period</legend><div class="eds-billing-periods">
            ${Object.entries(periodLabels).map(([key,label])=>`<label class="eds-period-choice"><input type="radio" name="edsBillingPeriod" value="${key}" ${state.period===key?"checked":""}><span>${label}</span></label>`).join("")}
          </div></fieldset>
        </div>
        <div class="eds-billing-summary"><span class="eds-billing-eyebrow">Purchase summary</span><h4>${esc(labels[state.plan])}</h4>
          <p>${esc(periodLabels[state.period])}</p><strong class="eds-billing-price">${esc(price)}</strong>
          <p class="eds-billing-note">Licence dates are verified and authorized by the Platform Super Administrator against your school's academic calendar. Payment does not immediately unlock new features.</p>
          ${data.paymentMode==="test"?'<p class="eds-billing-status">Paystack test mode: no real funds are collected.</p>':""}
          <button type="button" id="edsBillingCheckout" class="button primary" ${!available||state.busy?"disabled":""}>${state.busy?"Preparing secure checkout…":"Proceed to secure payment"}</button>
          ${!data.checkoutReady?'<p class="eds-billing-status">Online checkout is not enabled yet. The current licence remains unchanged.</p>':!selected?.enabled?'<p class="eds-billing-status">This plan is not available for online purchase.</p>':""}
          <small>Payment options are provided by Paystack based on the merchant account, including eligible Mobile Money and card channels.</small>
        </div>
      </div>
      ${message?`<p class="eds-billing-feedback ${kind}" role="status">${esc(message)}</p>`:""}
      <section class="eds-billing-orders eds-billing-addons" aria-label="Future optional school upgrades"><h5>Optional upgrades, preview only</h5>
        <p class="muted">Proposed add-on prices are adjustable by the Platform Super Administrator. Purchases remain unavailable until storage quota enforcement and messaging delivery are approved.</p>
        ${addonPreview||'<p class="muted">Optional upgrades have not been configured.</p>'}
      </section>
      <div class="eds-billing-orders"><h5>Recent subscription purchases</h5>
        ${orderRows||'<p class="muted">No purchase requests have been created for this school.</p>'}</div>
    </section>`;
    target.querySelectorAll('[name="edsBillingPlan"]').forEach(el=>el.addEventListener("change",()=>{state.plan=el.value;state.requestKey="";render(target,data);}));
    target.querySelectorAll('[name="edsBillingPeriod"]').forEach(el=>el.addEventListener("change",()=>{state.period=el.value;state.requestKey="";render(target,data);}));
    target.querySelector("#edsBillingCheckout")?.addEventListener("click",async ()=>{
      if(state.busy||!available)return;
      state.busy=true;state.requestKey ||= crypto.randomUUID();render(target,data);
      try{
        const r=await window.EdusentiaApi.createBillingCheckout({planCode:state.plan,periodType:state.period,requestKey:state.requestKey});
        if(r.checkoutUrl){
          const u=new URL(r.checkoutUrl);
          if(u.protocol!=="https:"||u.hostname!=="checkout.paystack.com")throw new Error("Payment provider returned an invalid address.");
          window.location.assign(u.toString());
          return;
        }
        await mount(target,"The purchase status has been refreshed.");
      }catch(e){state.busy=false;render(target,data,e?.message||"Checkout could not be prepared.","error");}
    });
    target.querySelectorAll("[data-eds-verify]").forEach(el=>el.addEventListener("click",async ()=>{
      el.disabled=true;
      try{await window.EdusentiaApi.verifyBillingPayment(el.dataset.edsVerify);await mount(target,"Payment status checked securely with Paystack.");}
      catch(e){render(target,data,e?.message||"Payment verification did not complete.","error");}
    }));
  }
  async function mount(target,message=""){
    if(!target)return;
    target.innerHTML='<section class="panel pad"><p class="muted" role="status">Loading authorized school subscription options…</p></section>';
    try{const data=await window.EdusentiaApi.billingCatalog();state.busy=false;render(target,data,message);}
    catch(e){
      // Catalog infrastructure failures are not school-facing error messages.
      // Never expose SQL table names or database permissions in the UI.
      state.busy=false;
      target.innerHTML='<section class="panel pad eds-billing-shell"><h4>Subscription options temporarily unavailable</h4><p class="muted" role="alert">We could not load the school plan catalogue. No payment has been started and your current licence is unchanged.</p><button class="button secondary" type="button" id="edsBillingCatalogRetry">Try again</button></section>';
      target.querySelector("#edsBillingCatalogRetry")?.addEventListener("click",()=>{void mount(target);});
    }
  }
  window.EdusentiaBilling=Object.freeze({mount});
})();
