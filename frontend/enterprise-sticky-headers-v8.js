/* Phase 8: keep the actual route-specific blue identity banner above the
 * existing white toolbar for school staff and Platform Super Admin.
 *
 * Moves the original DOM element, not a clone, so authorized buttons,
 * listeners, keyboard state and school branding remain intact. The content
 * observer watches direct render replacements; it never watches school data.
 * No extra route, network call or permission is introduced.
 */
(()=>{
  "use strict";
  const selectors=".page-head,.sba-banner,.pa-page-head";
  function attach(shell,topbarSelector,contentSelector){
    if(!shell)return;
    const topbar=shell.querySelector(topbarSelector);
    const content=shell.querySelector(contentSelector);
    if(!topbar||!content||topbar.parentElement!==content.parentElement)return;
    if(topbar.parentElement.querySelector(":scope > .eds-banner-dock"))return;
    const dock=document.createElement("div");
    dock.className="eds-banner-dock";
    dock.hidden=true;
    dock.setAttribute("data-edusentia-banner-dock","true");
    topbar.before(dock);
    let active=null;
    const syncHeight=()=>{
      const height=dock.hidden?0:Math.max(0,Math.ceil(dock.getBoundingClientRect().height));
      const newValue=height+"px";
      if(shell.style.getPropertyValue("--eds-banner-dock-height")!==newValue)
        shell.style.setProperty("--eds-banner-dock-height",newValue);
    };
    const synchronize=()=>{
      const first=content.firstElementChild;
      // Licensing has an existing documented nonsticky banner exception:
      // do not pin a large billing control header over its transaction grid.
      const incoming=first?.matches(selectors)&&!first.matches(".pa-licensing-head")?first:null;
      if(incoming){
        // Keep the original interactive element, rather than re-creating it
        // and losing its registered click handlers.
        if(incoming!==active){
          dock.replaceChildren(incoming);
          active=incoming;
        }
        dock.hidden=false;
      }else if(active){
        dock.replaceChildren();
        active=null;
        dock.hidden=true;
      }
      syncHeight();
    };
    const observer=new MutationObserver(records=>{
      // Moving the banner itself removes one direct child from <main>.
      // Ignore only that self-generated mutation to avoid clearing the dock.
      const onlySelfMove=records.every(r=>
        r.addedNodes.length===0&&r.removedNodes.length===1&&r.removedNodes[0]===active);
      if(!onlySelfMove)synchronize();
    });
    observer.observe(content,{childList:true});
    synchronize();
    if(typeof ResizeObserver!=="undefined"){
      const resize=new ResizeObserver(syncHeight);
      resize.observe(dock);
      resize.observe(topbar);
    }
    window.addEventListener("resize",syncHeight,{passive:true});
    window.addEventListener("pageshow",syncHeight,{passive:true});
  }
  const init=()=>{
    attach(document.getElementById("appShell"),".topbar","#content");
    attach(document.getElementById("paConsole"),".pa-topbar","#paContent");
  };
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});
  else init();
})();
