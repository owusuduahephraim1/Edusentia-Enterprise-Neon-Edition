// Accountant-only presentation. The finance runtime owns authentication, forms and ledger writes.
(()=>{
"use strict";
const F=window.EdusentiaFinanceRuntime;
if(!F)return;
const {S,esc,attr,money,date,statusLabel,byId,notify,rpc}=F;
const paths={
 bank:'M2 9h20L12 3zM3 21h18M5 12v6m5-6v6m4-6v6m5-6v6',
 trend:'M3 3v18h18M6 15l4-5 4 2 7-8m-6 0h6v6',
 pie:'M10 3a9 9 0 1 0 11 11H10zM14 2v8h8a9 9 0 0 0-8-8',
 arrow:'M4 12h16m-6-6 6 6-6 6',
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
 mail:'M2 4h20v16H2zM2 6l10 7 10-7',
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
 const heading=slot.closest('section')?.querySelector('h3');
 if(heading&&!heading.querySelector('.ac-icon'))heading.insertAdjacentHTML('afterbegin',badge('file','purple'));
 const invoiceCards=slot.closest('#financeTabBody')?.querySelector('.finance-metrics:not(.ac-metrics)');
 if(invoiceCards){
   const items=Array.from(invoiceCards.children,(el,i)=>[el.querySelector('span')?.textContent,el.querySelector('strong')?.textContent,['receipt','bank','wallet','clock'][i],['purple','blue','green','red'][i]]);
   invoiceCards.classList.add('ac-four');metrics(invoiceCards,items);
 }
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
function register(host,columns,rows,{noun='records',title='No records',description='Try another period or class.',action,glyph,source,size=window.EdusentiaShell?.recordPageSize??6,total=rows.length,page=0,load}={}){
 host.classList.add('ac-register');host.dataset.tenantScrollIgnore='1';
 if(source?.length){
   const all=rows;
   const controls=document.createElement('div');
   controls.className='ac-find';
   controls.innerHTML='<label>Payment status<select><option value="">All statuses</option></select></label><label>Search<input type="search" placeholder="Learner, ID or receipt"></label>'+button('Reset','','secondary');
   const select=controls.querySelector('select'),input=controls.querySelector('input');input.className='ac-search-input';
   const status=r=>r.reversed?'reversed':r.status;
   for(const value of new Set(source.map(status).filter(Boolean)))select.add(new Option(statusLabel(value),value));
   const filter=()=>{
     const q=input.value.trim().toLowerCase();
     rows=all.filter((_,i)=>{
       const r=source[i];
       return (!select.value||status(r)===select.value)&&[r.student,r.admission_no,r.receipt_no,r.class_name].some(v=>String(v||'').toLowerCase().includes(q));
     });
     total=rows.length;page=0;draw();
   };
   controls.querySelector('button').onclick=()=>{select.value=input.value='';filter()};
   input.oninput=select.onchange=filter;
   const body=host.closest('#financeTabBody'),bar=body?.querySelector('.finance-filterbar');
   if(bar){
     const apply=bar.querySelector('#financeApplyFilters');
     const reset=controls.lastElementChild;
     bar.insertBefore(controls.firstChild,apply);
     bar.insertBefore(controls.firstChild,apply);
     bar.append(reset);
     const saved=body.acFind;
     delete body.acFind;
     if(saved?.tab===S.tab){
       input.value=saved.text;
       if(saved.status&&!Array.from(select.options).some(o=>o.value===saved.status))select.add(new Option(statusLabel(saved.status),saved.status));
       select.value=saved.status;
       filter();
     }
     apply.addEventListener('click',()=>{
       body.acFind={tab:S.tab,text:input.value,status:select.value};
     },{capture:true});
     bar.classList.add('ac-searchable');
   }else host.before(controls);
 }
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
     host.insertAdjacentHTML('beforeend',empty(source?.length?'No matching records':title,source?.length?'Change the payment status or search text.':description,action,glyph));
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
const pill=(value)=>`<span data-edu-status="${esc(value)}" class="ac-status ${({published:'green',approved:'amber',withdrawn:'red'})[F.statusClass(value)]||({Active:'green',Clear:'green','On hold':'red'})[value]||'grey'}">${esc(statusLabel(value))}</span>`;
function metrics(host,items){
 host.classList.add('ac-metrics');
 host.innerHTML=items.map(([label,value,k,tone,desc,pct])=>`<div class="ac-kpi ${tone}">${badge(k,tone)}<span>${esc(label)}</span><strong>${esc(value)}</strong>${desc?'<small>'+esc(desc)+'</small>':''}${pct===undefined?'':'<div class="ac-meter"><i style="width:'+Math.min(100,Math.max(0,Number(pct)||0))+'%"></i></div>'}</div>`).join('');
}
const walletArt=`<svg class="ac-wallet" viewBox="0 0 390 178" aria-hidden="true"><defs>
<linearGradient id="ac-w" x2=".9" y2="1"><stop stop-color="#388fff"/><stop offset=".66" stop-color="#155bde"/><stop offset="1" stop-color="#07369a"/></linearGradient>
<linearGradient id="ac-coin" x2=".6" y2="1"><stop stop-color="#fff7a3"/><stop offset=".5" stop-color="#ffcf46"/><stop offset="1" stop-color="#ff9221"/></linearGradient>
<g id="ac-c"><rect x="-25" y="-3" width="50" height="9" fill="#e99220"/><ellipse rx="25" ry="7" cy="5" fill="#f79518"/><ellipse rx="25" ry="7" fill="url(#ac-coin)" stroke="#fff3a0"/><path d="M-16 6v4m5-3v4m5-3v4" stroke="#ffe387" stroke-width="2"/></g></defs>
<circle cx="207" cy="99" r="145" fill="white" opacity=".32"/><g fill="none" stroke="white"><circle cx="207" cy="99" r="127"/><circle cx="207" cy="99" r="162" stroke-dasharray="4 6"/></g><ellipse cx="212" cy="155" rx="135" ry="10" fill="#167791" opacity=".12"/>
<g transform="rotate(-7 200 90)"><rect x="124" y="48" width="145" height="99" rx="16" fill="#0c3697"/>
<g transform="rotate(-13 171 65)"><rect x="142" y="19" width="107" height="72" rx="7" fill="#08a784"/><rect x="148" y="25" width="94" height="57" rx="5" fill="#89f0c4"/><circle cx="194" cy="52" r="22" fill="#12b790"/></g><g transform="rotate(13 225 55)"><rect x="176" y="28" width="97" height="56" rx="6" fill="#7958ed"/><path d="M177 43h95" stroke="#4632ac" stroke-width="10"/><rect x="187" y="53" width="14" height="10" rx="2" fill="#ffdf78"/></g>
<rect x="123" y="58" width="151" height="95" rx="15" fill="url(#ac-w)"/><rect x="130" y="65" width="137" height="81" rx="11" stroke="#b6ddff" opacity=".7" stroke-dasharray="4 3" fill="none"/>
<rect x="224" y="91" width="56" height="33" rx="14" fill="#073a9e"/><rect x="224" y="88" width="56" height="33" rx="14" fill="#62acff"/><circle cx="241" cy="104" r="7" fill="#e1f4ff"/>
<path d="M144 99l23-11 23 11-23 11zm9 8v8q13 10 28 0v-8l-14 7z" fill="white"/></g>
<use href="#ac-c" x="287" y="146"/><use href="#ac-c" x="287" y="136"/><use href="#ac-c" x="287" y="126"/><use href="#ac-c" x="287" y="116"/><use href="#ac-c" x="325" y="150"/><use href="#ac-c" x="325" y="140"/>
<g transform="rotate(15 113 125)"><circle cx="113" cy="125" r="28" fill="#da8118"/><circle cx="110" cy="123" r="27" fill="url(#ac-coin)" stroke="#ffef94" stroke-width="2"/><circle cx="110" cy="123" r="21" fill="none" stroke="#ea9416" stroke-width="2"/><path d="M118 114a11 11 0 1 0 0 18m-8-23v28" fill="none" stroke="#bb6a0b" stroke-linecap="round" stroke-width="4"/></g><g fill="white"><path d="M80 39q1 12 13 13-12 1-13 13-1-12-13-13 12-1 13-13M335 67q1 9 10 10-9 1-10 10-1-9-10-10 9-1 10-10"/></g><circle cx="299" cy="45" r="18" fill="#00a585" stroke="white" stroke-width="3"/><path d="M291 45l5 5 10-11" stroke="white" stroke-width="4" stroke-linecap="round" fill="none"/></svg>`;
const palette=['blue','green','purple','amber','red','teal'];
const person=r=>{
 const name=r.student||r.guardian_name||'—';
 const initials=name.trim().split(/\s+/).slice(0,2).map(s=>s.charAt(0)).join('').toUpperCase();
 return `<div class="ac-person"><i aria-hidden="true" class="ac-icon ${palette[name.charCodeAt(0)%6]||'blue'}">${esc(initials)}</i><div><strong>${esc(name)}</strong><small>${esc(r.admission_no||r.guardian_email||'')}</small></div></div>`;
};
const period=(year,term)=>`<div class="ac-period">${icon('calendar')}${esc(year||'All years')} · ${esc(term||'All terms')}</div>`;
function totals(host,m){
 const total=['fully_paid','partial_paid','unpaid'].reduce((s,k)=>s+Number(m[k]||0),0);
 const rate=Number(m.expected)>0?Math.round(100*Number(m.collected||0)/Number(m.expected)):null;
 const open=Number(m.partial_paid||0)+Number(m.unpaid||0);
 metrics(host,[
  ['Expected fees',money(m.expected),'bank','blue',total+' fee accounts',100],
  ['Collected',money(m.collected),'wallet','green',rate==null?'Recorded payments':rate+'% of expected fees',rate],
  ['Outstanding',money(m.outstanding),'clock','red',open+' open balances',m.expected?100*m.outstanding/m.expected:0],
  ['Collection rate',rate==null?'—':rate+'%','trend','purple',(m.fully_paid||0)+' fully paid',rate]
 ]);
 host.classList.add('ac-four');
}
const monday=t=>t-((new Date(t).getUTCDay()+6)%7)*86400000;
const dayLabel=t=>new Date(t).toLocaleDateString('en-GB',{day:'2-digit',month:'short',timeZone:'Africa/Accra'});
function receiptSeries(rows){
 const byId=new Map();
 for(const r of rows){
   const id=r.transaction_id||r.receipt_no;
   if(!id||r.reversed||r.status==='reversed')continue;
   const day=Date.parse(String(r.transaction_date||'').slice(0,10));
   const amount=Math.round(Number(r.transaction_amount)*100);
   if(Number.isFinite(day)&&Number.isSafeInteger(amount))byId.set(id,{day,amount});
 }
 return [...byId.values()];
}
function collections(host,entries,end){
 const select=host.querySelector('select'),plot=host.querySelector('.ac-plot'),label=host.querySelector('.ac-key');
 function draw(){
   const count=Number(select.value),week=604800000;
   const points=Array.from({length:count},(_,i)=>{
     const start=end-(count-1-i)*week;
     const total=entries.reduce((s,r)=>s+(r.day<start+week?r.amount:0),0);
     return {start,total};
   });
   const max=Math.max(100,Math.ceil(Math.max(...points.map(p=>p.total))/400)*400);
   const positions=points.map((p,i)=>[i*520/(count-1),184-180*p.total/max]);
   const path='M'+positions.map(p=>p.join(' ')).join(' L');
   const tick=n=>new Intl.NumberFormat('en-GH',{notation:'compact',maximumFractionDigits:2}).format(n);
   plot.innerHTML=`<div class="ac-scale">${[4,3,2,1,0].map(i=>'<span>'+tick(max*i/400)+'</span>').join('')}</div><div>
   <svg viewBox="0 0 520 188" preserveAspectRatio="none" aria-label="Cumulative receipts by week">
   <defs><linearGradient id="acSeries" x2="0" y2="1"><stop stop-color="#4388ff" stop-opacity=".32"/><stop offset="1" stop-color="#4388ff" stop-opacity=".025"/></linearGradient></defs>
   ${[4,49,94,139,184].map(y=>'<path d="M0 '+y+'h520" stroke="#dce6f3" stroke-dasharray="5 4"/>').join('')}
   <path d="${path} L520 184H0Z" fill="url(#acSeries)"/><path d="${path}" fill="none" stroke="#1669e7" stroke-width="3.5" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>
   ${positions.map(([x,y],i)=>`<circle tabindex="0" aria-label="${dayLabel(points[i].start)} · ${money(points[i].total/100)}" cx="${x}" cy="${y}" r="4.4" fill="white" stroke="#1669e7" stroke-width="2.5"/>`).join('')}</svg>
   <div class="ac-axis">${[0,1,2,3].map(i=>'<span>'+dayLabel(points[Math.round(i*(count-1)/3)].start)+'</span>').join('')}</div></div>`;
   const show=i=>label.textContent='Cumulative receipts · Week of '+dayLabel(points[i].start)+' · '+money(points[i].total/100);
   plot.querySelectorAll('circle').forEach((dot,i)=>dot.onfocus=dot.onpointerenter=dot.onclick=()=>show(i));show(count-1);
 }
 select.onchange=draw;draw();
}
function dashboard(root,payments,statements,m,{caps,year,term,accountName,planName}){
 root.classList.add('ac','ac-dash');
 const tools=root.querySelector('.account-tools'),actions=tools.querySelector('.button-row');
 const now=Date.now(),today=Date.parse(new Date(now).toISOString().slice(0,10)),week=monday(today);
 const entries=receiptSeries(payments);
 const weekly=entries.reduce((s,r)=>s+(r.day>=week&&r.day<=today?r.amount:0),0)/100;
 const endDate=Date.parse(term?.end_date||'');
 const end=monday(Number.isFinite(endDate)&&endDate<today?endDate:today);
 const open=key=>byId('accountNav-'+key)?.click();
 const follow=()=>{const b=document.querySelector('.accountant-parent-followup-nav-item');if(b)b.click();else open('overview')};
 const info=root.querySelector('.finance-readonly-grid').parentElement;
 info.className='ac-context';
 info.innerHTML=period(year?.name,term?.name)+`<span>${esc(planName)} · ${esc(statusLabel(S.role))}</span>`;
 tools.before(info);
 tools.className='ac-welcome';
 tools.innerHTML=walletArt+`<div><div class="ac-date">${icon('calendar')}${new Date(now).toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'Africa/Accra'})}</div><h2>Good ${now%86400000<43200000?'morning':now%86400000<61200000?'afternoon':'evening'}, ${esc(accountName.trim().split(/\s+/)[0]||'Accountant')}!</h2><p>${money(weekly)} collected this week${end<week?' for the selected period':''}.</p></div>`;
 tools.lastElementChild.append(actions);
 actions.querySelectorAll('button').forEach(b=>{
   const payment=b.dataset.financeTarget==='payments';
   if(payment&&caps.fee_collect)b.textContent='Record payment';
   b.insertAdjacentHTML('afterbegin',icon(payment?(caps.fee_collect?'plus':'card'):b.dataset.financeTarget==='settings'?'gear':'file'));
 });
 const metricsHost=root.querySelector('.finance-metrics');
 totals(metricsHost,m);
 metricsHost.querySelectorAll('.ac-kpi').forEach((card,i)=>{
   const run=[()=>open('statements'),()=>open('payments'),follow,()=>open('overview')][i];
   card.setAttribute('role','button');card.tabIndex=0;card.onclick=run;
   card.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();run()}};
 });
 const counts=[m.fully_paid,m.partial_paid,m.unpaid].map(v=>Number(v||0));
 const total=counts.reduce((s,x)=>s+x,0),a=total?counts[0]*100/total:0,b=total?(counts[0]+counts[1])*100/total:0;
 metricsHost.insertAdjacentHTML('afterend',`<div class="ac-charts">
 <section class="panel"><div class="panel-header"><h3>${badge('trend')}Fee collections</h3><select aria-label="Collection period"><option value="12">12 weeks</option><option value="6">6 weeks</option></select></div>
 <div class="ac-key"></div><div class="ac-plot"></div></section>
 <section class="panel"><div class="panel-header"><h3>${badge('pie','purple')}Payment status</h3></div>
 <div class="ac-distribution"><div class="ac-ring" style="background:${total?'conic-gradient(var(--edu-chart-green,#047857) '+a+'%,var(--edu-chart-amber,#b45b05) 0 '+b+'%,var(--edu-chart-rose,#c81e4c) 0)':'#eaf0f8'}"><div><b>${total}</b>Accounts</div></div><div>
 ${counts.map((v,i)=>`<div class="ac-count ${['green','amber','red'][i]}">${['Fully paid','Partially paid','Unpaid'][i]}<b>${v}</b></div>`).join('')}</div></div>
 <div class="ac-follow"><div><strong>${counts[2]} unpaid accounts</strong><small>Review guardian contacts</small></div>${button('Follow up','acFollow','secondary','arrow')}</div></section></div>`);
 collections(root.querySelector('.ac-charts'),entries,end);
 byId('acFollow').onclick=follow;
 const [recent,due]=root.querySelectorAll('.account-registers .finance-table-scroll');
 byId('accountantDashAllStatements').textContent='Accounts overview →';
 byId('accountantDashAllStatements').onclick=()=>open('overview');
 byId('accountantDashAllPayments').textContent='All payments →';
 root.querySelectorAll('.account-registers h3').forEach((h,i)=>h.insertAdjacentHTML('afterbegin',badge(i?'file':'receipt')));
 const posted=payments.filter(r=>!r.reversed&&r.status!=='reversed');
 register(recent,['Student','Receipt','Class','Paid','Method','Date','Account','Action'],posted.map(r=>[person(r),esc(r.receipt_no),esc(r.class_name),money(r.transaction_amount),esc(statusLabel(r.method)),esc(date(r.transaction_date)),pill(r.status),manage([act('View receipt',()=>receipt(r)),act('Print receipt',()=>printReceipt(r))])]),{size:5,noun:'payments',title:'No fee payments recorded yet',description:'Payments will appear here with receipt details.',action:act('Fee payments',()=>open('payments')),glyph:'receipt'});
 register(due,['Student','Class','Due','Paid','Balance','Status','Action'],statements.filter(r=>Number(r.balance)>0).sort((a,b)=>b.balance-a.balance).map(r=>accountRow(r,caps,()=>window.EdusentiaShell.navigate('dashboard'))),{size:5,noun:'accounts',title:'No outstanding accounts',description:'Outstanding balances will be listed here.',action:act('Accounts overview',()=>open('overview')),glyph:'people'});
}
function accountRow(r,caps,refresh){
 const actions=[];
 if(Number(r.balance)>0)actions.push(act('View statement',()=>quickStatement(r,caps,refresh)));
 actions.push(act(actions.length?'Full account history':'View statement',()=>statement(r.student_id)),act('Send reminder',()=>reminder(r),!(r.balance>0)));
 return [person(r),esc(r.class_name),money(r.due),money(r.paid),money(r.balance),pill(r.status),manage(actions)];
}
function quickStatement(r,caps,refresh){
 const root=document.querySelector('#content .ac');
 if(!own()||!root||!r.student_id)return;
 const dialog=document.createElement('dialog');
 dialog.id='acQuick';
 dialog.setAttribute('aria-labelledby','acQuickTitle');
 const canPay=caps?.fee_collect&&r.account_id&&r.class_id&&r.academic_year_id&&r.term_id;
 const scope=[r.class_name,r.academic_year_name,r.term_name].filter(Boolean).join(' · ');
 dialog.innerHTML=`<header><h3 id="acQuickTitle">Fee statement</h3><button type="button" aria-label="Close" autofocus>×</button></header>
 <section>${person(r)}<p>${esc(scope)}</p>
 <dl><div><dt>Term fee</dt><dd data-tone="fee">${money(r.due)}</dd></div>
 <div><dt>Paid</dt><dd data-tone="paid">${money(r.paid)}</dd></div>
 <div><dt>Outstanding</dt><dd class="ac-due">${money(r.balance)}</dd></div>
 <div><dt>Account</dt><dd>${pill(r.status)}</dd></div></dl></section>
 <footer>${canPay?button('Record payment','acQuickPay','primary','plus'):''}
 ${button('Reminder','acQuickRemind','secondary','mail')}${button('Print','acQuickPrint','secondary','print')}</footer>`;
 root.append(dialog);
 dialog.onclose=()=>dialog.remove();
 dialog.querySelector('header button').onclick=()=>dialog.close();
 if(canPay)byId('acQuickPay').onclick=safe(()=>{
   dialog.close();
   return window.EdusentiaFinanceAccounts.collectAccount(r,refresh);
 });
 byId('acQuickRemind').onclick=safe(()=>{dialog.close();return reminder(r)});
 byId('acQuickPrint').onclick=()=>{
   const w=window.open('','_blank','width=720,height=700');
   if(!w)return notify('Print window blocked','Allow pop-ups to print.','warning');
   w.opener=null;
   const doc=w.document;
   doc.title='Fee statement';
   const css=doc.createElement('style');
   css.textContent='body{font:16px/1.6 sans-serif;margin:40px;color:#12294a}i{display:none}small{display:block}dl div{display:flex;justify-content:space-between;padding:12px 0;border-bottom:1px solid #ddd}dd{font-weight:bold}';
   doc.head.append(css);
   const title=doc.createElement('h2');
   title.textContent=F.schoolName()+' · Fee statement';
   doc.body.append(title,doc.importNode(dialog.querySelector('section'),true));
   w.focus();w.print();
 };
 dialog.showModal();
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

const focusFilters=()=>byId('financeClass')?.focus();
function statements(host,data,canExport){
 const rows=data?.rows||[];
 const columns=['Student','Class','Due','Paid','Balance','Status'];
 const values=rows.map(r=>[r.student,data.class||r.class_name,money(r.due),money(r.paid),money(r.balance),statusLabel(r.status)]);
 const summary=rows.reduce((m,r)=>({expected:m.expected+Number(r.due||0),collected:m.collected+Number(r.paid||0),outstanding:m.outstanding+Math.max(0,Number(r.balance||0))}),{expected:0,collected:0,outstanding:0});
 host.innerHTML=`<div class="ac-note">ⓘ &nbsp; ${data?.all?'Showing fee accounts for all classes. Select a class to include every active learner.':'Every active student in the selected class is included.'}</div>
 <div class="ac-summary"></div><section class="panel"><div class="panel-header"><h3>${badge('file')}Student fee statements</h3><div class="button-row">${canExport?button('Export Excel','acExport','secondary','excel'):''}${button('Print','acPrintClass','secondary','print')}</div></div><div class="ac-results"></div></section>`;
 for(const r of rows){
   const key=['fully_paid','partial_paid','unpaid'].includes(r.status)?r.status:null;
   if(key)summary[key]=(summary[key]||0)+1;
 }
 totals(host.querySelector('.ac-summary'),summary);
 host.querySelectorAll('.button-row button').forEach(b=>b.disabled=!rows.length);
 if(canExport)byId('acExport').onclick=()=>F.exportXls(values,columns.map((c,i)=>[c,i]),'class-statements.xls');
 byId('acPrintClass').onclick=()=>F.printHtml('Class fee statements',`<h2>${esc(F.schoolName())}</h2><h3>${esc([data.class,data.academic_year,data.term].filter(Boolean).join(' • '))}</h3><table><thead><tr>${columns.map(c=>'<th>'+c+'</th>').join('')}</tr></thead><tbody>${values.map(line=>'<tr>'+line.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')}</tbody></table>`);
 register(host.querySelector('.ac-results'),[...columns,'Action'],rows.map((r,i)=>[person(r),esc(values[i][1]),...values[i].slice(2,5),pill(r.status),manage([
 act('View statement',()=>statement(r.student_id)),act('Print',async()=>F.printHtml('Student Fee Statement','<h2>'+esc(F.schoolName())+'</h2>'+window.EdusentiaFinanceAccounts.statementHtml(await rpc('finance_student_statement',{target_student_id:r.student_id})))),act('Send reminder',()=>reminder(r),!(r.balance>0))
 ])]),{source:rows,noun:'students',title:data?.all?'No fee accounts':data?'No students in this class':'Select a year and term.',description:'Choose an academic year, term and class to view statements.',action:act('Select class',focusFilters)});
}
function enhance(root,tab,data,caps){
 if(!own()||!root.isConnected||S.tab!==(tab==='overviewPayments'?'overview':tab))return;
 const host=root.querySelector('.finance-table-scroll');
 if(!host)return;
 const rows=tab==='settings'?data.schedules||[]:data.rows||data.statements||[];
 const trs=Array.from(host.querySelectorAll('tbody tr'));
 const heading=root.querySelector('.panel-header h3');
 if(tab==='overview'){
   totals(root.querySelector('.finance-metrics'),data.metrics);
   register(host,['Student','Class','Term','Due','Paid','Balance','Status','Action'],rows.map(r=>[person(r),esc(r.class_name),esc(r.term_name),money(r.due),money(r.paid),money(r.balance),pill(r.status),manage([act('View statement',()=>statement(r.student_id)),act('Send reminder',()=>reminder(r),!(r.balance>0))])]),{noun:'accounts',title:'No fee accounts',action:act('Fee payments',()=>byId('accountNav-payments').click())});
 }else if(tab==='payments'||tab==='overviewPayments'){
   heading.insertAdjacentHTML('afterbegin',badge('receipt'));
   const add=byId('paymentAdd'),exp=byId('paymentExport');
   if(add)add.innerHTML=icon('plus')+'Record payment';
   if(exp){exp.insertAdjacentHTML('afterbegin',icon('excel'));exp.parentElement.prepend(exp)}
   register(host,['Student','Receipt','Class','Paid','Method','Date','Account','Action'],rows.map((r,i)=>{
     const reverse=trs[i].querySelector('[data-reverse]');
     return [person(r),esc(r.receipt_no),esc(r.class_name),money(r.transaction_amount),esc(statusLabel(r.method)),esc(date(r.transaction_date)),pill(r.reversed?'reversed':r.status),manage([
       act('View receipt',()=>receipt(r)),act('Print receipt',()=>printReceipt(r)),
       act('Copy receipt number',async()=>{await navigator.clipboard.writeText(r.receipt_no);notify('Receipt number copied')},!r.receipt_no),...(reverse?[act('Void payment',()=>reverse.click())]:[])
     ])];
   }),{source:rows,noun:'payments',title:'No payments recorded',description:'No fee payments have been posted for the selected filters.',glyph:'receipt',action:add?act('Add fee',()=>add.click()):act('Change filters',focusFilters)});
 }else if(tab==='settings'){
   heading.innerHTML=badge('gear')+'Fee schedule';
   const add=byId('feeScheduleAdd');
   add.insertAdjacentHTML('afterbegin',icon('plus'));
   root.querySelector('.panel-header p').textContent='Configure authoritative fee amounts by academic year, term and class.';
   register(host,['Fee class range','Academic year','Term','Per learner','Due date','Status','Action'],rows.map((r,i)=>{
     const edit=()=>trs[i].querySelector('[data-fee-edit]').click();
     return [badge('award',palette[i%6])+esc(r.class_name),esc(r.academic_year_name),esc(r.term_name),money(r.amount),esc(date(r.due_date)),pill(r.active?'Active':'Inactive'),manage([act('Edit',edit),act(r.active?'Deactivate':'Activate',()=>{
       edit();const form=byId('feeScheduleForm');if(!form)return;
       form.elements.active.checked=!r.active;form.elements.active.dispatchEvent(new Event('change'));
       byId('financeDialogSubtitle').textContent='Review the status and save to confirm. Existing invoices and payments are preserved.';
     }),act('Delete',()=>trs[i].querySelector('[data-fee-delete]').click())])];
   }),{noun:'fees',title:'No term fees configured',description:'Add a term fee for an academic year, term and class range.',action:act('Add term fee',()=>add.click())});
 }else if(tab==='holds'){
   const form=byId('holdPolicyForm'),toggle=form.elements.enabled;
   form.closest('section').classList.add('ac-policy');
   form.previousElementSibling.remove();
   form.insertAdjacentHTML('beforebegin','<div class="panel-header"><h3>'+badge('shield','purple')+'Automatic financial holds</h3></div>');
   toggle.setAttribute('role','switch');
   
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
   }),{source:rows,noun:'accounts',title:'No fee accounts',description:'No fee accounts match the current filters. Students who meet the hold threshold will appear here.',glyph:'shield',action:act('Change filters',focusFilters)});
 }
}
function guardians(host,rows,actions){
 register(host,['Parent','Child','Class','Outstanding','Phone','Action'],rows.map((r,i)=>{
   const children=r.children||[];
   return [person(r),children.map(c=>esc(c.student)).join('<br>'),children.map(c=>esc(c.class_name)).join('<br>'),money(r.total_outstanding),esc(r.guardian_phone||'—'),manage([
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
function overview(root,data,caps){
   const slot=document.createElement('div');queueMicrotask(()=>{if(root.isConnected){root.append(slot);void window.mountSchoolFees?.(slot)}});
   queueMicrotask(()=>{if(slot.isConnected){const setup=document.createElement('div');slot.prepend(setup);void window.schoolSettlementSetup?.(setup)}});
 const host=document.createElement('div');host.className='finance-metrics';
 root.querySelector('.finance-filterbar').after(host);
 totals(host,data.metrics||{});
 const extra=document.createElement('details');extra.className='panel ac-accounts';
 extra.innerHTML='<summary>Outstanding and settled accounts</summary><div></div>';
 root.append(extra);
 extra.ontoggle=()=>{
   if(!extra.open||extra.lastElementChild.classList.contains("ac-register"))return;
   register(extra.lastElementChild,['Student','Class','Due','Paid','Balance','Status','Action'],(data.statements||[]).map(r=>accountRow(r,caps,()=>window.EdusentiaFinanceAccounts.renderTab())),{noun:'accounts',title:'No fee accounts'});
 };
}
window.EdusentiaAccountContent={overview,dashboard,enhance,statements,guardians,history,metrics,missing,icon,safe,register,act,manage};
})();
