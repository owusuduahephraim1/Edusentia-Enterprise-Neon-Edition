/* School administration presentation. The shell owns navigation, entitlements,
 * data and all mutations. Keep the same form fields and bound controls. */
(()=>{
  "use strict";
  const app=document.getElementById("appShell"), root=document.getElementById("content");
  const nav=document.getElementById("mainNav"), shell=window.EdusentiaShell;
  if(!app||!root||!nav||!shell)return;
  const $=(s,el=root)=>el.querySelector(s), all=(s,el=root)=>Array.from(el.querySelectorAll(s));
  const label=node=>node?.textContent.trim()||"";
  function el(tag,cls,text){
    const n=document.createElement(tag);n.className=cls;
    if(text!==undefined)n.textContent=text;
    return n;
  }
  function button(title,fn,style="secondary"){
    const b=el("button","button small "+style,title);
    b.type="button";b.onclick=fn;return b;
  }
  const paths={
    bell:"M5 10a7 7 0 0 1 14 0c0 6 2 6 2 8H3c0-2 2-2 2-8M10 21q2 2 4 0M12 2V1",
    people:"M3 21v-2a5 5 0 0 1 5-5h3a5 5 0 0 1 5 5v2M9.5 3a4 4 0 1 0 .01 0M17 4a4 4 0 0 1 0 7M18 15q4 1 4 6",
    cap:"M2 9l10-5 10 5-10 5zM6 12v5q6 5 12 0v-5M22 9v7",
    calendar:"M3 5h18v16H3zM7 3v4m10-4v4M3 10h18M8 15l3 3 5-5",
    file:"M5 2h9l5 5v15H5zM14 2v6h5M9 12h6M9 16h4",
    chart:"M3 3v18h18M7 16v-4m5 4V6m5 10V9",
    check:"M12 2a10 10 0 1 0 .01 0M7 12l3 3 7-7",
    shield:"M12 2l9 4v6q-1 7-9 10-8-3-9-10V6zM8 12l3 3 5-6",
    school:"M2 21h20M4 21V9l8-5 8 5v12M10 21v-6h4v6M8 11h1m6 0h1M12 4V1h4",
    heart:"M12 21L4 13C-3 5 7 0 12 7c5-7 15-2 8 6zM9 12h6m-3-3v6",
    mail:"M2 5h20v14H2zM2 6l10 7 10-7",
    work:"M2 7h20v13H2zM8 7V3h8v4M2 12q10 4 20 0m-10 0v3",
    clock:"M12 2a10 10 0 1 0 .01 0M12 6v6l4 2",
    storage:"M3 6a9 4 0 1 0 18 0 9 4 0 1 0-18 0v12a9 4 0 0 0 18 0V6M3 12a9 4 0 0 0 18 0",
    copy:"M9 9h12v12H9zM5 15H3V3h12v2",
    book:"M12 6Q7 3 2 5v15q5-2 10 1 5-3 10-1V5q-5-2-10 1v15",
    key:"M14 12a6 6 0 1 0-3-3l-9 9v4h5v-3h4v-4zM16 7h.1"
  };
  function icon(name){
    const i=el("span","sa-icon");i.setAttribute("aria-hidden","true");
    i.innerHTML='<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[name]+'"/></svg>';
    return i;
  }
  function symbol(s){
    const rules={
      shield:/security|privacy|verified|health check|policy|protection/i,
      heart:/health|clinic|welfare|wellbeing/i,
      calendar:/calendar|term|period|attendance|appoint/i,
      cap:/students|academic|learners|pupils|enrolled|graduat/i,
      work:/teacher|staff|leadership|employment|leave/i,
      people:/user|people|principal|alumni|guardian|delegat/i,
      clock:/fail|pending|await|deadline|history|missing/i,
      file:/report|scheme|certificate|admission|document|template|record/i,
      check:/complete|publish|approved|active|success/i,
      bell:/notification|alerts/i,
      mail:/email|message|communication/i,
      chart:/class|usage|performance|progress/i,
      storage:/backup|storage|restore/i,
      school:/school|hostel|identity/i,
      key:/access|password|licence/i
    };
    return Object.keys(rules).find(key=>rules[key].test(s))||"book";
  }
  const titles={certificates:"Certificates and Awards",dashboard:"School Administration Dashboard",insights:"Academic Insights",accounts:"Accounts Office Staff",history:"Student Academic History",license_capacity:"Licence and Capacity"};
  const bell=$("#notificationButton span",app),oldBell=bell?.textContent;
  const pageTitle=$("#pageTitle",app),pageSubtitle=$("#pageSubtitle",app);
  let lastTenantSubtitle=null,previousSubtitle="";
  const headingText=node=>label(node).replace(/\s+/g," ").toLocaleLowerCase("en");
  function header(view,principal=false){
    const history=$('[data-view="history"] .nav-label',nav);
    if(history?.firstChild?.nodeType===3&&label(history.firstChild)==="Academic History")history.firstChild.data=titles.history;
    for(const n of [bell,$('[data-view="notifications"] .nav-icon',nav)])if(n&&!$("svg",n))n.replaceChildren(icon("bell"));
    // The shell's live route title remains the source of truth, including
    // externally registered routes and Student Services subpages.
    if(label(pageTitle)==="Password Change Required")return;
    const title=principal?(view==="dashboard"?"Principal Dashboard":null):titles[view];
    if(pageTitle&&title&&label(pageTitle)!==title)pageTitle.textContent=title;
    const tenant=shell.state.boot?.tenant||{};
    const name=String(tenant.name||shell.state.session?.membership?.tenantName||"Registered school");
    if(pageSubtitle){
      if(label(pageSubtitle)!==lastTenantSubtitle)previousSubtitle=label(pageSubtitle);
      if(label(pageSubtitle)!==name)pageSubtitle.textContent=name;
      lastTenantSubtitle=name;
    }
  }
  function removeDuplicateTitles(){
    const title=headingText(pageTitle);
    // Preserve form controls, dialogs, meaningful section headings and action
    // handlers. Only a heading repeating the active page title is redundant.
    for(const h of all("h1,h2,h3,h4,[role=heading]")){
      const duplicate=Boolean(title&&headingText(h)===title&&!h.closest("dialog,[role=dialog]")&&!$("button,a,input,select,textarea,[tabindex]",h));
      h.toggleAttribute("data-sa-duplicate-title",duplicate);
    }
  }
  function restoreSubtitle(){
    if(pageSubtitle&&lastTenantSubtitle&&label(pageSubtitle)===lastTenantSubtitle)pageSubtitle.textContent=previousSubtitle;
    lastTenantSubtitle=null;previousSubtitle="";
  }
  function decorate(){
    for(const box of all(".stat-card,.hr-metric,.ssm,.gh-stat,.sba-metric,.teacher-library-metric,.metric-row>.metric")){
      if($(":scope > .sa-icon",box))continue;
      const old=$(":scope > .stat-icon",box),name=label($("span:not(.stat-icon)",box))||label(box);
      const i=icon(symbol(name));if(old)old.replaceWith(i);else box.prepend(i);
      box.classList.add("sa-kpi");
    }
    for(const h of all(".panel-header h3,.section-title h4,.ssp>h3,.panel>h3,.hr-panel>h3,.empty>strong")){
      if(!$(".sa-icon",h)&&!$("button,input,select,img,svg",h))h.prepend(icon(symbol(label(h))));
    }
    for(const item of all(".status,.hr-badge,.ssb")){
      const s=label(item).toLowerCase();
      const tone=/^(active|published|issued|complete|completed|printed|verified|compliant|success|healthy|available|ready|accepted|paid|enabled)$/.test(s)?"green":
        /^(draft|inactive|expired|archived|optional|not linked|disabled)$/.test(s)?"grey":
        /^(failed|rejected|withdrawn|blocked|overdue|revoked|denied|critical)$/.test(s)?"red":
        /^(pending|in progress|awaiting|approved|warning|due|missing)/.test(s)?"amber":s==="suspended"?"purple":"blue";
      if(item.dataset.saTone!==tone)item.dataset.saTone=tone;
    }
    for(const b of all(".bar-item b"))if(/^\d+(\.\d+)?$/.test(label(b)))b.append("%");
  }
  function copy(value){
    const b=button("",async()=>{
      try{await navigator.clipboard.writeText(value);b.replaceChildren(icon("check"));b.title="Copied";}
      catch{b.textContent="Copy failed";}
      setTimeout(()=>{b.replaceChildren(icon("copy"));b.title="Copy";},2000);
    },"sa-copy");
    b.append(icon("copy"));b.title="Copy";b.setAttribute("aria-label","Copy full value");return b;
  }
  const actions={SELECT:"Viewed records",INSERT:"Created record",UPDATE:"Changed record",DELETE:"Deleted record",TRUNCATE:"Cleared records"};
  function readable(){
    const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT),nodes=[];
    const id=/\b(?:[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}|[a-f0-9]{32,})\b/ig;
    while(walker.nextNode()){
      const n=walker.currentNode,s=n.data.trim();
      if(!s||n.parentElement.closest("style,script,textarea,select,svg,dialog,.sa-copy,[contenteditable]"))continue;
      if((s.startsWith("{")&&s.endsWith("}"))||(s.startsWith("[")&&s.endsWith("]")&&n.parentElement.matches("pre,.json-preview"))){
        try{
          const data=JSON.parse(s);
          const checks=["healthy","database","storage","backup"].filter(k=>typeof data[k]==="boolean");
          n.data=checks.map(k=>(k==="healthy"?"Health":k[0].toUpperCase()+k.slice(1))+(data[k]?" ✓":" needs attention")).join(" · ")||"Details recorded";
        }catch{/* Plain text, not a data object. */}
      }else if(Object.hasOwn(actions,s)&&n.parentElement.closest("td,button,.status"))n.data=actions[s];
      else if(s.length>=32&&s.search(id)!==-1)nodes.push(n);
    }
    for(const n of nodes){
      const parts=[];let last=0;
      for(const m of n.data.matchAll(id)){
        parts.push(n.data.slice(last,m.index),m[0].slice(0,6)+"…"+m[0].slice(-5));
        if(!n.parentElement.closest("a,button,label"))parts.push(copy(m[0]));
        last=m.index+m[0].length;
      }
      n.replaceWith(...parts,n.data.slice(last));
    }
  }

  const pagers=new WeakMap(),rowMenus=new WeakSet();
  let nextMenu=0;
  function manage(cell,view,person){
    if(!cell||cell.closest("dialog")||cell.colSpan>1)return;
    if(rowMenus.has(cell)){
      // Admissions can add its permitted controls after the initial row paint.
      const menu=$(".sa-menu",cell);
      if(menu)for(const b of all("[data-applicant-actions-v1]",cell))if(!menu.contains(b))menu.append(b);
      return;
    }
    const controls=all("button:not(.sa-copy)",cell);
    if(!controls.length||cell.querySelector("input,select,textarea"))return;
    if(view==="accounts"&&$(".status.draft",cell.parentElement)&&$('[data-view="users"]',nav)){
      const link=button("Link login in Users and Access",()=>$('[data-view="users"]',nav)?.click());
      controls[0].parentNode.append(link);controls.push(link);
    }
    if(!["principal","students","teachers","staff","accounts","delegations","timetable","academics","student_services"].includes(view))return;
    if(view==="academics"&&(!cell.querySelector("[data-class-edit],[data-assignment-edit],[data-subject-edit]")))return;
    if(view==="student_services"&&controls.length<3&&!$('[data-sstab="admissions"].on'))return;
    const holder=controls[0].parentElement;
    if(!controls.every(x=>x.parentElement===holder))return;
    rowMenus.add(cell);
    const admissions=view==="student_services"&&$('[data-sstab="admissions"].on');
    const box=el("div","sa-menu"),trigger=button(admissions?"Review":"Manage  •••",null,"outline sa-trigger");
    trigger.setAttribute("aria-label",(admissions?"Review ":"Manage ")+person);
    holder.insertBefore(trigger,controls[0]);holder.append(box);box.append(...controls);
    if(view==="timetable"){trigger.textContent="•••";trigger.className="button ghost sa-trigger";}
    popover(trigger,box);
  }
  function popover(trigger,box){
    box.id="sa-actions-"+(++nextMenu);
    if(typeof box.showPopover==="function"){
      box.popover="auto";trigger.setAttribute("popovertarget",box.id);
      const position=()=>{
        const r=trigger.getBoundingClientRect();
        box.style.left=Math.max(8,Math.min(innerWidth-box.offsetWidth-12,r.right-box.offsetWidth))+"px";
        box.style.top=Math.max(8,r.bottom+box.offsetHeight+10<innerHeight?r.bottom+4:r.top-box.offsetHeight-4)+"px";
      };
      box.addEventListener("toggle",()=>{if(box.matches(":popover-open"))position();});
      box.addEventListener("click",()=>{if(box.isConnected&&box.matches(":popover-open"))box.hidePopover();});
    }else{
      box.hidden=true;trigger.setAttribute("aria-expanded","false");
      trigger.onclick=()=>{box.hidden=!box.hidden;trigger.setAttribute("aria-expanded",String(!box.hidden));};
      box.onclick=()=>{box.hidden=true;trigger.setAttribute("aria-expanded","false");};
    }
  }
  function filters(table,view){
    const bar=el("div","sa-filters");
    const search=el("input","");search.type="search";search.placeholder="Search "+(view==="audit"?"audit events":"records");
    search.setAttribute("aria-label",search.placeholder);bar.append(search);
    const field=(i,name)=>{
      const select=el("select","");select.setAttribute("aria-label",name);
      select.add(new Option("All "+name,""));
      const values=new Set(Array.from(table.tBodies[0].rows,r=>label(r.cells[i])));
      for(const s of values)if(s)select.add(new Option(s,s));
      bar.append(select);return row=>!select.value||label(row.cells[i])===select.value;
    };
    const checks=[row=>label(row).toLowerCase().includes(search.value.toLowerCase().trim())];
    if(view==="audit"){
      const date=el("input","");date.type="date";date.setAttribute("aria-label","Event date");bar.append(date);
      checks.push(field(1,"actions"),row=>{
        if(!date.value)return true;
        const d=new Date(row.dataset.when||label(row.cells[0]));
        return d.toDateString()===new Date(date.value+"T00:00:00").toDateString();
      });
    }else if(view==="school_calendar")checks.push(field(0,"events"));
    else checks.push(field(3,"statuses"));
    return {bar,match:row=>checks.every(test=>test(row))};
  }
  // Keep server pagination and the original table intact, including editable
  // inputs, export data, and bindings on individual rows.
  const recordLimit=shell.recordPageSize??6;
  function paginate(table,view,shared=false){
    const body=table.tBodies[0];
    if(!body||table.closest("dialog,.ac,#reportResults")||
      (view==="reports"&&$("#reportPrevious")&&table.querySelector("[data-report-open],[data-open-report]")))return;
    const host=table.parentElement.matches(".table-wrap,.sst,.gh-table-wrap,.sba-table-scroll,.wrap,.hr-table,[class*='scroll']")?table.parentElement:table;
    if(host.nextElementSibling?.querySelector("#reportPrevious")||host.nextElementSibling?.matches(".pagination,.pager"))return;
    if(host.nextElementSibling?.matches(".panel-footer")&&host.nextElementSibling.querySelector("button"))return;
    if(shared&&table.parentElement.querySelector(":scope > footer .tw-pager"))return;
    const old=pagers.get(table);
    if(old?.body===body&&old.rows.length===body.rows.length&&old.rows.every((r,i)=>body.rows[i]===r)&&old.footer.isConnected)return;
    old?.footer.dispose?.();old?.footer.remove();old?.filter?.bar?.remove();pagers.delete(table);
    const footer=el("div","sa-pages");
    const rows=Array.from(body.rows).filter(r=>!(r.cells.length===1&&r.cells[0].colSpan>1));
    if(shared&&rows.length<=recordLimit&&!host.parentElement?.directoryPages){
      rows.forEach(r=>r.classList.remove("sa-away"));return;
    }
    if(!rows.length)return;
    const filter=shared?null:table.localFilter||((table.closest("#auditRows")||view==="school_calendar"||view==="certificates"&&label(table.tHead?.rows[0]?.cells[0])==="Batch")?filters(table,view):null);
    pages(rows,host,footer,filter,view);
    pagers.set(table,{body,footer,filter,rows:Array.from(body.rows)});
  }
  // Keep the original records mounted for editing, selection, print and export.
  function cards(){
    const lists=[
      [".ar-list,.managed-card-list,.gh-evidence-list,.gh-records,.stack-list,.eds-billing-orders,.bar-list,.timeline,.sa-guardians,.sa-agenda",
        ":scope > :is(.ar-line,article,.gh-evidence-item,.gh-record,.eds-billing-order,.bar-item,.diff-row,.timeline-item,.sa-guardians>p,.sa-agenda>div)"],
      ["#gw-inbox",".gw-update"],
      [".gw-card",":scope > :is(.gw-row,.gw-payment)"],
      [".chip-list",":scope > .chip"],
      [".gw-grid",":scope > .gw-card"],
      [".principal-reviews,.student-portal-notifications,.student-portal-result-list",
        ":scope > :is(article,.student-portal-result-card)"],
      [".card-list,.event-list,.history-list,.audit-list,.notification-list,.record-list,.panel-body > ul,.panel-body > ol",
        ":scope > :is(li,article,div:not(.empty,.panel-header,.button-row))"]
    ];
    for(const [selector,items] of lists)for(const list of all(selector)){
      if(list.closest("dialog,.ac"))continue;
      const rows=all(items,list),old=pagers.get(list);
      if(old?.rows.length===rows.length&&old.rows.every((r,i)=>r===rows[i])&&old.footer.isConnected)continue;
      old?.footer.dispose?.();old?.footer.remove();pagers.delete(list);
      if(rows.length<=recordLimit){
        if(old){
          rows.forEach(r=>r.classList.remove("sa-away"));
          if(list.id==="gw-inbox")all("h3,.notice-group",list).forEach(n=>n.classList.remove("sa-away"));
        }
        continue;
      }
      const footer=el("div","sa-pages");
      pages(rows,list,footer,null,"cards");
      pagers.set(list,{footer,rows});
    }
  }
  function pages(rows,host,footer,filter,view){
    const info=el("span",""),group=el("div","");
    info.setAttribute("aria-live","polite");
    const limit=recordLimit;
    // The attendance editor mounts both layouts. Drive both from one page
    // and keep every select mounted for the full-register save.
    const mirrors=host.matches(".attendance-desktop-table")?
      all(".attendance-mobile-list [data-attendance-card]",host.parentElement):[];
    const remote=host.parentElement?.directoryPages;
    const offset=remote?(remote.index-1)*remote.size:0;
    let page=remote?.last?Math.ceil(rows.length/limit):1;
    function draw(){
      const list=rows.filter((row,i)=>!mirrors[i]?.hidden&&!row.hidden&&row.style.display!=="none"&&(!filter||filter.match(row)));
      page=Math.min(page,Math.max(1,Math.ceil(list.length/limit)));
      const start=(page-1)*limit,shown=new Set(list.slice(start,start+limit));
      rows.forEach((row,i)=>{
        row.classList.toggle("sa-away",!shown.has(row));
        mirrors[i]?.classList.toggle("sa-away",!shown.has(row));
      });
      if(view==="id_cards"){
        for(const record of shown)if(record.loadPortrait){record.loadPortrait();delete record.loadPortrait;}
      }
      if(host.id==="gw-inbox"){
        for(const section of all(".notice-group",host))section.classList.toggle("sa-away",!section.querySelector(".gw-update:not(.sa-away)"));
        for(const day of all(":scope > h3",host)){
          let visible=false;
          for(let n=day.nextElementSibling;n&&!n.matches("h3");n=n.nextElementSibling)if(shown.has(n)){visible=true;break;}
          day.classList.toggle("sa-away",!visible);
        }
      }
      info.textContent=list.length?"Showing "+(offset+start+1)+"–"+(offset+Math.min(start+limit,list.length))+" of "+(remote?.total||list.length):"Showing 0 of 0";
      const pages=Math.max(1,Math.ceil(list.length/limit));
      const jump=p=>{
        if(p>pages||p<1){
          if(remote){
            const scope=host.parentElement;
            remote.load(remote.index+(p>pages?1:-1),p<1).then(()=>{
              if(!scope.isConnected)return;
              scope.scrollIntoView({block:"start"});
            });
          }
          return;
        }
        page=p;draw();const target=mirrors.length?host.parentElement:host;
        if(target.getBoundingClientRect().top<0)target.scrollIntoView({block:"start"});
      };
      const prev=button("Previous",()=>jump(page-1),"ghost"),next=button("Next",()=>jump(page+1),"ghost");
      prev.disabled=page===1&&!offset;next.disabled=page>=pages&&(!remote||offset+list.length>=remote.total);
      group.replaceChildren(prev);
      const first=Math.max(1,Math.min(page-1,pages-2));
      for(let p=first;p<=Math.min(pages,first+2);p++){
        const n=button(p+offset/limit,()=>jump(p),p===page?"primary":"ghost");if(p===page)n.setAttribute("aria-current","page");group.append(n);
      }
      group.append(next);
    }
    if(filter?.bar){host.before(filter.bar);filter.bar.oninput=()=>{page=1;draw();};}
    for(const control of filter?.controls||[])control.addEventListener("input",()=>{if(footer.isConnected){page=1;draw();}},{signal:filter.signal});
    footer.setAttribute("role","group");footer.setAttribute("aria-label","Record pages");
    if(host.matches("#gw-inbox,.gw-card,.principal-reviews"))host.append(footer);
    else host.after(footer);
    footer.append(info,group);draw();
    // Filtering changes visibility independently of pagination. Ignore our
    // own display class and observe only records, never the pager controls.
    const refresh=new MutationObserver(()=>{if(footer.isConnected){page=1;draw();}});
    for(const row of [...rows,...mirrors])refresh.observe(row,{attributes:true,attributeFilter:["hidden","style"]});
    footer.dispose=()=>refresh.disconnect();
    footer.source=rows[0].closest("table")||host;
    if(host.closest("#timetableResults")&&host.hidden)footer.hidden=true;
  }
  function tables(view){
    for(const table of all("table")){
      if(!table.tHead||!table.tBodies.length||table.closest("dialog"))continue;
      table.classList.add("sa-table");
      const last=table.tHead.rows[0]?.cells;
      if(last?.length&&!label(last[last.length-1])&&table.querySelector("tbody td:last-child button"))last[last.length-1].append("Actions");
      const headings=Array.from(last||[],c=>label(c).replace(/Out of/g," / ")||"Actions");
      if(view==="audit"&&table.closest("#auditRows")){
        const th=table.tHead.rows[0].cells[4];if(label(th)==="Actor")th.textContent="By";
        for(const r of table.tBodies[0].rows){
          const name=r.cells[2];if(name&&label(name).includes("_"))name.textContent=label(name).replaceAll("_"," ");
        }
      }
      for(const body of table.tBodies)for(const r of body.rows){
        if(!r.cells.length)continue;
        if(r.dataset.saReady&&r.cells[0].hasAttribute("data-sa-label")){
          if(view==="student_services")manage(r.cells[r.cells.length-1],view,label(r.cells[0]));
          continue;
        }
        r.dataset.saReady="1";
        const person=label($("strong,.sba-learner",r.cells[0])||r.cells[0]);
        for(const c of r.cells)c.dataset.saLabel=c.colSpan>1?"":headings[c.cellIndex]||"";
        if(/^(student|staff|teacher|principal|user|learner|applicant|delegate|student \/ staff)$/i.test(headings[0])&&person&&r.cells.length>1&&!$("img,.cell-main,.avatar,.reg-person,input",r.cells[0])){
          const words=person.split(/\s+/);r.cells[0].dataset.initials=(words[0][0]+(words.length>1?words.at(-1)[0]:"")).toUpperCase();
        }
        if(view==="students"){
          const admission=$(".eds-student-public-admission",r);
          if(admission&&label(admission)!=="—")admission.after(copy(label(admission)));
        }
        if(view==="staff"){
          const pill=$(".hr-badge",r);if(pill&&label(pill).toLowerCase()==="approved")pill.dataset.leave="approved";
        }
        manage(r.cells[r.cells.length-1],view,person);
      }
      paginate(table,view);
    }
  }

  function calendar(){
    const form=$("#schoolClosureForm");
    if(!form||$(".sa-calendar"))return;
    const start=form.elements.start_date.min,end=form.elements.start_date.max;
    if(!start||!end)return;
    const records=all("tr[data-start]").map(row=>({start:row.dataset.start,end:row.dataset.end,type:label($("strong",row)),name:label($("small",row))}));
    const panel=el("section","panel pad sa-calendar"),head=el("div","section-title"),month=el("h4",""),body=el("div","sa-month"),agenda=el("div","sa-agenda");
    const today=new Date().toISOString().slice(0,10),ym=d=>d.slice(0,7);
    let value=ym(today<start?start:today>end?end:today);
    const prev=button("‹",()=>move(-1)),next=button("›",()=>move(1));
    prev.setAttribute("aria-label","Previous month");next.setAttribute("aria-label","Next month");
    const add=button("+ Add closure",()=>{form.elements.closure_type.focus();form.scrollIntoView({block:"center"});},"primary");
    const controls=el("div","button-row");controls.append(prev,next,add);head.append(month,controls);
    const tabs=el("div","tabs");
    let filter="";
    for(const type of ["",...new Set(records.map(x=>x.type))]){
      const b=button(type||"All",()=>{filter=type;paint();});b.dataset.type=type;tabs.append(b);
    }
    function move(step){
      const d=new Date(value+"-01T00:00:00Z");d.setUTCMonth(d.getUTCMonth()+step);
      value=ym(d.toISOString());paint();
    }
    function paint(){
      const d=new Date(value+"-01T00:00:00Z");
      month.textContent=d.toLocaleDateString("en-GB",{month:"long",year:"numeric",timeZone:"UTC"});
      prev.disabled=value<=ym(start);next.disabled=value>=ym(end);
      for(const b of tabs.children)b.setAttribute("aria-pressed",String(b.dataset.type===filter));
      body.replaceChildren();agenda.replaceChildren();
      const list=records.filter(x=>(!filter||x.type===filter)&&ym(x.start)<=value&&ym(x.end)>=value).sort((a,b)=>a.start.localeCompare(b.start));
      for(const day of ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"])body.append(el("b","",day));
      for(let j=(d.getUTCDay()+6)%7;j>0;j--)body.append(el("span",""));
      while(ym(d.toISOString())===value){
        const iso=d.toISOString().slice(0,10),cell=el("div",today===iso?"sa-today":"",d.getUTCDate());
        if(iso<start||iso>end)cell.classList.add("sa-muted");
        for(const x of list)if(iso>=x.start&&iso<=x.end)cell.append(el("small","",x.name||x.type));
        body.append(cell);d.setUTCDate(d.getUTCDate()+1);
      }
      for(const x of list){
        const row=el("div","");row.append(icon("calendar"),el("strong","",x.name||x.type),el("span","status",x.type),el("small","",x.start+(x.end!==x.start?" – "+x.end:"")));agenda.append(row);
      }
      if(!list.length)agenda.append(el("p","muted","No school closures in this month."));
    }
    panel.append(head,tabs,body,agenda);form.closest("section").before(panel);paint();
  }
  function notice(parent,text,kind=""){
    const n=el("div","sa-notice "+kind);n.append(icon(kind?"shield":"file"),el("strong","",text));parent.prepend(n);return n;
  }
  function services(){
    for(const [key,name] of [["health","Health Clinic"],["hostel","Boarding Hostel"]]){
      const tab=$('[data-sstab="'+key+'"]');if(tab&&label(tab)!==name)tab.textContent=name;
    }
    const staff=$('[data-sstab="staff"]'),card=$(".ssms")?.closest(".ssp")?.nextElementSibling;
    if(!card||!$('[data-sstab="overview"].on')||$(".sa-links"))return;
    if(staff)card.append(button("+ New appointment",()=>staff.click(),"primary"));
    const links=el("div","sa-links");
    for(const item of all('.sstabs button:not([data-sstab="overview"]):not([data-sstab="staff"])')){
      const b=button(label(item),()=>item.click(),"sa-link");b.prepend(icon(symbol(label(item))));b.append(el("small","","View "+label(item).toLowerCase()+" →"));links.append(b);
    }
    card.after(links);
  }
  function plans(view){
    const renew=()=>{
      if(view==="license_capacity")shell.navigate("plan_upgrade");
      else $("#edusentiaBillingMount,#planUpgradeForm")?.scrollIntoView({block:"center"});
    };
    const expiry=all(".stat-card,.metric").find(n=>/^(remaining|expiry)$/i.test(label($("span:not(.sa-icon,.stat-icon)",n))));
    if(expiry&&!$(".sa-expiry")){
      const v=label($("strong",expiry));
      const end=new Date(v).valueOf();
      const days=/^(\d+) days? remaining$/i.test(v)?parseInt(v,10):v==="Expired"?0:
        Number.isFinite(end)?Math.max(0,Math.ceil((end-Date.now())/86400000)):NaN;
      const text=days===0?"Licence expired":days<=14?"Licence expires in "+days+(days===1?" day":" days"):"Licence renewal";
      const banner=notice(root,text,days<=14?"sa-danger":"");banner.classList.add("sa-expiry");
      banner.append(button("Renew now",renew,"primary"));
    }
    for(const card of all(".grid.three>.panel")){
      const name=label($("h4",card)).toLowerCase();
      if(name==="professional"&&!$(".sa-popular",card)){
        card.classList.add("sa-featured");card.prepend(el("span","sa-popular","★ Most popular"));
      }
      const radio=all('[name="edsBillingPlan"]').find(i=>i.value.toLowerCase()===name);
      if(!radio)continue;
      let b=$(".sa-choose",card);
      if(!b){b=button("Choose plan",null,"outline sa-choose");card.append(b);}
      b.onclick=()=>{radio.click();$("#edusentiaBillingMount")?.scrollIntoView({block:"start"});};
      b.disabled=radio.disabled;
      const quote=label($(".eds-plan-pick-title small",radio.closest("label")));
      if(quote&&b.title!==quote){b.title=quote;b.textContent="Choose plan · "+quote;}
    }
  }
  function enhance(view){
    const heads=all(":scope>.page-head,[data-accountant-directory-root]>.page-head,.hr-workspace>.page-head");
    for(const head of heads){
      head.classList.add("sa-head");
      const summary=$(":scope>div:first-child>p",head);
      if(view==="notifications"&&summary&&/unread/i.test(label(summary)))summary.classList.add("sa-count");
    }
    if(view==="notifications"){
      const family=$("#familyUpdates");
      if(family&&$("h4",family)&&!$(".sa-guardians",family)){
        const list=el("div","sa-guardians");
        const links=all(":scope>p:has(button)",family);
        if(links.length){links[0].before(list);list.append(...links);}
      }
    }
    if(view==="dashboard"){
      for(const b of all("[data-dashboard-view]"))if(!$(".sa-icon",b))b.prepend(icon(symbol(label(b))));
    }
    if(view==="student_services"){
      services();
      const current=$(".sstabs .on");
      if(current)for(const h of all(".ssp>.page-head>h3"))if(label(h)===label($("#pageTitle",app)))h.hidden=true;
    }
    if(view==="school_calendar")calendar();
    if(view==="timetable"){
      const add=$("#timetableAdd");if(add&&/^add (period|entry|timetable entry)$/i.test(label(add)))add.textContent="+ Add slot";
    }
    if(view==="accounts"&&$("#accountantDirectorySearch")&&!$(".sa-notice")){
      notice($("#accountantDirectorySearch").closest(".panel"),"Add and maintain Accountant directory records. Login accounts are created separately in Users and Access.");
    }
    if(view==="history"){
      const number=all(".metric").find(n=>/^admission number/i.test(label(n)));
      const value=number&&$("strong",number);
      const name=number?.closest(".panel")?.querySelector("h4");
      if(name&&!name.dataset.monogram){
        const words=label(name).split(/\s+/);
        name.dataset.monogram=(words[0][0]+(words.length>1?words.at(-1)[0]:"")).toUpperCase();
      }
      if(value&&!$(".sa-copy",number)&&label(value)!=="—")value.after(copy(label(value)));
    }
    if(view==="ghana_standards"){
      for(const stat of all(".gh-stat")){
        const counts=label($("strong",stat)).match(/^(\d+)\/(\d+)$/);
        if(!counts||!Number(counts[2])||$("progress",stat))continue;
        const p=el("progress","");p.max=+counts[2];p.value=+counts[1];p.setAttribute("aria-label","Evidence documented");stat.append(p);
      }
    }
    if(view==="delegations"&&$("#delegationForm")&&!$(".sa-assign")){
      const form=$("#delegationForm"),panel=form.closest(".panel"),b=button("+ Assign delegation",()=>{form.hidden=false;$("select",form)?.focus();},"primary sa-assign");
      form.hidden=true;$(".panel-header",panel).append(b);
    }
    if(view==="audit"){
      const reset=$("#auditResetAll"),danger=$(".license-banner.restricted");
      if(reset&&danger&&!danger.contains(reset)){danger.classList.add("sa-danger");danger.append(reset);}
    }
    if(view==="compliance"&&$("#retentionAdd")&&!$(".sa-notice")){
      const n=notice(root,"MFA "+(shell.state.boot?.capabilities?.assuranceLevel>=2?"verified":"required"),"sa-secure");
      n.append(button("Account security",()=>shell.navigate("settings")));
    }
    if(view==="backup_restore"&&$("#restoreZipFile")){
      const card=$("#restoreZipFile").closest(".panel");
      if(card&&!$(".sa-notice",card))notice(card,"Restore will replace current data.","sa-danger");
    }
    if(view==="license_capacity")plans(view);
  }
  // School-admin registers use the original bound actions and scoped API responses.
  Object.assign(paths,{
    award:"M12 2a7 7 0 1 0 .01 0M8 15l-2 7 6-3 6 3-2-7M9 9l2 2 4-4",
    grid:"M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
    flask:"M9 3h6M10 3v7L4 20h16l-6-10V3M8 14h8",
    screen:"M2 4h20v13H2zM8 21h8M12 17v4",
    filter:"M2 4h20l-8 9v7l-4-2v-5z",
    down:"M5 9l7 7 7-7", plus:"M12 4v16M4 12h16",
    stack:"M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5",
    gear:"M12 8a4 4 0 1 0 .01 0M9 2h6l1 3 4 1 2 5-2 2v4l-4 3-1 2H9l-1-3-4-1-2-5 2-3V6l4-1z",
    download:"M12 2v13m-5-5 5 5 5-5M3 16v5h18v-5",
    refresh:"M20 10a8 8 0 1 0-1 7M20 3v7h-7",
    alert:"M12 3l10 18H2zM12 9v5m0 3v.5",
    eye:"M2 12Q12-4 22 12Q12 28 2 12M12 9a3 3 0 1 0 .01 0",
    card:"M2 4h20v16H2zM5 15q3-5 6 0M8 8a1.5 1.5 0 1 0 .01 0M14 9h5m-5 5h3",
    star:"M12 2l3 7 7 1-5 5 1 7-6-4-6 4 1-7-5-5 7-1z"
  });
  const row=(cls,...nodes)=>{const n=el("div",cls);n.append(...nodes);return n;};
  const initials=name=>String(name||"").trim().split(/\s+/).filter(Boolean).map(w=>w[0]).filter((_,i,a)=>!i||i===a.length-1).join("").toUpperCase();
  function tool(title,art,fn,style="outline"){
    const b=button(title,fn,style);b.prepend(icon(art));return b;
  }
  function select(title,choices){
    const s=el("select","");s.setAttribute("aria-label",title);
    s.add(new Option(title,""));
    for(const v of new Set(choices.filter(Boolean)))s.add(new Option(v,v));
    return s;
  }
  function search(title){
    const n=el("input","reg-search");n.type="search";n.placeholder=title;n.setAttribute("aria-label",title);return n;
  }
  function disclosure(name,art,panel){
    const b=tool(name,art,()=>{panel.hidden=!panel.hidden;b.setAttribute("aria-expanded",String(!panel.hidden));});
    panel.hidden=true;b.setAttribute("aria-expanded","false");return b;
  }
  function person(name,caption,i){
    return row("reg-person",el("span","reg-avatar hue"+i%5,initials(name)),row("cell-copy",el("strong","",name||"—"),el("small","",caption||"")));
  }
  function readTable(table,controls,match){
    for(const c of controls)c.filterAbort?.abort();
    const abort=new AbortController();
    for(const c of controls)c.filterAbort=abort;
    table.localFilter={match,controls,signal:abort.signal};
  }
  // Keep route actions in their original content header on every viewport.
  // The sticky identity header is the same size and structure on all pages.
  function registers(view){
    const enabled=["reports","timetable","certificates","id_cards"].includes(view);
    app.classList.toggle("reg-page",enabled);
    if(enabled){
      const head=$(":scope>.page-head"),actions=head&&$(".page-actions",head);
      if(actions)actions.classList.add("reg-actions");
      if(view==="timetable")schedule();
      if(view==="reports")reports();
      if(view==="certificates")certificates();
      if(view==="id_cards")identity();
    }
  }
  function schedule(){
    const form=$("#timetableSelector");
    if(!form?.academicTerms)return;
    const clazz=$("#timetableClass"),year=$("#timetableYear");
    if(!form.controlsUI){
      for(const node of [year,clazz])if(!node.options[0]?.value)node.remove(0);
      const term=select("Term",[]),q=search("Search timetable…");
      const field=(name,node)=>{const f=el("label","reg-field",name);f.append(node);return f;};
      const more=row("reg-row reg-extra",field("Academic year",year));
      const filter=disclosure("Filters","filter",more);
      const fill=()=>{
        const list=form.academicTerms.filter(x=>String(x.academic_year_id)===year.value);
        term.replaceChildren();
        for(const item of list)term.add(new Option(item.name,item.id,false,!!item.is_active));
        if(!list.length)term.add(new Option("Full year",""));
        term.disabled=!list.length;
      };
      year.addEventListener("change",fill);fill();
      const reset=tool("Reset","refresh",()=>{
        form.reset();fill();q.value="";clazz.dispatchEvent(new Event("change"));
      },"ghost");
      const slot=row("reg-slot"),tools=row("reg-row",field("Class",clazz),field("Term",term),filter,reset,slot);
      form.replaceChildren(tools,more);form.className="reg-time";
      const head=$(":scope>.page-head"),actions=row("page-actions reg-actions",q);head.append(actions);
      const help=el("small","reg-hint");help.setAttribute("aria-live","polite");
      form.append(help);
      const showTerm=()=>{
        const t=form.academicTerms.find(x=>String(x.id)===term.value);
        help.textContent=[t?.start_date&&t.end_date?t.start_date+" – "+t.end_date:"", "Weekly schedule shared across "+year.selectedOptions[0]?.text].filter(Boolean).join(" · ");
      };
      term.onchange=showTerm;year.addEventListener("change",showTerm);showTerm();
      form.controlsUI={slot,q,more,showTerm};
    }
    const container=$("#timetableResults"),head=container.firstElementChild;
    const {q,slot,more,showTerm}=form.controlsUI;
    if(!head?.schedule){if(slot.childElementCount)slot.replaceChildren();return;}
    if(head.dataset.styled)return;
    head.dataset.styled="1";head.hidden=true;
    const add=$("#timetableAdd",head);
    if(add){add.replaceChildren(icon("plus"),"Add slot");slot.replaceChildren(add);}
    showTerm();
    const table=$("table",container),{entries,roomNotes}=head.schedule;
    all("label.reg-filter",more).forEach(x=>x.remove());
    q.oninput=null;
    if(!table)return;
    const days=["Monday","Tuesday","Wednesday","Thursday","Friday"];
    const day=select("All days",days),teacher=select("All teachers",entries.map(e=>e.teacher_name));
    const wrap=el("label","reg-row reg-filter");wrap.append(day,teacher);more.append(wrap);
    const headings=table.tHead.rows[0].cells;
    headings[1].textContent="Period";headings[4].textContent="Room";
    const body=table.tBodies[0],records=Array.from(body.rows);
    records.forEach((r,i)=>{
      const e=entries[i],c=r.cells,split=roomNotes(e.notes);
      const idx=days.indexOf(e.day_of_week),subject=e.subject_name||"";
      c[0].replaceChildren(el("span","reg-tag hue"+idx,e.day_of_week));
      c[1].prepend(icon("clock"));
      const mark=/science/i.test(subject)?icon("flask"):/comput|ict/i.test(subject)?icon("screen"):el("b","",subject[0]||"");
      mark.classList.add("reg-tag","hue"+i%5);c[2].prepend(mark);
      c[3].prepend(el("span","reg-avatar hue"+(i+3)%5,initials(e.teacher_name)));
      c[4].replaceChildren(el("span","reg-room",split.room||"—"));
      if(split.notes)c[4].append(el("small","",split.notes));
      r.entry=e;
    });
    const compare=(a,b,direction=1)=>direction*(days.indexOf(a.entry.day_of_week)-days.indexOf(b.entry.day_of_week))||String(a.entry.period_start).localeCompare(String(b.entry.period_start));
    records.sort(compare);body.append(...records);
    let descending=false;
    const sort=button("Day ⇅",()=>{
      descending=!descending;
      headings[0].setAttribute("aria-sort",descending?"descending":"ascending");
      records.sort((a,b)=>compare(a,b,descending?-1:1));
      body.append(...records);pagers.get(table)?.footer.dispose?.();pagers.delete(table);
      $(".sa-pages",container)?.remove();
    },"ghost");
    headings[0].setAttribute("aria-sort","ascending");headings[0].replaceChildren(sort);
    readTable(table,[q,day,teacher],r=>(!day.value||day.value===r.entry.day_of_week)&&(!teacher.value||teacher.value===r.entry.teacher_name)&&r.textContent.toLowerCase().includes(q.value.trim().toLowerCase()));
  }
  function reports(){
    const actions=$("#reportTemplate")?.parentElement;
    if(actions&&!actions.dataset.styled){
      actions.dataset.styled="1";
      $("#reportTemplate").prepend(icon("grid"));$("#reportExport").prepend(icon("download"));
      const menu=row("sa-menu",$("#reportBulkDownload"),$("#reportBulkPublish"),$("#reportNew"));
      const trigger=tool("Bulk","stack",null,"primary");trigger.append(icon("down"));
      actions.append(trigger,menu);popover(trigger,menu);
      const term=$("#reportTerm"),bar=term.parentElement;
      const extra=row("reg-extra reg-row","Academic term",term);
      const options=disclosure("","filter",extra);options.setAttribute("aria-label","Filter by term");
      bar.append(options);bar.after(extra);
      const update=()=>{if(!term.value){extra.hidden=false;options.setAttribute("aria-expanded","true");}};
      term.addEventListener("change",update);update();
    }
    const host=$("#schoolReadiness"),summary=host?.firstElementChild;
    if(summary?.publication){
      const {r,termName,label:state}=summary.publication;
      const release=$("[data-release]",host),refresh=$("[data-recheck]",host);
      const detail=summary.nextElementSibling,scope=$("small",detail);
      const title=row("reg-term",icon("cap"),row("",el("small","","School publication"),el("strong","",termName.replace(" · "," ")),el("span","status",state)));
      const counts=row("reg-counts");
      for(const [name,value,caption] of [["Coverage",r.classes,"classes"],["Entries",r.learners,"learners"],["Entries",r.published,"published"],["Alert",r.learners-r.published-r.blocked,"ready"],["Alert",r.blocked,"incomplete"]]){
        counts.append(row("",el("small","",name),el("strong","",value),el("span","",caption)));
      }
      refresh.prepend(icon("refresh"));release.prepend(icon("check"));
      const band=row("panel reg-band",title,counts,row("reg-buttons",refresh,release));
      host.className="reg-publication";
      host.replaceChildren(band);
      if(scope)band.append(scope);
      if($("p",detail))host.prepend($("p",detail));
      if(r.issues.length){
        const box=el("details","panel reg-issues"),heading=el("summary","");
        heading.append(icon("alert"),row("",el("strong","","Outstanding work by teacher"),el("small","",r.issues.length+" outstanding "+(r.issues.length===1?"item":"items")+" before publication")),el("span","reg-collapse"));
        box.open=true;box.append(heading);
        const list=row("reg-list");
        for(const i of r.issues){
          const d=el("details","reg-issue"),line=el("summary","");
          const name=[i.class_name,i.subject_name||"Class report"].filter(Boolean).join(" ");
          line.append(icon(/science/i.test(name)?"flask":"book"),row("",el("strong","",name),el("small","",[i.teacher||i.class_teacher,i.issue].filter(Boolean).join(" • "))),el("span","reg-missing","Missing "+i.affected),icon("down"));
          d.append(line,el("p","",["Class teacher • "+(i.class_teacher||"Unassigned"),i.subject_name?"Subject teacher • "+(i.teacher||"Unassigned"):""].filter(Boolean).join("   ·   ")));
          list.append(d);
        }
        box.append(list);host.append(box);
        if(r.issues.length>recordLimit)pages(Array.from(list.children),list,row("sa-pages"),null,"cards");
      }
    }
    const table=$("#reportResults table");
    if(table&&!table.dataset.styled){
      table.dataset.styled="1";
      for(const [i,r] of Array.from(table.tBodies[0].rows).entries()){
        const c=r.cells,student=$("strong",c[0]);
        if(!student||c.length!==7)continue;
        const name=label(student),number=label($("small",c[0]));
        c[0].replaceChildren(person(name,number,i));
        c[1].replaceChildren(el("span","reg-tag hue"+(i%3),label(c[1])));
        const progress=el("progress","");progress.max=100;progress.value=parseFloat(label(c[3]))||0;progress.setAttribute("aria-label",name+" average");c[3].append(progress);
        const more=button("•••",null,"ghost"),menu=row("sa-menu",button("Copy report number",async()=>{
          try{await navigator.clipboard.writeText(number);more.textContent="✓";}catch{more.textContent="Copy failed";}
          setTimeout(()=>more.textContent="•••",1800);
        },"ghost"),button("Show this student",()=>{const input=$("#reportSearch");input.value=name;input.dispatchEvent(new Event("input",{bubbles:true}));},"ghost"));
        more.setAttribute("aria-label","More for "+name);c[6].append(more,menu);popover(more,menu);
      }

    }
  }
  function metrics(items,cls){
    return row(cls,...items.map(([art,name,count,hint])=>row("reg-stat",icon(art),el("span","",name),el("strong","",count),el("small","",hint))));
  }
  function identity(){
    const print=$("#idCardPrintButton"),ctx=print?.register;
    if(!ctx||print.dataset.styled)return;
    print.dataset.styled="1";
    const {student,staff,mode,settings}=ctx,info=ctx[mode],cards=info.cards||[];
    const tabs=$(".id-card-tabs"),grid=$(".stat-grid"),bar=$("#idCardYear").parentElement;
    const table=$("table",bar.parentElement),panel=bar.parentElement;
    $("#idCardSettingsButton").prepend(icon("gear"));print.prepend(icon("download"));print.className="button primary";
    const counts=all("strong",grid).map(label);
    const top=metrics([["card","Issued records",counts[0],"All cards ever issued"],["shield","Active",counts[1],"Currently valid & in use"],["clock","Expired",counts[2],"Past expiry date"],["refresh","Revoked / replaced",counts[3],"Lifecycle controlled"]],"reg-metrics panel");
    const duo=row("reg-previews"),portraits=new Map();
    for(const kind of ["student","staff"]){
      const list=ctx[kind]?.cards||[],card=list.find(c=>(c.computed_status||c.status)==="active")||list[0];
      const preview=el("button","reg-portrait "+kind);preview.type="button";
      duo.append(row("",el("small","",(kind==="student"?"Student":"Staff")+" preview"),preview));
      if(!card){preview.disabled=true;preview.append(icon("card"),"No "+kind+" cards in this filter");continue;}
      const snap=card.snapshot||{},name=card.staff_name||card.student_name||card.full_name||snap[kind]?.full_name;
      const logo=row("reg-logo",el("strong","",snap.school?.name||shell.state.boot?.tenant?.name||"")),photo=row("reg-photo",initials(name)),code=row("reg-qr");
      preview.append(logo,photo,row("reg-caption",el("strong","",name),el("small","",card.role_label||card.class_name||card.staff_type||kind),el("small","",card.staff_no||card.admission_no||card.card_number)),code,el("small","reg-valid",card.computed_status||card.status));
      preview.onclick=()=>ctx.preview(card,kind);
      const image=ctx.artwork(card,kind);portraits.set(card,image);
      image.then(a=>{
        if(!preview.isConnected)return;
        if(a.photo)photo.replaceChildren(a.photo);
        if(a.logo)logo.prepend(a.logo);
        if(a.qr)code.append(a.qr);
      }).catch(()=>{});
    }
    grid.replaceWith(row("reg-id-summary",top,duo));
    panel.prepend(tabs);tabs.classList.add("reg-tabs");
    for(const b of all("[data-id-mode]",tabs)){
      b.prepend(icon("people"));b.append(el("span","reg-tag",ctx[b.dataset.idMode]?.cards?.length||0));
    }
    const stats=el("small","reg-stats");stats.setAttribute("aria-live","polite");
    tabs.append(stats,$("#idCardGenerateButton"));
    const q=search("Search by name, role or card number…");
    bar.className="reg-row reg-tools";bar.prepend(q);
    const role=select(mode==="staff"?"All roles":"All classes in list",cards.map(c=>c.role_label||c.staff_type||c.class_name));
    const expiry=select("All expiry dates",["Within 30 days","Already expired"]);
    const extra=row("reg-row reg-extra",role,expiry);
    const chip=$(".id-card-template-chip",bar);
    const months=mode==="staff"?settings.staff_validity_months:settings.validity_months;
    chip.replaceWith(...[label(chip).split(" • ")[0],(months||12)+" month validity"].map((s,i)=>tool(s+" ⌄",i?"clock":"card",()=>{
      document.getElementById("idCardSettingsButton").click();
      const field=i?(mode==="staff"?"staff_validity_months":"validity_months"):"template_code";
      document.getElementById("idCardSettingsForm")?.elements[field]?.focus();
    })));
    bar.append(disclosure("More filters","filter",extra),tool("Reset","refresh",ctx.reset));bar.after(extra);
    if(!cards.length){print.disabled=true;stats.textContent="No "+mode+" cards in this filter";return;}
    const check=(title)=>{const c=el("input","");c.type="checkbox";c.setAttribute("aria-label",title);return c;};
    const master=check("Select all printable cards in these results");
    const header=table.tHead.rows[0];
    header.replaceChildren(...[mode==="staff"?"Staff":"Student",mode==="staff"?"Role":"Class","Type","Card number","Issue","Expiry","Status","Actions"].map(x=>el("th","",x)));
    header.cells[0].prepend(master);
    const items=Array.from(table.tBodies[0].rows);
    items.forEach((tr,i)=>{
      const c=cards[i],name=c.staff_name||c.student_name||c.full_name||"—",box=check("Print "+name);
      const [who,position,num,date,status,revision,actions]=Array.from(tr.cells);
      const expires=$("small",date),state=c.computed_status||c.status||"active";
      box.disabled=!["active","expired"].includes(state);
      const id=person(name,c.email||c.staff_no||c.admission_no,i);
      id.prepend(box);who.replaceChildren(id);
      const portrait=$(".reg-avatar",id);
      function showPhoto(photo){
        if(!photo||!portrait.isConnected)return;
        // Decoded object URLs may already be revoked. Copy pixels instead of re-fetching a photograph.
        const canvas=el("canvas","reg-avatar");canvas.width=canvas.height=80;
        const side=Math.min(photo.width,photo.height);
        canvas.getContext("2d").drawImage(photo,(photo.width-side)/2,(photo.height-side)/2,side,side,0,0,80,80);
        portrait.replaceWith(canvas);
      }
      if(portraits.has(c))portraits.get(c).then(a=>showPhoto(a.photo)).catch(()=>{});
      else if(c.snapshot?.[mode]?.photo_url)tr.loadPortrait=()=>ctx.photo(c,mode).then(showPhoto).catch(()=>{});
      const due=el("td","",label(expires).replace(/^Expires /,""));expires?.remove();
      const kind=el("td","",mode==="staff"?"Staff":"Student");
      position.replaceChildren(el("span","reg-tag",c.role_label||c.staff_type||c.class_name||"—"));
      if(c.card_number)num.append(copy(c.card_number));
      status.replaceChildren(el("span","status",state[0].toUpperCase()+state.slice(1)),el("small","","Revision "+(c.revision_no||1)));
      $("[data-id-preview]",actions)?.prepend(icon("eye"));
      tr.replaceChildren(who,position,kind,num,date,due,status,actions);
      tr.card=c;tr.check=box;
    });
    const match=r=>{
      const c=r.card,days=(Date.parse(c.expires_on)-Date.now())/86400000;
      return (!role.value||role.value===(c.role_label||c.staff_type||c.class_name))&&
        (!expiry.value||(expiry.selectedIndex===1?days>=-1&&days<=30:days< -1))&&r.textContent.toLowerCase().includes(q.value.trim().toLowerCase());
    };
    function selection(){
      const found=items.filter(match),allowed=found.filter(r=>!r.check.disabled),checked=allowed.filter(r=>r.check.checked);
      master.disabled=!allowed.length;master.checked=!!allowed.length&&checked.length===allowed.length;
      master.indeterminate=!!checked.length&&!master.checked;
      const set=new Set((checked.length?checked:allowed).map(r=>r.card));
      print.inPrintSet=c=>set.has(c);
      print.disabled=!set.size;
      stats.textContent="Showing "+found.length+" of "+cards.length+" "+mode+" cards"+(checked.length?" · "+checked.length+" selected":"");
    }
    master.onchange=()=>{for(const r of items)r.check.checked=master.checked&&match(r)&&!r.check.disabled;selection();};
    for(const r of items)r.check.onchange=selection;
    for(const field of [q,role,expiry])field.oninput=()=>{items.forEach(r=>r.check.checked=false);selection();};
    selection();readTable(table,[q,role,expiry],match);
  }
  function certificates(){
    const year=$("#certificateYear"),ctx=year?.register;
    if(!ctx||year.dataset.styled)return;
    year.dataset.styled="1";
    const {batches,templates}=ctx,settings=$("#certificateSettings"),issue=$("#newCertificateBatch"),type=$("#certificateTypeFilter");
    const grid=$(".stat-grid"),batchPanel=year.closest(".panel"),buttons=all("[data-certificate-batch]",batchPanel);
    const summary=all("strong",grid).map(label);
    issue.replaceChildren(icon("plus"),"Issue certificate");
    const tabs=row("reg-segment"),q=search("Search recipient…"),status=select("All statuses",[]);
    const extra=row("reg-row reg-extra",year,type);
    const bar=row("reg-row reg-cert-tools",tabs,q,disclosure("Filter","filter",extra),status);
    grid.before(bar,extra);
    grid.replaceWith(metrics([["award","Issued",summary[2],"Selected academic year"],["clock","Pending",summary[1],"Batches awaiting action"],["grid","Templates",summary[3],"Available to use"]],"reg-cert-counts"));
    const ledger=row("panel reg-ledger"),archive=el("details","reg-fold");
    batchPanel.before(ledger,archive);
    archive.append(el("summary","","Certificate batches ("+batches.length+")"),batchPanel);
    const gallery=row("reg-gallery"),section=row("reg-templates",row("reg-row",row("",el("h3","","Certificate Templates"),el("small","","Choose a template to issue a new certificate.")),settings),gallery);
    settings.textContent="View all templates →";settings.className="button ghost";
    ledger.after(section);
    const titles={jhs_completion:"JHS Completion",student_promotion:"Student Promotion",teacher_recognition:"Teacher Recognition"};
    for(const [i,key] of Object.keys(titles).entries()){
      const t=templates.find(x=>x.certificate_type===key);
      const name=t?.title||titles[key];
      const tile=button("",()=>{
        issue.click();
        const control=document.querySelector("#certificateBatchForm [name=certificate_type]");
        if(control){control.value=key;control.dispatchEvent(new Event("change"));}
      },"reg-template");
      const face=row("reg-paper paper"+i,icon(["award","star","check"][i]),el("small","",shell.state.boot?.tenant?.name||""),el("strong","",name),el("em","",t?.subtitle||titles[key]));
      const lines=row("reg-paper-lines",el("i",""),el("i",""),el("i",""));
      face.append(lines);
      tile.append(face,row("reg-row",icon(["award","star","calendar"][i]),row("",el("strong","",name),el("small","",t?.active===false?"Inactive":titles[key]))));
      tile.disabled=t?.active===false;
      gallery.append(tile);
    }
    const records=[];let awards=type.value==="teacher_recognition";
    const switchTab=v=>{awards=v;status.value="";render();};
    const cert=tool("Certificates","award",()=>switchTab(false)),award=tool("Awards","star",()=>switchTab(true));
    tabs.append(cert,award);
    const track=el("small","reg-stats","Loading recipients…");bar.after(track);
    function render(){
      cert.setAttribute("aria-pressed",String(!awards));award.setAttribute("aria-pressed",String(awards));
      const table=el("table",""),body=table.createTBody(),hr=table.createTHead().insertRow();
      for(const name of ["Recipient","Type","Date","Status","Actions"])hr.append(el("th","",name));
      const filtered=records.filter(x=>(x.item.certificate_type==="teacher_recognition")===awards);
      if(!filtered.length){ledger.replaceChildren(el("p","reg-empty",awards?"No awards in this academic selection.":"No certificates in this academic selection."));return;}
      for(const [i,{c,item,open,detail}] of filtered.entries()){
        const tr=body.insertRow(),state=c.status||item.status||"draft";
        const caption=[item.class_name,item.term_name||item.academic_year_name].filter(Boolean).join(" • ");
        tr.insertCell().append(person(c.recipient_name||item.title,caption,i));
        const badge=el("span","reg-tag hue"+[3,0,1][i%3],c.certificate_title||item.type_label||titles[item.certificate_type]||item.title);
        badge.prepend(icon(awards?"star":"award"));tr.insertCell().append(badge);
        const when=c.issued_at||item.issued_at||item.created_at;
        tr.insertCell().textContent=when?new Date(when).toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric"}):"—";
        tr.insertCell().append(el("span","status",state[0].toUpperCase()+state.slice(1)));
        const cell=tr.insertCell(),canDownload=state==="issued"&&c.verification_token;
        if(canDownload)cell.append(tool("Download","download",e=>ctx.download(detail,c,e.currentTarget),"ghost"));
        const b=button(canDownload?"•••":item.status==="approved"?"Review & issue":"Open batch",()=>open.click(),canDownload?"ghost":"outline");
        b.setAttribute("aria-label","Open batch for "+(c.recipient_name||item.title));cell.append(b);tr.state=state;
      }
      readTable(table,[q,status],r=>(!status.value||status.value===r.state)&&label(r.cells[0]).toLowerCase().includes(q.value.trim().toLowerCase()));
      ledger.replaceChildren(row("table-wrap",table));
    }
    async function populate(){
      let failed=0;
      for(let i=0;i<batches.length;i+=3){
        if(!ledger.isConnected||shell.role()!=="system_admin")return;
        const results=await Promise.allSettled(batches.slice(i,i+3).map(item=>ctx.load(item)));
        if(!ledger.isConnected||shell.role()!=="system_admin")return;
        results.forEach((result,j)=>{
          const item=batches[i+j],detail=result.value,open=buttons[i+j];
          if(!detail?.certificates?.length){if(result.status==="rejected")failed++;return;}
          for(const c of detail.certificates)records.push({c,item,open,detail});
        });
      }
      track.textContent=failed?"Some recipients could not be loaded. Open Certificate batches to retry.":"";
      track.hidden=!failed;
      for(const s of new Set(records.map(({c,item})=>c.status||item.status||"draft")))status.add(new Option(s[0].toUpperCase()+s.slice(1),s));
      if(!records.length&&batches.length)archive.open=true;
      render();
    }
    void populate();
  }

  // Principal presentation only. Routes retain their own permission checks,
  // original controls, selected periods and server-side queries.
  const principalIcons={dashboard:"chart",staff:"people",history:"cap",attendance_navigator:"calendar",timetable:"calendar",delegations:"shield",reports:"file",archive_records:"storage",certificates:"check",insights:"chart",ghana_standards:"book",teacher_library:"book",sba_scores:"file"};
  function leaderStats(items){
    return row("metric-row pr-overview",...items.map(([name,value,hint])=>{
      const card=row("metric",el("span","",name),el("strong","",value??"—"));
      if(hint)card.append(el("small","",hint));
      return card;
    }));
  }
  function leaderHistory(){
    const select=$("#historyStudent"),panel=select?.closest(".panel");
    if(!select||!panel||select.dataset.prBound||select.options.length<2)return;
    select.dataset.prBound="1";
    // Reuse the authorised search results. Do not request a transcript for
    // every student just to populate a directory.
    const details=el("details","pr-directory");
    details.append(el("summary","","Learner records · "+(select.options.length-1)));
    panel.append(details);
    details.addEventListener("toggle",()=>{
      if(!details.open||$("table",details))return;
      const table=el("table",""),head=table.createTHead().insertRow(),body=table.createTBody();
      for(const name of ["Student","Admission number","Action"])head.append(el("th","",name));
      for(const option of select.options){
        if(!option.value)continue;
        const tr=body.insertRow(),[name,number]=option.text.split(" • ");
        tr.insertCell().textContent=name;
        tr.insertCell().textContent=number||"—";
        const open=button("View history",()=>{
          select.value=option.value;
          select.dispatchEvent(new Event("change",{bubbles:true}));
          root.scrollIntoView({block:"start"});
        });
        tr.insertCell().append(open);
      }
      details.append(row("table-wrap",table));
    });
  }
  function leaderReports(){
    const status=$("#reportStatus"),term=$("#reportTerm"),panel=status?.closest(".panel");
    if(!panel||!term||panel.dataset.prBound)return;
    panel.dataset.prBound="1";
    const tabs=row("pr-tabs"),summary=el("div","pr-report-summary");
    const session=shell.state.session;
    for(const [value,title] of [["","All reports"],["submitted","Submitted"],["approved","Approved"],["published","Published"],["draft","Draft"]]){
      const b=button(title,()=>{status.value=value;status.dispatchEvent(new Event("change",{bubbles:true}));});
      b.value=value;tabs.append(b);
    }
    function selectTab(){
      for(const b of tabs.children)b.setAttribute("aria-pressed",String(b.value===status.value));
    }
    let serial=0;
    async function refresh(){
      const key=term.value,id=++serial;
      summary.replaceChildren();
      if(!key)return;
      try{
        const data=await window.EdusentiaParity.certified("get_role_dashboard",{target_term_id:key});
        if(!panel.isConnected||id!==serial||key!==term.value||shell.state.session!==session||shell.role()!=="principal")return;
        if(data?.reports==null)return;
        const scope=term.selectedOptions[0].text+" · All classes";
        summary.replaceChildren(leaderStats([["Reports",data.reports,scope],["Published",data.published,scope],["Pending reviews",data.pending_review??data.by_status?.submitted,scope],["Draft",data.by_status?.draft??0,scope]]));
      }catch{ /* The independent report list remains usable. */ }
    }
    panel.before(tabs,summary);
    status.addEventListener("change",selectTab);term.addEventListener("change",refresh);
    selectTab();void refresh();
  }
  function leaderAttendance(){
    const host=$("#navigatorSummary"),controls=["navigatorTerm","navigatorClass","navigatorFromWeek","navigatorToWeek"].map(id=>$("#"+id));
    if(!host||host.dataset.prBound||controls.some(c=>!c)||!window.EdusentiaAttendancePdf?.getRecords)return;
    host.dataset.prBound="1";
    const section=el("section","panel pad"),out=el("div","pr-attendance"),session=shell.state.session;
    out.setAttribute("aria-live","polite");
    const load=button("View records",fetchRows,"primary");
    section.append(row("section-title",el("h4","","Attendance by student"),load),out);
    host.after(section);
    let request=0;
    function reset(){
      request++;out.replaceChildren();load.disabled=controls.some(c=>!c.value);
    }
    for(const control of controls)control.addEventListener("change",reset);
    reset();
    async function fetchRows(){
      const id=++request,[term,group,from,to]=controls.map(c=>c.value);
      const valid=()=>section.isConnected&&session===shell.state.session&&shell.role()==="principal"&&id===request;
      load.disabled=true;out.textContent="Loading attendance…";
      try{
        const data=await window.EdusentiaParity.certified("get_attendance_register_export",{target_term_id:term,target_class_id:group,target_through_week_start:to});
        if(!valid())return;
        const api=window.EdusentiaAttendancePdf,index=api.getRecords(data,{fromWeek:from,toWeek:to});
        if(!index.students.length){out.textContent="No students in this register.";return;}
        const table=el("table",""),head=table.createTHead().insertRow(),body=table.createTBody();
        for(const name of ["Student","Present incl. late","Absent","Late","Excused","Attendance"])head.append(el("th","",name));
        const rate=(p,a)=>p+a?(100*p/(p+a)).toFixed(1)+"%":"—";
        const weeks=index.weeks.map(w=>({week:w,p:0,a:0}));
        let present=0,absent=0;
        for(const student of index.students){
          const sums={p:0,a:0,l:0,e:0};
          for(const w of weeks){
            const mark=index.stats(student,w.week.start_date,api.teachingWeekEnd(w.week));
            for(const k of Object.keys(sums))sums[k]+=mark[k];
            w.p+=mark.p;w.a+=mark.a;
          }
          present+=sums.p;absent+=sums.a;
          const tr=body.insertRow();
          for(const value of [student.name,sums.p,sums.a,sums.l,sums.e,rate(sums.p,sums.a)])tr.insertCell().textContent=value;
        }
        const graph=row("bar-list");
        for(const {week,p,a} of weeks){
          const value=rate(p,a),bar=el("span","");bar.style.width=p+a?value:"0%";
          graph.append(row("bar-item",el("label","","Week "+week.week_number),row("bar-track",bar),el("b","",value)));
        }
        out.replaceChildren(leaderStats([["Students",index.students.length],["Present",present,"Student days"],["Absent",absent,"Student days"],["Attendance",rate(present,absent),"Recorded marks"]]),el("h4","","Weekly attendance"),graph,row("table-wrap",table));
      }catch{if(valid())out.textContent="Unable to load this register. Check the selected weeks and try again.";}
      finally{if(valid())load.disabled=false;}
    }
  }
  function leaderSchedule(){
    const table=$("#timetableResults table");
    if(!table||table.dataset.prBound||!table.tBodies[0]?.rows.length)return;
    table.dataset.prBound="1";
    const wrap=table.parentElement,rows=Array.from(table.tBodies[0].rows).filter(r=>r.cells.length>=5);
    if(!rows.length)return;
    const days=["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"];
    const byDay=new Map(days.slice(0,5).map(d=>[d,[]]));
    const values=i=>new Set(rows.map(r=>label(r.cells[i])).filter(Boolean)).size;
    for(const r of rows){
      const raw=label(r.cells[0]),day=days.find(d=>d.toLowerCase()===raw.toLowerCase())||days[Number(raw)-1]||raw||"Other";
      if(!byDay.has(day))byDay.set(day,[]);
      byDay.get(day).push(r);
    }
    const board=row("pr-week"),tabs=row("pr-tabs pr-days"),panel=row("pr-schedule");
    const choose=day=>{
      for(const col of board.children)col.classList.toggle("pr-picked",col.dataset.day===day);
      for(const b of tabs.children)b.setAttribute("aria-pressed",String(b.value===day));
    };
    let first;
    for(const [day,lessons] of byDay){
      const col=el("section","");col.dataset.day=day;col.append(el("h4","",day));
      const b=button(day.slice(0,3),()=>choose(day));b.value=day;tabs.append(b);
      if(lessons.length&&!first)first=day;
      for(const r of lessons.sort((a,b)=>label(a.cells[1]).localeCompare(label(b.cells[1])))){
        const [time,name,teacher,note]=Array.from(r.cells).slice(1,5).map(label);
        const lesson=row("pr-lesson",el("small","",time),el("strong","",name),el("span","",teacher));
        if(note)lesson.append(el("small","",note));
        col.append(lesson);
      }
      if(!lessons.length)col.append(el("small","","No lessons"));
      board.append(col);
    }
    choose(first);
    const toggle=button("List view",()=>{
      panel.hidden=!panel.hidden;wrap.hidden=!panel.hidden;
      toggle.textContent=panel.hidden?"Week view":"List view";
      const pager=wrap.nextElementSibling;if(pager?.matches(".sa-pages"))pager.hidden=wrap.hidden;
    });
    panel.append(tabs,board);
    wrap.before(leaderStats([["Class",$("#timetableClass")?.selectedOptions[0]?.text],["Lessons",rows.length],["Subjects",values(2)],["Teachers",values(3)]]),toggle,panel);
    wrap.hidden=true;
  }
  function principalWorkspace(view){
    const art=principalIcons[view];
    if(!art||!shell.state.session||shell.state.access?.mode==="restricted"){delete root.dataset.prView;return;}
    if(root.dataset.prView!==view)root.dataset.prView=view;
    if(view==="history")leaderHistory();
    if(view==="reports")leaderReports();
    if(view==="attendance_navigator")leaderAttendance();
    if(view==="timetable")leaderSchedule();
    if(view==="delegations"){
      const table=$("table");
      if(table&&!table.dataset.prBound){
        table.dataset.prBound="1";
        const states=all("tbody tr td:first-child .status",table).map(node=>label(node).toLowerCase());
        if(states.length)table.closest(".panel")?.before(leaderStats([["Delegations",states.length],...["Active","Expired","Revoked"].map(name=>[name,states.filter(s=>s===name.toLowerCase()).length])]));
      }
    }
    decorate();
    for(const card of all(".ar-metrics>div"))if(!$(".sa-icon",card)){card.prepend(icon(symbol(label(card))));card.classList.add("sa-kpi");}
    for(const b of all(".pr-link"))if(!$(".sa-icon",b))b.prepend(icon(principalIcons[b.dataset.dashboardView]||"file"));
    for(const h of all(".page-head>div:first-child")){
      if(!$("button,input,select,a,textarea",h))h.classList.add("pr-caption");
    }
    for(const table of all("table")){
      if(!table.tHead||!table.tBodies[0]||table.closest("dialog,.pr-schedule"))continue;
      table.classList.add("pr-table");
      const columns=Array.from(table.tHead.rows[table.tHead.rows.length-1]?.cells||[],label);
      for(const r of table.tBodies[0].rows){
        if(r.cells.length<2)continue;
        Array.from(r.cells).forEach((cell,i)=>{cell.dataset.prLabel=columns[i]||"";});
        if(view==="reports"&&r.closest("#reportResults")&&r.cells[0]&&!$(".sa-icon",r.cells[0])){
          r.cells[0].prepend(icon("file"));
        }
        if(view==="insights"&&!r.dataset.prScore){
          r.dataset.prScore="1";
          columns.forEach((title,i)=>{
            if(!["Average","Attendance"].includes(title)||!r.cells[i])return;
            const n=parseFloat(label(r.cells[i]));
            if(n>=0&&n<=100){
              const meter=el("progress","pr-measure");
              meter.max=100;meter.value=n;meter.setAttribute("aria-label",title);
              r.cells[i].append(meter);
            }
          });
        }
        const cell=r.cells[r.cells.length-1];
        if(view!=="sba_scores"&&!table.closest(".pr-directory")&&(!columns.at(-1)||/^actions?$/i.test(columns.at(-1))))manage(cell,"principal",label(r.cells[0]));
      }
    }
  }

  function sync(){
    observer.disconnect();
    try{
      for(const footer of all(".sa-pages"))if(footer.source&&!root.contains(footer.source)){
        footer.dispose();footer.remove();
      }
      const active=shell.role()==="system_admin";
      app.classList.toggle("sa-admin",active);
      const principal=shell.role()==="principal";
      app.classList.toggle("sa-principal",principal);
      if(principal&&Object.hasOwn(principalIcons,shell.state.view))principalWorkspace(shell.state.view);
      else delete root.dataset.prView;
      if(!active){
        for(const table of all("table"))if(table.tHead&&table.tBodies.length)paginate(table,shell.state.view,true);
        cards();
      }
      if(principal){
        app.classList.remove("reg-page");delete root.dataset.saView;
        header(shell.state.view,true);
        removeDuplicateTitles();
        return;
      }
      if(!active){
        app.classList.remove("reg-page");restoreSubtitle();delete root.dataset.saView;
        for(const h of all("[data-sa-duplicate-title]"))h.removeAttribute("data-sa-duplicate-title");
        if(bell&&$(".sa-icon",bell))bell.textContent=oldBell;
        return;
      }
      const view=$(".eds-restricted-notice")&&$("#edusentiaBillingMount")?"plan_upgrade":$(".ss .sstabs")?"student_services":$("[data-accountant-directory-root],[data-accountant-directory-loading]")?"accounts":shell.state.view;
      root.dataset.saView=view;
      header(view);enhance(view);registers(view);readable();decorate();tables(view);cards();removeDuplicateTitles();
      window.EdusentiaExecutive?.section(root,view);
    }finally{
      observer.observe(app,{attributes:true,attributeFilter:["class"]});
      observer.observe(nav,{childList:true});
      observer.observe(root,{childList:true,subtree:true});
      if(pageTitle)observer.observe(pageTitle,{childList:true,subtree:true,characterData:true});
      if(pageSubtitle)observer.observe(pageSubtitle,{childList:true,subtree:true,characterData:true});
    }
  }
  const observer=new MutationObserver(sync);
  sync();
})();
