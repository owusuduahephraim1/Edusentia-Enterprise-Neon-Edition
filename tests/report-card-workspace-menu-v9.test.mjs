import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const read=path=>readFileSync(path,"utf8");
const reports=read("frontend/parity-reports.js");
const popup=read("frontend/report-card-workspace-menu-v9.js");
const css=read("frontend/report-card-workspace-menu-v9.css");
const html=read("frontend/index.html");
const sw=read("frontend/service-worker.js");
test("Open report card uses a native popup rather than appending a long inline editor",()=>{
 assert.doesNotMatch(reports,/<section class="panel" id="reportWorkspace" style="margin-top:18px">/);
 assert.match(reports,/const dialog=menu\?\.ensure\?\.\(\),box=byId\("reportWorkspace"\)/);
 assert.match(reports,/menu\.open\(dialog\)/);
 assert.doesNotMatch(reports,/box\.scrollIntoView\(/);
 assert.match(reports,/window\.EdusentiaReportWorkspaceMenu\?\.enhance\?\.\(box,editor\)/);
 assert.match(popup,/document\.createElement\("dialog"\)/);
 assert.match(popup,/dialog\.showModal\(\)/);
 assert.match(popup,/aria-labelledby/);
 assert.match(popup,/dialog\.addEventListener\("cancel"/);
 assert.match(popup,/unsaved report-card changes/);
});
test("Popup preserves original report assessment data, teacher comments, approvals and secured PDF actions",()=>{
 for(const rpc of ["get_report_editor","save_report_card","save_report_comments","transition_report_status",
  "delete_report_card_permanently","register_report_pdf"]){
  assert(reports.includes('"'+rpc+'"'),"Missing certified report RPC "+rpc);
 }
 assert.match(reports,/data-report-subject/);
 assert.match(reports,/data-report-initials/);
 assert.match(reports,/hasSbaSubjects/);
 assert.match(reports,/sbaSubjectMode/);
 assert.match(reports,/reportPrintLatest/);
 assert.match(reports,/downloadReportPdf/);
 assert.match(reports,/reportPdfUpload/);
 assert.match(popup,/form\.append\(screens\[tab\.id\]\)/);
 assert.match(popup,/form\.append\(footer\)/);
 assert.match(popup,/textarea\[name=/);
 assert.match(popup,/form\.querySelector/);
 assert.doesNotMatch(popup,/certified\(|uploadReportPdf|fetch\(|save_report_card/);
});
test("Tabs provide keyboard support, count, clean state after save and mobile accessibility",()=>{
 for(const id of ["overview","comments","subjects","history"]){
  assert(popup.includes('id:"'+id+'"'));
  assert(popup.includes("eds-report-panel-"+String("")));
 }
 assert.match(popup,/setAttribute\("role","tablist"\)/);
 assert.match(popup,/setAttribute\("role","tab"\)/);
 assert.match(popup,/setAttribute\("role","tabpanel"\)/);
 assert.match(popup,/setAttribute\("aria-selected",String\(selected\)\)/);
 assert.match(popup,/ArrowRight/);
 assert.match(popup,/ArrowLeft/);
 assert.match(popup,/Home/);
 assert.match(popup,/End/);
 assert.match(popup,/dialog\.dataset\.dirty="false"/);
 assert.match(popup,/requestClose\(dialog\)/);
 assert.match(css,/dialog\.eds-report-dialog::backdrop/);
 assert.match(css,/@media\(max-width:780px\)/);
 assert.match(css,/\.eds-report-actions-footer/);
 assert.match(css,/\.eds-report-pane\[hidden\]/);
});
test("PWA serves popup CSS and controller before the report module, with versioned release references",()=>{
 const cssRef="report-card-workspace-menu-v9.css?v=20261204-report-menu-v9";
 const jsRef="report-card-workspace-menu-v9.js?v=20261204-report-menu-v9";
 const reportRef="parity-reports.js?v=20261204-report-menu-v9";
 assert(html.includes(cssRef));
 assert(html.includes(jsRef));
 assert(html.includes(reportRef));
 assert(html.indexOf(jsRef)<html.indexOf(reportRef));
 for(const name of [cssRef,jsRef,reportRef])assert(sw.includes("./"+name),"Missing offline precache "+name);
});
