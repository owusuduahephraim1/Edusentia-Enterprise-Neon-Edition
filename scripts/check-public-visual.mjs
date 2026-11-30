// Render the actual Edusentia marketing homepage in headless Chrome and
// verify the two specific reported regressions, at desktop and mobile sizes.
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
    const hero=document.querySelector(".hero-cinematic");
    const backdrop=document.querySelector(".hero-backdrop");
    const video=document.querySelector(".hero-motion-video");
    const toggle=document.querySelector("[data-hero-motion-toggle]");
    const chat=document.querySelector(".ed-chat");
    const launcher=document.querySelector(".ed-chat-launch");
    const failures=[];
    const check=(value,name)=>{if(!value)failures.push(name);};
    const hr=hero?.getBoundingClientRect(),br=backdrop?.getBoundingClientRect(),
      vr=video?.getBoundingClientRect(),cr=launcher?.getBoundingClientRect();
    check(Boolean(hero&&backdrop&&video&&toggle),"required-element-missing");
    check(Boolean(hr&&br&&br.width>=innerWidth-5&&br.height>=hr.height-5),"hero-not-full-width");
    check(Boolean(vr&&vr.width>=innerWidth-5),"video-not-full-width");
    check(Boolean(chat&&getComputedStyle(chat).position==="fixed"),"chat-not-fixed");
    check(Boolean(cr&&cr.right<=innerWidth+4&&cr.bottom<=innerHeight+4&&cr.width>=48),"chat-not-in-viewport");
    check(Boolean(toggle&&!toggle.hidden),"motion-control-missing");
    check(!document.querySelector(".hero-visual"),"legacy-tiny-photo-card");
    const status=failures.length?"FAIL-"+failures.join("-"):"PASS";
    document.body.setAttribute("data-visual-qa",status);
  },125),{once:true});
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
 for(const size of ["1360,880","390,844"]){
   const rendered=await getDom(url,size);
   const status=rendered.match(/data-visual-qa="([^"]+)"/)?.[1];
   assert.equal(status,"PASS","Failed "+size+" render: "+(status||"no visual QA result"));
   console.log("Edusentia public visual browser smoke passed: "+size);
 }
}finally{server.close();}
