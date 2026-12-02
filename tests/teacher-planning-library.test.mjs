import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const read=path=>fs.readFileSync(new URL("../"+path,import.meta.url),"utf8");
function loadUI(){
  let registered=null;
  const context={
    window:{EdusentiaParity:{registerView:item=>{registered=item;}}},
    console,Set,Map,Date,URLSearchParams,Error
  };
  vm.runInNewContext(read("frontend/teacher-planning-library.js"),context,{filename:"teacher-planning-library.js"});
  assert.equal(registered?.id,"teacher_library");
  assert.deepEqual(Array.from(registered?.roles||[]),["system_admin","principal","class_teacher","subject_teacher"]);
  return context.window.EdusentiaTeachingLibrary;
}
test("Official three-phase curriculum fields are preserved without inventing standards",()=>{
  const {planFromWeek}=loadUI();
  const base={week_number:1,source_page:1,curriculum:{
    strand:"Introduction to computing",
    topic:"Generation of computers and parts of a computer and other gadgets",
    sub_strand:"Generation of computers and parts of a computer and other gadgets",
    indicators:"B3.5.2.1.1",objectives:"Identify four computer parts",
    core_competencies:"Communication and collaboration",
    keywords:"computer, keyboard, monitor",
    references:"School computing textbook, page 8",
    phase1_starter:"Ask learners what computers they have seen",
    phase2_main:"Demonstrate parts and assess through matching",
    phase3_plenary:"Invite groups to recall each part"
  }};
  const output=planFromWeek(base);
  assert.equal(output.indicators,"B3.5.2.1.1");
  assert.equal(output.content_standard_code,"",
    "Do not mislabel an indicator as an unknown content-standard code");
  assert.equal(output.performance_indicator,"Identify four computer parts");
  assert.equal(output.core_competencies,"Communication and collaboration");
  assert.equal(output.keywords,"computer, keyboard, monitor");
  assert.equal(output.references,"School computing textbook, page 8");
  assert.equal(output.phase1_starter,base.curriculum.phase1_starter);
  assert.equal(output.phase2_main,base.curriculum.phase2_main);
  assert.equal(output.phase3_plenary,base.curriculum.phase3_plenary);
  assert.equal(base.curriculum.content_standard_code,undefined);
});
test("Confirmed scheme auto-generates editable missing planning content without overwriting curriculum",()=>{
  const {planFromWeek,planKeywords,planCompetencies}=loadUI();
  const curriculum={
    strand:"Introduction to computing",
    sub_strand:"Computer parts and other computing gadgets",
    topic:"Computer parts and other computing gadgets",
    objectives:"Identify a computer part and explain how it is used",
    indicators:"B3.5.2.1.1",
    activities:"Learners work in groups to compare computer parts and explain their functions.",
    assessment:"Match each computer part with its use"
  };
  const before=JSON.stringify(curriculum);
  const week={week_number:1,source_page:2,curriculum};
  const plan=planFromWeek(week,{subject_name:"Computing (ICT)"});
  assert.equal(plan.content_standard_code,"","A content-standard code must never be fabricated");
  assert.equal(plan.objectives,curriculum.objectives);
  assert.equal(plan.indicators,curriculum.indicators);
  assert.equal(plan.activities,curriculum.activities);
  for(const key of ["core_competencies","keywords","references","phase1_starter",
    "phase2_main","phase3_plenary","resources","assessment"]){
    assert.ok(plan[key]?.trim(),"Generated draft missing "+key);
  }
  assert.match(plan.core_competencies,/Communication and Collaboration/);
  assert.match(plan.core_competencies,/Digital Literacy/);
  assert.match(plan.keywords,/computer/i);
  assert.match(plan.references,/Uploaded scheme, page 2/);
  assert.match(plan.phase1_starter,/Computer parts and other computing gadgets/);
  assert.equal(plan.phase2_main,curriculum.activities);
  assert.match(plan.phase3_plenary,/summarise.*Computer parts/i);
  assert.equal(JSON.stringify(curriculum),before,"Source curriculum cannot be mutated");
  assert.equal(planKeywords({keywords:"my supplied vocabulary"}),"my supplied vocabulary");
  assert.equal(planCompetencies({core_competencies:"My approved competency"},"",""),
    "My approved competency");
});
test("SHS lessons never select the Primary/JHS three-phase template",()=>{
  const src=read("frontend/teacher-planning-library.js");
  assert.ok(src.includes("primaryJhsSelected()?(state.template||null):null"));
  assert.ok(src.includes('if(!primaryJhsSelected())state.template=""'));
  assert.ok(src.includes("Edusentia general / SHS A4 (built-in)"));
  assert.ok(src.includes("templateLibrary()+"));
  assert.ok(src.includes("const basicPdf=window.EdusentiaTeachingPDF?.classLevel?.(assignment.class_name)"));
  assert.ok(src.includes('if(byId("teacherLibraryTemplateUpload"))'));
});
test("Official built-in layout is default, while custom layout remains teacher selectable",()=>{
  const source=read("frontend/teacher-planning-library.js");
  assert.match(source,/if\(state\.template&&!templates\.some\(t=>t\.id===state\.template\)\)state\.template=""/);
  assert.match(source,/Edusentia official three-phase A4 \(built-in\)/);
  assert.match(source,/data-week-field="'\+field\+'"/);
  assert.match(source,/phase1_starter/);
  assert.match(source,/phase2_main/);
  assert.match(source,/phase3_plenary/);
  assert.match(source,/content_standard_code/);
  assert.match(source,/core_competencies/);
  assert.match(source,/references/);
});
test("Teacher Library appears only in intended navigation roles",()=>{
  const app=read("frontend/app.js");
  assert.match(app,/if\(\["class_teacher","subject_teacher"\]\.includes\(role\(\)\)\)/);
  assert.match(app,/order\.indexOf\("my_subjects"\)/);
  assert.match(app,/\.\.\.order\.slice\(0,index\+1\),"teacher_library",\.\.\.order\.slice\(index\+1\)/);
  assert.match(app,/else if\(\["system_admin","principal"\]\.includes\(role\(\)\)\)/);
  for(const role of ["parent_guardian","student","accounts_office"]){
    assert.doesNotMatch(app,new RegExp(role+":\\[[^\\n]+teacher_library"));
  }
  const html=read("frontend/index.html");
  assert.match(html,/teacher-planning-library\.js/);
  assert.match(html,/teacher-planning-pdf\.js/);
  assert.match(html,/pdfjs-3\.11\.174\.min\.js/);
});
test("Scheme parser respects numbered weeks and preserves source pages",()=>{
  const {textWeekParser}=loadUI();
  const pages=[
    "WEEK 1 Topic: Introduction to Computing Objectives: Identify key parts of a computer. Assessment: Label the diagram.",
    "WEEK 2 Topic: Data Processing Objectives: Explain input and output. Activities: Group demonstration."
  ];
  const weeks=textWeekParser(pages);
  assert.equal(weeks.length,2);
  assert.equal(weeks[0].week_number,1);
  assert.equal(weeks[1].source_page,2);
  assert.match(weeks[0].curriculum.topic,/Introduction to Computing/);
  assert.match(weeks[1].curriculum.raw,/Data Processing/);
  assert.equal(weeks[0].teacher_confirmed,false);
});
test("Scheme parser reads real BS3 Computing table-style weeks across two PDF pages",()=>{
  const {textWeekParser}=loadUI();
  // Reconstructed from the uploaded text-readable computing.pdf: table headers,
  // numbered row cells, strand, content standard and indicator. No OCR needed.
  const rows=Array.from({length:12},(_,i)=>{
    const content=i<6?
      "Generation of computers and parts of a computer and other gadgets":
      "Introduction to MS-Windows Interface";
    return [i+1,"Introduction to computing",content,"B3.5.2.1.1"].join("\t");
  });
  const pages=[
    "FIRST TERM SCHEME OF LEARNING, 2026/27 – BS3 COMPUTING\n"+
      "WEEKS\tSTRAND\tSUB STRANDS/ CONTENT STANDARD\tINDICATORS\n"+
      rows.slice(0,11).join("\n"),
    [rows[11],"13\tREVISION","14\tEND OF TERM ASSESSMENT",
      "15\tVACATION AND SBA ACTIVITIES"].join("\n")
  ];
  const weeks=textWeekParser(pages);
  assert.equal(weeks.length,15);
  assert.deepEqual(Array.from(weeks,w=>w.week_number),Array.from({length:15},(_,i)=>i+1));
  assert.equal(weeks[0].source_page,1);
  assert.equal(weeks[11].source_page,2);
  assert.equal(weeks[0].curriculum.strand,"Introduction to computing");
  assert.equal(weeks[0].curriculum.sub_strand,
    "Generation of computers and parts of a computer and other gadgets");
  assert.equal(weeks[0].curriculum.topic,
    "Generation of computers and parts of a computer and other gadgets");
  assert.equal(weeks[6].curriculum.topic,"Introduction to MS-Windows Interface");
  assert.equal(weeks[11].curriculum.indicators,"B3.5.2.1.1");
  assert.equal(weeks[12].curriculum.topic,"REVISION");
  assert.equal(weeks[13].curriculum.topic,"END OF TERM ASSESSMENT");
  assert.equal(weeks[14].curriculum.topic,"VACATION AND SBA ACTIVITIES");
  assert.equal(weeks[0].teacher_confirmed,false);
  assert.equal(weeks[0].curriculum.objectives,undefined,
    "Do not invent learning objectives absent from the uploaded scheme");
  assert.equal(weeks.filter(w=>w.week_number<=14).length,14,
    "Normal school 14-week limit excludes the vacation/SBA week 15");
});

