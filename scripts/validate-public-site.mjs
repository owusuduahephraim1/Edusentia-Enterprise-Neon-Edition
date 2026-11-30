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
  assert.match(source,/src="\/site\.js\?v=20261130-cinematic-v2"/);
  assert.match(source,/src="\/chat-assistant\.js\?v=20261130-cinematic-v2"/);
  assert.match(source,/href="\/styles\.css\?v=20261130-cinematic-v2"/);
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
assert.match(home,/class="hero hero-cinematic"/);
assert.match(home,/class="hero-backdrop"/);
assert.match(home,/class="hero-backdrop-shade"/);
assert.doesNotMatch(home,/class="hero-visual"/,"hero must not be confined to the former photo card");
assert.match(home,/data-hero-video muted loop playsinline preload="none"/);
assert.match(home,/data-src="\/assets\/edusentia-home-hero-cinematic\.mp4"/);
assert.match(home,/data-hero-motion-toggle/);
assert.doesNotMatch(home,/class="floating-contact"/,"chat assistant replaces old floating shortcut");
assert.match(home,/href="https:\/\/wa\.me\/233240240898/,"demonstration handoff must stay functional");
assert.match(home,/role="img" aria-label="Illustrative role-based school management interface/);
assert.match(read("site.js"),/ArrowRight/);
assert.match(read("site.js"),/ArrowLeft/);
assert.match(read("site.js"),/aria-selected/);
assert.match(read("styles.css"),/\.audience-panel\[hidden\]\{display:none!important\}/);
assert.match(read("styles.css"),/\.planning-spotlight\{/);
assert.match(read("styles.css"),/\.hero-motion-video\{/);
assert.match(css,/\.hero-cinematic \.hero-backdrop\{position:absolute/);
assert.match(css,/\.hero-cinematic \.hero-motion-poster,/);
assert.match(css,/\.hero-cinematic \.hero-motion-toggle\{/);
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
// The generated media is sourced from the public site's already-approved image.
// It must be present in the staged Pages output, silent and bounded in size.
const video=path.join(root,"assets/edusentia-home-hero-cinematic.mp4");
assert.ok(fs.existsSync(video),"missing generated Edusentia hero video");
const bytes=fs.statSync(video).size;
assert.ok(bytes>50000 && bytes<=3500000,"hero video exceeds performance budget");
assert.ok(fs.existsSync("scripts/build-public-hero-video.sh"),"missing original video build script");
assert.match(read("site.js"),/prefers-reduced-motion: reduce/);
assert.match(read("site.js"),/navigator\.connection\?\.saveData/);
assert.match(read("site.js"),/heroVideo\.pause\(\)/);
assert.match(read("site.js"),/data-hero-video/);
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
console.log("Edusentia public-site validation passed: 4 pages, hero motion video, automated chat, role explorer, accessible content and security checks.");
