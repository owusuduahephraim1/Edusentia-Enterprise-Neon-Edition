(() => {
 "use strict";
 const shell=()=>window.EdusentiaShell;
 const esc=x=>shell().escapeHtml(x??"");
 const date=d=>d?new Date(d).toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric",timeZone:"Africa/Accra"}):"";
 
 const items=[
  ["dashboard","Dashboard","▦","Family overview"],
  ["children","My Children","♥","Profiles and classes"],
  ["family_results","Academic Performance","▥","Published grades and progress"],
  ["family_reports","Report Cards","▤","Published school reports"],
  ["family_attendance","Attendance","✓","Current term register"],
  ["family_fees","Fees & Payments","₵","Statements and receipts","finance_fees"],
  ["family_schedule","Timetable","◷","Weekly class schedule","timetable"],
  ["notifications","Notifications",icon("bell"),"Family inbox","notifications"],
  ["family_account","My Account","◎","Sign-in and security"]
 ];
 const selections=new WeakMap(),reportTargets=new WeakMap();
 let revision=0;
 function menu(){
  if(shell().role()!=="parent_guardian")return [];
  // The shell reads this before the first navigation paint and on refresh.
  const schoolName=shell().state.boot?.tenant?.name;
  return items.filter(a=>!a[4]||shell().featureEnabled(a[4])).map(([id,label,icon,subtitle])=>({id,label,icon,subtitle:schoolName||subtitle,render:()=>render(id,label)}));
 }
 async function call(op,data={}){
  const base=String(window.EDS_MASTER_CONFIG.apiBaseUrl).replace(/\/+$/,"");
  const r=await fetch(base+"/api/smart-push/family",{method:"POST",credentials:"include",cache:"no-store",headers:{"content-type":"application/json"},body:JSON.stringify({op,...data})});
  if(!r.ok)throw Error("Family request unavailable");
  return r.json();
 }
 function icon(key){
  const paths={
   trophy:"M7 3h10v6a5 5 0 0 1-10 0V3ZM7 5H3v2a5 5 0 0 0 5 5m9-7h4v2a5 5 0 0 1-5 5m-4 2v6m-4 1h8",
   smile:"M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M8 14q4 6 8 0M9 9v.5m6-.5v.5",
   bell:"M4 17h16l-2-3V9a6 6 0 0 0-12 0v5l-2 3Zm6 3q2 3 4 0M12 3V2",
   report:"M5 3h10l4 4v14H5zM14 3v5h5M8 12h8m-8 4h5",
   chart:"M4 20v-9h3v9zM11 20V4h3v16zM18 20v-6h3v6z",
   calendar:"M4 5h16v16H4zM8 3v4m8-4v4M4 10h16M9 15l2 2 4-4",
   wallet:"M19 7H5a2 2 0 0 1 0-4h12v4M3 5v13q0 2 2 2h15V7m0 5h-5v4h5",
   mail:"M3 5h18v14H3zM3 6l9 7 9-7",
   clock:"M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l4 2",
   cap:"M2 9l10-5 10 5-10 5-10-5M6 12v5q6 4 12 0v-5M22 9v7",
   book:"M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14",
   science:"M9 3h6m-5 0v7L4 20h16l-6-10V3M8 14h8",
   art:"M12 3a9 9 0 1 0 0 18c3 0-1-5 3-5h2c7 0 5-13-5-13M7 11h.5M10 7.5h.5M15 8h.5M17 12h.5",
   math:"M18 7V4H6l7 8-7 8h12v-3",
   pc:"M3 4h18v13H3zM8 21h8m-4 0v-4M9 8l-3 3 3 3m6-6 3 3-3 3",
   check:"M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0m-13 0 3 3 5-6",
   cross:"M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M9 9l6 6m0-6-6 6",
   shield:"M12 2l8 3v6q0 7-8 11-8-4-8-11V5zM8 11l3 3 5-5",
   notice:"M3 9h5l11-5v15L8 14H3zM8 9v5m-3 0 2 6h4l-2-6m13-5v4",
   add:"M15 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M3 21a8 7 0 0 1 11-6M19 14v7m-3.5-3.5h7",
   download:"M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5",
   share:"M8 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0m13-7a3 3 0 1 1-6 0 3 3 0 1 1 6 0m0 14a3 3 0 1 1-6 0 3 3 0 1 1 6 0M8 11l7-5M8 13l7 5",
   right:"M9 5l7 7-7 7",left:"M15 5l-7 7 7 7",down:"M5 9l7 7 7-7",close:"M6 6l12 12M18 6 6 18"
  };
  return `<svg aria-hidden="true" class="gw-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[key]||paths.book}"/></svg>`;
 }
 const tile=(name,tone="blue")=>`<span class="gw-symbol ${tone}">${icon(name)}</span>`;
 const plain=(v)=>v==null?"":String(v);
 const pct=n=>n==null||n===""||!Number.isFinite(Number(n))?"—":Number(n).toFixed(1)+"%";
 const cash=n=>n==null?"—":"GH₵\u200b"+Number(n).toLocaleString("en-GH",{minimumFractionDigits:2,maximumFractionDigits:2});
 const stamp=v=>new Date(v).toISOString().slice(0,10);
 const period=r=>[r.academic_year_name,r.term_name].filter(Boolean).join(" · ");
 const note=msg=>`<p class="gw-note">${esc(msg)}</p>`;
 const card=(name,body,cls="")=>`<section class="gw-card ${cls}">${name?`<h3>${esc(name)}</h3>`:""}${body}</section>`;
 const line=(k,v,state="")=>`<div class="gw-row"><span>${esc(k)}</span><b data-edu-status="${esc(state)}">${esc(v)}</b></div>`;
 const action=(label,cmd,arg="",style="",glyph="")=>`<button type="button" data-gw="${cmd}" data-arg="${esc(arg)}" class="gw-btn ${style}" aria-label="${esc(label)}">${glyph?icon(glyph):""}${esc(label)}</button>`;
 const choose=(options,key,selected=0)=>`<select aria-label="${key}" id="gw-${key}">${options.map((s,i)=>`<option value="${i}" ${i===selected?"selected":""}>${esc(s)}</option>`).join("")}</select>`;
 function summary(rows){
  const count=status=>rows.filter(r=>r.status===status).length;
  const present=count("present"),late=count("late"),absent=count("absent"),excused=count("excused"),marked=present+late+absent;
  return {present,late,absent,excused,unknown:rows.length-marked-excused,rate:marked?Math.round(100*(present+late)/marked)+"%":"—"};
 }
 const tones=["blue","purple","green","orange","pink","cyan"];
 function subject(name,i){
  const n=plain(name);
  return /comput|ict/i.test(n)?["pc","cyan"]:/math/i.test(n)?["math","purple"]:/scien/i.test(n)?["science","green"]:/art/i.test(n)?["art","pink"]:/english/i.test(n)?["book","blue"]:["book",tones[i%tones.length]];
 }
 const schoolArt=`<svg class="gw-art" aria-hidden="true" viewBox="0 0 320 180" fill="none" stroke="currentColor" stroke-width="4" stroke-linejoin="round"><path d="M12 159h296M32 159V87h85v72m86 0V87h85v72M26 87l17-25h74m86 0h74l17 25M103 71l57-41 57 41M117 62v26h86V62M160 30V3l34 7-34 7M142 159v-41a18 18 0 0 1 36 0v41M160 118v41M50 102h18v17H50zm34 0h18v17H84zm134 0h18v17h-18zm35 0h18v17h-18zM50 132h18v14H50zm34 0h18v14H84zm134 0h18v14h-18zm35 0h18v14h-18z"/><circle cx="160" cy="65" r="12"/><path d="M160 58v7l6 3M95 170h130"/></svg>`;
 // Shared school account view. Only the current session supplies identity and permissions.
 async function myAccount(){
  const H=shell(),{session,boot,view}=H.state,role=H.role(),main=document.getElementById("content");
  if(!session||H.state.access?.mode==="restricted"||boot?.profile?.must_change_password)return;
  const parent=role==="parent_guardian",staff=["principal","class_teacher","subject_teacher","teacher"].includes(role);
  const optional=parent||staff,path="/api/security/personal-mfa";
  const user=session.user||{},profile=boot.profile||{},school=boot.tenant?.name||session.membership?.tenantName||"";
  const name=user.displayName||profile.full_name||user.email||"",email=user.email||profile.email||"";
  const title=(session.membership?.roleLabel||role).replace(/_/g," ").replace(/\b[a-z]/g,c=>c.toUpperCase());
  const active=profile.active!==false&&(!session.membership?.status||session.membership.status==="active");
  const root=document.createElement("div");
  root.className="ma-account"+(parent?" gw":"");
  root.dataset.page=view;
  main.replaceChildren(root);
  const current=()=>root.isConnected&&H.state.session===session&&H.state.view===view;
  const icons={
   mail:"M3 5h18v14H3zM3 6l9 7 9-7",
   school:"M2 9l10-5 10 5-10 5L2 9zm4 3v5q6 5 12 0v-5m4-3v8",
   lock:"M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 4v3",
   shield:"M12 2l9 4v6q0 6-9 10-9-4-9-10V6l9-4zM8 12l3 3 5-6",
   eye:"M2 12Q12-3 22 12Q12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
   hide:"M3 3l18 18M9 5Q17 3 22 12l-3 4M6 6l-4 6q6 9 14 6M10 10q-2 4 4 4"
  };
  const svg=k=>`<svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[k]}"/></svg>`;
  const disc=k=>`<span class="ma-icon">${svg(k)}</span>`;
  const info=(k,label,value)=>`<div class="ma-info">${disc(k)}<div><span>${label}</span><strong>${esc(value)}</strong></div></div>`;
  function field(key,label){
   const id="ma-"+key,now=key==="current"||key==="security";
   return `<div class="ma-field"><label for="${id}">${label}</label>
    <div class="ma-wrap"><input required id="${id}" type="password" name="${now?"current":key}" autocomplete="${now?"current-password":"new-password"}" maxlength="128" ${now?"":'minlength="8"'} aria-describedby="${id}-error${key==="next"?" ma-hint":""}">
    <button class="ma-eye" type="button" aria-controls="${id}" aria-label="Show ${label.toLowerCase()}" aria-pressed="false">${svg("eye")}</button></div>
    <div id="${id}-error" class="ma-error" role="alert"></div>
    ${key==="next"?'<p id="ma-hint">Use at least 8 characters with a mix of letters and numbers.</p>':""}</div>`;
  }
  const head=(k,t,sub,pill="")=>`<div class="ma-head">${disc(k)}<div><div class="ma-line"><h3>${t}</h3>${pill}</div><p>${sub}</p></div></div>`;
  root.innerHTML=`<section class="ma-card ma-profile" aria-label="Profile">
   <div class="ma-person"><span class="ma-avatar" aria-hidden="true">${esc(Array.from(name.trim())[0]?.toUpperCase()||"")}</span>
   <div><strong class="ma-name">${esc(name)}</strong><div class="ma-badges"><span>${esc(title)}</span><span class="${active?"ma-on":"ma-off"}">${active?"Active":"Inactive"}</span></div></div></div>
   <div class="ma-details">${info("mail","Sign-in address",email)}${info("school","School",school)}</div></section>
   <div class="ma-grid"><form id="gw-pass" class="ma-card" novalidate>
   ${head("lock","Change password","Update your password to keep your account secure.")}
   ${field("current","Current password")}${field("next","New password")}${field("confirm","Confirm password")}
   <button type="submit" class="ma-action">Change password and sign out</button></form>
   <section class="ma-card ma-security" aria-live="polite">Checking two-step sign-in…</section></div>`;
  const panel=root.querySelector(".ma-security");
  let enabled,busy=false;
  const showError=(input,message)=>{
   input.setAttribute("aria-invalid",String(!!message));
   root.querySelector("#"+input.id+"-error").textContent=message;
  };
  root.onclick=ev=>{
   const button=ev.target.closest(".ma-eye");
   if(!button)return;
   const input=button.previousElementSibling,show=input.type==="password";
   input.type=show?"text":"password";
   button.innerHTML=svg(show?"hide":"eye");
   button.setAttribute("aria-pressed",String(show));
   button.setAttribute("aria-label",(show?"Hide ":"Show ")+input.labels[0].textContent.toLowerCase());
  };
  root.oninput=ev=>{
   if(ev.target.matches("input")){
    showError(ev.target,"");
    if(ev.target.name==="next")showError(ev.target.form.elements.confirm,"");
   }
  };
  root.onsubmit=async ev=>{
   ev.preventDefault();
   if(!current()||busy)return;
   const form=ev.target,pass=form.id==="gw-pass",f=form.elements;
   if(!pass&&(!optional||typeof enabled!=="boolean"||form.id!=="gw-security"))return;
   const old=f.current.value,next=f.next?.value;
   showError(f.current,old?"":"Enter your current password.");
   if(pass){
    showError(f.next,next.length<8?"Use at least 8 characters.":next===old?"Choose a different password.":"");
    showError(f.confirm,!f.confirm.value?"Confirm your new password.":f.confirm.value!==next?"The passwords do not match.":"");
   }
   const invalid=form.querySelector('[aria-invalid="true"]');
   if(invalid){invalid.focus();return;}
   busy=true;
   const lock=value=>root.querySelectorAll("button,input").forEach(el=>el.disabled=value);
   lock(true);
   try{
    const payload=pass?{current:old,next}:{current:old,enabled:!enabled};
    const result=parent?await call(pass?"password":"security",payload):
     await H.api().request(pass?"/api/security/my-password":path,{method:"POST",body:payload});
    if(result?.ok!==true||(pass&&result.password_reset!==true))throw Error();
    if(H.state.session!==session)return;
    root.querySelectorAll("form").forEach(el=>el.reset());
    H.notifyAction(pass?"Password changed":enabled?"Two-step sign-in disabled":"Two-step sign-in enabled","Signing out…","success");
    const target=new URL(location.pathname,location.origin),code=H.displaySchoolCode?.(session.membership?.tenantCode)||session.membership?.tenantCode||boot.tenant?.code;
    if(code)target.searchParams.set("school",code);
    setTimeout(()=>{if(H.state.session===session)location.replace(target.toString());},1400);
   }catch{
    busy=false;lock(false);
    f.current.value="";
    showError(f.current,"Unable to save. Check your current password and sign-in status.");
    f.current.focus();
   }
  };
  if(!optional){
   const required=["system_admin","admin","accountant"].includes(role)||profile.mfa_required===true;
   panel.innerHTML=head("shield","Two-step sign-in",required?"Your school requires two-step sign-in for this account.":"Your school manages two-step sign-in for this account.",required?'<span class="ma-on">Required</span>':'<span class="ma-managed">School managed</span>');
   return;
  }
  try{
   const settings=parent?await call("workspace"):await H.api().request(path,{cache:"no-store"});
   if(!current())return;
   enabled=parent?settings?.mfa:settings?.enabled;
   if(typeof enabled!=="boolean")throw Error();
   panel.innerHTML=head("shield","Optional two-step sign-in",enabled?
    "Your authenticator is enabled. Disabling it removes your authenticator and recovery codes.":"Sign in with your password alone, or enable an authenticator and set it up at your next sign-in.",
    enabled?'<span class="ma-on">Enabled</span>':'<span class="ma-off">Not enabled</span>')+
    `<form id="gw-security" novalidate>${field("security","Current password")}<button type="submit" class="ma-action ${enabled?"ma-disable":"ma-enable"}">${enabled?"Disable":"Enable"} and sign out</button>
    <p>${enabled?"You will be signed out and can use your password alone at your next sign-in.":"You will be signed out and asked to set up your authenticator at next sign-in."}</p></form>`;
  }catch{
   if(current())panel.innerHTML=head("shield","Optional two-step sign-in","Two-step status is unavailable. Refresh this page to try again.");
  }
 }
 window.EdusentiaMyAccount=myAccount;


 async function render(id,label){
  const H=shell(),session=H.state.session,main=document.getElementById("content"),seq=++revision;
  const valid=()=>seq===revision&&H.state.session===session&&H.state.view===id&&H.role()==="parent_guardian";
  if(!valid())return;
  if(id==="family_account")return myAccount();
  const allowed=key=>menu().some(m=>m.id===key);
  const school=H.state.boot?.tenant||{},schoolName=school.name||"";
  const subtitle=document.getElementById("pageSubtitle");
  if(subtitle)subtitle.textContent=schoolName;
  const show=body=>{if(valid())main.innerHTML=`<div class="gw" data-page="${id}"><p role="status" class="gw-feedback"></p>${body}</div>`;};
  const by=s=>main.querySelector(s);
  const needsResults=["dashboard","children","family_results","family_reports"].includes(id);
  const needsFees=allowed("family_fees")&&["dashboard","children","family_fees"].includes(id);
  const [ws,academic,inbox,fees]=await Promise.allSettled([
   call("workspace"),needsResults?H.certified("list_my_children_reports",{}):null,
   id==="notifications"?call("inbox"):null,needsFees?H.certified("finance_my_children_fees",{}):null
  ]);
  if(!valid())return;
  const data=ws.value;
  if(!Array.isArray(data?.children)){
   show(card("Family portal",note("We couldn’t load your family records. Check your connection and try again.")+action("Try again","go",id)));
   by("[data-gw]").onclick=()=>H.navigate(id);return;
  }
  const kids=data.children,k=kids.find(x=>x.id===selections.get(session))||kids[0];
  const today=stamp(Date.now()),dayNo=new Date().getUTCDay();
  const feedback=message=>{if(valid()){const el=by(".gw-feedback");el.textContent=message;if(message)el.scrollIntoView({block:"nearest"});}};
  function badge(count){
   const b=document.getElementById("notificationBadge");
   document.getElementById("notificationButton")?.classList.toggle("hidden",!allowed("notifications"));
   if(b){b.textContent=count>99?"99+":String(count);b.classList.toggle("hidden",!count||!allowed("notifications"));}
   const nav=document.querySelector('#mainNav [data-view="notifications"]');
   nav?.querySelector(".gw-badge")?.remove();
   if(nav&&count)nav.insertAdjacentHTML("beforeend",`<b class="gw-badge">${Number(count)>99?"99+":Number(count)}</b>`);
   if(by("[data-unread]"))by("[data-unread]").textContent=String(count);
  }
  const record=child=>academic.value?.children?.find(x=>x.id===child.id);
  const blocked=child=>record(child)?.financial_hold?.block_grade_details;
  const list=child=>blocked(child)?[]:(record(child)?.reports||[]).filter(r=>r.status==="published");
  const statement=child=>fees.value?.children?.find(x=>x.id===child.id)?.statement;
  // balance_remaining is a yes/no flag. Only the numeric ledger fields are amounts.
  const amount=v=>(typeof v==="number"||typeof v==="string"&&v.trim())&&Number.isFinite(Number(v))?Number(v):null;
  const balance=child=>{
   const st=statement(child),total=amount(st?.outstanding);
   if(total!==null)return Math.max(total,0);
   if(!st?.accounts?.length||st.accounts.some(a=>amount(a.balance)===null))return null;
   return st.accounts.reduce((sum,a)=>sum+Math.max(0,Math.round(amount(a.balance)*100)),0)/100;
  };
  const termBalance=a=>{
   const n=amount(a.balance);
   return n===null?"Balance unavailable":cash(Math.abs(n))+(n<0?" credit":" due");
  };
  const currentReport=child=>list(child).find(r=>r.term_name===child.term&&r.academic_year_name===child.school_year)||list(child)[0];
  const rows=k?list(k):[],a=summary(k?.attendance||[]),st=k&&statement(k);
  const profile=(child,detail=false,switchable=true)=>`<div class="gw-profile">
    <span class="gw-photo" data-pic="${kids.findIndex(x=>x.id===child.id)}">${esc(child.full_name?.charAt(0))}</span>
    <div class="gw-id"><strong>${esc(child.full_name)}</strong><div class="gw-meta"><span class="gw-class">${icon("cap")}${esc(child.class_name||"Class pending")}</span>
    <span>${esc([child.school_year,child.term].filter(Boolean).join(" · "))}</span></div>
    ${child.teacher?`<small>Class Teacher · ${esc(child.teacher)}</small>`:""}${detail&&child.admission_no?`<small>Admission No. ${esc(child.admission_no)}</small>`:""}</div>
    ${switchable&&kids.length>1?action("Switch child","switch","","soft","down"):""}</div>`;
  const childCard=()=>k?card("",profile(k),"gw-child"):"";
  const quick=(child,key,name,glyph,color)=>allowed(key)?`<button data-gw="child" data-arg="${kids.indexOf(child)}|${key}" class="gw-quick">${tile(glyph,color)}<span>${name}</span></button>`:"";
  const linkCard=`<button class="gw-link" data-gw="link">${tile("add")}<span><strong>Link another child</strong><small>Ask your school to verify a family connection</small></span>${icon("right")}</button>`;
  const noChild=card("My Children",note("Ask the school to connect your child to this account."))+linkCard;
  const updates=(data.updates||[]).slice().sort((x,y)=>new Date(y.due_at)-new Date(x.due_at));
  const types={report:["Report card ready","report","blue"],attendance:["Attendance update","check","green"],invoice:["Fees update","wallet","orange"],payment:["Payment recorded","wallet","green"],announcement:["School notice","notice","purple"],exam:["Exam reminder","calendar","cyan"]};
  const dayTitle=u=>stamp(u.due_at)===today?"Today":stamp(u.due_at)===stamp(Date.now()-86400000)?"Yesterday":date(u.due_at);
  function update(u,compact){
   const [title,glyph,color]=types[u.kind]||types.announcement;
   const time=new Date(u.due_at).toLocaleTimeString("en-GB",{hour:"2-digit",minute:"2-digit",timeZone:"Africa/Accra"});
   return `<button class="gw-update ${u.read_at?"":"gw-new"}" data-gw="open" data-arg="${updates.indexOf(u)}">
    ${tile(glyph,color)}<span><strong>${title}</strong><small>${esc(u.child)}</small><span>${esc(u.detail)}</span></span>
    <time>${compact?esc(dayTitle(u))+" · ":""}${esc(time)}${u.read_at?"":'<i aria-label="Unread"></i>'}</time></button>`;
  }
  function recent(){
   return !allowed("notifications")?"":card("",`<div class="gw-between"><h3>Recent updates</h3>${action("View all","go","notifications","link")}</div>
    <div class="gw-recent">${updates.slice(0,4).map(u=>update(u,true)).join("")||note("You’re all caught up. School updates will appear here.")}</div>`);
  }
  function dashboard(){
   const name=session.user.displayName||"Parent",hr=new Date().getUTCHours();
   const hello=`<section class="gw-hero"><div>${schoolArt}<span>${hr<12?"Good morning":hr<17?"Good afternoon":"Good evening"} · ${date(today)}</span>
    <h2>Welcome, ${esc(name)}</h2><p>${esc(k?"Here’s what’s happening with "+k.full_name+" today.":"Your family’s school updates in one place.")}</p>
    <div class="gw-hero-tools">${k?action("View report card","go","family_reports","white","report"):""}${k&&allowed("family_fees")?action("View fees","go","family_fees","glass","wallet"):""}</div></div>
    ${k?profile(k):""}</section>`;
   if(!k)return hello+noChild+recent();
   const latest=currentReport(k),due=balance(k);
   const stat=(key,title,value,glyph,tone,caption)=>allowed(key)?`<button class="gw-stat ${tone}" data-gw="go" data-arg="${key}">${tile(glyph,tone)}<span>${title}</span><b ${key==="notifications"?"data-unread":""}>${esc(value)}</b><small>${esc(caption)}</small></button>`:"";
   return hello+`<div class="gw-stats">
    ${stat("family_results","Average",pct(latest?.average),"chart","blue",latest?period(latest):"Published results")}
    ${stat("family_attendance","Attendance",a.rate,"calendar","green",k.term||"This term")}
    ${stat("family_fees","Fees balance",cash(due),"wallet","orange",due==null?"View fees":due>0?"Outstanding":"No balance due")}
    ${stat("notifications","Unread",data.unread,"bell","purple","Open inbox")}</div>
    <div class="gw-home">${recent()}${card("Quick actions",`<div class="gw-shortcuts">${quick(k,"family_reports","Report Card","report","blue")}${quick(k,"family_schedule","Timetable","calendar","purple")}${quick(k,"family_fees","Fees","wallet","green")}${quick(k,"family_attendance","Attendance","check","orange")}</div>`,"gw-actions")}</div>`;
  }
  function children(){
   if(!kids.length)return noChild;
   return `<div class="gw-grid">${kids.map(child=>card("",profile(child,true,false)+`<div class="gw-mini">
    ${[["calendar","Attendance",summary(child.attendance||[]).rate,"blue"],["chart","Average",pct(currentReport(child)?.average),"purple"],...(allowed("family_fees")?[["wallet","Fees",cash(balance(child)),"green"]]:[])].map(([g,t,v,c])=>`<div class="${c}">${tile(g,c)}<small>${t}</small><b>${esc(v)}</b></div>`).join("")}</div>
    <div class="gw-child-actions">${quick(child,"family_results","Results","report","blue")}${quick(child,"family_reports","Report Card","book","purple")}${quick(child,"family_attendance","Attendance","calendar","green")}${quick(child,"family_fees","Fees","wallet","orange")}</div>`)).join("")}</div>`+linkCard;
  }
  let selectedTerm=0,detail=null;
  const reportPage=id==="family_reports";
  function reportSummary(x){
   const rank=x.position||{},size=Number(rank.class_size);
   const place=rank.ready!==false&&Number(rank.position)<=size?window.EdusentiaCanonicalA4.ordinal(rank.position):"";
   const present=Number(x.attendance_present),total=Number(x.attendance_total);
   const counted=x.attendance_present!=null&&x.attendance_present!==""&&Number.isInteger(present)&&
    Number.isInteger(total)&&total>0&&present>=0&&present<=total;
   const cell=(glyph,tone,label,value,caption="")=>`<div>${tile(glyph,tone)}<div><span>${label}</span><strong>${esc(value)}</strong>${caption?`<small>${esc(caption)}</small>`:""}</div></div>`;
   return `<div class="gw-report-summary">
    ${cell("trophy","blue","Position",place||"Pending",place?"of "+size:"")}
    ${cell("calendar","green","Attendance",counted?Math.round(100*present/total)+"%":"—",counted?present+" / "+total+" days":"")}
    ${cell("smile","purple","Conduct",plain(x.conduct).trim()||"—")}
   </div>`;
  }
  async function results(){
   const r=rows[selectedTerm],host=by("#gw-results");detail=null;
   if(!host||!r)return;
   host.innerHTML=note("Loading results…");
   try{
    const d=await H.certified("finance_portal_report_detail",{target_report_id:r.id});
    if(!valid()||r!==rows[selectedTerm])return;
    if(d?.locked||d?.report?.status!=="published"||d.report.student_id!==k.id||d.report.id!==r.id)throw Error();
    detail=d;
    const mark=d.average??r.average;
    const subjects=d.subjects.filter(s=>s.total_score!=null&&s.total_score!==""&&s.has_score_entry!==false);
    const bars=subjects.map((s,i)=>{
     const [glyph,color]=subject(s.subject,i);
     return `<div class="gw-subject ${color}" data-edu-result="${esc(s.remark||'')}">${tile(glyph,color)}<div><strong>${esc(s.subject)}</strong><small>Grade <b>${esc(s.grade??"—")}</b> ${esc(s.remark)}</small></div><div><b>${pct(s.total_score)}</b><progress max="100" value="${Number(s.total_score)}" aria-label="${esc(s.subject)}"></progress></div></div>`;
    }).join("");
    const remarks=[["Class Teacher’s Remark",d.report.teacher_comment],["Principal’s Comment",d.report.head_comment||d.report.direct_principal_comment]].filter(x=>x[1]);
    const canSave=reportPage&&r.publication?.id&&!record(k).financial_hold?.block_report_pdf&&!d.hold?.block_report_pdf;
    const info=`<div class="gw-ring" style="--value:${Math.max(0,Math.min(100,Number(mark)||0))}%"><div><b>${pct(mark)}</b><small>Average</small></div></div>`;
    host.innerHTML=card("",`<div class="gw-report-top">${info}${profile({...k,class_name:d.report.class_name||k.class_name,school_year:r.academic_year_name,term:r.term_name,teacher:period(r)===[k.school_year,k.term].filter(Boolean).join(" · ")?k.teacher:""})}</div>${reportPage?reportSummary(d.report):""}`)+
     `<div class="gw-between"><h3>Subject performance</h3><small>${subjects.length} subjects</small></div><div class="gw-subjects">${bars||note("No subject marks to show.")}</div>`+
     (remarks.length?card("",remarks.map(([name,msg])=>`<div class="gw-remark"><strong>${name}</strong><p>${esc(msg)}</p></div>`).join("")):"")+
     (reportPage?(canSave?`<div class="gw-tools">${action("Download PDF","pdf","","primary","download")}${action("Share","share","","outline","share")}</div>`:note("Please contact the school about downloading this report.")):action("View report card","child",kids.indexOf(k)+"|family_reports|"+selectedTerm,"primary","report"));
    photos(host);
   }catch{if(valid()&&rows[selectedTerm]===r)host.innerHTML=note("We couldn’t load these results. Please try again.")+action("Retry","retry");}
  }
  function reports(){
   if(!academic.value)return childCard()+card("",note("We couldn’t load published results.")+action("Retry","go",id));
   if(!rows.length)return childCard()+card("",note(blocked(k)?"Please contact the school accounts office about access to results.":"There are no published reports for this child yet."));
   const requested=reportTargets.get(session);
   if(reportPage&&requested?.child===k.id)selectedTerm=Math.max(0,rows.findIndex(r=>r.id===requested.id));
   reportTargets.delete(session);
   return (rows.length>1?choose(rows.map(period),"term",selectedTerm):"")+'<div id="gw-results"></div>'+
    (!reportPage&&rows.length>1?card("Progress by term",rows.slice().reverse().map(r=>line(period(r),pct(r.average))).join("")):"");
  }
  async function reportFile(share){
   const r=rows[selectedTerm],publication=r?.publication;
   if(!detail||!publication?.id||detail.hold?.block_report_pdf||record(k).financial_hold?.block_report_pdf)throw Error();
   const current=()=>valid()&&r===rows[selectedTerm];
   const filename=window.EdusentiaParity.safeName(r.report_number||"Report-card")+".pdf";
   const save=!share&&window.EdusentiaNativeDownloads?.windowsPickerAvailable?window.EdusentiaNativeDownloads.prepareSave(filename,"application/pdf"):null;
   const fresh=await H.certified("list_my_children_reports",{});
   const child=fresh.children.find(x=>x.id===k.id);
   if(!current())return;
   if(child?.financial_hold?.block_grade_details||child?.financial_hold?.block_report_pdf||
      !child?.reports.some(x=>x.id===r.id&&x.status==="published"&&x.publication?.id===publication.id))throw Error();
   let pdf;
   if(publication.storage_path)pdf=await H.api().downloadReportPdf(r.id);
   else{
    const d=await H.certified("finance_portal_report_detail",{target_report_id:r.id});
    if(!current())return;
    if(d.locked||d.hold?.block_report_pdf||d.report?.student_id!==k.id||d.report.id!==r.id||d.report.status!=="published"||
       d.report.published_at!==detail.report.published_at)throw Error();
    const x=d.report,f=d.print;
    if(!f||f.student?.id!==k.id||f.publication?.id!==publication.id||!Array.isArray(f.subjects))throw Error();
    // Use the same school A4 renderer as staff. Its lookups resolve only from
    // the currently permitted publication, without invoking any staff RPC.
    const fields={get_report_grading_guide:f.guide,report_subject_positions:f.positions,
     report_position:x.position,report_promotion_canonical:f.promotion,get_report_headteacher_signature:f.principal};
    pdf=await window.EdusentiaCanonicalA4.generate({
     student:{...f.student,full_name:x.student,admission_no:x.admission_no,class_name:x.class_name,
      term_name:x.term_name,academic_year_name:x.academic_year_name},
     report:{...x,days_present:x.attendance_present,days_school_opened:x.attendance_total,
      approved_at:f.approved_at,promoted_to_class_id:f.promoted_to_class_id,attitude:f.attitude,interest:f.interest},
     subjects:f.subjects,publications:[f.publication]
    },{school:{
      institution_type:school.institution_type||f.school?.institution_type,
      public_school_code:school.settings?.display_school_code||school.public_school_code,
      name:schoolName||f.school?.name,code:school.code||f.school?.code,
      ...Object.fromEntries(["motto","address","phone","website","logo_url","logo_path"].map(key=>[
       key,[school[key],school.settings?.[key],f.school?.[key]].find(value=>String(value??"").trim())||""
      ]))
     },
     api:H.api(),certified:async(name,args)=>{
      if(args.target_report_id!==r.id||!Object.hasOwn(fields,name))throw Error();
      return fields[name];
     }});
   }
   if(!current())return;
   if(pdf.type!=="application/pdf"||!pdf.size)throw Error();
   if(!share)return download(filename,pdf,save);
   const file=new File([pdf],filename,{type:"application/pdf"});
   popup("Share report card",note("Share this private report only with someone you trust.")+
    (navigator.canShare?.({files:[file]})?action("Share PDF","send","","primary","share"):note("Save the PDF and share it from your device’s files."))+
    action("Save PDF","save","","outline","download"),async cmd=>{
     if(!current())return;
     if(cmd==="send")await navigator.share({files:[file],title:"Report card"});
     else if(cmd==="save")await download(filename,pdf);
    });
  }
  function feePage(){
   if(!st)return childCard()+card("",note(fees.status==="rejected"?"We couldn’t load the statement. Please try again.":"The school hasn’t shared a fee statement yet.")+(fees.status==="rejected"?action("Retry","go",id):""));
   const due=balance(k),payments=st.payments||[],accounts=st.accounts||[];
   const paid=payments.filter(p=>!p.reversed).reduce((total,p)=>total+Number(p.amount),0);
   return `<section class="gw-hero gw-balance"><div><span>Balance due</span><h2>${cash(due)}</h2><p>${due===null?"No balance posted":due>0?"Outstanding school fees":"You’re all paid up"}</p></div>${icon("shield")}</section>`+
    childCard()+`<div class="gw-grid">${card("Total paid",`<b class="gw-amount">${cash(paid)}</b><small>All recorded payments</small>`+accounts.map(a=>line(period(a),termBalance(a))).join("")+
      action(due>0?"Pay Now":"Online payment history","momo","","momo","wallet"))}
     ${card("Payment history",payments.map((p,i)=>`<div class="gw-payment">${tile(p.reversed?"cross":"check",p.reversed?"pink":"green")}<div><strong>${esc(p.receipt_no||"School fees")}</strong><small>${esc([date(p.transaction_date),p.method].filter(Boolean).join(" · "))}</small></div><div><b>${cash(p.amount)}</b>${p.refunded?"<small>Refunded "+cash(p.refunded)+"</small>":""}${p.reversed?"<small>Reversed</small>":p.receipt_no?action("Receipt","receipt",i,"link"):"<small>Paid</small>"}</div></div>`).join("")||note("No payments yet. Your payment history will appear here."))}</div>`;
  }
  let expanded=false,month=today.slice(0,7);
  const marks=k?.attendance||[];
  if(marks.length&&!marks.some(m=>m.date.startsWith(month)))month=marks[0].date.slice(0,7);
  const markText=s=>({present:"Present",late:"Late",absent:"Absent",excused:"Excused"})[s]||"Unmarked";
  function calendar(){
   const start=new Date(month+"-01T00:00:00Z"),days=new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth()+1,0)).getUTCDate();
   const map=new Map(marks.map(m=>[m.date,m.status]));
   const name=start.toLocaleDateString("en-GB",{month:"long",year:"numeric",timeZone:"UTC"});
   return `<div class="gw-between"><h3>${esc(name)}</h3><div>${[-1,1].map(i=>`<button class="gw-btn soft" data-gw="month" data-arg="${i}" aria-label="${i<0?"Previous":"Next"} month">${icon(i<0?"left":"right")}</button>`).join("")}</div></div>
    <div class="gw-month">${["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].map(n=>"<b>"+n+"</b>").join("")}${'<span></span>'.repeat((start.getUTCDay()+6)%7)}
    ${Array.from({length:days},(_,i)=>{
     const key=month+"-"+String(i+1).padStart(2,"0"),status=map.get(key);
     return `<button type="button" data-gw="day" data-arg="${key}" data-mark="${esc(status||"")}" aria-label="${date(key)} · ${map.has(key)?markText(status):"No register"}">${i+1}</button>`;
    }).join("")}</div><div class="gw-legend">${["present","absent","late","excused"].map(t=>`<small data-mark="${t}">${markText(t)}</small>`).join("")}</div><p role="status" id="gw-day"></p>`;
  }
  function exceptions(){
   const records=expanded?marks:marks.filter(m=>["absent","late","excused"].includes(m.status));
   return `<div class="gw-between"><h3>${expanded?"All days":"Exceptions"}</h3>${action(expanded?"Exceptions only":"View all days","days","","link")}</div>`+
    (records.map(r=>line(date(r.date),markText(r.status),r.status)).join("")||note(marks.length?"No absences or late arrivals recorded.":"No attendance recorded this term."))+
    (a.unknown?note("Unmarked days are excluded from attendance."):"");
  }
  function attendance(){
   return `<div class="gw-mini gw-counts">${[["check","Attendance",a.rate,"green"],["calendar","Present",a.present,"blue"],["cross","Absent",a.absent,"pink"],["clock","Late",a.late,"orange"]].map(([g,t,v,c])=>`<div class="${c}">${tile(g,c)}<b>${v}</b><small>${t}</small></div>`).join("")}</div>`+childCard()+
    `<div class="gw-grid">${card("",calendar(),"gw-cal")}${card("",exceptions(),"gw-exceptions")}</div>`+
    (marks.length?action("Download attendance report","attendance","","outline","download"):"");
  }
  const days=["Monday","Tuesday","Wednesday","Thursday","Friday"];
  let weekday=dayNo>0&&dayNo<6?dayNo-1:0;
  function schedule(){
   const periods=(k.timetable||[]).filter(p=>plain(p.day).toLowerCase()===days[weekday].toLowerCase()||Number(p.day)===weekday+1).sort((a,b)=>a.start.localeCompare(b.start));
   return `<div class="gw-tabs">${days.map((name,i)=>`<button type="button" data-gw="weekday" data-arg="${i}" aria-pressed="${weekday===i}">${name.slice(0,3)}${dayNo===i+1?'<small class="gw-today">Today</small>':""}</button>`).join("")}</div>
    <h3>${days[weekday]}</h3>${periods.map((p,i)=>{
     const [glyph,color]=subject(p.subject,i);
     return `<article class="gw-period ${color}">${tile(glyph,color)}<span><strong>${esc(p.subject)}</strong><small>${icon("clock")} ${esc(p.start.slice(0,5))} – ${esc(p.end.slice(0,5))}</small></span><span>${esc(p.teacher||"")}</span></article>`;
    }).join("")||note("No lessons scheduled for "+days[weekday]+".")}`;
  }
  const phone=window.EdusentiaSmartPushUI?.familyPhone;
  let device;
  function notifications(){
   let last="";
   const groups=updates.map(u=>{
    const title=dayTitle(u),header=title===last?"":`<h3>${esc(title)}</h3>`;
    last=title;return header+update(u,false);
   }).join("");
   const tabs=`<div class="gw-tabs"><button data-gw="tab" data-arg="inbox" aria-pressed="true">Inbox</button><button data-gw="tab" data-arg="prefs" aria-pressed="false">Preferences</button></div>`;
   return tabs+`<div id="gw-inbox">${data.unread?action("Mark all read","all","","link"):""}${groups||card("",note("You’re all caught up. New school updates will appear here."))}</div><div id="gw-settings" hidden></div>`;
  }
  async function preferences(){
   const host=by("#gw-settings");
   if(host.childElementCount)return;
   if(!inbox.value){host.innerHTML=note("We couldn’t load your preferences.")+action("Try again","go",id);return;}
   if(!inbox.value.eligible){host.innerHTML=note("Ask the school to verify your family connection to receive alerts.");return;}
   host.innerHTML=note("Loading preferences…");
   const prefs=inbox.value.settings;
   const choices={report:"Report cards",attendance:"Attendance",announcement:"School notices",exam:"Exam reminders",invoice:"Invoices",payment:"Payments"};
   device=await phone?.read(valid).catch(()=>null);
   if(!valid())return;
   const toggle=(name,title,on,value="",disabled=false)=>`<label class="gw-toggle">${title}<input role="switch" type="checkbox" name="${name}" value="${value}" ${on?"checked":""} ${disabled?"disabled":""}><span></span></label>`;
   const categories=Object.entries(choices).filter(([key])=>!["invoice","payment"].includes(key)||allowed("family_fees")).map(([key,title])=>toggle("category",title,(prefs?.categories??Object.keys(choices)).includes(key),key)).join("");
   const active=device?.registeredDeviceCount>0;
   const info=!phone?"Manage phone alerts and quiet hours in the Edusentia Android app.":!device?.enabled?"Phone alerts are currently unavailable.":active&&!device.deliveryEnabled?"Delivery is paused for this school.":"Choose whether to receive alerts on this phone.";
   host.innerHTML=`<form id="gw-prefs"><div class="gw-grid">${card("Updates I want",categories)}${card("Delivery",toggle("email","Email alerts",prefs?.email_enabled)+toggle("phone","Phone Alerts",active,"",!device?.enabled)+note(info)+
    `<fieldset id="gw-quiet" ${active&&device?.enabled?"":"disabled"}><legend>Quiet Hours · Ghana time</legend><label>From<input required name="start" type="time" value="${esc(device?.quietStart||"20:00")}"></label><label>Until<input required name="end" type="time" value="${esc(device?.quietEnd||"06:00")}"></label></fieldset>`)}</div><button class="gw-btn primary" type="submit">Save preferences</button></form>`;
   by('[name="phone"]').onchange=e=>by("#gw-quiet").disabled=!e.target.checked;
  }
  let body;
  if(id==="dashboard")body=dashboard();
  else if(id==="children")body=children();
  else if(id==="notifications")body=notifications();
  else if(!k)body=noChild;
  else if(id==="family_fees")body=feePage();
  else if(id==="family_attendance")body=attendance();
  else if(id==="family_schedule")body=childCard()+card("",schedule(),"gw-week");
  else body=reports();
  show(body);
  const root=by(".gw");

  const go=key=>{if(valid()&&allowed(key))return H.navigate(key);};
  function photos(root){
  for(const span of root.querySelectorAll("[data-pic]")){
   const k=kids[span.dataset.pic];
   if(k.photo_url)H.api().downloadStudentPhoto(k.id,k.photo_url).then(blob=>{
    if(!valid()||!/^image\/(jpeg|png|webp|avif)$/.test(blob.type))return;
    const img=new Image(),url=URL.createObjectURL(blob);img.onload=img.onerror=()=>URL.revokeObjectURL(url);img.alt="";img.src=url;span.replaceChildren(img);
   }).catch(()=>{});
  }
  }
  function popup(title,html,handler){
   const d=document.createElement("dialog");d.className="gw-dialog";d.setAttribute("aria-label",title);
   d.innerHTML=`<div class="gw-between"><h3>${esc(title)}</h3>${action("Close","close","","soft","close")}</div>${html}<p role="status"></p>`;
   root.append(d);d.onclose=()=>d.remove();d.showModal();
   d.onclick=async e=>{
    e.stopPropagation();
    const b=e.target.closest("[data-gw]");
    if(!valid()||!b||b.disabled)return;
    if(b.dataset.gw==="close"){d.close();return;}
    b.disabled=true;
    try{await handler?.(b.dataset.gw,b.dataset.arg,d);}
    catch(err){if(err.name!=="AbortError")d.querySelector('[role="status"]').textContent="Please try again.";}
    finally{b.disabled=false;}
   };
   return d;
  }
  async function openCheckout(){
   if(id!=="family_fees"||!valid()||!allowed(id)||root.querySelector(".gw-checkout"))return;
   const d=popup("School fee payment",'<div class="gw-checkout-body"></div>');
   d.classList.add("gw-checkout");
   const host=d.querySelector(".gw-checkout-body"),status=d.querySelector('[role="status"]');
   status.textContent="Checking available payment options…";
   const children=fees.value?.children||[];
   const ordered=[...children.filter(c=>c.id===k.id),...children.filter(c=>c.id!==k.id)];
   try{
    await window.mountSchoolFees?.(host,ordered);
    if(!valid()||!d.open)return;
    if(!host.querySelector(".school-momo"))throw Error();
    status.remove();
   }catch{
    host.replaceChildren();
    status.textContent="Online payments are unavailable. Please check with the school accounts office.";
   }
  }
  function requestInstructions(){
   const email=plain(data.contact?.email||st?.school?.email||school.email).trim();
   const tel=plain(data.contact?.phone||st?.school?.phone||school.phone).replace(/[\s()-]/g,"");
   const title="Link another child";
   const message="Please help me verify and link another child to my parent account.";
   const contact=(/^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email)?
    `<a class="gw-btn primary" href="mailto:${esc(email)}?subject=${encodeURIComponent(title)}&amp;body=${encodeURIComponent(message)}">Email the school</a>`:"")+
    (/^\+?\d{7,15}$/.test(tel)?`<a class="gw-btn outline" href="tel:${tel}">Call ${tel}</a>`:"");
   popup(title,note(message)+note("The school will verify your relationship before adding a child.")+
    (contact||note("Please take this request to your school office.")));
  }
  async function download(filename,blob,prepared){
   if(!valid())return;
   const result=await window.EdusentiaParity.downloadBlob(filename,blob,prepared);
   if(result?.saved===false&&!result.cancelled)throw Error();
  }
  async function attendanceFile(){
   // Get the same term again in case a link or enrollment changed since opening the page.
   const filename=window.EdusentiaParity.safeName(k.full_name+"_"+k.class_name+"_Attendance")+".pdf";
   const save=window.EdusentiaNativeDownloads?.windowsPickerAvailable?window.EdusentiaNativeDownloads.prepareSave(filename,"application/pdf"):null;
   const fresh=await call("workspace");
   if(!valid())return;
   const child=fresh.children.find(c=>c.id===k.id&&c.enrollment_id===k.enrollment_id&&c.term_id===k.term_id);
   if(!child?.enrollment_id||!child.term_id||!child.reports_allowed||!child.calendar?.length)throw Error();
   const {start_date:start,end_date:end,calendar,enrollment_id,today}=child;
   const monday=day=>{
    const d=new Date(day+"T00:00:00Z");
    return stamp(d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7));
   };
   const offset=(day,n)=>stamp(Date.parse(day+"T00:00:00Z")+n*86400000);
   const weeks=[],through=monday(end<today?end:today);
   for(let day=monday(start);day<=through;day=offset(day,7)){
    if(weeks.length>=54)throw Error();
    const last=offset(day,6);
    weeks.push({week_number:weeks.length+1,week_start:day,start_date:day<start?start:day,end_date:last>end?end:last});
   }
   const recorded=new Set(calendar.filter(d=>d.day_status==="recorded").map(d=>d.date));
   const pdf=await window.EdusentiaAttendancePdf.studentRegister({
    school:{...fresh.school,name:fresh.school?.name||schoolName},academic_year:child.school_year,term:child.term,
    class_name:child.class_name,main_teacher:child.teacher,term_start:start,term_end:end,weeks,calendar,
    students:[{enrollment_id,name:child.full_name,admission_no:child.admission_no,gender:child.gender}],
    marks:child.attendance.filter(m=>m.status&&recorded.has(m.date)).map(m=>({enrollment_id,date:m.date,status:m.status}))
   });
   await download(filename,pdf,save);
  }
  async function saveCopy(filename,payment){
   const save=window.EdusentiaNativeDownloads?.windowsPickerAvailable?window.EdusentiaNativeDownloads.prepareSave(filename,"application/pdf"):null;

   const latest=await H.certified("finance_my_children_fees",{});
   const child=latest?.children?.find(x=>x.id===k.id);
   const current=child?.statement?.payments?.find(x=>x.id===payment.id);
   if(!valid()||!payment.id||!current||current.reversed!==false||current.receipt_no!==payment.receipt_no||
      current.refunded!==payment.refunded||current.gross_amount!==payment.gross_amount||current.amount!==payment.amount||current.method!==payment.method||current.transaction_date!==payment.transaction_date){
     if(valid())feedback("Receipt unavailable. Refresh your fee statement.");
     return;
   }
   const pdf=await window.EdusentiaProfessionalFinanceReceipts.receiptPdf(child.statement.school,{
     ...current,student:child.full_name,class_name:child.class_name||k.class_name,
     transaction_amount:current.refunded?current.gross_amount:current.amount
   });
   if(valid())await download(filename,pdf,save);
  }
  function receipt(i){
   const p=st.payments[i];if(!p.receipt_no||p.reversed)return;
   const lines=[["Receipt number",p.receipt_no],...(p.refunded?[["Original payment",cash(p.gross_amount)],["Refunded",cash(p.refunded)],["Net paid",cash(p.amount)]]:[["Paid",cash(p.amount)]]),["Payment date",date(p.transaction_date)],["Method",p.method||"—"]];
   popup("Payment receipt",line("School",schoolName)+line("Student",k.full_name)+lines.map(x=>line(...x)).join("")+action("Download receipt","save","","primary","download"),
    ()=>saveCopy("Receipt.pdf",p));
  }
  async function mark(u){
   const fresh=await call("read",{id:u?.id||"all"});
   if(!valid())return;
   for(const b of root.querySelectorAll(".gw-new")){
    const item=updates[b.dataset.arg];
    if(!u||u===item){
     item.read_at=true;b.classList.remove("gw-new");b.querySelector("i")?.remove();
    }
   }
   data.unread=fresh.unread??(u?Math.max(0,data.unread-1):0);
   badge(data.unread);
   if(!data.unread)by('[data-gw="all"]')?.remove();
  }
  function selectChild(arg){
   const [i,key,index]=arg.split("|");
   if(!kids[i]||!allowed(key))return;
   selections.set(session,kids[i].id);
   if(index!=null&&rows[index])reportTargets.set(session,{child:kids[i].id,id:rows[index].id});
   return go(key);
  }
  badge(data.unread);photos(root);
  if(by("#gw-term"))by("#gw-term").onchange=e=>{selectedTerm=+e.target.value;void results();};
  root.onclick=async e=>{
   const b=e.target.closest("[data-gw]");if(!valid()||!b||b.disabled)return;
   const {gw,arg}=b.dataset;b.disabled=true;feedback("");
   try{
    if(gw==="go")await go(arg);
    if(gw==="child")await selectChild(arg);
    if(gw==="switch")popup("Switch child",kids.map((child,i)=>action([child.full_name,child.class_name,child.admission_no].filter(Boolean).join(" · "),"choose",i+"|"+id,child===k?"primary":"outline")).join(""),(_,val,d)=>{d.close();return selectChild(val);});
    if(gw==="retry")await results();
    if(gw==="pdf"||gw==="share")await reportFile(gw==="share");
    if(gw==="link")requestInstructions();
    if(gw==="momo")void openCheckout();
    if(gw==="receipt")receipt(arg);
    if(gw==="attendance")await attendanceFile();
    if(gw==="day"){
     const m=marks.find(r=>r.date===arg);by("#gw-day").textContent=date(arg)+" · "+(m?markText(m.status):"No register for this date");
    }
    if(gw==="month"){
     const d=new Date(month+"-01T00:00:00Z");d.setUTCMonth(d.getUTCMonth()+Number(arg));month=stamp(d).slice(0,7);by(".gw-cal").innerHTML=calendar();
    }
    if(gw==="days"){expanded=!expanded;by(".gw-exceptions").innerHTML=exceptions();}
    if(gw==="weekday"){weekday=Number(arg);by(".gw-week").innerHTML=schedule();by('[data-gw="weekday"][aria-pressed="true"]').focus({preventScroll:true});}
    if(gw==="tab"){
     for(const tab of root.querySelectorAll('[data-gw="tab"]'))tab.setAttribute("aria-pressed",String(tab===b));
     by("#gw-inbox").hidden=arg!=="inbox";by("#gw-settings").hidden=arg!=="prefs";
     if(arg==="prefs")await preferences();
    }
    if(gw==="all")await mark();
    if(gw==="open"){
     const u=updates[arg],d=popup((types[u.kind]||types.announcement)[0],note([u.child,date(u.due_at)].filter(Boolean).join(" · "))+`<p>${esc(u.detail)}</p>`);
     if(!u.read_at)try{await mark(u);}catch{d.querySelector('[role="status"]').textContent="We couldn’t mark this as read. Open it again to retry.";}
    }
   }catch(err){if(err.name!=="AbortError")feedback("We couldn’t complete that action. Please try again or contact the school.");}
   finally{b.disabled=false;}
  };
  root.onsubmit=async e=>{
   e.preventDefault();const form=e.target,btn=form.querySelector("button");if(!valid()||btn.disabled)return;
   const fd=new FormData(form);btn.disabled=true;
   try{
    if(form.id==="gw-prefs"){
     if(fd.has("phone")&&fd.get("start")===fd.get("end")){feedback("Choose different start and end times for quiet hours.");return;}
     await call("settings",{categories:fd.getAll("category"),email:fd.has("email")});
     if(!valid())return;
     if(device?.enabled){
      try{
       await phone.save(device,fd.has("phone"),fd.get("start"),fd.get("end"),valid);
       device.registeredDeviceCount=fd.has("phone")?1:0;
      }catch{feedback("Your update choices were saved. Check phone permissions and try saving Phone Alerts again.");return;}
     }
     feedback("Preferences saved.");
    }
   }catch{feedback("Preferences were not saved. Please retry.");}
   finally{btn.disabled=false;}
  };
  if(by("#gw-results"))await results();
 }
 // School inbox uses the same presentation as Family. Only the school shell
 // reads or mutates its recipient-scoped messages.
 function schoolInbox(host,rows,unread,total,valid){
  const H=shell(),role=H.role(),school=H.state.boot?.tenant;
  const teacher=["class_teacher","subject_teacher"].includes(role);
  const uid=H.state.session?.user?.id,tenant=school?.id||school?.code;
  const key=uid&&tenant?"eds:inbox:v1:"+JSON.stringify([tenant,uid,role]):null;
  const staff=["system_admin","principal","accountant"].includes(role);
  const phone=(teacher||staff)?window.EdusentiaSmartPushUI?.familyPhone:null;
  const kinds={
   report:["Report cards","report","blue"],attendance:["Attendance","check","green"],
   announcement:["School notices","notice","purple"],exam:["Exams and SBA","calendar","cyan"],
   invoice:["Invoices","wallet","orange"],payment:["Payments","wallet","green"],
   other:["Other updates","bell","blue"]
  };
  function category(item){
   const value=[item.entity_type,item.kind,item.type,item.title].join(" ").toLowerCase();
   if(/attendance|absen/.test(value))return "attendance";
   if(/invoice|fee due|fee balance/.test(value))return "invoice";
   if(/payment|receipt|fee paid/.test(value))return "payment";
   if(/exam|sba|assessment/.test(value))return "exam";
   if(/report/.test(value))return "report";
   if(/notice|announcement|broadcast/.test(value))return "announcement";
   return "other";
  }
  let choices=Object.keys(kinds),onlyUnread=false,showAll=false;
  try{
   const saved=key&&JSON.parse(localStorage.getItem(key));
   if(Array.isArray(saved))choices=Object.keys(kinds).filter(k=>saved.includes(k));
  }catch{}
  const grouped=new Map();
  for(const item of [...rows].sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at))){
   const when=Date.parse(item.created_at);
   const day=Number.isFinite(when)?stamp(when):"";
   if(!grouped.has(day))grouped.set(day,[]);
   grouped.get(day).push(item);
  }
  function message(item){
   const id=esc(item.id),fresh=!item.read_at,kind=category(item);
   const [label,glyph,tone]=kinds[kind];
   const timestamp=new Date(item.created_at);
   const clock=Number.isFinite(timestamp.valueOf())?timestamp.toLocaleTimeString("en-GB",{hour:"2-digit",minute:"2-digit",timeZone:"Africa/Accra"}):"";
   const report=item.entity_type==="report"&&item.entity_id&&H.orderedNavItems().some(i=>i.id==="reports");
   return `<article class="gw-update ${fresh?"gw-new":""}" data-notification-id="${id}" data-kind="${kind}">
     ${tile(glyph,tone)}<span><strong>${esc(item.title||label)}</strong><span>${esc(item.body)}</span></span>
     <time>${clock}${fresh?'<i aria-label="Unread"></i>':""}</time>
     <div class="notice-actions">
      ${report?`<button class="gw-btn link" data-notification-report="${esc(item.entity_id)}">Open</button>`:""}
      ${fresh?`<button class="gw-btn link" data-notification-read="${id}">Mark read</button>`:""}
      <button class="gw-btn link" data-notification-delete="${id}">Delete</button>
     </div></article>`;
  }
  const groups=[...grouped].map(([day,items])=>{
   const title=!day?"Updates":day===stamp(Date.now())?"Today":day===stamp(Date.now()-86400000)?"Yesterday":date(day);
   return `<section class="notice-group"><h3>${esc(title)}</h3>${items.map(message).join("")}</section>`;
  }).join("");
  host.innerHTML=`<div class="gw school-inbox">
   <div class="gw-tabs"><button aria-pressed="true">Inbox</button><button aria-pressed="false">Preferences</button></div>
   <div id="gw-inbox">
    <div class="notice-tools"><button id="onlyUnread" class="gw-btn link" aria-pressed="false">Unread (${unread})</button>
    <button id="showEvery" class="gw-btn link" hidden>Show all categories</button>
    ${unread?'<button id="markAllRead" class="gw-btn link">Mark all read</button>':""}</div>
    ${groups}<p class="gw-card" id="noticeEmpty" hidden></p>
    ${total>rows.length?'<button class="gw-btn outline" id="moreNotices">Load more</button>':""}
   </div>
   <div id="gw-settings" hidden><div class="notice-options"></div>
    ${total?'<button class="gw-btn link" id="clearNotifications">Clear notifications</button>':""}
   </div>
  </div>`;
  const root=host.firstElementChild,by=q=>root.querySelector(q);
  const tabs=root.querySelectorAll(".gw-tabs button");
  const cards=[...root.querySelectorAll("[data-notification-id]")];
  function filter(){
   for(const c of cards)c.hidden=(onlyUnread&&!c.classList.contains("gw-new"))||(!showAll&&!choices.includes(c.dataset.kind));
   for(const group of root.querySelectorAll(".notice-group"))group.hidden=!group.querySelector("article:not([hidden])");
   by("#showEvery").hidden=showAll||choices.length===Object.keys(kinds).length;
   by("#onlyUnread").setAttribute("aria-pressed",String(onlyUnread));
   by("#noticeEmpty").hidden=cards.some(c=>!c.hidden);
   by("#noticeEmpty").textContent=cards.length?"No updates match this filter.":"You’re all caught up. New school updates will appear here.";
  }
  by("#onlyUnread").onclick=()=>{onlyUnread=!onlyUnread;filter();};
  by("#showEvery").onclick=()=>{showAll=true;filter();};
  filter();
  tabs.forEach((button,index)=>button.onclick=()=>{
   tabs.forEach(b=>b.setAttribute("aria-pressed",String(b===button)));
   by("#gw-inbox").hidden=!!index;
   by("#gw-settings").hidden=!index;
   if(index&&!by(".notice-options").childElementCount)void preferences();
  });
  async function preferences(){
   const options=by(".notice-options");
   options.innerHTML=note("Loading preferences…");
   let device=await phone?.read(valid).catch(()=>null);
   if(!valid()||!root.isConnected)return;
   const active=device?.registeredDeviceCount>0;
   const toggle=(name,title,on,value="",disabled=false)=>`<label class="gw-toggle">${title}<input role="switch" type="checkbox" name="${name}" value="${value}" ${on?"checked":""} ${disabled?"disabled":""}><span></span></label>`;
   const categories=Object.entries(kinds).map(([k,[name]])=>toggle("category",name,choices.includes(k),k)).join("");
   const info=!teacher&&!staff?"Phone alerts are unavailable for this role.":!phone?"Manage phone alerts and quiet hours in the Edusentia Android app.":!device?.enabled?"Phone alerts are unavailable for this school or device.":!device.deliveryEnabled?"Background delivery is paused for this school.":staff?"Verify MFA, allow Android notifications and save to receive your selected updates.":"Choose reminders for this device.";
   const reminders=teacher&&device?.enabled?
    (role==="class_teacher"?toggle("attendance","Attendance reminders",device.attendanceEnabled!==false):"")+
     toggle("sba","SBA reminders",device.sbaEnabled!==false):"";
   const settings=toggle("phone","Phone Alerts",active,"",!device?.enabled||(!active&&!device.deliveryEnabled))+note(info)+reminders+
    `<fieldset ${active&&device?.enabled?"":"disabled"}><legend>Quiet Hours · Ghana time</legend>
     <label>From<input type="time" required name="start" value="${esc(device?.quietStart||"20:00")}"></label>
     <label>Until<input type="time" required name="end" value="${esc(device?.quietEnd||"06:00")}"></label>
    </fieldset>`;
   options.innerHTML=`<form><div class="gw-grid">
    ${card("Updates I want",note(staff&&device?.enabled?"Applies to this inbox and Phone Alerts on this device. All messages are retained.":"Filters this account’s inbox on this browser. All messages are retained.")+categories)}
    ${card("Delivery",note("Email delivery cannot be configured for this role here.")+settings)}
    </div><button class="gw-btn primary" type="submit">Save preferences</button>
    <div class="gw-feedback" role="status"></div></form>`;
   const form=by("form"),submit=form.querySelector('[type="submit"]'),status=form.querySelector('[role="status"]');
   form.elements.phone.onchange=()=>form.querySelector("fieldset").disabled=!form.elements.phone.checked;
   form.onsubmit=async event=>{
    event.preventDefault();
    if(!valid()||submit.disabled)return;
    const fd=new FormData(form),next=fd.getAll("category"),on=fd.has("phone");
    if(on&&staff&&!next.length){status.textContent="Choose an update or turn off Phone Alerts.";return;}
    if(on&&fd.get("start")===fd.get("end")){status.textContent="Choose different start and end times.";return;}
    submit.disabled=true;
    try{
     if(!key)throw Error("Missing identity");
     localStorage.setItem(key,JSON.stringify(next));
     choices=next;showAll=false;filter();
     status.textContent=device?.enabled?"Saving phone preferences…":"Inbox preferences saved on this browser.";
     if(device?.enabled){
      try{
       await phone.save(device,on,fd.get("start"),fd.get("end"),valid,{
        attendance:role==="class_teacher"&&fd.has("attendance"),sba:fd.has("sba"),...(staff?{categories:next}:{})
       });
       if(!valid())return;
       const confirmed=await phone.read(valid);
       if(!valid())return;
       if(!confirmed?.enabled||(confirmed.registeredDeviceCount>0)!==on||(on&&!confirmed.deliveryEnabled))throw Error("Unconfirmed");
       device=confirmed;
       if(!on)form.querySelector("fieldset").disabled=true;
       status.textContent="Inbox and phone preferences saved.";
      }catch(error){
       if(!valid())return;
       const current=await phone.read(valid).catch(()=>null);
       if(!valid())return;
       if(current?.enabled)device=current;
       form.elements.phone.checked=device.registeredDeviceCount>0;
       form.elements.phone.onchange();
       const reason=error?.code==="mfa_required"?"Verify MFA and save Phone Alerts again.":
        error?.code==="android_denied"?"Allow notifications in Android settings and try again.":
        error?.code==="android_unavailable"?"Android could not register this device. Check Google Play services and retry.":
        error?.status===401?"Sign in again to save Phone Alerts.":
        error?.status===403?"The school server denied this change. Contact your administrator.":
        "Phone settings could not be confirmed. Reopen preferences and retry.";
       status.textContent="Inbox preferences saved. "+reason;
      }
     }
    }catch{status.textContent="Preferences were not saved. Check browser storage and sign-in.";}
    finally{submit.disabled=false;}
   };
  }
 }
 window.EdusentiaSchoolInbox=schoolInbox;
