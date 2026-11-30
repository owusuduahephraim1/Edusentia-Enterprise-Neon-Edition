import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read=file=>fs.readFileSync(file,"utf8");

test("startup loader retains Edusentia identity and working progress ring without blurry background",()=>{
  const index=read("frontend/index.html");
  const css=read("frontend/style.css");
  const sw=read("frontend/service-worker.js");
  const svg="frontend/assets/edusentia-loading-workspace.svg";

  assert.match(index,/rel="preload" as="image" href="assets\/edusentia-loading-workspace\.svg"/);
  assert.match(index,/class="loader-shell"/);
  assert.match(index,/class="loader-brand"/);
  assert.match(index,/class="loader-content"/);
  assert.match(index,/class="loader-visual"/);
  assert.match(index,/Education,/);
  assert.match(index,/intelligently connected/);
  assert.match(index,/class="windows11-progress-ring"/);
  assert.match(index,/<circle cx="22" cy="22" r="17"><\/circle>/);
  assert.match(index,/data-school-logo/);
  assert.doesNotMatch(index,/windows-loader-spinner/);
  assert.doesNotMatch(index,/loader-education-bg\.svg/);

  assert.match(css,/\.loader-screen\{position:fixed/);
  assert.match(css,/\.loader-shell\{[^}]*grid-template-columns:/);
  assert.match(css,/\.loader-brand img\{width:76px;height:76px/);
  assert.match(css,/\.loader-visual img\{[^}]*object-fit:contain;filter:none/);
  assert.match(css,/\.windows11-progress-ring\{display:block;width:40px;height:40px\}/);
  assert.match(css,/\.windows11-progress-ring svg\{[^}]*animation:windows11-progress-spin 1\.05s linear infinite/);
  assert.match(css,/\.windows11-progress-ring circle\{[^}]*stroke-dasharray:38 69/);
  assert.match(css,/@keyframes windows11-progress-spin\{to\{transform:rotate\(360deg\)\}\}/);
  assert.match(css,/@media\(max-width:850px\)/);
  assert.match(css,/@media\(max-width:520px\)/);
  assert.doesNotMatch(css,/url\("assets\/loader-education-bg\.svg"\)/);
  const loaderCss=css.slice(css.indexOf(".loader-screen{"),css.indexOf(".auth-view,.standalone-view"));
  assert.doesNotMatch(loaderCss,/backdrop-filter/,"The loading screen must not apply a blur");

  assert.match(sw,/\.\/assets\/edusentia-loading-workspace\.svg/);
  assert.doesNotMatch(sw,/\.\/assets\/loader-education-bg\.svg/);
  assert.ok(fs.existsSync(svg),"new education illustration must exist");
  assert.ok(fs.statSync(svg).size<30_000,"new vector illustration must stay lightweight");
  assert.match(read(svg),/Connected academic workspace/);
});

test("one loading helper serves Teacher Library and all shell workspaces",()=>{
  const index=read("frontend/index.html");
  const shell=read("frontend/app.js");
  const parity=read("frontend/parity-common.js");
  const teacher=read("frontend/teacher-planning-library.js");
  const teacherCSS=read("frontend/teacher-planning-library.css");
  const css=read("frontend/style.css");
  const sw=read("frontend/service-worker.js");

  assert.match(shell,/function loading\(label="Loading records",options=\{\}\)/);
  assert.match(shell,/eds-loading--page/);
  assert.match(shell,/eds-loading-skeleton/);
  assert.match(shell,/role="status"/);
  assert.match(parity,/registerView,api,certified,certifiedAllRows,role,esc,status,formatDate,formatDateTime,formatAmount,loading/);
  assert.match(teacher,/loading\("Loading curriculum and planning records",\{layout:"page"\}\)/);
  assert.doesNotMatch(teacher,/teacher-library-loading-stage/);
  assert.doesNotMatch(teacherCSS,/teacher-library-loading-stage/);
  assert.match(css,/\.eds-loading\{display:grid/);
  assert.match(css,/\.eds-loading--page\{/);
  assert.match(css,/\.eds-loading-skeleton\{display:grid/);
  assert.match(index,/app\.js\?v=20261130-unified-loader/);
  assert.match(index,/teacher-planning-library\.js\?v=20261130-unified-loader/);
  assert.match(index,/teacher-planning-library\.css\?v=20261130-unified-loader/);
  assert.match(sw,/app\.js\?v=20261130-unified-loader/);
  assert.match(sw,/teacher-planning-library\.js\?v=20261130-unified-loader/);
  assert.match(sw,/teacher-planning-library\.css\?v=20261130-unified-loader/);
});
