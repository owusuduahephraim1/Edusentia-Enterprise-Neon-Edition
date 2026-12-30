(() => {
  "use strict";
  const F=window.EdusentiaFinanceRuntime;if(!F||window.EdusentiaFinanceAccounts)return;
  const {S,byId,esc,attr,money,date,statusLabel,statusClass,rpc,invokeUser,notify,metric,options,termsForYear,dialog,askReason,printHtml,exportXls,register,heading,hasFeature,schoolName}=F;
  const A={caps:null,console:null,payments:null,statement:null,portal:null};
  const bool=v=>v===true||v==="true";
  const num=v=>Number(v||0);
  const activeYear=()=>S.boot?.academic_years?.find(x=>x.is_active)||S.boot?.academic_years?.[0]||null;
  const activeTerm=()=>S.boot?.terms?.find(x=>x.is_active)||termsForYear(S.yearId)[0]||null;
  function setDirectory(caps){
    if(!S.boot)return;
    const classes=caps?.finance_read?(caps.finance_classes??S.boot.classes??[]):[];
    S.boot={...S.boot,classes:classes.filter(c=>c.id&&c.name&&c.active!==false&&!c.deleted_at)};
    if(!S.boot.classes.some(c=>c.id===S.classId))S.classId='';
  }
  function roleFinanceLabel(v){return ({cashier:"Cashier",accounts_officer:"Accounts Officer",accountant:"Accountant",payroll_officer:"Payroll Officer",finance_manager:"Finance Manager"})[v]||statusLabel(v)}
  function tabs(){const c=A.caps||{},out=[['overview','Overview'],['payments','Fee Payments'],['statements','Fee Statements']];if(S.role==='accountant'&&c.finance_read)out.splice(2,0,['online','Online Payments']);if(c.fee_config)out.push(['settings','Term Fee Settings']);if(c.financial_hold)out.push(['holds','Financial Holds']);if(c.manage_finance_staff)out.push(['staff','Accounts Staff & Portals']);if(c.payroll&&window.EdusentiaPayrollModule)out.push(['payroll','Payroll']);return out}
  function tabHtml(){return `<div class="finance-tabs" role="tablist" aria-label="Accounts Office sections">${tabs().map(([id,label])=>`<button class="finance-tab ${S.tab===id?'active':''}" data-finance-tab="${id}" id="financeTab-${id}" role="tab" aria-controls="financeTabBody" aria-selected="${S.tab===id?'true':'false'}" tabindex="${S.tab===id?'0':'-1'}" type="button">${esc(label)}</button>`).join('')}</div>`}
  function filterHtml({classRequired=false}={}){const years=S.boot?.academic_years||[],terms=termsForYear(S.yearId),classes=S.boot?.classes||[];return `<div class="finance-filterbar"><label><span>Academic year</span><select id="financeYear"><option value="">All years</option>${options(years,'id','name',S.yearId)}</select></label><label><span>Term</span><select id="financeTerm"><option value="">All terms</option>${options(terms,'id','name',S.termId)}</select></label><label><span>Class</span><select id="financeClass"><option value="">${classRequired?'Select class':'All classes'}</option>${options(classes,'id','name',S.classId)}</select></label><button class="button secondary" id="financeApplyFilters" type="button">Apply</button></div>`}
  function bindFilters(render,classRequired=false){byId('financeYear')?.addEventListener('change',e=>{S.yearId=e.target.value;const ts=termsForYear(S.yearId);S.termId=ts.find(x=>x.is_active)?.id||ts[0]?.id||'';byId('financeTerm').innerHTML=`<option value="">All terms</option>${options(ts,'id','name',S.termId)}`});byId('financeApplyFilters')?.addEventListener('click',()=>{S.yearId=byId('financeYear')?.value||'';S.termId=byId('financeTerm')?.value||'';S.classId=byId('financeClass')?.value||'';if(classRequired&&(!S.yearId||!S.termId||!S.classId)){notify('Select the required filters','Academic year, term and class are required.','warning');return}render()})}
  async function loadConsole(){A.console=await rpc('finance_accounts_console',{target_academic_year_id:S.yearId||null,target_term_id:S.termId||null,target_class_id:S.classId||null});return A.console}
  function wrap(inner){return `<div class="finance-workspace"><div class="page-head"><div><h3>${S.role==='system_admin'?'Finance & Payroll':'Accounts Office'}</h3><p>Fees, statements, receipts, financial clearance and payroll operations</p></div></div>${tabHtml()}<div id="financeTabBody" role="tabpanel" aria-labelledby="financeTab-${S.tab}" tabindex="0">${inner}</div></div>`}
  async function render(){const owner=window.EdusentiaAccountant?.owns(S.role),session=window.EdusentiaShell?.state.session,view=window.EdusentiaShell?.state.view;if(!owner)heading(S.role==='system_admin'?'Finance & Payroll':'Accounts Office','Fees, statements, receipts, financial clearance and payroll operations');const caps=await rpc('finance_session_capabilities');
    if(owner && (session!==window.EdusentiaShell.state.session || view!==window.EdusentiaShell.state.view))return;
    if(owner && !caps?.finance_read)throw new Error("Finance access is unavailable. Contact your school administrator.");
    setDirectory(caps);A.caps=caps;if(!tabs().some(x=>x[0]===S.tab))S.tab='overview';byId('content').innerHTML=wrap('<div class="finance-loading">Loading finance workspace…</div>');byId('content').querySelectorAll('[data-finance-tab]').forEach(b=>b.onclick=()=>{S.tab=b.dataset.financeTab;renderTab()});
    if(owner){
      const workspace=byId('content').querySelector('.finance-workspace');
      workspace.classList.add('ac');workspace.querySelector('.page-head')?.remove();
    }
    byId('content').querySelectorAll('.finance-tabs')[0]?.addEventListener?.('keydown',event=>{
      const current=event.target.closest?.('[data-finance-tab]');
      const delta={ArrowRight:1,ArrowLeft:-1,Home:'first',End:'last'}[event.key];
      if(!current||delta===undefined)return;
      const items=[...event.currentTarget.querySelectorAll('[data-finance-tab]')];
      const index=items.indexOf(current);
      if(index<0||!items.length)return;
      event.preventDefault();
      const next=delta==='first'?items[0]:delta==='last'?items[items.length-1]:
        items[(index+delta+items.length)%items.length];
      if(!next||next.dataset.financeTab===S.tab)return;
      S.tab=next.dataset.financeTab;
      next.focus({preventScroll:true});
      void renderTab();
    });
    await renderTab();if(S.role==="system_admin"){const body=byId("financeTabBody");if(body)void window.mountSchoolFees?.(body)}}
  async function renderTab(){byId('content').querySelectorAll('[data-finance-tab]').forEach(b=>{const active=b.dataset.financeTab===S.tab;b.classList.toggle('active',active);b.setAttribute('aria-selected',String(active));b.tabIndex=active?0:-1;});const body=byId('financeTabBody');if(body)body.setAttribute('aria-labelledby','financeTab-'+S.tab);if(!body)return;body.dataset.section=S.tab;body.innerHTML='<div class="finance-loading">Loading…</div>';try{if(S.tab==='overview')await renderOverview(body);else if(S.tab==='payments')await renderPayments(body);else if(S.tab==='online'&&S.role==='accountant'&&A.caps.finance_read)await window.SchoolOnlinePayments.mount(body);else if(S.tab==='statements')await renderStatements(body);else if(S.tab==='settings')await renderSettings(body);else if(S.tab==='holds')await renderHolds(body);else if(S.tab==='staff')await renderStaff(body);else if(S.tab==='payroll')await window.EdusentiaPayrollModule.renderAdmin(body,A.caps);else S.tab='overview'}catch(e){body.innerHTML=`<section class="panel pad finance-error"><strong>Finance section could not be loaded</strong><span>${esc(F.friendly(e))}</span><button class="button secondary" id="financeTabRetry">Retry</button></section>`;byId('financeTabRetry')?.addEventListener('click',renderTab)}}
  async function renderOverview(root){
    if(window.EdusentiaAccountant?.owns(S.role)&&window.EdusentiaAccountContent?.overview)return renderPayments(root,true);
    const d=await loadConsole(),m=d.metrics||{},rows=d.statements||[];root.innerHTML=`${filterHtml()}<div class="finance-metrics">${metric('Expected fees',money(m.expected))}${metric('Collected',money(m.collected))}${metric('Outstanding',money(m.outstanding))}${metric('Fully paid',String(m.fully_paid||0))}${metric('Partially paid',String(m.partial_paid||0))}${metric('Unpaid',String(m.unpaid||0))}</div><section class="panel"><div class="panel-header"><div><h3>Current fee position</h3><p>Calculated from the authoritative finance ledger</p></div><div class="button-row">${A.caps?.fee_collect?'<button class="button primary" id="overviewAddPayment">Add fee payment</button>':''}</div></div>${statementTable(rows.slice(0,100),false)}</section>`;bindFilters(()=>renderOverview(root));byId('overviewAddPayment')?.addEventListener('click',()=>openPaymentDialog());window.EdusentiaAccountContent?.enhance(root,"overview",d,A.caps)}
  function statementTable(rows,actions=true){return `<div class="finance-table-scroll"><table><thead><tr><th>Student</th><th>Class</th><th>Term</th><th>Due (GHS)</th><th>Paid (GHS)</th><th>Balance (GHS)</th><th>Status</th><th>Method</th>${actions?'<th></th>':''}</tr></thead><tbody>${rows.length?rows.map(r=>`<tr><td><strong>${esc(r.student)}</strong><small>${esc(r.admission_no||'')}</small></td><td>${esc(r.class_name||'')}</td><td>${esc(r.term_name||'')}</td><td>${num(r.due).toFixed(2)}</td><td>${num(r.paid).toFixed(2)}</td><td>${num(r.balance).toFixed(2)}</td><td><span class="status ${statusClass(r.status)}">${esc(statusLabel(r.status))}</span></td><td>${esc(statusLabel(r.method||'—'))}</td>${actions?`<td><div class="table-actions"><button class="button ghost small" data-statement-view="${attr(r.student_id)}">View</button><button class="button secondary small" data-statement-print="${attr(r.student_id)}">Print</button></div></td>`:''}</tr>`).join(''):`<tr><td colspan="${actions?9:8}"><div class="empty"><strong>No fee records</strong></div></td></tr>`}</tbody></table></div>`}
  async function renderPayments(root,overview=false){
    const marker=Symbol(),scope={target_academic_year_id:S.yearId||null,target_term_id:S.termId||null,target_class_id:S.classId||null};
    root.paymentRequest=marker;
    const [reg,summary]=await Promise.all([rpc('finance_payment_register',scope),overview?rpc('finance_accounts_console',scope):null]);
    if(root.paymentRequest!==marker||!root.isConnected||S.tab!==(overview?'overview':'payments'))return;
    A.payments={reg};const rows=reg.rows||[];root.innerHTML=`${filterHtml()}<section class="panel"><div class="panel-header"><div><h3>Fee payments</h3><p>${rows.length} posted payment allocation${rows.length===1?'':'s'}</p></div><div class="button-row">${A.caps?.fee_collect?'<button class="button primary" id="paymentAdd">Add fee payment</button>':''}${hasFeature('finance_exports')?'<button class="button secondary" id="paymentExport">Export Excel</button>':''}</div></div><div class="finance-table-scroll"><table><thead><tr><th>Receipt</th><th>Student</th><th>Class</th><th>Term</th><th>Due</th><th>Paid</th><th>Balance</th><th>Status</th><th>Method</th><th>Date</th><th></th></tr></thead><tbody>${rows.length?rows.map(r=>`<tr><td><strong>${esc(r.receipt_no||'—')}</strong><small>${esc(r.reference||'')}</small></td><td><strong>${esc(r.student)}</strong><small>${esc(r.admission_no)}</small></td><td>${esc(r.class_name)}</td><td>${esc(r.term_name)}</td><td>${money(r.due)}</td><td>${money(r.transaction_amount)}</td><td>${money(r.balance)}</td><td><span class="status ${statusClass(r.status)}">${esc(statusLabel(r.status))}</span></td><td>${esc(statusLabel(r.method))}</td><td>${esc(date(r.transaction_date))}</td><td><div class="table-actions"><button class="button ghost small" data-receipt="${attr(r.transaction_id)}">Print</button>${A.caps?.fee_adjust&&!r.reversed?`<button class="button danger small" data-reverse="${attr(r.transaction_id)}">Reverse</button>`:''}</div></td></tr>`).join(''):'<tr><td colspan="11"><div class="empty"><strong>No payments recorded</strong></div></td></tr>'}</tbody></table></div></section>`;bindFilters(renderTab);byId('paymentAdd')?.addEventListener('click',()=>openPaymentDialog());byId('paymentExport')?.addEventListener('click',()=>exportXls(rows,[['Receipt','receipt_no'],['Student','student'],['Student No','admission_no'],['Class','class_name'],['Academic Year','academic_year_name'],['Term','term_name'],['Amount','transaction_amount'],['Balance','balance'],['Status','status'],['Method','method'],['Reference','reference'],['Date','transaction_date']],`fee-payments-${new Date().toISOString().slice(0,10)}.xls`));root.querySelectorAll('[data-receipt]').forEach(b=>b.onclick=()=>printReceipt(rows.find(r=>r.transaction_id===b.dataset.receipt)));root.querySelectorAll('[data-reverse]').forEach(b=>b.onclick=async()=>{const reason=await askReason('Reverse posted payment','The original transaction will remain in the audit trail.','Reverse payment');if(!reason)return;try{await rpc('finance_reverse_payment',{target_transaction_id:b.dataset.reverse,reason_text:reason});notify('Payment reversed','The original receipt remains preserved in the audit trail.');await renderTab()}catch(e){notify('Payment not reversed',F.friendly(e),'error')}});window.EdusentiaAccountContent?.enhance(root,overview?"overviewPayments":"payments",reg,A.caps);
    if(overview)window.EdusentiaAccountContent.overview(root,summary,A.caps);
  }
  function printReceipt(r){if(!r)return;printHtml(`Receipt ${r.receipt_no}`,`<h2>${esc(schoolName())}</h2><h3>Official Fee Receipt</h3><table><tr><th>Receipt</th><td>${esc(r.receipt_no||'')}</td></tr><tr><th>Student</th><td>${esc(r.student)} (${esc(r.admission_no)})</td></tr><tr><th>Class</th><td>${esc(r.class_name)}</td></tr><tr><th>Academic year / term</th><td>${esc(r.academic_year_name)} / ${esc(r.term_name)}</td></tr><tr><th>Amount paid</th><td>${esc(money(r.transaction_amount))}</td></tr><tr><th>Payment method</th><td>${esc(statusLabel(r.method))}</td></tr><tr><th>Reference</th><td>${esc(r.reference||'—')}</td></tr><tr><th>Date</th><td>${esc(date(r.transaction_date))}</td></tr><tr><th>Remaining balance</th><td>${esc(money(r.balance))}</td></tr></table>`) }
  async function collectAccount(row,refresh){
    const session=window.EdusentiaShell.state.session,root=byId('content').querySelector('.ac');
    const caps=await rpc('finance_session_capabilities');
    if(!root?.isConnected||session!==window.EdusentiaShell.state.session||!window.EdusentiaAccountant?.owns(S.role))return;
    if(!caps?.finance_read||!caps.fee_collect)throw Error('Payment collection is unavailable for this account.');
    setDirectory(caps);
    return openPaymentDialog(row,async()=>{if(root.isConnected&&session===window.EdusentiaShell.state.session)await refresh()});
  }
  async function openPaymentDialog(row,refresh){const d=dialog('Add fee payment','Select the class and student from the authoritative school records.');const years=S.boot?.academic_years||[],classes=S.boot?.classes||[];const year=row?.academic_year_id||S.yearId||activeYear()?.id||'',term=row?.term_id||S.termId||activeTerm()?.id||'',classId=row?.class_id||S.classId||'';byId('financeDialogBody').innerHTML=`<form id="financePaymentForm" class="finance-form"><label><span>Academic year</span><select name="year">${options(years,'id','name',year)}</select></label><label><span>Term</span><select name="term"></select></label><label><span>Class</span><select name="class_id" required><option value="">${classes.length?"Select class":"No active classes"}</option>${options(classes,'id','name',classId)}</select></label><label><span>Student</span><select name="student_id" required></select></label><small role="status" id="paymentHint" class="full"></small><div class="finance-readonly-grid full"><div><span>Term fee</span><strong id="paymentDue">GHS 0.00</strong></div><div><span>Previously paid</span><strong id="paymentPrevious">GHS 0.00</strong></div><div><span>Term balance</span><strong id="paymentBalance">GHS 0.00</strong></div><div><span>Total outstanding</span><strong id="paymentOutstanding">GHS 0.00</strong></div></div><label><span>Amount paid (GHS)</span><input name="amount" type="number" min="0.01" step="0.01" required></label><label><span>Payment method</span><select name="method"><option value="cash">Cash</option><option value="bank_transfer">Bank Transfer</option><option value="mobile_money">Mobile Money</option><option value="cheque">Cheque</option><option value="card">Card</option><option value="other">Other</option></select></label><label><span>Payment reference</span><input name="reference" maxlength="120"></label><label><span>Payment date</span><input name="payment_date" type="date" value="${new Date().toISOString().slice(0,10)}" required></label><label class="full"><span>Notes</span><textarea name="notes" rows="2"></textarea></label><div class="button-row full"><button class="button primary" type="submit">Save payment</button><button class="button ghost" id="paymentCancel" type="button">Cancel</button></div></form>`;const form=byId('financePaymentForm'),yearSel=form.elements.year,termSel=form.elements.term,classSel=form.elements.class_id,studentSel=form.elements.student_id;let candidates=[],request=0,saving=false;
    const submit=form.querySelector('[type=submit]'),hint=form.querySelector('#paymentHint');
    function setTerms(){
      const ts=yearSel.value?termsForYear(yearSel.value):[];
      termSel.innerHTML=options(ts,'id','name',ts.some(t=>t.id===term)?term:ts.find(t=>t.is_active)?.id||ts[0]?.id)||'<option value="">No terms available</option>';
    }
    async function loadStudents(){
      const token=++request;
      candidates=[];
      studentSel.disabled=true;
      studentSel.innerHTML='<option value="">Loading students…</option>';
      updateAmounts();
      if(!yearSel.value||!termSel.value||!classSel.value){
        studentSel.innerHTML='<option value="">Select academic year, term and class</option>';
        hint.textContent=!classes.length?'Ask the school administrator to check active classes and finance access.':!termSel.value?'Set up a term for this academic year before collecting fees.':'';
        return;
      }
      try{
        const data=await rpc('finance_payment_candidates',{target_academic_year_id:yearSel.value,target_term_id:termSel.value,target_class_id:classSel.value});
        if(token!==request||!form.isConnected)return;
        if(!Array.isArray(data?.students))throw Error('Student list unavailable');
        if(row){
          const match=data.students.find(x=>x.student_id===row.student_id&&x.account_id===row.account_id);
          if(!match||!(Number(match.balance)>0)){
            studentSel.innerHTML='<option value="">Account unavailable</option>';
            hint.textContent='This fee account has changed or is settled. Close and refresh the list.';
            return;
          }
          candidates=[match];
          studentSel.replaceChildren(new Option(match.student+' • '+match.admission_no,match.student_id));
          form.elements.amount.max=match.balance;
          updateAmounts();
          if(d.open)form.elements.amount.focus();
          return;
        }
        candidates=data.students;
        studentSel.disabled=!candidates.length;
        studentSel.innerHTML='<option value="">'+(candidates.length?'Select student':'No active enrolments')+'</option>'+candidates.map(x=>`<option value="${attr(x.student_id)}">${esc(x.student)} • ${esc(x.admission_no)}</option>`).join('');
        if(!candidates.length)hint.textContent='No active students are enrolled in this class for the selected year.';
      }catch(e){
        if(token!==request||!form.isConnected)return;
        studentSel.innerHTML='<option value="">Unable to load students</option>';
        hint.textContent='Select the class again to retry.';
        notify('Students not loaded',F.friendly(e),'error');
      }
    }
    function updateAmounts(){const x=candidates.find(c=>c.student_id===studentSel.value);submit.disabled=saving||!x?.account_id;
      hint.textContent=x&&!x.account_id?'No fee account for this period. Check enrolment and the active class range in Term Fee Settings.':'';
      form.querySelector('#paymentDue').textContent=money(x?.term_fee);form.querySelector('#paymentPrevious').textContent=money(x?.paid);form.querySelector('#paymentBalance').textContent=money(x?.balance);form.querySelector('#paymentOutstanding').textContent=money(x?.total_outstanding)}
    setTerms();
    if(row){
      if(yearSel.value!==row.academic_year_id||termSel.value!==row.term_id||classSel.value!==row.class_id)throw Error('Refresh the list to check this class and term.');
      for(const el of [yearSel,termSel,classSel,studentSel])el.disabled=true;
      byId('financeDialogTitle').textContent='Record payment';
      byId('financeDialogSubtitle').textContent=[row.student,row.class_name,row.academic_year_name,row.term_name].join(' · ');
    }
    yearSel.onchange=()=>{setTerms();loadStudents()};termSel.onchange=loadStudents;classSel.onchange=loadStudents;studentSel.onchange=updateAmounts;byId('paymentCancel').onclick=()=>d.close();form.onsubmit=async e=>{e.preventDefault();const x=candidates.find(c=>c.student_id===studentSel.value);if(saving)return;if(!x?.account_id){notify('Fee not configured','Configure the selected class term fee before recording payment.','warning');return}const fd=new FormData(form),button=form.querySelector('button[type=submit]');saving=true;button.disabled=true;
      const controls=[...form.elements].filter(el=>!el.disabled);
      controls.forEach(el=>el.disabled=true);
      try{const result=await rpc('finance_record_payment',{target_student_id:x.student_id,target_account_id:x.account_id,amount_value:Number(fd.get('amount')),payment_method_text:String(fd.get('method')),payment_reference_text:String(fd.get('reference')||''),payment_date_value:String(fd.get('payment_date')),notes_text:String(fd.get('notes')||'')});
      if(!result?.receipt_no)throw Error('Receipt not confirmed. Check the payment register before retrying.');
      if(!form.isConnected)return;
      d.close();notify('Payment saved',`Receipt ${result.receipt_no} created.`);if(row){
        try{await refresh()}catch{notify('Payment saved','Refresh the page to see the new balance.','warning')}
        return;
      }
      S.yearId=yearSel.value;S.termId=termSel.value;S.classId=classSel.value;await renderTab()}catch(err){notify('Payment not confirmed',F.friendly(err),'error')}finally{saving=false;controls.forEach(el=>el.disabled=false);updateAmounts()}};d.showModal();await loadStudents()}
  async function renderStatements(root){
    const ui=window.EdusentiaAccountContent;
    if(ui&&window.EdusentiaAccountant?.owns(S.role)){
      root.innerHTML=filterHtml()+'<div id="classStatementRows"></div>';
      const holder=byId('classStatementRows');
      bindFilters(renderTab);
      let data=null;
      if(S.yearId&&S.termId){
        const scope={target_academic_year_id:S.yearId,target_term_id:S.termId,target_class_id:S.classId||null};
        if(S.classId)data=await rpc('finance_class_fee_statement',scope);
        else{
          const year=S.boot.academic_years?.find(y=>y.id===S.yearId)?.name;
          const term=S.boot.terms?.find(t=>t.id===S.termId)?.name;
          const result=await rpc('finance_accounts_console',scope);
          data={all:true,rows:result.statements||[],academic_year:year,term};
        }
      }
      if(holder.isConnected)ui.statements(holder,data,hasFeature('finance_exports'));
      return;
    }
    root.innerHTML=`${filterHtml({classRequired:true})}<section class="panel"><div class="panel-header"><div><h3>Fees statement by class</h3><p>Every active student in the selected class is included.</p></div></div><div id="classStatementRows"><div class="finance-loading">Select a class and apply filters.</div></div></section>`;bindFilters(()=>loadClassStatement(root),true);if(S.yearId&&S.termId&&S.classId)await loadClassStatement(root)}
  async function loadClassStatement(root){const data=await rpc('finance_class_fee_statement',{target_academic_year_id:S.yearId,target_term_id:S.termId,target_class_id:S.classId});A.statement=data;const holder=byId('classStatementRows');if(!holder)return;holder.innerHTML=statementTable((data.rows||[]).map(r=>({...r,class_name:r.class_name||data.class,term_name:r.term_name||data.term})),true);holder.querySelectorAll('[data-statement-view]').forEach(b=>b.onclick=()=>openStatement(b.dataset.statementView));holder.querySelectorAll('[data-statement-print]').forEach(b=>b.onclick=async()=>printStatement(await rpc('finance_student_statement',{target_student_id:b.dataset.statementPrint})))}
  async function openStatement(studentId){const s=await rpc('finance_student_statement',{target_student_id:studentId}),d=dialog('Student Fee Statement','Read-only financial statement');byId('financeDialogBody').innerHTML=statementHtml(s)+`<div class="button-row"><button class="button primary" id="statementPrint">Print statement</button><button class="button ghost" id="statementClose">Close</button></div>`;byId('statementPrint').onclick=()=>printStatement(s);byId('statementClose').onclick=()=>d.close();d.showModal()}
  function statementHtml(s){const accounts=s.accounts||[],payments=s.payments||[];return `<div class="finance-statement-head"><h3>${esc(s.student?.full_name||'Student')}</h3><span>${esc(s.student?.admission_no||'')}</span><strong class="statement-due">Outstanding ${esc(money(s.outstanding))}</strong></div><div class="finance-print-block"><h4>Term obligations</h4><div class="finance-table-scroll small"><table><thead><tr><th>Academic year</th><th>Term</th><th>Class</th><th>Fee</th><th>Paid</th><th>Balance</th><th>Status</th></tr></thead><tbody>${accounts.map(a=>`<tr><td>${esc(a.academic_year_name)}</td><td>${esc(a.term_name)}</td><td>${esc(a.class_name)}</td><td>${money(a.term_fee)}</td><td>${money(a.paid)}</td><td>${money(a.balance)}</td><td>${esc(statusLabel(a.status))}</td></tr>`).join('')||'<tr><td colspan="7">No fee obligations</td></tr>'}</tbody></table></div><h4>Payment history</h4><div class="finance-table-scroll small"><table><thead><tr><th>Receipt</th><th>Date</th><th>Amount</th><th>Method</th><th>Reference</th><th>Status</th></tr></thead><tbody>${payments.map(p=>`<tr><td>${esc(p.receipt_no||'—')}</td><td>${esc(date(p.transaction_date))}</td><td>${money(p.amount)}</td><td>${esc(statusLabel(p.method))}</td><td>${esc(p.reference||'—')}</td><td>${p.reversed?'Reversed':'Posted'}</td></tr>`).join('')||'<tr><td colspan="6">No payments</td></tr>'}</tbody></table></div></div>`}
  function printStatement(s){printHtml(`Fee Statement - ${s.student?.full_name||''}`,`<h2>${esc(schoolName())}</h2><h3>Student Fee Statement</h3>${statementHtml(s)}`)}
  async function renderSettings(root){if(!A.caps?.fee_config){root.innerHTML='<section class="panel pad"><strong>Fee configuration access is not assigned to this account.</strong></section>';return}const d=await loadConsole(),rows=d.schedules||[];root.innerHTML=`<section class="panel"><div class="panel-header"><div><h3>Term Fee Settings</h3><p>Set one fee per student for each range and term. New enrolments in the configured classes are included automatically.</p></div><button class="button primary" id="feeScheduleAdd">Add term fee</button></div><div class="finance-table-scroll"><table><thead><tr><th>Academic Year</th><th>Term</th><th>Fee Class Range</th><th>Amount</th><th>Due date</th><th>Status</th><th></th></tr></thead><tbody>${rows.length?rows.map(r=>`<tr><td>${esc(r.academic_year_name)}</td><td>${esc(r.term_name)}</td><td>${esc(r.class_name)}</td><td>${money(r.amount)}</td><td>${esc(date(r.due_date))}</td><td><span class="status ${r.active?'published':'withdrawn'}">${r.active?'Active':'Inactive'}</span></td><td><button class="button ghost small" data-fee-edit="${attr(r.id)}">Edit</button><button class="button danger small" data-fee-delete="${attr(r.id)}">Delete</button></td></tr>`).join(''):'<tr><td colspan="7"><div class="empty"><strong>No term fees configured</strong></div></td></tr>'}</tbody></table></div></section>`;byId('feeScheduleAdd').onclick=()=>openFeeSchedule();root.querySelectorAll('[data-fee-edit]').forEach(b=>b.onclick=()=>openFeeSchedule(rows.find(x=>x.id===b.dataset.feeEdit)));root.querySelectorAll('[data-fee-delete]').forEach(b=>b.onclick=()=>confirmFeeDelete(rows.find(x=>x.id===b.dataset.feeDelete)));window.EdusentiaAccountContent?.enhance(root,"settings" ,d,A.caps)}
  function feeSnapshot(row){
    return {id:row.id,original_term_id:row.term_id,original_amount:row.amount,
      original_active:row.active,original_description:row.description,original_due_date:row.due_date};
  }
  function confirmFeeDelete(row){
    if(!row?.id||!A.caps?.fee_config)return;
    const d=dialog('Delete term fee?', [row.academic_year_name,row.term_name,row.class_name,money(row.amount)+' per student'].join(' • '));
    byId('financeDialogBody').innerHTML=`<form class="finance-form" id="feeDeleteForm">
      <p class="full">This removes the fee for the entire range and clears its unpaid charges. Invoice numbers and history are retained. A posted payment or adjustment blocks deletion.</p>
      <div class="button-row full"><button class="button secondary" type="button" id="feeDeleteCancel">Cancel</button>
      <button class="button danger" type="submit">Delete term fee</button></div></form>`;
    const form=byId('feeDeleteForm'),submit=form.querySelector('[type=submit]');
    byId('feeDeleteCancel').onclick=()=>d.close();
    form.onsubmit=async event=>{
      event.preventDefault();
      if(submit.disabled)return;
      submit.disabled=true;
      try{
        const result=await rpc('finance_save_fee_schedule',{payload:{...feeSnapshot(row),operation:'delete',
          academic_year_id:row.academic_year_id,term_id:row.term_id,fee_group_id:row.fee_group_id}});
        if(!result?.deleted)throw Error('Refresh Term Fee Settings to verify the fee.');
        if(!form.isConnected)return;
        d.close();notify('Term fee deleted',result.classes_removed+' class settings removed.');
        if(byId('financeTabBody')&&S.tab==='settings')await renderTab();
      }catch(err){notify('Term fee not deleted',F.friendly(err),'error')}
      finally{submit.disabled=false}
    };
    d.showModal();
  }
  function openFeeSchedule(row={}){
    if(!A.caps?.fee_config)return;
    const years=S.boot?.academic_years||[],classes=S.boot?.classes||[];
    const year=row.academic_year_id||S.yearId||activeYear()?.id||'';
    const groups=A.console?.fee_groups||[];
    const targets=[
      ['std_basic_1_6','Basic 1–6'],['std_basic_7_9','Basic 7–9'],
      ['std_kg','Kindergarten 1–2'],['std_nursery','Nursery 1–2'],['std_creche','Crèche']
    ].map(([key,label])=>{
      const g=groups.find(item=>item.active!==false&&item.code===key);
      return {key,label,fee_group_id:g?.id,members:g?.classes||[],counts:g?.students_by_year};
    });
    const selected=row.id&&row.fee_group_id?targets.find(t=>t.fee_group_id===row.fee_group_id):null;
    if(row.id&&!selected?.members.length)return notify('Fee unavailable','This previous fee has no active standard range. Its records are preserved.','warning');
    const scopeOptions=targets.map(t=>`<option value="${t.key}" ${t.members.length?'':'disabled'} ${selected===t?'selected':''}>${esc(t.label)}</option>`).join('');
    const d=dialog(row.id?'Edit term fee':'Add term fee','The full amount applies to each eligible student in the selected range.');
    byId('financeDialogBody').innerHTML=`<form id="feeScheduleForm" class="finance-form">
      <label><span>Academic year</span><select name="academic_year_id" required>${options(years,'id','name',year)}</select></label>
      <label><span>Term</span><select name="term_id" required></select></label>
      <label class="full"><span>Fee Class Range</span><select name="scope" required><option value="">Select fee class range</option>${scopeOptions}</select>
      <small role="status"></small></label>
      <label><span>Amount per student (GHS)</span><input name="amount" type="number" min="0" step="0.01" value="${attr(row.amount??'')}" required></label>
      <label><span>Due date</span><input name="due_date" type="date" value="${attr(row.due_date||'')}"></label>
      <label class="full"><span>Description</span><input name="description" value="${attr(row.description||'Term fee')}"></label>
      <label class="finance-check full"><input name="active" type="checkbox" ${row.active!==false?'checked':''}><span>Active fee configuration</span><output id="acFeeState"></output></label>
      <div class="full" id="feeMoveReview" hidden><label class="finance-check"><input name="approve_move" type="checkbox"><span></span></label></div>
      <div class="button-row full"><button class="button primary" type="submit">Save</button><button class="button ghost" type="button" id="feeScheduleCancel">Cancel</button></div></form>`;
    const form=byId('feeScheduleForm'),f=form.elements,ys=f.academic_year_id,ts=f.term_id;
    const button=form.querySelector('[type=submit]'),hint=form.querySelector('small');
    const target=()=>targets.find(t=>t.key===f.scope.value);
    let saving=false;
    function review(){
      byId('acFeeState').textContent=f.active.checked?'Active':'Inactive';
      const t=target();
      const conflict=t&&(!row.id||ts.value!==row.term_id)&&(A.console.schedules||[]).some(r=>r.term_id===ts.value&&
        (r.fee_group_id===t.fee_group_id||t.members.some(c=>c.id===r.class_id)));
      const students=Number(t?.counts?.[ys.value]||0);
      const ready=t?.members.length&&t.counts&&ts.value&&ys.value;
      const amount=f.amount.valueAsNumber;
      const preview=t&&ready?[
        row.id&&ts.value!==row.term_id?'Moving from '+row.term_name+' clears the original unpaid charges. Check the due date. Posted payments or adjustments block this move.':'',
        'Classes: '+t.members.map(c=>c.name).join(', '),
        students+' enrolled student'+(students===1?'':'s'),
        Number.isFinite(amount)&&amount>=0?money(amount)+' per student':'',
        f.active.checked?'':'Inactive. No new obligations will be issued.'
      ].filter(Boolean).join(' • '):'';
      hint.textContent=!classes.length?'No active classes. Ask your school administrator to check class setup.':
        !targets.some(x=>x.members.length)?'No matching classes. Check the school’s class names and refresh.':
        !ts.value?'Configure a term for this academic year first.':
        conflict?'This range overlaps an existing fee. Edit that fee instead.':
        t&&!ready?'Refresh Term Fee Settings to load the current preview.':preview;
      const moving=Boolean(row.id&&ts.value&&ts.value!==row.term_id&&!conflict);
      const box=form.querySelector('#feeMoveReview');
      box.hidden=!moving;
      if(moving)box.querySelector('span').textContent='I confirm moving '+row.class_name+' from '+row.term_name+' to '+ts.selectedOptions[0].textContent+' and clearing the old unpaid charges. '+(f.active.checked?money(amount)+' per eligible student will apply in the new term.':'The fee will remain inactive.');
      button.disabled=saving||!ready||!!conflict||(moving&&!f.approve_move.checked);
    }
    function revise(){f.approve_move.checked=false;review()}
    f.amount.oninput=f.active.onchange=revise;
    f.approve_move.onchange=review;
    function setTerms(){
      const terms=ys.value?termsForYear(ys.value):[];
      ts.innerHTML=options(terms,'id','name',row.term_id||terms.find(t=>t.id===S.termId)?.id||terms.find(t=>t.is_active)?.id);
      if(row.id)ts.value=row.term_id;
      review();
    }
    if(row.id){ys.value=row.academic_year_id;ys.disabled=f.scope.disabled=true}
    ys.onchange=setTerms;ts.onchange=f.scope.onchange=revise;setTerms();
    byId('feeScheduleCancel').onclick=()=>d.close();
    form.onsubmit=async e=>{
      e.preventDefault();review();if(button.disabled)return;
      const t=target(),payload={academic_year_id:ys.value,term_id:ts.value,
        id:row.id||null,class_ids:t.members.map(c=>c.id),fee_group_id:t.fee_group_id,amount:f.amount.valueAsNumber,
        due_date:f.due_date.value||null,description:f.description.value.trim(),active:f.active.checked};
      if(row.id&&row.term_id!==ts.value){
        Object.assign(payload,feeSnapshot(row),{operation:'move'});
      }
      saving=true;review();
      try{
        const result=await rpc('finance_save_fee_schedule',{payload});
        if(result?.accounts_synchronized==null)throw Error('Save status unknown. Refresh Term Fee Settings before retrying.');
        if(!form.isConnected)return;
        d.close();notify(payload.operation==='move'?'Term fee moved':'Term fee saved',result.accounts_synchronized+' fee accounts synchronized.');
        if(byId('financeTabBody')&&S.tab==='settings')await renderTab();
      }catch(err){notify('Term fee not saved',F.friendly(err),'error')}
      finally{saving=false;review()}
    };
    d.showModal();
  }
  async function renderHolds(root){if(!A.caps?.financial_hold){root.innerHTML='<section class="panel pad"><strong>Financial Hold is not enabled for this licence or role.</strong></section>';return}const d=await loadConsole(),p=d.hold_policy||{},rows=d.statements||[];root.innerHTML=`<section class="panel pad"><div class="section-title"><h4>Automatic Financial Hold Policy</h4></div><form id="holdPolicyForm" class="finance-form"><label class="finance-check full"><input name="enabled" type="checkbox" ${p.enabled?'checked':''}><span>Enable automatic financial holds</span></label><label><span>Minimum overdue balance (GHS)</span><input name="minimum_outstanding" type="number" min="0" step="0.01" value="${attr(p.minimum_outstanding??0)}"></label><label><span>Grace period (days)</span><input name="grace_days" type="number" min="0" step="1" value="${attr(p.grace_days??0)}"></label><label class="finance-check"><input name="block_grade_details" type="checkbox" ${p.block_grade_details?'checked':''}><span>Restrict grade details</span></label><label class="finance-check"><input name="block_report_pdf" type="checkbox" ${p.block_report_pdf?'checked':''}><span>Restrict report PDF</span></label><label class="finance-check"><input name="block_transcript" type="checkbox" ${p.block_transcript?'checked':''}><span>Restrict transcript</span></label><label class="finance-check"><input name="block_certificate" type="checkbox" ${p.block_certificate?'checked':''}><span>Restrict certificates</span></label><div class="full"><button class="button primary" type="submit">Save hold policy</button></div></form></section>${filterHtml()}<section class="panel"><div class="panel-header"><div><h3>Student financial clearance</h3><p>Academic records remain intact; only configured viewing/output access can be restricted.</p></div></div><div class="finance-table-scroll"><table><thead><tr><th>Student</th><th>Class</th><th>Outstanding</th><th>Hold</th><th>Reason</th><th></th></tr></thead><tbody>${rows.length?rows.map(r=>`<tr><td><strong>${esc(r.student)}</strong><small>${esc(r.admission_no)}</small></td><td>${esc(r.class_name)}</td><td>${money(r.hold?.outstanding??r.balance)}</td><td><span class="status ${r.hold?.locked?'withdrawn':'published'}">${r.hold?.locked?'Locked':'Clear'}</span></td><td>${esc(r.hold?.reason||'—')}</td><td><div class="table-actions"><button class="button danger small" data-force-lock="${attr(r.student_id)}">Lock</button><button class="button secondary small" data-force-unlock="${attr(r.student_id)}">Unlock</button><button class="button ghost small" data-clear-override="${attr(r.student_id)}">Auto</button></div></td></tr>`).join(''):'<tr><td colspan="6"><div class="empty"><strong>No fee accounts</strong></div></td></tr>'}</tbody></table></div></section>`;bindFilters(()=>renderHolds(root));byId('holdPolicyForm').onsubmit=async e=>{e.preventDefault();const f=e.currentTarget,fd=new FormData(f);try{await rpc('finance_save_hold_policy',{payload:{enabled:f.elements.enabled.checked,minimum_outstanding:Number(fd.get('minimum_outstanding')||0),grace_days:Number(fd.get('grace_days')||0),block_grade_details:f.elements.block_grade_details.checked,block_report_pdf:f.elements.block_report_pdf.checked,block_transcript:f.elements.block_transcript.checked,block_certificate:f.elements.block_certificate.checked}});notify('Financial Hold policy saved');await renderHolds(root)}catch(err){notify('Policy not saved',F.friendly(err),'error')}};root.querySelectorAll('[data-force-lock],[data-force-unlock]').forEach(b=>b.onclick=async()=>{const mode=b.dataset.forceLock?'force_lock':'force_unlock',student=b.dataset.forceLock||b.dataset.forceUnlock,reason=await askReason(mode==='force_lock'?'Lock academic access':'Unlock academic access','A reason is required for every manual override.');if(!reason)return;try{await rpc('finance_set_hold_override',{target_student_id:student,mode_text:mode,reason_text:reason,ends_at_value:null});notify('Financial clearance override saved');await renderHolds(root)}catch(err){notify('Override not saved',F.friendly(err),'error')}});root.querySelectorAll('[data-clear-override]').forEach(b=>b.onclick=async()=>{const reason=await askReason('Return to automatic hold policy','This removes the manual lock/unlock override.');if(!reason)return;try{await rpc('finance_clear_hold_override',{target_student_id:b.dataset.clearOverride,reason_text:reason});notify('Automatic policy restored');await renderHolds(root)}catch(err){notify('Override not cleared',F.friendly(err),'error')}});window.EdusentiaAccountContent?.enhance(root,"holds",d,A.caps)}
  async function renderStaff(root){if(!A.caps?.manage_finance_staff){root.innerHTML='<section class="panel pad"><strong>Only the System Administrator can manage Accounts Office staff and portal accounts.</strong></section>';return}const [con,portal]=await Promise.all([loadConsole(),rpc('finance_portal_account_candidates')]);A.portal=portal;const staff=con.staff||[],students=portal.students||[],portalStaff=portal.accounts_staff||[];root.innerHTML=`<section class="panel"><div class="panel-header"><div><h3>Accounts Office Staff</h3><p>Finance staff records and role separation</p></div><button class="button primary" id="staffAdd">Add Accounts Office Staff</button></div><div class="finance-table-scroll small"><table><thead><tr><th>Staff</th><th>Contact</th><th>Finance role</th><th>Portal</th><th>Status</th><th></th></tr></thead><tbody>${staff.length?staff.map(s=>{const ps=portalStaff.find(x=>x.id===s.id);return `<tr><td><strong>${esc(s.full_name)}</strong><small>${esc(s.staff_no)}</small></td><td>${esc(s.phone||'—')}<small>${esc(s.email||s.contact_address||'')}</small></td><td>${esc(roleFinanceLabel(s.finance_role))}</td><td>${ps?.profile_id?esc(ps.portal_email||'Linked'):'Not created'}</td><td><span class="status ${s.active?'published':'withdrawn'}">${s.active?'Active':'Inactive'}</span></td><td><div class="table-actions"><button class="button ghost small" data-staff-edit="${attr(s.id)}">Edit</button>${!s.profile_id&&s.active?`<button class="button primary small" data-staff-portal="${attr(s.id)}">Create login</button>`:''}${s.profile_id?`<button class="button secondary small" data-portal-reset="${attr(s.profile_id)}" data-portal-role="accounts_office" data-record="${attr(s.id)}">Reset password</button>`:''}<button class="button danger small" data-staff-deactivate="${attr(s.id)}">Deactivate</button></div></td></tr>`}).join(''):'<tr><td colspan="6"><div class="empty"><strong>No Accounts Office staff</strong></div></td></tr>'}</tbody></table></div></section>${window.EdusentiaShell?.state?.boot?.tenant?.institution_type==="senior_high"?`<section class="panel"><div class="panel-header"><div><h3>Student Portal Accounts</h3><p>Create read-only academic and fee access linked to Student Management records.</p></div></div><div class="finance-table-scroll"><table><thead><tr><th>Student</th><th>Class</th><th>Portal email</th><th>Status</th><th></th></tr></thead><tbody>${students.map(s=>`<tr><td><strong>${esc(s.full_name)}</strong><small>${esc(s.admission_no)}</small></td><td>${esc(s.class_name||'—')}</td><td>${esc(s.portal_email||'Not created')}</td><td><span class="status ${s.profile_id&&s.portal_active?'published':s.profile_id?'withdrawn':'draft'}">${s.profile_id?(s.portal_active?'Active':'Inactive'):'No login'}</span></td><td><div class="table-actions">${!s.profile_id?`<button class="button primary small" data-student-portal="${attr(s.id)}">Create login</button>`:`<button class="button secondary small" data-portal-reset="${attr(s.profile_id)}" data-portal-role="student" data-record="${attr(s.id)}">Reset password</button><button class="button ghost small" data-portal-settings="${attr(s.profile_id)}" data-portal-role="student" data-record="${attr(s.id)}" data-active="${s.portal_active?'1':'0'}">Settings</button>`}</div></td></tr>`).join('')||'<tr><td colspan="5"><div class="empty"><strong>No active students</strong></div></td></tr>'}</tbody></table></div></section>`:""}`;byId('staffAdd').onclick=()=>openStaffEditor();root.querySelectorAll('[data-staff-edit]').forEach(b=>b.onclick=()=>openStaffEditor(staff.find(x=>x.id===b.dataset.staffEdit)));root.querySelectorAll('[data-staff-portal]').forEach(b=>b.onclick=()=>openPortalCreate('accounts_office',portalStaff.find(x=>x.id===b.dataset.staffPortal)));root.querySelectorAll('[data-student-portal]').forEach(b=>b.onclick=()=>openPortalCreate('student',students.find(x=>x.id===b.dataset.studentPortal)));root.querySelectorAll('[data-portal-reset]').forEach(b=>b.onclick=()=>openPasswordReset(b.dataset.portalRole,b.dataset.record,b.dataset.portalReset));root.querySelectorAll('[data-portal-settings]').forEach(b=>b.onclick=()=>openPortalSettings(b.dataset.portalRole,b.dataset.record,b.dataset.portalSettings,b.dataset.active==='1'));root.querySelectorAll('[data-staff-deactivate]').forEach(b=>b.onclick=async()=>{const reason=await askReason('Deactivate Accounts Office Staff','Historical financial transactions will remain linked for audit.','Deactivate');if(!reason)return;try{await rpc('finance_deactivate_accounts_staff',{target_staff_id:b.dataset.staffDeactivate,reason_text:reason});notify('Accounts Office staff deactivated');await renderStaff(root)}catch(err){notify('Staff not deactivated',F.friendly(err),'error')}})}
  function openStaffEditor(row={}){const d=dialog(row.id?'Edit Accounts Office Staff':'Add Accounts Office Staff','Finance role controls the staff member’s server-side capabilities.');byId('financeDialogBody').innerHTML=`<form id="financeStaffForm" class="finance-form"><label><span>Full name</span><input name="full_name" value="${attr(row.full_name||'')}" required></label><label><span>Phone</span><input name="phone" value="${attr(row.phone||'')}"></label><label><span>Email</span><input name="email" type="email" value="${attr(row.email||'')}"></label><label><span>Contact address</span><input name="contact_address" value="${attr(row.contact_address||'')}"></label><label><span>Job title</span><input name="job_title" value="${attr(row.job_title||'Accounts Office Staff')}"></label><label><span>Finance role</span><select name="finance_role">${['cashier','accounts_officer','accountant','payroll_officer','finance_manager'].map(v=>`<option value="${v}" ${row.finance_role===v?'selected':''}>${esc(roleFinanceLabel(v))}</option>`).join('')}</select></label><label class="finance-check full"><input name="active" type="checkbox" ${row.active!==false?'checked':''}><span>Active staff record</span></label><div class="button-row full"><button class="button primary" type="submit">Save staff</button><button class="button ghost" id="staffCancel" type="button">Cancel</button></div></form>`;const form=byId('financeStaffForm');byId('staffCancel').onclick=()=>d.close();form.onsubmit=async e=>{e.preventDefault();const fd=new FormData(form),button=form.querySelector('button[type=submit]');button.disabled=true;try{await rpc('finance_save_accounts_staff',{payload:{id:row.id||null,full_name:fd.get('full_name'),phone:fd.get('phone'),email:fd.get('email'),contact_address:fd.get('contact_address'),job_title:fd.get('job_title'),finance_role:fd.get('finance_role'),active:form.elements.active.checked}});d.close();notify('Accounts Office staff saved');await renderTab()}catch(err){notify('Staff not saved',F.friendly(err),'error')}finally{button.disabled=false}};d.showModal()}
  function openPortalCreate(role,row){if(!row)return;const d=dialog(`Create ${role==='student'?'Student':'Accounts Office'} login`,`The account will use the school-specific email domain and remain linked to ${row.full_name||row.student||'this record'}.`);byId('financeDialogBody').innerHTML=`<form id="portalCreateForm" class="finance-form"><div class="full finance-callouts"><div><strong>${esc(row.full_name||'')}</strong><span>${esc(row.admission_no||row.staff_no||'')}</span></div></div><label class="full"><span>Temporary password</span><input name="password" type="password" minlength="8" required></label><label class="finance-check"><input name="mfa_required" type="checkbox"><span>Require MFA</span></label><label class="finance-check"><input name="must_change_password" type="checkbox" checked><span>Force password change on first login</span></label><div class="button-row full"><button class="button primary" type="submit">Create login</button><button class="button ghost" id="portalCreateCancel" type="button">Cancel</button></div></form>`;const form=byId('portalCreateForm');byId('portalCreateCancel').onclick=()=>d.close();form.onsubmit=async e=>{e.preventDefault();const fd=new FormData(form),payload={role,password:String(fd.get('password')),mfa_required:form.elements.mfa_required.checked,must_change_password:form.elements.must_change_password.checked,active:true,...(role==='student'?{student_id:row.id}:{staff_record_id:row.id})},button=form.querySelector('button[type=submit]');button.disabled=true;try{const result=await invokeUser('create',payload);d.close();notify('Portal login created',`Sign-in email: ${result.email}`);await renderTab()}catch(err){notify('Portal login not created',F.friendly(err),'error')}finally{button.disabled=false}};d.showModal()}
  function openPasswordReset(role,recordId,userId){const d=dialog('Reset portal password','The current password is never displayed.');byId('financeDialogBody').innerHTML=`<form id="portalResetForm" class="finance-form"><label class="full"><span>New temporary password</span><input name="password" type="password" minlength="8" required></label><label class="finance-check full"><input name="must_change_password" type="checkbox" checked><span>Force password change at next login</span></label><div class="button-row full"><button class="button primary" type="submit">Reset password</button><button class="button ghost" id="portalResetCancel" type="button">Cancel</button></div></form>`;const form=byId('portalResetForm');byId('portalResetCancel').onclick=()=>d.close();form.onsubmit=async e=>{e.preventDefault();const fd=new FormData(form);try{await invokeUser('reset_password',{role,user_id:userId,...(role==='student'?{student_id:recordId}:{staff_record_id:recordId}),password:fd.get('password'),must_change_password:form.elements.must_change_password.checked});d.close();notify('Portal password reset');await renderTab()}catch(err){notify('Password not reset',F.friendly(err),'error')}};d.showModal()}
  function openPortalSettings(role,recordId,userId,active){const d=dialog('Portal account settings','Activate or deactivate the linked portal account without changing the underlying student record.');byId('financeDialogBody').innerHTML=`<form id="portalSettingsForm" class="finance-form"><label class="finance-check full"><input name="active" type="checkbox" ${active?'checked':''}><span>Active portal account</span></label><label class="finance-check full"><input name="mfa_required" type="checkbox"><span>Require MFA</span></label><div class="button-row full"><button class="button primary" type="submit">Save settings</button><button class="button ghost" id="portalSettingsCancel" type="button">Cancel</button></div></form>`;const form=byId('portalSettingsForm');byId('portalSettingsCancel').onclick=()=>d.close();form.onsubmit=async e=>{e.preventDefault();try{await invokeUser('update',{role,user_id:userId,...(role==='student'?{student_id:recordId}:{staff_record_id:recordId}),active:form.elements.active.checked,mfa_required:form.elements.mfa_required.checked,must_change_password:true});d.close();notify('Portal settings updated');await renderTab()}catch(err){notify('Portal settings not updated',F.friendly(err),'error')}};d.showModal()}
  window.EdusentiaFinanceAccounts={render,renderTab,setDirectory,collectAccount,openStatement,statementHtml,printReceipt};register('system_admin',render);register('accounts_office',render);
})();
