// Accountant-only presentation. The finance runtime owns authentication, forms and ledger writes.
(()=>{
"use strict";
const F=window.EdusentiaFinanceRuntime;
if(!F)return;
const {S,esc,attr,money,date,statusLabel,byId,notify,rpc}=F;
const paths={
 calendar:'M4 5h16v16H4zM8 3v4m8-4v4M4 10h16M8 14h1m3 0h1m3 0h1M8 17h1m3 0h1',
 wallet:'M20 8H4a2 2 0 0 1 0-4h13v4M2 6v12a2 2 0 0 0 2 2h16V8M21 12h-6v4h6z',
 check:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M7 12l3 3 7-7',
 clock:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 6v6l4 3',
 ban:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M5 5l14 14',
 card:'M2 5h20v14H2zM2 9h20M6 15h4',
 file:'M5 2h10l4 4v16H5zM15 2v5h4M8 11h8M8 15h6M8 19h4',
 receipt:'M4 22V2l3 2 3-2 3 2 3-2 4 2v18l-4-2-3 2-3-2-3 2zM8 9h8M8 13h8M8 17h4',
 shield:'M12 2l9 4v6q0 6-9 10-9-4-9-10V6zM9 12l2 2 4-4',
 user:'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21v-2a8 6 0 0 1 16 0v2z',
 people:'M13 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M2 21v-2a7 5 0 0 1 14 0v2M17 4a4 4 0 0 1 0 8m1 3q4 1 4 6',
 award:'M5 2h14v13H5zM9 15v7l3-2 3 2v-7M8 6h8M9 10h6',
 phone:'M6 2h12v20H6zM10 18h4M4 4l16 16',
 plus:'M12 4v16M4 12h16',arrow:'M4 12h16m-6-6 6 6-6 6',
 print:'M6 8V3h12v5M6 17H2V8h20v9h-4M6 14h12v7H6zM17 11h1',
 excel:'M7 3h13v18H7zM3 8h11v10H3zM7 11l4 4m-4 0 4-4M15 8h5m-5 5h5',
 search:'M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0m-2 4 7 7',
 gear:'M10 2h4l1 3 3-1 2 3-1 3 3 1v3l-3 1 1 3-2 2-3-1-1 3h-4l-1-3-3 1-2-2 1-3-3-1v-3l3-1-1-3 2-3 3 1zM16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
 warn:'M12 3 1 21h22zM12 10v4m0 3v.1'
};
const icon=k=>`<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[k]}"/></svg>`;
const badge=(k,color='blue')=>`<i class="ac-icon ${color}">${icon(k)}</i>`;
const button=(text,id='',kind='primary',glyph='')=>`<button type="button" class="button ${kind}" ${id?'id="'+id+'"':''}>${glyph?icon(glyph):''}${esc(text)}</button>`;
const act=(label,run,disabled=false)=>({label,run,disabled});
const safe=fn=>async event=>{try{await fn(event)}catch(e){notify('Action unavailable',F.friendly(e),'error')}};
const own=()=>window.EdusentiaAccountant?.owns(S.role);
const mobile=matchMedia('(max-width:767px)');
const lists=new Map();
const cleanup=()=>{for(const host of lists.keys())if(!host.isConnected)lists.delete(host)};
mobile.addEventListener('change',()=>{cleanup();for(const render of lists.values())render()});
// The optional invoice module mounts its register after tab changes and searches.
function invoices(){
 const slot=document.querySelector('.ac #financeInvoiceRows');
 const table=slot?.querySelector(':scope > .finance-table-scroll > table');
 if(!table||!own())return;
 const columns=Array.from(table.tHead.rows[0].cells,c=>c.textContent.trim()||'Action');
 const rows=Array.from(table.tBodies[0].rows).filter(r=>r.cells.length===columns.length).map(r=>{
   const print=r.querySelector('[data-finance-invoice-print]');
   return [...Array.from(r.cells).slice(0,-1).map(c=>c.innerHTML),manage([act('Print invoice',()=>print.click())])];
 });
 register(slot,columns,rows,{title:'No invoices found',noun:'invoices',action:act('Change filters',()=>byId('financeInvoiceClass').focus())});
}
let activeTab;
function revealTab(){
 const tab=document.querySelector('#content .ac :is(.finance-tab,.guardian-followup-tab).active');
 if(tab===activeTab)return;
 activeTab=tab;
 if(tab)requestAnimationFrame(()=>{
   if(!tab.isConnected)return;
   const strip=tab.parentElement,outer=strip.getBoundingClientRect(),inner=tab.getBoundingClientRect();
   if(inner.right>outer.right||inner.left<outer.left)strip.scrollLeft+=inner.left-outer.left+(inner.width-outer.width)/2;
 });
}
new MutationObserver(()=>{cleanup();invoices();revealTab()}).observe(byId('content'),{childList:true,subtree:true});
function manage(actions){
 const box=document.createElement('div');
 box.className='ac-manage';
 box.innerHTML=button('Manage •••','','secondary')+'<div popover="auto" class="ac-menu"></div>';
 const trigger=box.firstElementChild,menu=box.lastElementChild;
 trigger.setAttribute('aria-expanded','false');
 menu.addEventListener('toggle',e=>trigger.setAttribute('aria-expanded',String(e.newState==='open')));
 trigger.onclick=()=>{
   if(menu.matches(':popover-open')){menu.hidePopover();return}
   menu.showPopover();
   const r=trigger.getBoundingClientRect();
   menu.style.left=Math.max(8,r.right-menu.offsetWidth)+'px';
   menu.style.top=(r.bottom+menu.offsetHeight+6<innerHeight?r.bottom+4:Math.max(6,r.top-menu.offsetHeight-4))+'px';
   menu.querySelector('button:enabled')?.focus();
 };
 for(const item of actions){
   const b=document.createElement('button');b.type='button';b.textContent=item.label;b.disabled=!!item.disabled;
   b.onclick=safe(()=>{menu.hidePopover();trigger.focus();return item.run()});
   menu.append(b);
 }
 return box;
}
function empty(title,description,action,glyph='file'){
 return `<div class="ac-empty"><div class="ac-art">${icon(glyph)}${icon('search')}</div><strong>${esc(title)}</strong><span>${esc(description)}</span>${action?button(action.label,'','secondary'):''}</div>`;
}
// One representation at a time. Reuse bound controls when a viewport changes.
function register(host,columns,rows,{noun='records',title='No records',description='Try another period or class.',action,glyph,size=10,total=rows.length,page=0,load}={}){
 host.classList.add('ac-register');host.dataset.tenantScrollIgnore='1';
 function draw(){
   const start=page*size,shown=load?rows:rows.slice(start,start+size);
   host.replaceChildren();
   const table=document.createElement('table');
   if(!mobile.matches){
     table.innerHTML='<thead><tr>'+columns.map(c=>'<th>'+esc(c)+'</th>').join('')+'</tr></thead><tbody></tbody>';
     host.append(table);
   }
   for(const cells of shown){
     const line=mobile.matches?document.createElement('article'):table.tBodies[0].insertRow();
     if(mobile.matches){line.className='ac-card';host.append(line)}
     cells.forEach((value,i)=>{
       const cell=mobile.matches?document.createElement('div'):line.insertCell();
       if(mobile.matches)line.append(cell);
       cell.dataset.field=columns[i];
       if(value instanceof Node)cell.append(value);else cell.innerHTML=value;
     });
   }
   if(!shown.length){
     host.insertAdjacentHTML('beforeend',empty(title,description,action,glyph));
     if(action)host.querySelector('.ac-empty button').onclick=safe(action.run);
   }
   const footer=document.createElement('div');
   footer.className='ac-pages';
   footer.innerHTML=`<span>Showing ${total?(start+1)+'–'+(start+shown.length):0} of ${total} ${esc(noun)}</span><button type="button" ${page?'':'disabled'}>Previous</button><b>${page+1}</b><button type="button" ${start+shown.length>=total?'disabled':''}>Next</button>`;
   footer.querySelectorAll('button').forEach((b,i)=>b.onclick=()=>{page+=i?1:-1;if(load)load(page);else draw();host.scrollIntoView({block:'nearest'})});
   host.append(footer);
 }
 lists.set(host,draw);draw();
}
const pill=(value)=>`<span class="ac-status ${({published:'green',approved:'amber',withdrawn:'red'})[F.statusClass(value)]||({Active:'green',Clear:'green','On hold':'red'})[value]||'grey'}">${esc(statusLabel(value))}</span>`;
function metrics(host,items){
 host.classList.add('ac-metrics');
 host.innerHTML=items.map(([label,value,k,tone,desc])=>`<div class="ac-kpi ${tone}">${badge(k,tone)}<span>${esc(label)}</span><strong>${esc(value)}</strong>${desc?'<small>'+esc(desc)+'</small>':''}</div>`).join('');
}
function totals(host,m,full=true){
 host.classList.toggle('ac-wide',full&&[m.expected,m.collected,m.outstanding].some(x=>Math.abs(Number(x))>=1000));
 metrics(host,[['Expected'+(full?' fees':''),money(m.expected),'wallet','blue',full?'Total expected this term':'Total fees due'],['Collected',money(m.collected),'check','green',full?'Total received':'Total amount paid'],['Outstanding',money(m.outstanding),'clock','orange',full?'Balance yet to collect':'Total balance due'],...(full?[['Fully paid',m.fully_paid||0,'check','green','Students'],['Partially paid',m.partial_paid||0,'clock','amber','Students'],['Unpaid',m.unpaid||0,'ban','red','Students']]:[])]);
}
function dashboard(root,payments,statements,m){
 root.classList.add('ac','ac-dash');
 const tools=root.querySelector('.account-tools');
 tools.querySelector('strong')?.remove();
 tools.querySelectorAll('button').forEach(b=>{
   const i=['payments','statements','settings','payroll'].indexOf(b.dataset.financeTarget);
   const description=['View and record collections','Download statements and receipts','Manage term fees and class ranges','Manage payroll'][i];
   if(description)b.innerHTML='<span>'+esc(b.textContent.trim())+'<small>'+description+'</small></span>';
   b.insertAdjacentHTML('afterbegin',badge(['card','file','gear','wallet'][i],['blue','purple','teal','green'][i]));
   b.insertAdjacentHTML('beforeend',icon('arrow'));
 });
 root.querySelector('.finance-readonly-grid').parentElement.className='ac-info';
 root.querySelectorAll('.finance-readonly-grid>div').forEach((el,i)=>el.insertAdjacentHTML('afterbegin',badge(['calendar','calendar','award','user'][i],['blue','green','amber','blue'][i])));
 totals(root.querySelector('.finance-metrics'),m);
 const [recent,due]=root.querySelectorAll('.account-registers .finance-table-scroll');
 const open=key=>byId('accountNav-'+key)?.click();
 byId('accountantDashAllStatements').textContent='Accounts Overview →';
 byId('accountantDashAllStatements').onclick=()=>open('overview');
 byId('accountantDashAllPayments').textContent='View all →';
 register(recent,['Receipt','Student','Class','Paid','Balance','Method','Date'],payments.map(r=>[esc(r.receipt_no),esc(r.student),esc(r.class_name),money(r.transaction_amount),money(r.balance),esc(statusLabel(r.method)),esc(date(r.transaction_date))]),{size:6,noun:'payments',title:'No fee payments recorded yet',description:'Payments will appear here with receipt details.',action:act('Fee payments',()=>open('payments')),glyph:'receipt'});
 register(due,['Student','Class','Balance'],statements.filter(r=>Number(r.balance)>0).sort((a,b)=>b.balance-a.balance).map(r=>[esc(r.student),esc(r.class_name),money(r.balance)]),{size:6,noun:'accounts',title:'No outstanding accounts',description:'Outstanding balances will be listed here.',action:act('Accounts Overview',()=>open('overview')),glyph:'people'});
}
function receipt(r){
 const d=F.dialog('Fee receipt',r.receipt_no);
 const fields=[['Student',r.student],['Class',r.class_name],['Academic year',r.academic_year_name],['Term',r.term_name],['Paid',money(r.transaction_amount)],['Balance',money(r.balance)],['Method',statusLabel(r.method)],['Reference',r.reference],['Date',date(r.transaction_date)],['Received by',r.received_by]];
 byId('financeDialogBody').innerHTML='<dl class="ac-details">'+fields.map(([key,value])=>`<dt>${key}</dt><dd>${esc(value||'—')}</dd>`).join('')+'</dl>'+button('Print receipt','acPrint');
 byId('acPrint').onclick=()=>printReceipt(r);
 d.showModal();
}
function printReceipt(r){
 if(window.EdusentiaProfessionalFinanceReceipts)return window.EdusentiaProfessionalFinanceReceipts.printReceipt(r.transaction_id);
 return window.EdusentiaFinanceAccounts.printReceipt(r);
}
function reminder(r){
 if(!window.EdusentiaFeeFollowUp)throw Error('Open Parent & Guardian Follow-up to review the guardian contact.');
 return window.EdusentiaFeeFollowUp.remind(r);
}
const statement=id=>window.EdusentiaFinanceAccounts.openStatement(id);
const person=r=>`<strong>${esc(r.student)}</strong><small>${esc(r.admission_no||'')}</small>`;
const focusFilters=()=>byId('financeClass')?.focus();
function statements(host,data,canExport){
 const rows=data?.rows||[];
 const columns=['Student','Class','Due','Paid','Balance','Status'];
 const values=rows.map(r=>[r.student,data.class||r.class_name,money(r.due),money(r.paid),money(r.balance),statusLabel(r.status)]);
 const summary=rows.reduce((m,r)=>({expected:m.expected+Number(r.due||0),collected:m.collected+Number(r.paid||0),outstanding:m.outstanding+Math.max(0,Number(r.balance||0))}),{expected:0,collected:0,outstanding:0});
 host.innerHTML=`<div class="ac-note">ⓘ &nbsp; Every active student in the selected class is included.</div>
 <div class="ac-summary"></div><section class="panel"><div class="panel-header"><h3>${badge('file')}Student statements</h3><div class="button-row">${canExport?button('Export Excel','acExport','secondary','excel'):''}${button('Print','acPrintClass','secondary','print')}</div></div><div class="ac-results"></div></section>`;
 totals(host.querySelector('.ac-summary'),summary,false);
 host.querySelectorAll('.button-row button').forEach(b=>b.disabled=!rows.length);
 if(canExport)byId('acExport').onclick=()=>F.exportXls(values,columns.map((c,i)=>[c,i]),'class-statements.xls');
 byId('acPrintClass').onclick=()=>F.printHtml('Class fee statements',`<h2>${esc(F.schoolName())}</h2><h3>${esc([data.class,data.academic_year,data.term].filter(Boolean).join(' • '))}</h3><table><thead><tr>${columns.map(c=>'<th>'+c+'</th>').join('')}</tr></thead><tbody>${values.map(line=>'<tr>'+line.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')}</tbody></table>`);
 register(host.querySelector('.ac-results'),[...columns,'Action'],rows.map((r,i)=>[person(r),esc(values[i][1]),...values[i].slice(2,5),pill(r.status),manage([
 act('View statement',()=>statement(r.student_id)),act('Print',async()=>F.printHtml('Student Fee Statement','<h2>'+esc(F.schoolName())+'</h2>'+window.EdusentiaFinanceAccounts.statementHtml(await rpc('finance_student_statement',{target_student_id:r.student_id})))),act('Send reminder',()=>reminder(r),!(r.balance>0))
 ])]),{noun:'students',title:data?'No students in this class':'Select a class and apply filters.',description:'Choose an academic year, term and class to view statements.',action:act('Select class',focusFilters)});
}
function enhance(root,tab,data,caps){
 if(!own()||!root.isConnected||S.tab!==tab)return;
 const host=root.querySelector('.finance-table-scroll');
 if(!host)return;
 const rows=tab==='settings'?data.schedules||[]:data.rows||data.statements||[];
 const trs=Array.from(host.querySelectorAll('tbody tr'));
 const heading=root.querySelector('.panel-header h3');
 if(tab==='overview'){
   totals(root.querySelector('.finance-metrics'),data.metrics);
   register(host,['Student','Class','Term','Due','Paid','Balance','Status','Action'],rows.map(r=>[person(r),esc(r.class_name),esc(r.term_name),money(r.due),money(r.paid),money(r.balance),pill(r.status),manage([act('View statement',()=>statement(r.student_id)),act('Send reminder',()=>reminder(r),!(r.balance>0))])]),{noun:'accounts',title:'No fee accounts',action:act('Fee payments',()=>byId('accountNav-payments').click())});
 }else if(tab==='payments'){
   heading.insertAdjacentHTML('afterbegin',badge('receipt'));
   const add=byId('paymentAdd'),exp=byId('paymentExport');
   if(add)add.innerHTML=icon('plus')+'Add fee';
   if(exp){exp.insertAdjacentHTML('afterbegin',icon('excel'));exp.parentElement.prepend(exp)}
   register(host,['Receipt','Student','Class','Term','Due','Paid','Balance','Status','Method','Date','Action'],rows.map((r,i)=>{
     const reverse=trs[i].querySelector('[data-reverse]');
     return [esc(r.receipt_no),person(r),esc(r.class_name),esc(r.term_name),money(r.due),money(r.transaction_amount),money(r.balance),pill(r.reversed?'reversed':r.status),esc(statusLabel(r.method)),esc(date(r.transaction_date)),manage([
       act('View receipt',()=>receipt(r)),act('Print receipt',()=>printReceipt(r)),
       act('Copy receipt number',async()=>{await navigator.clipboard.writeText(r.receipt_no);notify('Receipt number copied')},!r.receipt_no),...(reverse?[act('Void payment',()=>reverse.click())]:[])
     ])];
   }),{noun:'payments',title:'No payments recorded',description:'No fee payments have been posted for the selected filters.',glyph:'receipt',action:add?act('Add fee',()=>add.click()):act('Change filters',focusFilters)});
 }else if(tab==='settings'){
   heading.remove();
   const add=byId('feeScheduleAdd');
   add.insertAdjacentHTML('afterbegin',icon('plus'));
   root.querySelector('.panel-header p').textContent='Configure authoritative fee amounts by academic year, term and class.';
   register(host,['Academic year','Term','Fee class range','Amount','Due date','Status','Action'],rows.map((r,i)=>{
     const edit=()=>trs[i].querySelector('[data-fee-edit]').click();
     return [esc(r.academic_year_name),esc(r.term_name),esc(r.class_name),money(r.amount),esc(date(r.due_date)),pill(r.active?'Active':'Inactive'),manage([act('Edit',edit),act(r.active?'Deactivate':'Activate',()=>{
       edit();const form=byId('feeScheduleForm');if(!form)return;
       form.elements.active.checked=!r.active;form.elements.active.dispatchEvent(new Event('change'));
       byId('financeDialogSubtitle').textContent='Review the status and save to confirm. Existing invoices and payments are preserved.';
     }),act('Delete',()=>trs[i].querySelector('[data-fee-delete]').click())])];
   }),{noun:'fees',title:'No term fees configured',description:'Add a term fee for an academic year, term and class range.',action:act('Add term fee',()=>add.click())});
 }else if(tab==='holds'){
   const form=byId('holdPolicyForm'),toggle=form.elements.enabled;
   form.closest('section').classList.add('ac-policy');
   form.previousElementSibling.remove();
   toggle.setAttribute('role','switch');
   toggle.parentElement.insertAdjacentHTML('afterbegin',badge('shield'));
   toggle.parentElement.querySelector('span').insertAdjacentHTML('beforeend','<small>Automatically place holds when an account exceeds the minimum overdue balance after the grace period.</small>');
   const checks=document.createElement('fieldset');checks.innerHTML='<legend>When a hold is active, restrict</legend>';
   form.querySelectorAll('.finance-check:not(.full)').forEach(el=>checks.append(el));
   form.lastElementChild.before(checks);
   heading.insertAdjacentHTML('afterbegin',badge('people'));
   register(host,['Student','Class','Outstanding','Hold','Reason','Action'],rows.map((r,i)=>{
     const run=name=>trs[i].querySelector('[data-'+name+']').click();
     const locked=r.hold?.locked;
     return [person(r),esc(r.class_name),money(r.hold?.outstanding??r.balance),pill(locked?'On hold':'Clear'),esc(typeof r.hold?.reason==='string'?r.hold.reason:'—'),manage([
       act('View account',()=>statement(r.student_id)),act(locked?'Release hold':'Place hold',()=>run(locked?'force-unlock':'force-lock')),act('Restore automatic policy',()=>run('clear-override')),act('Send reminder',()=>reminder(r),!(r.balance>0))
     ])];
   }),{noun:'accounts',title:'No fee accounts',description:'No fee accounts match the current filters. Students who meet the hold threshold will appear here.',glyph:'shield',action:act('Change filters',focusFilters)});
 }
}
function guardians(host,rows,actions){
 register(host,['Parent','Child','Class','Outstanding','Phone','Action'],rows.map((r,i)=>{
   const children=r.children||[];
   return [`<strong>${esc(r.guardian_name||'Guardian')}</strong><small>${esc(r.guardian_email||'')}</small>`,children.map(c=>esc(c.student)).join('<br>'),children.map(c=>esc(c.class_name)).join('<br>'),money(r.total_outstanding),esc(r.guardian_phone||'—'),manage([
    act('Call',()=>actions.call(r),!r.guardian_phone),
    act('Send reminder',()=>actions.compose(r),r.reminders_allowed===false||!(r.total_outstanding>0)),
    act('Copy reminder',()=>actions.copy(r),r.reminders_allowed===false||!(r.total_outstanding>0)),
    ...children.map(c=>act('View statement'+(children.length>1?' · '+c.student:''),()=>statement(c.student_id))),
    act('Contact history',()=>actions.history(r))
   ])];
 }),{noun:'contacts',title:byId('guardianFollowUpStatus')?.value==='outstanding'?'No matching guardians with an outstanding balance':'No parent or guardian contacts match this view',description:'All Parents includes linked families with no fees due.',glyph:'people',action:act('All parents',()=>document.querySelector('[data-guardian-followup-tab="all"]').click())});
}
function missing(period,students){
 const subtitle=[period.academic_year_name,period.term_name,period.class_name||'All classes'].filter(Boolean).join(' · ');
 const dialog=F.dialog('Missing guardian contacts',subtitle);
 const host=byId('financeDialogBody');
 host.innerHTML=`<section id="acMissing" aria-label="Students needing guardian contact details">
   <div class="ac-contact-note">${badge('people')}<div><strong>${students.length} ${students.length===1?'student needs':'students need'} a contact</strong>
   <small>Ask the school administrator to link a guardian or add a phone number or email.</small></div></div>
   <label class="ac-contact-search">${icon('search')}<input type="search" aria-label="Search missing contacts" placeholder="Search by student, admission number or class"></label>
   <div class="ac-contact-list"></div></section>`;
 const input=host.querySelector('input'),list=host.querySelector('.ac-contact-list');
 function render(){
   const q=input.value.trim().toLowerCase();
   const rows=students.filter(s=>[s.student,s.admission_no,s.class_name].join(' ').toLowerCase().includes(q));
   register(list,['Student','Class','What’s missing'],rows.map(s=>[person(s),esc(s.class_name),
     s.has_link||s.has_name?'<span class="ac-status amber">Phone or email</span>':'<span class="ac-status red">Guardian link</span>']),
     {size:6,noun:'students',title:'No matching students',description:'Try a different name, admission number or class.',glyph:'people',
       action:act('Clear search',()=>{input.value='';render();input.focus()})});
   host.scrollTop=0;
 }
 input.oninput=render;
 render();
 dialog.showModal();
}
function history(host,data,page,load){
 const rows=data.rows||[];
 register(host,['Date','Parent / Guardian','Channel','Period','Children','Outstanding','Accountant'],rows.map(r=>[esc(new Date(r.created_at).toLocaleString('en-GH')),esc(r.guardian_name||r.guardian_phone),esc(statusLabel(r.channel)+' · '+statusLabel(r.action_state)),esc([r.academic_year_name,r.term_name,r.class_name].filter(Boolean).join(' · ')),String(Number(r.child_count||0)),money(r.total_outstanding),esc(r.actor_name||'—')]),{total:Number(data.total??rows.length),page,load,noun:'actions',title:'No contact history for this period',description:'Calls and reminder activity will appear here.',action:act('All parents',()=>document.querySelector('[data-guardian-followup-tab="all"]').click())});
}
window.EdusentiaAccountContent={dashboard,enhance,statements,guardians,history,metrics,missing,icon,safe,register,act,manage};
})();
