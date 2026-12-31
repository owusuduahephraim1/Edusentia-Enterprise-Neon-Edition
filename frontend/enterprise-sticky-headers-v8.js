// Keep one workspace title. Route actions and summaries stay in their original DOM.
(()=>{
  "use strict";
  // Load school-only presentation before the first authenticated navigation.
  // Do not block other workspaces on the additional assets.
  if(document.getElementById("appShell")&&window.EdusentiaShell){
    const css=document.createElement("link"),js=document.createElement("script");
    css.rel="stylesheet";css.href="school-admin.css?v=1";
    js.src="school-admin.js?v=1";
    if(!document.getElementById("schoolWorkspaceStyles"))document.head.append(css);
    document.head.append(js);
  }
  function attach(content,bar){
    if(!content || !bar)return;
    const normalize=()=>{
      const first=content.firstElementChild;
      if(!first)return;
      if(first.matches(".eds-loading-pagehead")){first.remove();return;}
      const head=first.matches(".page-head,.pa-page-head,.sba-banner") ? first :
        first.querySelector(":scope > .page-head:first-child,:scope > .pa-page-head:first-child,:scope > .sba-banner:first-child");
      if(!head)return;
      if(head.matches(".sba-banner") && !head.querySelector("button,a,input,select")){
        head.remove();
        return;
      }
      const title=head.querySelector(":scope > div:first-child > h3,:scope > h3");
      if(title && !title.querySelector("button,a,input,select"))title.remove();
    };
    new MutationObserver(normalize).observe(content,{childList:true,subtree:true});
    normalize();
  }
  function init(){
    attach(document.getElementById("content"),document.querySelector("#appShell .topbar"));
    attach(document.getElementById("paContent"),document.querySelector("#paConsole .pa-topbar"));
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});
  else init();
})();
