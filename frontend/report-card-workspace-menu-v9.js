/*
 * Edusentia Report Cards | Version 9 tabbed workspace
 * Presentation only. Authenticated reads, SBA marks, permissions, report
 * writes/transitions, approval and PDF printing remain in parity-reports.js.
 * Reparents the original form controls, without cloning their listeners.
 */
(()=>{
  "use strict";
  const DIALOG_ID="reportWorkspaceDialog";
  const PANEL_ID="reportWorkspace";
  const TABS=[
    {id:"overview",label:"Overview"},
    {id:"comments",label:"Comments"},
    {id:"subjects",label:"Subject Results"},
    {id:"history",label:"History"}
  ];
  const $=(root,selector)=>root?.querySelector(selector)||null;
  function ensure(){
    const host=document.getElementById("content");
    if(!host)return null;
    let dialog=$(host,"#"+DIALOG_ID);
    if(dialog)return dialog;
    dialog=document.createElement("dialog");
    dialog.id=DIALOG_ID;
    dialog.className="eds-report-dialog";
    dialog.setAttribute("aria-labelledby","edsReportDialogTitle");
    dialog.setAttribute("aria-describedby","edsReportDialogSubtitle");
    dialog.innerHTML=[
      '<div class="eds-report-shell">',
      '<header class="eds-report-shell-head">',
      '<div class="eds-report-brand">',
      '<img src="assets/edusentia-mark.svg" alt="" aria-hidden="true">',
      '<div><h2 id="edsReportDialogTitle">Report Card Workspace</h2>',
      '<p id="edsReportDialogSubtitle">Secure assessment and report workflow</p></div>',
      '</div>',
      '<button class="eds-report-close" type="button" data-report-close aria-label="Close report card workspace">',
      '<span aria-hidden="true">×</span><span class="eds-report-close-caption">Close</span>',
      '</button></header>',
      '<div id="'+PANEL_ID+'" class="eds-report-workspace" role="region" aria-label="Student report card details"></div>',
      '</div>'
    ].join("");
    host.appendChild(dialog);
    dialog.dataset.dirty="false";
    dialog.dataset.activeTab="overview";
    $(dialog,"[data-report-close]").addEventListener("click",()=>requestClose(dialog));
    dialog.addEventListener("cancel",event=>{
      if(dialog.dataset.dirty==="true"){
        event.preventDefault();
        requestClose(dialog);
      }
    });
    dialog.addEventListener("input",event=>{
      if(event.target.closest("#reportEditorForm"))dialog.dataset.dirty="true";
    });
    dialog.addEventListener("click",event=>{
      if(event.target.closest("#reportSuggestTeacher,#reportSuggestPrincipal"))
        dialog.dataset.dirty="true";
    });
    return dialog;
  }
  function open(dialog=ensure()){
    if(!dialog)return null;
    if(!dialog.open){
      if(typeof dialog.showModal==="function")dialog.showModal();
      else dialog.setAttribute("open","");
    }
    $(dialog,"[data-report-close]")?.focus({preventScroll:true});
    return dialog;
  }
  async function requestClose(dialog=ensure(),force=false){
    if(!dialog?.open)return false;
    if(!force&&dialog.dataset.dirty==="true"){
      const askToDiscard=window.EdusentiaConfirm;
      if(typeof askToDiscard!=="function"){
        window.EdusentiaNotify?.("Confirmation unavailable",
          "The school's protected confirmation dialog is unavailable. Save the report and try again.","error");
        return false;
      }
      const approved=await askToDiscard("You have unsaved report-card changes. Close this workspace without saving?");
      if(!approved)return false;
    }
    dialog.dataset.dirty="false";
    if(typeof dialog.close==="function")dialog.close();
    else dialog.removeAttribute("open");
    return true;
  }
  function activeTab(dialog,id,options={}){
    if(!dialog||!TABS.some(t=>t.id===id))return;
    dialog.dataset.activeTab=id;
    dialog.querySelectorAll("[data-report-tab]").forEach(button=>{
      const selected=button.dataset.reportTab===id;
      button.setAttribute("aria-selected",String(selected));
      button.tabIndex=selected?0:-1;
      if(selected&&options.focus)button.focus({preventScroll:true});
    });
    dialog.querySelectorAll("[data-report-pane]").forEach(pane=>{
      pane.hidden=pane.dataset.reportPane!==id;
    });
  }
  function pane(id){
    const section=document.createElement("section");
    section.id="eds-report-panel-"+id;
    section.className="eds-report-pane";
    section.dataset.reportPane=id;
    section.setAttribute("role","tabpanel");
    section.setAttribute("aria-labelledby","eds-report-tab-"+id);
    section.tabIndex=0;
    return section;
  }
  function metric(label,value,extra){
    const node=document.createElement("div");
    node.className="eds-report-metric";
    const key=document.createElement("span");
    key.className="eds-report-metric-label";
    key.textContent=label;
    const strong=document.createElement("strong");
    strong.textContent=value;
    node.append(key,strong);
    if(extra){
      const help=document.createElement("small");
      help.textContent=extra;
      node.append(help);
    }
    return node;
  }
  function enhance(box,editor){
    const dialog=box?.closest("dialog#"+DIALOG_ID);
    if(!dialog)return false;
    const form=$(box,"#reportEditorForm"),
      grid=$(form,":scope > .form-grid"),
      header=$(box,":scope > .panel-header"),
      body=$(box,":scope > .panel-body");
    if(!form||!grid||!header||!body)return false;
    const report=editor?.report||{},student=editor?.student||{},
      subjects=(Array.isArray(editor?.subjects)?editor.subjects:[]).filter(s=>window.EdusentiaCanonicalA4?.recorded?.(s)??Boolean(s.result_id)),
      recorded=subjects.filter(subject=>subject.result_id&&Number.isFinite(Number(subject.total_score)));
    const mean=recorded.length?
      (recorded.reduce((total,subject)=>total+Number(subject.total_score),0)/recorded.length).toFixed(1)+"%":"Not recorded";
    const present=Number(report.days_present),openDays=Number(report.days_school_opened);
    const attendance=Number.isFinite(present)&&Number.isFinite(openDays)&&openDays>0?
      String(present)+" / "+String(openDays):"Not recorded";
    const restored=TABS.some(tab=>tab.id===dialog.dataset.activeTab)?
      dialog.dataset.activeTab:"overview";
    dialog.dataset.dirty="false";
    $(dialog,"#edsReportDialogSubtitle").textContent=
      (student.full_name||"Student report")+" · "+(student.class_name||"Class not recorded")+
      " · "+(student.term_name||"Term not recorded");
    header.classList.add("eds-report-student-heading");
    body.classList.add("eds-report-body");
    form.classList.add("eds-report-menu-form");

    const metrics=document.createElement("div");
    metrics.className="eds-report-metrics";
    metrics.setAttribute("aria-label","Report card summary");
    metrics.append(metric("Average",mean,recorded.length?"Recorded results only":"Awaiting assessment"),
      metric("Subject results",recorded.length+" of "+subjects.length,"Recorded subjects"),
      metric("Attendance",attendance,"Days present / opened"),
      metric("Workflow",(report.status||"draft").replaceAll("_"," "), "Authorized status"));

    const tabBar=document.createElement("nav");
    tabBar.className="eds-report-tabs";
    tabBar.setAttribute("role","tablist");
    tabBar.setAttribute("aria-label","Report card sections");
    for(const entry of TABS){
      const button=document.createElement("button");
      button.id="eds-report-tab-"+entry.id;
      button.type="button";
      button.className="eds-report-tab";
      button.setAttribute("role","tab");
      button.setAttribute("aria-controls","eds-report-panel-"+entry.id);
      button.dataset.reportTab=entry.id;
      button.textContent=entry.label;
      if(entry.id==="subjects"){
        const count=document.createElement("span");
        count.className="eds-report-tab-count";
        count.textContent=String(subjects.length);
        button.append(count);
      }
      button.onclick=()=>activeTab(dialog,entry.id);
      button.onkeydown=event=>{
        const keys=["ArrowRight","ArrowLeft","Home","End"];
        if(!keys.includes(event.key))return;
        event.preventDefault();
        const index=TABS.findIndex(t=>t.id===entry.id),next=event.key==="Home"?0:
          event.key==="End"?TABS.length-1:
          (index+(event.key==="ArrowRight"?1:-1)+TABS.length)%TABS.length;
        activeTab(dialog,TABS[next].id,{focus:true});
      };
      tabBar.append(button);
    }
    header.after(metrics,tabBar);

    const screens=Object.fromEntries(TABS.map(tab=>[tab.id,pane(tab.id)]));
    const commentsGrid=document.createElement("div");
    commentsGrid.className="form-grid";
    for(const textareaName of ["teacher_comment","head_comment"]){
      const textarea=grid.querySelector('textarea[name="'+textareaName+'"]');
      if(textarea?.closest("label"))commentsGrid.append(textarea.closest("label"));
    }
    const guidance=grid.querySelector(":scope > p.muted:not(.full)");
    if(guidance)commentsGrid.append(guidance);
    screens.overview.append(grid);
    screens.comments.append(commentsGrid);

    const heading=$(form,":scope > .section-title");
    const info=$(form,":scope > .panel.pad");
    const table=$(form,":scope > .table-wrap");
    for(const node of [heading,info,table])if(node)screens.subjects.append(node);
    // WebView2 can clip a nested percentage-height form. Keep a single bounded
    // pane and explicit paging controls, including for non-wheel input devices.
    if(window.__EDUSENTIA_WINDOWS_DESKTOP__===true || window.EdusentiaNativeDownloads?.windowsHost){
      dialog.dataset.windowsReport="true";
      const results=screens.subjects,controls=document.createElement("div");
      controls.className="eds-results-paging";
      const move=delta=>{results.scrollTop+=delta;};
      for(const direction of [-1,1]){
        const button=document.createElement("button");
        button.type="button";
        button.setAttribute("aria-controls",results.id);
        button.textContent=direction<0?"↑ Page up":"↓ Page down";
        button.onclick=()=>move(direction*Math.max(64,results.clientHeight-36));
        controls.append(button);
      }
      tabBar.after(controls);
      results.addEventListener("wheel",event=>{
        if(event.ctrlKey||event.shiftKey||!event.deltaY||!event.cancelable||results.scrollHeight<=results.clientHeight)return;
        event.preventDefault();
        move(event.deltaY*(event.deltaMode===1?18:event.deltaMode===2?results.clientHeight:1));
      },{passive:false,capture:true});
      results.addEventListener("keydown",event=>{
        if(event.target!==results||event.altKey||event.ctrlKey)return;
        const distance={PageDown:results.clientHeight-32,PageUp:32-results.clientHeight,Home:-results.scrollHeight,End:results.scrollHeight}[event.key];
        if(typeof distance==="number"){event.preventDefault();move(distance);}
      });
    }
    screens.subjects.tabIndex=0;
    screens.subjects.setAttribute("aria-label","Scroll subject results");
    const workflow=$(box,":scope > section.panel.pad");
    if(workflow)screens.history.append(workflow);
    else{
      const empty=document.createElement("p");
      empty.className="muted";
      empty.textContent="Workflow history will appear after the report is created.";
      screens.history.append(empty);
    }

    const footer=document.createElement("div");
    footer.className="eds-report-actions-footer";
    const actionButtons=$(form,":scope > .page-actions");
    const message=$(form,"#reportEditorMessage");
    if(message)footer.append(message);
    if(actionButtons){
      actionButtons.classList.add("eds-report-action-buttons");
      footer.append(actionButtons);
    }
    for(const tab of TABS)form.append(screens[tab.id]);
    form.append(footer);
    activeTab(dialog,restored);
    return true;
  }
  window.EdusentiaReportWorkspaceMenu=Object.freeze({ensure,open,requestClose,enhance,activeTab});
})();
