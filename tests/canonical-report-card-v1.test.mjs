import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
const read=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
const source=read("frontend/canonical-report-card-v1.js");
function engine(withRealPhoto=false,photoType="image/png"){
  const calls=[],pages=[];
  class FakeImage {
    naturalWidth=180;naturalHeight=240;
    set src(value){this._src=value;queueMicrotask(()=>this.onload?.());}
    get src(){return this._src;}
  }
  const doc={
    baseURI:"https://app.edusentia.com/index.html",
    body:{appendChild(){},removeChild(){}},
    createElement(kind){
      if(kind!=="canvas")throw Error("Unexpected element in isolated draft test: "+kind);
      const ctx={
        fillRect(...args){calls.push(["rect",...args]);},
        drawImage(...args){calls.push(["image",...args]);},
        fillText(value,...args){calls.push(["text",String(value),...args]);},
        measureText(value){return {width:String(value).length*4.6};},
        beginPath(){},moveTo(){},lineTo(){},stroke(){},rect(){},clip(){},save(){},restore(){},
        quadraticCurveTo(){},closePath(){},arc(){},fill(){},setTransform(){}
      };
      const canvas={width:0,height:0,getContext(){return ctx;},
        toBlob(done){done(new Blob([Uint8Array.from([255,216,255,217])],{type:"image/jpeg"}));}};
      pages.push(canvas);return canvas;
    }
  };
  const scope={
    document:doc,Blob,TextEncoder,URL,Image:FakeImage,queueMicrotask,setTimeout,
    window:{EdusentiaReportTemplate:{
      classExam(subject){const components=subject.components||[];
        const total=(items)=>items.reduce((a,x)=>a+Number(x.weighted_score||0),0);
        return {classScore:String(total(components.filter(c=>!/exam/i.test(c.code)))),
          examScore:String(total(components.filter(c=>/exam/i.test(c.code))))};
      },
      subjectKey:v=>String(v).toLowerCase().replace(/\s*\(.*?\)/g,"").trim(),
      publicVerificationUrl(token,school){return "https://verify.edusentia.com/?verify="+token+"&school="+school.code;}
    }}
  };
  vm.runInNewContext(source,scope,{timeout:2000});
  return {api:scope.window.EdusentiaCanonicalA4,calls,pages,scope,
    async generate(student={},subjects=[],school={name:"Synthetic School Alpha",code:"SSA-000001"},options={}){
      const editor={student:{full_name:"Synthetic Learner",class_name:"Basic 3",
        academic_year_name:"2026/2027",term_name:"Term 1",admission_no:"TEST-001",...student},
        report:{id:"report-synthetic",status:"draft",teacher_comment:Object.hasOwn(options,"teacherComment")?options.teacherComment:"Good work",head_comment:Object.hasOwn(options,"headComment")?options.headComment:"Keep it up",
          days_present:53,days_school_opened:63,attitude:"Good",conduct:"Good",interest:"Creative Arts"},
        subjects,publications:[]};
      const deps={school,verifiedReferenceFooter:options.referenceFooter||null,api:{downloadStudentPhoto:async()=>withRealPhoto?
        new Blob([Uint8Array.from([137,80,78,71])],{type:photoType}):new Blob([],{type:photoType}),
        downloadFile:async()=>new Blob([],{type:"image/png"})},
        certified:async operation=>{
          if(operation==="get_report_grading_guide")
            return {rows:this.api.grades.map(g=>({
              grade:g.grade,remark:g.remark,interpretation:g.info,
              min_mark:Number(g.from.split(" - ")[0]),
              max_mark:Number(g.from.split(" - ")[1])
            })),subject_exceptions:[]};
          return operation==="report_subject_positions"?[]:{};
        }};
      return this.api.generate(editor,deps);
    }
  };
}
const subject=(i)=>({subject_id:"synthetic-"+i,subject_name:"Subject "+i,
 result_id:"result-"+i,grade:String(i%9+1),remark:"Excellent",total_score:80,components:[
 {code:"SBA1",weighted_score:35},{code:"EXAM",weighted_score:45}
]});

