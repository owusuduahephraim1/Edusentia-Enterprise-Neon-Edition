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
  // Load school-only presentation before the first authenticated navigation.
  // Do not block other workspaces on the additional assets.
  if(document.getElementById("appShell")&&window.EdusentiaShell){
    const css=document.createElement("link"),js=document.createElement("script");
    css.rel="stylesheet";css.href="school-admin.css?v=1";
    js.src="school-admin.js?v=1";
    document.head.append(css,js);
  }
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
      // Parent pages use the blue topbar throughout navigation. Discard only
      // the temporary loading title before paint, keeping the live status,
      // real action headers and the standard staff docking behaviour intact.
      const head=content.firstElementChild;
      if(head?.matches(".eds-loading-pagehead")&&shell.querySelector("#mainNav.gw-nav")){
        head.remove();
      }
      const first=content.firstElementChild;
      // Licensing has an existing documented nonsticky banner exception:
      // do not pin a large billing control header over its transaction grid.
      const incoming=!(shell.id==="appShell"&&["system_admin","class_teacher","subject_teacher"].includes(window.EdusentiaShell?.role?.()))&&first?.matches(selectors)&&!first.matches(".pa-licensing-head")?first:null;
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
      // Moving the header into the dock and mounting or removing a dialog
      // leave the current workspace intact. If the same batch also replaces
      // page content, still reconcile the banner for the new route.
      const overlayOnly=records.every(({addedNodes,removedNodes})=>
        Array.from(addedNodes).every(node=>node.localName==="dialog")&&
        Array.from(removedNodes).every(node=>node===active||node.localName==="dialog"));
      if(!overlayOnly)synchronize();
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
