(()=>{
"use strict";
const H=window.EdusentiaShell,E=s=>H.escapeHtml(String(s??"")),date=s=>s?new Date(s).toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric"}):"—";
const api=async(op,term,extra={})=>(await H.api().request("/api/sba/archive-records",{method:"POST",body:{op,term,...extra}})).result;
const distinct=a=>[...new Set(a.filter(v=>v!=null&&v!==""))];
const fields=(a,f)=>distinct(a.map(f)).sort((a,b)=>String(a).localeCompare(String(b),undefined,{numeric:true}));
// Icons are tied to actions and section identifiers, never to a tenant or tab position.
const symbols={
 Overview:"M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
 "Report Cards":"M5 3h10l4 4v14H5zM9 11h6M9 15h6M14 3v5h5",
 "SBA Scores":"M4 4h16v16H4zM4 10h16M10 10v10M14 15l1 1 3-3",
 Attendance:"M3 5h18v16H3zM7 3v4M17 3v4M3 10h18M8 15l3 3 5-5",
 "Class Performance":"M3 3v18h18M8 17v-5M13 17V5M18 17V9",
 "Student History":"M3 10a9 9 0 1 1 2 8M3 4v6h6M12 7v6l4 2",
 Documents:"M2 6h8l2 2h10v12H2z",
 "Activity Log":"M2 12h5l3-8 4 16 3-8h5",
 refresh:"M20 5v6h-6M20 11a8 8 0 1 0-1 6",
 print:"M6 8V3h12v5M6 17H3V8h18v9h-3M6 14h12v7H6z",
 csv:"M4 3h16v18H4zM4 9h16M4 15h16M10 3v18",
 view:"M2 12Q12-3 22 12Q12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
 pdf:"M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5",
 capture:"M3 4h18v4H3zM5 8v12h14V8M10 12h4",
 next:"M3 5h18v16H3zM7 3v4M17 3v4M3 10h18M8 15h8m-3-3 3 3-3 3",
 close:"M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3"
};
const icon=id=>`<svg class="ar-glyph" aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="${symbols[id]||symbols.pdf}"/></svg>`;
const ink=(tone,v)=>`<span class="ar-${tone}">${E(v)}</span>`;
const periodText=p=>ink("year",p.year)+" · "+ink("term",p.term);
const button=(key,label,extra="",glyph=key.replace(/\d+$/,""))=>`<button type="button" data-ar="${E(key)}" data-ar-icon="${E(glyph)}" ${extra}>${icon(glyph)}${E(label)}</button>`;
const metrics=pairs=>`<div class="ar-metrics">${pairs.map(([k,v])=>`<div><small>${E(k)}</small><b>${E(v)}</b></div>`).join("")}</div>`;
const line=(...cells)=>`<div class="ar-line">${cells.map(c=>`<div>${c}</div>`).join("")}</div>`;
const identity=r=>`<b class="ar-person">${E(r.details.name)}</b><small>${ink("id",r.details.admission)} · ${ink("class",r.details.class)}</small>`;
const score=x=>x==null?"—":String(x);
const avg=a=>{const numbers=a.filter(x=>x!=null&&Number.isFinite(+x));return numbers.length?(numbers.reduce((s,x)=>s+Number(x),0)/numbers.length).toFixed(1):"—"};
function save(blob,name){
 const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=name.replace(/[^a-z0-9._ -]/gi,"_");document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
}
function csv(rows,name){
 const quote=v=>'"'+String(v??"").replace(/^[\s]*[=+@\-\t\r]/,"'$&").replaceAll('"','""')+'"';
 return window.EdusentiaParity.downloadBlob(name+".csv",new Blob(["\uFEFF"+rows.map(r=>r.map(quote).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"}),{reportTitle:name});
}
async function original(path,checksum){
 const blob=await H.api().downloadFile(path);
 const bytes=await blob.arrayBuffer();
 if(new TextDecoder().decode(bytes.slice(0,5))!=="%PDF-")throw Error("The saved document is not a PDF.");
 if(checksum&&/^[a-f0-9]{64}$/i.test(checksum)){
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),x=>x.toString(16).padStart(2,"0")).join("");
  if(digest!==checksum.toLowerCase())throw Error("The archived PDF did not pass verification.");
 }
 return blob;
}
async function pdf(r,t){
 if(r.file)return original(r.file,r.checksum);
 const W=595,Ht=842,SCALE=2,canvases=[];
 const lines=[["Subject","Score","Grade"],...(r.results||[]).map(x=>[x.subject_name,score(x.total_score),score(x.grade)])];
 for(const [label,v] of [["Class teacher",r.report?.teacher_comment],["Principal's Comment",r.report?.head_comment||r.report?.direct_principal_comment]]){
  if(v)for(const s of (label+" · "+v).match(/.{1,65}(?:\s|$)|.{1,65}/g)||[])lines.push([s]);
 }
 const artwork=async path=>{
  if(!path?.startsWith("tenants/"))return null;
  try{return await createImageBitmap(await H.api().downloadFile(path))}catch{return null}
 };
 const logo=await artwork(r.school?.logo_url),signature=await artwork(r.details.signature);
 while(lines.length){
  const canvas=document.createElement("canvas");canvas.width=W*SCALE;canvas.height=Ht*SCALE;
  const ctx=canvas.getContext("2d");ctx.scale(SCALE,SCALE);ctx.fillStyle="#fff";ctx.fillRect(0,0,W,Ht);
  const write=(v,x,y,size=12,max=510,bold=false)=>{ctx.fillStyle="#102f53";ctx.font=(bold?"bold ":"")+size+"px Arial";ctx.fillText(String(v??""),x,y,max)};
  if(logo)ctx.drawImage(logo,37,34,54,54);
  write(r.school?.school_name||"Academic records",104,54,19,444,true);
  write("ARCHIVE COPY   /   "+t.year+"   /   "+t.term,104,79,11);
  write(r.details.name,38,123,17,505,true);
  write([r.details.admission,r.details.class,"Revision "+r.version,date(r.stamp)].join("   ·   "),38,146);
  lines.splice(0,22).forEach(([a,b,c],i)=>{
   const y=184+i*23;
   if(i%2===0){ctx.fillStyle="#edf4fa";ctx.fillRect(36,y-16,522,22)}
   write(a,43,y,11,b==null?504:340);write(b,405,y,11,65);write(c,490,y,11,60);
  });
  if(!lines.length&&signature)ctx.drawImage(signature,395,699,126,50);
  if(!lines.length&&r.details.signer_name)write(r.details.signer_name+" · Principal",344,761,10,215,true);
  write("Reconstructed from the published revision · "+(r.report?.report_number||""),38,776,10);
  write("Edusentia Enterprise   /   "+(canvases.length+1),38,798,10);
  canvases.push(canvas);
 }
 logo?.close();signature?.close();
 return pdfFromCanvases(canvases);
}
  async function pdfFromCanvases(canvases){const W=595,H=842,SCALE=2;
    if(!canvases.length)throw new Error("No A4 report pages were rendered.");
    const jpegs=[];
    for(const canvas of canvases){
      const blob=await new Promise((ok,fail)=>canvas.toBlob(b=>b?ok(b):fail(new Error("Unable to encode report page.")),"image/jpeg",.96));
      jpegs.push(new Uint8Array(await blob.arrayBuffer()));
      canvas.width=1;canvas.height=1;
    }
    const chunks=[],offsets=[],enc=new TextEncoder();let size=0;
    const add=x=>{const v=typeof x==="string"?enc.encode(x):x;chunks.push(v);size+=v.length;};
    const obj=(i,b)=>{offsets[i]=size;add(i+" 0 obj\n"+b+"\nendobj\n");};
    add("%PDF-1.4\n%EdusentiaA4\n");
    obj(1,"<< /Type /Catalog /Pages 2 0 R >>");
    const pageIds=jpegs.map((_,i)=>3+i*3);
    obj(2,"<< /Type /Pages /Kids ["+pageIds.map(i=>i+" 0 R").join(" ")+"] /Count "+jpegs.length+" >>");
    jpegs.forEach((jpg,index)=>{
      const pid=pageIds[index],iid=pid+1,cid=pid+2,im="Im"+index;
      obj(pid,"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 "+W+" "+H+
        "] /Resources << /XObject << /"+im+" "+iid+" 0 R >> >> /Contents "+cid+" 0 R >>");
      offsets[iid]=size;
      add(iid+" 0 obj\n<< /Type /XObject /Subtype /Image /Width "+Math.round(W*SCALE)+
        " /Height "+Math.round(H*SCALE)+" /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length "+
        jpg.length+" >>\nstream\n");
      add(jpg);add("\nendstream\nendobj\n");
      const stream="q\n"+W+" 0 0 "+H+" 0 0 cm\n/"+im+" Do\nQ\n";
      obj(cid,"<< /Length "+enc.encode(stream).length+" >>\nstream\n"+stream+"endstream");
    });
    const xref=size,n=2+jpegs.length*3;
    add("xref\n0 "+(n+1)+"\n0000000000 65535 f \n");
    for(let i=1;i<=n;i++)add(String(offsets[i]).padStart(10,"0")+" 00000 n \n");
    add("trailer\n<< /Size "+(n+1)+" /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF\n");
    return new Blob(chunks,{type:"application/pdf"});
  }

async function render(){
 const role=H.role(),admin=role==="system_admin",leader=admin||role==="principal";
 const root=document.createElement("section");root.className="ar-root";H.byId("content").replaceChildren(root);
 root.innerHTML="<p>Loading academic periods…</p>";
 const terms=await api("terms");
 if(!terms.length){root.innerHTML='<div class="ar-card"><h3>No academic periods yet</h3><p>Records will appear here after the school sets up its first term.</p></div>';return}
 let term=terms.find(t=>t.active)||terms[0],tab="Overview",data,rows,docs,filter={},log=[],serial=0,history=[],busy=false,table=[];
 const tabs=["Overview","Report Cards","SBA Scores",...(role==="subject_teacher"?[]:["Attendance"]),"Class Performance","Student History",...(leader?["Documents","Activity Log"]:[])];
 const at=id=>root.querySelector("#ar-"+id);
 const select=(key,label,items,value,all=true)=>`<label>${E(label)}<select data-field="${key}">${all?'<option value="">All</option>':""}${items.map(item=>{const [v,l]=Array.isArray(item)?item:[item,item];return `<option value="${E(v)}" ${String(v)===String(value)?"selected":""}>${E(l)}</option>`}).join("")}</select></label>`;
 function note(msg,error=false){const node=at("note");if(node){node.className=error?"ar-error":"";node.textContent=msg}}
 async function load(){
  const turn=++serial;
  root.innerHTML=`<div class="ar-card ar-top"><header><div><h2>Archive Records</h2><small>Published revisions and term records</small></div>${button("refresh","Refresh")}</header>
   <div class="ar-tools">${select("year","Academic year",distinct(terms.map(t=>t.year)),term.year,false)}${select("term","Term",terms.filter(t=>t.year===term.year).map(t=>[t.id,t.term+(t.active?" · Current":"")]),term.id,false)}</div></div><div id="ar-note" role="status"></div><div id="ar-main"></div>`;
  note("Loading records…");
  try{
   const response=await api("read",term.id);
   if(turn!==serial||!root.isConnected)return;
   data=response;history=[];filter={};note("");await show(tab);
  }catch(e){note(e.message||"Archive unavailable. Refresh to try again.",true)}
 }
 async function show(next){
  tab=next;const turn=++serial;
  at("main").innerHTML=`<nav aria-label="Archive sections">${tabs.map((t,i)=>button("tab"+i,t,`aria-pressed="${tab===t}"`,t)).join("")}</nav><section id="ar-page" class="ar-card" style="margin-top:14px"></section>`;
  const page=at("page");
  if(tab==="Overview"){
   const q=data.check,pubs=data.rows.filter(x=>x.kind==="Published"),current=pubs.filter(x=>!x.superseded);
   const closed=q?.closed&&q.locked;
   page.innerHTML=`<header><div><h3>${icon("Overview")}${periodText(term)}</h3><small>${date(term.start)} to ${date(term.end)}</small></div>${q?`<span class="${closed||q.ready?"ar-ok":"ar-warn"}">${closed?"Closed and archived":q.ready?"Records complete":"Awaiting completion"}</span>`:""}</header>
   ${metrics([["Published reports",current.length],["Earlier revisions",pubs.length-current.length],["Learners in archive",distinct(data.rows.map(r=>r.sid)).length],["Saved records",data.rows.length]])}
   ${q?`<h3>Term readiness</h3><small>Current enrolment · ${q.days} scheduled school days · ${q.gaps} missing attendance marks</small>
   ${metrics([["Reports",q.reports+"/"+q.learners],["SBA subjects",q.complete+"/"+q.expected],["Attendance",q.attendance+"/"+q.learners],["Teacher remarks",q.comments+"/"+q.learners],["Headteacher remarks",q.heads+"/"+q.learners]])}
   ${!q.learners?"<p>No active learners for this period.</p>":""}
   ${q.issues.length?`<details open><summary>Outstanding work · ${q.issues.length} groups</summary><div class="ar-list">${q.issues.map(x=>line(`<b class="ar-class">${E(x.cls)}</b><small>${ink("staff",x.teacher)}</small>`,`${E(x.issue)} · ${x.n}`,`<small>${E(x.learners)}</small>`)).join("")}</div></details>`:""}
   ${admin&&!term.removed?`<div class="ar-tools">${button("capture","Archive Term Records",q.learners&&term.start<=new Date().toISOString().slice(0,10)?"":"disabled")}${button("close","Close Academic Term & Archive",'class="ar-primary" '+(q.ready&&q.ended&&!closed?"":"disabled"))}${closed?button("next","Open school calendar"):""}</div>
   <small>Save a checkpoint without closing the term. Closure is available after the term ends and all checks pass. It locks scores, attendance and reports. Select the next term in the school calendar.</small>`:""}`:""}
   ${pubs.length?"":"<p>No published reports for this term. Drafts are excluded from Report Cards.</p>"}`;
   return;
  }
  if(tab==="Activity Log"){
   log=await api("activity",term.id);if(turn!==serial)return;
   page.innerHTML='<h3>Recent archive activity</h3><div class="ar-list">'+(log.map(a=>line(ink("subject",a.kind),ink("staff",a.full_name||"System"),ink("date",new Date(a.recorded_at).toLocaleString()),a.learners!=null?E(a.learners)+" learners":"")).join("")||"No activity recorded.")+"</div>";return;
  }
  if(tab==="Student History"&&!history.length){
   page.innerHTML="<p>Collecting published records across academic years…</p>";
   const all=[];
   for(const t of terms){if(turn!==serial)return;const records=t===term?data:await api("read",t.id);all.push(...records.rows.filter(x=>x.kind==="Published").map(x=>({...x,period:t})))}
   if(turn!==serial)return;history=all;
  }
  const source=tab==="Student History"?history:data.rows,academic=!["Attendance","Documents"].includes(tab);
  filter={};
  page.innerHTML=`<header><h3>${icon(tab)}${E(tab)} · ${tab==="Student History"?"All academic years":periodText(term)}</h3></header>
  <div class="ar-tools ar-filter"><label>Search<input type="search" data-field="query" placeholder="Name or admission no."></label>
  ${tab==="Documents"?"":select("level","Level",fields(source,r=>r.details.level))}
  ${select("class","Class",distinct([...fields(source,r=>r.details.class),...(tab==="Documents"?fields(data.documents,d=>d.current_class_name):[])]))}
  ${academic?select("subject","Subject",distinct(source.flatMap(r=>(r.results||[]).map(x=>x.subject_name)))):""}
  ${["Report Cards","Student History","Documents"].includes(tab)?'<label>Publication date<input type="date" data-field="day"></label>':""}
  ${["SBA Scores","Attendance"].includes(tab)?select("kind","Record type",fields(source,r=>r.kind)):select("revision","Revisions",[["current","Current only"],["all","Include earlier revisions"]],"current",false)}
  </div><div id="ar-output"></div>`;
  draw();
 }
function draw(){
 const match=(name,cl,stamp)=>String(name).toLowerCase().includes((filter.query||"").trim().toLowerCase())&&(!filter.class||filter.class===cl)&&(!filter.day||String(stamp).slice(0,10)===filter.day);
 rows=(tab==="Student History"?history:data.rows).filter(r=>match(r.details.name+" "+r.details.admission,r.details.class,r.stamp)&&(!filter.level||filter.level===String(r.details.level))&&(!filter.kind||filter.kind===r.kind)&&(!filter.subject||r.results?.some(x=>x.subject_name===filter.subject))&&(filter.revision==="all"||!r.superseded));
 if(tab==="Attendance")rows=rows.filter(r=>r.details.attendance?.length);
 else if(tab!=="SBA Scores")rows=rows.filter(r=>r.kind==="Published");
 if(["Attendance","SBA Scores"].includes(tab)&&!filter.kind){
  const seen=new Set();rows=rows.filter(r=>{const k=r.sid+"|"+r.details.class;if(seen.has(k))return false;seen.add(k);return true});
 }
 let body="",count=rows.length;
 table=[["Student","Admission","Class","Year","Term","Record","Saved","Revision","Subject","Score","Grade","Component","Raw","Maximum","Weighted"]];
 const groups=new Map();
 if(tab==="Attendance")table=[table[0].slice(0,8).concat(["Date","Status"])];
 for(const [i,r] of rows.entries()){
  const results=(r.results||[]).filter(x=>!filter.subject||filter.subject===x.subject_name);
  const period=r.period||term,prefix=[r.details.name,r.details.admission,r.details.class,period.year,period.term,r.kind,r.stamp,r.version];
  const label=`${periodText(period)}<small>${ink(r.kind==="Published"&&!r.superseded?"published":"snapshot",r.kind)} ${r.version?"· v"+E(r.version):""} · ${ink("date",date(r.stamp))} ${r.superseded?"· "+ink("term","Superseded"):""}</small>`;
  if(tab==="Attendance"){
   const marks=r.details.attendance;
   for(const m of marks)table.push([...prefix,...m]);
   body+=line(identity(r),label,`<details><summary>${marks.length} marks · ${marks.filter(m=>m[1]==="present").length} present</summary>${marks.map(m=>`<p>${ink("date",date(m[0]))} · <span data-edu-status="${E(m[1])}">${E(m[1])}</span></p>`).join("")}</details>`);continue;
  }
  for(const x of results){
   const k=JSON.stringify([r.details.class,x.subject_name]);
   if(!groups.has(k))groups.set(k,[]);groups.get(k).push(x.total_score);
   const base=[...prefix,x.subject_name,x.total_score,x.grade];
   if(x.components?.length)for(const c of x.components)table.push([...base,c.name,c.raw_score,c.maximum_score,c.weighted_score]);
   else table.push(base);
  }
  const canPdf=r.kind==="Published"&&r.report;
  body+=line(identity(r),label,`<b class="ar-score">${E(avg(results.map(x=>x.total_score)))}</b><small class="ar-subject">${results.length} subjects</small>`,`<div class="ar-tools">${button("view"+i,"Preview")}${canPdf?button("pdf"+i,r.file?"Original PDF":"PDF copy"):""}</div>`)+`<div id="ar-row${i}" hidden></div>`;
 }
 if(tab==="Class Performance"){
  table=[["Class","Subject","Scored","Mean","Highest","Lowest"]];body="";count=groups.size;
  for(const [k,vals] of groups){
   const [cl,subject]=JSON.parse(k),nums=vals.filter(x=>x!=null&&String(x).trim()!==""&&Number.isFinite(Number(x))).map(Number),stats=[cl,subject,nums.length,avg(nums),nums.length?Math.max(...nums):"—",nums.length?Math.min(...nums):"—"];
   table.push(stats);
   const mean=Number(stats[3]);
   const bar=Number.isFinite(mean)&&mean>=0&&mean<=100
     ?`<progress class="edu-mean" aria-label="${E(cl)} · ${E(subject)} mean" max="100" value="${mean}"></progress>`:"";
   body+=line(ink("class",cl),ink("subject",subject),
    `<div class="ar-mean">${nums.length} scored · <b class="ar-score">Mean ${stats[3]}</b>${bar}</div>`,
    `Highest ${ink("high",stats[4])} · Lowest ${ink("low",stats[5])}`);
  }
 }
 docs=[];
 if(tab==="Documents"){
  docs=[...rows.filter(r=>r.file).map(r=>[r.details.name,r.details.class,"Report · "+r.report?.report_number,r.stamp,r.file,r.checksum]),...data.documents.filter(d=>match(d.recipient_name,d.current_class_name,d.issue_date)).map(d=>[d.recipient_name,d.current_class_name,d.certificate_title+" · "+d.certificate_number+" · "+d.status,d.issue_date,d.pdf_storage_path,d.pdf_sha256])];
  count=docs.length;table=[["Student","Class","Document","Date"],...docs.map(d=>d.slice(0,4))];
  body=docs.map((d,i)=>line(ink("person",d[0]),ink("class",d[1]),ink("subject",d[2]),ink("date",date(d[3])),d[4]?button("doc"+i,"PDF"):"No stored PDF")).join("");
 }
 const bulk=tab==="Report Cards"&&rows.length&&rows.every(r=>r.report);
 at("output").innerHTML=`<header><b>${count} ${count===1?"record":"records"}</b><div class="ar-tools">${count?button("csv","Export Excel / CSV")+button("print","Print"):""}${bulk?button("bulk",filter.class?"Download class PDFs":"Download filtered PDFs",'class="ar-primary"'):""}</div></header>
 ${["SBA Scores","Attendance"].includes(tab)?"<small>Showing saved snapshots. Select a record type to see earlier saves.</small>":""}
 ${tab==="Class Performance"&&count?'<small class="ar-scale">Subject means · 0–100 scale · Only recorded scores count. A dash means no score.</small>':""}
 <div class="ar-list">${body||"<p>No matching archived records. Try another term or adjust the filters.</p>"}</div>`;
}
 const dispatch=async e=>{
  const key=e.target.dataset.field,v=e.target.value;
  if(!key||busy)return;
  if(key==="year"||key==="term"){term=terms.find(t=>key==="term"?t.id===v:t.year===v);await load()}
  else{filter[key]=v;draw()}
 };
 root.onchange=dispatch;root.oninput=e=>{if(e.target.type==="search")dispatch(e)};
 root.onclick=async e=>{
  const b=e.target.closest("[data-ar]");if(!b||busy)return;
  const key=b.dataset.ar,i=Number(key.match(/\d+$/)?.[0]),r=rows?.[i];
  busy=true;b.disabled=true;note("");
  const audit=op=>api(op,term.id,{scope:tab+" "+(r?.id||filter.class||"")});
  try{
   if(key==="refresh")return await load();
   if(key.startsWith("tab"))return await show(tabs[i]);
   if(key==="next")return await H.navigate("school_calendar");
   if(key==="capture"||key==="close"){
    const closing=key==="close";
    if(!await H.confirmAction(`${term.year} · ${term.term}. `+(closing?"This will preserve a final snapshot and lock attendance, scores and reports. The next term will not be activated automatically.":"Save a read-only checkpoint, including any incomplete entries? The term will remain open."),{title:closing?"Close academic term?":"Archive term records?",confirmLabel:closing?"Close and archive":"Save checkpoint"}))return;
    const result=await api(key,term.id,{token:data.check.token});await load();
    note(result.refresh?"Records changed or closure is unavailable. Review the refreshed checks.":`${result.saved} learner records archived. ${closing?"Term locked.":""}`,result.refresh);return;
   }
   if(key==="csv"){await audit("export");return csv(table,tab+" "+term.year+" "+term.term)}
   if(key==="print"){await audit("print");window.print();return}
   if(key.startsWith("view")){
    const box=at("row"+i);if(!box.hidden){box.hidden=true;b.innerHTML=icon("view")+"Preview";return}
    await audit("preview");box.hidden=false;b.innerHTML=icon("view")+"Hide";
    box.innerHTML=(r.results||[]).map(x=>line(`<b class="ar-subject">${E(x.subject_name)}</b>`,ink("score",score(x.total_score))+" · "+ink("grade",score(x.grade)),(x.components||[]).map(c=>`${E(c.name)} ${E(score(c.raw_score))}/${E(c.maximum_score)}`).join(" · "))).join("")+`<p>${E(r.report?.teacher_comment)} ${E(r.report?.head_comment||r.report?.direct_principal_comment)}</p>`;
    if(!box.textContent.trim())box.textContent="No saved marks in this checkpoint.";return;
   }
   await audit("download");
   if(key.startsWith("doc")){const d=docs[i];return save(await original(d[4],d[5]),d[2]+".pdf")}
   const filename=x=>`${x.details.admission} ${x.details.name} v${x.version}.pdf`;
   if(key.startsWith("pdf"))return save(await pdf(r,r.period||term),filename(r));
   if(key==="bulk"){
    const zip=new window.JSZip();
    for(const [j,x] of rows.entries()){
     if(!root.isConnected)return;
     note(`Preparing report ${j+1} of ${rows.length}…`);
     zip.file((j+1)+"-"+filename(x).replace(/[^\w .-]/g,"_"),await pdf(x,term));
    }
    save(await zip.generateAsync({type:"blob"}),`Reports ${term.year} ${term.term}.zip`);note("Report package prepared.");
   }
  }catch(err){note(err.message||"The action could not be completed. Refresh and try again.",true)}
  finally{busy=false;b.disabled=false}
 };
 await load();
}
H.registerView({id:"archive_records",label:"Archive Records",icon:"▤",subtitle:"Historical reports, assessment and attendance",roles:["system_admin","principal","class_teacher","subject_teacher"],render});
})();