test("PDF.js x-coordinate spacing preserves table cells and PDF row boundaries",()=>{
  const {pageTextWithColumns,textWeekParser}=loadUI();
  const item=(x,y,width,str)=>({str,width,transform:[1,0,0,1,x,y]});
  const items=[
    item(29,500,55,"WEEKS"),item(137,500,49,"STRAND"),
    item(304,500,220,"SUB STRANDS/ CONTENT STANDARD"),
    item(645,500,78,"INDICATORS"),
    item(47,480,9,"1"),item(95,480,128,"Introduction to computing"),
    item(240,480,325,"Generation of computers and parts of a computer and other gadgets"),
    item(595,480,52,"B3.5.2.1.1"),
    item(47,450,9,"2"),item(95,450,128,"Introduction to computing"),
    item(240,450,325,"Generation of computers and parts of a computer and other gadgets"),
    item(595,450,52,"B3.5.2.1.1")
  ];
  const text=pageTextWithColumns(items);
  assert.match(text,/WEEKS\tSTRAND\tSUB STRANDS\/ CONTENT STANDARD\tINDICATORS/);
  assert.match(text,/\n1\tIntroduction to computing\tGeneration of computers/);
  assert.match(text,/\n2\tIntroduction to computing\tGeneration of computers/);
  const weeks=textWeekParser([text]);
  assert.equal(weeks.length,2);
  assert.equal(weeks[0].curriculum.indicators,"B3.5.2.1.1");
});

