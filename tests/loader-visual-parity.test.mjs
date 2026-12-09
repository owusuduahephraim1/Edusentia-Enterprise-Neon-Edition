import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read=file=>fs.readFileSync(file,"utf8");

test("startup splash uses supplied gradient and original E with animated centered spinner",()=>{
  const index=read("frontend/index.html");
  const css=read("frontend/style.css");
  const sw=read("frontend/service-worker.js");
  const mark=read("frontend/assets/edusentia-mark.svg");
  const image="frontend/assets/edusentia-startup-blue.avif";

  assert.ok(index.includes('href="assets/edusentia-startup-blue.avif" type="image/avif"'));
  assert.ok(index.includes('class="loader-shell"'));
  assert.ok(index.includes('class="loader-mark" src="assets/edusentia-mark.svg"'));
  assert.ok(index.includes('class="loader-spinner" role="status"'));
  assert.ok(index.includes('aria-label="Loading your secure school environment"'));
  assert.doesNotMatch(index,/class="loader-(?:brand|visual|title|content)"/);
  assert.doesNotMatch(index,/edusentia-loading-workspace\.svg/);
  assert.match(mark,/#105ED2/);
  assert.match(mark,/#072863/);
  assert.match(mark,/#00B552/);
  assert.match(mark,/M144 86h299l-40 75H134/);
  assert.ok(css.includes('background-image:url("assets/edusentia-startup-blue.avif")'));
  assert.match(css,/\.loader-screen\{position:fixed;inset:0/);
  assert.match(css,/\.loader-shell\{[^}]*flex-direction:column;[^}]*align-items:center/);
  assert.match(css,/\.loader-spinner\{[^}]*animation:edusentia-loader-spin 1s linear infinite/);
  assert.match(css,/@keyframes edusentia-loader-spin\{to\{transform:rotate\(360deg\)\}\}/);
  assert.match(css,/@media\(prefers-reduced-motion:reduce\)\{\.loader-spinner\{animation:none/);
  assert.doesNotMatch(css.slice(css.indexOf(".loader-screen{"),css.indexOf(".spinner{")),/backdrop-filter/);
  assert.ok(sw.includes("./assets/edusentia-startup-blue.avif"));
  assert.ok(sw.includes('edusentia-neon-v57-student-directory-full-height-v1'));
  assert.ok(fs.existsSync(image),"Bundled startup image must be locally available for offline PWA use");
  const binary=fs.readFileSync(image);
  assert.ok(binary.length>=3000&&binary.length<=20000,"Background must be lightweight");
  assert.equal(binary.subarray(4,12).toString("ascii"),"ftypavif");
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
  assert.match(index,/app\.js\?v=20261203-mobile-nav-v6/);
  assert.match(index,/teacher-planning-library\.js\?v=20261203-academic-roles-v3/);
  assert.match(index,/teacher-planning-library\.css\?v=20261130-unified-loader/);
  assert.match(sw,/app\.js\?v=20261203-mobile-nav-v6/);
  assert.match(index,/style\.css\?v=20261202-nursery-ui-v1/);
  assert.match(sw,/style\.css\?v=20261202-nursery-ui-v1/);
  assert.match(sw,/teacher-planning-library\.js\?v=20261203-academic-roles-v3/);
  assert.match(sw,/teacher-planning-library\.css\?v=20261130-unified-loader/);
  assert.match(index,/teacher-planning-pdf\.js\?v=20261202-weekly-days-v6/);
  assert.match(sw,/teacher-planning-pdf\.js\?v=20261202-weekly-days-v6/);
});
