import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const read=path=>fs.readFileSync(path,"utf8");
const source=read("frontend/official-report-card-template.js");
function engine(){
 const scope={window:{},URL};
 vm.runInNewContext(source,scope,{timeout:1000});
 return scope.window.EdusentiaReportTemplate;
}
test("Nipe Basic 1–6 uses the actual authenticated assigned A4 template, not default printed HTML",()=>{
 const html=read("frontend/index.html"),sw=read("frontend/service-worker.js"),reports=read("frontend/parity-reports.js");
 const versions={"parity-reports.js":"20261209-subject-cards-v10",
   "official-report-card-template.js":"20261203-pdfjs-recovery-v3"};
 for(const [file,revision] of Object.entries(versions)){
  assert.ok(html.includes(file+"?v="+revision),file+" must be served from its verified release");
  assert.ok(sw.includes("./"+file+"?v="+revision),file+" must be available in offline shell");
 }
 assert.match(reports,/assigned\.generate\(current,\{api:api\(\),certified,school:/);
 assert.match(reports,/frame\.src=previewUrl;frame\.hidden=false/);
 assert.match(source,/list_report_card_templates/);
 assert.match(source,/deps\.api\.downloadFile\(item\.storage_path\)/);
 assert.match(source,/pdfjs\.getDocument/);
 assert.match(source,/page\.render\(\{canvasContext:ctx,viewport\}\)/);
});
test("Class range selection follows Ghana Basic, JHS, Kindergarten and Nursery structures",()=>{
 const r=engine().rangeForClass;
 for(const c of ["Basic 1","Basic 3","Basic 6","Primary 4"])assert.equal(r(c),"basic_1_6",c);
 for(const c of ["Basic 7","Basic 9","JHS 1","JHS 3"])assert.equal(r(c),"basic_7_9",c);
 for(const c of ["Nursery 1","Nursery 2","KG 1","Kindergarten KG2"])assert.equal(r(c),"early_years",c);
 assert.equal(r(""),"");
});
test("Uploaded Nipe subjects match nine fixed rows and an optional extra row without dropping marks",()=>{
 const {canonicalSubjectRows,subjectKey}=engine();
 const names=["English Language","Mathematics","History","Religious & Moral Education (RME)","Computing (ICT)"];
 const records=names.map((subject_name,n)=>({subject_name,subject_id:String(n)}));
 const rows=canonicalSubjectRows(records);
 assert.equal(rows.length,9);
 for(const n of [0,1,2,3,5])assert(rows[n].record,rows[n].name);
 assert.equal(rows[4].record,null,"Science remains blank rather than inventing a zero");
 assert.equal(rows[8].record,null,"French remains blank rather than inventing a zero");
 assert.equal(subjectKey("Ghanaian Language (TWI)"),subjectKey("Twi"));
 assert.equal(subjectKey("Computing (ICT)"),subjectKey("ICT"));
 assert.equal(subjectKey("RME"),subjectKey("Religious and Moral Education"));
 assert.equal(canonicalSubjectRows([...records,{subject_id:"5",subject_name:"Robotics"}]).length,10);
 assert.throws(()=>canonicalSubjectRows([...records,{subject_id:"5",subject_name:"Robotics"},{subject_id:"6",subject_name:"Music"}]),/avoid omitted marks/);
});
test("SBA 40+40+20 components and the exam use stored weighted scores without double-scaling",()=>{
 const r=engine().classExam({
  components:[
   {code:"SBA1",weighted_score:17},{code:"SBA2",weighted_score:16},
   {code:"SBA3",weighted_score:9},{code:"EXAM",weighted_score:41}
  ]
 });
 assert.equal(r.classScore,"42");
 assert.equal(r.examScore,"41");
 const original=engine().classExam({components:[{code:"SBA",weighted_score:40},{code:"EXAM",weighted_score:0}]});
 assert.equal(original.classScore,"40");
 assert.equal(original.examScore,"0");
});
test("Official verification uses issued UUID only, canonical portal and school isolation",()=>{
 const {publicVerificationUrl}=engine();
 const token="6c622ff5-82a8-4db8-8c78-d441522a16f3";
 const url=new URL(publicVerificationUrl(token,{code:"NIS-000002"}));
 assert.equal(url.origin,"https://verify.edusentia.com");
 assert.equal(url.searchParams.get("verify"),token);
 assert.equal(url.searchParams.get("school"),"NIS-000002");
 assert.throws(()=>publicVerificationUrl("NIS-20262027-00000",{}),/valid verification token/);
 assert.match(source,/if\(published&&extra\.qr\)/);
 assert.match(source,/cover\(ctx,483\.6,424\.9,69,67/);
 assert.match(source,/cover\(ctx,218,505\.3,183,65\.2/);
 assert.match(source,/if\(finalized&&extra\.signature\)/);
 assert.match(source,/report\.id\?deps\.certified\("get_report_headteacher_signature"/);
 assert.match(source,/report\.id\?deps\.certified\("report_subject_positions"/);
 assert.match(source,/report\.id\?deps\.certified\("report_position"/);
});
test("No schema, score mutation or storage upload was introduced for report previews",()=>{
 assert.doesNotMatch(source,/\b(save_report_card|update_report_card|register_report_pdf|uploadReportPdf|fetch\s*\()/);
 assert.match(source,/No fabricated zero or failing grade for unrecorded work/);
 assert.match(source,/not match the approved Nipe Basic 1/);
 const reports=read("frontend/parity-reports.js");
 assert.match(reports,/get_report_editor/);
 assert.match(reports,/reportStudentPhotoDataUrl/,"Unassigned designs retain their historical built-in behavior");
});

test("Failed Print / Save PDF requests retain a visible explanatory window",()=>{
 const reports=read("frontend/parity-reports.js");
 assert.match(reports,/function reportPreviewWindow\(popup\)/);
 assert.match(reports,/function showReportPreviewProblem\(popup,message\)/);
 assert.match(reports,/showReportPreviewProblem\(popup,reason\)/);
 assert.match(reports,/window\.EdusentiaNotify\?\.\("Report PDF not generated"/);
 assert.doesNotMatch(reports,/popup\.close\(\)/);
 assert.doesNotMatch(reports,/popup\.location\.replace\(previewUrl\)/);
 assert.match(reports,/frame\.src=previewUrl;frame\.hidden=false/);
 assert.match(reports,/downloadBlob\(fileName,documentPdf,prepared\)/);
 assert.match(source,/const compact=all\.replace\(\/\[\^a-z0-9\]\/g,""\)/);
 assert.match(source,/nipeinternationalschool/);
});


test("Certified PDF.js initializes before the report template and can recover after a missing first load",()=>{
 const html=read("frontend/index.html"),sw=read("frontend/service-worker.js");
 const vendor='assets/vendor/pdfjs-3.11.174.min.js?v=20261203-pdfjs-recovery-v3';
 assert(html.includes(vendor));
 assert(html.indexOf(vendor)<html.indexOf('official-report-card-template.js?v=20261203-pdfjs-recovery-v3'));
 assert(sw.includes('"./'+vendor+'"'));
 assert.match(source,/function ensurePdfRenderer\(\)/);
 assert.match(source,/return Promise\.resolve\(window\.pdfjsLib\)/);
 assert.match(source,/source\.searchParams\.set\("recovery","1"\)/);
 assert.match(source,/element\.onload=\(\)=>/);
 assert.match(source,/element\.onerror=\(\)=>/);
 assert.match(source,/await ensurePdfRenderer\(\)/);
 assert.match(source,/You do not need to upload the report template again/);
 assert(!sw.includes('r || caches.match("./index.html")'),
   "JavaScript requests must never get the cached HTML shell");
 assert.match(sw,/if\(e\.request\.mode==="navigate"\)return await caches\.match\("\.\/index\.html"\)\|\|Response\.error\(\)/);
});