test("Microsoft Word PDF.js wide-space items delimit cells in the uploaded table",()=>{
  const {pageTextWithColumns,textWeekParser}=loadUI();
  const item=(x,y,width,str)=>({str,width,transform:[1,0,0,1,x,y]});
  const items=[
    item(29,485,44,"WEEKS"),item(73,485,64," "),item(137,485,49,"STRAND"),
    item(186,485,118," "),item(304,485,216,"SUB STRANDS/ CONTENT STANDARD"),
    item(520,485,125," "),item(645,485,76,"INDICATORS"),
    item(47,470,6,"1"),item(53,470,42," "),
    item(95,470,59,"Introduction"),item(154,470,3," "),
    item(157,470,9,"to"),item(166,470,3," "),item(169,470,51,"computing"),
    item(220,470,20," "),item(240,470,325,"Generation of computers and parts of a computer and other gadgets"),
    item(565,470,30," "),item(595,470,49,"B3.5.2.1.1")
  ];
  const text=pageTextWithColumns(items);
  assert.match(text,/\n1\tIntroduction\s+to\s+computing\tGeneration of computers/);
  const weeks=textWeekParser([text]);
  assert.equal(weeks.length,1);
  assert.equal(weeks[0].curriculum.strand,"Introduction to computing");
  assert.equal(weeks[0].curriculum.topic,
    "Generation of computers and parts of a computer and other gadgets");
  assert.equal(weeks[0].curriculum.indicators,"B3.5.2.1.1");
});