test("A4 master uses owner-measured table geometry and every official grade color",()=>{
  const api=engine().api;
  assert.equal(api.page.width,595.56);assert.equal(api.page.height,842.04);
  assert.deepEqual(Array.from(api.page.columns),[18.5,153.75,239.35,326.45,374.25,419.25,482.25,576.75]);
  assert.deepEqual(Array.from(api.page.rows),[189,208,234,260,285,311,337,363,389,408,427]);
  const colors=["#2caf4a","#82c341","#217ac4","#7652a8","#f39c12","#ffae00","#f06720","#e33935","#c7001b"];
  for(let g=1;g<=9;g++)assert.equal(api.palette(String(g),"ignored"),colors[g-1]);
  assert.equal(api.palette("","Very Good"),colors[1]);
  assert.equal(api.palette("","Needs improvement"),colors[8]);
});

test("report-scoped school grading policy maps every remark to its own visible legend color",()=>{
  const api=engine().api;
  const rows=api.gradeLegendFor([
    {grade:"B",remark:"Competent",min_mark:70,max_mark:89,interpretation:"On course"},
    {grade:"A",remark:"Outstanding",min_mark:90,max_mark:100,interpretation:"Excellent progress"}
  ]);
  assert.deepEqual(Array.from(rows,x=>x.grade),["A","B"]);
  assert.equal(rows[0].color,"#2caf4a");
  assert.equal(rows[1].color,"#82c341");
  assert.equal(api.palette("B","Competent",rows),rows[1].color);
  assert.throws(()=>api.gradeLegendFor([{grade:"A",remark:"X",min_mark:80,max_mark:110}]),/invalid or ambiguous/);
  assert.throws(()=>api.gradeLegendFor([]),/unsupported number/);
});
test("a custom letter-grade result without its authorized report-scoped legend cannot be mislabeled",async()=>{
  const e=engine(),gradeA={...subject(2),grade:"A",remark:"Outstanding"};
  await assert.rejects(()=>e.generate({},[gradeA]),/not represented by its approved grading guide/);
});
test("position ordinals and duplicate subjects are handled without inventing marks",()=>{
  const api=engine().api;
  for(const [n,expected] of [[1,"1st"],[2,"2nd"],[3,"3rd"],[4,"4th"],[11,"11th"],[12,"12th"],[13,"13th"],[21,"21st"]])
    assert.equal(api.ordinal(n),expected);
  assert.equal(api.ordinal(null),"");
  assert.equal(api.ordinal(-1),"");
  assert.throws(()=>api.sortSubjects([subject(1),subject(1)],{name:"Another school"}),/Duplicate subject/);
});

test("report for a different school contains only that tenant's branding and no reference student or school",async()=>{
  const e=engine();
  const out=await e.generate({full_name:"Synthetic Learner Alpha"},[subject(1)],{name:"SYNTHETIC ACADEMY",code:"SYN-000001",motto:"School motto"});
  assert.equal(out.type,"application/pdf");
  assert.equal((await out.arrayBuffer()).byteLength>200,true);
  const words=e.calls.filter(x=>x[0]==="text").map(x=>x[1]);
  assert(words.includes("SYNTHETIC ACADEMY"));
  assert(words.includes("Synthetic Learner Alpha"));
  assert(!words.some(x=>x.includes("NIPE INTERNATIONAL")||x.includes("Julia Kekeli Caesar")||x.includes("Madam Esther")));
  assert.equal(e.calls.filter(x=>x[0]==="image").length,0,"no student photo must not invent an image, signature or watermark");
  assert(!source.includes("STUDENT PHOTO"),"the unoccupied photo header must not have any placeholder");
});

test("an actual authorized student image is cropped into the top-right header only",async()=>{
  const e=engine(true);
  await e.generate({id:"synthetic-student",photo_url:"tenants/synthetic/students/photo.png"},[subject(1)]);
  const images=e.calls.filter(x=>x[0]==="image");
  assert.equal(images.length,1,"student image only, without other unconfigured assets");
  assert.deepEqual(images[0].slice(-4),[520,27,47,75]);
});

