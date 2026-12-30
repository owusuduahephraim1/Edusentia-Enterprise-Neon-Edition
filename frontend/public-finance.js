(()=>{
"use strict";
const shell=()=>window.EdusentiaShell;
const kinds={grant:"Government grants",donation:"Donations & sponsorships",collection:"Approved collections",pta:"PTA summaries",budget:"Budgets",expense:"Expenditure"};
const views={overview:"Public funds",...kinds,review:"Review queue",audit:"Reconciliation",statement:"Statements"};
const icons=["▥","▦","♡","∑","◎","▤","↗","☷","✓","▧"];
const financeRoles=["accountant","accounts_office"],reviewers=["principal","system_admin"];
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const money=n=>new Intl.NumberFormat("en-GH",{minimumFractionDigits:2,maximumFractionDigits:2}).format(n);
const date=n=>n?new Date(n).toLocaleString("en-GB",{timeZone:"Africa/Accra",dateStyle:"medium",timeStyle:"short"}):"";
const options=list=>list.map(x=>'<option>'+esc(x)+'</option>').join("");
const button=(key,label,extra="")=>'<button type="button" data-act="'+key+'" '+extra+'>'+esc(label)+'</button>';
const label=(title,input)=>'<label>'+title+input+'</label>';
const field=(title,name,max,min=3)=>label(title,'<input required name="'+name+'" maxlength="'+max+'" minlength="'+min+'">');
let version=0;
function menu(role){
 if(![...financeRoles,...reviewers].includes(role)||shell()?.state.boot?.tenant?.verified_ownership!=="government")return [];
 return Object.entries(views).filter(([k])=>financeRoles.includes(role)||["overview","review","audit","statement"].includes(k))
 .map(([key,title],i)=>({id:key==="overview"&&financeRoles.includes(role)?"dashboard":"funds_"+key,label:title,icon:icons[i],subtitle:"Public school finance",render:()=>render(key)}));
}
function summary(data){
 const a=data.approved;
 const cash=["grant","donation","collection"].reduce((sum,key)=>sum+Math.round(Number(a[key]||0)*100),0);
 const expense=Math.round(Number(a.expense||0)*100),budget=Math.round(Number(a.budget||0)*100);
 const cards=[["Available funds","GH₵ "+money((cash-expense)/100),"Approved receipts less expenses"],["School receipts","GH₵ "+money(cash/100),"Excludes PTA funds"],["Expenditure","GH₵ "+money(expense/100),"Approved expenses"],["Pending review",data.pending,data.unmatched+" awaiting reconciliation"]];
 const metrics=cards.map(([t,v,h])=>'<section><span>'+t+'</span><strong>'+v+'</strong><small>'+h+'</small></section>').join("");
 return '<div class="pf-stats">'+metrics+'</div><div class="pf-progress"><div><b>Budget used</b> '+(budget?Math.round(expense/budget*100)+"%":"No budget approved")+'</div><progress aria-label="Budget used" max="'+(budget||1)+'" value="'+expense+'"></progress><span>GH₵ '+money(expense/100)+' of '+money(budget/100)+'</span></div>';
}
function spending(rows){
 const funds=new Map();
 for(const x of rows){
  if(x.state!=="approved"||x.kind==="pta")continue;
  const f=funds.get(x.fund)||{income:0,expense:0,budget:0};
  f[["expense","budget"].includes(x.kind)?x.kind:"income"]+=Math.round(Number(x.amount)*100);
  funds.set(x.fund,f);
 }
 if(!funds.size)return "";
 return '<details class="pf-entry"><summary>Balances by fund · '+funds.size+'</summary>'+Array.from(funds,([name,f])=>
  '<div class="pf-fund"><b>'+esc(name)+'</b><span>Cash GH₵ '+money((f.income-f.expense)/100)+'</span><span>Budget left GH₵ '+money((f.budget-f.expense)/100)+'</span><span>Spendable GH₵ '+money(Math.min(f.income-f.expense,f.budget-f.expense)/100)+'</span><progress aria-label="'+esc(name)+' budget used" max="'+(f.budget||1)+'" value="'+f.expense+'"></progress></div>').join("")+'</details>';
}
function form(key,tenant){
 const funds=["General","Capitation","Infrastructure","Feeding","Sponsorship"];
 if(tenant.institution_type==="senior_high")funds.push("Free SHS");
 const evidence=key==="pta"||key==="collection";
 const hint=key==="pta"?"Record only an authorised aggregate statement from the PTA. Do not collect money, list families or assign balances.":key==="collection"?"Only record funds already received under documented authority. No student billing or payment requests.":"Use the source document reference. Expenses require approved funds and a matching budget.";
 return '<details class="pf-entry"><summary>＋ New record</summary><p>'+hint+'</p><form>'+
 label("Fund",'<select name="fund">'+options(key==="pta"?["PTA"]:funds)+'</select>')+
 label("Amount (GHS)",'<input type="number" inputmode="decimal" name="amount" required min="0.01" step="0.01" max="999999999999.99">')+
 field("Purpose","purpose",160)+field("Source document reference","reference",90)+
 (evidence?field("Written authorisation reference","authority",120,6):"")+
 '<button class="pf-primary">Send for review</button></form></details>';
}
function row(x,review){
 const action=review&&!x.mine;
 const controls=action&&x.state==="pending"?button("approve","Approve")+button("return","Return"):
 action&&x.state==="approved"&&!x.reconciled_at&&!["pta","budget"].includes(x.kind)?button("reconcile","Reconcile"):"";
 return '<article data-record="'+esc(x.id)+'"><details><summary>'+esc(x.purpose)+'</summary><small>'+esc(kinds[x.kind])+' · '+esc(x.fund)+' · '+esc(x.reference)+'</small>'+
 '<p>Recorded '+esc(date(x.recorded_at))+' · '+esc(x.recorded_by)+'</p>'+
 (x.authority?'<p>Authority · '+esc(x.authority)+'</p>':'')+
 (x.reviewed_at?'<p>Review · '+esc(x.decision_note)+' · '+esc(date(x.reviewed_at))+' · '+esc(x.reviewed_by)+'</p>':'')+
 (x.reconciled_at?'<p>Matched · '+esc(x.bank_reference)+' · '+esc(date(x.reconciled_at))+' · '+esc(x.reconciled_by)+'</p>':'')+
 '</details><div class="pf-value">GH₵ '+money(x.amount)+'</div><span class="pf-state '+esc(x.state)+'">'+(x.reconciled_at?"Reconciled":esc(x.state))+'</span><div>'+controls+'</div></article>';
}
async function workbook(school,scope,headings,records){
     const zip=new window.JSZip();
     const ns='http://schemas.openxmlformats.org/',sheet=ns+'spreadsheetml/2006/main',rel=ns+'officeDocument/2006/relationships';
     const types='application/vnd.openxmlformats-officedocument.spreadsheetml.';
     zip.file('[Content_Types].xml','<Types xmlns="'+ns+'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="'+types+'sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="'+types+'worksheet+xml"/></Types>');
     function link(path,type,target){
       zip.file(path,'<Relationships xmlns="'+ns+'package/2006/relationships"><Relationship Id="rId1" Type="'+rel+'/'+type+'" Target="'+target+'"/></Relationships>');
     }
     link('_rels/.rels','officeDocument','xl/workbook.xml');link('xl/_rels/workbook.xml.rels','worksheet','worksheets/sheet1.xml');
     zip.file('xl/workbook.xml','<workbook xmlns="'+sheet+'" xmlns:r="'+rel+'"><sheets><sheet name="Fund register" sheetId="1" r:id="rId1"/></sheets></workbook>');
     const xml=v=>String(v).replace(/[\x00-\x1f]/g,' ').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
     const rows=[[school],[scope],headings,...records].map((row,i)=>'<row r="'+(i+1)+'">'+row.map(v=>typeof v==='number'?'<c><v>'+v+'</v></c>':'<c t="inlineStr"><is><t>'+xml(v)+'</t></is></c>').join('')+'</row>').join('');
     const cols=[25,44,20,20,19,18,32,40,28,40,28,42,34,40,28].map((w,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+w+'" customWidth="1"/>').join('');
     zip.file('xl/worksheets/sheet1.xml','<worksheet xmlns="'+sheet+'"><sheetViews><sheetView workbookViewId="0"><pane ySplit="3" topLeftCell="A4" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>'+cols+'</cols><sheetData>'+rows+'</sheetData><autoFilter ref="A3:O'+(records.length+3)+'"/></worksheet>');
     return zip.generateAsync({type:'blob',compression:'DEFLATE',mimeType:types+'sheet'});
   }

function download(blob,name){
 const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=name;a.click();
 setTimeout(()=>URL.revokeObjectURL(a.href),15000);
}
async function exportRows(rows,year,excel,school){

 const fields=["reference","purpose","fund","kind","amount","state","authority","recorded_by","recorded_at","reviewed_by","reviewed_at","decision_note","bank_reference","reconciled_by","reconciled_at"];
 if(excel){
  const book=await workbook(school,"Financial year "+year+" · GHS · Review state applies · PTA separately reported",fields,rows.map(row=>fields.map(k=>k==="amount"?Number(row[k]):row[k]??"")));
  return download(book,"funds-"+year+".xlsx");
 }
 const cell=x=>'"'+String(x??"").replace(/^[\s]*[=+@-]/,"'$&").replaceAll('"','""')+'"';
 const csv=[fields.join(","),...rows.map(x=>fields.map(k=>cell(x[k])).join(","))].join("\r\n");
 download(new Blob(["\ufeff",csv],{type:"text/csv;charset=utf-8"}),"funds-"+year+".csv");
}
async function render(key){
 const h=shell(),session=h.state.session,tenant=h.state.boot.tenant,role=h.role(),current=++version;
 if(tenant.verified_ownership!=="government")return;
 const root=document.createElement("section");root.className="pf";
 document.getElementById("content").replaceChildren(root);
 const live=()=>current===version&&root.isConnected&&h.state.session===session&&h.state.boot?.tenant?.id===tenant.id;
 const review=reviewers.includes(role);
 let year=new Date().getUTCFullYear(),page=0,rows=[],filtered=[],busy=false,requestId=crypto.randomUUID();
 const call=p=>h.api().publicFunds({...p,year});
 function notify(message){if(live())root.querySelector('[role="status"]').textContent=message}
 function draw(){
  const q=root.querySelector('[type="search"]').value.trim().toLowerCase(),status=root.querySelector('[name="status"]').value;
  filtered=rows.filter(x=>(!kinds[key]||x.kind===key)&&(key!=="review"||x.state==="pending")&&(status==="All"||x.state===status)&&[x.fund,x.purpose,x.reference].join(" ").toLowerCase().includes(q));
  root.querySelector(".pf-filtered").textContent="Showing "+(key==="overview"?"all funds":views[key].toLowerCase())+(status==="All"?"":" · "+status)+(q?" · "+q:"")+". Totals cover the full financial year.";
  const n=filtered.length;page=Math.min(page,Math.max(0,Math.ceil(n/8)-1));
  root.querySelector(".pf-rows").innerHTML=filtered.slice(page*8,page*8+8).map(x=>row(x,review)).join("")||'<p>No matching records for this period.</p>';
  root.querySelector(".pf-pages").innerHTML=button("prev","Previous",page?"":"disabled")+'<span>'+ (n?page*8+1:0)+'–'+Math.min(n,page*8+8)+' of '+n+'</span>'+button("next","Next",(page+1)*8>=n?"disabled":"");
 }
 async function load(message=""){
  busy=true;rows=[];page=0;root.innerHTML='<p role="status">Loading fund records…</p>';
  try{
   let data=await call({op:"list"});if(!live())return;
   rows=data.rows;
   while(rows.length<data.total){
    const part=await call({op:"list",offset:rows.length});if(!live())return;
    if(!part.rows.length||part.total!==data.total)throw Error("The register changed. Refresh to continue.");
    rows.push(...part.rows);
   }
   if(new Set(rows.map(x=>x.id)).size!==rows.length)throw Error("The register changed. Refresh to continue.");
   const breakdown=["grant","donation","collection","pta"].map(k=>'<div><small>'+kinds[k]+'</small><b>GH₵ '+money(data.approved[k]||0)+'</b></div>').join("");
   root.innerHTML='<header><div><small>PUBLIC SCHOOL FINANCE</small><h2>'+esc(views[key])+'</h2><span>'+esc(tenant.name)+'</span></div>'+
     label("Financial year",'<input type="number" min="2000" max="2100" required value="'+year+'" name="year">')+button("load","Refresh")+'</header>'+
     summary(data)+spending(rows)+'<div class="pf-breakdown">'+breakdown+'</div><p class="pf-note">PTA summaries are separate from school receipts. Contributions are voluntary and never create student debt.</p>'+
     (kinds[key]&&!review?form(key,tenant):"")+
     '<section class="pf-register"><div class="pf-tools"><input type="search" aria-label="Search records" placeholder="Find a purpose, fund or reference">'+(key==="review"?'<input name="status" type="hidden" value="pending">':'<select name="status" aria-label="Review status">'+options(["All","pending","approved","returned"])+'</select>')+button("excel","Excel")+button("export","CSV")+button("print","Print / PDF")+'</div>'+
     '<p role="status"></p><small class="pf-filtered"></small><div class="pf-rows"></div><div class="pf-pages"></div></section>';
   root.querySelector('[type="search"]').oninput=root.querySelector('[name="status"]').onchange=()=>{page=0;draw()};
   root.querySelector('[name="year"]').onchange=async e=>{
    if(!e.target.checkValidity()){e.target.reportValidity();e.target.value=year;return}
    if(f?.matches(":has(input:valid)")&&!await h.confirmAction("Discard this unsaved record and change year?",{title:"Change financial year",confirmLabel:"Discard and change"})){e.target.value=year;return}
    year=Number(e.target.value);void load()
   };
   const f=root.querySelector('form');
   if(f){requestId=crypto.randomUUID();f.oninput=()=>{requestId=crypto.randomUUID()};f.onsubmit=e=>{e.preventDefault();void save({...Object.fromEntries(new FormData(f)),op:"record",kind:key,requestId})}}
   draw();notify(message);
  }catch(e){if(live()){root.innerHTML='<p role="status"></p>'+button("load","Retry");notify(e.message)}}
  finally{busy=false}
 }
 async function save(payload){
  if(busy||!live())return;busy=true;root.inert=true;
  try{await call(payload);if(live())await load(payload.op==="record"?"Sent for independent review.":"Register updated.")}
  catch(e){notify(e.message)}
  finally{root.inert=false;busy=false}
 }
 root.onclick=e=>{
  const b=e.target.closest("[data-act]");if(!b||busy||!live())return;
  const op=b.dataset.act;
  if(op==="load")return void load();
  if(op==="prev"||op==="next"){page+=op==="prev"?-1:1;return draw()}
  if(op==="export"||op==="excel")return exportRows(filtered,year,op==="excel",tenant.name).catch(()=>notify("Export failed. Refresh the page and try again."));
  if(op==="print"){
   const list=root.querySelector(".pf-rows");list.innerHTML=filtered.map(x=>row(x,false)).join("");
   root.querySelectorAll("article details").forEach(d=>d.open=true);
   document.body.classList.add("pf-print");
   try{window.print()}finally{document.body.classList.remove("pf-print");draw()}return;
  }
  const id=b.closest("article").dataset.record;
  const entry=rows.find(x=>x.id===id);
  const dialog=document.createElement("dialog");dialog.className="pf-dialog";
  dialog.innerHTML='<h3>'+esc(b.textContent)+' · GH₵ '+money(entry.amount)+'</h3><p>'+esc(entry.purpose)+' · '+esc(entry.reference)+'</p><p>'+esc(entry.authority||entry.fund)+'</p><form>'+field(op==="reconcile"?"Bank statement reference":"Review note or decision reference","note",120,4)+'<button class="pf-primary">Confirm</button><button type="button">Cancel</button></form>';
  root.append(dialog);dialog.onclose=()=>dialog.remove();dialog.querySelector('[type="button"]').onclick=()=>dialog.close();
  dialog.querySelector("form").onsubmit=event=>{event.preventDefault();const note=event.target.elements.note.value;dialog.close();void save({op,id,note})};
  dialog.showModal();
 };
 await load();
}
window.EdusentiaFunds=Object.freeze({menu});
})();