test("Numbered narrative lists without table headers must not invent curriculum weeks",()=>{
  const {textWeekParser}=loadUI();
  const pages=["2026/27 scheme overview\n1 Read the introduction\n2 List resources\n3 Prepare equipment"];
  assert.equal(textWeekParser(pages).length,0);
});

test("Saved scheme re-extraction is available without duplicating the PDF or overwriting verified weeks",()=>{
  const source=read("frontend/teacher-planning-library.js");
  assert.match(source,/id="teacherLibraryReextract"/);
  assert.match(source,/byId\("teacherLibraryReextract"\)\.onclick=reextractSavedScheme/);
  const start=source.indexOf("async function reextractSavedScheme(){");
  const end=source.indexOf("async function uploadScheme(){",start);
  assert.ok(start>0&&end>start);
  const action=source.slice(start,end);
  assert.match(action,/fetchAttachment\("scheme",state\.scheme\)/);
  assert.match(action,/selectedWeeks\(\)\.some\(w=>w\.teacher_confirmed\)/);
  assert.match(action,/action\("weeks_save",\{scheme_id:state\.scheme,weeks\}\)/);
  assert.doesNotMatch(action,/rawUpload\(/);
});
test("Scheme parser combines continuation pages for a single week",()=>{
  const {textWeekParser}=loadUI();
  const weeks=textWeekParser(["Week 3 Topic: Mathematics","Continued exercises and guided activities"]);
  assert.equal(weeks.length,1);
  assert.match(weeks[0].curriculum.raw,/Continued exercises/);
});
test("Scheme parser never invents a numbered week from an unnumbered cover page",()=>{
  const {textWeekParser}=loadUI();
  assert.equal(textWeekParser(["School Scheme of Learning: Basic 4 Mathematics"]).length,0);
  const weeks=textWeekParser([
    "School Scheme of Learning: Basic 4 Mathematics. Term 1.",
    "Week 1 Topic: Multiplication Objectives: Calculate products.",
    "Continued: guided classroom practice."
  ]);
  assert.equal(weeks.length,1);
  assert.equal(weeks[0].week_number,1);
  assert.equal(weeks[0].source_page,2);
  assert.doesNotMatch(weeks[0].curriculum.raw,/School Scheme of Learning/);
  assert.match(weeks[0].curriculum.raw,/guided classroom practice/);
});

test("Scheme parser rejects invalid week numbers rather than clamping them into official weeks",()=>{
  const {textWeekParser}=loadUI();
  assert.equal(textWeekParser(["Week 0 Topic: Preliminary","Week 21 Topic: Extension"]).length,0);
  const weeks=textWeekParser([
    "Week 2 Topic: Addition",
    "Week 21 Topic: Out-of-range material",
    "Continuation of out-of-range material",
    "Week 3 Topic: Subtraction"
  ]);
  assert.deepEqual(Array.from(weeks,x=>x.week_number),[2,3]);
  assert.match(weeks[0].curriculum.raw,/Addition/);
  assert.doesNotMatch(weeks[0].curriculum.raw,/Out-of-range|Continuation/);
  assert.match(weeks[1].curriculum.raw,/Subtraction/);
});

test("Scheme parser distinguishes Strand from Sub-Strand labels",()=>{
  const {textWeekParser}=loadUI();
  const [onlySub]=textWeekParser(["Week 1 Sub-Strand: Numbers Topic: Counting"]);
  assert.equal(onlySub.curriculum.sub_strand,"Numbers");
  assert.equal(onlySub.curriculum.strand,undefined);
  const [both]=textWeekParser(["Week 2 Strand: Number Sub-Strand: Whole numbers Topic: Addition"]);
  assert.equal(both.curriculum.strand,"Number");
  assert.equal(both.curriculum.sub_strand,"Whole numbers");
});

test("Unparseable or image-only scheme upload keeps manual-verification warning visible",()=>{
  const source=read("frontend/teacher-planning-library.js");
  const start=source.indexOf("async function uploadScheme(){");
  const end=source.indexOf("async function uploadTemplate(){",start);
  assert.ok(start>0&&end>start);
  const upload=source.slice(start,end);
  assert.match(upload,/let parsed=\[\],extractionWarning=""/);
  assert.match(upload,/if\(extractionWarning\)info\(extractionWarning,"warning"\)/);
  assert.match(upload,/else if\(!parsed\.length\)info\("Scheme PDF saved,[\s\S]*?,"warning"\)/);
  assert.match(upload,/else info\("PDF uploaded; "\+parsed\.length\+" weeks extracted\./);
  assert.ok(upload.indexOf("await render();")<upload.indexOf("if(extractionWarning)"));
});

test("Drafts retain supplied content with editable teaching activities",()=>{
  const {planFromWeek}=loadUI();
  const plan=planFromWeek({
    source_page:3,curriculum:{topic:"Fractions",objectives:"Represent one half",
      resources:"Paper strips",activities:"Fold paper strips into halves",assessment:"Exit ticket"}
  });
  assert.equal(plan.topic,"Fractions");
  assert.equal(plan.objectives,"Represent one half");
  assert.equal(plan.activities,"Fold paper strips into halves");
  assert.equal(plan.source_page,3);
});
test("NIS Basic 3 Computing auto-suggestions match approved curriculum and stay separate from source",()=>{
  const {suggestWeekDetails}=loadUI();
  const curriculum={strand:"Introduction to computing",
    topic:"Generation of computers and parts of a computer and other gadgets",
    sub_strand:"Generation of computers and parts of a computer and other gadgets",
    indicators:"B3.5.2.1.1",raw:"Original scheme text"};
  const original=JSON.stringify(curriculum);
  const first=suggestWeekDetails({week_number:1,curriculum},{subject_name:"Computing (ICT)"});
  assert.match(first.objectives,/identify at least four major computer parts/);
  assert.match(first.resources,/keyboard, mouse, system unit/);
  assert.match(first.activities,/small groups to match pictures/);
  assert.match(first.assessment,/labelling exercise/);
  assert.equal(JSON.stringify(curriculum),original,"Suggestions must not mutate source curriculum");
  assert.equal(first.strand,undefined);
  assert.equal(first.indicators,undefined);
  assert.equal(first.raw,undefined);
  assert.equal(first.topic,undefined);
});
test("Alternative suggestions are meaningful, topic-aware, local and free of AI calls",()=>{
  const {suggestWeekDetails}=loadUI();
  const week={curriculum:{topic:"Introduction to MS-Windows Interface",indicators:"B3.5.2.1.1"}};
  const alternatives=[0,1,2].map(index=>suggestWeekDetails(week,{subject_name:"Computing (ICT)"},index));
  assert.equal(new Set(alternatives.map(x=>x.activities)).size,3);
  assert.ok(alternatives.every(x=>/Windows|desktop|interface|Start menu/i.test(
    x.objectives+" "+x.activities+" "+x.resources)));
  const unknown=suggestWeekDetails({curriculum:{topic:"Water filtration and clean water"}},
    {subject_name:"Science"});
  assert.match(unknown.objectives,/Water filtration and clean water/);
  assert.match(unknown.assessment,/Water filtration and clean water/);
  const maths=suggestWeekDetails({curriculum:{topic:"Fractions"}},{subject_name:"Mathematics"});
  assert.match(maths.objectives,/three related practice tasks/);
  const revision=suggestWeekDetails({curriculum:{topic:"REVISION"}});
  assert.match(revision.activities,/Review the week's priority concepts/);
  const assessment=suggestWeekDetails({curriculum:{topic:"END OF TERM ASSESSMENT"}});
  assert.match(assessment.assessment,/school's approved criteria/);
  assert.deepEqual(Object.keys(suggestWeekDetails({curriculum:{}})),[]);
});
test("Teacher's saved text is never replaced by suggestions in lesson plan content",()=>{
  const {suggestWeekDetails,planFromWeek}=loadUI();
  const week={source_page:1,curriculum:{
    topic:"Generation of computers and parts of a computer and other gadgets",
    objectives:"My teacher-designed objective",activities:"My classroom plan",
    resources:"My classroom resources",assessment:"My own evaluation"
  }};
  const suggested=suggestWeekDetails(week,{subject_name:"Computing (ICT)"});
  const result=planFromWeek(week);
  assert.notEqual(suggested.objectives,result.objectives);
  assert.equal(result.objectives,"My teacher-designed objective");
  assert.equal(result.activities,"My classroom plan");
  assert.equal(result.resources,"My classroom resources");
  assert.equal(result.assessment,"My own evaluation");
});
test("Week editor auto-fills only suggestions and requires explicit teacher save/confirmation",()=>{
  const code=read("frontend/teacher-planning-library.js");
  assert.match(code,/SUGGESTED_WEEK_FIELDS=\["objectives","resources","activities","assessment"\]/);
  assert.match(code,/if\(!norm\(values\[field\]\)&&norm\(suggestions\[field\]\)\)/);
  assert.match(code,/if\(savedDraft\)for\(const field of/);
  assert.match(code,/el\.querySelectorAll\("\[data-week-field\]"\)\.forEach\(node=>node\.oninput=captureWeekDraft\)/);
  assert.match(code,/id="teacherLibraryRegenerateSuggestions"/);
  assert.match(code,/id="teacherLibraryFillSuggestions"/);
  assert.match(code,/typeof window\.EdusentiaConfirm!=="function"/);
  assert.match(code,/state\.weekDrafts\.delete\(weekDraftKey\(number\)\)/);
  assert.match(code,/if\(confirmation\)confirmation\.checked=false/);
  assert.doesNotMatch(code,/api\/teaching-library\/ai\/draft.*suggestWeekDetails/);
});
test("Timetable date scheduler skips dates outside term and uses actual session periods",()=>{
  const {scheduleWeek}=loadUI();
  const term={start_date:"2026-09-01",end_date:"2026-09-18"};
  const slots=[
    {day_of_week:"Wednesday",subject_id:"s",period_start:"09:00",period_end:"09:40"},
    {day_of_week:"Wednesday",subject_id:"s",period_start:"10:20",period_end:"11:00"},
    {day_of_week:"Friday",subject_id:"different",period_start:"10:00",period_end:"10:45"}
  ];
  const first=scheduleWeek(1,["Monday","Wednesday","Friday"],term,slots,"s");
  assert.equal(first.length,3);
  assert.equal(first[0].lesson_date,"2026-09-02");
  assert.equal(first[1].session_index,2);
  assert.equal(first[1].period_start,"10:20");
  const last=scheduleWeek(4,["Monday","Wednesday"],term,slots,"s");
  assert.equal(last.length,0);
  assert.equal(first.some(item=>item.lesson_date==="2026-08-31"),false);
});
test("Two selected teaching days produce exactly one dated weekly draft with independent phases",()=>{
  const {scheduleWeek,weeklyLessonDraft,groupScheduledDays}=loadUI();
  const term={start_date:"2026-09-07",end_date:"2026-12-18"};
  const slots=scheduleWeek(1,["Tuesday","Wednesday"],term,[
    {day_of_week:"Tuesday",subject_id:"ict",period_start:"08:00",period_end:"08:40"},
    {day_of_week:"Wednesday",subject_id:"ict",period_start:"10:10",period_end:"10:50"}
  ],"ict");
  const week={scheme_id:"scheme",week_number:1,source_page:2,curriculum:{
    strand:"Introduction to computing",topic:"Computer parts",
    objectives:"Identify and describe computer parts",
    activities:"Use labelled diagrams to compare computer components",
    assessment:"Identify three parts and explain their functions"
  }};
  const draft=weeklyLessonDraft(week,slots,{subject_name:"Computing (ICT)"});
  assert.equal(draft.week_number,1);
  assert.equal(draft.lesson_date,"2026-09-08");
  assert.equal(draft.lesson_content.weekly_days.length,2);
  const [tuesday,wednesday]=draft.lesson_content.weekly_days;
  assert.equal(tuesday.day_of_week,"Tuesday");
  assert.equal(wednesday.day_of_week,"Wednesday");
  assert.equal(tuesday.lesson_date,"2026-09-08");
  assert.equal(wednesday.lesson_date,"2026-09-09");
  assert.equal(wednesday.periods[0].period_start,"10:10");
  assert.notEqual(tuesday.phase1_starter,wednesday.phase1_starter);
  assert.notEqual(tuesday.phase2_main,wednesday.phase2_main);
  assert.notEqual(tuesday.phase3_plenary,wednesday.phase3_plenary);
  assert.match(wednesday.phase2_main,/Assessment:/);
  assert.equal(groupScheduledDays(slots).length,2);
});
test("Multiple periods on one weekday remain in one dated weekly row",()=>{
  const {weeklyLessonDraft}=loadUI();
  const week={scheme_id:"scheme",week_number:1,curriculum:{topic:"Fractions"}};
  const draft=weeklyLessonDraft(week,[
    {lesson_date:"2026-09-08",day_of_week:"Tuesday",period_start:"08:00",period_end:"08:40",session_index:1},
    {lesson_date:"2026-09-08",day_of_week:"Tuesday",period_start:"10:00",period_end:"10:40",session_index:2},
    {lesson_date:"2026-09-09",day_of_week:"Wednesday",period_start:"11:00",period_end:"11:40",session_index:1}
  ],{subject_name:"Mathematics"});
  assert.equal(draft.lesson_content.weekly_days.length,2);
  assert.equal(draft.lesson_content.weekly_days[0].periods.length,2);
  assert.equal(draft.lesson_content.weekly_days[1].periods.length,1);
});
test("Earlier individual day records are grouped for PDF display without rewriting their approval states",()=>{
  const {groupedPlanRows}=loadUI();
  const items=[
    {id:"tue",scheme_id:"s",class_id:"c",subject_id:"sub",teacher_profile_id:"teacher",week_number:1,
      lesson_date:"2026-09-08",status:"approved"},
    {id:"wed",scheme_id:"s",class_id:"c",subject_id:"sub",teacher_profile_id:"teacher",week_number:1,
      lesson_date:"2026-09-09",status:"draft"}
  ];
  const before=JSON.stringify(items);
  const grouped=groupedPlanRows(items);
  assert.equal(grouped.length,1);
  assert.equal(grouped[0].length,2);
  assert.equal(JSON.stringify(items),before);
});
test("Timetable periods are ordered chronologically before assigning session numbers",()=>{
  const {scheduleWeek}=loadUI();
  const term={start_date:"2026-09-01",end_date:"2026-09-18"};
  const unordered=[
    {day_of_week:"Wednesday",subject_id:"science",period_start:"11:00",period_end:"11:40"},
    {day_of_week:"Wednesday",subject_id:"science",period_start:"08:30",period_end:"09:10"},
    {day_of_week:"Wednesday",subject_id:"science",period_start:"10:00",period_end:"10:40"}
  ];
  const periods=scheduleWeek(1,["Wednesday"],term,unordered,"science");
  assert.equal(periods.length,3);
  assert.deepEqual(Array.from(periods,x=>x.period_start),["08:30","10:00","11:00"]);
  assert.deepEqual(Array.from(periods,x=>x.session_index),[1,2,3]);
});

test("Worker routes require tenant session and prevent arbitrary file access",()=>{
  const routes=read("worker/src/routes.ts");
  const worker=read("worker/src/teaching-library.ts");
  assert.match(routes,/handleTeachingLibrary\(request,env,sql,ctx,requestId\)/);
  assert.match(routes,/passwordChangeRequired&&!\(method==="GET"/);
  assert.match(worker,/ROLES\.has\(ctx\.role\)/);
  assert.match(worker,/teaching_library_action/);
  assert.match(worker,/\/api\/teaching-library\/file/);
  assert.match(worker,/ctx\.tenantId/);
  assert.match(worker,/get\(key\)/);
  assert.match(worker,/await env\.OBJECTS\.delete\(key\)/);
});
test("Migrations remain isolated to Neon and are wired to tenant template installer",()=>{
  const installer=read("database/reference-compat/install-operational-parity.sh");
  const schema=read("database/reference-compat/0089_teacher_planning_library.sql");
  const actions=read("database/reference-compat/0090_teacher_planning_library_api.sql");
  assert.match(installer,/0089_teacher_planning_library\.sql/);
  assert.match(installer,/0090_teacher_planning_library_api\.sql/);
  assert.match(schema,/ENABLE ROW LEVEL SECURITY/i);
  assert.match(schema,/NO FORCE ROW LEVEL SECURITY/i);
  assert.match(actions,/SECURITY DEFINER/);
  assert.match(actions,/teaching_library_assigned/);
  assert.match(actions,/teacher_confirmed/);
  assert.match(actions,/REVOKE ALL ON TABLE/i);
  assert.doesNotMatch(actions,/auth\.users|supabase\.co\/auth/);
});
test("PDF renderer declares a correctly counted PDF cross-reference table",async()=>{
  const transparentJpeg="data:image/jpeg;base64,/9j/2Q==";
  const noop=()=>{};
  const ctx={fillRect:noop,fillText:noop,drawImage:noop,save:noop,restore:noop,
    strokeRect:noop,beginPath:noop,moveTo:noop,lineTo:noop,stroke:noop,setLineDash:noop,
    measureText:t=>({width:String(t).length*8}),set font(v){},set fillStyle(v){}};
  const win={};
  const context={window:win,document:{createElement:()=>({
    width:0,height:0,getContext:()=>ctx,toDataURL:()=>transparentJpeg
  })},TextEncoder,Uint8Array,Blob,atob,Promise,Image:class {}};
  vm.runInNewContext(read("frontend/teacher-planning-pdf.js"),context);
  const blob=await win.EdusentiaTeachingPDF.build({
    plan:{lesson_date:"2026-09-02",week_number:1,session_index:1,lesson_content:{topic:"Computing"}},
    schoolName:"School"
  });
  const bytes=new Uint8Array(await blob.arrayBuffer());
  const start=new TextDecoder().decode(bytes.slice(0,40));
  assert.match(start,/^%PDF-1\.4/);
  const pdf=new TextDecoder("latin1").decode(bytes);
  assert.match(pdf,/\/Size 6/);
  assert.match(pdf,/\/Count 1/);
  assert.match(pdf,/startxref/);
});
