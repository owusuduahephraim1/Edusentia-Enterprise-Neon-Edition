// Render the actual Edusentia marketing homepage in headless Chrome and
// verify the full-width slideshow, controls, images and chat at desktop and mobile sizes.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import {spawn,spawnSync} from "node:child_process";

const root=path.resolve("public-site");
const app=fs.readFileSync(path.join(root,"index.html"),"utf8");
const mime={
 ".html":"text/html; charset=utf-8",".css":"text/css; charset=utf-8",
 ".js":"application/javascript; charset=utf-8",".svg":"image/svg+xml",
 ".webp":"image/webp",".mp4":"video/mp4",".png":"image/png",
 ".ico":"image/x-icon"
};
const browser=["google-chrome","google-chrome-stable","chromium","chromium-browser"]
  .find(bin=>spawnSync("which",[bin],{encoding:"utf8"}).status===0);
assert.ok(browser,"headless Chrome/Chromium is required for visual smoke tests");

const probe=String.raw`
<script>
(() => {
  window.addEventListener("load",() => setTimeout(() => {
    const hero=document.querySelector("[data-hero-slideshow]");
    const slides=Array.from(document.querySelectorAll("[data-hero-slide]"));
    const dots=Array.from(document.querySelectorAll("[data-hero-dot]"));
    const next=document.querySelector("[data-hero-next]");
    const prev=document.querySelector("[data-hero-prev]");
    const pause=document.querySelector("[data-hero-pause]");
    const chat=document.querySelector(".ed-chat");
    const launcher=document.querySelector(".ed-chat-launch");
    const failures=[];
    const check=(value,name)=>{if(!value)failures.push(name);};
    const hr=hero?.getBoundingClientRect();
    const active=slides[0]?.getBoundingClientRect();
    const cr=launcher?.getBoundingClientRect();
    check(Boolean(hero&&slides.length===5&&dots.length===5&&next&&prev&&pause),"slideshow-elements");
    check(Boolean(hr&&hr.width>=innerWidth-5&&hr.height>=680),"hero-not-full-width");
    check(Boolean(active&&active.width>=innerWidth-5),"slide-not-full-width");
    const openingImage=slides[0]?.querySelector("img");
    check(Boolean(openingImage?.complete&&openingImage.naturalWidth>0&&openingImage.naturalHeight>0),
      "opening-hero-image-is-not-decodable");
    check(hero?.dataset.interval==="30000","invalid-timing");
    // Verify the divider, navigation and footer stay physically below the
    // chips and action buttons for every story, not just the opening slide.
    const controls=hero?.querySelector(".hero-feature-controls");
    const footer=hero?.querySelector(".hero-feature-bottom");
    check(!hero?.querySelector(".hero-slide-count"),"obsolete-slide-counter-present");
    check(!hero?.textContent?.includes("/ 05"),"obsolete-slide-label-present");
    check(Boolean(controls&&getComputedStyle(controls).position==="relative"),"controls-not-in-flow");
    for(let i=0;i<slides.length;i++){
      dots[i]?.click();
      const current=slides[i];
      const tags=current?.querySelector(".hero-feature-tags")?.getBoundingClientRect();
      const actions=current?.querySelector(".hero-feature-actions")?.getBoundingClientRect();
      const navigation=controls?.getBoundingClientRect();
      const foot=footer?.getBoundingClientRect();
      check(Boolean(tags&&actions&&navigation&&foot),"missing-layout-elements-"+i);
      check(Boolean(tags&&navigation&&navigation.top>tags.bottom+12),"divider-crosses-chips-"+i);
      check(Boolean(actions&&navigation&&navigation.top>actions.bottom+12),"navigation-crosses-buttons-"+i);
      check(Boolean(foot&&navigation&&foot.top>=navigation.bottom-2),"footer-overlaps-navigation-"+i);
      check(current?.classList.contains("is-active"),"navigation-broken-on-slide-"+i);
    }
    dots[0]?.click();

    check(!document.querySelector("video"),"legacy-video-present");
    check(!hero?.textContent?.includes("Edusentia in motion"),"legacy-caption-present");
    check(Boolean(chat&&getComputedStyle(chat).position==="fixed"),"chat-not-fixed");
    check(Boolean(cr&&cr.right<=innerWidth+4&&cr.bottom<=innerHeight+4&&cr.width>=48),"chat-out-of-viewport");
    check(slides[0]?.classList.contains("is-active"),"initial-slide-not-active");
    next?.click();
    check(slides[1]?.classList.contains("is-active"),"next-does-not-navigate");
    check(dots[1]?.getAttribute("aria-pressed")==="true","dot-not-synced");
    prev?.click();
    check(slides[0]?.classList.contains("is-active"),"previous-does-not-navigate");
    dots[4]?.click();
    check(slides[4]?.classList.contains("is-active"),"direct-dot-navigation-broken");
    pause?.click();
    check(pause?.getAttribute("aria-pressed")==="true","pause-does-not-work");

    // Regression coverage for the role explorer that appears beneath the
    // slideshow. Switching tabs must reveal the right panel and conceal others.
    const teacherTab=document.querySelector('[data-audience-tab="teachers"]');
    const leadershipTab=document.querySelector('[data-audience-tab="leadership"]');
    const teacherPanel=document.querySelector('[data-audience-panel="teachers"]');
    const leadershipPanel=document.querySelector('[data-audience-panel="leadership"]');
    check(Boolean(teacherTab&&leadershipTab&&teacherPanel&&leadershipPanel),"role-explorer-missing");
    teacherTab?.click();
    check(teacherTab?.getAttribute("aria-selected")==="true"&&teacherPanel?.hidden===false,
      "teacher-role-tab-not-switching");
    check(Boolean(leadershipPanel?.hidden),"leadership-panel-remains-visible");
    leadershipTab?.click();
    check(leadershipTab?.getAttribute("aria-selected")==="true"&&leadershipPanel?.hidden===false,
      "leadership-role-not-restored");
    // Chat must open as an in-viewport panel, answer a published FAQ and
    // close without obscuring or disturbing the homepage.
    launcher?.click();
    const chatPanel=document.querySelector("#ed-chat-panel");
    const chatRect=chatPanel?.getBoundingClientRect();
    check(chatPanel?.hidden===false,"chat-not-opening");
    check(Boolean(chatRect&&chatRect.left>=-4&&chatRect.right<=innerWidth+4&&
      chatRect.top>=-4&&chatRect.bottom<=innerHeight+4),"chat-panel-out-of-viewport");
    check(Boolean(chatPanel&&getComputedStyle(chatPanel).position==="absolute"),
      "chat-panel-not-anchored-to-launcher");
    document.querySelector('[data-ed-chat-topic="How does teacher lesson planning work?"]')?.click();
    check(Boolean(document.querySelector("[data-ed-chat-log]")?.textContent?.includes("Teacher Planning Library")),
      "chat-knowledge-answer-not-rendered");
    document.querySelector("[data-ed-chat-close]")?.click();
    check(chatPanel?.hidden===true&&launcher?.getAttribute("aria-expanded")==="false",
      "chat-not-closing");
    const status=failures.length?"FAIL-"+failures.join("-"):"PASS";
    document.body.setAttribute("data-visual-qa",status);
  },250),{once:true});
})();
</script>
`;
const html=app.replace("</body>",probe+"</body>");
const server=http.createServer((req,res)=>{
  const p=new URL(req.url||"/","http://localhost").pathname;
  const file=p==="/__visual"?"":path.resolve(root,"."+p);
  if(p==="/__visual"){
    res.writeHead(200,{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store"});
    res.end(html);return;
  }
  if(!file.startsWith(root+path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()){
    res.writeHead(404);res.end("Not found");return;
  }
  res.writeHead(200,{"Content-Type":mime[path.extname(file)]||"application/octet-stream","Cache-Control":"no-store"});
  fs.createReadStream(file).pipe(res);
});
const getDom=(url,viewport)=>new Promise((resolve,reject)=>{
  const child=spawn(browser,[
    "--headless=new","--no-sandbox","--disable-gpu","--disable-dev-shm-usage",
    "--no-first-run","--hide-scrollbars",
    "--window-size="+viewport,
    "--virtual-time-budget=3500","--dump-dom",url
  ],{stdio:["ignore","pipe","pipe"]});
  let stdout="",stderr="",finished=false;
  const timeout=setTimeout(()=>{child.kill("SIGKILL");},45000);
  child.stdout.on("data",d=>{stdout+=d.toString();});
  child.stderr.on("data",d=>{stderr+=d.toString().slice(-1600);});
  child.on("error",err=>{if(finished)return;finished=true;clearTimeout(timeout);reject(err);});
  child.on("close",code=>{
    if(finished)return;
    finished=true;clearTimeout(timeout);
    if(code!==0)reject(new Error("Chromium exited "+code+": "+stderr.slice(-900)));
    else resolve(stdout);
  });
});
try{
 await new Promise((res,rej)=>server.listen(0,"127.0.0.1",err=>err?rej(err):res()));
 const url="http://127.0.0.1:"+server.address().port+"/__visual";
 for(const size of ["1360,880","768,1024","390,844"]){
   const rendered=await getDom(url,size);
   const status=rendered.match(/data-visual-qa="([^"]+)"/)?.[1];
   assert.equal(status,"PASS","Failed "+size+" render: "+(status||"no visual QA result"));
   console.log("Edusentia public visual browser smoke passed: "+size);
 }
}finally{server.close();}