test("tenant-authorized student photographs decode with generic R2 content type",async()=>{
  const e=engine(true,"application/octet-stream");
  await e.generate({id:"synthetic-student",photo_url:"tenants/synthetic/students/photo.webp"},[subject(2)]);
  const images=e.calls.filter(x=>x[0]==="image");
  assert.equal(images.length,1);
  assert.deepEqual(images[0].slice(-4),[520,27,47,75]);
});
test("blank comments retain the approved dotted writing guides without marking present comments",async()=>{
  const filled=engine(),empty=engine();
  await filled.generate({},[subject(1)]);
  await empty.generate({},[subject(1)],{name:"Synthetic School Alpha"},{teacherComment:"",headComment:""});
  const countDots=e=>e.calls.filter(x=>x[0]==="rect"&&x[3]===.83).length;
  assert.equal(countDots(filled),0);
  assert(countDots(empty)>=400,"four dotted comment writing rules must be visible when blank");
});
test("11 school subjects produce two A4 pages with no dropped rows",async()=>{
  const e=engine();
  const out=await e.generate({},Array.from({length:11},(_,i)=>subject(i+1)));
  const raw=new TextDecoder("latin1").decode(await out.arrayBuffer());
  assert.match(raw,/\/Count 2\b/);
  assert.match(raw,/\/MediaBox \[0 0 595\.56 842\.04\]/);
  assert.equal(e.pages.length,2);
  assert(e.calls.some(x=>x[0]==="text"&&x[1]==="Subject 11"));
});

test("published reports require a genuine registered verification token and never reuse demo QR",async()=>{
  const e=engine();
  await assert.rejects(()=>e.api.generate(
    {student:{full_name:"Synthetic"},report:{status:"published"},subjects:[],publications:[]},
    {school:{name:"Synthetic School"},api:{},certified:async()=>[]}
  ),/requires a valid verification token/);
  for(const forbidden of ["NIS000001-STU-BS003","Julia Kekeli Caesar","Madam Esther"])
    assert(!source.includes(forbidden));
});

