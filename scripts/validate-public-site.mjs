// CI-only validation of the Edusentia public website's published static assets.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const root=path.resolve("public-site");
const read=file=>fs.readFileSync(path.join(root,file),"utf8");
const pages=["index.html","security.html","privacy.html","404.html"];
for(const filename of pages){
  const source=read(filename);
  assert.match(source,/<!doctype html>/i,filename+" must be HTML5");
  assert.match(source,/name="viewport"/,filename+" missing mobile viewport");
  assert.match(source,/<main[^>]*id="main"|<main /,filename+" missing landmark");
  assert.match(source,/Edusentia/i,filename+" missing brand identity");
  assert.doesNotMatch(source,/\b(lorem ipsum|REPLACE_ME|TBD)\b/i,filename+" contains unfinished copy");
}
for(const filename of ["index.html","security.html","privacy.html"]){
  const source=read(filename);
  assert.match(source,/class="menu-button"/);
  assert.match(source,/id="main-menu"/);
  assert.match(source,/href="https:\/\/app\.edusentia\.com\//);
  assert.match(source,/href="https:\/\/verify\.edusentia\.com\//);
  assert.match(source,/href="\/security\.html"/);
  assert.match(source,/href="\/privacy\.html"/);
  assert.match(source,/src="\/site\.js\?v=20261130-feature-spacing-v2"/);
  assert.match(source,/src="\/chat-assistant\.js\?v=20261130-feature-spacing-v2"/);
  assert.match(source,/href="\/styles\.css\?v=20261130-feature-spacing-v2"/);
}
const home=read("index.html");
for(const anchor of ["platform","solutions","for-schools","teacher-planning","security","how-it-works","plans","contact"]){
  assert.match(home,new RegExp('id="'+anchor+'"'),"missing "+anchor+" section");
}
for(const asset of ["assets/edusentia-mark.svg","assets/public-about-education.webp"]){
  const location=path.join(root,asset);
  assert.ok(fs.existsSync(location),"missing deploy asset "+asset);
  assert.ok(fs.statSync(location).size>50,"invalid asset "+asset);
}
for(const filename of ["styles.css","site.js","chat-assistant.js","robots.txt","sitemap.xml","_headers","_redirects"]){
  assert.ok(fs.statSync(path.join(root,filename)).size>0,"missing "+filename);
}
new vm.Script(read("site.js"),{filename:"site.js"});
new vm.Script(read("chat-assistant.js"),{filename:"chat-assistant.js"});
const css=read("styles.css");
assert.match(css,/@media\(max-width:710px\)/);
assert.match(css, /prefers-reduced-motion/);
assert.match(home,/rel="noopener noreferrer"/);
assert.doesNotMatch(home,/(?:\$|GHS)\s*\d{2,}/,"do not publish unapproved prices");
assert.match(read("_headers"),/Content-Security-Policy:/);
assert.match(read("_headers"),/frame-ancestors 'none'/);
assert.match(read("_redirects"),/www\.edusentia\.com\/\*/);
assert.match(read("robots.txt"),/Sitemap: https:\/\/edusentia\.com\/sitemap\.xml/);
assert.match(read("privacy.html"),/questions and answers are processed in your browser/);
// The new role explorer and teaching story must remain usable without
// third-party scripts, unverified product claims, or exposing student data.
const roles=["leadership","teachers","accounts","families"];
for(const role of roles){
  assert.match(home,new RegExp('role="tab"[^>]+id="role-'+role+'"[^>]+aria-controls="role-panel-'+role+'"'),
    "missing accessible tab for "+role);
  assert.match(home,new RegExp('id="role-panel-'+role+'"[^>]+role="tabpanel"[^>]+aria-labelledby="role-'+role+'"'),
    "missing associated panel for "+role);
  assert.match(home,new RegExp('data-audience-tab="'+role+'"'),"missing role switcher "+role);
  assert.match(home,new RegExp('data-audience-panel="'+role+'"'),"missing panel "+role);
}
assert.match(home,/id="teacher-planning"/);
assert.match(home,/Teacher Planning Library/);
assert.match(home,/Scheme of learning/);
assert.match(home,/Weekly teaching plans/);
const slideNames=["overview","teacher-planning","academic-records","finance-communication","trusted-verification"];
assert.match(home,/class="hero hero-slideshow"/);
assert.match(home,/data-hero-slideshow data-interval="30000"/);
assert.equal((home.match(/class="hero-feature-slide(?: is-active)?"/g)||[]).length,5,"exactly five feature slides required");
assert.equal((home.match(/data-hero-dot="\d"/g)||[]).length,5,"exactly five manual slide selectors required");
for(let i=0;i<slideNames.length;i++){
  const name=slideNames[i];
  assert.match(home,new RegExp('src="/assets/hero-'+name+'\\.webp"'));
  assert.match(home,new RegExp('data-hero-slide="'+i+'"'));
  const image=path.join(root,"assets","hero-"+name+".webp");
  assert.ok(fs.existsSync(image),"missing generated slide: "+name);
  const size=fs.statSync(image).size;
  assert.ok(size>20000&&size<2100000,"invalid slide image size: "+name+" ("+size+")");
}
assert.match(home,/data-hero-prev/);
assert.match(home,/data-hero-next/);
assert.match(home,/data-hero-pause/);
assert.doesNotMatch(home,/class="hero-slide-count"|data-hero-current|data-hero-label/,"remove visible slide number and label");
assert.doesNotMatch(read("site.js"),/currentNumber|currentLabel|data-hero-current|data-hero-label/,"remove unused slide counter code");
assert.doesNotMatch(css,/\.hero-slide-count/,"remove unused slide counter CSS");
assert.match(css,/\.hero-feature-controls\{position:relative/,"slideshow controls must follow slide content in document flow");
assert.match(css,/\.hero-feature-slide\.is-active\{position:relative/,"active slide should size slideshow around content");
assert.match(css,/\.hero-feature-bottom\{position:relative/,"footer must not overlap slide content");

assert.match(home,/class="hero-feature-tags"/);
assert.match(home,/Verify a document/);
assert.match(home,/Teacher Planning Library/);
assert.doesNotMatch(home,/<video\b|data-hero-video|Edusentia in motion|8-second visual story/i,
  "video hero and caption must be removed");
assert.doesNotMatch(home,/class="floating-contact"/,"chat assistant replaces old floating shortcut");
assert.match(home,/href="https:\/\/wa\.me\/233240240898/,"WhatsApp contact must stay functional");
assert.match(home,/role="img" aria-label="Illustrative role-based school management interface/);
assert.match(read("site.js"),/ArrowRight/);
assert.match(read("site.js"),/ArrowLeft/);
assert.match(read("site.js"),/aria-selected/);
assert.match(read("styles.css"),/\.audience-panel\[hidden\]\{display:none!important\}/);
assert.match(read("styles.css"),/\.planning-spotlight\{/);
assert.match(css,/\.hero-feature-track\{position:relative/);
assert.match(css,/\.hero-feature-slide\{position:absolute/);
assert.match(css,/\.hero-slide-pagination\{position:absolute/);
assert.match(css,/@media\(max-width:710px\)/);
assert.match(css,/\.ed-chat\{position:fixed/);
assert.match(read("_headers"),/\/\*\.css\n  Cache-Control: public, max-age=0, must-revalidate/);
assert.match(read("_headers"),/\/\*\.js\n  Cache-Control: public, max-age=0, must-revalidate/);
assert.match(read("chat-assistant.js"),/getComputedStyle\(root\).position!=="fixed"/);
assert.match(read("styles.css"),/\.ed-chat-panel\{/);
assert.match(read("styles.css"),/\.ed-chat-panel\[hidden\]/);
for(const page of ["privacy.html","security.html"]){
  const source=read(page);
  assert.match(source,/href="\/#for-schools"/,"secondary page missing school role navigation");
  assert.match(source,/href="\/#contact"/,"secondary page missing contact navigation");
}
// A calm accessible slideshow with 30-second rotation and full manual control.
assert.ok(fs.existsSync("scripts/build-public-slideshow.sh"),"missing slideshow image generator");
assert.match(read("site.js"),/Number\(slideshow\.dataset\.interval\)\|\|30000/);
assert.match(read("site.js"),/window\.setTimeout/);
assert.match(read("site.js"),/prefers-reduced-motion: reduce/);
assert.match(read("site.js"),/data-hero-next/);
assert.match(read("site.js"),/data-hero-prev/);
assert.match(read("site.js"),/data-hero-pause/);
assert.match(read("site.js"),/visibilitychange/);
assert.match(read("site.js"),/slide\.inert=!selected/);
assert.doesNotMatch(read("site.js"),/heroVideo|heroMotionButton|video\.play\(/);
assert.match(read("chat-assistant.js"),/Automated Edusentia website guide/);
assert.match(read("chat-assistant.js"),/automated and cannot connect you to a live agent/);
assert.match(read("chat-assistant.js"),/https:\/\/wa\.me\/233240240898/);
assert.match(read("chat-assistant.js"),/role="dialog"/);
assert.match(read("chat-assistant.js"),/aria-live="polite"/);
assert.match(read("chat-assistant.js"),/bubble\.textContent=message/);
assert.doesNotMatch(read("chat-assistant.js"),/\bfetch\(|localStorage|sessionStorage|XMLHttpRequest|WebSocket|api\.openai/i,
  "public chat must not send or persist user input");
assert.doesNotMatch(home,/edura\.io|14.day trial|\bschools in \d+ countries\b|live chat with an agent/i,
  "do not copy competitors or invent marketing claims");
console.log("Edusentia public-site validation passed: 4 pages, 5 high-resolution slideshow images, 30-second transitions, automated chat, accessibility and security checks.");

const demo=read("demo/index.html");
assert.match(home, /<nav[^>]+id="main-menu"[^>]*>[\s\S]*?href="\/demo\/"[^>]*>[^\n]*Demo Play/);
assert.match(demo, /connect-src 'none'/);
assert.match(demo, /script-src 'sha256-/);
assert.doesNotMatch(demo, /script-src[^;]*'unsafe-inline'/);
assert.match(demo, /Sunridge Academy/);
// Demo Play shares one document across the lobby and all six role routes.
// Its offline policy only allows embedded images and blob URLs.
const demoHead=demo.split("</head>",1)[0];
const demoMark=fs.readFileSync(path.join(root,"assets/edusentia-mark.svg")).toString("base64");
assert.ok(demoHead.includes(`<link rel="icon" type="image/svg+xml" sizes="any" href="data:image/svg+xml;base64,${demoMark}">`),
  "Demo Play must embed the current Edusentia favicon");
assert.match(demoHead,/img-src [^;]*data:/,"Demo Play must allow its embedded favicon");

const requests=[...home.matchAll(/<a [^>]*href="([^"]+)"[^>]*>Request a (demonstration|Teacher Library demo)/g)];
assert.equal(requests.length,3);
for(const [,url,label] of requests)assert.equal(url,label==="demonstration"?"/demo/":"/demo/?view=teacher-library");
assert.ok(demo.includes('href="https://app.edusentia.com/?register=school" target="_blank" rel="noopener noreferrer">Go onboard live</a>'));
assert.ok(read("chat-assistant.js").includes('url:"/demo/",link:"Request a demonstration"'));
