import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import fs from "node:fs";

const read=file=>fs.readFileSync(new URL("../"+file,import.meta.url),"utf8");
function makeRenderer(){
  const textCalls=[],fills=[],scales=[];
  const fakeJpeg="data:image/jpeg;base64,/9j/2Q==";
  const ctx=()=>({
    fillStyle:"",font:"",textAlign:"left",textBaseline:"alphabetic",
    fillRect(x,y,w,h){fills.push({x,y,w,h});},
    fillText(text,x,y){textCalls.push({text:String(text),x,y,align:this.textAlign,font:this.font});},
    drawImage(){},save(){},restore(){},beginPath(){},rect(){},clip(){},
    stroke(){},strokeRect(){},moveTo(){},lineTo(){},setLineDash(){},scale(x,y){scales.push({x,y});},
    measureText(value){return {width:String(value).length*9};}
  });
  const window={};
  const document={createElement:tag=>{
    assert.equal(tag,"canvas");
    return {width:0,height:0,getContext:ctx,toDataURL:()=>fakeJpeg};
  }};
  vm.runInNewContext(read("frontend/teacher-planning-pdf.js"),{
    window,document,TextEncoder,Uint8Array,Blob,atob,Promise,Image:class {},
    URL:{createObjectURL:()=>"",revokeObjectURL:()=>{}},
    createImageBitmap:async()=>({width:1240,height:1754,close(){}})
  });
  return {build:window.EdusentiaTeachingPDF.build,classLevel:window.EdusentiaTeachingPDF.classLevel,textCalls,fills,scales};
}
const content={
  strand:"Introduction to computing",
  sub_strand:"Generation of computers and parts of a computer and other gadgets",
  topic:"Generation of computers and parts of a computer and other gadgets",
  objectives:"By the end of the lesson, learners should identify four major computer parts, recognize two other computing gadgets, and describe three uses.",
  indicators:"B3.5.2.1.1",
  resources:"Desktop computer or labelled pictures, monitor, keyboard, mouse, system unit and flashcards.",
  introduction:"Connect prior learning to computer parts and other gadgets. Discuss familiar examples and misconceptions.",
  activities:"Begin with questions about computers learners have seen. Demonstrate or display computer parts and explain their functions. Organize learners into small groups to match pictures of devices with their names and uses. Conclude with a short class discussion and recap.",
  differentiation:"Adapt grouping and scaffolding to the class's learning needs.",
  assessment:"Ask learners to identify four computer parts, match three parts to their functions, and name two other computing gadgets. Assess responses through oral questioning and a short labelling exercise.",
  reflection:"To be completed by the teacher after delivery."
};
const args={
  plan:{lesson_content:content,week_number:1,lesson_date:"2026-09-11",
    day_of_week:"Friday",session_index:1,period_start:"08:00:00",period_end:"14:00:00",
    status:"draft",source_page:1},
  schoolName:"Nipe International School",teacherName:"Ephraim Owusu-Duah",
  className:"Basic 3",subjectName:"Computing (ICT)",
  termName:"Term 1",yearName:"2026/2027"
};
const pdfString=async blob=>new TextDecoder("latin1").decode(new Uint8Array(await blob.arrayBuffer()));

