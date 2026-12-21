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
  const titles={dashboard:"School Administration Dashboard",insights:"Academic Insights",accounts:"Accounts Office Staff",history:"Student Academic History",license_capacity:"Licence and Capacity"};
  const subs={insights:"Privacy-aware class, subject, attendance, and report-completion trends.",users:"Accounts, credentials, roles, classes, and security.",accounts:"Accountant directory records and login linkage."};
  const bell=$("#notificationButton span",app),oldBell=bell?.textContent;
  function header(view){
    const history=$('[data-view="history"] .nav-label',nav);
    if(history?.firstChild?.nodeType===3&&label(history.firstChild)==="Academic History")history.firstChild.data=titles.history;
    for(const n of [bell,$('[data-view="notifications"] .nav-icon',nav)])if(n&&!$("svg",n))n.replaceChildren(icon("bell"));
    const title=$("#pageTitle",app),subtitle=$("#pageSubtitle",app);
    if(title&&titles[view]&&label(title)!==titles[view])title.textContent=titles[view];
    if(subtitle&&subs[view]&&label(subtitle)!==subs[view])subtitle.textContent=subs[view];
    const boot=shell.state.boot||{},t=boot.tenant||{},plan=boot.license?.plan||{};
    const meta=[t.public_school_code||t.tenant_code||t.code||shell.state.session?.membership?.tenantCode,plan.name||plan.code||t.plan_code].filter(Boolean).join(" · ");
    let card=$(".sa-school",app);
    if(!card){card=el("div","sa-school");$(".topbar-actions",app)?.prepend(card);}
    if(label(card)!==(t.name||"")+meta)card.replaceChildren(icon("school"),el("strong","",t.name||""),el("small","",meta));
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
    if(!["students","teachers","headteachers","staff","accounts","delegations","timetable","academics","student_services"].includes(view))return;
    if(view==="academics"&&(!cell.querySelector("[data-class-edit],[data-assignment-edit],[data-subject-edit]")))return;
    if(view==="student_services"&&controls.length<3&&!$('[data-sstab="admissions"].on'))return;
    const holder=controls[0].parentElement;
    if(!controls.every(x=>x.parentElement===holder))return;
    rowMenus.add(cell);
    const admissions=view==="student_services"&&$('[data-sstab="admissions"].on');
    const box=el("div","sa-menu"),trigger=button(admissions?"Review":"Manage  •••",null,"outline sa-trigger");
    box.id="sa-actions-"+(++nextMenu);trigger.setAttribute("aria-label",(admissions?"Review ":"Manage ")+person);
    holder.insertBefore(trigger,controls[0]);holder.append(box);box.append(...controls);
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
  function paginate(table,view){
    const body=table.tBodies[0];
    if(!body||!body.rows.length||table.closest("dialog")||
      (view==="reports"&&$("#reportPrevious")&&table.querySelector("[data-report-open],[data-open-report]")))return;
    const host=table.parentElement.matches(".table-wrap,.sst,.gh-table-wrap,.sba-table-scroll,.wrap,.hr-table,[class*='scroll']")?table.parentElement:table;
    if(host.nextElementSibling?.querySelector("#reportPrevious")||host.nextElementSibling?.matches(".pagination,.pager"))return;
    const old=pagers.get(table);
    if(old?.body===body&&old.first===body.rows[0]&&old.count===body.rows.length&&old.footer.isConnected)return;
    old?.footer.remove();old?.filter?.bar.remove();
    const footer=el("div","sa-pages");
    const rows=Array.from(body.rows).filter(r=>!(r.cells.length===1&&r.cells[0].colSpan>1));
    if(!rows.length)return;
    const filter=(table.closest("#auditRows")||view==="school_calendar"||view==="certificates"&&label(table.tHead?.rows[0]?.cells[0])==="Batch")?filters(table,view):null;
    pages(rows,host,footer,filter,view);
    pagers.set(table,{body,footer,filter,count:body.rows.length,first:body.rows[0]});
  }
  function cards(){
    for(const list of all(".ar-list,.managed-card-list,.gh-evidence-list,.gh-records,.stack-list,.eds-billing-orders,.bar-list,.timeline,.sa-guardians,.sa-agenda")){
      const rows=all(":scope > :is(.ar-line,article,.gh-evidence-item,.gh-record,.eds-billing-order,.bar-item,.diff-row,.timeline-item,.sa-guardians>p,.sa-agenda>div)",list);
      const old=pagers.get(list);
      if(old?.count===rows.length&&old.first===rows[0]&&old.footer.isConnected)continue;
      old?.footer.remove();if(!rows.length)continue;
      const footer=el("div","sa-pages");
      pages(rows,list,footer,null,"cards");
      pagers.set(list,{footer,count:rows.length,first:rows[0]});
    }
  }
  function pages(rows,host,footer,filter,view){
    const info=el("span",""),group=el("div","");
    info.setAttribute("aria-live","polite");
    const limit=view==="sba_scores"?20:10;
    const remote=host.parentElement?.directoryPages;
    const offset=remote?(remote.index-1)*remote.size:0;
    let page=remote?.last?Math.ceil(rows.length/limit):1;
    function draw(){
      const list=rows.filter(row=>!row.hidden&&row.style.display!=="none"&&(!filter||filter.match(row)));
      const start=(page-1)*limit,shown=new Set(list.slice(start,start+limit));
      rows.forEach(row=>row.classList.toggle("sa-away",!shown.has(row)));
      info.textContent=list.length?(offset+start+1)+"–"+(offset+Math.min(start+limit,list.length))+" of "+(remote?.total||list.length):"No matching records";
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
        page=p;draw();if(host.getBoundingClientRect().top<0)host.scrollIntoView({block:"start"});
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
    if(filter){host.before(filter.bar);filter.bar.oninput=()=>{page=1;draw();};}
    host.after(footer);footer.append(info,group);draw();
    if(view==="sba_scores"){
      const refresh=new MutationObserver(()=>{page=1;draw();});
      const body=rows[0]?.parentElement;
      if(body)refresh.observe(body,{subtree:true,attributes:true,attributeFilter:["hidden"]});
    }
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
        if(/^(student|staff|teacher|principal|user|learner|applicant|delegate|student \/ staff)$/i.test(headings[0])&&person&&r.cells.length>1&&!$("img,.cell-main,.avatar,input",r.cells[0])){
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
    if(view==="headteachers"&&$("#principalAdvancedResults table")&&!$(".sa-notice")){
      notice($("#principalAdvancedResults"),"Principals upload and manage their own report signature under My Signature.","sa-secure");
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
    if(view==="license_capacity"||view==="plan_upgrade")plans(view);
  }
  function sync(){
    observer.disconnect();
    try{
      const active=shell.role()==="system_admin";
      app.classList.toggle("sa-admin",active);
      if(!active){
        $(".sa-school",app)?.remove();delete root.dataset.saView;
        if(bell&&$(".sa-icon",bell))bell.textContent=oldBell;
        return;
      }
      const view=$(".ss .sstabs")?"student_services":$("[data-accountant-directory-root],[data-accountant-directory-loading]")?"accounts":shell.state.view;
      root.dataset.saView=view;
      header(view);enhance(view);readable();decorate();tables(view);cards();
    }finally{
      observer.observe(app,{attributes:true,attributeFilter:["class"]});
      observer.observe(nav,{childList:true});
      observer.observe(root,{childList:true,subtree:true});
    }
  }
  const observer=new MutationObserver(sync);
  sync();
})();
