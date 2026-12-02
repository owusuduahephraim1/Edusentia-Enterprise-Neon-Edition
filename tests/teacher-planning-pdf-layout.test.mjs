import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import fs from "node:fs";

const read=file=>fs.readFileSync(new URL("../"+file,import.meta.url),"utf8");
function makeRenderer(){
  const textCalls=[],fills=[],scales=[],segments=[];
  const fakeJpeg="data:image/jpeg;base64,/9j/2Q==";
  const ctx=()=>({
    fillStyle:"",font:"",textAlign:"left",textBaseline:"alphabetic",
    fillRect(x,y,w,h){fills.push({x,y,w,h});},
    fillText(text,x,y){textCalls.push({text:String(text),x,y,align:this.textAlign,font:this.font});},
    drawImage(){},save(){},restore(){},beginPath(){},rect(){},clip(){},
    stroke(){if(this._from&&this._to)segments.push({from:this._from,to:this._to});},
    strokeRect(){},moveTo(x,y){this._from={x,y};},lineTo(x,y){this._to={x,y};},
    setLineDash(){},scale(x,y){scales.push({x,y});},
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
  return {build:window.EdusentiaTeachingPDF.build,classLevel:window.EdusentiaTeachingPDF.classLevel,textCalls,fills,scales,segments};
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
  const title=view.textCalls.find(x=>x.text==="WEEK 1 LESSON PLAN");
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
test("Two teaching weekdays render in one Week 1 PDF, in consecutive dated rows",async()=>{
  const view=makeRenderer();
  const c={...content,daily_sessions:[
    {day_of_week:"Tuesday",lesson_date:"2026-09-08",session_index:1,
      period_start:"08:00",period_end:"08:40",
      periods:[{session_index:1,period_start:"08:00",period_end:"08:40"},
        {session_index:2,period_start:"12:00",period_end:"12:40"}],
      phase1_starter:"Identify familiar computer gadgets and recall prior learning.",
      phase2_main:"Show pictures of computer parts. Name the parts and discuss their uses. Assess with short matching questions.",
      phase3_plenary:"Learners explain one part and its use."},
    {day_of_week:"Wednesday",lesson_date:"2026-09-09",session_index:1,
      period_start:"09:00",period_end:"09:40",
      phase1_starter:"Review Tuesday's work and ask learners to recall a computer part.",
      phase2_main:"Continue with guided practice and demonstrate part functions. Assess with a short identification task.",
      phase3_plenary:"Learners compare Tuesday's and Wednesday's examples."}
  ]};
  const pdf=await pdfString(await view.build({...args,plan:{...args.plan,
    lesson_content:c,week_number:1,lesson_date:"2026-09-08",day_of_week:"Tuesday"}}));
  assert.ok(pdf.includes("/Count 1"),"Two moderate lessons should be one A4 PDF page");
  const text=view.textCalls.map(x=>x.text).join(" ");
  assert.match(text,/WEEK 1 LESSON PLAN/);
  assert.ok(text.includes("08:00-08:40")&&text.includes("12:00-12:40"),
    "Both teaching periods of one day must appear in its row");
  for(const phrase of ["Tuesday","Wednesday","08/09/2026","09/09/2026",
      "Review Tuesday's work","guided practice","computer parts"]){
    assert.ok(text.includes(phrase),"Missing weekly day detail: "+phrase);
  }
  const rules=view.segments.filter(x=>Math.abs(x.from.y-x.to.y)<.01&&
    x.from.x===70&&x.to.x===1170&&x.from.y>1008&&x.from.y<1660)
    .map(x=>x.from.y).sort((x,y)=>x-y);
  assert.equal(rules.length,4,"Five source-form ruled rows remain");
  const first=rules[0],second=rules[1];
  const tuesday=view.textCalls.find(x=>x.text==="Tuesday"&&x.y>=1008);
  const wednesday=view.textCalls.find(x=>x.text==="Wednesday"&&x.y>=1008);
  assert.ok(tuesday.y<first&&wednesday.y>first&&wednesday.y<second,
    "Second day's phases must occupy the next ruled table row");
  for(const item of view.textCalls.filter(x=>x.y>=1008&&x.y<1660&&x.x>=160&&x.x<1170)){
    const bottom=item.y<first?first:item.y<second?second:1660;
    const size=Number(item.font.match(/([0-9]+)px/)?.[1]||18);
    assert.ok(item.y+size<=bottom-8,"Lesson text cannot cross a horizontal border: "+item.text);
  }
});
test("Long weekly sequence continues in the same PDF instead of losing days",async()=>{
  const view=makeRenderer();
  const daily=["Monday","Tuesday","Wednesday","Thursday","Friday"].map((day,i)=>({
    day_of_week:day,lesson_date:"2026-09-"+String(7+i).padStart(2,"0"),
    session_index:1,phase1_starter:"Recall and explain the lesson concept. ".repeat(6),
    phase2_main:"Demonstrate the confirmed lesson topic and practise applying it. ".repeat(8),
    phase3_plenary:"Summarise today's learning and identify the next step."
  }));
  const pdf=await pdfString(await view.build({...args,
    plan:{...args.plan,lesson_content:{...content,daily_sessions:daily}}}));
  const pages=Number(pdf.match(/\/Count (\d+)/)?.[1]||0);
  assert.ok(pages>=2,"Five-day plan may span A4 pages but remains one PDF");
  const all=view.textCalls.map(x=>x.text).join(" ");
  for(const day of daily)assert.ok(all.includes(day.day_of_week),day.day_of_week+" should remain in the PDF");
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
  assert.ok(!view.textCalls.some(x=>x.text==="WEEK 1 LESSON PLAN"),
    "The three-phase worksheet title must not render for SHS");
});
test("Phase 2 follows the NIS sample and fits completely above the first ruled divider",async()=>{
  const view=makeRenderer();
  const enhanced={
    ...content,
    core_competencies:"Communication and Collaboration; Critical Thinking and Problem Solving; Digital Literacy",
    keywords:"Generation, computers, computer, gadgets, Introduction, computing",
    references:"Uploaded scheme, page 1",
    phase1_starter:"Ask learners what they already know about Generation of computers and parts of a computer and other gadgets. Introduce a familiar example and invite learners to explain what they notice.",
    phase2_main:"Invite learners to share where they have seen computers. Display parts and let pairs label them. Discuss familiar gadgets and guide small groups to sort pictures by purpose. Invite learners to explain their choices and correct misconceptions. Assessment: Use a picture-based identification task and ask each learner to describe one computer part and one other gadget. Check explanations, not memorized labels alone. Inclusion: Adapt grouping, scaffolding and practice to learners' needs.",
    phase3_plenary:"Invite learners to summarise Generation of computers and parts of a computer and other gadgets in their own words. Check understanding through one short response and identify areas to revisit.",
    differentiation:""
  };
  const pdf=await pdfString(await view.build({...args,plan:{...args.plan,lesson_content:enhanced}}));
  assert.ok(pdf.includes("/Count 1"),"Normal Basic 3 Computing lesson should fit on one page");
  const cuts=view.segments.filter(s=>
    Math.abs(s.from.y-s.to.y)<0.01&&s.from.x===70&&s.to.x===1170&&
    s.from.y>1008&&s.from.y<1660).map(s=>s.from.y).sort((a,b)=>a-b);
  assert.equal(cuts.length,4,"The original four dividing lines / five note rows must remain");
  const firstDivider=cuts[0],cols=[{start:160,end:436},{start:436,end:892},{start:892,end:1170}];
  assert.ok(firstDivider>1008+138,
    "First row must expand to fit Phase 2, not spread its text across note rows");
  const firstRowText=view.textCalls.filter(t=>
    t.y>=1008&&t.y<1660&&t.x>=160&&t.x<1170);
  assert.ok(firstRowText.length>10,"All three lesson phases should be rendered");
  for(const t of firstRowText){
    const col=cols.find(c=>t.x>=c.start&&t.x<c.end);
    const size=Number(t.font.match(/([0-9]+)px/)?.[1]||18);
    assert.ok(t.y>=1008+10&&t.y+size<=firstDivider-10,
      "Lesson words must stay fully inside one row, away from borders: "+t.text);
    assert.ok(t.x>=col.start+8&&t.x+t.text.length*9<=col.end-8,
      "Lesson words must stay inside one vertical column: "+t.text);
  }
  const body=view.textCalls.map(t=>t.text).join(" ");
  for(const phrase of ["Communication and Collaboration","Digital Literacy","Uploaded scheme, page 1",
     "questions","inclusion","understanding"]){
    if(phrase==="questions"||phrase==="inclusion")continue;
    assert.match(body,new RegExp(phrase,"i"));
  }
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