test("Official built-in A4 worksheet uses the complete five-row three-phase structure",async()=>{
  const view=makeRenderer();
  const pdf=await pdfString(await view.build(args));
  assert.match(pdf,/^%PDF-1\.4/);
  assert.match(pdf,/\/MediaBox \[0 0 595\.28 841\.89\]/);
  assert.match(pdf,/\/Width 2170 \/Height 3070/);
  assert.match(pdf,/\/Count 1\b/,"Normal NIS Week 1 must fit exactly one A4 sheet");
  assert.ok(view.scales.every(x=>x.x===1.75&&x.y===1.75));
  const school=view.textCalls.find(x=>x.text==="NIPE INTERNATIONAL SCHOOL");
  assert.ok(school,"Institutional identity must print");
  assert.equal(school.x,620);assert.equal(school.align,"center");
  const title=view.textCalls.find(x=>x.text==="LESSON PLAN");
  assert.ok(title,"The form's official title must print");
  assert.equal(title.x,620);assert.equal(title.align,"center");
  const ink=view.textCalls.map(x=>x.text);
  for(const label of ["SUBJECT:","CLASS:","WEEK ENDING:","DAY","DATE","PERIOD",
    "LESSON","STRAND","SUB-STRAND","INDICATOR (CODE)",
    "CONTENT STANDARD (CODE)","PERFORMANCE INDICATOR",
    "CORE COMPETENCIES","KEY WORDS","T.L.R. (S)","REF:"]){
    assert.ok(ink.includes(label),"Missing official form label: "+label);
  }
  for(const label of ["Phase 1:","Phase 2:","Phase 3:"]){
    assert.ok(ink.some(t=>t.includes(label)),"Missing three-phase heading: "+label);
  }
  assert.ok(ink.some(t=>t==="11 September 2026"),"Long-form date must be readable");
  assert.ok(ink.some(t=>t==="B3.5.2.1.1"),"Scheme's indicator code must be preserved");
  assert.ok(ink.some(t=>t.includes("Uploaded scheme, page 1")),"Source reference must be preserved");
  assert.ok(view.fills.some(r=>r.x===70&&r.y===932&&r.w===90&&r.h===76),
    "Day heading must match official three-phase table geometry");
  assert.ok(view.fills.some(r=>r.x===160&&r.y===1008&&r.w===276),
    "Starter column must span the five source-template writing rows");
});
test("Original NIS pilot Week 1 with all learning fields stays on one complete sheet",async()=>{
  const renderer=makeRenderer();
  const exact={
    ...content,
    objectives:"By the end of the lesson, learners should be able to identify at least four major computer parts, recognize two other computing gadgets, and describe the uses of three identified devices.",
    resources:"Desktop computer or labelled pictures, monitor, keyboard, mouse, system unit, tablet or smartphone illustrations, flashcards, whiteboard and markers.",
    introduction:"Connect prior learning to Generation of computers and parts of a computer and other gadgets. Verify suitable prior knowledge with the learners.",
    assessment:"Ask learners to identify four computer parts, match three parts to their functions, and name two other computing gadgets. Assess responses through oral questioning and a short labelling exercise."
  };
  const blob=await renderer.build({...args,plan:{...args.plan,lesson_content:exact}});
  const pdf=await pdfString(blob);
  assert.match(pdf,/\/Count 1\b/,"Full Week 1 plan should use a single A4 page");
  const rendered=renderer.textCalls.map(v=>v.text).join(" ");
  for(const term of ["NIPE INTERNATIONAL SCHOOL","LESSON PLAN","PERFORMANCE INDICATOR",
      "Phase 1:","Phase 2:","Phase 3:","SCHEME PAGE","EDUSENTIA"]){
    assert.ok(rendered.includes(term),"Expected text omitted: "+term);
  }
  assert.ok(renderer.textCalls.some(v=>v.text.includes("PAGE 1")),"Official form page number");
  const body=renderer.textCalls.filter(v=>v.text.includes("To be completed")||v.text.includes("teacher after delivery"));
  assert.ok(body.length>=1,"Final reflection must remain legible on the same page");
});

