import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const source=read("frontend/parity-enterprise-workspaces.js");
const render=source.slice(source.indexOf("async function renderUsers(){"),source.indexOf("async function createPrivacyRequest(){"));
const css=read("frontend/users-access-responsive-v1.css");
const html=read("frontend/index.html");
const sw=read("frontend/service-worker.js");
const liveAudit=read("scripts/verify-enterprise-ui-release-assets.mjs");
test("Create user is absent from loading banner and bound to final sticky-docked header only",()=>{
  const pending=render.indexOf("await Promise.all");
  assert(pending>0);
  assert.doesNotMatch(render.slice(0,pending),/id="userAdd"|id="userCredentials"/);
  assert.equal(render.split('id="userAdd"').length,2);
  assert.equal(render.split('id="userCredentials"').length,2);
  assert.match(render,/currentHeader=byId\("content"\)\.querySelector\(":scope > \.page-head"\)/);
  assert.match(render,/createAction=currentHeader\?\.querySelector\("#userAdd"\)/);
  assert.match(render,/credentialsAction=currentHeader\?\.querySelector\("#userCredentials"\)/);
  assert.match(render,/createAction\.addEventListener\("click",\(\)=>openUserEditor\(\)\)/);
  assert.match(render,/credentialsAction\.addEventListener\("click",openCredentialsWorkspace\)/);
  assert.doesNotMatch(render,/byId\("userAdd"\)\.onclick=/);
});
test("Existing creation, edit, password reset, credentials, and secure tenant routines preserved",()=>{
 for(const part of [
   'const openUserEditor=(id="")','"userForm"','"userSave"',
   'openUserPasswordReset','deleteUserAccount','renderRows',
   '"userSearch"','"userRoleFilter"','"userStatusFilter"',
   'adminUserManagement("reset_password"','adminUserManagement("delete"',
   'certified("list_profiles_with_access"'
 ])assert(render.includes(part),"Missing "+part);
 assert.match(render,/byId\("userResults"\)\.querySelectorAll\("\[data-user-edit\]"\)/);
 assert.match(render,/byId\("userDirectoryCount"\)\.textContent="Showing "/);
});
test("Directory alone uses vertical scrolling and responsive table-as-card layout",()=>{
 assert.match(css,/#userResults \.table-wrap\{/);
 assert.match(css,/overflow-x:hidden/);
 assert.match(css,/overflow-y:auto/);
 assert.match(css,/height:clamp\(360px,calc\(100dvh - 320px\),1300px\)/);
 assert.match(css,/#userResults table tbody > tr/);
 assert.match(css,/grid-template-areas:/);
 assert.match(css,/grid-area:actions/);
 assert.match(css,/grid-area:access/);
 assert.match(css,/@media\(max-width:780px\)/);
 assert.match(css,/@media\(max-width:450px\)/);
 assert.match(css,/\.eds-user-access-details/);
 assert.match(css,/\.eds-user-details-toggle/);
 assert.match(css,/eds-user-row-expanded/);
 assert.match(render,/data-user-toggle/);
 assert.match(render,/renderClassAccess/);
 assert.doesNotMatch(css,/#studentResults|#teacherResults|#reportResults|\.score-grid/);
});
test("Global school frontend and offline PWA expose matching versioned assets",()=>{
 const url="users-access-responsive-v1.css?v=20261215-users-directory-no-xscroll-v1";
 const script="parity-enterprise-workspaces.js?v=20261215-user-actions-responsive-v2";
 for(const asset of [url,script]){
   assert(html.includes(asset),"school UI missing "+asset);
   assert(sw.includes(asset),"offline school shell missing "+asset);
 }
 assert.match(html,/enterprise-sticky-headers-v8\.js/);
 assert.match(render,/class="panel eds-users-directory"/);
 assert.match(liveAudit,/"parity-enterprise-workspaces.js"/);
 assert.match(liveAudit,/"users-access-responsive-v1.css"/);
 assert.match(liveAudit,/async function verifyLive/);
});