test("draft reports do not disclose unapproved subject positions or claim Principal approval",async()=>{
  const e=engine();
  await e.generate({},[subject(1)]);
  const drawn=e.calls.filter(x=>x[0]==="text").map(x=>x[1]);
  assert(!drawn.includes("1st"),"unapproved draft rank must be suppressed");
  assert(!drawn.includes("Digitally signed by the Principal"),"draft cannot claim an authentic Principal signature");
  assert.match(source,/cells\[5\]\[2\]=finalized\?ordinal\(pos\?\.position\):""/);
});
test("report production refuses to invent a school identity",async()=>{
  const e=engine();
  await assert.rejects(()=>e.generate({},[subject(1)],{}),/school identity is unavailable/);
});
test("private A4 source copies only Nipe school header and generic footer, never demo learner data",async()=>{
  const e=engine(),reference={width:1876,height:2652};
  await e.generate({},[subject(1)],{name:"Synthetic School Alpha",code:"SYN-000001"},{referenceFooter:reference});
  const crops=e.calls.filter(x=>x[0]==="image"&&x[1]===reference);
  assert.equal(crops.length,2,"Only approved school header and generic footer are copied");
  const header=crops.find(x=>x.at(-3)===13.6);
  const footer=crops.find(x=>x.at(-3)===625);
  assert(header&&footer,"Both approved source sections must be copied");
  assert.deepEqual(header.slice(-4),[18.6,13.6,558.2,95.7]);
  assert.deepEqual(footer.slice(-4),[0,625,595.56,842.04-625]);
  assert(!crops.some(x=>x.at(-3)>=109.3&&x.at(-3)<625),
    "The populated school/learner summary, marks, signature and demo QR must never be copied");
});
test("Nipe private template is SHA-attested and never stored in source assets",()=>{
  const implementation=read("frontend/official-report-card-template.js");
  assert.match(implementation,/OWNER_NIPE_BASIC_A4_SHA="ea2f872c368fdec4322d67cbc3a773945ebaa6663ab12e9753eecea903bd02ec"/);
  assert.match(implementation,/crypto\.subtle\.digest\("SHA-256",bytes\)/);
  assert.match(implementation,/verifiedNipeReferenceFooter/);
  assert.match(implementation,/list_report_card_templates/);
  assert.match(implementation,/basic_1_6/);
  assert.doesNotMatch(source,/Nipe Terminal Report Card Tamplate for all Basic\.pdf/);
});
test("every live report loads the authorization-scoped grading guide instead of guessing a tenant's band",()=>{
  assert.match(source,/deps\.certified\("get_report_grading_guide"/);
  assert.match(source,/graded\.subject_exceptions/);
  assert.match(source,/graded\.rows/);
  assert.match(source,/return FIXED_GRADES/);
  const registry=read("worker/src/certified-rpc-registry.ts");
  assert.match(registry,/"get_report_grading_guide"/);
});
test("all Basic ranges use canonical master in the protected report print flow",()=>{
  const old=read("frontend/official-report-card-template.js");
  const html=read("frontend/index.html"),sw=read("frontend/service-worker.js");
  const asset="canonical-report-card-v1.js?v=20261213-owner-a4-v1";
  assert.match(old,/window\.EdusentiaCanonicalA4\.generate\(editor,\{/);
  assert.match(old,/verifiedReferenceFooter:footer/);
  assert(html.includes('src="'+asset+'"'));
  assert(sw.includes('"./'+asset+'"'));
  assert(read("frontend/parity-reports.js").includes('assigned.generate(current,{api:api(),certified,school:'));
  assert.doesNotMatch(read("frontend/parity-reports.js"),/STUDENT<br>PHOTO/);
});

test("Primary and JHS A4 forms order only supplied subjects",()=>{
 const {api}=engine();
 const rows=["French","Career Technology","Science","Social Studies","Mathematics","History"].map(subject_name=>({subject_name}));
 const names=c=>Array.from(api.sortSubjects(rows,{name:"Test School"},c),s=>s.subject_name);
 assert.deepEqual(names("Basic 8"),["Mathematics","Social Studies","Science","French","Career Technology","History"]);
 assert.deepEqual(names("Basic 3").slice(0,4),["Mathematics","History","Science","French"]);
});

test("teacher and principal suggestions use saved marks and fit the A4 comment area",async()=>{
 const source=read("frontend/parity-reports.js");
 const start=source.indexOf("const commentBands=");
 const end=source.indexOf("function bindCommentSuggestion",start);
 assert(start>0&&end>start);
 const suggest=vm.runInNewContext(source.slice(start,end)+"\nsuggestedReportComments",
   {hasSavedMark:engine().api.recorded});
 const mark=total_score=>({result_id:"result",has_score_entry:true,total_score});
 const comment=(score,id="student")=>suggest({subjects:[mark(score)],student:{id}});
 for(const [score,expected] of [[100,90],[90,90],[89.99,80],[80,80],[79.9,70],[70,70],[69.9,60],[60,60],[59.9,50],[50,50],[49.9,40],[40,40],[39.99,0],[0,0]]){
   assert.equal(comment(score).band.min,expected);
 }
 for(const value of [null,undefined,"","  ",false,"bad",-1,101]){
   assert.equal(comment(value).teacher,"");
   assert.equal(comment(value).principal,"");
 }
 const empty=suggest({subjects:[{...mark(0),has_score_entry:false},{...mark(100),result_id:null}]});
 assert.equal(empty.teacher,"");assert.equal(empty.principal,"");
 assert.equal(suggest({subjects:[mark("0"),mark(100),{...mark(0),has_score_entry:false}]}).band.min,50);
 const ids=Array.from({length:30},(_,i)=>"learner-"+i);
 for(const role of ["teacher","principal"]){
   assert.equal(comment(91)[role],comment(91)[role]);
   assert(new Set(ids.map(id=>comment(91,id)[role])).size>1);
 }
 const all=new Set();
 for(const score of [90,80,70,60,50,40,0]){
   const {band}=comment(score);
   for(const [i,teacherComment] of band.teacher.entries()){
     const headComment=band.principal[i];
     for(const line of [teacherComment,headComment]){
       assert(line.trim()&&line.split(/\s+/).length<=12,line);
       assert(!all.has(line),line);
       all.add(line);
     }
     const e=engine();
     await e.generate({},[subject(1)],undefined,{teacherComment,headComment});
     assert.equal(e.pages.length,1);
   }
 }
 assert.equal(all.size,42);
});
