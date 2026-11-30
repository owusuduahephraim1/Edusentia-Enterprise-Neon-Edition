"use strict";
(() => {
  const menuButton = document.querySelector(".menu-button");
  const nav = document.getElementById("main-menu");
  if(menuButton && nav){
    const close = () => {menuButton.setAttribute("aria-expanded","false");menuButton.setAttribute("aria-label","Open menu");nav.classList.remove("open");};
    menuButton.addEventListener("click",() => {
      const expanded=menuButton.getAttribute("aria-expanded")==="true";
      menuButton.setAttribute("aria-expanded",String(!expanded));
      menuButton.setAttribute("aria-label",expanded?"Open menu":"Close menu");
      nav.classList.toggle("open",!expanded);
    });
    nav.addEventListener("click",e => {if(e.target.closest("a"))close();});
    document.addEventListener("keydown",e => {if(e.key==="Escape")close();});
    document.addEventListener("click",e => {
      if(!nav.contains(e.target)&&!menuButton.contains(e.target))close();
    });
  }
  // One accessible, self-contained role explorer. It works with keyboard and
  // pointer input, needs no remote services, and displays illustrative content.
  const roleTabs=Array.from(document.querySelectorAll("[data-audience-tab]"));
  const rolePanels=Array.from(document.querySelectorAll("[data-audience-panel]"));
  if(roleTabs.length && rolePanels.length){
    const selectRole=(button,moveFocus=false)=>{
      const id=button.dataset.audienceTab;
      for(const tab of roleTabs){
        const active=tab===button;
        tab.setAttribute("aria-selected",String(active));
        tab.setAttribute("tabindex",active?"0":"-1");
      }
      for(const panel of rolePanels){
        panel.hidden=panel.dataset.audiencePanel!==id;
      }
      if(moveFocus)button.focus();
    };
    roleTabs.forEach((button,index)=>{
      button.addEventListener("click",()=>selectRole(button));
      button.addEventListener("keydown",event=>{
        let next=-1;
        if(event.key==="ArrowRight")next=(index+1)%roleTabs.length;
        if(event.key==="ArrowLeft")next=(index-1+roleTabs.length)%roleTabs.length;
        if(event.key==="Home")next=0;
        if(event.key==="End")next=roleTabs.length-1;
        if(next<0)return;
        event.preventDefault();
        selectRole(roleTabs[next],true);
      });
    });
  }
  // The optional hero video never blocks the static hero image. Motion is
  // loaded only after page load on larger screens without reduced-motion/data.
  const heroVideo=document.querySelector("[data-hero-video]");
  const heroMotionButton=document.querySelector("[data-hero-motion-toggle]");
  if(heroVideo && heroMotionButton){
    const source=heroVideo.querySelector("source[data-src]");
    const reducedMotion=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const smallScreen=window.matchMedia("(max-width: 710px)").matches;
    const saveData=Boolean(navigator.connection?.saveData);
    let prepared=false;
    let userPaused=false;
    const prepare=()=>{
      if(prepared||!source)return;
      source.src=source.dataset.src;
      heroVideo.load();
      prepared=true;
    };
    const sync=()=>{
      const playing=!heroVideo.paused&&!heroVideo.ended;
      heroMotionButton.textContent=playing?"Pause motion":"Play motion";
      heroMotionButton.setAttribute("aria-label",playing?"Pause hero motion":"Play hero motion");
      heroVideo.classList.toggle("is-playing",playing);
      if(playing)heroVideo.classList.add("has-played");
    };
    const start=async()=>{
      if(!source)return;
      prepare();
      try{await heroVideo.play();sync();}
      catch{
        sync();
        if(heroVideo.error){heroMotionButton.hidden=true;}
      }
    };
    heroMotionButton.hidden=false;
    heroMotionButton.addEventListener("click",()=>{
      if(heroVideo.paused){userPaused=false;void start();}
      else{userPaused=true;heroVideo.pause();sync();}
    });
    heroVideo.addEventListener("playing",sync);
    heroVideo.addEventListener("pause",sync);
    heroVideo.addEventListener("error",()=>{
      heroVideo.pause();heroVideo.classList.remove("is-playing");
      heroMotionButton.hidden=true;
    });
    document.addEventListener("visibilitychange",()=>{
      if(document.hidden && !heroVideo.paused){heroVideo.pause();sync();}
    });
    if(!reducedMotion&&!saveData&&!smallScreen){
      window.addEventListener("load",()=>{
        if(!document.hidden&&!userPaused)void start();
      },{once:true});
    }
  }
  const year=document.getElementById("year");
  if(year)year.textContent=String(new Date().getFullYear());
  if("IntersectionObserver" in window && !window.matchMedia("(prefers-reduced-motion: reduce)").matches){
    const observer=new IntersectionObserver(entries=>{
      for(const entry of entries){
        if(entry.isIntersecting){entry.target.classList.add("is-visible");observer.unobserve(entry.target);}
      }
    },{threshold:.06,rootMargin:"0px 0px -20px 0px"});
    document.querySelectorAll(".reveal").forEach(item=>observer.observe(item));
  }else{
    document.querySelectorAll(".reveal").forEach(item=>item.classList.add("is-visible"));
  }
})();