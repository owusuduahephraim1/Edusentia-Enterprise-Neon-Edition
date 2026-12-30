(() => {
  "use strict";
  if (window.EDS_ACCOUNTANT_DASHBOARD_V1) return;
  window.EDS_ACCOUNTANT_DASHBOARD_V1 = true;

  const byId = (id) => document.getElementById(id);
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const F = () => window.EdusentiaFinanceRuntime || null;
  const esc = (value) => F()?.esc ? F().esc(value) : String(value ?? "").replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[c]));
  const money = (value) => F()?.money ? F().money(value) : `GHS ${Number(value || 0).toFixed(2)}`;
  const date = (value) => F()?.date ? F().date(value) : (value ? new Date(value).toLocaleDateString("en-GH") : "—");
  const statusLabel = (value) => F()?.statusLabel ? F().statusLabel(value) : String(value || "").replaceAll("_", " ");
  const statusClass = (value) => F()?.statusClass ? F().statusClass(value) : "draft";

  const shell = window.EdusentiaShell;
  if (!shell || !F()) return;
  const owns = role => shell.state.boot?.tenant?.verified_ownership!=="government" && ["accountant","accounts_office"].includes(role);
  const isAccountant = () => owns(shell.role()) && shell.state.session && shell.state.boot && shell.state.access?.mode !== "restricted";
  window.EdusentiaAccountant = {owns};
  const nav = byId("mainNav");
  let session, revision = 0, permissions;
  const links = [
    ["overview","Accounts Overview","▥","finance_read"],
    ["payments","Fee Payments","₵","finance_read"],
    ["online","Online Payments","↗","finance_read"],
    ["statements","Fee Statements","▤","finance_read"],
    ["settings","Term Fee Settings","⚙","fee_config"],
    ["holds","Financial Holds","◷","financial_hold"],
    ["payroll","Payroll","▦","payroll"]
  ];
  function updateLinks(caps) {
    permissions = caps;
    for (const [tab,label,icon,key] of links) {
      const id = "accountNav-"+tab;
      if (!caps?.[key] || (tab==="online" && shell.role()!=="accountant") || (tab==="payroll" && !window.EdusentiaPayrollModule)) {
        byId(id)?.remove();
        continue;
      }
      if (byId(id)) continue;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "nav-item";
      button.id = id;
      button.dataset.accountTab = tab;
      button.innerHTML = '<span class="nav-icon" aria-hidden="true">'+icon+'</span><span class="nav-label">'+label+'</span>';
      button.onclick = async (event) => {
        if (!isAccountant() || !permissions?.[key]) return;
        const request = ++revision;
        const runtime = F();
        runtime.S.tab = tab;
        runtime.heading(label,"Accounts Office • "+runtime.schoolName());
        try {
          await window.EdusentiaFinanceAccounts.render();
          if(event?.type==="accountant-payment" && request===revision && isAccountant() && runtime.S.tab==="payments")
            byId("paymentAdd")?.click();
        } catch {
          if (revision === request && button.classList.contains("active"))
            byId("content").innerHTML = '<section class="panel pad">Finance unavailable. Refresh or ask your administrator to check access.</section>';
        }
      };
      if(tab==="online") window.SchoolOnlinePayments?.badge(button);
      nav.insertBefore(button,nav.querySelector('[data-view="notifications"]'));
    }
  }
  function openFinance(tab) { byId("accountNav-"+tab)?.click(); }

  function dashboardButton() {
    return byId("mainNav")?.querySelector('[data-view="dashboard"]') || null;
  }

  function dashboardIsActive() {
    return Boolean(dashboardButton()?.classList.contains("active"));
  }

  function currentPeriod() {
    const runtime = F();
    const boot = runtime?.S?.boot || {};
    const year = (boot.academic_years || []).find((x) => String(x.id) === String(runtime?.S?.yearId))
      || (boot.academic_years || []).find((x) => x.is_active)
      || (boot.academic_years || [])[0];
    const term = (boot.terms || []).find((x) => String(x.id) === String(runtime?.S?.termId))
      || (boot.terms || []).find((x) => x.is_active)
      || (boot.terms || []).find((x) => !year?.id || String(x.academic_year_id) === String(year.id));
    return { year, term };
  }

  function setDashboardActive() {
    const nav = byId("mainNav");
    nav?.querySelectorAll(".nav-item").forEach((item) => item.classList.remove("active"));
    dashboardButton()?.classList.add("active");
    if (F()?.S) F().S.active = false;
  }

  function quickAction(id, label, tab, primary = false) {
    return `<button class="button ${primary ? "primary" : "secondary"}" id="${id}" type="button" data-finance-target="${tab}">${esc(label)}</button>`;
  }

  function metric(label, value) {
    return `<div class="finance-metric"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`;
  }

  function paymentsTable(rows) {
    return `<div class="finance-table-scroll small"><table><thead><tr><th>Receipt</th><th>Student</th><th>Class</th><th>Paid</th><th>Balance</th><th>Method</th><th>Date</th></tr></thead><tbody>${rows.length ? rows.map((row) => `<tr><td><strong>${esc(row.receipt_no || "—")}</strong></td><td><strong>${esc(row.student || "")}</strong><small>${esc(row.admission_no || "")}</small></td><td>${esc(row.class_name || "")}</td><td>${esc(money(row.transaction_amount))}</td><td>${esc(money(row.balance))}</td><td>${esc(statusLabel(row.method || "—"))}</td><td>${esc(date(row.transaction_date))}</td></tr>`).join("") : '<tr><td colspan="7"><div class="empty"><strong>No fee payments recorded yet</strong><span>Posted payments will appear here.</span></div></td></tr>'}</tbody></table></div>`;
  }

  function outstandingTable(rows) {
    const outstanding = rows
      .filter((row) => Number(row.balance || 0) > 0)
      .sort((a, b) => Number(b.balance || 0) - Number(a.balance || 0))
      .slice(0, 8);
    return `<div class="finance-table-scroll small"><table><thead><tr><th>Student</th><th>Class</th><th>Due</th><th>Paid</th><th>Balance</th><th>Status</th></tr></thead><tbody>${outstanding.length ? outstanding.map((row) => `<tr><td><strong>${esc(row.student || "")}</strong><small>${esc(row.admission_no || "")}</small></td><td>${esc(row.class_name || "")}</td><td>${esc(money(row.due))}</td><td>${esc(money(row.paid))}</td><td><strong>${esc(money(row.balance))}</strong></td><td><span class="status ${statusClass(row.status)}">${esc(statusLabel(row.status))}</span></td></tr>`).join("") : '<tr><td colspan="6"><div class="empty"><strong>No outstanding balances</strong></div></td></tr>'}</tbody></table></div>`;
  }

  async function renderAccountantDashboard() {
    if (!isAccountant()) return;
    const runtime = F(), content = byId("content");
    if (!runtime || !content) return;
    const request = ++revision;
    setDashboardActive();
    runtime.heading?.("Dashboard", "Finance operations overview");
    content.innerHTML = '<div data-accountant-dashboard-loading="1">'+
      (window.EdusentiaShell?.loading?.("Loading Accountant Dashboard",{layout:"page"})||
       '<section class="panel pad"><div class="skeleton"></div></section>')+'</div>';
    try {
      const caps = await runtime.rpc("finance_session_capabilities");
      if (request !== revision || !isAccountant()) return;
      window.EdusentiaFinanceAccounts?.setDirectory?.(caps);
      const existingOnline=byId("accountNav-online");
      updateLinks(caps?.finance_read ? caps : null);
      if(existingOnline?.isConnected)window.SchoolOnlinePayments?.badge(existingOnline);
      if (!caps?.finance_read) throw new Error("Ask your school administrator to check your finance staff assignment and school plan.");
      const yearId = runtime.S.yearId || null;
      const termId = runtime.S.termId || null;
      const [consoleData, paymentData] = await Promise.all([
        runtime.rpc("finance_accounts_console", { target_academic_year_id: yearId, target_term_id: termId, target_class_id: null }),
        runtime.rpc("finance_payment_register", { target_academic_year_id: yearId, target_term_id: termId, target_class_id: null })
      ]);
      if (request !== revision || !isAccountant() || !dashboardIsActive()) return;
      if (!consoleData?.metrics || !Array.isArray(paymentData?.rows)) throw new Error("Finance records unavailable. Please retry.");
      const metrics = consoleData.metrics;
      const statements = consoleData?.statements || [];
      const payments = paymentData?.rows || [];
      const { year, term } = currentPeriod();
      const profile = runtime.S.boot?.profile || {};
      const accountName = profile.full_name || profile.name || "Accountant";
      const planName = runtime.S.boot?.license?.plan?.name || runtime.S.boot?.license?.plan?.code || "Current plan";
      const payrollEnabled = caps.payroll && window.EdusentiaPayrollModule;

      byId("pageTitle").textContent = "Accountant Dashboard";
      byId("pageSubtitle").textContent = "Fees, collections, balances and finance operations";
      content.innerHTML = `<div data-accountant-dashboard-root="1" class="finance-workspace">
        <div class="account-tools"><strong>${esc(accountName)}</strong><div class="button-row">${quickAction("accountantDashAddPayment", "Fee payments", "payments", true)}${quickAction("accountantDashStatements", "Fee statements", "statements")}${caps.fee_config ? quickAction("accountantDashSettings", "Term fee settings", "settings") : ""}${payrollEnabled ? quickAction("accountantDashPayroll", "Payroll", "payroll") : ""}</div></div>
        <section class="panel pad"><div class="finance-readonly-grid"><div><span>Academic year</span><strong>${esc(year?.name || "Not set")}</strong></div><div><span>Term</span><strong>${esc(term?.name || "Not set")}</strong></div><div><span>Licence plan</span><strong>${esc(String(planName))}</strong></div><div><span>Finance role</span><strong>Accountant</strong></div></div></section>
        <div class="finance-metrics">${metric("Expected fees", money(metrics.expected))}${metric("Collected", money(metrics.collected))}${metric("Outstanding", money(metrics.outstanding))}${metric("Fully paid", String(metrics.fully_paid || 0))}${metric("Partially paid", String(metrics.partial_paid || 0))}${metric("Unpaid", String(metrics.unpaid || 0))}</div>
        <div class="account-registers">
          <section class="panel"><div class="panel-header"><div><h3>Recent fee payments</h3><p>Latest posted receipts for the selected academic period</p></div><button class="button ghost small" id="accountantDashAllPayments" type="button">View payments</button></div>${paymentsTable(payments.slice(0, 8))}</section>
          <section class="panel"><div class="panel-header"><div><h3>Outstanding fee accounts</h3><p>Highest balances requiring Accounts Office attention</p></div><button class="button ghost small" id="accountantDashAllStatements" type="button">View statements</button></div>${outstandingTable(statements)}</section>
        </div>
      </div>`;

      byId("accountantDashAddPayment")?.addEventListener("click", () => {
        const link=byId("accountNav-payments");
        if(caps.fee_collect && link?.onclick)link.onclick({type:"accountant-payment"});
        else openFinance("payments");
      });
      byId("accountantDashStatements")?.addEventListener("click", () => openFinance("statements"));
      byId("accountantDashSettings")?.addEventListener("click", () => openFinance("settings"));
      byId("accountantDashPayroll")?.addEventListener("click", () => openFinance("payroll"));
      byId("accountantDashAllPayments")?.addEventListener("click", () => openFinance("payments"));
      window.EdusentiaAccountContent?.dashboard(content.firstElementChild,payments,statements,metrics,{caps,year:yearId?year:null,term:termId?term:null,accountName,planName});
    } catch (error) {
      if (request !== revision || !dashboardIsActive() || !isAccountant()) return;
      content.innerHTML = `<section class="panel pad"><strong>Accountant Dashboard could not be loaded</strong><p>${esc(error.message?.startsWith("Ask your") ? error.message : "Check your connection and school finance access, then retry.")}</p><button class="button secondary" id="accountantDashboardRetry" type="button">Retry</button></section>`;
      byId("accountantDashboardRetry")?.addEventListener("click", renderAccountantDashboard);
    }
  }


  const wrapped = new WeakSet();
  function install() {
    const active = Boolean(isAccountant());
    byId("appShell").classList.toggle("accounts-portal",active);
    const state = F().S;
    if (!active) {
      if (session) {
        revision++;
        session = null;
        updateLinks(null);
        byId("financeDialog")?.remove();
        if (owns(state.role)) Object.assign(state,{boot:null,role:"",active:false});
      }
      return;
    }
    const {boot} = shell.state;
    if (session !== shell.state.session || state.role !== shell.role()) {
      revision++;
      session = shell.state.session;
      updateLinks(null);
      const year = boot.academic_years?.find(y=>y.is_active) || boot.academic_years?.[0];
      const terms = (boot.terms||[]).filter(t=>!year || t.academic_year_id===year.id);
      Object.assign(state,{
        role:shell.role(),active:false,tab:"overview",classId:"",payroll:null,
        client:window.EDS_TENANT_AUTH_CLIENT || window.EdusentiaCompatClient,
        yearId:year?.id || "",termId:(terms.find(t=>t.is_active)||terms[0])?.id || ""
      });
    }
    state.boot = {...boot,classes:permissions?.finance_classes ?? boot.classes,school:boot.school || {school_name:boot.tenant?.name}};
    const item = shell.orderedNavItems().find(i=>i.id==="dashboard");
    if (item && !wrapped.has(item)) {
      const original = item.render;
      item.render = function(...args) {
        return isAccountant() ? renderAccountantDashboard() : original.apply(this,args);
      };
      wrapped.add(item);
    }
    if (permissions) updateLinks(permissions);
  }
  new MutationObserver(install).observe(nav,{childList:true});
  new MutationObserver(()=>{
    if (!isAccountant()) return;
    for (const table of byId("content").querySelectorAll(".finance-table-scroll table")) {
      const labels = Array.from(table.querySelectorAll("thead th"),th=>th.textContent);
      for (const td of table.querySelectorAll("tbody td")) td.dataset.accountLabel = td.colSpan>1 ? "" : labels[td.cellIndex] || "";
    }
  }).observe(byId("content"),{subtree:true,childList:true});
  install();
  if (isAccountant() && dashboardIsActive()) shell.navigate("dashboard");
})();
