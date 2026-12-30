// Real Chromium PDF render of the new A4 master. Synthetic records only.
import assert from "node:assert/strict";
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import http from "node:http";
import path from "node:path";
import {chromium} from "playwright";
const root=path.resolve("frontend");
const photo=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL+SAAAAABJRU5ErkJggg==","base64");
const permitted=new Set([
  "canonical-report-card-v1.js","official-report-card-template.js","parity-reports.js","assets/vendor/jszip-3.10.1.min.js",
  "assets/vendor/pdfjs-3.11.174.min.js","assets/vendor/pdfjs-3.11.174.worker.min.js",
  "assets/vendor/qrcode-1.0.0.min.js"
]);
const html='<html><head><meta charset="utf-8"></head><body><canvas id="render"></canvas>'+
  '<script src="/assets/vendor/pdfjs-3.11.174.min.js"></script>'+
  '<script src="/assets/vendor/qrcode-1.0.0.min.js"></script>'+
  '<script src="/official-report-card-template.js"></script>'+
  '<script src="/canonical-report-card-v1.js"></script></body></html>';
const server=http.createServer((req,res)=>{
  const p=new URL(req.url,"http://localhost").pathname.slice(1);
  if(!p){res.writeHead(200,{"content-type":"text/html"});res.end(html);return;}
  if(p==="passport.png"){res.writeHead(200,{"content-type":"image/png"});res.end(photo);return;}
  if(permitted.has(p)){res.writeHead(200,{"content-type":"text/javascript"});res.end(readFileSync(path.join(root,p)));return;}
  res.writeHead(404);res.end("not found");
});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
const base="http://127.0.0.1:"+server.address().port,artifactDir="artifacts/canonical-report-card";
const browser=await chromium.launch({headless:true});
try{
  mkdirSync(artifactDir,{recursive:true});
  const page=await browser.newPage({viewport:{width:1340,height:1050},deviceScaleFactor:1});
  const errors=[];
  page.on("pageerror",e=>errors.push(String(e)));
  await page.goto(base,{waitUntil:"networkidle"});
  async function render({tenant,studentPhoto=false,count=9,status="draft",method="principal_approved",term=1,applied=false}){
    const result=await page.evaluate(async params=>{
      const published=params.status==="published";
      const direct=published&&params.method!=="principal_approved";
      const words=[],rules=[],subjectText=[];
      const proto=CanvasRenderingContext2D.prototype,write=proto.fillText,edge=proto.lineTo,move=proto.moveTo;
      let startX;
      proto.moveTo=function(x,y){startX=x;return move.call(this,x,y)};
      proto.fillText=function(v,...rest){
        words.push(String(v));
        if(/^(English Language|Religious|Education|Moral|\(RME\))/.test(v)){
          subjectText.push({value:v,font:this.font,width:this.measureText(v).width,limit:rest[2]});
        }
        return write.call(this,v,...rest);
      };
      proto.lineTo=function(x,y){if(startX===18.5&&x===576.75&&y>189&&y<=427)rules.push(y);return edge.call(this,x,y)};
      const student={id:"00000000-0000-4000-8000-000000000011",
        full_name:"Synthetic Learner",admission_no:"DEMO-STU-001",
        class_name:"Basic 3",academic_year_name:"2026/2027",term_name:"Term "+params.term,term_sequence:params.term,
        next_term_begins:"2027-01-11",photo_url:params.studentPhoto?"tenants/synthetic/photo.png":""};
      const subjects=Array.from({length:params.count},(_,i)=>({
        subject_id:"subject-"+i,subject_name:["English Language","Mathematics","History",
          "Religious & Moral Education (RME)","Science","Computing (ICT)","Creative Arts","Ghanaian Language (TWI)",
          "French","Music","Robotics","Agriculture"][i]||"Synthetic Subject "+(i+1),
        result_id:"result-"+i,grade:String(i%9+1),
        remark:["Excellent","Very Good","Good","High Average","Average",
          "Low Average","Pass","Weak","Needs improvement"][i%9],
        total_score:[100,83,77,66,58,51,48,43,25][i%9],
        components:[
          {code:"SBA1",weighted_score:Math.min(50,Math.ceil([100,83,77,66,58,51,48,43,25][i%9]/2))},
          {code:"EXAM",weighted_score:[100,83,77,66,58,51,48,43,25][i%9]-Math.min(50,Math.ceil([100,83,77,66,58,51,48,43,25][i%9]/2))}
        ]
      }));
      const editor={student,subjects,report:{
        id:"00000000-0000-4000-8000-000000000020",report_number:"SYN-20262027-0001",
        status:params.status,approved_at:published&&!direct?"2026-12-12T11:00:00Z":null,
        days_present:63,days_school_opened:65,teacher_comment:"Focused learning and steady improvement.",
        head_comment:direct?"":"Continue the excellent progress.",direct_principal_comment:direct?"Excellent results. Maintain this high standard.":null,attitude:"Very Good",
        conduct:"Good",interest:"Science"
      },publications:published?[{
        verification_token:"6c622ff5-82a8-4db8-8c78-d441522a16f3",
        published_at:"2026-12-12T12:00:00Z",approval_method:params.method,revoked_at:null
      }]:[]};
      const deps={
        school:{name:params.tenant,code:"SYN-000001",motto:"Learning for tomorrow",
          address:"Synthetic Road, Accra",phone:"+233 000 000 000",website:"school.example.test"},
        api:{downloadStudentPhoto:async()=>{const response=await fetch("/passport.png");return response.blob();},
          downloadFile:async path=>{if(path!=="synthetic-signature")throw Error("Unexpected asset");return (await fetch("/passport.png")).blob()}},
        certified:async operation=>{
          if(operation==="get_report_grading_guide")
            return {rows:window.EdusentiaCanonicalA4.grades.map(g=>({
              grade:g.grade,remark:g.remark,interpretation:g.info,
              min_mark:Number(g.from.split(" - ")[0]),
              max_mark:Number(g.from.split(" - ")[1])
            })),subject_exceptions:[]};
          if(operation==="report_subject_positions")return subjects.map((s,i)=>({subject_id:s.subject_id,position:i+1}));
          if(operation==="report_position")return{position:3,class_size:24};
          if(operation==="report_promotion_canonical")return{term3:params.term===3,promotion_applied:params.applied,next_class_name:"Basic 4"};
          if(operation==="get_report_headteacher_signature")return{full_name:"Synthetic Principal",signature_path:"synthetic-signature"};
          throw Error("Unexpected protected RPC "+operation);
        }
      };
      if(params.method==="teacher_direct")window.classFixture={editor,deps};
      const pdf=await window.EdusentiaReportTemplate.generate(editor,deps);
      proto.fillText=write;proto.lineTo=edge;proto.moveTo=move;
      const english=subjectText.find(t=>t.value==="English Language");
      const rme=subjectText.filter(t=>t.value!=="English Language");
      if(params.count>=4&&(!english||rme.length!==2||rme.map(t=>t.value).join(" ")!=="Religious & Moral Education (RME)"||
        rme.some(t=>t.font!==english.font||t.width>t.limit)))throw Error("Subject label lost text, shrank or overflowed: "+JSON.stringify(subjectText));
      if(rules.length!==params.count)throw Error("Unexpected score grid boundaries: "+JSON.stringify(rules));
      if(!words.includes("Principal's Comment")||words.some(s=>/\(automatic\)/i.test(s)))throw Error("Wrong principal comment heading");
      if(published&&!words.includes("Synthetic Principal"))throw Error("School signatory missing");
      if(published&&params.method==="admin_direct"&&!words.includes("Principal · Issued by School Administrator"))throw Error("Administrator publisher missing");
      if(published&&params.method==="teacher_direct"&&(!words.includes("Principal")||words.some(v=>v.includes("Issued by"))))throw Error("Teacher publication must retain the school signatory alone");
      if(direct&&!words.includes("Excellent results. Maintain this high standard."))throw Error("Computed comment missing");
      if(words.includes("Basic 4")!==(published&&params.term===3&&params.applied))throw Error("Incorrect promotion");
      if(!pdf||pdf.type!=="application/pdf"||pdf.size<2000)throw Error("No valid report PDF was created");
      const bytes=new Uint8Array(await pdf.arrayBuffer());
      // PDF.js transfers the provided ArrayBuffer to its worker. Always pass
      // a copy so the original issued PDF bytes remain intact for saving.
      const task=window.pdfjsLib.getDocument({data:new Uint8Array(bytes)}),doc=await task.promise;
      const results=[],output=document.querySelector("#render");
      for(let i=1;i<=doc.numPages;i++){
        const pg=await doc.getPage(i),viewport=pg.getViewport({scale:1.5});
        if(Math.abs(viewport.width/1.5-595.56)>.1||Math.abs(viewport.height/1.5-842.04)>.1)
          throw Error("Incorrect A4 page geometry");
        output.width=Math.round(viewport.width);output.height=Math.round(viewport.height);
        const ctx=output.getContext("2d",{willReadFrequently:true});
        await pg.render({canvasContext:ctx,viewport}).promise;
        const sample=(x,y)=>{
          const rgba=ctx.getImageData(Math.round(x*1.5),Math.round(y*1.5),1,1).data;
          return Array.from(rgba.slice(0,3));
        };
        results.push({header:sample(120,30),grade1:sample(39,670),grade2:sample(39,687),
          signature:sample(295,562),photoSpace:sample(537,47),summary:sample(30,444)});
      }
      await doc.destroy();
      const blocks=[];
      for(let i=0;i<bytes.length;i+=0x8000)blocks.push(String.fromCharCode(...bytes.slice(i,i+0x8000)));
      return {pdfBase64:btoa(blocks.join("")),pageCount:results.length,colors:results,size:pdf.size};
    },{tenant,studentPhoto,count,status,method,term,applied});
    const name=tenant.replace(/[^a-z0-9]+/gi,"-").toLowerCase()+(studentPhoto?"-photo":"-no-photo")+(count>10?"-multipage":"");
    const preserved=Buffer.from(result.pdfBase64,"base64");
    assert(preserved.length>15000,"Saved visual acceptance PDF must not be empty after PDF.js inspection");
    assert(preserved.subarray(0,5).toString("utf8")==="%PDF-","Saved visual PDF must have a valid PDF header");
    writeFileSync(path.join(artifactDir,name+".pdf"),preserved);
    await page.locator("#render").screenshot({path:path.join(artifactDir,name+".png")});
    const rgb=(r,g,b,c)=>Math.hypot(r-c[0],g-c[1],b-c[2]);
    assert(result.size>15000,"Expected fully rendered A4 PDF");
    assert(rgb(18,57,121,result.colors.at(-1).header)<25,"Navy branded header is not correctly rendered");
    assert(rgb(44,175,74,result.colors.at(-1).grade1)<30,"Grade 1 green does not match");
    assert(rgb(130,195,65,result.colors.at(-1).grade2)<30,"Grade 2 lime does not match");
    console.log(name,JSON.stringify({pages:result.pageCount,size:result.size,colors:result.colors}));
    return result;
  }
  const alpha=await render({tenant:"Synthetic Academy Alpha",studentPhoto:false});
  const beta=await render({tenant:"Synthetic School Beta",studentPhoto:true,status:"published"});
  assert.notDeepEqual(alpha.colors[0].photoSpace,beta.colors[0].photoSpace,
    "Photo-present case must change the otherwise blank header region");
  const direct=await render({tenant:"Synthetic School Gamma",count:7,status:"published",method:"teacher_direct",applied:true});
  const admin=await render({tenant:"Synthetic School Delta",count:6,status:"published",method:"admin_direct",term:3,applied:true});
  await render({tenant:"Synthetic School Epsilon",count:5,status:"published",term:3,applied:false});
  for(const result of [beta,direct,admin]){
    assert.notDeepEqual(result.colors[0].signature,alpha.colors[0].signature,"Signature missing in rendered PDF");
  }
  console.log("PASS signed direct and approved PDFs, promotion gating and exact row boundaries");
  const extended=await render({tenant:"Synthetic Academy Alpha",count:12});
  assert.equal(extended.pageCount,2,"11+ subjects must generate continuation pages");
  // Use the real Report Cards button, JSZip and A4 generator, without an
  // upload service. Exercise both a complete class and correction races.
  await page.evaluate(()=>{
    const {editor,deps}=window.classFixture;
    const byId=id=>document.getElementById(id);
    document.body.insertAdjacentHTML("beforeend",'<main id="content"></main>');
    const records=["one","two","three","four","five","six"].map((id,i)=>({
      id,term_id:"t",class_id:"c",report_number:"SYN-"+i,status:"published",version:3
    }));
    window.batch={reads:[],lists:0,alerts:[],downloads:[],records};
    window.alert=s=>batch.alerts.push(s);
    window.EdusentiaShell={state:{boot:{tenant:deps.school},reportClassFilter:"c"}};
    window.EdusentiaParity={
      registerView:v=>window.reportView=v,api:()=>deps.api,byId,
      openModal:(title,message,body,footer)=>{
        const dialog=document.createElement("dialog");
        dialog.innerHTML=footer;
        document.body.append(dialog);
        dialog.addEventListener("close",()=>dialog.remove(),{once:true});
        dialog.showModal();
        return dialog;
      },
      closeModal:()=>document.querySelector("dialog[open]").close(),
      academicConfig:async()=>({terms:[{id:"t",name:"Term 1",is_active:true}],classes:[{id:"c",name:"Basic 3"}]}),
      currentRole:()=>"class_teacher",isSystemAdmin:()=>false,esc:String,status:String,formatDateTime:String,
      loading:String,empty:String,friendly:e=>e.message,safeName:s=>s.replace(/\s/g,"-"),pageError:e=>{throw e},
      certifiedAllRows:async(op,args)=>{
        if(op!=="list_report_cards_v6"||args.target_term_id!=="t"||args.target_class_id!=="c"||
           args.target_status!=="published"||args.archive_filter!=="active")throw Error("Wrong scope");
        batch.lists++;
        return {rows:structuredClone(batch.records)};
      },
      certified:async(op,args)=>{
        if(op==="list_report_cards_v6")return {rows:[],total:0};
        if(op!=="get_report_editor")return deps.certified(op,args);
        const row=batch.records.find(r=>r.id===args.target_report_id);
        batch.reads.push(row.id);
        const entry=structuredClone(editor);
        Object.assign(entry.report,row);
        entry.student.class_id="c";
        if(row.id==="revoked")entry.publications[0].revoked_at="2026-12-10";
        if(row.id==="changed")row.version++;
        return entry;
      },
      downloadBlob:async(name,blob)=>{
        const zip=await JSZip.loadAsync(blob,{checkCRC32:true});
        const names=Object.keys(zip.files);
        for(const file of names.filter(n=>n.endsWith(".pdf"))){
          const data=await zip.file(file).async("uint8array");
          const doc=await pdfjsLib.getDocument({data}).promise;
          if(doc.numPages!==1)throw Error("Invalid class PDF");
          await doc.destroy();
        }
        batch.downloads.push({name,names});
        return {saved:true};
      }
    };
  });
  await page.addScriptTag({url:"/assets/vendor/jszip-3.10.1.min.js"});
  await page.addScriptTag({url:"/parity-reports.js"});
  await page.evaluate(()=>window.reportView.render());
  async function downloadClass(){
    await page.click("#reportBulkDownload");
    await page.waitForFunction(()=>!document.getElementById("reportBulkDownload").disabled);
    return page.evaluate(()=>batch);
  }
  const first=await downloadClass();
  assert.deepEqual(first.alerts,[]);
  assert.equal(first.downloads.length,1);
  assert.equal(first.downloads[0].name,"Reports-Basic-3-Term-1.zip");
  assert.equal(first.downloads[0].names.filter(n=>n.endsWith(".pdf")).length,6);
  assert.equal(first.lists,2);
  await page.evaluate(()=>{
    const row=batch.records[0];
    batch.reads=[];
    batch.records=[{...row,id:"other",class_id:"other"},{...row,id:"draft",status:"draft"},
      {...row,id:"returned",status:"returned"},{...row,id:"revoked"},{...row,id:"changed"},row];
  });
  const mixed=await downloadClass();
  assert.deepEqual(mixed.reads,["revoked","changed","one"]);
  assert.equal(mixed.downloads[1].names.filter(n=>n.endsWith(".pdf")).length,1);
  assert(mixed.downloads[1].names.includes("Skipped reports.txt"));
  assert.match(mixed.alerts[0],/1 of 3/);
  await page.evaluate(()=>{batch.records=[];});
  const none=await downloadClass();
  assert.equal(none.downloads.length,2);
  assert.match(none.alerts.at(-1),/No published reports/);
  await page.evaluate(()=>{
    window.EdusentiaNativeDownloads={supported:true,windowsPickerAvailable:true};
    batch.records=[{id:"one",class_id:"c",term_id:"t",report_number:"WIN-01",version:3,status:"published"}];
  });
  await page.click("#reportBulkDownload");
  await page.click("#saveClassZip");
  await page.waitForFunction(()=>batch.downloads.length===3&&!document.getElementById("reportBulkDownload").disabled);
  assert.equal(await page.evaluate(()=>batch.downloads.at(-1).names.length),1);
  console.log("PASS Windows class ZIP save button");
  console.log("PASS six generated class PDFs without stored files, scope, withdrawal, revision and empty class");
  assert.deepEqual(errors,[],"Browser encountered an unexpected rendering exception");
  console.log("PASS canonical A4: two tenants, with/without passport, published QR and 12 subjects");
}finally{
  await browser.close();
  await new Promise(done=>server.close(done));
}
