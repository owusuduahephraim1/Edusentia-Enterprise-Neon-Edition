import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read=file=>fs.readFileSync(file,"utf8");

test("startup loader uses the current Windows 11 solid donut progress indicator",()=>{
  const index=read("frontend/index.html");
  const css=read("frontend/style.css");
  const sw=read("frontend/service-worker.js");
  const asset="frontend/assets/loader-education-bg.svg";

  assert.match(index,/rel="preload" as="image" href="assets\/loader-education-bg\.svg"/);
  assert.match(index,/class="loader-content"/);
  assert.match(index,/class="windows11-progress-ring"/);
  assert.match(index,/<circle cx="22" cy="22" r="17"><\/circle>/);
  assert.doesNotMatch(index,/windows-loader-spinner/);
  assert.doesNotMatch(index,/<i><\/i><i><\/i>/);

  assert.match(css,/\.loader-screen img\{width:118px;height:118px/);
  assert.match(css,/\.windows11-progress-ring\{display:block;width:40px;height:40px\}/);
  assert.match(css,/\.windows11-progress-ring svg\{[^}]*animation:windows11-progress-spin 1\.05s linear infinite/);
  assert.match(css,/\.windows11-progress-ring circle\{[^}]*stroke-linecap:round;stroke-dasharray:38 69/);
  assert.match(css,/@keyframes windows11-progress-spin\{to\{transform:rotate\(360deg\)\}\}/);
  assert.match(css,/@media\(prefers-reduced-motion:reduce\)[\s\S]*?\.windows11-progress-ring svg\{animation-duration:1\.05s!important;animation-iteration-count:infinite!important\}/);
  assert.match(css,/url\("assets\/loader-education-bg\.svg"\)/);
  assert.match(sw,/\.\/assets\/loader-education-bg\.svg/);

  assert.ok(fs.existsSync(asset),"loader background asset must exist");
  assert.ok(fs.statSync(asset).size < 40_000,"loader background must remain lightweight");
});

test("startup and Teacher Library loading states communicate the school's educational purpose",()=>{
  const index=read("frontend/index.html");
  const style=read("frontend/style.css");
  const library=read("frontend/teacher-planning-library.js");
  const libraryCss=read("frontend/teacher-planning-library.css");
  const sw=read("frontend/service-worker.js");

  assert.match(index,/Education, Intelligently Connected\\./);
  assert.match(index,/class="loader-title"/);
  assert.match(index,/class="loader-subtitle"/);
  assert.match(index,/aria-busy="true"/);
  // The existing institutional logo and the Windows donut are unchanged.
  assert.match(index,/<img data-school-logo/);
  assert.match(index,/class="windows11-progress-ring"/);
  assert.match(style,/\\.loader-content\\{[^}]*backdrop-filter:blur\\(14px\\)/);
  assert.match(style,/linear-gradient\\(110deg,rgba\\(239,247,255,\\.46\\)/);
  assert.doesNotMatch(style,/rgba\\(255,255,255,\\.94\\),rgba\\(232,242,255,\\.90\\)/);
  assert.match(style,/@media\\(max-width:600px\\)/);

  assert.match(library,/class="teacher-library-loading-stage"/);
  assert.match(library,/Preparing your teaching workspace/);
  assert.match(library,/Organizing schemes of learning, weekly plans, templates, and teaching resources/);
  assert.match(library,/loading\\("Loading curriculum and planning records"\\)/);
  assert.match(libraryCss,/\\.teacher-library-loading-stage\\{/);
  assert.match(libraryCss,/url\\("assets\\/loader-education-bg\\.svg"\\)/);
  assert.match(libraryCss,/@media\\(max-width:620px\\)/);
  assert.match(index,/teacher-planning-library\\.js\\?v=20261130-loader1/);
  assert.match(index,/teacher-planning-library\\.css\\?v=20261130-loader1/);
  assert.match(sw,/teacher-planning-library\\.js\\?v=20261130-loader1/);
  assert.match(sw,/teacher-planning-library\\.css\\?v=20261130-loader1/);
});
