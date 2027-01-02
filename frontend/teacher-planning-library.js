(() => {
  "use strict";
  const P=window.EdusentiaParity;if(!P)return;
  const {registerView,api,role,esc,loading,empty,pageError,byId,friendly,downloadBlob,safeName}=P;
  const DAYS=["Monday","Tuesday","Wednesday","Thursday","Friday"];
  const KEYS=[
    ["strand","Strand / Unit"],["sub_strand","Sub-Strand"],
    ["topic","Topic / Subtopic"],["objectives","Learning Objectives"],
    ["indicators","Content Standards / Indicators"],["prior_knowledge","Prior Knowledge"],
    ["resources","Teaching / Learning Resources"],["introduction","Starter / Introduction"],
    ["activities","Learning Activities"],["differentiation","Differentiation / Inclusion"],
    ["assessment","Assessment / Evaluation"],["reflection","Reflection / Follow-up"],
    ["content_standard_code","Content standard (code)"],
    ["performance_indicator","Performance indicator"],
    ["core_competencies","Core competencies"],["keywords","Key words"],
    ["references","References"],["phase1_starter","Phase 1: Starter"],
    ["phase2_main","Phase 2: Main, including assessment"],
    ["phase3_plenary","Phase 3: Plenary / Reflections"]
  ];
  const LABELS={
    strand:/\bstrand\s*[:\-]/i,
    sub_strand:/\bsub[- ]?strand\s*[:\-]/i,
    objectives:/\b(learning\s+objectives?|specific\s+objectives?|objectives?)\s*[:\-]/i,
    topic:/\b(topic|sub[- ]?topic|content)\s*[:\-]/i,
    indicators:/\b(indicator|content\s+standard)\s*[:\-]/i,
    resources:/\b(resources|teaching\s+and\s+learning\s+materials|t[lm]m)\s*[:\-]/i,
    activities:/\b(activities|teaching\s+and\s+learning\s+activities|learner\s+activities)\s*[:\-]/i,
    assessment:/\b(assessment|evaluation)\s*[:\-]/i
  };
  const state={context:null,year:"",term:"",classId:"",subject:"",scheme:"",template:"",timetable:[],timetableKey:"",days:new Set(["Monday","Wednesday","Friday"]),count:3,selectedWeek:1,busy:false,section:"overview",planStatus:"all",resourceCategory:"all",showArchivedResources:false,weekDrafts:new Map(),suggestionVariants:new Map()};
  const norm=v=>String(v??"").trim();
  const arr=v=>Array.isArray(v)?v:[];
  const roleReviewer=()=>["principal","system_admin"].includes(role());
  const selectedClassName=()=>arr(state.context?.assignments)
    .find(a=>a.class_id===state.classId)?.class_name||"";
  const primaryJhsSelected=()=>window.EdusentiaTeachingPDF?.classLevel?.(selectedClassName())==="basic";
  const apiBase=()=>String(window.EDS_MASTER_CONFIG?.apiBaseUrl||"").replace(/\/+$/,"");
  const field=(key,value="")=>'<label class="field"><span>'+esc(KEYS.find(x=>x[0]===key)?.[1]||key)+'</span><textarea data-plan-field="'+esc(key)+'" rows="3">'+esc(value)+'</textarea></label>';
  const opt=(rows,id,label,value,placeholder="Select")=>'<option value="">'+esc(placeholder)+'</option>'+
    arr(rows).map(r=>'<option value="'+esc(r[id])+'"'+(String(r[id])===String(value)?' selected':'')+'>'+esc(r[label]||"")+'</option>').join("");
  const info=(text,type="info")=>{const el=byId("teacherLibraryAlert");if(!el)return;el.textContent=norm(text);el.dataset.kind=type;el.hidden=!text;};
  const fail=e=>info(friendly(e)||String(e),"error");
  async function action(op,data={}){
    const result=await api().request("/api/teaching-library/action/"+op,{method:"POST",body:data});
    return result?.result||{};
  }
  async function reload(){
    const shell=window.EdusentiaShell?.state,target=shell?.teacherLessonTarget;
    if(target)delete shell.teacherLessonTarget;
    const response=await api().request("/api/teaching-library/context");
    state.context=response?.result||{};
    if(target&&shell.session===target.session&&!roleReviewer()&&state.context.settings?.enabled===true){
      const assigned=arr(state.context.assignments).some(a=>a.class_id===target.classId&&a.subject_id===target.subject);
      const term=arr(state.context.terms).find(t=>t.id===target.term);
      if(!assigned||!term)throw new Error("This assignment is unavailable in Teacher Library. Check the academic term and teaching assignments.");
      Object.assign(state,{year:term.academic_year_id,term:term.id,classId:target.classId,subject:target.subject,section:"weekly",planStatus:"all",scheme:""});
    }
    const years=arr(state.context.academic_years);
    if(!years.some(y=>y.id===state.year))state.year=(years.find(y=>y.is_active)||years[0]||{}).id||"";
    const terms=arr(state.context.terms).filter(t=>t.academic_year_id===state.year);
    if(!terms.some(t=>t.id===state.term))state.term=(terms.find(t=>t.is_active)||terms[0]||{}).id||"";
    const assignments=arr(state.context.assignments);
    const currentClassAssignments=assignments.filter(a=>a.class_id===state.classId);
    if(!currentClassAssignments.length){
      state.classId=assignments[0]?.class_id||"";
      state.subject=assignments[0]?.subject_id||"";
    }else if(!currentClassAssignments.some(a=>a.subject_id===state.subject)){
      // A class change deliberately clears the old subject. Keep the selected
      // class and choose its first assigned subject, not the first class overall.
      state.subject=currentClassAssignments[0]?.subject_id||"";
    }
    const schemes=selectedSchemes();
    if(!schemes.some(s=>s.id===state.scheme))state.scheme=schemes[0]?.id||"";
    const availableWeeks=selectedWeeks();
    if(availableWeeks.length&&!availableWeeks.some(w=>Number(w.week_number)===state.selectedWeek))
      state.selectedWeek=Number(availableWeeks[0].week_number);
    const templates=arr(state.context.templates);
    // The completed Edusentia three-phase form is the system default. A school
    // can explicitly select an uploaded layout without changing other schools.
    if(state.template&&!templates.some(t=>t.id===state.template))state.template="";
    if(!primaryJhsSelected())state.template="";
    // A refreshed API result is a new object on every render. Re-load timetable
    // only when the teaching assignment changes; otherwise preserve the teacher\'s
    // explicitly selected weekdays while switching sections or saving records.
    const timetableKey=[state.year,state.classId,state.subject].join("|");
    if(state.timetableKey!==timetableKey){
      state.timetableKey=timetableKey;
      await refreshTimetable();
    }
  }
  function selectedSchemes(){return arr(state.context?.schemes).filter(s=>
    s.academic_year_id===state.year&&s.term_id===state.term&&
    (roleReviewer()||(s.class_id===state.classId&&s.subject_id===state.subject)));
  }
  function selectedWeeks(){return arr(state.context?.weeks).filter(w=>w.scheme_id===state.scheme).sort((a,b)=>a.week_number-b.week_number);}
  function selectedPlans(){return arr(state.context?.plans).filter(p=>
    p.academic_year_id===state.year&&p.term_id===state.term&&
    (roleReviewer()||(p.class_id===state.classId&&p.subject_id===state.subject)))
    .sort((a,b)=>String(a.lesson_date).localeCompare(String(b.lesson_date))||a.session_index-b.session_index);
  }
  function matchingAssignments(){return arr(state.context?.assignments).filter(a=>a.class_id===state.classId);}
  function currentAssignment(){return arr(state.context?.assignments).find(a=>a.class_id===state.classId&&a.subject_id===state.subject)||{};}
  function currentTerm(){return arr(state.context?.terms).find(t=>t.id===state.term)||{};}
  function dateISO(d){return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");}
  function mondayOf(dateText){
    const d=new Date(String(dateText)+"T12:00:00");
    if(Number.isNaN(d.valueOf()))throw new Error("The selected academic term must have valid dates");
    const offset=(d.getDay()+6)%7;d.setDate(d.getDate()-offset);
    return d;
  }
  function addDays(date,count){const next=new Date(date);next.setDate(next.getDate()+count);return next;}
  function selectedTeachingDays(count,previous,timetable){
    // Keep a teacher\'s current choices first, then prefer assigned timetable days.
    // Do not silently replace Wednesday/Friday with Monday/Tuesday when the
    // "teaching days per week" selector changes.
    const selected=DAYS.filter(day=>previous.has(day));
    const scheduled=DAYS.filter(day=>arr(timetable).some(t=>t.day_of_week===day));
    return new Set([...new Set([...selected,...scheduled,...DAYS])].slice(0,count));
  }
  // Scheme-of-learning PDFs often use a true table: the first column contains
  // bare numerals, not "Week 1". Preserve column boundaries supplied by PDF.js
  // and never infer missing learning objectives or classroom activities.
  function numberedTableWeeks(pages){
    const weeks=new Map();
    let inTable=false,current=null;
    pages.forEach((page,pageIndex)=>{
      const lines=String(page??"").replace(/\r\n?/g,"\n").split("\n").map(norm);
      const combined=lines.join(" ");
      if(/\bweeks?\b/i.test(combined)&&/\bstrand\b/i.test(combined)&&
         /\b(?:indicators?|content standards?|sub[- ]?strands?|topics?)\b/i.test(combined))
        inTable=true;
      if(!inTable)return;
      let started=false;
      for(const line of lines){
        if(!line||/\bscheme of learning\b/i.test(line)||
           /^weeks?\b/i.test(line)||/^indicators?\b/i.test(line))continue;
        const match=line.match(/^(\d{1,2})[ \t]+(.+)$/);
        if(!match){
          // Only consume an unnumbered continuation within the same table page.
          if(started&&current!==null&&weeks.has(current)){
            const previous=weeks.get(current);
            previous.curriculum.raw=norm(previous.curriculum.raw+" "+line).slice(0,8000);
          }
          continue;
        }
        const number=Number(match[1]),raw=norm(match[2]);
        if(number<1||number>20||!/[a-z]/i.test(raw)){current=null;continue;}
        const cells=raw.split(/\t+|\s{3,}/).map(cell=>norm(cell).replace(/\s+/g," ").replace(/\s*-\s*/g,"-")).filter(Boolean);
        let strand="",subStrand="",indicators="",topic=raw;
        const parts=[...cells];
        if(parts.length>1&&/^[A-Z]\d+(?:\.\d+){2,}$/i.test(parts.at(-1)))
          indicators=parts.pop();
        else {
          // Fall back when a PDF loses the last table-column boundary.
          const code=raw.match(/\b([A-Z]\d+(?:\.\d+){2,})\s*$/i);
          if(code)indicators=code[1];
        }
        if(parts.length>=2){
          strand=parts[0];
          subStrand=parts.slice(1).join(" ");
          topic=subStrand;
        }else if(indicators){
          topic=raw.replace(new RegExp(indicators.replace(/\./g,"\\.")+"\\s*$"),"").trim();
        }
        const curriculum={raw,topic};
        if(strand)curriculum.strand=strand;
        if(subStrand)curriculum.sub_strand=subStrand;
        if(indicators)curriculum.indicators=indicators;
        const previous=weeks.get(number);
        weeks.set(number,{
          week_number:number,source_page:previous?.source_page||pageIndex+1,
          curriculum:previous?{...previous.curriculum,...curriculum}:curriculum,
          teacher_confirmed:false
        });
        started=true;current=number;
      }
    });
    return [...weeks.values()].sort((a,b)=>a.week_number-b.week_number);
  }
  // PDF.js text items include x/y coordinates and span widths. Mark gaps
  // between cells with tabs while retaining line breaks across table rows.
  function pageTextWithColumns(items){
    let previousY=null,previousEndX=null,text="";
    for(const item of arr(items)){
      const content=String(item.str||"");
      if(!content)continue;
      const y=Number(item.transform?.[5]||0);
      const x=Number(item.transform?.[4]||0);
      const width=Number(item.width||0);
      if(previousY!==null&&Math.abs(previousY-y)>8)text+="\n";
      else if(/^\s+$/.test(content)&&width>12){
        // Word PDFs encode table-cell gaps as *wide space items*, not x gaps.
        text+="\t";previousY=y;previousEndX=x+width;continue;
      }
      else if(previousEndX!==null&&Number.isFinite(x)&&Number.isFinite(previousEndX)&&
              x-previousEndX>12)text+="\t";
      else if(text&&!text.endsWith("\n")&&!text.endsWith("\t")&&!/\s$/.test(text))text+=" ";
      text+=content;
      previousY=y;previousEndX=x+width;
    }
    return text;
  }
  function textWeekParser(pages){
    const tableWeeks=numberedTableWeeks(pages);
    if(tableWeeks.length)return tableWeeks;
    const weeks=new Map();
    // Do not invent Week 1 from cover pages before the first explicit week label.
    let current=null;
    pages.forEach((page,pageIndex)=>{
      const text=norm(page);
      if(!text)return;
      const matches=[...text.matchAll(/\b(?:week|wk)\s*[:.\-]?\s*(\d{1,2})\b/gi)];
      if(!matches.length){
        // An unnumbered continuation belongs only to an explicitly recognized week.
        if(current===null)return;
        const prev=weeks.get(current);
        if(!prev)return;
        prev.curriculum.raw=norm((prev.curriculum.raw||"")+" "+text).slice(0,8000);
        return;
      }
      const before=text.slice(0,matches[0].index).trim();
      if(before&&weeks.has(current)){
        const prior=weeks.get(current);prior.curriculum.raw=norm((prior.curriculum.raw||"")+" "+before).slice(0,8000);
      }
      matches.forEach((match,i)=>{
        const number=Number(match[1]);
        // Out-of-range labels must not be silently relabeled as Weeks 1 or 20.
        // Also stop treating their following pages as continuations of a valid week.
        if(!Number.isInteger(number)||number<1||number>20){current=null;return;}
        current=number;
        const section=text.slice((match.index||0)+match[0].length,
          i+1<matches.length?matches[i+1].index:undefined).trim();
        const prior=weeks.get(current)||{week_number:current,source_page:pageIndex+1,curriculum:{}};
        prior.curriculum.raw=norm((prior.curriculum.raw||"")+" "+section).slice(0,8000);
        weeks.set(current,prior);
      });
    });
    return [...weeks.values()].sort((a,b)=>a.week_number-b.week_number).map(week=>{
      const raw=week.curriculum.raw||"";
      for(const [key,re] of Object.entries(LABELS)){
        const m=re.exec(raw);
        if(!m)continue;
        // "Strand" is a substring of "Sub-Strand" or "Sub Strand".
        // Never invent a Strand value from a Sub-Strand label.
        if(key==="strand"){
          const sub=LABELS.sub_strand.exec(raw);
          if(sub&&m.index>=sub.index&&m.index<sub.index+sub[0].length)continue;
        }
        const next=Object.values(LABELS).map(x=>{const z=x.exec(raw.slice(m.index+m[0].length));return z?m.index+m[0].length+z.index:raw.length;})
          .filter(pos=>pos>m.index).sort((a,b)=>a-b)[0]||raw.length;
        week.curriculum[key]=raw.slice(m.index+m[0].length,next).trim().slice(0,1200);
      }
      if(!week.curriculum.topic)week.curriculum.topic=raw.split(/[.;\n]/)[0]?.trim().slice(0,140)||"";
      week.curriculum.source_page=week.source_page;
      return {...week,teacher_confirmed:false};
    });
  }
  const SUGGESTED_WEEK_FIELDS=["objectives","resources","activities","assessment"];
  // This is a free, browser-local planning aide, NOT model-generated curriculum.
  // The original scheme/indicator remains authoritative and untouched.
  // Suggestions are not persisted or verified until the teacher explicitly saves.
  function suggestWeekDetails(week,assignment={},variant=0){
    const c=week?.curriculum||{};
    const topic=norm(c.topic||c.sub_strand).replace(/\s+/g," ").slice(0,180);
    if(!topic||topic.length<3)return {};
    const subject=norm(assignment.subject_name||"");
    const lower=(topic+" "+norm(c.strand)+" "+subject).toLowerCase();
    // Repeated scheme topics use different teaching approaches in successive weeks.
    const version=((Math.trunc(Number(variant)||0)+Math.max(0,Number(week?.week_number||1)-1))%3+3)%3;
    const examples={
      hardware:[
        {
          objectives:"By the end of the lesson, learners should be able to identify at least four major computer parts, recognize two other computing gadgets, and describe the uses of three identified devices.",
          resources:"Desktop computer or labelled pictures, monitor, keyboard, mouse, system unit, tablet or smartphone illustrations, flashcards, whiteboard and markers.",
          activities:"Begin with questions about computers learners have seen. Demonstrate or display computer parts and explain their functions. Organize learners into small groups to match pictures of devices with their names and uses. Conclude with a short class discussion and recap.",
          assessment:"Ask learners to identify four computer parts, match three parts to their functions, and name two other computing gadgets. Assess responses through oral questioning and a short labelling exercise."
        },
        {
          objectives:"Learners will name common computer parts, distinguish a computer from other digital gadgets, and explain how selected devices are used in everyday life.",
          resources:"Computer or device photographs, a keyboard and mouse where available, labels for matching, chalkboard or whiteboard, and paper for sketches.",
          activities:"Invite learners to share where they have seen computers. Display parts and let pairs label them. Discuss familiar gadgets and guide small groups to sort pictures by purpose. Invite learners to explain their choices and correct misconceptions.",
          assessment:"Use a picture-based identification task and ask each learner to describe one computer part and one other gadget. Check explanations, not memorized labels alone."
        },
        {
          objectives:"Learners will recognize key components of a computer, identify examples of other computing gadgets, and demonstrate understanding of at least three component functions.",
          resources:"A functioning computer if available, printed component diagrams, device flashcards, labelled worksheets, and writing materials.",
          activities:"Begin with a brief visual quiz. Model safe observation of a computer, then rotate pairs through picture or device identification stations. Have groups prepare a simple parts-and-functions chart and present it to the class.",
          assessment:"Observe group demonstrations and collect short diagrams where learners label parts, explain three functions, and identify additional computing gadgets."
        }
      ],
      windows:[
        {
          objectives:"Learners will identify the main features of the Microsoft Windows desktop, recognize common icons, and explain how the Start menu and taskbar support basic navigation.",
          resources:"Computer with Windows where available, projected or printed desktop screenshots, icon cards, labelled interface diagrams, and whiteboard.",
          activities:"Display a Windows desktop and invite learners to name visible items. Model the Start menu, taskbar, and icons without changing system settings. Let pairs match labels to a desktop diagram, then practise identifying each feature.",
          assessment:"Give learners a desktop illustration to label. Ask them to point out the Start menu, taskbar, and two icons and explain one use of each."
        },
        {
          objectives:"Learners will distinguish desktop icons from the taskbar, locate the Start menu, and use appropriate vocabulary to describe the Windows interface.",
          resources:"Windows interface pictures, labelled cards, classroom computer if available, and worksheets.",
          activities:"Begin with a recap of familiar computer parts. Compare an unlabelled interface image with a labelled version. Guide learners through a safe demonstration, followed by pair work to explain what each interface feature does.",
          assessment:"Ask learners to identify and explain at least three Windows interface features using a visual checklist or practical demonstration."
        },
        {
          objectives:"Learners will recognize key Windows desktop elements and describe a simple, safe sequence for navigating the interface.",
          resources:"Computer or laptop, offline screenshots of the Windows desktop, flashcards, and drawing materials.",
          activities:"Ask what learners see when a computer starts. Introduce the desktop, icons, Start menu, and taskbar. Groups arrange interface cards in a guided navigation sequence before reviewing the actual screen or screenshot.",
          assessment:"Conduct a short oral or picture-based quiz and ask learners to demonstrate or explain how to locate the Start menu and taskbar."
        }
      ],
      revision:[
        {
          objectives:"Learners will recall key concepts covered in this term, explain areas of uncertainty, and improve performance on previously taught skills.",
          resources:"Previously used lesson notes, curriculum diagrams, topic flashcards, practice questions and a summary chart.",
          activities:"Review the week's priority concepts through guided questioning. Organize short group tasks that revisit difficult examples. Discuss responses and correct misunderstandings before independent practice.",
          assessment:"Use short recall and application questions drawn from previously confirmed scheme topics. Record common errors and plan targeted follow-up."
        },
        {
          objectives:"Learners will summarize important ideas from earlier weeks and demonstrate improved understanding through supervised practice.",
          resources:"Earlier confirmed scheme weeks, revision cards, teacher-created examples and writing materials.",
          activities:"Invite learners to list topics needing review, then rotate through short revision stations. Provide additional support for difficult concepts and finish with peer explanation.",
          assessment:"Review learner responses to a mixed set of revision tasks and give immediate formative feedback."
        },
        {
          objectives:"Learners will consolidate foundational knowledge from previous lessons and identify one skill requiring further practice.",
          resources:"Existing class activities, pictures or equipment used in earlier lessons, recap worksheets and whiteboard.",
          activities:"Begin with a whole-class recap, model a challenging example and lead group-based problem solving. End with individual practice and a brief reflection.",
          assessment:"Use a short exit task covering prior topics and note learners who need follow-up support."
        }
      ],
      assessment:[
        {
          objectives:"Learners will demonstrate their understanding of the term's previously taught and confirmed curriculum outcomes.",
          resources:"School-approved assessment tasks, answer materials, necessary classroom supplies and marking guidance.",
          activities:"Explain the assessment instructions and provide a fair, supervised environment. Administer school-approved tasks covering the confirmed term content without introducing new topics.",
          assessment:"Mark responses against the school's approved criteria, record areas for improvement and provide constructive feedback."
        },
        {
          objectives:"Learners will apply the knowledge and skills taught during the term to appropriately selected assessment activities.",
          resources:"Approved end-of-term questions, response sheets, writing materials and school assessment guidance.",
          activities:"Review instructions, confirm that learners understand the task format and administer the approved assessment fairly. Provide accommodations permitted by school policy.",
          assessment:"Evaluate work against the school-approved scheme and identify areas for individual or group remediation."
        },
        {
          objectives:"Learners will demonstrate progress toward the term's taught learning indicators through an approved assessment.",
          resources:"School-approved assessment materials, attendance register where required, and marking rubric.",
          activities:"Organize the assessment environment, give clear directions and supervise the tasks. Plan feedback activities only after assessment completion.",
          assessment:"Use the approved marking criteria, summarize learning gaps and prepare a follow-up teaching plan."
        }
      ]
    };
    let candidates;
    if(/\b(?:revision|review of term)\b/i.test(topic))candidates=examples.revision;
    else if(/\b(?:assessment|examination|end.of.term test)\b/i.test(topic))candidates=examples.assessment;
    else if(/\b(?:windows|ms.windows|desktop interface|start menu|taskbar)\b/i.test(lower))candidates=examples.windows;
    else if(/\b(?:computer|computing|gadgets?|hardware|keyboard|mouse|monitor|system unit)\b/i.test(lower) &&
             /\b(?:parts?|generation|devices?|gadgets?|components?|hardware)\b/i.test(topic.toLowerCase()))
      candidates=examples.hardware;
    else if(/\b(?:fractions?|numbers?|addition|subtraction|multiplication|division|measurements?|geometry)\b/i.test(lower)){
      candidates=[
        {objectives:"Learners will explain the key idea in "+topic+", work through a guided example and correctly complete at least three related practice tasks.",
         resources:"Counting or measuring objects as appropriate, teacher-prepared examples, number cards or diagrams, whiteboard and practice sheets.",
         activities:"Begin with a familiar practical example of "+topic+". Model one solution step by step, then let pairs practise with manipulatives or diagrams. Ask learners to explain their methods before independent exercises.",
         assessment:"Use three short practice problems on "+topic+" and ask learners to explain one answer. Correct misconceptions through targeted feedback."},
        {objectives:"Learners will represent "+topic+" using examples or diagrams and apply the correct procedure in a short task.",
         resources:"Teacher-created number or shape cards, diagrams, classroom objects and paper for working.",
         activities:"Review prerequisite ideas, demonstrate "+topic+" with objects or pictures, and guide small groups through increasing levels of difficulty. End with individual application.",
         assessment:"Check learners' diagrams or calculations and ask them to justify their steps on at least two examples."},
        {objectives:"Learners will identify the important features of "+topic+" and solve age-appropriate examples with increasing independence.",
         resources:"Whiteboard, illustrative examples, suitable manipulatives and practice worksheets.",
         activities:"Elicit prior ideas about "+topic+", show one worked example, and guide supported practice followed by short independent tasks. Discuss alternative correct approaches.",
         assessment:"Review a brief exit exercise to see whether learners can apply the taught method and explain their reasoning."}
      ];
    }else if(/\b(?:reading|phonics|comprehension|vocabulary|grammar|writing|sentence)\b/i.test(lower)){
      candidates=[
        {objectives:"Learners will explain the main ideas in "+topic+", practise the relevant language skill and demonstrate understanding using a short example.",
         resources:"Age-appropriate reading extracts, word or sentence cards, picture prompts, whiteboard and learners' exercise books.",
         activities:"Introduce "+topic+" through a short text or example. Model the target language skill, then lead pair reading or writing practice. Invite learners to share their responses and provide corrective feedback.",
         assessment:"Ask learners to complete a short reading or writing task on "+topic+" and check comprehension, accuracy and participation."},
        {objectives:"Learners will use vocabulary related to "+topic+" and communicate an understanding of the lesson through spoken or written responses.",
         resources:"Text excerpts, picture cards, chalkboard or whiteboard and writing materials.",
         activities:"Activate prior knowledge, model one example and practise through structured pair discussion. Let learners respond independently and explain their choices.",
         assessment:"Use targeted oral questions and a brief written response aligned to "+topic+"."},
        {objectives:"Learners will recognize core features of "+topic+" and apply them in a guided oral or written activity.",
         resources:"Illustrated text, teacher-prepared vocabulary examples, exercise books and classroom board.",
         activities:"Read or present an example, identify key patterns and invite learners to practise in pairs. End with a brief individual task and class recap.",
         assessment:"Review learners' practice work and note the language patterns requiring additional support."}
      ];
    }else{
      candidates=[
        {objectives:"Learners will describe the main concepts in "+topic+", demonstrate an example of the relevant skill and apply their understanding to a short classroom task.",
         resources:"Relevant school-approved illustrations or materials for "+topic+", teacher-prepared examples, whiteboard and exercise books.",
         activities:"Begin with learners' prior experiences of "+topic+". Explain and model one key idea, then guide small-group practice using appropriate examples. Invite learners to share their work and summarize the learning.",
         assessment:"Use oral questions and a short practical or written task on "+topic+". Check each learner's explanation and address misconceptions."},
        {objectives:"Learners will identify key ideas in "+topic+", explain one practical example and complete a related guided activity.",
         resources:"Relevant curriculum examples, diagrams or objects, group activity cards and writing materials.",
         activities:"Introduce "+topic+" with a question or demonstration. Discuss a worked example, organize pair practice and invite learners to explain how they reached their conclusions.",
         assessment:"Ask learners to explain one example of "+topic+" and complete a brief task that shows whether the objective was met."},
        {objectives:"Learners will recognize the important features of "+topic+" and apply them in an age-appropriate learning situation.",
         resources:"School-approved topic illustrations, accessible demonstration materials, worksheets and whiteboard.",
         activities:"Connect "+topic+" to familiar experiences, model a relevant procedure or example, and give supported group practice before an individual reflection.",
         assessment:"Review a short response or demonstration of "+topic+" and record areas needing follow-up teaching."}
      ];
    }
    // Suggestions are authored teaching proposals, never extracted PDF facts.
    return {...candidates[version]};
  }
  function weekDraftKey(number){return String(state.scheme)+"|"+Number(number);}
  function captureWeekDraft(){
    const node=byId("teacherLibraryWeekEditor");
    if(!node)return;
    const number=Number(byId("teacherLibraryNewWeek")?.value||state.selectedWeek);
    const draft={};
    node.querySelectorAll("[data-week-field]").forEach(field=>{draft[field.dataset.weekField]=field.value;});
    draft.teacher_confirmed=!!byId("teacherLibraryWeekConfirmed")?.checked;
    state.weekDrafts.set(weekDraftKey(number),draft);
  }
  // Non-authoritative planning suggestions. Curriculum codes, confirmed
  // standards and teacher-written text always take precedence over these.
  function planKeywords(c){
    const supplied=norm(c.keywords);if(supplied)return supplied;
    const source=[c.topic,c.sub_strand,c.strand,c.raw].map(norm).filter(Boolean).join(" ");
    const skip=new Set("about after again against along also among and are been before being between class content during from have including into lesson learners learning other part parts than that their them then there these this those through topic using were where which while with your".split(" "));
    const terms=[],seen=new Set();
    for(const match of source.matchAll(/[A-Za-z][A-Za-z'-]{2,}/g)){
      const word=match[0],key=word.toLowerCase();
      if(skip.has(key)||seen.has(key)||/^(?:week|strand|standard|indicator|page)$/.test(key))continue;
      seen.add(key);terms.push(word);
      if(terms.length===7)break;
    }
    return terms.join(", ");
  }
  function planCompetencies(c,activities,topic){
    if(norm(c.core_competencies))return norm(c.core_competencies);
    const source=[topic,c.activities,activities,c.assessment].map(norm).join(" ").toLowerCase();
    const result=[];
    if(/\b(?:group\w*|pair\w*|discuss\w*|explain\w*|present\w*|shar\w*|collaborat\w*|communicat\w*)\b/.test(source))
      result.push("Communication and Collaboration");
    if(/\b(?:compar|identif|investigat|analys|analyz|solv|match|reason|problem|classif)/.test(source))
      result.push("Critical Thinking and Problem Solving");
    if(/\b(?:design|creat|invent|draw|develop|compose|construct|model)/.test(source))
      result.push("Creativity and Innovation");
    if(/\b(?:comput\w*|digital\w*|ict|internet|keyboard\w*|software|technolog\w*|windows)\b/.test(source))
      result.push("Digital Literacy");
    // A reviewable teaching suggestion, not a claimed NaCCA curriculum code.
    return result.slice(0,3).join("; ");
  }
  function planFromWeek(week,assignment={}){
    const c=week?.curriculum||{},topic=norm(c.topic||c.sub_strand||"the selected curriculum topic");
    const suggested=suggestWeekDetails(week,assignment);
    const resources=norm(c.resources||suggested.resources);
    const activities=norm(c.activities||suggested.activities||
      "Use suitable examples from the confirmed scheme to explain and practise "+topic+".");
    const assessment=norm(c.assessment||suggested.assessment||
      "Use a short learner demonstration or question to check the confirmed learning objective.");
    const objectives=norm(c.objectives||suggested.objectives||c.indicators);
    const phase1=norm(c.phase1_starter||c.introduction||
      (c.prior_knowledge?"Review prior learning: "+norm(c.prior_knowledge)+". ":
      "Ask learners what they already know about "+topic+". ")+
      "Introduce a familiar example and invite learners to explain what they notice.");
    const phase2=norm(c.phase2_main||activities);
    const savedPlenary=norm(c.phase3_plenary||c.reflection);
    const phase3=savedPlenary&&!/^(?:to be completed|teacher (?:will|should) complete)/i.test(savedPlenary)?
      savedPlenary:
      "Invite learners to summarise "+topic+
      " in their own words. Check understanding through one short response and identify areas to revisit.";
    return {
      strand:norm(c.strand),sub_strand:norm(c.sub_strand),topic,
      objectives,indicators:norm(c.indicators),
      // Never invent a national curriculum standard or its official code.
      content_standard_code:norm(c.content_standard_code||c.content_standard),
      performance_indicator:norm(c.performance_indicator||c.objectives||suggested.objectives||c.indicators),
      core_competencies:planCompetencies(c,activities,topic),
      keywords:planKeywords(c),
      references:norm(c.references||(week?.source_page?"Uploaded scheme, page "+week.source_page:"Uploaded scheme of learning")),
      phase1_starter:phase1,phase2_main:phase2,phase3_plenary:phase3,
      prior_knowledge:norm(c.prior_knowledge),
      resources,
      introduction:norm(c.introduction||phase1),
      activities,
      differentiation:norm(c.differentiation||
        "Adapt grouping, scaffolding and practice to learners' needs."),
      assessment,
      reflection:norm(c.reflection||
        "Teacher records learners' achievements and follow-up needs after delivery."),
      source_page:week.source_page
    };
  }
  function scheduleWeek(week,days,term,timetable,subject){
    const monday=mondayOf(term.start_date),lastDate=norm(term.end_date);
    const selected=DAYS.filter(d=>days.includes(d));const sessions=[];
    for(const day of selected){
      const date=dateISO(addDays(monday,(Number(week)-1)*7+DAYS.indexOf(day)));
      if(date<norm(term.start_date)||date>lastDate)continue;
      const hits=arr(timetable).filter(t=>t.day_of_week===day&&t.subject_id===subject)
        .sort((a,b)=>String(a.period_start||"").localeCompare(String(b.period_start||""))||
          String(a.period_end||"").localeCompare(String(b.period_end||"")));
      const slots=hits.length?hits:[{}];
      slots.forEach((slot,index)=>sessions.push({
        week_number:Number(week),lesson_date:date,day_of_week:day,
        session_index:index+1,period_start:slot.period_start||null,period_end:slot.period_end||null
      }));
    }
    return sessions;
  }
  // One database record per confirmed class/subject/week. Individual teaching
  // days are kept as structured, ordered sessions inside lesson_content, retaining
  // dates, timetable periods and separately editable three-phase activities.
  function weeklyDraft(week,slots,assignment={},templateId=null){
    if(!slots?.length)return null;
    const ordered=[...slots].sort((a,b)=>String(a.lesson_date).localeCompare(String(b.lesson_date))||
      String(a.period_start||"").localeCompare(String(b.period_start||""))||
      a.session_index-b.session_index);
    const daysByDate=new Map();
    for(const slot of ordered){
      const key=slot.lesson_date;
      if(!daysByDate.has(key))daysByDate.set(key,{...slot,periods:[]});
      if(slot.period_start&&slot.period_end)daysByDate.get(key).periods.push({
        session_index:slot.session_index,period_start:slot.period_start,
        period_end:slot.period_end
      });
    }
    const grouped=[...daysByDate.values()];
    const base=planFromWeek(week,assignment);
    const topic=norm(base.topic||base.sub_strand||"the lesson topic");
    const daily=grouped.map((slot,index)=>{
      const prior=grouped[index-1]?.day_of_week;
      // First day introduces the confirmed scheme topic; later days continue
      // practice and assessment instead of repeating the introduction.
      const starter=index===0?base.phase1_starter:
        "Review "+prior+"'s work on "+topic+". Invite learners to recall one idea, identify any uncertainty, and connect it to today's practice.";
      const main=index===0?base.phase2_main:
        "Continue "+topic+" through guided examples and learner practice. "+norm(base.activities)+
        " Ask learners to explain and apply the ideas introduced in earlier lessons.";
      const assessment=norm(base.assessment);
      const differentiation=norm(base.differentiation);
      const plenary=index===0?base.phase3_plenary:
        "Invite learners to explain what they can now do with "+topic+
        ". Compare their responses with the previous session, check understanding and identify a next step.";
      const withAssessment=main+
        (assessment&&!/\bassessment\b/i.test(main)?"\nAssessment: "+assessment:"")+
        (differentiation&&!/\b(?:inclusion|differentiation)\b/i.test(main)?
          "\nInclusion: "+differentiation:"");
      return {
        day_of_week:slot.day_of_week,lesson_date:slot.lesson_date,
        session_index:slot.session_index,period_start:slot.period_start,
        period_end:slot.period_end,periods:slot.periods,
        phase1_starter:starter,
        phase2_main:withAssessment,
        phase3_plenary:plenary
      };
    });
    const first=ordered[0];
    return {scheme_id:week.scheme_id||null,week_number:first.week_number,
      lesson_date:first.lesson_date,day_of_week:first.day_of_week,
      session_index:first.session_index,period_start:first.period_start,
      period_end:first.period_end,create_only:true,template_id:templateId,
      lesson_content:{...base,daily_sessions:daily}};
  }
  async function refreshTimetable(){
    state.timetable=[];
    if(!state.year||!state.classId||!state.subject||roleReviewer())return;
    try{
      const data=await P.certified("get_class_timetable_console",{
        target_academic_year_id:state.year,target_class_id:state.classId
      });
      state.timetable=arr(data?.entries).filter(e=>e.subject_id===state.subject);
      const timetableDays=[...new Set(state.timetable.map(t=>t.day_of_week))].filter(d=>DAYS.includes(d));
      if(timetableDays.length){state.days=new Set(timetableDays);state.count=timetableDays.length;}
      else {state.days=new Set(["Monday","Wednesday","Friday"]);state.count=3;}
    }catch(_){/* Assignment validation is enforced in Neon regardless of timetable visibility. */ }
  }
  async function rawUpload(kind,file,params){
    const query=new URLSearchParams({filename:file.name,...params});
    const extension=file.name.toLowerCase();
    const type=file.type||(extension.endsWith(".pdf")?"application/pdf":
      extension.endsWith(".txt")?"text/plain":extension.endsWith(".png")?"image/png":"image/jpeg");
    const response=await fetch(apiBase()+"/api/teaching-library/upload/"+kind+"?"+query,{
      method:"POST",credentials:"include",headers:{"content-type":type},body:file
    });
    const body=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(body?.error?.message||"Upload failed");
    return body;
  }
  async function fetchAttachment(kind,id){
    const response=await fetch(apiBase()+"/api/teaching-library/file?"+new URLSearchParams({kind,id}),{credentials:"include"});
    if(!response.ok)throw new Error("Unable to retrieve the authorized template");
    return response.blob();
  }
  function daysHtml(){
    return DAYS.map(day=>'<label class="teacher-library-check"><input type="checkbox" data-day="'+day+'"'+(state.days.has(day)?' checked':'')+'><span>'+day+'</span></label>').join("");
  }
  let ghanaCurriculum={bindings:[],references:[]};
  function renderGhanaCurriculumCard(){
    const all=arr(ghanaCurriculum.bindings),official=arr(ghanaCurriculum.references);
    const current=arr(state.context.assignments).find(a=>a.subject_id===state.subject);
    const name=String(current?.subject_code||current?.subject_name||"").toLowerCase().trim();
    const matches=all.filter(x=>!name||String(x.subjectCode||"").toLowerCase().trim()===name);
    return '<section class="panel pad" id="teacherLibraryGhanaCurriculum"><h4>Ghana curriculum references</h4>'+
      '<p class="help-text">Use the school-reviewed curriculum and confirmed scheme of learning. A school review does not constitute NaCCA approval.</p>'+
      (matches.length?matches.map(x=>'<p><strong>'+esc(x.level)+' · '+esc(x.subjectCode)+'</strong> '+
        '<a href="'+esc(x.sourceUrl)+'" target="_blank" rel="noopener noreferrer">Read curriculum source</a> '+
        '<small>('+esc(x.reviewed?'Reviewed by school':'School review required')+')</small></p>').join(''):
        '<p class="help-text">No school-mapped curriculum reference was found for this subject. Ask school leadership to add it in Ghana School Standards.</p>')+
      '<details><summary>Official curriculum directories</summary><ul>'+
      official.filter(x=>["sbc","ccp","shs","combinations"].includes(x.id))
        .map(x=>'<li><a href="'+esc(x.url)+'" target="_blank" rel="noopener noreferrer">'+esc(x.label)+'</a></li>').join('')+
      '</ul></details></section>';
  }
  function renderSelectors(){
    const classes=[...new Map(arr(state.context.assignments).map(a=>[a.class_id,{id:a.class_id,name:a.class_name}])).values()];
    const subjectOptions=matchingAssignments().map(a=>({id:a.subject_id,name:a.subject_name}));
    return '<div class="page-head"><div><h3>Teacher Library</h3><p>Curriculum-guided schemes, weekly lesson plans and school review.</p></div></div>'+
      '<div id="teacherLibraryAlert" class="form-message" hidden role="status" aria-live="polite"></div>'+
      '<section class="panel pad"><h4>Academic and teaching context</h4>'+
      '<div class="grid four teacher-library-filters">'+
      '<label class="field"><span>Academic year</span><select id="teacherLibraryYear">'+opt(state.context.academic_years,"id","name",state.year)+'</select></label>'+
      '<label class="field"><span>Term</span><select id="teacherLibraryTerm">'+opt(arr(state.context.terms).filter(t=>t.academic_year_id===state.year),"id","name",state.term)+'</select></label>'+
      '<label class="field"><span>Class level</span><select id="teacherLibraryClass">'+opt(classes,"id","name",state.classId)+'</select></label>'+
      '<label class="field"><span>Assigned subject</span><select id="teacherLibrarySubject">'+opt(subjectOptions,"id","name",state.subject)+'</select></label></div>'+
      (!roleReviewer()?'<p class="help-text">Only classes and subjects assigned to your teaching account are listed. Plan dates follow the selected academic term.</p>':
      '<p class="help-text">Principal and administrators can inspect plans across their school and review submitted lessons.</p>')+
      '</section>'+renderGhanaCurriculumCard();
  }
  function renderTeacherSections(){
    const schemes=selectedSchemes(),weeks=selectedWeeks(),term=currentTerm();
    const firstWeek=Number(weeks[0]?.week_number||1);
    const finalWeek=Number(weeks.at(-1)?.week_number||firstWeek);
    const saved=selectedPlans().filter(p=>state.planStatus==="all"||p.status===state.planStatus);
    return '<section class="panel pad"><div class="panel-header"><div><h4>1. Upload scheme of learning</h4><p>One PDF per class, subject and term; 10 MB maximum.</p></div></div>'+
      '<label class="field"><span>Scheme PDF</span><input type="file" id="teacherLibraryPdf" accept="application/pdf,.pdf"></label>'+
      '<div class="button-row"><button class="button primary" id="teacherLibraryUpload">Upload and extract weeks</button></div>'+
      '<p class="help-text">Text-based PDFs are extracted automatically. Scanned or image-only PDFs require manual confirmation of weekly content; no invented curriculum is generated.</p>'+
      '<label class="field"><span>Saved schemes</span><select id="teacherLibraryScheme">'+opt(schemes,"id","filename",state.scheme,"Select uploaded scheme")+'</select></label>'+
      '<div class="button-row"><button class="button secondary small" id="teacherLibraryDownloadScheme"'+(!state.scheme?' disabled':'')+'>Download scheme</button>'+ 
      '<button class="button secondary small" id="teacherLibraryReextract"'+(!state.scheme?' disabled':'')+'>Re-extract saved PDF</button>'+
      '<button type="button" class="button secondary small" data-scheme-delete="'+esc(state.scheme)+'"'+(!state.scheme?' disabled':'')+'>Delete scheme permanently</button></div>'+
      '<p class="help-text">Permanent deletion also removes the private scheme PDF and extracted weeks. Linked lesson plans must be removed first.</p></section>'+
      '<section class="panel pad"><div class="panel-header"><div><h4>2. Verify weekly curriculum</h4><p>Confirm extracted teaching topics before generating plans.</p></div>'+
      '<span class="status">'+weeks.filter(w=>w.teacher_confirmed).length+' / '+weeks.length+' confirmed</span></div>'+
      '<div class="grid two"><label class="field"><span>Scheme week</span><select id="teacherLibraryWeek">'+
      opt(weeks,"week_number","week_number",state.selectedWeek,"Choose week")+'</select></label>'+
      '<label class="field"><span>Add / select week number</span><input type="number" id="teacherLibraryNewWeek" min="1" max="'+Number(state.context.settings?.max_generation_weeks||14)+'" value="'+state.selectedWeek+'"></label></div>'+
      '<div id="teacherLibraryWeekEditor"></div><div class="button-row"><button class="button primary" id="teacherLibrarySaveWeek"'+(!state.scheme?' disabled':'')+'>Save and confirm this week</button></div></section>'+
      '<section class="panel pad"><div class="panel-header"><div><h4>3. Generate term lesson plans</h4><p>One weekly lesson-plan draft per class and subject. Each selected teaching day gets its own dated row and three phases in one PDF.</p></div></div>'+
      '<div class="grid four"><label class="field"><span>First week</span><input id="teacherLibraryFrom" type="number" min="1" max="20" value="'+firstWeek+'"></label>'+
      '<label class="field"><span>Final week</span><input id="teacherLibraryTo" type="number" min="1" max="20" value="'+finalWeek+'"></label>'+
      '<label class="field"><span>Teaching days per week</span><select id="teacherLibraryDayCount">'+
      [1,2,3,4,5].map(n=>'<option value="'+n+'"'+(state.count===n?' selected':'')+'>'+n+' day'+(n===1?'':'s')+'</option>').join("")+'</select></label>'+
      '<label class="field"><span>PDF lesson layout</span><select id="teacherLibraryTemplate">'+
      (primaryJhsSelected()?'<option value="">Edusentia official three-phase A4 (built-in)</option>'+
      arr(state.context.templates).map(t=>'<option value="'+esc(t.id)+'"'+(t.id===state.template?' selected':'')+'>'+esc(t.title)+'</option>').join(""):
      '<option value="">Edusentia general / SHS A4 (built-in)</option>')+'</select></label></div>'+
      '<p class="help-text">'+(primaryJhsSelected()?
        'Primary/JHS plans combine selected teaching days in one weekly PDF, with one Starter, Main and Plenary row per date. Existing individual-day records are preserved. Custom image templates apply only to single-session exports.':
        'Primary/JHS three-phase forms are excluded for SHS and other levels. This class uses a separate general A4 planning format.')+'</p>'+
      '<div class="teacher-library-day-grid" id="teacherLibraryDayGrid">'+daysHtml()+'</div>'+
      '<p class="help-text">'+(state.timetable.length?'Teaching days were preselected from your class timetable; use the checkboxes to adjust them.':'No matching timetable periods were found. Select the teaching weekdays manually.')+
      ' Dates outside '+esc(term.name||"the term")+' are skipped. Week 1 begins with the Monday of the term’s first calendar week.</p>'+
      '<div class="button-row"><button class="button primary" id="teacherLibraryGenerate"'+(!state.scheme?' disabled':'')+'>Generate lesson drafts</button>'+
      (state.context.ai_enabled?'<button class="button secondary" id="teacherLibraryWeekAI">Prepare week with AI</button>':'')+'</div></section>'+
      templateLibrary()+
      '<section class="panel pad"><div class="panel-header"><h4>5. My saved lesson plans</h4>'+
      '<label class="field teacher-library-plan-filter"><span>Show status</span><select id="teacherLibraryPlanStatus">'+
      '<option value="all">All lesson plans</option>'+
      ["draft","submitted","changes_requested","approved","archived"].map(v=>'<option value="'+v+'"'+
      (state.planStatus===v?' selected':'')+'>'+esc(v.replace(/_/g," "))+'</option>').join("")+
      '</select></label></div>'+plansHtml(saved)+'</section>';
  }
  function templateDeletionControl(t){
    if(roleReviewer()||t.owner_profile_id===state.context.actor_id)
      return '<button type="button" class="button secondary small" data-template-delete="'+esc(t.id)+'">Delete permanently</button>';
    // A school layout is shared. The teacher can ask leadership to delete it,
    // never silently erase the template for other teachers.
    if(t.owner_profile_id==null){
      const pending=arr(state.context?.template_removal_requests).some(r=>
        r.template_id===t.id&&r.requester_profile_id===state.context.actor_id);
      return pending?
        '<button type="button" class="button secondary small" data-template-removal-cancel="'+esc(t.id)+'">Cancel removal request</button>':
        '<button type="button" class="button secondary small" data-template-removal-request="'+esc(t.id)+'">Request permanent deletion</button>';
    }
    return "";
  }
  function templateDeletionNote(t){
    if(!roleReviewer()||t.owner_profile_id!=null)return "";
    const count=arr(state.context?.template_removal_requests).filter(r=>r.template_id===t.id).length;
    return count?'<small>'+count+' teacher'+(count===1?' has':'s have')+' requested removal</small>':"";
  }
  function templateLibrary(){
    return '<section class="panel pad"><h4>Lesson-plan template library</h4><p class="help-text">This template library is available for management across assigned classes. The Ghana three-phase lesson form and mapped school image layouts are selectable only for Primary/JHS; SHS exports use a separate general A4 design. Upload an A4 JPG/PNG design (5 MB maximum). Position fields before saving. The original layout remains private in R2 until permanent deletion.</p>'+
      '<div class="grid two"><label class="field"><span>Template title</span><input id="teacherLibraryTemplateTitle" maxlength="120" placeholder="School official lesson-plan layout"></label>'+
      '<label class="field"><span>PNG or JPG image</span><input id="teacherLibraryTemplateImage" type="file" accept="image/png,image/jpeg,.png,.jpg,.jpeg"></label></div>'+
      '<div class="button-row"><button class="button secondary" id="teacherLibraryTemplateUpload">Prepare template</button></div>'+
      '<h5>Available template layouts</h5>'+
      (arr(state.context.templates).length?'<div class="teacher-library-template-grid">'+
      arr(state.context.templates).map(t=>'<div class="teacher-library-template"><strong>'+esc(t.title)+
        '</strong><small>'+esc(t.owner_profile_id?"Personal layout":"School layout")+
        '</small><div class="button-row"><button class="button secondary small" data-template-download="'+esc(t.id)+'">Download image</button>'+
        templateDeletionControl(t)+
        '</div>'+templateDeletionNote(t)+'</div>').join("")+
      '</div>':empty("No custom template images yet. The built-in A4 layout is available."))+
      '</section>';
  }
  // School approval is required when an assigned teacher asks to erase an
  // already submitted, approved or archived lesson.
  function pendingRemovalFor(plans){
    const ids=new Set(plans.map(p=>p.id));
    return arr(state.context?.plan_deletion_requests).find(r=>
      r.status==="pending"&&arr(r.plan_ids).some(id=>ids.has(id)));
  }
  function pendingDeletionStatus(plans){
    const pending=pendingRemovalFor(plans);
    if(!pending)return "";
    return '<span class="status">Deletion awaiting leadership</span>'+
      (!roleReviewer()&&pending.requester_profile_id===state.context?.actor_id?
        '<button type="button" class="button secondary small" data-lesson-removal-cancel="'+esc(pending.id)+'">Cancel request</button>':"");
  }
  function deletionSnapshot(plans){
    return plans.map(p=>({id:p.id,expected_version:Number(p.version)}));
  }
  function planCanDelete(p){
    return roleReviewer()||(["draft","changes_requested"].includes(p.status)&&
      p.teacher_profile_id===state.context?.actor_id);
  }
  function plansHtml(rows){
    if(!rows.length)return empty("No lesson plans in this academic context.");
    const labels=new Map(arr(state.context.assignments).map(a=>
      [a.class_id+"|"+a.subject_id,a.class_name+" • "+a.subject_name]));
    const actions=(p,withPdf=true)=>'<div class="button-row">'+
      '<button type="button" class="button secondary small" data-lesson-edit="'+esc(p.id)+'">View / Edit</button>'+
      (withPdf?'<button type="button" class="button secondary small" data-lesson-pdf="'+esc(p.id)+'">Weekly PDF</button>':"")+
      (!roleReviewer()&&["draft","changes_requested"].includes(p.status)?
        '<button type="button" class="button primary small" data-lesson-submit="'+esc(p.id)+'">Submit</button>':"")+
      (roleReviewer()&&p.status==="submitted"?
        '<button type="button" class="button primary small" data-lesson-review="'+esc(p.id)+'">Review</button>':"")+
      (p.status==="approved"&&(roleReviewer()||p.teacher_profile_id===state.context.actor_id)?
        '<button type="button" class="button secondary small" data-lesson-archive="'+esc(p.id)+'">Archive</button>':"")+
      (!roleReviewer()&&["draft","changes_requested"].includes(p.status)&&
        Array.isArray(p.lesson_content?.daily_sessions)?
        '<button type="button" class="button secondary small" data-lesson-reschedule="'+esc(p.id)+'">Change teaching days</button>':"")+
      (planCanDelete(p)?
        '<button type="button" class="button secondary small" data-lesson-delete="'+esc(p.id)+'">Delete permanently</button>':
        p.teacher_profile_id===state.context?.actor_id?
          (pendingRemovalFor([p])?
            pendingDeletionStatus([p]):
            '<button type="button" class="button secondary small" data-lesson-removal-request="'+esc(p.id)+'">Request permanent deletion</button>'):"")+
      '</div>';
    const classSubject=p=>esc(labels.get(p.class_id+"|"+p.subject_id)||p.class_id+" • "+p.subject_id);
    const single=p=>'<tr><td>'+esc(p.lesson_content?.daily_sessions?.length?
      p.lesson_content.daily_sessions.map(d=>d.lesson_date).join(" · "):p.lesson_date)+
      '<small>Week '+Number(p.week_number)+(p.lesson_content?.daily_sessions?.length?
        ', '+p.lesson_content.daily_sessions.length+' teaching sessions':', Session '+Number(p.session_index))+'</small></td>'+
      '<td>'+classSubject(p)+'</td>'+
      '<td>'+esc(p.lesson_content?.topic||"Lesson")+'</td><td><span class="status">'+esc(p.status)+'</span></td>'+
      '<td>'+actions(p)+'</td></tr>';
    const groups=new Map();
    for(const plan of rows){
      const key=[plan.scheme_id,plan.week_number,plan.class_id,plan.subject_id,plan.teacher_profile_id].join("|");
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(plan);
    }
    const tableRows=[...groups.values()].map(items=>{
      if(items.length===1)return single(items[0]);
      // Earlier releases stored each day as a separate record. Show one
      // weekly entry, but keep the historical individual statuses and actions
      // available in a disclosure. No approval or audit record is deleted.
      const sorted=[...items].sort((a,b)=>String(a.lesson_date).localeCompare(String(b.lesson_date))||
        Number(a.session_index)-Number(b.session_index)),first=sorted[0];
      const dates=[...new Set(sorted.map(x=>x.lesson_date))];
      return '<tr><td>'+esc(dates.join(" · "))+'<small>Week '+Number(first.week_number)+
        ', '+sorted.length+' historical sessions</small></td>'+
        '<td>'+classSubject(first)+'</td><td>'+esc(first.lesson_content?.topic||"Lesson")+'</td>'+
        '<td><span class="status">Historical daily records</span></td>'+
        '<td><div class="button-row"><button type="button" class="button secondary small" data-lesson-pdf="'+esc(first.id)+'">Weekly PDF</button>'+
        (pendingRemovalFor(sorted)?
          pendingDeletionStatus(sorted):
          '<button type="button" class="button secondary small" data-lesson-group-delete="'+esc(first.id)+'">Delete group permanently</button>')+
        '</div></td></tr>'+
        '<tr><td colspan="5"><details><summary>View '+sorted.length+
          ' preserved daily records and their individual approvals</summary>'+
          '<div class="table-wrap"><table><thead><tr><th>Date</th><th>Period</th><th>Status</th><th>Actions</th></tr></thead><tbody>'+
          sorted.map(p=>'<tr><td>'+esc(p.day_of_week||"")+' '+esc(p.lesson_date)+'</td>'+
            '<td>'+esc([p.period_start,p.period_end].filter(Boolean).join(" - "))+'</td>'+
            '<td>'+esc(p.status)+'</td><td>'+actions(p,false)+'</td></tr>').join("")+
          '</tbody></table></div></details></td></tr>';
    }).join("");
    return '<div class="table-wrap"><table><thead><tr><th>Date / Week</th><th>Class and subject</th><th>Topic</th><th>Status</th><th>Actions</th></tr></thead><tbody>'+
      tableRows+'</tbody></table></div>';
  }
  function reviewerDeletionRequestsHtml(){
    if(!roleReviewer())return "";
    const requests=arr(state.context?.plan_deletion_requests).filter(r=>r.status==="pending");
    if(!requests.length)return "";
    const teacherNames=new Map(arr(state.context?.assignments).map(a=>
      [a.teacher_profile_id,a.teacher_name||"Assigned teacher"]));
    return '<section class="panel pad"><h4>Lesson plan permanent-deletion requests</h4>'+
      '<p class="help-text">Teachers cannot delete approved records directly. Review each request and its record count before approving irreversible deletion.</p>'+
      '<div class="table-wrap"><table><thead><tr><th>Week / Scope</th><th>Teacher</th><th>Reason</th><th>Records</th><th>Decision</th></tr></thead><tbody>'+
      requests.map(r=>'<tr><td>Week '+Number(r.week_number)+' · '+
        esc(r.scope==="historical_group"?"Historical group":"Single lesson")+'</td>'+
        '<td>'+esc(teacherNames.get(r.requester_profile_id)||"Assigned teacher")+'</td>'+
        '<td>'+esc(r.reason||"")+'</td>'+
        '<td>'+arr(r.plan_ids).length+'</td>'+
        '<td><div class="button-row">'+
        '<button type="button" class="button primary small" data-lesson-removal-approve="'+esc(r.id)+'">Approve deletion</button>'+
        '<button type="button" class="button secondary small" data-lesson-removal-reject="'+esc(r.id)+'">Reject</button>'+
        '</div></td></tr>').join("")+
      '</tbody></table></div></section>';
  }
  function renderReviewerSections(){
    const pending=arr(state.context.plans).filter(p=>p.status==="submitted");
    return '<section class="panel pad"><h4>Teacher Library controls</h4><div class="button-row">'+
      '<label class="teacher-library-check"><input id="teacherLibraryEnabled" type="checkbox"'+(state.context.settings?.enabled?' checked':'')+
      '> Allow teachers to use their planning libraries</label><button class="button secondary" id="teacherLibrarySettingsSave">Save setting</button></div></section>'+
      '<section class="panel pad"><h4>Submitted lessons awaiting review</h4>'+plansHtml(pending)+'</section>'+
      '<section class="panel pad"><h4>All lesson plans and records</h4>'+plansHtml(arr(state.context.plans))+'</section>'+
      reviewerDeletionRequestsHtml();
  }

  const SECTIONS_TEACHER=[
    ["overview","Overview"],["schemes","Schemes of Learning"],["generator","Lesson Plan Generator"],
    ["weekly","Weekly Plans"],["resources","Teaching Resources"],["reports","Reports & Activity"]
  ];
  const SECTIONS_REVIEWER=[
    ["overview","Overview"],["schemes","Schemes of Learning"],["resources","Teaching Resources"],
    ["review","Submission & Review"],["reports","Reports & Activity"],["settings","Settings"]
  ];
  const RESOURCE_CATEGORIES=[
    ["worksheet","Worksheets"],["teaching_aid","Teaching Aids"],["assessment","Assessments"],
    ["reading","Reading Materials"],["other","Other"]
  ];
  function sectionList(){return roleReviewer()?SECTIONS_REVIEWER:SECTIONS_TEACHER;}
  function workspaceTabs(){
    if(!sectionList().some(([id])=>id===state.section))state.section="overview";
    return '<nav class="teacher-workspace-tabs" aria-label="Teacher Library sections" role="tablist">'+
      sectionList().map(([id,title])=>'<button type="button" class="teacher-workspace-tab" data-library-tab="'+id+
        '" role="tab" aria-selected="'+(state.section===id?'true':'false')+'" tabindex="'+(state.section===id?'0':'-1')+'">'+esc(title)+'</button>').join("")+'</nav>';
  }
  function planSummary(rows){
    const statuses=["draft","submitted","changes_requested","approved","archived"];
    const counts=Object.fromEntries(statuses.map(s=>[s,rows.filter(x=>x.status===s).length]));
    return {total:rows.length,counts};
  }
  function metricsCards(cards){
    return '<div class="teacher-library-metrics">'+cards.map(([value,label,description])=>
      '<div class="teacher-library-metric"><strong>'+esc(value)+'</strong><span>'+esc(label)+
      '</span><small>'+esc(description||"")+'</small></div>').join("")+'</div>';
  }
  function overviewHtml(){
    const plans=selectedPlans(),stats=planSummary(plans),schemes=selectedSchemes(),
      resourceCount=arr(state.context.resources).filter(r=>!r.archived_at).length,
      confirmed=arr(state.context.weeks).filter(w=>schemes.some(s=>s.id===w.scheme_id)&&w.teacher_confirmed).length;
    const pending=stats.counts.submitted,ready=stats.counts.approved+stats.counts.archived;
    const links=roleReviewer()?["review","schemes","reports"]:["schemes","generator","weekly"];
    return '<section class="panel pad teacher-library-welcome"><h4>Your planning workspace</h4>'+
      '<p>Manage the curriculum source, produce verified lesson drafts, access teaching materials and track approvals from one place.</p>'+
      metricsCards([[schemes.length,"Uploaded schemes",confirmed+" confirmed curriculum weeks"],
      [stats.total,"Lesson sessions",ready+" approved or archived"],
      [pending,"Awaiting review",stats.counts.changes_requested+" returned for changes"],
      [resourceCount,"Teaching resources","Securely stored school materials"]])+
      '<div class="teacher-library-shortcuts">'+links.map(id=>
        '<button class="button secondary" data-library-jump="'+id+'">'+
        esc(sectionList().find(([key])=>key===id)?.[1]||id)+'</button>').join("")+
      '</div></section>'+
      '<section class="panel pad"><h4>Recent lesson plans</h4>'+plansHtml(plans.slice(0,8))+'</section>';
  }
  function resourceRows(){
    const r=arr(state.context.resources).filter(x=>state.showArchivedResources?!!x.archived_at:!x.archived_at);
    return state.resourceCategory==="all"?r:r.filter(x=>x.category===state.resourceCategory);
  }
  function resourceHtml(){
    const rows=resourceRows(),assignments=arr(state.context.assignments),
      labels=new Map(assignments.map(a=>[a.class_id+"|"+a.subject_id,a.class_name+" • "+a.subject_name]));
    const registry=rows.length?
      '<div class="table-wrap"><table><thead><tr><th>Material</th><th>Category</th><th>Scope</th><th>Access</th><th>Actions</th></tr></thead><tbody>'+
      rows.map(r=>'<tr><td><strong>'+esc(r.title)+'</strong><small>'+esc(r.description||r.filename)+'</small></td>'+
      '<td>'+esc(RESOURCE_CATEGORIES.find(x=>x[0]===r.category)?.[1]||r.category)+'</td>'+
      '<td>'+esc(labels.get(r.class_id+"|"+r.subject_id)||"School-wide")+'</td>'+
      '<td>'+esc(r.is_shared?"Shared":"Private")+'</td>'+
      '<td><div class="button-row">'+(r.archived_at?'<small>Archived</small>':
      '<button class="button secondary small" data-resource-download="'+esc(r.id)+'">Download</button>')+
      ((roleReviewer()||r.owner_profile_id===state.context.actor_id)?
      (r.archived_at?'':'<button class="button secondary small" data-resource-archive="'+esc(r.id)+'">Archive</button>')+
      '<button type="button" class="button secondary small" data-resource-delete="'+esc(r.id)+'">Delete permanently</button>':"")+
      '</div></td></tr>').join("")+'</tbody></table></div>':
      empty("No teaching resources match this category.");
    return '<section class="panel pad"><div class="panel-header"><div><h4>Teaching Resource Library</h4>'+
      '<p>Store lesson worksheets, assessments, reading materials and classroom teaching aids in private R2 storage.</p>'+
      '</div></div>'+
      '<div class="grid two"><label class="field"><span>Resource title</span><input id="teacherResourceTitle" maxlength="120" placeholder="e.g. Fraction worksheet"></label>'+
      '<label class="field"><span>Category</span><select id="teacherResourceCategory">'+
      RESOURCE_CATEGORIES.map(([value,label])=>'<option value="'+value+'">'+esc(label)+'</option>').join("")+'</select></label>'+
      '<label class="field"><span>PDF, JPG, PNG or TXT (10 MB maximum)</span><input id="teacherResourceFile" type="file" accept=".pdf,.png,.jpg,.jpeg,.txt,application/pdf,image/png,image/jpeg,text/plain"></label>'+
      '<label class="field"><span>Description</span><input id="teacherResourceDescription" maxlength="1200" placeholder="Learning objective or resource guidance"></label></div>'+
      '<label class="teacher-library-check"><input type="checkbox" id="teacherResourceShared"> Share with relevant teachers in this school</label>'+
      (roleReviewer()?'<label class="teacher-library-check"><input type="checkbox" id="teacherResourceSchoolwide"> School-wide resource without a class restriction</label>':
      '<p class="help-text">Resources are scoped to your selected assigned class and subject.</p>')+
      '<div class="button-row"><button class="button primary" id="teacherResourceUpload">Upload teaching resource</button></div>'+
      '<p class="help-text">Files are downloaded as attachments. Do not upload student medical records, private pupil details or unlicensed content.</p></section>'+
      '<section class="panel pad"><div class="panel-header"><div><h4>Stored teaching materials</h4>'+
      '<p>'+rows.length+' matching item(s)</p></div></div>'+
      '<label class="teacher-library-check"><input type="checkbox" id="teacherLibraryShowArchived"'+(state.showArchivedResources?' checked':'')+'> Show archived teaching materials</label>'+
      '<p class="help-text">Archive hides files from download. Delete permanently removes the private stored file and its library record and cannot be undone.</p>'+
      '<label class="field teacher-library-category-filter"><span>Filter category</span><select id="teacherResourceFilter"><option value="all">All categories</option>'+
      RESOURCE_CATEGORIES.map(([id,label])=>'<option value="'+id+'"'+(state.resourceCategory===id?' selected':'')+'>'+esc(label)+'</option>').join("")+
      '</select></label>'+registry+'</section>';
  }
  function schemeRegistryHtml(){
    const assignments=new Map(arr(state.context.assignments).map(a=>
      [a.class_id+"|"+a.subject_id,a.class_name+" • "+a.subject_name]));
    const rows=selectedSchemes();
    return '<section class="panel pad"><h4>Uploaded scheme register</h4>'+
      (rows.length?'<div class="table-wrap"><table><thead><tr><th>Scheme</th><th>Class / Subject</th><th>Extraction status</th><th>Weeks</th><th>Action</th></tr></thead><tbody>'+
      rows.map(s=>'<tr><td>'+esc(s.filename)+'</td><td>'+esc(assignments.get(s.class_id+"|"+s.subject_id)||"Assigned class")+
      '</td><td>'+esc(s.extraction_status)+'</td><td>'+
      arr(state.context.weeks).filter(w=>w.scheme_id===s.id&&w.teacher_confirmed).length+' confirmed</td>'+
      '<td><div class="button-row"><button class="button secondary small" data-scheme-download="'+esc(s.id)+'">PDF</button>'+
      '<button type="button" class="button secondary small" data-scheme-delete="'+esc(s.id)+'">Delete permanently</button></div></td></tr>').join("")+
      '</tbody></table></div>':empty("No schemes for the selected academic year and term."))+'</section>';
  }
  function reportHtml(){
    const plans=selectedPlans(),stats=planSummary(plans);
    const labels=new Map(arr(state.context.assignments).map(a=>
      [a.class_id+"|"+a.subject_id,a.class_name+" • "+a.subject_name]));
    const grouped=new Map();
    for(const p of plans){
      const key=p.class_id+"|"+p.subject_id,group=grouped.get(key)||{name:labels.get(key)||"Class / Subject",plans:[]};
      group.plans.push(p);grouped.set(key,group);
    }
    const recent=arr(state.context.events).filter(e=>plans.some(p=>p.id===e.lesson_plan_id)).slice(0,25);
    return '<section class="panel pad"><div class="panel-header"><div><h4>Lesson-plan performance</h4>'+
      '<p>Summary of the selected academic year and term. Archived plans remain in historical reporting.</p>'+
      '</div><button class="button secondary" id="teacherLibraryExportCSV">Export report</button></div>'+
      metricsCards([[stats.total,"Total lesson plans","All recorded sessions"],
        [stats.counts.draft,"Drafts","Not submitted"],
        [stats.counts.submitted,"Awaiting review","Principal action required"],
        [stats.counts.changes_requested,"Returned for changes","Teacher revision required"],
        [stats.counts.approved,"Approved","Accepted teaching plans"],
        [stats.counts.archived,"Archived","Completed records"]])+
      '<div class="table-wrap"><table><thead><tr><th>Class and subject</th><th>Draft</th><th>Submitted</th><th>Returned for changes</th><th>Approved</th><th>Archived</th></tr></thead><tbody>'+
      [...grouped.values()].map(g=>'<tr><td>'+esc(g.name)+'</td>'+
      ["draft","submitted","changes_requested","approved","archived"].map(s=>
        '<td>'+g.plans.filter(p=>p.status===s).length+'</td>').join("")+'</tr>').join("")+
      '</tbody></table></div></section>'+
      '<section class="panel pad"><h4>Recent planning audit activity</h4>'+
      (recent.length?'<div class="table-wrap"><table><thead><tr><th>Time</th><th>Action</th><th>Lesson</th><th>Notes</th></tr></thead><tbody>'+
      recent.map(e=>{const p=plans.find(p=>p.id===e.lesson_plan_id);return '<tr><td>'+esc(String(e.created_at||"").slice(0,19).replace("T"," "))+
      '</td><td>'+esc(e.event_type)+'</td><td>'+esc(p?.lesson_content?.topic||"Lesson plan")+
      '</td><td>'+esc(e.note||"")+'</td></tr>';}).join("")+'</tbody></table></div>':
      empty("No planning audit entries for the selected academic term."))+'</section>';
  }
  function settingsHtml(){
    if(!roleReviewer())return "";
    return '<section class="panel pad"><h4>AI-assisted planning controls</h4>'+
      '<p>Cloudflare Workers AI can suggest classroom activities and assessments using verified curriculum weeks. Suggestions never save automatically and teachers must approve their content.</p>'+
      '<label class="teacher-library-check"><input type="checkbox" id="teacherLibraryAiEnabled"'+
      (state.context.ai_enabled?' checked':'')+'> Enable AI-assisted lesson drafting for assigned teachers</label>'+
      '<p class="help-text">AI inference may incur Cloudflare usage charges. Scheme extracts are sent to Workers AI when teachers explicitly request a draft. Do not include identifiable student information.</p>'+
      '<div class="button-row"><button class="button primary" id="teacherLibrarySaveAI">Save AI setting</button></div></section>';
  }
  function extraSection(id,content){
    return '<div data-library-extra="'+id+'">'+content+'</div>';
  }
  function workspaceExtras(){
    return extraSection("overview",overviewHtml())+
      extraSection("schemes",roleReviewer()?schemeRegistryHtml():"")+
      extraSection("resources",resourceHtml())+
      extraSection("reports",reportHtml())+
      extraSection("settings",settingsHtml()+(roleReviewer()?templateLibrary():""));
  }
  function showWorkspaceSection(){
    const teacher=!roleReviewer();
    const mapping=teacher?["schemes","schemes","generator","resources","weekly"]:
      ["settings","review","review"];
    // Only immediate workspace panels participate in positional navigation.
    // Ghana curriculum references are an additional panel, not an item in the
    // original five teacher / three reviewer-panel sequence.
    const main=byId("content");
    const curriculum=byId("teacherLibraryGhanaCurriculum");
    if(curriculum?.classList)curriculum.classList.toggle("teacher-workspace-hidden",
      !(teacher?["schemes","generator"].includes(state.section):state.section==="review"));
    [...main.querySelectorAll(":scope > section.panel.pad")]
      .filter(node=>node!==curriculum)
      .forEach((node,index)=>{
        // Academic selectors are the first panel and stay visible in each section.
        if(index===0)return;
        const belonging=mapping[index-1];
        if(belonging&&node.classList)node.classList.toggle("teacher-workspace-hidden",belonging!==state.section);
      });
    byId("content").querySelectorAll("[data-library-extra]").forEach(node=>
      node.classList.toggle("teacher-workspace-hidden",node.dataset.libraryExtra!==state.section));
    byId("content").querySelectorAll("[data-library-tab]").forEach(node=>{
      const selected=node.dataset.libraryTab===state.section;
      node.setAttribute("aria-selected",selected?"true":"false");
      node.tabIndex=selected?0:-1;
      node.classList.toggle("is-active",selected);
    });
  }
  function csvCell(value){
    const raw=String(value??"");
    const safe=/^[=+\-@\t\r]/.test(raw)?"'"+raw:raw;
    return '"'+safe.replace(/"/g,'""')+'"';
  }
  function exportReports(){
    const columns=["date","week","class","subject","topic","status","teacher_id","updated_at"];
    const header=columns.map(csvCell).join(",");
    const labels=new Map(arr(state.context.assignments).map(a=>
      [a.class_id+"|"+a.subject_id,a]));
    const rows=selectedPlans().map(p=>{
      const a=labels.get(p.class_id+"|"+p.subject_id)||{};
      return [p.lesson_date,p.week_number,a.class_name||"",a.subject_name||"",
        p.lesson_content?.topic||"",p.status,p.teacher_profile_id||"",p.updated_at||""].map(csvCell).join(",");
    });
    return downloadBlob("Teacher-Library-"+safeName(state.year)+"-"+safeName(state.term)+".csv",
      new Blob(["\uFEFF",header,"\r\n",rows.join("\r\n")],{type:"text/csv;charset=utf-8"}),{reportTitle:"Teacher Library"});
  }
  function wireWorkspace(){
    showWorkspaceSection();
    byId("content").querySelectorAll("[data-library-tab],[data-library-jump]").forEach(node=>
      node.onclick=()=>{state.section=node.dataset.libraryTab||node.dataset.libraryJump;render();});
    // Keyboard-operable tablist for teachers and Principal reviewers. Navigation
    // reuses the existing approved render path and never changes records.
    byId("content").querySelectorAll(".teacher-workspace-tabs")[0]?.addEventListener?.("keydown",event=>{
      const from=event.target.closest?.("[data-library-tab]");
      const direction={"ArrowRight":1,"ArrowLeft":-1,"Home":"first","End":"last"}[event.key];
      if(!from||direction===undefined)return;
      const tabs=[...event.currentTarget.querySelectorAll("[data-library-tab]")];
      const index=tabs.indexOf(from);
      if(index<0||!tabs.length)return;
      event.preventDefault();
      const target=direction==="first"?tabs[0]:direction==="last"?tabs[tabs.length-1]:
        tabs[(index+direction+tabs.length)%tabs.length];
      const next=target.dataset.libraryTab;
      if(!next)return;
      state.section=next;
      render().then(()=>{
        const active=[...byId("content").querySelectorAll("[data-library-tab]")]
          .find(tab=>tab.dataset.libraryTab===next);
        active?.focus({preventScroll:true});
      });
    });
    byId("content").querySelectorAll("[data-resource-download]").forEach(node=>
      node.onclick=async()=>{try{
        const r=arr(state.context.resources).find(x=>x.id===node.dataset.resourceDownload);
        const blob=await fetchAttachment("resource",node.dataset.resourceDownload);
        await downloadBlob(safeName(r?.filename||"teaching-resource"),blob);
      }catch(e){fail(e);}});
    byId("content").querySelectorAll("[data-resource-delete]").forEach(node=>
      node.onclick=()=>deleteLibraryAttachment("resource",node.dataset.resourceDelete,node));
    byId("content").querySelectorAll("[data-template-delete]").forEach(node=>
      node.onclick=()=>deleteLibraryAttachment("template",node.dataset.templateDelete,node));
    byId("content").querySelectorAll("[data-template-removal-request]").forEach(node=>
      node.onclick=()=>templateRemovalRequest("request",node.dataset.templateRemovalRequest,node));
    byId("content").querySelectorAll("[data-template-removal-cancel]").forEach(node=>
      node.onclick=()=>templateRemovalRequest("cancel",node.dataset.templateRemovalCancel,node));
    byId("content").querySelectorAll("[data-resource-archive]").forEach(node=>
      node.onclick=async()=>{
        if(!await window.EdusentiaConfirm("Archive this teaching resource? It will no longer be available for download."))return;
        try{await action("resource_archive",{id:node.dataset.resourceArchive});await render();info("Resource archived.","success");}
        catch(e){fail(e);}
      });
    byId("content").querySelectorAll("[data-scheme-delete]").forEach(node=>
      node.onclick=()=>deleteSavedScheme(node.dataset.schemeDelete,node));
    byId("content").querySelectorAll("[data-scheme-download]").forEach(node=>
      node.onclick=async()=>{try{
        const scheme=arr(state.context.schemes).find(x=>x.id===node.dataset.schemeDownload);
        await downloadBlob(safeName(scheme?.filename||"scheme.pdf"),
          await fetchAttachment("scheme",node.dataset.schemeDownload));
      }catch(e){fail(e);}});
    byId("teacherLibraryExportCSV")?.addEventListener("click",async()=>{
      try{const result=await exportReports();if(!result?.cancelled&&result?.saved!==false)info("Report exported.","success");}catch(e){fail(e);}
    });
    byId("teacherLibraryShowArchived")?.addEventListener("change",event=>{
      state.showArchivedResources=!!event.target.checked;render();
    });
    byId("teacherResourceFilter")?.addEventListener("change",node=>{
      state.resourceCategory=node.target.value;render();
    });
    byId("teacherResourceUpload")?.addEventListener("click",uploadResource);
    byId("teacherLibraryPlanStatus")?.addEventListener("change",e=>{
      state.planStatus=e.target.value;render();
    });
    byId("content").querySelectorAll("[data-template-download]").forEach(node=>
      node.onclick=async()=>{try{
        const template=arr(state.context.templates).find(t=>t.id===node.dataset.templateDownload);
        const blob=await fetchAttachment("template",node.dataset.templateDownload);
        await downloadBlob(safeName(template?.title||"lesson-layout")+
          (template?.mime_type==="image/png"?".png":".jpg"),blob);
      }catch(e){fail(e);}});
    byId("teacherLibrarySaveAI")?.addEventListener("click",async()=>{
      try{
        const enabled=!!byId("teacherLibraryAiEnabled")?.checked;
        if(enabled&&!await window.EdusentiaConfirm("Enable paid Workers AI suggestions for this school? Teachers must review all AI-generated content."))return;
        await action("ai_configure",{enabled});await render();
        info(enabled?"AI drafting enabled. Each teacher must request and verify suggestions.":"AI drafting disabled.","success");
      }catch(e){fail(e);}
    });
    byId("content").querySelectorAll("[data-lesson-archive]").forEach(node=>
      node.onclick=archivePlan);
  }
  async function templateRemovalRequest(verb,id,button){
    const template=arr(state.context?.templates).find(t=>t.id===id);
    if(!template||template.owner_profile_id!=null||roleReviewer())return;
    if(verb==="request"&&
       (typeof window.EdusentiaConfirm!=="function"||
       !await window.EdusentiaConfirm("Request permanent deletion of "+norm(template.title)+
         "? A Principal or System Administrator must approve and carry out the deletion. "+
         "The school template will remain available until then.")))return;
    button.disabled=true;
    try{
      const response=await api().request("/api/teaching-library/template-removal/"+verb,{
        method:"POST",body:{id}
      });
      if(!response?.ok)throw new Error("The removal request could not be saved");
      await render();
      info(verb==="request"?"Removal requested. School leadership must delete the layout.":
        "Your removal request was cancelled.","success");
    }catch(e){fail(e);}
    finally{button.disabled=false;}
  }
  async function deleteLibraryAttachment(kind,id,button){
    const templates=arr(state.context?.templates),resources=arr(state.context?.resources);
    const row=kind==="template"?templates.find(t=>t.id===id):resources.find(r=>r.id===id);
    if(!row||!["template","resource"].includes(kind))return;
    if(!(roleReviewer()||row.owner_profile_id===state.context.actor_id))
      return info("Only the uploader or school leadership can permanently remove this file.","error");
    const name=norm(kind==="template"?row.title:(row.title||row.filename));
    if(typeof window.EdusentiaConfirm!=="function"||
       !await window.EdusentiaConfirm("DELETE PERMANENTLY: "+name+
         "? This removes the private R2 file and its Teacher Library record. It cannot be undone. "+
         "Archived resources will also be deleted. Continue?"))return;
    button.disabled=true;
    try{
      const response=await api().request("/api/teaching-library/delete/"+kind,{
        method:"POST",body:{id}
      });
      if(!response?.result?.deleted)throw new Error("The system did not confirm permanent deletion");
      if(kind==="template"&&state.template===id)state.template="";
      await render();
      info((kind==="template"?"Template":"Teaching resource")+
        " permanently deleted from private storage and the library.","success");
    }catch(e){fail(e);}
    finally{button.disabled=false;}
  }
  async function uploadResource(){
    const file=byId("teacherResourceFile")?.files?.[0],
      title=norm(byId("teacherResourceTitle")?.value),
      description=norm(byId("teacherResourceDescription")?.value),
      category=byId("teacherResourceCategory")?.value,
      schoolwide=!!byId("teacherResourceSchoolwide")?.checked;
    if(!file||!title)return info("Choose a resource file and enter a title.","error");
    if(file.size<1||file.size>10*1024*1024)return info("The resource must be between 1 byte and 10 MB.","error");
    const button=byId("teacherResourceUpload");button.disabled=true;
    try{
      await rawUpload("resource",file,{
        title,description,category,is_shared:String(!!byId("teacherResourceShared")?.checked),
        class_id:schoolwide?"":state.classId,subject_id:schoolwide?"":state.subject,
        academic_year_id:state.year,term_id:state.term
      });
      await render();info("Teaching resource uploaded and registered securely.","success");
    }catch(e){fail(e);}
    finally{button.disabled=false;}
  }
  async function deleteSavedPlan(id,button){
    const plan=selectedPlan(id);
    if(!plan)return info("Choose a saved lesson plan to remove.","error");
    const teacherOwned=plan.teacher_profile_id===state.context?.actor_id;
    if(!roleReviewer()&&(!teacherOwned||
      !["draft","changes_requested"].includes(plan.status)))
      return info("Only your editable lesson drafts can be deleted. Contact school leadership for submitted or approved records.","error");
    if(typeof window.EdusentiaConfirm!=="function"||
      !await window.EdusentiaConfirm("DELETE PERMANENTLY: Week "+plan.week_number+
        ", "+(plan.lesson_content?.topic||"lesson")+" ("+plan.status+")? This removes the saved plan and its review history from the operational database. It cannot be undone. Continue?"))return;
    if(["submitted","approved","archived"].includes(plan.status)&&
      (!roleReviewer()||!await window.EdusentiaConfirm(
        "LEADERSHIP CONFIRMATION: Permanently delete this "+plan.status+
        " lesson record and its approval history? Only a minimal deletion audit receipt will remain.")))return;
    button.disabled=true;
    try{
      const out=await action("plan_delete",{id,expected_version:plan.version});
      if(!out?.deleted)throw new Error("Permanent lesson deletion was not confirmed");
      await render();info("Saved lesson plan permanently removed. A minimal audit receipt is retained.","success");
    }catch(e){fail(e);}finally{button.disabled=false;}
  }
  function historicalRecordsFor(id){
    const first=selectedPlan(id);
    if(!first)return [];
    return selectedPlans().filter(p=>p.scheme_id===first.scheme_id&&
      p.class_id===first.class_id&&p.subject_id===first.subject_id&&
      p.teacher_profile_id===first.teacher_profile_id&&
      Number(p.week_number)===Number(first.week_number))
      .sort((a,b)=>String(a.lesson_date).localeCompare(String(b.lesson_date))||
        Number(a.session_index)-Number(b.session_index));
  }
  async function requestPlanRemoval(plans,scope,button){
    if(!plans.length)return info("Select at least one saved lesson.","error");
    if(roleReviewer())return info("School leadership can remove verified records directly.","info");
    if(plans.some(p=>p.teacher_profile_id!==state.context?.actor_id))
      return info("You may request deletion of your own lesson records only.","error");
    if(pendingRemovalFor(plans))return info("A deletion request is already awaiting school leadership.","info");
    const count=plans.length,week=Number(plans[0].week_number);
    openDialog("Request permanent lesson deletion",
      '<p>Week '+week+': '+count+' saved lesson record'+(count===1?'':'s')+
      ' will be permanently removed only if the Principal or School System Administrator approves. This request does not erase records.</p>'+
      '<label class="field"><span>Reason for permanent deletion</span>'+
      '<textarea id="teacherLibraryRemovalReason" rows="3" maxlength="500" placeholder="Explain why these saved records should be removed"></textarea></label>'+
      '<p class="form-message" id="teacherLibraryRemovalMessage" role="alert" hidden></p>',
      '<button type="button" class="button ghost" id="teacherLibraryRemovalCancel">Cancel</button>'+
      '<button type="button" class="button primary" id="teacherLibraryRemovalSend">Submit for leadership approval</button>');
    byId("teacherLibraryRemovalCancel").onclick=closeDialog;
    byId("teacherLibraryRemovalSend").onclick=async()=>{
      const reason=norm(byId("teacherLibraryRemovalReason").value);
      const msg=byId("teacherLibraryRemovalMessage");
      if(reason.length<5){msg.hidden=false;msg.textContent="Enter a short reason (at least 5 characters).";return;}
      if(typeof window.EdusentiaConfirm!=="function"||
         !await window.EdusentiaConfirm("Submit deletion request for "+count+
            " Week "+week+" lesson record(s)? The records stay unchanged until school leadership approves."))return;
      const submit=byId("teacherLibraryRemovalSend");submit.disabled=true;
      try{
        const out=await action("plan_removal_request",{
          scope,plans:deletionSnapshot(plans),reason
        });
        if(out.status!=="pending")throw new Error("Deletion request was not recorded");
        closeDialog();await render();
        info("Permanent-deletion request sent to school leadership. The lesson records are still saved.","success");
      }catch(e){msg.hidden=false;msg.textContent=friendly(e);}
      finally{submit.disabled=false;}
    };
  }
  async function deleteHistoricalGroup(id,button){
    const rows=historicalRecordsFor(id);
    if(rows.length<2)return info("The historical group is no longer available. Refresh the lesson list.","error");
    if(pendingRemovalFor(rows))return info("A deletion request is already pending for this group.","info");
    if(!roleReviewer()&&rows.some(p=>p.teacher_profile_id!==state.context?.actor_id))
      return info("Only your own saved lessons may be requested for deletion.","error");
    if(!roleReviewer()&&rows.some(p=>!planCanDelete(p)))
      return requestPlanRemoval(rows,"historical_group",button);
    if(typeof window.EdusentiaConfirm!=="function"||
      !await window.EdusentiaConfirm("DELETE HISTORICAL WEEK "+rows[0].week_number+
        " PERMANENTLY? All "+rows.length+" dated lesson records, including their individual review histories, will be erased. A minimal deletion audit receipt remains for each. This cannot be undone."))return;
    if(roleReviewer()&&rows.some(p=>["approved","submitted","archived"].includes(p.status))&&
      !await window.EdusentiaConfirm("LEADERSHIP CONFIRMATION: The "+rows.length+
      " records include approved/submitted lesson history. Confirm their permanent removal?"))return;
    button.disabled=true;
    try{
      const result=await action("plans_delete_group",{
        scope:"historical_group",plans:deletionSnapshot(rows)
      });
      if(!result.deleted||Number(result.count)!==rows.length)
        throw new Error("The complete historical group deletion was not confirmed");
      await render();info("All "+rows.length+" historical lesson records permanently removed. Individual audit receipts were retained.","success");
    }catch(e){fail(e);}finally{button.disabled=false;}
  }
  async function cancelPlanRemoval(id,button){
    const request=arr(state.context?.plan_deletion_requests).find(r=>
      r.id===id&&r.status==="pending");
    if(!request||(!roleReviewer()&&request.requester_profile_id!==state.context?.actor_id))
      return info("This request is no longer available to cancel.","error");
    if(typeof window.EdusentiaConfirm!=="function"||
      !await window.EdusentiaConfirm("Withdraw the permanent-deletion request? All lesson records will remain unchanged."))return;
    button.disabled=true;
    try{
      const result=await action("plan_removal_cancel",{id});
      if(result.status!=="cancelled")throw new Error("The deletion request cancellation was not confirmed");
      await render();info("Deletion request withdrawn. All saved lesson records remain unchanged.","success");
    }catch(e){fail(e);}finally{button.disabled=false;}
  }
  async function resolvePlanRemoval(id,decision,button){
    if(!roleReviewer())return info("Leadership authorization is required.","error");
    const request=arr(state.context?.plan_deletion_requests).find(r=>r.id===id&&r.status==="pending");
    if(!request)return info("The deletion request is no longer pending. Refresh the list.","error");
    const count=arr(request.plan_ids).length;
    if(typeof window.EdusentiaConfirm!=="function"||
       !await window.EdusentiaConfirm((decision==="approve"?
       "LEADERSHIP APPROVAL: Permanently delete ":"Reject the deletion request for ")+
       count+" record(s) from Week "+request.week_number+"? "+
       (decision==="approve"?"All lesson content and approval records will be removed permanently.":"The records will remain unchanged.")))return;
    if(decision==="approve"&&
      !await window.EdusentiaConfirm("FINAL CONFIRMATION: Authorize irreversible deletion of "+
        count+" lesson record(s)?"))return;
    button.disabled=true;
    try{
      const out=await action("plan_removal_resolve",{id,decision});
      if(decision==="approve"&&(!out.deleted||Number(out.count)!==count))
        throw new Error("Deletion approval did not remove every requested record");
      if(decision==="reject"&&out.status!=="rejected")
        throw new Error("Request rejection was not confirmed");
      await render();info(decision==="approve"?
        "Deletion authorized. All requested lesson records removed with audit receipts.":
        "Deletion request rejected. All lesson records preserved.","success");
    }catch(e){fail(e);}finally{button.disabled=false;}
  }
  async function deleteSavedScheme(id,button){
    const scheme=arr(state.context?.schemes).find(s=>s.id===id);
    if(!scheme)return info("Select a saved scheme first.","error");
    if(!roleReviewer()&&scheme.teacher_profile_id!==state.context.actor_id)
      return info("Only this scheme uploader or school leadership may delete it.","error");
    const linked=arr(state.context?.plans).filter(p=>p.scheme_id===id);
    if(linked.length)
      return info("This scheme is referenced by "+linked.length+
        " saved lesson plan(s). Remove or retain those plans first, then delete the scheme. Approved lessons require school leadership.","warning");
    if(typeof window.EdusentiaConfirm!=="function"||
      !await window.EdusentiaConfirm("DELETE SCHEME PERMANENTLY: "+scheme.filename+
        "? This removes its uploaded PDF from private R2 storage, extracted weekly curriculum and database record. It cannot be undone. Continue?"))return;
    button.disabled=true;
    try{
      const response=await api().request("/api/teaching-library/delete/scheme",{
        method:"POST",body:{id}
      });
      if(!response?.result?.deleted)throw new Error("Permanent scheme deletion was not confirmed");
      if(state.scheme===id)state.scheme="";
      await render();info("Uploaded scheme PDF and extracted weeks permanently removed. A minimal audit receipt is retained.","success");
    }catch(e){fail(e);}finally{button.disabled=false;}
  }
  async function rescheduleSavedPlan(id){
    const plan=selectedPlan(id);
    if(!plan||roleReviewer()||plan.teacher_profile_id!==state.context?.actor_id||
      !["draft","changes_requested"].includes(plan.status)||
      !Array.isArray(plan.lesson_content?.daily_sessions))
      return info("Only your unsubmitted or returned weekly draft can change teaching days.","error");
    const original=plan.lesson_content.daily_sessions;
    const selected=new Set(original.map(d=>d.day_of_week));
    const weekdays=["Monday","Tuesday","Wednesday","Thursday","Friday"];
    openDialog("Change teaching days · Week "+plan.week_number,
      '<p>Choose the replacement teaching days for this week. Existing days retain their written activities. New days receive editable curriculum-based suggestions. Removed days and their activities will be discarded only after confirmation.</p>'+
      '<div class="teacher-library-day-grid" id="teacherLibraryRescheduleGrid">'+
      weekdays.map(day=>'<label class="teacher-library-check"><input type="checkbox" data-new-teaching-day="'+day+'"'+
        (selected.has(day)?' checked':'')+'> '+day+'</label>').join("")+'</div>'+
      '<p role="status" id="teacherLibraryReschedulePreview">Select one or more school days.</p>'+
      '<p class="form-message" id="teacherLibraryRescheduleError" role="alert" hidden></p>',
      '<button class="button ghost" id="teacherLibraryCancelSchedule">Cancel</button>'+
      '<button class="button primary" id="teacherLibrarySaveSchedule">Save teaching days</button>');
    byId("teacherLibraryCancelSchedule").onclick=closeDialog;
    const grid=byId("teacherLibraryRescheduleGrid");
    const collect=()=>weekdays.filter(d=>
      grid.querySelector('[data-new-teaching-day="'+d+'"]')?.checked);
    const show=()=>{
      const days=collect(),preview=byId("teacherLibraryReschedulePreview");
      preview.textContent=days.length?days.length+" selected: "+days.join(", "):
        "Select at least one teaching day.";
    };
    grid.querySelectorAll("[data-new-teaching-day]").forEach(x=>x.onchange=show);
    show();
    byId("teacherLibrarySaveSchedule").onclick=async()=>{
      const choices=collect();
      if(!choices.length)return info("Choose at least one teaching day.","error");
      const term=arr(state.context.terms).find(t=>t.id===plan.term_id)||currentTerm();
      const slots=scheduleWeek(plan.week_number,choices,term,state.timetable,plan.subject_id);
      if(new Set(slots.map(d=>d.lesson_date)).size!==choices.length)
        return info("One or more selected days fall outside the academic term.","error");
      const week=arr(state.context.weeks).find(w=>w.scheme_id===plan.scheme_id&&
        Number(w.week_number)===Number(plan.week_number));
      if(!week?.teacher_confirmed)return info("The lesson's original scheme week is not confirmed.","error");
      const generated=weeklyDraft({...week,scheme_id:plan.scheme_id},slots,currentAssignment());
      if(!generated)return info("No teaching sessions match the selected dates.","error");
      const next=generated.lesson_content.daily_sessions.map(day=>{
        const saved=original.find(o=>o.lesson_date===day.lesson_date);
        return saved?{...day,phase1_starter:saved.phase1_starter,
          phase2_main:saved.phase2_main,phase3_plenary:saved.phase3_plenary}:day;
      });
      const removed=original.filter(o=>!next.some(d=>d.lesson_date===o.lesson_date));
      if(typeof window.EdusentiaConfirm!=="function"||
        !await window.EdusentiaConfirm("Update Week "+plan.week_number+" to "+
          next.map(d=>d.day_of_week+" "+d.lesson_date).join(", ")+"? "+
          (removed.length?removed.length+" removed day(s) will lose their activities. ":"")+
          "This action will be recorded in the lesson audit trail."))return;
      const btn=byId("teacherLibrarySaveSchedule");btn.disabled=true;
      try{
        const response=await action("schedule_update",{
          id:plan.id,expected_version:plan.version,daily_sessions:next
        });
        if(!response?.updated)throw new Error("The new teaching schedule was not confirmed");
        closeDialog();await render();
        info("Teaching days updated. Review the new day's activities before submitting for approval.","success");
      }catch(e){
        const warning=byId("teacherLibraryRescheduleError");
        if(warning){warning.hidden=false;warning.textContent=friendly(e);}else fail(e);
      }finally{btn.disabled=false;}
    };
  }

  async function archivePlan(event){
    const id=event.currentTarget.dataset.lessonArchive;
    if(!await window.EdusentiaConfirm("Archive this approved lesson plan? Its review history will remain available."))return;
    try{await action("plan_archive",{id});await render();info("Approved lesson archived.","success");}
    catch(e){fail(e);}
  }
  function weekEditor(){
    const el=byId("teacherLibraryWeekEditor");if(!el)return;
    const number=Number(byId("teacherLibraryNewWeek")?.value||state.selectedWeek);
    const week=selectedWeeks().find(w=>Number(w.week_number)===number),c=week?.curriculum||{};
    const key=weekDraftKey(number),savedDraft=state.weekDrafts.get(key);
    // Preview suggestions for empty fields only. Never auto-change confirmed
    // curriculum or write unreviewed text to the database.
    const suggestions=week&&!week.teacher_confirmed?
      suggestWeekDetails(week,currentAssignment(),state.suggestionVariants.get(key)||0):{};
    const values={...c};
    for(const field of SUGGESTED_WEEK_FIELDS)if(!norm(values[field])&&norm(suggestions[field]))
      values[field]=suggestions[field];
    if(savedDraft)for(const field of ["strand","sub_strand","topic","objectives","indicators",
      "resources","activities","assessment","raw","content_standard_code",
      "performance_indicator","core_competencies","keywords","references",
      "phase1_starter","phase2_main","phase3_plenary"])
      if(Object.prototype.hasOwnProperty.call(savedDraft,field))values[field]=savedDraft[field];
    const verified=savedDraft?.teacher_confirmed===undefined?
      !!week?.teacher_confirmed:!!savedDraft.teacher_confirmed;
    el.innerHTML='<div class="teacher-library-week-fields">'+
      ['strand','sub_strand','topic','objectives','indicators','resources','activities','assessment'].map(field=>
        '<label class="field"><span>'+esc(KEYS.find(x=>x[0]===field)?.[1]||field)+'</span><textarea data-week-field="'+field+'" rows="3">'+esc(values[field]||"")+'</textarea></label>').join("")+
      '<label class="field"><span>Additional source text</span><textarea data-week-field="raw" rows="5">'+esc(values.raw||"")+'</textarea></label>'+
      '<details class="teacher-library-official-fields"><summary>Official lesson-plan fields (optional, editable)</summary><div class="teacher-library-week-fields">'+
      ["content_standard_code","performance_indicator","core_competencies","keywords",
       "references","phase1_starter","phase2_main","phase3_plenary"].map(field=>
        '<label class="field"><span>'+esc(KEYS.find(x=>x[0]===field)?.[1]||field)+'</span><textarea data-week-field="'+field+'" rows="3">'+esc(values[field]||"")+'</textarea></label>').join("")+
      '</div><p class="help-text">Leave curriculum codes blank unless verified from the scheme. Phase fields can be drafted by the teacher. Existing lesson suggestions are still editable.</p></details>'+
      '<div class="teacher-library-week-suggestions">'+
      '<p class="help-text" id="teacherLibrarySuggestionInfo">Curriculum-based teaching suggestions are prepared locally from the scheme topic, not extracted facts or paid AI output. They are editable and never saved until you click Save. Check accuracy and adapt them for your class.</p>'+
      '<div class="button-row"><button type="button" class="button secondary small" id="teacherLibraryFillSuggestions">Fill empty planning fields</button>'+
      '<button type="button" class="button secondary small" id="teacherLibraryRegenerateSuggestions">Regenerate alternative suggestions</button></div></div>'+
      '<label class="teacher-library-check"><input id="teacherLibraryWeekConfirmed" type="checkbox"'+(verified?' checked':'')+'> I verified this week against the uploaded scheme</label>'+
      '<p class="help-text">Source page: '+esc(week?.source_page||"not provided")+'. Week content cannot generate plans until verified.</p></div>';
    el.querySelectorAll("[data-week-field]").forEach(node=>node.oninput=captureWeekDraft);
    const confirmation=byId("teacherLibraryWeekConfirmed");
    if(confirmation)confirmation.onchange=captureWeekDraft;
    const sourceForSuggestions=()=>{
      const curriculum={...c};
      el.querySelectorAll("[data-week-field]").forEach(node=>{curriculum[node.dataset.weekField]=norm(node.value);});
      return {curriculum};
    };
    const applySuggestions=async replace=>{
      const variant=state.suggestionVariants.get(key)||0;
      const suggested=suggestWeekDetails(sourceForSuggestions(),currentAssignment(),
        replace?(variant+1)%3:variant);
      if(!SUGGESTED_WEEK_FIELDS.some(field=>norm(suggested[field])))
        return info("Enter the scheme topic before preparing curriculum-based suggestions.","warning");
      const fields=SUGGESTED_WEEK_FIELDS.map(field=>({
        field,node:el.querySelector('[data-week-field="'+field+'"]')
      })).filter(item=>item.node);
      const changing=fields.some(({field,node})=>norm(node.value)&&
        (replace?norm(node.value)!==norm(suggested[field]):false));
      if(replace&&changing){
        if(typeof window.EdusentiaConfirm!=="function"||
           !await window.EdusentiaConfirm("Replace the four editable planning fields with a new suggestion? Your current edits will not be saved. The week must be verified again before lesson plans can be generated."))return;
      }
      let affected=0;
      for(const {field,node} of fields){
        if(replace||!norm(node.value)){
          if(node.value!==suggested[field])affected++;
          node.value=suggested[field]||"";
        }
      }
      if(!affected)return info("All suggested planning fields already contain content. Use Regenerate alternative suggestions to replace them.","info");
      if(replace)state.suggestionVariants.set(key,(variant+1)%3);
      if(confirmation)confirmation.checked=false;
      captureWeekDraft();
      info(replace?"Alternative suggestions are ready. Review and confirm the week before saving.":
        "Missing planning fields are filled with editable suggestions. Review and confirm before saving.","info");
    };
    const fill=byId("teacherLibraryFillSuggestions");
    if(fill)fill.onclick=()=>applySuggestions(false);
    const regen=byId("teacherLibraryRegenerateSuggestions");
    if(regen)regen.onclick=()=>applySuggestions(true);
  }
  function attachTableEvents(){
    byId("content").querySelectorAll("[data-lesson-edit]").forEach(b=>b.onclick=()=>editPlan(b.dataset.lessonEdit));
    byId("content").querySelectorAll("[data-lesson-pdf]").forEach(b=>b.onclick=()=>exportPlan(b.dataset.lessonPdf));
    byId("content").querySelectorAll("[data-lesson-submit]").forEach(b=>b.onclick=()=>submitPlan(b.dataset.lessonSubmit));
    byId("content").querySelectorAll("[data-lesson-review]").forEach(b=>b.onclick=()=>reviewPlan(b.dataset.lessonReview));
    byId("content").querySelectorAll("[data-lesson-delete]").forEach(b=>
      b.onclick=()=>deleteSavedPlan(b.dataset.lessonDelete,b));
    byId("content").querySelectorAll("[data-lesson-reschedule]").forEach(b=>
      b.onclick=()=>rescheduleSavedPlan(b.dataset.lessonReschedule));
    byId("content").querySelectorAll("[data-lesson-removal-request]").forEach(b=>
      b.onclick=()=>requestPlanRemoval([selectedPlan(b.dataset.lessonRemovalRequest)].filter(Boolean),"single",b));
    byId("content").querySelectorAll("[data-lesson-group-delete]").forEach(b=>
      b.onclick=()=>deleteHistoricalGroup(b.dataset.lessonGroupDelete,b));
    byId("content").querySelectorAll("[data-lesson-removal-approve]").forEach(b=>
      b.onclick=()=>resolvePlanRemoval(b.dataset.lessonRemovalApprove,"approve",b));
    byId("content").querySelectorAll("[data-lesson-removal-reject]").forEach(b=>
      b.onclick=()=>resolvePlanRemoval(b.dataset.lessonRemovalReject,"reject",b));
    byId("content").querySelectorAll("[data-lesson-removal-cancel]").forEach(b=>
      b.onclick=()=>cancelPlanRemoval(b.dataset.lessonRemovalCancel,b));
  }
  async function render(){
    byId("content").innerHTML=
      '<div class="page-head"><div><h3>Teacher Library</h3>'+
      '<p>Schemes of learning, weekly plans and teaching resources</p></div></div>'+
      loading("Loading curriculum and planning records",{layout:"page"});
    try{
      await reload();
      try{ghanaCurriculum=await api().ghanaCurriculum();}catch{ghanaCurriculum={bindings:[],references:[]};}
      // Absence of a leadership opt-in is not permission to expose planning controls.
      if(!roleReviewer()&&state.context?.settings?.enabled!==true){
        byId("content").innerHTML='<div class="page-head"><div><h3>Teacher Library</h3>'+
          '<p>Curriculum planning workspace</p></div></div>'+
          '<section class="panel pad teacher-library-locked" role="status">'+
          '<h4>Teacher Library is awaiting school approval</h4>'+
          '<p>Your Principal or System Administrator must enable Teacher Library before teachers can upload schemes, share resources or generate lesson plans.</p>'+
          '<p class="help-text">Your existing school records remain unchanged. Please contact school leadership for access.</p></section>';
        return;
      }
      byId("content").innerHTML=renderSelectors()+workspaceTabs()+(roleReviewer()?renderReviewerSections():renderTeacherSections())+workspaceExtras();
      attachTableEvents();
      for(const [id,key] of [["teacherLibraryYear","year"],["teacherLibraryTerm","term"],["teacherLibraryClass","classId"],["teacherLibrarySubject","subject"]]){
        const node=byId(id);if(!node)continue;
        node.onchange=async()=>{
          state[key]=node.value;
          if(key==="year"){state.term="";}if(key==="classId"){state.subject="";}
          state.scheme="";state.selectedWeek=1;await render();
        };
      }
      if(roleReviewer()){
        if(byId("teacherLibraryTemplateUpload"))byId("teacherLibraryTemplateUpload").onclick=uploadTemplate;
        byId("teacherLibrarySettingsSave").onclick=async()=>{
          try{await action("configure",{enabled:byId("teacherLibraryEnabled").checked});await render();info("Teacher Library setting saved.","success");}
          catch(e){fail(e);}
        };wireWorkspace();return;
      }
      byId("teacherLibraryScheme").onchange=()=>{
        state.scheme=byId("teacherLibraryScheme").value;state.selectedWeek=1;render();
      };
      byId("teacherLibraryWeek").onchange=()=>{
        state.selectedWeek=Number(byId("teacherLibraryWeek").value||1);
        byId("teacherLibraryNewWeek").value=state.selectedWeek;weekEditor();
      };
      byId("teacherLibraryNewWeek").onchange=()=>{
        state.selectedWeek=Number(byId("teacherLibraryNewWeek").value||1);
        if(byId("teacherLibraryWeek"))byId("teacherLibraryWeek").value=String(state.selectedWeek);weekEditor();
      };
      weekEditor();
      byId("teacherLibraryDayCount").onchange=()=>{
        state.count=Number(byId("teacherLibraryDayCount").value);
        state.days=selectedTeachingDays(state.count,state.days,state.timetable);
        byId("teacherLibraryDayGrid").innerHTML=daysHtml();wireDayChecks();
      };
      wireDayChecks();
      byId("teacherLibraryTemplate").onchange=e=>state.template=e.currentTarget.value;
      byId("teacherLibraryUpload").onclick=uploadScheme;
      byId("teacherLibraryReextract").onclick=reextractSavedScheme;
      if(byId("teacherLibraryTemplateUpload"))byId("teacherLibraryTemplateUpload").onclick=uploadTemplate;
      byId("teacherLibrarySaveWeek").onclick=saveWeek;
      byId("teacherLibraryGenerate").onclick=()=>generatePlans(false);
      const weekAI=byId("teacherLibraryWeekAI");
      if(weekAI)weekAI.onclick=()=>generatePlans(true);
      byId("teacherLibraryDownloadScheme").onclick=async()=>{
        if(!state.scheme)return;
        try{const data=await fetchAttachment("scheme",state.scheme),scheme=selectedSchemes().find(s=>s.id===state.scheme);await downloadBlob((safeName(scheme?.filename||"scheme").replace(/\.pdf$/i,""))+".pdf",data);}
        catch(e){fail(e);}
      };
      wireWorkspace();
    }catch(e){byId("content").innerHTML='<div class="page-head"><h3>Teacher Library</h3></div>'+pageError(e);}
  }
  function wireDayChecks(){
    byId("teacherLibraryDayGrid")?.querySelectorAll("[data-day]").forEach(node=>node.onchange=()=>{
      if(node.checked)state.days.add(node.dataset.day);else state.days.delete(node.dataset.day);
      state.count=state.days.size;
      if(state.count)byId("teacherLibraryDayCount").value=String(state.count);
    });
  }
  async function extractWeeks(file){
    const pdfjs=window.pdfjsLib;
    if(!pdfjs)throw new Error("The PDF text extractor is unavailable. Refresh the app or enter weeks manually.");
    // Load only the hash-verified same-origin worker bundled with Edusentia.
    // No runtime third-party CDN request and no curriculum document leaves the browser.
    pdfjs.GlobalWorkerOptions.workerSrc=new URL("assets/vendor/pdfjs-3.11.174.worker.min.js",document.baseURI).href;
    const loadingTask=pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),useSystemFonts:true});
    const doc=await loadingTask.promise,pages=[];
    if(doc.numPages>500)throw new Error("Scheme PDF exceeds the maximum of 500 pages");
    for(let i=1;i<=doc.numPages;i++){
      const page=await doc.getPage(i),content=await page.getTextContent();
      pages.push(pageTextWithColumns(content.items||[]));
    }
    await doc.destroy();
    return textWeekParser(pages);
  }
  async function reextractSavedScheme(){
    if(!state.scheme)return info("Select an existing scheme PDF first.","error");
    // Re-extracting can reset teacher_confirmed via weeks_save UPSERT.
    // Protect verified curriculum and existing plans from silent replacement.
    if(selectedWeeks().some(w=>w.teacher_confirmed))
      return info("This scheme contains confirmed weeks. Keep your verified curriculum; upload a new scheme version if re-extraction is needed.","warning");
    const button=byId("teacherLibraryReextract");button.disabled=true;
    try{
      const pdf=await fetchAttachment("scheme",state.scheme);
      const allWeeks=await extractWeeks(pdf);
      const max=Number(state.context.settings?.max_generation_weeks||14);
      const weeks=allWeeks.filter(w=>w.week_number>=1&&w.week_number<=max);
      if(!weeks.length)
        return info("This saved PDF still has no readable numbered weeks. Enter its curriculum manually.","warning");
      await action("weeks_save",{scheme_id:state.scheme,weeks});
      await render();
      info(weeks.length+" weeks extracted from the saved PDF. Review and confirm each week before generating lesson plans."+
        (allWeeks.length>weeks.length?" Non-teaching/out-of-range weeks were left out of the lesson generator.":""),"success");
    }catch(e){fail(e);}
    finally{button.disabled=false;}
  }
  async function uploadScheme(){
    const file=byId("teacherLibraryPdf")?.files?.[0];
    if(!file)return info("Choose a scheme-of-learning PDF.","error");
    if(file.size<1||file.size>10*1024*1024)return info("Scheme must not exceed 10 MB.","error");
    if(!state.year||!state.term||!state.classId||!state.subject)return info("Select the academic context first.","error");
    const button=byId("teacherLibraryUpload");button.disabled=true;
    try{
      info("Uploading your selected scheme ...");
      const uploaded=await rawUpload("scheme",file,{
        academic_year_id:state.year,term_id:state.term,class_id:state.classId,subject_id:state.subject
      });
      state.scheme=uploaded.id;
      let parsed=[],extractionWarning="";
      try{parsed=await extractWeeks(file);}
      catch(e){extractionWarning="PDF saved, but automatic extraction was unavailable: "+
        String(e.message||e)+". Enter and confirm each week manually.";}
      if(parsed.length){
        const max=Number(state.context.settings?.max_generation_weeks||14);
        parsed=parsed.filter(w=>w.week_number>=1&&w.week_number<=max);
        if(parsed.length)await action("weeks_save",{scheme_id:state.scheme,weeks:parsed});
      }
      await render();
      // A successfully uploaded scan is not evidence of successfully extracted curriculum.
      // Keep manual-entry guidance visible, including after the workspace rerenders.
      if(extractionWarning)info(extractionWarning,"warning");
      else if(!parsed.length)info("Scheme PDF saved, but no valid machine-readable weeks were found. Enter and confirm each week's curriculum manually.","warning");
      else info("PDF uploaded; "+parsed.length+" weeks extracted. Review and confirm each week before generating.","success");
    }catch(e){fail(e);}
    finally{button.disabled=false;}
  }
  async function uploadTemplate(){
    const file=byId("teacherLibraryTemplateImage")?.files?.[0];
    const title=norm(byId("teacherLibraryTemplateTitle")?.value||file?.name||"");
    if(!file)return info("Choose a JPG or PNG template image.","error");
    if(file.size>5*1024*1024||file.size<1)return info("Template must not exceed 5 MB.","error");
    const button=byId("teacherLibraryTemplateUpload");button.disabled=true;
    try{
      const boxes=await window.EdusentiaTeachingPDF.mapTemplate(file,openDialog,closeDialog);
      if(!boxes)return;
      await rawUpload("template",file,{title,field_boxes:JSON.stringify(boxes)});
      await render();info("Lesson-plan image template saved. Select it in the generator.","success");
    }catch(e){fail(e);}
    finally{button.disabled=false;}
  }
  async function saveWeek(){
    if(!state.scheme)return info("Upload or select a scheme first.","error");
    const number=Number(byId("teacherLibraryNewWeek")?.value);
    const limit=Number(state.context.settings?.max_generation_weeks||14);
    if(!Number.isInteger(number)||number<1||number>limit)return info("Choose a valid week between 1 and "+limit+".","error");
    const curriculum={};
    byId("teacherLibraryWeekEditor").querySelectorAll("[data-week-field]").forEach(node=>{curriculum[node.dataset.weekField]=norm(node.value);});
    const verified=byId("teacherLibraryWeekConfirmed")?.checked||false;
    if(!curriculum.topic&&!curriculum.raw)return info("Provide the topic or source text from the scheme.","error");
    if(verified&&!curriculum.topic)return info("A verified scheme week must identify the teaching topic.","error");
    try{
      const prior=selectedWeeks().find(w=>Number(w.week_number)===number);
      await action("weeks_save",{scheme_id:state.scheme,weeks:[{
        week_number:number,source_page:prior?.source_page||null,curriculum,teacher_confirmed:verified
      }]});
      // A successful save is the only point where the in-browser edit cache clears.
      state.weekDrafts.delete(weekDraftKey(number));
      state.selectedWeek=number;await render();
      info(verified?"Week "+number+" verified and saved.":"Week "+number+" saved as unconfirmed.","success");
    }catch(e){fail(e);}
  }
  async function generatePlans(useAI){
    if(!state.scheme)return info("Upload and choose a scheme first.","error");
    const from=Number(byId("teacherLibraryFrom")?.value),to=Number(byId("teacherLibraryTo")?.value);
    if(!Number.isInteger(from)||!Number.isInteger(to)||from<1||to<from||to>20)
      return info("Provide a valid week range.","error");
    if(!state.days.size||state.days.size!==Number(byId("teacherLibraryDayCount")?.value))
      return info("The checked teaching weekdays must equal the selected number of teaching days.","error");
    if(useAI && from!==to)return info("Select the same first and final week for AI preparation.","error");
    const weeks=selectedWeeks(),missing=[],all=[];
    const term=currentTerm(),assignment=currentAssignment();
    for(let i=from;i<=to;i++){
      const week=weeks.find(w=>w.week_number===i);
      if(!week?.teacher_confirmed){missing.push(i);continue;}
      const slots=scheduleWeek(i,[...state.days],term,state.timetable,state.subject);
      if(!slots.length)continue;
      const weekly=weeklyDraft({...week,scheme_id:state.scheme},slots,assignment,
        primaryJhsSelected()?(state.template||null):null);
      if(weekly)all.push(weekly);
    }
    if(missing.length)return info("Confirm the uploaded curriculum for week(s): "+missing.join(", ")+".","error");
    if(!all.length)return info("There are no scheduled teaching days within the selected term.","error");
    // Do not silently replace historical session drafts or approved records.
    const existing=all.filter(plan=>arr(state.context.plans).some(p=>
      p.scheme_id===plan.scheme_id&&Number(p.week_number)===Number(plan.week_number)));
    const pending=all.filter(plan=>!existing.includes(plan));
    if(!pending.length)return info("The selected week(s) already have saved lesson records. Existing approved and individual-day plans are preserved. Use Weekly PDF to export them together.","warning");
    const button=byId(useAI?"teacherLibraryWeekAI":"teacherLibraryGenerate");
    button.disabled=true;
    try{
      if(useAI){await reviewWeek(pending,all);return;}
      for(let start=0;start<pending.length;start+=70)await action("plans_batch",{plans:pending.slice(start,start+70)});
      await render();info("One combined draft per new week saved, with days in chronological order."+
        (existing.length?" Existing weeks "+existing.map(p=>p.week_number).join(", ")+" were left unchanged.":""),
        "success");
    }catch(e){fail(e);}
    finally{button.disabled=false;}
  }
  async function reviewWeek(pending,schedule){
    // The AI reviews each day's teaching phases, but saves ONE weekly draft.
    const plan=pending[0],daily=arr(plan?.lesson_content?.daily_sessions);
    if(!daily.length)return info("Select scheduled teaching sessions first.","error");
    openDialog("Review weekly AI lesson plan",
      '<p>One weekly lesson-plan document. Review each teaching day separately before saving. Existing plans are preserved.</p><div id="weekDrafts"></div><p role="status" id="weekProgress"></p>',
      '<button class="button ghost" id="weekCancel">Cancel</button><button class="button secondary" id="weekPrepare">Generate suggestions</button><button class="button primary" id="weekSave" disabled>Save reviewed weekly draft</button>');
    const dialog=byId("modal"),list=byId("weekDrafts"),progress=byId("weekProgress");
    const prepare=byId("weekPrepare"),save=byId("weekSave"),prepared=[];
    const active=()=>dialog.open&&byId("weekDrafts")===list;
    byId("weekCancel").onclick=closeDialog;
    prepare.onclick=async()=>{
      prepare.disabled=true;save.disabled=true;
      try{
        for(let i=prepared.length;i<daily.length;i++){
          const day=daily[i];
          progress.textContent="Preparing "+day.day_of_week+" ("+(i+1)+" of "+daily.length+")…";
          const focus="Day "+(i+1)+" of "+daily.length+" of Week "+plan.week_number+
            ", "+day.day_of_week+" "+day.lesson_date+
            ". Build on prior sessions without inventing curriculum codes.";
          const response=await api().request("/api/teaching-library/ai/draft",{method:"POST",
            body:{scheme_id:plan.scheme_id,week_number:plan.week_number,focus}});
          if(!active())return;
          const draft=response?.result?.draft||{};
          const reviewed={...day};
          if(norm(draft.introduction))reviewed.phase1_starter=norm(draft.introduction);
          if(norm(draft.activities))reviewed.phase2_main=norm(draft.activities)+
            (norm(draft.assessment)?"\nAssessment: "+norm(draft.assessment):"")+
            (norm(draft.differentiation)?"\nInclusion: "+norm(draft.differentiation):"");
          if(norm(draft.reflection))reviewed.phase3_plenary=norm(draft.reflection);
          const section=document.createElement("details");section.open=i===0;
          section.innerHTML='<summary>'+esc(day.day_of_week+" "+day.lesson_date)+
            ' · Session '+day.session_index+'</summary>'+
            ["phase1_starter","phase2_main","phase3_plenary"].map(key=>
              '<label class="field"><span>'+esc(KEYS.find(x=>x[0]===key)?.[1]||key)+
              '</span><textarea data-session-field="'+key+'" rows="4">'+esc(reviewed[key]||"")+'</textarea></label>').join("");
          list.appendChild(section);prepared.push(reviewed);
        }
        progress.textContent="Review each teaching day, then save the single weekly draft.";
        prepare.hidden=true;
      }catch(e){progress.textContent=friendly(e)+". Retry preparation or save reviewed sessions below.";}
      finally{prepare.disabled=false;save.disabled=prepared.length!==daily.length;}
    };
    save.onclick=async()=>{
      if(prepared.length!==daily.length)return info("Prepare and review every selected teaching day before saving.","error");
      save.disabled=true;prepare.disabled=true;
      try{
        list.querySelectorAll("details").forEach((section,i)=>
          section.querySelectorAll("[data-session-field]").forEach(node=>{
            prepared[i][node.dataset.sessionField]=norm(node.value);
          }));
        const content={...plan.lesson_content,daily_sessions:prepared};
        await action("plans_batch",{plans:[{...plan,lesson_content:content}]});
        closeDialog();await render();info("One reviewed weekly lesson-plan draft saved.","success");
      }catch(e){progress.textContent=friendly(e);save.disabled=false;prepare.disabled=false;}
    };
  }
  function selectedPlan(id){return arr(state.context?.plans).find(p=>p.id===id);}
  // Legacy drafts can have empty sections even though a confirmed scheme was
  // uploaded earlier. Prepare missing fields for editing/export without writing
  // to Neon or altering approved/submitted historical lesson records.
  function completedDraftContent(plan,assignment={}){
    const original=plan?.lesson_content||{};
    if(!["draft","changes_requested"].includes(plan?.status))return {...original};
    const week=arr(state.context?.weeks).find(w=>
      w.scheme_id===plan.scheme_id&&Number(w.week_number)===Number(plan.week_number)&&
      w.teacher_confirmed);
    if(!week)return {...original};
    const base={...week.curriculum};
    for(const [key,value] of Object.entries(original)){
      if(typeof value==="string"&&norm(value))base[key]=value;
    }
    const generated=planFromWeek({...week,curriculum:base},assignment);
    const output={...original};
    for(const key of ["core_competencies","keywords","references","phase1_starter",
      "phase2_main","phase3_plenary"]){
      if(!norm(output[key]))output[key]=norm(generated[key]);
    }
    return output;
  }

  function openDialog(title,body,footer){
    byId("modalTitle").textContent=title;
    byId("modalSubtitle").textContent="Teacher Library";
    byId("modalBody").innerHTML=body;
    byId("modalFooter").innerHTML=footer;
    const dialog=byId("modal");if(typeof dialog.showModal==="function")dialog.showModal();else dialog.setAttribute("open","");
  }
  function closeDialog(){const d=byId("modal");if(typeof d.close==="function")d.close();else d.removeAttribute("open");}
  async function editPlan(id){
    const plan=selectedPlan(id);if(!plan)return;
    const editable=!roleReviewer()&&["draft","changes_requested"].includes(plan.status);
    const assignment=arr(state.context?.assignments).find(a=>
      a.class_id===plan.class_id&&a.subject_id===plan.subject_id)||{};
    const prepared=editable?completedDraftContent(plan,assignment):plan.lesson_content||{};
    const autoFilled=editable&&["core_competencies","keywords","references",
      "phase1_starter","phase2_main","phase3_plenary"].some(key=>
        !norm(plan.lesson_content?.[key])&&norm(prepared[key]));
    const globalFields=arr(prepared.daily_sessions).length?
      KEYS.filter(([key])=>!["phase1_starter","phase2_main","phase3_plenary"].includes(key)):KEYS;
    const body='<p class="help-text">'+esc(plan.lesson_date)+" • Week "+Number(plan.week_number)+" • "+esc(plan.status)+
      (plan.review_notes?'<br>Reviewer comments: '+esc(plan.review_notes):"")+'</p>'+
      (autoFilled?'<p class="help-text">Missing fields have been prepared from your confirmed scheme as editable planning suggestions. Review the content, then select Save changes. Approved records are not modified automatically.</p>':"")+
      '<div class="teacher-library-lesson-fields">'+globalFields.map(([key])=>field(key,prepared[key]||"")).join("")+'</div>'+
      (arr(prepared.daily_sessions).length?'<h4>Daily lesson sequence for Week '+Number(plan.week_number)+'</h4>'+
        '<p class="help-text">Each selected date has independent Starter, Main and Plenary activities. Timetable dates and periods are read-only; edit each activity before saving the weekly plan.</p>'+
        arr(prepared.daily_sessions).map((day,index)=>'<section class="panel pad" data-daily-session="'+index+'">'+
          '<h5>'+esc(day.day_of_week)+" · "+esc(day.lesson_date)+
            (day.periods?.length?' · '+esc(day.periods.map(x=>
              x.period_start.slice(0,5)+'–'+x.period_end.slice(0,5)).join(", ")):
              (day.period_start?' · '+esc(day.period_start.slice(0,5))+'–'+
                esc(day.period_end?.slice(0,5)||""):''))+'</h5>'+
          ["phase1_starter","phase2_main","phase3_plenary"].map(key=>
            '<label class="field"><span>'+esc(KEYS.find(x=>x[0]===key)?.[1]||key)+
            '</span><textarea rows="4" data-day-field="'+key+'">'+esc(day[key]||"")+'</textarea></label>').join("")+
          '</section>').join(""):"")+
      '<p class="form-message" id="teacherLibraryModalMessage" role="alert" hidden></p>';
    openDialog("Lesson plan",""+body,editable?
      '<button id="teacherLibraryCancelEdit" class="button ghost">Cancel</button>'+
      (state.context.ai_enabled?'<button id="teacherLibraryAIImprove" class="button secondary">Suggest with AI</button>':'')+
      '<button id="teacherLibrarySavePlan" class="button primary">Save changes</button>':
      '<button id="teacherLibraryCancelEdit" class="button ghost">Close</button>');
    byId("teacherLibraryCancelEdit").onclick=closeDialog;
    if(!editable){byId("modalBody").querySelectorAll("textarea").forEach(n=>n.disabled=true);return;}
    const aiButton=byId("teacherLibraryAIImprove");
    if(aiButton)aiButton.onclick=async()=>{
      const message=byId("teacherLibraryModalMessage");
      const daily=arr(prepared.daily_sessions);
      if(daily.length&&typeof window.EdusentiaConfirm==="function"&&
        !await window.EdusentiaConfirm("Prepare new AI suggestions for all "+daily.length+
          " teaching days? Current unsaved edits to their three phases will be replaced. You will still review and save the changes."))return;
      aiButton.disabled=true;message.hidden=false;
      message.textContent="Preparing suggestions from the confirmed scheme ...";
      try{
        if(daily.length){
          for(let i=0;i<daily.length;i++){
            const day=daily[i],section=byId("modalBody").querySelector(
              '[data-daily-session="'+i+'"]');
            message.textContent="Preparing "+day.day_of_week+" ("+(i+1)+" of "+daily.length+") ...";
            const response=await api().request("/api/teaching-library/ai/draft",{
              method:"POST",body:{scheme_id:plan.scheme_id,week_number:plan.week_number,
                focus:"Day "+(i+1)+" of "+daily.length+", "+day.day_of_week+" "+
                  day.lesson_date+". Continue the weekly learning sequence using only the confirmed scheme."}
            });
            if(!section)continue;
            const draft=response?.result?.draft||{};
            const suggestions={
              phase1_starter:norm(draft.introduction),
              phase2_main:norm(draft.activities)+
                (norm(draft.assessment)?"\nAssessment: "+norm(draft.assessment):"")+
                (norm(draft.differentiation)?"\nInclusion: "+norm(draft.differentiation):""),
              phase3_plenary:norm(draft.reflection)
            };
            for(const [key,value] of Object.entries(suggestions)){
              const node=section.querySelector('[data-day-field="'+key+'"]');
              if(node&&norm(value))node.value=value;
            }
          }
          message.textContent="Daily phase suggestions prepared in this editor only. Verify each day and select Save changes before they are stored.";
        }else{
          const response=await api().request("/api/teaching-library/ai/draft",{
            method:"POST",body:{scheme_id:plan.scheme_id,week_number:plan.week_number}
          });
          const draft=response?.result?.draft||{};
          for(const key of ["prior_knowledge","introduction","activities","differentiation","assessment","resources","reflection"]){
            const node=byId("modalBody").querySelector('[data-plan-field="'+key+'"]');
            if(node&&typeof draft[key]==="string"&&draft[key].trim())node.value=draft[key].trim();
          }
          message.textContent="AI suggestions inserted into this editor only. Review and adapt the content before saving. "+
            (response?.result?.quota_used||"")+" of 20 daily requests used.";
        }
      }catch(e){message.textContent="AI drafting unavailable: "+friendly(e)+
        ". Previously prepared text remains editable; review it before saving.";}
      finally{aiButton.disabled=false;}
    };
    byId("teacherLibrarySavePlan").onclick=async()=>{
      const content={...plan.lesson_content};
      byId("modalBody").querySelectorAll("[data-plan-field]").forEach(node=>content[node.dataset.planField]=norm(node.value));
      if(arr(content.daily_sessions).length){
        content.daily_sessions=content.daily_sessions.map(day=>({...day}));
        byId("modalBody").querySelectorAll("[data-daily-session]").forEach(section=>{
          const index=Number(section.dataset.dailySession),day=content.daily_sessions[index];
          if(!day)return;
          section.querySelectorAll("[data-day-field]").forEach(node=>day[node.dataset.dayField]=norm(node.value));
        });
      }
      try{
        await action("plan_save",{
          scheme_id:plan.scheme_id,week_number:plan.week_number,lesson_date:plan.lesson_date,
          session_index:plan.session_index,period_start:plan.period_start,
          period_end:plan.period_end,template_id:plan.template_id,expected_version:plan.version,
          lesson_content:content
        });
        closeDialog();await render();info("Lesson plan updated.","success");
      }catch(e){const el=byId("teacherLibraryModalMessage");el.hidden=false;el.textContent=friendly(e);}
    };
  }
  async function submitPlan(id){
    if(!await window.EdusentiaConfirm("Submit this lesson draft to your Principal for review?"))return;
    try{await action("submit",{id});await render();info("Lesson plan submitted for approval.","success");}catch(e){fail(e);}
  }
  async function reviewPlan(id){
    const plan=selectedPlan(id);if(!plan)return;
    openDialog("Review submitted lesson",'<p>'+esc(plan.lesson_date)+' • '+esc(plan.lesson_content?.topic||"Lesson")+'</p>'+
      '<label class="field"><span>Review decision</span><select id="teacherLibraryDecision"><option value="approved">Approve</option><option value="changes_requested">Request changes</option></select></label>'+
      '<label class="field"><span>Reviewer comments</span><textarea id="teacherLibraryReviewNotes" rows="4" maxlength="1000"></textarea></label>'+
      '<p class="form-message" id="teacherLibraryModalMessage" hidden role="alert"></p>',
      '<button class="button ghost" id="teacherLibraryCancelReview">Cancel</button><button class="button primary" id="teacherLibrarySaveReview">Save decision</button>');
    byId("teacherLibraryCancelReview").onclick=closeDialog;
    byId("teacherLibrarySaveReview").onclick=async()=>{
      try{
        await action("review",{id,decision:byId("teacherLibraryDecision").value,note:byId("teacherLibraryReviewNotes").value});
        closeDialog();await render();info("Lesson review saved.","success");
      }catch(e){const el=byId("teacherLibraryModalMessage");el.hidden=false;el.textContent=friendly(e);}
    };
  }
  async function exportPlan(id){
    const plan=selectedPlan(id);if(!plan)return;
    try{
      info("Preparing professional A4 lesson-plan PDF ...");
      const scheme=arr(state.context.schemes).find(s=>s.id===plan.scheme_id);
      const assignment=arr(state.context.assignments).find(a=>a.class_id===plan.class_id&&a.subject_id===plan.subject_id)||{};
      const year=arr(state.context.academic_years).find(y=>y.id===plan.academic_year_id);
      const term=arr(state.context.terms).find(t=>t.id===plan.term_id);
      const basicPdf=window.EdusentiaTeachingPDF?.classLevel?.(assignment.class_name)==="basic";
      const template=basicPdf?plan.template_id:null;
      const templateBlob=template?await fetchAttachment("template",template):null;
      const content=completedDraftContent(plan,assignment);
      // An older week may contain several separately saved sessions. Export a
      // consolidated weekly document without modifying their approval records.
      const legacy=arr(state.context.plans).filter(p=>
        p.scheme_id===plan.scheme_id&&Number(p.week_number)===Number(plan.week_number))
        .sort((a,b)=>String(a.lesson_date).localeCompare(String(b.lesson_date))||
          Number(a.session_index)-Number(b.session_index));
      const daily=arr(content.daily_sessions).length?content.daily_sessions:
        legacy.length>1?legacy.map(p=>{
          const lesson=completedDraftContent(p,assignment);
          return {day_of_week:p.day_of_week,lesson_date:p.lesson_date,
            session_index:p.session_index,period_start:p.period_start,period_end:p.period_end,
            phase1_starter:lesson.phase1_starter||lesson.introduction,
            phase2_main:lesson.phase2_main||lesson.activities,
            phase3_plenary:lesson.phase3_plenary||lesson.reflection};
        }):[];
      const pdfPlan={...plan,
        lesson_date:daily.length?daily[0].lesson_date:plan.lesson_date,
        lesson_content:{...content,...(daily.length?{daily_sessions:daily}:{})}};
      const blob=await window.EdusentiaTeachingPDF.build({
        plan:pdfPlan,schoolName:window.EdusentiaShell?.state?.boot?.tenant?.name||window.EdusentiaShell?.state?.boot?.tenant?.school_name||"Edusentia School",
        teacherName:assignment.teacher_name||"",
        className:assignment.class_name||"",subjectName:assignment.subject_name||"",
        yearName:year?.name||"",termName:term?.name||"",templateBlob,fieldBoxes:arr(state.context.templates).find(t=>t.id===template)?.field_boxes
      });
      await downloadBlob("Lesson-"+safeName(assignment.class_name||"Class")+"-"+safeName(assignment.subject_name||"Subject")+"-W"+plan.week_number+"-"+plan.lesson_date+".pdf",blob);
      await action("export_log",{id}).catch(()=>{});
      info("Lesson-plan PDF prepared for download.","success");
    }catch(e){fail(e);}
  }
  window.EdusentiaTeachingLibrary=Object.freeze({textWeekParser,pageTextWithColumns,planFromWeek,scheduleWeek,weeklyDraft,selectedTeachingDays,suggestWeekDetails,planKeywords,planCompetencies,completedDraftContent});
  registerView({
    id:"teacher_library",label:"Teacher Library",icon:"▤",
    subtitle:"Schemes of learning, weekly lesson-plan generator and approvals",
    roles:["system_admin","principal","class_teacher","subject_teacher"],render
  });
})();
