(() => {
 "use strict";
 const shell=()=>window.EdusentiaShell;
 const esc=x=>shell().escapeHtml(x??"");
 const date=d=>d?new Date(d).toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric",timeZone:"Africa/Accra"}):"";
 const money=n=>Number(n).toLocaleString("en-GH",{style:"currency",currency:"GHS"});
 const items=[
  ["dashboard","Dashboard","▦","Family overview"],
  ["children","My Children","♥","Profiles and classes"],
  ["family_results","Academic Performance","▥","Published grades and progress"],
  ["family_reports","Report Cards","▤","Published school reports"],
  ["family_attendance","Attendance","✓","Current term register"],
  ["family_fees","Fees & Payments","₵","Statements and receipts","finance_fees"],
  ["family_schedule","Timetable","◷","Weekly class schedule","timetable"],
  ["notifications","Notifications","◆","Family inbox","notifications"],
  ["family_account","My Account","◎","Sign-in and security"]
 ];
 const selections=new WeakMap();
 let revision=0;
 function menu(){
  if(shell().role()!=="parent_guardian")return [];
  return items.filter(a=>!a[4]||shell().featureEnabled(a[4])).map(([id,label,icon,subtitle])=>({id,label,icon,subtitle,render:()=>render(id,label)}));
 }
 async function call(op,data={}){
  const base=String(window.EDS_MASTER_CONFIG.apiBaseUrl).replace(/\/+$/,"");
  const r=await fetch(base+"/api/smart-push/family",{method:"POST",credentials:"include",cache:"no-store",headers:{"content-type":"application/json"},body:JSON.stringify({op,...data})});
  if(!r.ok)throw Error("Family request unavailable");
  return r.json();
 }
 function summary(rows){
  const count=status=>rows.filter(r=>r.status===status).length;
  const present=count("present"),late=count("late"),absent=count("absent"),excused=count("excused"),marked=present+late+absent;
  return {present,late,absent,excused,unknown:rows.length-marked-excused,rate:marked?Math.round(100*(present+late)/marked)+"%":"—"};
 }
 const card=(name,body)=>'<section class="gw-card"><h4>'+esc(name)+'</h4>'+body+'</section>';
 const line=(title,value)=>'<div class="gw-row"><span>'+esc(title)+'</span><strong>'+esc(value)+'</strong></div>';
 const action=(text,cmd,arg="")=>'<button type="button" class="button secondary small" data-gw="'+cmd+'" data-arg="'+esc(arg)+'">'+esc(text)+'</button>';
 const empty=msg=>'<p class="gw-note">'+esc(msg)+'</p>';
 const pct=n=>n==null?"—":Number(n).toFixed(1)+"%";
 const period=r=>[r.academic_year_name,r.term_name].filter(Boolean).join(" · ");
 async function render(id,label){
  const H=shell(),session=H.state.session,main=document.getElementById("content"),sequence=++revision;
  const valid=()=>sequence===revision&&H.state.session===session&&H.state.view===id&&H.role()==="parent_guardian";
  if(!valid())return;
  const allowed=key=>menu().some(m=>m.id===key);
  const goto=(name,key)=>allowed(key)?action(name,"go",key):"";
  const show=(body,tools="")=>{
   if(!valid())return;
   main.innerHTML='<div class="page-head"><div><h3>'+esc(label)+'</h3><p>'+esc(H.state.boot?.tenant?.name)+'</p></div></div><div class="gw">'+tools+'<p class="gw-feedback" role="status"></p>'+body+'</div>';
  };
  const requestReports=["dashboard","children","family_results","family_reports"].includes(id);
  const [ws,academic,inbox,fees]=await Promise.allSettled([
   call("workspace"),requestReports?H.certified("list_my_children_reports",{}):null,
   id==="notifications"?call("inbox"):null,id==="family_fees"?H.certified("finance_my_children_fees",{}):null
  ]);
  if(!valid())return;
  if(!ws.value?.children){
   show(card("Family portal",empty("We couldn't load your family records. Retry or contact the school if this continues.")+action("Retry","go",id)));
   main.querySelector("[data-gw]").onclick=()=>H.navigate(id);return;
  }
  const data=ws.value,kids=data.children,selected=kids.find(x=>x.id===selections.get(session))||kids[0];
  const badge=document.getElementById("notificationBadge");
  document.getElementById("notificationButton")?.classList.toggle("hidden",!allowed("notifications"));
  if(badge){badge.textContent=data.unread>99?"99+":String(data.unread);badge.classList.toggle("hidden",!data.unread||!allowed("notifications"));}
  const reports=k=>academic.value?.children?.find(x=>x.id===k.id);
  const list=k=>(reports(k)?.reports||[]).filter(r=>r.status==="published");
  const blocked=k=>reports(k)?.financial_hold?.block_grade_details;
  const tools=selected&&id!=="notifications"&&id!=="family_account"&&id!=="children"?'<div class="gw-strip"><label>Student <select id="gw-child">'+kids.map((k,i)=>'<option value="'+i+'" '+(k===selected?"selected":"")+'>'+esc([k.full_name,k.class_name,k.admission_no].filter(Boolean).join(' · '))+'</option>').join("")+'</select></label><strong>'+esc([selected.class_name,selected.school_year,selected.term].filter(Boolean).join(" · "))+'</strong></div>':"";
  const updates=(limit,read)=>data.updates.slice(0,limit).map(u=>'<article class="gw-update '+(u.read_at?"":"gw-new")+'"><small>'+esc(u.child)+' · '+date(u.due_at)+'</small><p>'+esc(u.detail)+'</p>'+(read&&!u.read_at?action("Mark read","read",u.id):"")+'</article>').join("")||empty("No family updates yet.");
  const noChild=empty("No student records are linked for viewing. Ask your school to check your guardian access.");
  const profile=k=>card(k.full_name,'<div class="gw-profile"><span class="gw-photo" data-pic="'+kids.indexOf(k)+'">'+esc(k.full_name.charAt(0))+'</span><div><strong>'+esc(k.class_name||"Class pending")+'</strong><p>'+esc(k.admission_no)+'</p></div></div>'+
   line("Class teacher",k.teacher||"Not assigned")+line("Attendance",summary(k.attendance).rate)+line("Latest average",pct(list(k)[0]?.average))+
   '<div class="gw-actions">'+(kids.length>1&&id==="dashboard"?(k===selected?'<strong>Selected</strong>':action("Show overview","child",kids.indexOf(k)+"|dashboard")):"")+["family_results","family_reports","family_attendance"].map((key,i)=>action(["Results","Reports","Attendance"][i],"child",kids.indexOf(k)+"|"+key)).join("")+'</div>');
  const rows=selected?list(selected):[];
  let body="";
  if(id==="dashboard"){
   const stats=[["Linked children",kids.length,"children"],["Term attendance",selected?summary(selected.attendance).rate:"—","family_attendance"],["Reports",academic.value?rows.length:"—","family_reports"],["Unread",data.unread,"notifications"]];
   body='<div class="gw-welcome"><small>FAMILY OVERVIEW</small><h2>Welcome, '+esc(session.user.displayName||"Guardian")+'</h2><p>'+esc(selected?"An overview for "+selected.full_name:"Your school connections")+'</p></div><div class="gw-stats">'+stats.filter(s=>allowed(s[2])).map(([title,value,key])=>'<button data-gw="go" data-arg="'+key+'"><span>'+title+'</span><b>'+value+'</b></button>').join("")+'</div><div class="gw-grid">'+(selected?kids.map(profile).join(""):card("My Children",noChild))+(allowed("notifications")?card("Recent updates",updates(3,false)+goto("Open inbox","notifications")):"")+'</div>';
  }else if(id==="children")body='<div class="gw-grid">'+(kids.map(profile).join("")||noChild)+'</div>';
  else if(id==="notifications"){
   const preferences=inbox.value?.settings;
   const choices={report:"Report cards",attendance:"Attendance",announcement:"School notices",exam:"Exam reminders",invoice:"Invoices",payment:"Payments"};
   body='<div class="gw-grid">'+card("Family inbox",(data.unread?action("Mark all read","read","all"):"")+updates(100,true))+
    card("Delivery preferences",!inbox.value?empty("Preferences couldn't load. Please refresh."):!inbox.value.eligible?empty("Ask the school to verify your guardian link before receiving alerts."):'<form id="gw-prefs">'+Object.entries(choices).filter(([k])=>!["invoice","payment"].includes(k)||allowed("family_fees")).map(([k,v])=>'<label><input type="checkbox" name="category" value="'+k+'" '+((preferences?.categories??Object.keys(choices)).includes(k)?"checked":"")+'>'+v+'</label>').join("")+'<label><input name="email" type="checkbox" '+(preferences?.email_enabled?"checked":"")+'>Email alerts to my verified address</label><button class="button primary">Save preferences</button></form>')+'</div>';
  }else if(id==="family_account"){
   const field=(name,title)=>'<label>'+title+'<input name="'+name+'" type="password" required minlength="8" maxlength="128" autocomplete="'+(name==="current"?"current-password":"new-password")+'"></label>';
   body=card(session.user.displayName||"My Account",line("Sign-in address",session.user.email)+line("School",H.state.boot.tenant.name))+'<div class="gw-grid">'+card("Change password",'<form id="gw-pass">'+field("current","Current password")+field("next","New password")+field("confirm","Confirm password")+'<button class="button primary">Change password and sign out</button></form>')+
    card("Optional two-step sign-in",empty(data.mfa?"Your authenticator is enabled.":"Sign in with your password alone, or enable an authenticator and set it up at your next sign-in.")+'<form id="gw-security">'+field("current","Current password")+'<button class="button secondary">'+(data.mfa?"Disable":"Enable")+' and sign out</button></form>')+'</div>';
  }else if(!selected)body=card("My Children",noChild);
  else if(id==="family_schedule"){
   const days=["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"];
   body='<div class="gw-grid">'+(Array.from(new Set(selected.timetable.map(r=>r.day))).map(d=>card(days[d]||d,selected.timetable.filter(r=>r.day===d).map(r=>line(r.start.slice(0,5)+" – "+r.end.slice(0,5),r.subject)).join(""))).join("")||card("Weekly timetable",empty("The school has not added active periods for this class.")))+'</div>';
  }else if(id==="family_fees"){
   const statement=fees.value?.children?.find(x=>x.id===selected.id)?.statement;
   body=statement?card("Fee statements",statement.accounts.map(a=>line(period(a)+" · "+(a.invoice_no||"Term fees"),money(a.balance_remaining??a.balance)+" due")+line("Paid",money(a.paid))).join("")||empty("No fee statements yet."))+card("Payment history",statement.payments.map((p,i)=>line(date(p.transaction_date)+" · "+(p.receipt_no||p.method),money(p.amount)+(p.reversed?" · Reversed":""))+(p.receipt_no&&!p.reversed?action("View receipt","receipt",i):"")).join("")||empty("No payments recorded."))+action("Print statement","print"):card("Fees & Payments",empty("The school statement is unavailable. Please try again later."));
  }
  else if(id==="family_attendance"){
   body=card("Attendance register",'<div class="gw-actions"><label>Period <select id="gw-period"><option value="">Term to date</option></select></label>'+action("Download CSV","csv")+action("Print","print")+'</div><div id="gw-register"></div>');
  }else if(!academic.value)body=card("Reports unavailable",empty("We couldn't load published reports.")+action("Retry","go",id));
  else if(blocked(selected)||!rows.length)body=card(label,empty(blocked(selected)?"Contact the school accounts office about access to results.":"There are no published reports for this child yet."));
  else if(id==="family_results"){
   body=card("Term averages",rows.slice().reverse().map(r=>line(period(r),pct(r.average))+'<meter min="0" max="100" aria-label="'+esc(period(r))+'" value="'+Number(r.average)+'"></meter>').join(""))+
    card("Subject results",'<label>Report <select id="gw-term">'+rows.map((r,i)=>'<option value="'+i+'">'+esc(period(r))+'</option>').join("")+'</select></label><div id="gw-grades"></div>');
  }else body=rows.map((r,i)=>card(period(r),line("Average",pct(r.average))+'<div class="gw-actions">'+action("View results","results",i)+(r.publication?.storage_path?action("Open official PDF","preview",i)+action("Download PDF","pdf",i):empty("Official PDF unavailable. Contact your school."))+'</div><div id="gw-report-'+i+'"></div>')).join("");
  show(body,tools);
  const root=main.querySelector(".gw"),find=s=>root.querySelector(s);
  const feedback=msg=>{if(valid())find(".gw-feedback").textContent=msg;};
  const go=key=>{if(valid()&&allowed(key))return H.navigate(key);};
  if(find("#gw-child"))find("#gw-child").onchange=e=>{selections.set(session,kids[e.target.value].id);go(id);};
  for(const span of root.querySelectorAll("[data-pic]")){
   const k=kids[span.dataset.pic];
   if(k.photo_url)H.api().downloadStudentPhoto(k.id,k.photo_url).then(blob=>{
    if(!valid()||!/^image\/(jpeg|png|webp|avif)$/.test(blob.type))return;
    const img=new Image(),url=URL.createObjectURL(blob);img.onload=img.onerror=()=>URL.revokeObjectURL(url);img.alt="";img.src=url;span.replaceChildren(img);
   }).catch(()=>{});
  }
  async function grades(i,target){
   const r=rows[i];target.textContent="Loading results…";
   const current=()=>valid()&&(!find("#gw-term")||+find("#gw-term").value===+i);
   try{
    const d=await H.certified("finance_portal_report_detail",{target_report_id:r.id});
    if(!current())return;
    if(d?.locked||d?.report?.status!=="published"||d.report.student_id!==selected.id||d.report.id!==r.id)throw Error();
    target.innerHTML=d.subjects.map(s=>line(s.subject,pct(s.total_score)+" · "+(s.grade||"")+(s.remark?" · "+s.remark:""))).join("")+
      line("Teacher's remarks",d.report.teacher_comment||"—")+line(d.report.direct_principal_comment?"Principal’s comment (automatic)":"Principal’s comment",d.report.head_comment||d.report.direct_principal_comment||"—");
   }catch{if(current())target.textContent="These results are unavailable. Refresh or contact your school.";}
  }
  if(find("#gw-term")){find("#gw-term").onchange=e=>grades(e.target.value,find("#gw-grades"));void grades(0,find("#gw-grades"));}
  let register=[];
  if(find("#gw-period")){
   const select=find("#gw-period"),source=selected.attendance;
   const monday=day=>{const d=new Date(day+"T00:00:00Z");d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);return d.toISOString().slice(0,10);};
   const months=new Set(source.map(r=>r.date.slice(0,7)));
   for(const month of months)select.add(new Option(new Date(month+"-01").toLocaleDateString("en-GB",{month:"long",year:"numeric",timeZone:"UTC"}),month));
   function calendar(month){
    const start=new Date(month+"-01T00:00:00Z");
    const days=new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth()+1,0)).getUTCDate();
    const marks=new Map(register.map(r=>[r.date,r.status||"Unmarked"]));
    const label=start.toLocaleString("en-GB",{month:"long",year:"numeric",timeZone:"UTC"});
    return '<h5>'+esc(label)+'</h5><div class="gw-month">'+["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].map(name=>'<strong>'+name+'</strong>').join("")+
     '<span></span>'.repeat((start.getUTCDay()+6)%7)+Array.from({length:days},(_,i)=>{
      const key=month+"-"+String(i+1).padStart(2,"0"),mark=marks.get(key);
      return '<span data-mark="'+esc(mark)+'" title="'+esc(mark||"No register")+'">'+(i+1)+'<small>'+esc(mark?mark[0].toUpperCase():"")+'</small></span>';
     }).join("")+'</div>';
   }
   for(const w of new Set(source.map(a=>monday(a.date))))select.add(new Option("Week of "+date(w),w));
   const paint=()=>{
    register=source.filter(r=>!select.value||r.date.startsWith(select.value+"-")||monday(r.date)===select.value);
    const a=summary(register);
    find("#gw-register").innerHTML=line("Attendance",a.rate)+empty("Present and late marks count toward attendance. Excused and unmarked days are excluded.")+
     '<div class="gw-grid">'+line("Present",a.present)+line("Late",a.late)+line("Absent",a.absent)+line("Excused",a.excused)+line("Unmarked",a.unknown)+'</div>'+
     (select.value.length===7?calendar(select.value):"")+
     (register.map(r=>line(date(r.date),r.status||"Unmarked")).join("")||empty("No attendance register is available for this period."));
   };
   select.onchange=paint;paint();
  }
  root.onclick=async e=>{
   const b=e.target.closest("[data-gw]");if(!b||b.disabled||!valid())return;
   const {gw, arg}=b.dataset;b.disabled=true;feedback("");
   try{
    if(gw==="go")await go(arg);
    if(gw==="child"){const [i,key]=arg.split("|");selections.set(session,kids[i].id);await go(key);}
    if(gw==="read"){await call("read",{id:arg});await go(id);}
    if(gw==="results")await grades(arg,find("#gw-report-"+arg));
    if(gw==="receipt"){
     const p=fees.value.children.find(x=>x.id===selected.id).statement.payments[arg];
     const dialog=document.createElement("dialog");dialog.className="gw-receipt";
     dialog.innerHTML=card("Payment receipt",line("School",H.state.boot.tenant.name)+line("Student",selected.full_name)+line("Receipt number",p.receipt_no)+line("Paid",money(p.amount))+line("Payment date",date(p.transaction_date))+line("Method",p.method||"—")+action("Print","print")+action("Close","close"));
     root.appendChild(dialog);dialog.onclose=()=>dialog.remove();dialog.showModal();
    }
    if(gw==="close")b.closest("dialog").close();
    if(gw==="print")window.print();
    if(gw==="csv"){
     const csv=["Date,Status",...register.map(a=>a.date+","+(/^(present|absent|late|excused)$/.test(a.status)?a.status:"Unmarked"))].join("\r\n");
     await window.EdusentiaParity.downloadBlob("attendance.csv",new Blob([csv],{type:"text/csv"}));
    }
    if(gw==="pdf"||gw==="preview"){
     const blob=await H.api().downloadReportPdf(rows[arg].id);if(!valid())return;
     if(blob.type!=="application/pdf")throw Error();
     if(gw==="pdf")await window.EdusentiaParity.downloadBlob("report-card.pdf",blob);
     else{
      const frame=document.createElement("iframe"),url=URL.createObjectURL(blob);
      frame.title="Official report card";frame.src=url;find("#gw-report-"+arg).replaceChildren(frame);
      const cleanup=new MutationObserver(()=>{if(!frame.isConnected){cleanup.disconnect();URL.revokeObjectURL(url);}});
      cleanup.observe(main,{childList:true,subtree:true});
     }
    }
   }catch{feedback("This action couldn't be completed. Please retry or contact the school.");}
   finally{b.disabled=false;}
  };
  root.onsubmit=async e=>{
   e.preventDefault();const form=e.target,btn=form.querySelector("button");if(!valid()||btn.disabled)return;
   const fd=new FormData(form);btn.disabled=true;
   try{
    if(form.id==="gw-prefs"){
     await call("settings",{categories:fd.getAll("category"),email:fd.has("email")});await go(id);
     if(H.state.session===session)H.notifyAction("Preferences saved");
    }else{
     const pass=form.id==="gw-pass";
     if(pass&&fd.get("next")!==fd.get("confirm")){feedback("The new passwords do not match.");return;}
     await call(pass?"password":"security",pass?{current:fd.get("current"),next:fd.get("next")}:{current:fd.get("current"),enabled:!data.mfa});
     if(H.state.session===session)location.reload();
    }
   }catch{feedback(form.id==="gw-prefs"?"Preferences were not saved. Please retry.":"Unable to save. Check your current password and sign-in status.");}
   finally{btn.disabled=false;}
  };
 }
 window.EdusentiaFamily=Object.freeze({menu});
})();
