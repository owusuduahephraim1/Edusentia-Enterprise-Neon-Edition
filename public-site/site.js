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
  // Public feature slideshow. Five original school stories, one calm thirty-
  // second dwell per slide. No video, tracking, remote scripts or artificial delay.
  const slideshow=document.querySelector("[data-hero-slideshow]");
  if(slideshow){
    const slides=Array.from(slideshow.querySelectorAll("[data-hero-slide]"));
    const dots=Array.from(slideshow.querySelectorAll("[data-hero-dot]"));
    const prev=slideshow.querySelector("[data-hero-prev]");
    const next=slideshow.querySelector("[data-hero-next]");
    const pauseButton=slideshow.querySelector("[data-hero-pause]");
    const currentLabel=slideshow.querySelector("[data-hero-label]");
    const currentNumber=slideshow.querySelector("[data-hero-current]");
    const reduced=window.matchMedia("(prefers-reduced-motion: reduce)");
    const saveData=Boolean(navigator.connection?.saveData);
    const interval=Number(slideshow.dataset.interval)||30000;
    let active=0;
    let pausedByUser=reduced.matches;
    let hovering=false;
    let focusInside=false;
    let timer=null;
    let deadline=0;
    let remaining=interval;

    const canAdvance=()=>!pausedByUser&&!hovering&&!focusInside&&!document.hidden;
    const clearClock=(preserve=true)=>{
      if(timer!==null){
        window.clearTimeout(timer);
        timer=null;
        if(preserve)remaining=Math.max(10,deadline-performance.now());
      }
    };
    const primeNext=()=>{
      if(saveData)return;
      const img=slides[(active+1)%slides.length]?.querySelector("img");
      if(img&&img.loading==="lazy")img.loading="eager";
    };
    const drawPauseButton=()=>{
      if(!pauseButton)return;
      pauseButton.textContent=pausedByUser?"Resume":"Pause";
      pauseButton.setAttribute("aria-label",pausedByUser?"Resume automatic slideshow":"Pause automatic slideshow");
      pauseButton.setAttribute("aria-pressed",String(pausedByUser));
      slideshow.classList.toggle("is-paused",pausedByUser||hovering||focusInside||document.hidden);
    };
    const showSlide=index=>{
      active=(index+slides.length)%slides.length;
      slides.forEach((slide,i)=>{
        const selected=i===active;
        slide.classList.toggle("is-active",selected);
        slide.setAttribute("aria-hidden",String(!selected));
        slide.inert=!selected;
      });
      dots.forEach((dot,i)=>{
        const selected=i===active;
        dot.classList.toggle("is-active",selected);
        dot.setAttribute("aria-pressed",String(selected));
        dot.setAttribute("aria-current",selected?"true":"false");
      });
      if(currentNumber)currentNumber.textContent=String(active+1).padStart(2,"0");
      if(currentLabel)currentLabel.textContent=slides[active]?.getAttribute("aria-label")?.split(": ").slice(1).join(": ")||"";
      primeNext();
    };
    const schedule=()=>{
      clearClock(false);
      drawPauseButton();
      if(!canAdvance()||slides.length<2)return;
      deadline=performance.now()+remaining;
      timer=window.setTimeout(()=>{
        timer=null;
        remaining=interval;
        showSlide(active+1);
        schedule();
      },remaining);
    };
    const resetAndShow=index=>{
      clearClock(false);
      remaining=interval;
      showSlide(index);
      schedule();
    };
    const temporarilyPause=()=>{
      clearClock(true);
      drawPauseButton();
    };
    prev?.addEventListener("click",()=>resetAndShow(active-1));
    next?.addEventListener("click",()=>resetAndShow(active+1));
    dots.forEach((dot,i)=>dot.addEventListener("click",()=>resetAndShow(i)));
    pauseButton?.addEventListener("click",()=>{
      if(!pausedByUser){clearClock(true);pausedByUser=true;}
      else{pausedByUser=false;}
      schedule();
    });
    slideshow.addEventListener("mouseenter",()=>{hovering=true;temporarilyPause();});
    slideshow.addEventListener("mouseleave",()=>{hovering=false;schedule();});
    slideshow.addEventListener("focusin",()=>{focusInside=true;temporarilyPause();});
    slideshow.addEventListener("focusout",event=>{
      if(!slideshow.contains(event.relatedTarget)){focusInside=false;schedule();}
    });
    document.addEventListener("visibilitychange",()=>{
      if(document.hidden)temporarilyPause();
      else schedule();
    });
    if(typeof reduced.addEventListener==="function")reduced.addEventListener("change",event=>{
      if(event.matches){pausedByUser=true;clearClock(true);}
      schedule();
    });
    slides.forEach(slide=>{
      const img=slide.querySelector("img");
      if(img)img.addEventListener("error",()=>{
        if(!img.dataset.fallback){img.dataset.fallback="1";img.src="/assets/public-about-education.webp";}
      });
    });
    showSlide(0);
    drawPauseButton();
    schedule();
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