test("Long lessons wrap, justify paragraphs and break pages without losing source text",async()=>{
  const view=makeRenderer();
  const extended=Array.from({length:65},()=>content.activities).join("\n");
  const result=await view.build({
    ...args,
    plan:{...args.plan,lesson_content:{...content,activities:extended}}
  });
  const pdf=await pdfString(result);
  const count=Number(pdf.match(/\/Type \/Pages \/Kids \[[^\]]*\] \/Count (\d+)/)?.[1]);
  assert.ok(count>=2,"A long lesson must paginate rather than clip or silently truncate");
  assert.match(pdf,new RegExp("/Size "+(3*count+3)));
  assert.ok(view.textCalls.some(x=>x.text.includes("PAGE 2")),"Overflow must show continuation page number");
  assert.ok(view.textCalls.some(x=>x.text.includes("See continuation page")),"No section may be silently truncated");
  const body=view.textCalls.filter(x=>x.text.includes("Begin")||x.text.includes("computers"));
  assert.ok(body.length>5,"Original long lesson text must be present on continuation pages");
  assert.ok(view.textCalls.every(x=>Number.isFinite(x.x)&&Number.isFinite(x.y)));
  assert.ok(view.textCalls.map(x=>x.text).join(" ").includes("To be completed by the teacher"),
    "Long-plan continuation must retain its complete reflection text");
});
test("Three-phase sheet is restricted to Primary and JHS, not SHS or early years",async()=>{
  const view=makeRenderer();
  for(const [className,expected] of [
    ["Basic 3","basic"],["Basic 3A","basic"],["Primary 5","basic"],["Primary 4B","basic"],["JHS 2","basic"],["JHS 2B","basic"],
    ["SHS 1","shs"],["Senior High 3","shs"],["Form 2","shs"],
    ["KG 2","early"],["Nursery 1","early"],["Unspecified","other"]
  ])assert.equal(view.classLevel(className),expected,className);
  for(const className of ["SHS 1","Senior High 3","KG 2"]){
    const result=await view.build({...args,className});
    assert.match(await pdfString(result),/^%PDF-1.4/);
    const titles=view.textCalls.map(x=>x.text);
    assert.ok(titles.includes("TEACHER'S LESSON PLAN"),
      "Other levels should use a separate generic A4 layout: "+className);
    view.textCalls.length=0;
  }
  const mapped=await view.build({...args,className:"SHS 1",
    templateBlob:new Blob(["basic form image"]),
    fieldBoxes:{school:[50,30,700,90],topic:[50,200,700,90]}});
  assert.match(await pdfString(mapped),/^%PDF-1.4/);
  assert.ok(view.textCalls.some(x=>x.text==="TEACHER'S LESSON PLAN"),
    "SHS must never use a mapped Basic/JHS image template");
  assert.ok(!view.textCalls.some(x=>x.text==="LESSON PLAN"),
    "The three-phase worksheet title must not render for SHS");
});
test("Generated three-phase text stays inside its own ruled column and band",async()=>{
  const view=makeRenderer();
  const enhanced={
    ...content,
    core_competencies:"Communication and Collaboration; Digital Literacy",
    keywords:"Computer, gadgets, keyboard, mouse, monitor",
    references:"Uploaded scheme, page 2",
    phase1_starter:"Ask learners what they know about computers. Discuss examples and connect to familiar digital devices.",
    phase2_main:"Show labelled computer parts. Learners compare examples in groups, explain functions and practise matching each part to its use.",
    phase3_plenary:"Learners summarise the role of each part and complete a short exit question."
  };
  await view.build({...args,plan:{...args.plan,lesson_content:enhanced}});
  const cols=[{start:160,end:436},{start:436,end:892},{start:892,end:1170}];
  for(const t of view.textCalls){
    if(t.y<1008||t.y>=1660||t.x<160||t.x>=1170)continue;
    const col=cols.find(c=>t.x>=c.start&&t.x<c.end);
    assert.ok(col,"Phase text should be in a designated column");
    const band=Math.floor((t.y-1008)/(652/5));
    const top=1008+band*(652/5);
    const size=Number(t.font.match(/(\d+)px/)?.[1]||18);
    assert.ok(t.y>=top+4&&t.y+size<=top+(652/5)-4,
      "Text may not touch or cross a horizontal row divider: "+t.text);
    assert.ok(t.x>=col.start+8,"Text must be inset from vertical column divider");
    assert.ok(t.x+t.text.length*9<=col.end-8,
      "Text may not cross a vertical column divider: "+t.text);
  }
  const body=view.textCalls.map(x=>x.text).join(" ");
  assert.match(body,/Digital Literacy/);
  assert.match(body,/Computer/);
  assert.match(body,/Uploaded scheme, page 2/);
});
test("A mapped template retains its original image and appends professional details",async()=>{
  const view=makeRenderer();
  const result=await view.build({...args,templateBlob:new Blob(["pretend image"]),
    fieldBoxes:{school:[60,30,600,80],topic:[50,200,700,100]}});
  const pdf=await pdfString(result);
  const count=Number(pdf.match(/\/Type \/Pages \/Kids \[[^\]]*\] \/Count (\d+)/)?.[1]);
  assert.ok(count>=2,"mapped image page plus full details");
  assert.ok(view.textCalls.some(x=>x.text==="CURRICULUM ALIGNMENT"));
});
test("PDF export does not modify the teacher's saved lesson content",async()=>{
  const view=makeRenderer();
  const before=JSON.stringify(args);
  await view.build(args);
  assert.equal(JSON.stringify(args),before);
});
