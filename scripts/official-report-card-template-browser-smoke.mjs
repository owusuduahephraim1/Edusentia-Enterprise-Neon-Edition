// Verify the actual, already-staged PDF.js browser renderer in Chromium.
// Uses a disposable A4 PDF and synthetic learner, scores, token, signature.
// Does not load school files, use real credentials, contact Neon, or upload PDFs.
import assert from "node:assert/strict";
import {readFileSync,mkdirSync} from "node:fs";
import http from "node:http";
import path from "node:path";
import {chromium} from "playwright";

const frontend=path.resolve("frontend"),read=p=>readFileSync(path.join(frontend,p));
const UUID="11111111-1111-4111-8111-111111111111";
const TOKEN="6c622ff5-82a8-4db8-8c78-d441522a16f3";
const key="tenants/"+UUID+"/report-card-templates/basic_1_6/mock.pdf";
const signature=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL+SAAAAABJRU5ErkJggg==","base64");
function syntheticPdf(){
 const lines=[
  ["NIPE INTERNATIONAL SCHOOL",760],["Student Terminal Report",730],
  ["CLASS SCORE",692],["EXAMS SCORE",677],["GRADING SCALE",630],
  ["HOW TO READ YOUR REPORT",600],["Name",570],["Remarks",540]
 ];
 const commands=lines.map(([s,y])=>"BT /F1 12 Tf 40 "+y+" Td ("+s+") Tj ET").join("\n")+"\n";
 const parts=[];let size=0;const offsets=[0],encoder=new TextEncoder();
 const add=str=>{const b=encoder.encode(str);parts.push(b);size+=b.length};
 const obj=(n,value)=>{offsets[n]=size;add(n+" 0 obj\n"+value+"\nendobj\n")};
 add("%PDF-1.4\n");
 obj(1,"<< /Type /Catalog /Pages 2 0 R >>");
 obj(2,"<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
 obj(3,"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.32 841.92] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>");
 obj(4,"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
 obj(5,"<< /Length "+encoder.encode(commands).length+" >>\nstream\n"+commands+"endstream");
 const offset=size;add("xref\n0 6\n0000000000 65535 f \n");
 for(let i=1;i<=5;i++)add(String(offsets[i]).padStart(10,"0")+" 00000 n \n");
 add("trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n"+offset+"\n%%EOF\n");
 return Buffer.concat(parts.map(b=>Buffer.from(b)));
}
const pdf=syntheticPdf();
const pathAllowed=new Set(["assets/vendor/pdfjs-3.11.174.min.js","assets/vendor/pdfjs-3.11.174.worker.min.js",
 "assets/vendor/qrcode-1.0.0.min.js","official-report-card-template.js"]);
const fixture='<html><head><meta charset="utf-8"><title>Report layout fixture</title></head><body>'+
 '<main><h1>Protected Nipe report format test</h1><canvas id="reportPreview"></canvas></main>'+
 '<script src="/assets/vendor/pdfjs-3.11.174.min.js"></script>'+
 '<script src="/assets/vendor/qrcode-1.0.0.min.js"></script>'+
 '<script src="/official-report-card-template.js"></script></body></html>';
const server=http.createServer((req,res)=>{
 const requestPath=new URL(req.url,"http://localhost").pathname.slice(1);
 if(requestPath===""){res.writeHead(200,{"content-type":"text/html"});res.end(fixture);return}
 if(requestPath==="template.pdf"){res.writeHead(200,{"content-type":"application/pdf"});res.end(pdf);return}
 if(requestPath==="signature.png"){res.writeHead(200,{"content-type":"image/png"});res.end(signature);return}
 if(pathAllowed.has(requestPath)){
  res.writeHead(200,{"content-type":"text/javascript"});res.end(read(requestPath));return
 }
 res.writeHead(404);res.end();
});
await new Promise(ok=>server.listen(0,"127.0.0.1",ok));
const base="http://127.0.0.1:"+server.address().port;
const browser=await chromium.launch({headless:true});
try{
 mkdirSync("artifacts/nipe-report-template",{recursive:true});
 const page=await browser.newPage({viewport:{width:1420,height:1080},deviceScaleFactor:1});
 const errors=[];page.on("pageerror",e=>errors.push(String(e)));
 await page.goto(base,{waitUntil:"networkidle"});
 // Reproduce the reported real-user condition: the initial PDF.js global
 // is absent even though the uploaded school template is still assigned.
 assert.equal(await page.evaluate(()=>typeof window.pdfjsLib?.getDocument),"function");
 await page.evaluate(()=>{window.pdfjsLib=undefined});
 assert.equal(await page.evaluate(()=>Boolean(window.pdfjsLib)),false);
 const recoveryRequests=[];
 page.on("request",request=>{
  if(request.url().includes("pdfjs-3.11.174.min.js")&&request.url().includes("recovery=1"))
    recoveryRequests.push(request.url());
 });
 async function render(status){
  return page.evaluate(async({status,key,token})=>{
   const student={full_name:"Synthetic Learner",admission_no:"NIS-TEST-001",class_name:"Basic 3",
    academic_year_name:"2026/2027",term_name:"Term 1",next_term_begins:"2027-01-11"};
   const report={id:"22222222-2222-4222-8222-222222222222",status,
    report_number:"NIS-20262027-TEST-001",days_present:52,days_school_opened:61,
    attitude:"Very Good",conduct:"Good",interest:"Science",
    teacher_comment:"The learner is progressing steadily with active class participation.",
    head_comment:"Keep up the good work."};
   const subjects=[
    {subject_id:"01",subject_name:"English Language",result_id:"res1",total_score:81,grade:"2",remark:"Very Good",
     components:[{code:"SBA",weighted_score:39},{code:"EXAM",weighted_score:42}]},
    {subject_id:"02",subject_name:"Mathematics",result_id:null,total_score:0,grade:"9",remark:"Fail",components:[]},
    {subject_id:"03",subject_name:"Religious & Moral Education (RME)",result_id:"res2",total_score:74,grade:"3",remark:"Good",
     components:[{code:"SBA1",weighted_score:18},{code:"SBA2",weighted_score:16},{code:"EXAM",weighted_score:40}]}
   ];
   const data={report,student,subjects,publications:status==="published"?[{verification_token:token,published_at:"2026-12-03",revoked_at:null}]:[]};
   const deps={school:{name:"NIPE INTERNATIONAL SCHOOL",code:"NIS-000002"},
    api:{downloadFile:async path=>{
     const url=path===key?"/template.pdf":"/signature.png";
     const response=await fetch(url);if(!response.ok)throw Error("fixture missing");
     return response.blob();
    }},
    certified:async(name)=>{
     if(name==="list_report_card_templates")return [{active:true,range_key:"basic_1_6",mime_type:"application/pdf",storage_path:key}];
     if(name==="report_subject_positions")return [{subject_id:"01",position:2,participants:21},{subject_id:"03",position:4,participants:21}];
     if(name==="report_position")return {position:3,class_size:21};
     if(name==="report_promotion_canonical")return {next_class_name:"Basic 4"};
     if(name==="get_report_headteacher_signature")return {full_name:"Test Principal",signature_path:"tenants/test/principal-signatures/mock.png"};
     throw Error("Unexpected RPC "+name);
    }};
   const produced=await window.EdusentiaReportTemplate.generate(data,deps);
   if(!(produced instanceof Blob)||produced.type!=="application/pdf")throw Error("Expected PDF file");
   const bytes=new Uint8Array(await produced.arrayBuffer());
   const header=new TextDecoder().decode(bytes.slice(0,8));
   if(!header.startsWith("%PDF-1."))throw Error("Malformed PDF header");
   const doc=await window.pdfjsLib.getDocument({data:bytes}).promise;
   if(doc.numPages!==1)throw Error("Must be one A4 page");
   const a4=await doc.getPage(1),viewport=a4.getViewport({scale:1.6});
   const canvas=document.querySelector("#reportPreview");
   canvas.width=Math.round(viewport.width);canvas.height=Math.round(viewport.height);
   await a4.render({canvasContext:canvas.getContext("2d"),viewport}).promise;
   const result={size:produced.size,pages:doc.numPages,width:viewport.width/1.6,height:viewport.height/1.6};
   await doc.destroy();
   return result;
  },{status,key,token:TOKEN});
 }
 const draft=await render("draft");
 assert(recoveryRequests.length>=1,"Missing PDF.js global must trigger same-origin on-demand recovery");
 assert(recoveryRequests.every(u=>u.startsWith(base)),"Vendor JS must never load from an external CDN");
 assert(draft.size>12000&&draft.pages===1);
 assert(Math.abs(draft.width-595.32)<.5&&Math.abs(draft.height-841.92)<.5);
 await page.locator("#reportPreview").screenshot({path:"artifacts/nipe-report-template/nipe-synthetic-draft.png"});
 const official=await render("published");
 assert(official.size>12000);
 await page.locator("#reportPreview").screenshot({path:"artifacts/nipe-report-template/nipe-synthetic-published.png"});
 // With the renderer unavailable and the recovery asset blocked, report the
 // missing *application library* rather than implying the school PDF is absent.
 await page.evaluate(()=>{window.pdfjsLib=undefined});
 await page.route(url=>url.pathname.endsWith("/pdfjs-3.11.174.min.js")&&url.searchParams.has("recovery"),route=>route.abort("failed"));
 await assert.rejects(()=>render("draft"),/could not load its built-in PDF renderer/i);
 await page.unrouteAll();
 await page.addScriptTag({path:path.join(frontend,"canonical-report-card-v1.js")});
 const master=await page.evaluate(async key=>{
  const input={report:{id:"22222222-2222-4222-8222-222222222222",status:"draft"},student:{class_name:"Basic 3"},subjects:[]};
  input.report_grading_scales=window.EdusentiaCanonicalA4.grades.map(({grade,remark,from})=>{const [min_mark,max_mark]=from.split(" - ").map(Number);return {grade,remark,min_mark,max_mark}});
  const result=await window.EdusentiaReportTemplate.generate(input,{school:{name:"NIPE INTERNATIONAL SCHOOL"},
    api:{downloadFile:async()=>{throw Error("Should never fetch without template")}},
    certified:async()=>[]});
  return result.type==="application/pdf" && result.size>12000;
 },key);
 assert(master,"Unassigned Basic 3 must render the built-in A4 master");
 assert.deepEqual(errors,[]);
 console.log("PASS actual browser PDF.js: protected A4 template renders as one-page PDF, safe draft and signed published QR variants; "+draft.size+"/"+official.size+" bytes");
}finally{
 await browser.close();
 await new Promise(ok=>server.close(ok));
}
