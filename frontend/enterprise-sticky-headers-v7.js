/* Phase 7: measure actual sticky topbars, including responsive Super Admin,
 * without adding a scroll listener, changing page views or reading school data. */
(()=>{
  "use strict";
  function attach(shell,selector){
    if(!shell)return;
    const topbar=shell.querySelector(selector);
    if(!topbar)return;
    const sync=()=>{
      const height=Math.max(0,Math.ceil(topbar.getBoundingClientRect().height));
      if(height>0)shell.style.setProperty("--eds-sticky-topbar-height",height+"px");
    };
    sync();
    if(typeof ResizeObserver!=="undefined"){
      const observer=new ResizeObserver(sync);
      observer.observe(topbar);
    }else window.addEventListener("resize",sync,{passive:true});
  }
  const init=()=>{
    attach(document.getElementById("appShell"),".topbar");
    attach(document.getElementById("paConsole"),".pa-topbar");
  };
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});
  else init();
})();
