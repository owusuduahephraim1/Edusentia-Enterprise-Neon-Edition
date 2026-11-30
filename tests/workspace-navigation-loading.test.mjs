import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const read=p=>fs.readFileSync(p,"utf8");

test("all school navigation paths display the same inline content-area skeleton",()=>{
  const shell=read("frontend/app.js");
  const css=read("frontend/style.css");
  const index=read("frontend/index.html");
  const worker=read("frontend/service-worker.js");

  assert.match(shell,/function showWorkspaceNavigationLoading\(label,subtitle=""\)/);
  assert.match(shell,/content\.innerHTML='<div class="page-head eds-loading-pagehead"/);
  assert.match(shell,/loading\("Loading "\+name,\{layout:"page"\}\)/);
  assert.match(shell,/showWorkspaceNavigationLoading\(item\.label,item\.subtitle\)/);
  assert.match(shell,/showWorkspaceNavigationLoading\(item\.label\)/);
  assert.match(shell,/showWorkspaceNavigationLoading\(external\.label\)/);
  assert.match(shell,/setBusy\(true\);\s*showWorkspaceNavigationLoading/);
  assert.match(shell,/\s*const external=externalNavForCurrentSession\(id\)/);
  assert.match(shell,/aria-live="polite"/);
  assert.match(shell,/eds-loading-records/);
  assert.match(css,/\.eds-loading--page\{min-height/);
  assert.match(css,/\.eds-loading-records\{margin-top/);
  assert.match(css,/\.content\[aria-busy="true"\]::before/);
  assert.match(css,/@media\(prefers-reduced-motion:reduce\)/);
  assert.match(css,/animation:none!important/);
  assert.match(index,/app\.js\?v=20261130-navloading-v2/);
  assert.match(worker,/app\.js\?v=20261130-navloading-v2/);
  assert.match(index,/class="loader-shell"/,"existing startup remains separate");
  assert.doesNotMatch(css.slice(css.indexOf("/* All school navigation"),css.indexOf("@media(max-width:850px)")),
    /edusentia-loading-workspace\.svg|loader-education-bg\.svg/,"workspaces must not reuse the startup image");
});

test("shared loading markup is readable, escaped, and has structural placeholders only for page states",()=>{
  const shell=read("frontend/app.js");
  const start=shell.indexOf('  function loading(label="Loading records",options={}){');
  const end=shell.indexOf('  function showWorkspaceNavigationLoading',start);
  assert.ok(start>=0 && end>start,"shared loading helper must be stable");
  const source=shell.slice(start,end);
  const escapeHtml=value=>String(value??"").replace(/&/g,"&amp;")
    .replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
  const create=vm.runInNewContext('(function(){'+source+'return loading;})()', {escapeHtml});

  const page=create("Loading Teacher Library",{layout:"page"});
  const inline=create("Loading students");
  assert.match(page,/role="status"/);
  assert.match(page,/aria-live="polite"/);
  assert.match(page,/eds-loading--page/);
  assert.match(page,/eds-loading-skeleton/);
  assert.match(page,/eds-loading-records/);
  assert.match(page,/Loading Teacher Library/);
  assert.doesNotMatch(inline,/eds-loading-records|eds-loading-skeleton/);
  assert.match(inline,/role="status"/);
  const unsafe=create('<img src=x onerror=alert(1)>');
  assert.doesNotMatch(unsafe,/<img/);
  assert.match(unsafe,/&lt;img/);
});