// Student pages deliberately share the family components, never its child selector or payment actions.
 const isSHS=()=>shell().state.boot?.tenant?.institution_type==="senior_high";
 const sections=[
  ["dashboard","Dashboard","▦"],["learner_profile","My Academic Profile","◎"],
  ["learner_results","My Results","▥"],["learner_reports","Report Cards","▤"],
  ["learner_progress","Academic Progress","↗"],["learner_attendance","My Attendance","✓"],
  ["learner_schedule","My Timetable","◷"],["learner_calendar","School Calendar","▣"],
  ["learner_resource","Learning Resources","▧"],["learner_assignment","Assignments","✎"],
  ["learner_readiness","WASSCE Readiness","◇"],["learner_statement","Financial Statements","₵"],
  ["notifications","Notifications",icon("bell")],["my_account","My Account","◎"]
 ];
 function learnerMenu(){
  const H=shell(),school=H.state.boot?.tenant;
  if(H.role()!=="student"||!isSHS())return [];
  return sections.filter(([id])=>id!=="learner_statement"||school.verified_ownership==="private")
   .map(([id,label,icon])=>({id,label,icon,subtitle:school.name,render:()=>learnerPage(id)}));
 }
 async function portal(op,args={},directory=false){
  if(!isSHS())throw Error("Senior High access required.");
  if(window.demoSchool&&window.demoProfile)return window.demoSchool.studentPortal(op,args);
  const path=directory?"/api/compat/functions/directory-user-management":"/api/shs/student";
  const res=await fetch(String(window.EDS_MASTER_CONFIG.apiBaseUrl).replace(/\/+$/,"")+path,{
   method:"POST",credentials:"include",cache:"no-store",headers:{"Content-Type":"application/json"},
   body:JSON.stringify(directory?{action:"create",payload:args}:{op,...args})});
  if(!res.ok)throw Error("Unable to complete this request. Check your access and try again.");
  return res.json();
 }
 const showList=(a,fn,msg)=>a?.length?a.map(fn).join(""):note(msg);
 const go=(id,text)=>`<button type="button" class="gw-btn primary" data-learn="${id}">${esc(text)}</button>`;
 const grid=(content,cls="")=>`<div class="lr-grid ${cls}">${content}</div>`;
 const item=(label,value,glyph,tone,field="")=>`<div class="lr-item ${tone}" data-edu-field="${esc(field)}">${tile(glyph,tone)}<div><small>${esc(label)}</small><strong>${esc(value)}</strong></div></div>`;
 const palette={assignment:["report","orange"],resource:["book","purple"],event:["calendar","blue"],feedback:["mail","green"],notice:["bell","cyan"]};
 const post=p=>{
  const [glyph,tone]=Object.hasOwn(palette,p.kind)?palette[p.kind]:palette.notice;
  const when=p.due||p.created||p.created_at;
  return `<article class="lr-post ${tone}">${tile(glyph,tone)}<div><small>${esc([p.subject,p.kind||"Notice",when?(p.kind==="assignment"?"Due ":"")+date(when):""].filter(Boolean).join(" · "))}</small><h4>${esc(p.title)}</h4><p>${esc(p.body)}</p></div></article>`;
 };
 const bar=(name,n,grade="",i=0,remark="")=>{
  const [glyph,tone]=subject(name,i);
  return `<div class="lr-mark ${tone}" data-edu-result="${esc(remark||'')}">${tile(glyph,tone)}<div><strong>${esc(name)}</strong><progress max="100" value="${Math.max(0,Math.min(100,Number(n)||0))}" aria-label="${esc(name)}"></progress></div><b>${esc(pct(n))}${grade?`<em>${esc(grade)}</em>`:""}</b></div>`;
 };
 function learnerScores(detail,student,row){
  if(detail.locked||detail.report?.status!=="published"||detail.report.student_id!==student.id||detail.report.id!==row.id)throw Error();
  return (detail.subjects||[]).filter(x=>x.total_score!=null&&x.has_score_entry!==false);
 }
 function guidance(scores,subjects){
  const credit=x=>/^(A1|B2|B3|C[456])$/.test(x.grade);
  const credited=scores.filter(credit);
  const eligible=pattern=>credited.some(x=>pattern.test(x.subject.trim()));
  const core=eligible(/^English( Language)?$/i)&&eligible(/^(Core Mathematics|Mathematics( [(]?Core[)]?)?)$/i)&&eligible(/^(Integrated Science|Social Studies)$/i);
  const electives=new Set(credited.filter(x=>String(x.subject_category||subjects.find(y=>y.name===x.subject)?.kind).toLowerCase()==="elective").map(x=>x.subject));
  return grid(item("Subjects at credit level",credited.length+" of "+scores.length,"trophy","green")+
   item("University admission guidance · Ghana",core&&electives.size>=3?"Common credit pattern met in this report":"Check core and elective credits","cap","purple"))+
   note("Look for A1–C6 in English, Core Mathematics, Integrated Science or Social Studies and three relevant electives. Check the university’s programme requirements and aggregate cutoffs. School grades are guidance only, not an admission decision or official WASSCE results.")+
   grid(scores.map(x=>item(x.subject,(x.grade||"—")+" · "+(credit(x)?"Credit level":"Review with your teacher"),credit(x)?"check":"book",credit(x)?"green":"orange")).join(""));
 }
 async function learnerPage(id){
  const H=shell(),session=H.state.session,school=H.state.boot.tenant;
  if(H.role()!=="student"||!isSHS())return;
  if(id==="my_account")return myAccount();
  const root=document.createElement("div");root.className="gw lr";root.dataset.page=id;
  H.byId("content").replaceChildren(root);
  const valid=()=>root.isConnected&&H.state.session===session&&H.state.view===id;
  const fail=()=>{if(valid())root.innerHTML=card("Unable to display this page",note("Check your connection or ask your school to confirm your access.")+go(id,"Try again"))};
  root.onclick=e=>{const b=e.target.closest("[data-learn]");if(b&&valid())void H.navigate(b.dataset.learn)};
  root.innerHTML=note("Loading your school records…");
  try{
   const d=await portal("home");if(!valid())return;
   const s=d.student,rows=d.reports||[],subjects=d.subjects||[],posts=d.posts||[],fees=d.fees;
   const attendance=d.attendance||[],a=summary(attendance.filter(x=>x.term===s.term_name)),today=stamp(Date.now());
   const days=["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
   const lessons=d.timetable||[],daily=day=>showList(lessons.filter(x=>x.day_of_week===day).sort((x,y)=>String(x.period_start).localeCompare(String(y.period_start))),
    (x,i)=>`<div class="lr-lesson ${subject(x.subject_name,i)[1]}"><time>${esc(String(x.period_start).slice(0,5)+" – "+String(x.period_end).slice(0,5))}</time><strong>${esc(x.subject_name)}</strong><small>${esc(x.teacher_name||"")}</small></div>`,"No lessons scheduled.");
   const assignments=posts.filter(x=>x.kind==="assignment"),upcoming=assignments.filter(x=>x.due>=today).sort((x,y)=>x.due.localeCompare(y.due));
   const stat=(page,title,value,glyph,tone,caption)=>`<button class="gw-stat ${tone}" data-learn="learner_${page}">${tile(glyph,tone)}<span>${title}</span><b>${esc(value)}</b><small>${esc(caption)}</small></button>`;
   const latest=rows[0],avg=x=>x?.average==null?"—":pct(x.average);
   const messages=d.messages||[],alerts=messages.filter(x=>!x.read_at).length;
   H.setUnread(alerts);
   const title=sections.find(x=>x[0]===id)?.[1];
   let body="";
   if(id==="dashboard"){
    const events=posts.filter(x=>x.kind==="event"&&x.due>=today).sort((a,b)=>a.due.localeCompare(b.due));
    let recent=note("No published results available.");
    if(latest)try{
     const detail=await portal("report",{report:latest.id});
     if(!valid())return;
     const scores=learnerScores(detail,s,latest).sort((a,b)=>a.total_score-b.total_score);
     recent=note(period(latest))+showList(scores.slice(0,4),x=>bar(x.subject,x.total_score,x.grade,0,x.remark),"No recorded marks.")+
      (scores.length?note("Study focus · Practise "+scores[0].subject+" and review your latest feedback."):"")+go("learner_results","All results");
    }catch{if(!valid())return;recent=note("Refresh to check the latest results.")}
    body=`<section class="gw-hero"><div>${schoolArt}<span>${date(today)} · Student Portal</span><h2>Welcome, ${esc(s.first_name||s.full_name)}</h2>
      <p>${esc([s.class_name,d.programme].filter(Boolean).join(" · "))}</p><div class="gw-hero-tools"><button data-learn="learner_reports" class="gw-btn white">${icon("report")}Report cards</button><button data-learn="learner_schedule" class="gw-btn glass">My timetable</button></div></div>
      <div class="gw-profile"><span class="gw-photo">${esc(s.full_name.slice(0,1))}</span><div><strong>${esc(s.full_name)}</strong><small>${esc(s.admission_no)}</small><small>${esc(period(s))}</small></div></div></section>
     <div class="gw-stats">${stat("results","Latest average",avg(latest),"chart","blue",latest?period(latest):"No published results")}
     ${stat("attendance","Attendance",a.rate,"check","green",s.term_name||"Current term")}
     ${stat("profile","Subjects",subjects.length,"book","purple","My study plan")}
     ${stat("assignment","Assignments",upcoming.length,"calendar","orange","Upcoming deadlines")}</div>
     <div class="gw-home">${card("Today’s lessons",daily(days[new Date().getUTCDay()])+go("learner_schedule","Full timetable"))}
     ${card("Due next",showList(upcoming.slice(0,2),post,"No upcoming assignment deadlines.")+go("learner_assignment","All assignments"))}</div>
     <div class="gw-home">${card("Recent results",recent)}${card("Exams and events",showList(events.slice(0,3),post,"No upcoming events.")+go("learner_calendar","School calendar"))}</div>
     ${card("School updates",showList([...posts.filter(p=>p.kind==="notice"),...messages].slice(0,3),post,"No updates yet.")+go("notifications","Open inbox"))}`;
   }else if(id==="learner_profile"){
    body=grid(item("Admission number",s.admission_no,"report","blue","admission-number")+item("Class",s.class_name,"book","purple","class")+item("Programme",d.programme||"Awaiting placement","cap","green","programme")+item("Class teacher",s.class_teacher||"—","cap","orange","teacher-name"),"lr-four")+
     card("Subjects",grid(showList(subjects,(x,i)=>item(x.kind||"Class subject",x.name,...subject(x.name,i),"subject"),"Your school has not published a study plan.")));
   }else if(id==="learner_progress"){
    const comparisons=await Promise.all(rows.slice(0,2).map(async row=>learnerScores(await portal("report",{report:row.id}),s,row)));
    if(!valid())return;
    const [current=[],previous=[]]=comparisons;
    body=card("Subject performance",grid(showList(current,(x,i)=>{
     const last=previous.find(y=>y.subject_id===x.subject_id);
     const delta=last?Number(x.total_score)-Number(last.total_score):null;
     return '<article class="lr-score">'+bar(x.subject,x.total_score,x.grade,i,x.remark)+(last?line(period(rows[1]),pct(last.total_score)+" · "+(delta>0?"+":"")+delta.toFixed(1)+" points"):"")+'</article>';
    },"No marks available.")))+card("Published term averages",showList(rows.slice().reverse(),(x,i)=>bar(period(x),x.average,"",i),"Your first published report will appear here."));
   }else if(id==="learner_attendance"){
    const tonesByStatus={present:"green",absent:"pink",late:"orange",excused:"purple"};
    body=grid(item("Present",a.present,"check","green","present")+item("Late",a.late,"clock","orange","late")+item("Absent",a.absent,"cross","pink","absent")+item("Excused",a.excused,"mail","purple","excused"),"lr-four")+
     card("Attendance register",grid(showList(attendance,x=>item(date(x.date),x.status,"calendar",Object.hasOwn(tonesByStatus,x.status)?tonesByStatus[x.status]:"blue",x.status),"No marked days available."),"lr-register"));
   }else if(id==="learner_schedule"){
    body=lessons.length?grid([...days.slice(1),days[0]].filter(day=>lessons.some(x=>x.day_of_week===day)).map(day=>card(day,daily(day),day===days[new Date().getUTCDay()]?"lr-today":"")).join(""),"lr-week"):card(title,note("Your timetable is not yet available."));
   }else if(id==="learner_calendar"){
    body=card("Academic year",grid(showList(d.terms,(x,i)=>item(x.name,[date(x.start),date(x.end)].filter(Boolean).join(" – ")||"Dates pending","calendar",tones[i%tones.length]),"No term dates available.")))+card("Examinations and events",showList(posts.filter(p=>p.kind==="event").sort((x,y)=>x.due.localeCompare(y.due)),post,"No events posted."));
   }else if(id==="learner_resource"||id==="learner_assignment"){
    body=card(title,showList(posts.filter(x=>x.kind===id.slice(8)),post,"No items have been shared with your class yet."));
    if(id==="learner_assignment")body+=card("Private feedback",showList(posts.filter(x=>x.kind==="feedback"),post,"No feedback yet."));
   }else if(id==="notifications"){
    body=card("School notices",showList(posts.filter(x=>x.kind==="notice"),post,"No class notices."))+card("Recent notifications",showList(messages,(x,i)=>post({...x,created:x.created_at})+(x.read_at?"":`<button class="gw-btn soft" data-read="${i}">Mark as read</button>`),"No recent notifications."));
   }else if(id==="learner_statement"&&school.verified_ownership==="private"){
    body=card("Payment history",fees?item("Outstanding balance",cash(fees.balance),"wallet","blue")+grid(showList(fees.payments,x=>item([date(x.date),x.receipt].join(" · "),cash(x.amount),"report","green"),"No payments recorded.")):note("Your statement is unavailable."));
   }else{
    body=card("Published reports",rows.length?'<label class="lr-term">Academic period'+choose(rows.map(period),"term")+'</label><div id="lr-detail" aria-live="polite"></div>':note("No published results are available. Ask your school about publication or access restrictions."));
   }
   const banners={
    learner_profile:["cap",s.full_name,subjects.length,"Subjects"],
    learner_results:["chart",title,rows.length,"Published reports"],
    learner_reports:["report",title,rows.length,"Published reports"],
    learner_progress:["chart",title,avg(latest),"Latest average"],
    learner_attendance:["check",title,a.rate,"Term attendance"],
    learner_schedule:["clock",title,lessons.length,"Weekly lessons"],
    learner_calendar:["calendar",title,posts.filter(x=>x.kind==="event").length,"Events"],
    learner_assignment:["report",title,upcoming.length,"Upcoming deadlines"],
    learner_resource:["book",title,posts.filter(x=>x.kind==="resource").length,"Resources"],
    learner_statement:["wallet",title,null],learner_readiness:["trophy",title,avg(latest),"Latest average"],
    notifications:["bell",title,alerts,"Unread messages"]
   };
   if(banners[id]){
    const [glyph,heading,value,label]=banners[id];
    const history=["learner_progress","learner_reports","learner_results","learner_readiness"].includes(id);
    const caption=history?s.full_name:period(s);
    body=`<header class="lr-banner">${schoolArt}${icon(glyph)}<div><small>${esc(id==="learner_profile"?title:s.class_name)}</small><h2>${esc(heading)}</h2><span>${esc(caption)}</span></div>${value==null?"":`<div class="lr-counter"><strong>${esc(value)}</strong><span>${esc(value===1?label.replace(/s$/,""):label)}</span></div>`}</header>`+body;
   }
   root.innerHTML=body;
   root.querySelectorAll("[data-read]").forEach(b=>b.onclick=async()=>{try{await portal("read",{id:messages[b.dataset.read].id});if(valid())await H.navigate(id)}catch{fail()}});
   const select=root.querySelector("#gw-term");if(!select)return;
   let revision=0;
   const load=async()=>{
    const current=++revision,r=rows[select.selectedIndex],box=root.querySelector("#lr-detail");
    box.innerHTML=note("Checking publication…");
    try{
     const detail=await portal("report",{report:r.id});
     if(!valid()||revision!==current)return;
     const scores=learnerScores(detail,s,r);
     if(id==="learner_reports"){
      box.innerHTML=grid(item("Report",r.report_number||period(r),"report","blue")+item("Published",date(r.published_at),"calendar","green")+item("Average",avg(r),"chart","purple"))+
       (r.printable&&detail.print?'<button class="gw-btn primary" id="lr-pdf">Download PDF</button> <button class="gw-btn" id="lr-print">Open PDF to print</button>':note("PDF unavailable. Contact your school."));
      const btn=box.querySelector("#lr-pdf");
      const print=box.querySelector("#lr-print");
      if(btn)btn.onclick=print.onclick=async event=>{
       const preview=event.currentTarget===print;
       const tab=preview?window.open("about:blank","_blank"):null;
       if(preview&&!tab){await H.notifyAction("Print report","Allow pop-ups or download the PDF and print it from your viewer.");return}
       if(tab)tab.opener=null;
       btn.disabled=print.disabled=true;
       let opened=false;
       try{
        const fresh=await portal("report",{report:r.id}),x=fresh.report,f=fresh.print;
        if(!valid()||current!==revision)return;
        if(!f||fresh.locked||x?.status!=="published"||x.id!==r.id||x.student_id!==s.id||f.student.id!==s.id||!f.publication?.id||detail.print.publication?.id!==f.publication.id)throw Error();
        const fields={get_report_grading_guide:f.guide,report_subject_positions:f.positions,report_position:x.position,report_promotion_canonical:f.promotion,get_report_headteacher_signature:f.principal};
        const pdf=await window.EdusentiaCanonicalA4.generate({
         student:{...f.student,full_name:x.student,admission_no:x.admission_no,class_name:x.class_name,term_name:x.term_name,academic_year_name:x.academic_year_name},
         report:{...x,days_present:x.attendance_present,days_school_opened:x.attendance_total,approved_at:f.approved_at,promoted_to_class_id:f.promoted_to_class_id,attitude:f.attitude,interest:f.interest},
         subjects:f.subjects,publications:[f.publication]
        },{school:{...f.school,...school},api:H.api(),certified:async(name,args)=>{if(args.target_report_id!==r.id||!Object.hasOwn(fields,name))throw Error();return fields[name]}});
        if(!valid()||revision!==current||!pdf.size)return;
        const link=document.createElement("a");link.href=URL.createObjectURL(pdf);if(tab){tab.location.replace(link.href);opened=true;setTimeout(()=>URL.revokeObjectURL(link.href),120000);return}
        link.download=String(r.report_number||"Student-report").replace(/[^a-z0-9_-]/gi,"-")+".pdf";link.click();setTimeout(()=>URL.revokeObjectURL(link.href),60000);
       }catch{if(valid()&&current===revision)box.innerHTML=note("Unable to download this report. Refresh and check access.")}finally{if(tab&&!opened)tab.close();btn.disabled=print.disabled=false}
      };
     }else if(id==="learner_readiness"){
      box.innerHTML=guidance(scores,subjects);
     }else{
      const low=scores.slice().sort((a,b)=>a.total_score-b.total_score)[0];
      box.innerHTML=grid(item("Term average",avg(r),"chart","blue","average")+item("Subjects assessed",scores.length,"book","purple","subject-count"))+grid(showList(scores,(x,i)=>`<article class="lr-score lr-summary">${bar(x.subject,x.total_score,x.grade,i,x.remark)}</article>`,"No recorded marks."),"lr-scores")+(low?note("Study focus · Review "+low.subject+" with your teacher and practise the topics you found difficult."):"");
     }
    }catch{if(valid()&&current===revision)box.innerHTML=note("This report is unavailable. Refresh to check publication status.")}
   };
   select.onchange=load;await load();
  }catch{fail()}
 }
 async function staffBoard(){
  const H=shell(),session=H.state.session,main=H.byId("content");
  if(!isSHS()||!["system_admin","principal","class_teacher","subject_teacher"].includes(H.role()))return;
  const root=document.createElement("div");root.className="gw lr";main.replaceChildren(root);
  const valid=()=>root.isConnected&&H.state.session===session&&H.state.view==="shs_board";
  const data=await portal("staff");if(!valid())return;
  const classes=data.classes||[],admin=H.role()==="system_admin";
  if(!classes.length){root.innerHTML=card("Student Portal",note("No assigned classes in the active school year."));return}
  const opts=(rows,key="name")=>rows.map(x=>`<option value="${esc(x.id)}">${esc(x[key])}</option>`).join("");
  root.innerHTML=card("Share with students",`<form class="lr-form">
   <label>Class<select name="class">${opts(classes,"class")}</select></label>
   <label>Subject<select name="subject" required></select></label>
   <label>Content<select name="kind"><option value="assignment">Assignment</option><option value="resource">Learning resource</option><option value="event">Exam or event</option><option value="feedback">Private feedback</option><option value="notice">Notice</option></select></label>
   <label>Due or event date<input name="due" type="date"></label>
   <label hidden>Only visible to<select name="recipient"></select></label>
   <label>Title<input required name="title" maxlength="120"></label>
   <label>Instructions or learning material<textarea name="body" rows="4" required maxlength="2000"></textarea></label>
   <button class="gw-btn primary">Publish to students</button></form><p role="status"></p>`)+
   (admin?card("Student accounts",note("Select learners in the class above. Give each learner their own temporary password privately. Passwords disappear when you leave this page. Use Users and Access to reset, suspend or reactivate accounts.")+
   '<div id="lr-accounts"></div><button class="gw-btn primary" id="lr-create">Create selected accounts</button><div id="lr-created" aria-live="polite"></div>'):"")+
   card("My published items",showList(data.posts,(p,i)=>`<div class="gw-row"><span>${esc(p.title)}</span><button class="gw-btn soft" data-remove="${i}">Withdraw</button></div>`,"No published items."));
  const form=root.querySelector("form"),a=form.elements,status=root.querySelector('[role="status"]'),group=()=>classes[a.namedItem("class").selectedIndex];
  function refresh(){
   const feedback=a.kind.value==="feedback";
   a.due.required=["event","assignment"].includes(a.kind.value);
   a.recipient.disabled=!feedback;a.recipient.required=feedback;a.recipient.parentElement.hidden=!feedback;
  }
  function chooseClass(){
   const c=group(),kids=c.learners||[];
   a.subject.innerHTML=(H.role()==="subject_teacher"?"":'<option value="">Whole class</option>')+opts(c.subjects||[]);
   a.subject.required=H.role()==="subject_teacher";
   a.recipient.innerHTML='<option value="">Choose a learner</option>'+opts(kids);
   if(admin)root.querySelector("#lr-accounts").innerHTML=showList(kids.filter(x=>!x.linked),x=>`<label class="gw-row"><input type="checkbox" value="${esc(x.id)}"> ${esc(x.name)} · ${esc(x.admission)}</label>`,"No unlinked learners.");
   refresh();
  }
  a.namedItem("class").onchange=chooseClass;a.kind.onchange=refresh;chooseClass();
  form.onsubmit=async e=>{e.preventDefault();const button=form.querySelector("button");button.disabled=true;
   try{await portal("publish",Object.fromEntries(new FormData(form)));if(valid())await staffBoard()}
   catch{status.textContent="Unable to publish. Check the class and required fields."}finally{button.disabled=false}
  };
  root.querySelectorAll("[data-remove]").forEach(b=>b.onclick=async()=>{
   if(!await H.confirmAction("Withdraw this item from student view?"))return;
   try{await portal("withdraw",{id:data.posts[b.dataset.remove].id});if(valid())await staffBoard()}catch{status.textContent="Unable to withdraw this item."}
  });
  if(admin)root.querySelector("#lr-create").onclick=async e=>{
   const button=e.currentTarget,boxes=[...root.querySelectorAll("#lr-accounts input:checked:not(:disabled)")],out=root.querySelector("#lr-created");
   if(window.demoSchool){out.textContent="Account creation is disabled in the demo.";return}
   if(!boxes.length){status.textContent="Select at least one learner.";return}
   if(!await H.confirmAction("Create "+boxes.length+" student accounts? Copy the temporary passwords before leaving this page."))return;
   button.disabled=true;a.namedItem("class").disabled=true;form.querySelector("button").disabled=true;
   for(const b of boxes){
    if(!valid())break;
    const password="Sh!7"+Array.from(crypto.getRandomValues(new Uint8Array(10)),v=>v.toString(16).padStart(2,"0")).join("");
    const record=document.createElement("p");record.textContent=b.parentElement.textContent+" · ";out.appendChild(record);
    try{
     const result=await portal("create",{role:"student",staff_record_id:b.value,password,must_change_password:true,active:true},true);
     if(!result?.id&&!result?.ok)throw Error();
     b.disabled=true;b.checked=false;record.textContent+=password;
    }catch{record.textContent+="Creation unconfirmed. Check Users and Access before retrying."}
   }
   button.disabled=false;a.namedItem("class").disabled=false;form.querySelector("button").disabled=false;
  };
 }
 window.EdusentiaLearner=Object.freeze({menu:learnerMenu,staffBoard});
 window.EdusentiaFamily=Object.freeze({menu});
})();
