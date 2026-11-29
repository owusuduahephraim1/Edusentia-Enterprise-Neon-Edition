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
    ["assessment","Assessment / Evaluation"],["reflection","Reflection / Follow-up"]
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
  const state={context:null,year:"",term:"",classId:"",subject:"",scheme:"",template:"",timetable:[],days:new Set(["Monday","Wednesday","Friday"]),count:3,selectedWeek:1,busy:false};
  const norm=v=>String(v??"").trim();
  const arr=v=>Array.isArray(v)?v:[];
  const roleReviewer=()=>["principal","system_admin"].includes(role());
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
    const response=await api().request("/api/teaching-library/context"),previous=state.context;
    state.context=response?.result||{};
    const years=arr(state.context.academic_years);
    if(!years.some(y=>y.id===state.year))state.year=(years.find(y=>y.is_active)||years[0]||{}).id||"";
    const terms=arr(state.context.terms).filter(t=>t.academic_year_id===state.year);
    if(!terms.some(t=>t.id===state.term))state.term=(terms.find(t=>t.is_active)||terms[0]||{}).id||"";
    const assignments=arr(state.context.assignments);
    if(!assignments.some(a=>a.class_id===state.classId&&a.subject_id===state.subject)){
      state.classId=assignments[0]?.class_id||"";
      state.subject=assignments[0]?.subject_id||"";
    }
    const schemes=selectedSchemes();
    if(!schemes.some(s=>s.id===state.scheme))state.scheme=schemes[0]?.id||"";
    const templates=arr(state.context.templates);
    if(!templates.some(t=>t.id===state.template))state.template=(templates.find(t=>t.is_default)||templates[0]||{}).id||"";
    if(!previous||previous!==state.context)await refreshTimetable();
  }
  function selectedSchemes(){return arr(state.context?.schemes).filter(s=>
    s.academic_year_id===state.year&&s.term_id===state.term&&s.class_id===state.classId&&s.subject_id===state.subject);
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
  function textWeekParser(pages){
    const weeks=new Map();
    let current=1;
    pages.forEach((page,pageIndex)=>{
      const text=norm(page);
      if(!text)return;
      const matches=[...text.matchAll(/\b(?:week|wk)\s*[:.\-]?\s*(\d{1,2})\b/gi)];
      if(!matches.length){
        const prev=weeks.get(current)||{week_number:current,source_page:pageIndex+1,curriculum:{}};
        prev.curriculum.raw=norm((prev.curriculum.raw||"")+" "+text).slice(0,8000);
        weeks.set(current,prev);return;
      }
      const before=text.slice(0,matches[0].index).trim();
      if(before&&weeks.has(current)){
        const prior=weeks.get(current);prior.curriculum.raw=norm((prior.curriculum.raw||"")+" "+before).slice(0,8000);
      }
      matches.forEach((match,i)=>{
        current=Math.max(1,Math.min(20,Number(match[1])));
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
        const next=Object.values(LABELS).map(x=>{const z=x.exec(raw.slice(m.index+m[0].length));return z?m.index+m[0].length+z.index:raw.length;})
          .filter(pos=>pos>m.index).sort((a,b)=>a-b)[0]||raw.length;
        week.curriculum[key]=raw.slice(m.index+m[0].length,next).trim().slice(0,1200);
      }
      if(!week.curriculum.topic)week.curriculum.topic=raw.split(/[.;\n]/)[0]?.trim().slice(0,140)||"";
      week.curriculum.source_page=week.source_page;
      return {...week,teacher_confirmed:false};
    });
  }
  function planFromWeek(week){
    const c=week?.curriculum||{},topic=norm(c.topic||"the selected curriculum topic");
    return {
      strand:norm(c.strand),sub_strand:norm(c.sub_strand),topic,
      objectives:norm(c.objectives||c.indicators),
      indicators:norm(c.indicators),
      prior_knowledge:"",
      resources:norm(c.resources),
      introduction:"Connect prior learning to "+topic+". Verify suitable prior knowledge with the learners.",
      activities:norm(c.activities||c.raw||"Review the uploaded scheme and develop appropriate classroom activities.").slice(0,3000),
      differentiation:"Adapt grouping, scaffolding and practice to the class's learning needs.",
      assessment:norm(c.assessment||"Check progress against the confirmed objectives or indicators from the scheme."),
      reflection:"To be completed by the teacher after delivery.",
      source_page:week.source_page
    };
  }
  function scheduleWeek(week,days,term,timetable,subject){
    const monday=mondayOf(term.start_date),lastDate=norm(term.end_date);
    const selected=DAYS.filter(d=>days.includes(d));const sessions=[];
    for(const day of selected){
      const date=dateISO(addDays(monday,(Number(week)-1)*7+DAYS.indexOf(day)));
      if(date<norm(term.start_date)||date>lastDate)continue;
      const hits=arr(timetable).filter(t=>t.day_of_week===day&&t.subject_id===subject);
      const slots=hits.length?hits:[{}];
      slots.forEach((slot,index)=>sessions.push({
        week_number:Number(week),lesson_date:date,day_of_week:day,
        session_index:index+1,period_start:slot.period_start||null,period_end:slot.period_end||null
      }));
    }
    return sessions;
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
    const type=file.type||(kind==="scheme"?"application/pdf":file.name.toLowerCase().endsWith(".png")?"image/png":"image/jpeg");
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
      '</section>';
  }
  function renderTeacherSections(){
    const schemes=selectedSchemes(),weeks=selectedWeeks(),term=currentTerm();
    const saved=selectedPlans();
    return '<section class="panel pad"><div class="panel-header"><div><h4>1. Upload scheme of learning</h4><p>One PDF per class, subject and term; 10 MB maximum.</p></div></div>'+
      '<label class="field"><span>Scheme PDF</span><input type="file" id="teacherLibraryPdf" accept="application/pdf,.pdf"></label>'+
      '<div class="button-row"><button class="button primary" id="teacherLibraryUpload">Upload and extract weeks</button></div>'+
      '<p class="help-text">Text-based PDFs are extracted automatically. Scanned or image-only PDFs require manual confirmation of weekly content; no invented curriculum is generated.</p>'+
      '<label class="field"><span>Saved schemes</span><select id="teacherLibraryScheme">'+opt(schemes,"id","filename",state.scheme,"Select uploaded scheme")+'</select></label>'+
      '<div class="button-row"><button class="button secondary small" id="teacherLibraryDownloadScheme"'+(!state.scheme?' disabled':'')+'>Download scheme</button></div></section>'+
      '<section class="panel pad"><div class="panel-header"><div><h4>2. Verify weekly curriculum</h4><p>Confirm extracted teaching topics before generating plans.</p></div>'+
      '<span class="status">'+weeks.filter(w=>w.teacher_confirmed).length+' / '+weeks.length+' confirmed</span></div>'+
      '<div class="grid two"><label class="field"><span>Scheme week</span><select id="teacherLibraryWeek">'+
      opt(weeks,"week_number","week_number",state.selectedWeek,"Choose week")+'</select></label>'+
      '<label class="field"><span>Add / select week number</span><input type="number" id="teacherLibraryNewWeek" min="1" max="'+Number(state.context.settings?.max_generation_weeks||14)+'" value="'+state.selectedWeek+'"></label></div>'+
      '<div id="teacherLibraryWeekEditor"></div><div class="button-row"><button class="button primary" id="teacherLibrarySaveWeek"'+(!state.scheme?' disabled':'')+'>Save and confirm this week</button></div></section>'+
      '<section class="panel pad"><div class="panel-header"><div><h4>3. Generate term lesson plans</h4><p>Individual sessions per scheduled teaching day and per class/subject.</p></div></div>'+
      '<div class="grid four"><label class="field"><span>First week</span><input id="teacherLibraryFrom" type="number" min="1" max="20" value="1"></label>'+
      '<label class="field"><span>Final week</span><input id="teacherLibraryTo" type="number" min="1" max="20" value="'+Math.max(1,Math.min(weeks.length||1,14))+'"></label>'+
      '<label class="field"><span>Teaching days per week</span><select id="teacherLibraryDayCount">'+
      [1,2,3,4,5].map(n=>'<option value="'+n+'"'+(state.count===n?' selected':'')+'>'+n+' day'+(n===1?'':'s')+'</option>').join("")+'</select></label>'+
      '<label class="field"><span>PDF lesson layout</span><select id="teacherLibraryTemplate">'+
      '<option value="">Edusentia built-in A4</option>'+arr(state.context.templates).map(t=>'<option value="'+esc(t.id)+'"'+(t.id===state.template?' selected':'')+'>'+esc(t.title)+'</option>').join("")+'</select></label></div>'+
      '<div class="teacher-library-day-grid" id="teacherLibraryDayGrid">'+daysHtml()+'</div>'+
      '<p class="help-text">'+(state.timetable.length?'Teaching days were preselected from your class timetable; use the checkboxes to adjust them.':'No matching timetable periods were found. Select the teaching weekdays manually.')+
      ' Dates outside '+esc(term.name||"the term")+' are skipped. Week 1 begins with the Monday of the term’s first calendar week.</p>'+
      '<div class="button-row"><button class="button primary" id="teacherLibraryGenerate"'+(!state.scheme?' disabled':'')+'>Generate lesson drafts</button></div></section>'+
      '<section class="panel pad"><h4>4. Lesson-plan template library</h4><p class="help-text">Upload an A4 JPG/PNG design (5 MB maximum). It is used as the page background beneath legible lesson sections. The original layout file remains available in R2.</p>'+
      '<div class="grid two"><label class="field"><span>Template title</span><input id="teacherLibraryTemplateTitle" maxlength="120" placeholder="School official lesson-plan layout"></label>'+
      '<label class="field"><span>PNG or JPG image</span><input id="teacherLibraryTemplateImage" type="file" accept="image/png,image/jpeg,.png,.jpg,.jpeg"></label></div>'+
      '<div class="button-row"><button class="button secondary" id="teacherLibraryTemplateUpload">Upload image template</button></div></section>'+
      '<section class="panel pad"><h4>5. My saved lesson plans</h4>'+plansHtml(saved)+'</section>';
  }
  function plansHtml(rows){
    if(!rows.length)return empty("No lesson plans in this academic context.");
    const labels=new Map(arr(state.context.assignments).map(a=>[a.class_id+"|"+a.subject_id,a.class_name+" • "+a.subject_name]));
    return '<div class="table-wrap"><table><thead><tr><th>Date / Week</th><th>Class and subject</th><th>Topic</th><th>Status</th><th>Actions</th></tr></thead><tbody>'+
      rows.map(p=>'<tr><td>'+esc(p.lesson_date)+'<small>Week '+Number(p.week_number)+', Session '+Number(p.session_index)+'</small></td>'+
      '<td>'+esc(labels.get(p.class_id+"|"+p.subject_id)||p.class_id+" • "+p.subject_id)+'</td>'+
      '<td>'+esc(p.lesson_content?.topic||"Lesson")+'</td><td><span class="status">'+esc(p.status)+'</span></td>'+
      '<td><div class="button-row"><button type="button" class="button secondary small" data-lesson-edit="'+esc(p.id)+'">View / Edit</button>'+
      '<button type="button" class="button secondary small" data-lesson-pdf="'+esc(p.id)+'">PDF</button>'+
      (!roleReviewer()&&["draft","changes_requested"].includes(p.status)?'<button type="button" class="button primary small" data-lesson-submit="'+esc(p.id)+'">Submit</button>':'')+
      (roleReviewer()&&p.status==="submitted"?'<button type="button" class="button primary small" data-lesson-review="'+esc(p.id)+'">Review</button>':'')+
      '</div></td></tr>').join("")+'</tbody></table></div>';
  }
  function renderReviewerSections(){
    const pending=arr(state.context.plans).filter(p=>p.status==="submitted");
    return '<section class="panel pad"><h4>Teacher Library controls</h4><div class="button-row">'+
      '<label class="teacher-library-check"><input id="teacherLibraryEnabled" type="checkbox"'+(state.context.settings?.enabled?' checked':'')+
      '> Allow teachers to use their planning libraries</label><button class="button secondary" id="teacherLibrarySettingsSave">Save setting</button></div></section>'+
      '<section class="panel pad"><h4>Submitted lessons awaiting review</h4>'+plansHtml(pending)+'</section>'+
      '<section class="panel pad"><h4>All lesson plans and records</h4>'+plansHtml(arr(state.context.plans))+'</section>';
  }
  function weekEditor(){
    const el=byId("teacherLibraryWeekEditor");if(!el)return;
    const number=Number(byId("teacherLibraryNewWeek")?.value||state.selectedWeek);
    const week=selectedWeeks().find(w=>Number(w.week_number)===number),c=week?.curriculum||{};
    el.innerHTML='<div class="teacher-library-week-fields">'+
      ['strand','sub_strand','topic','objectives','indicators','resources','activities','assessment'].map(key=>
        '<label class="field"><span>'+esc(KEYS.find(x=>x[0]===key)?.[1]||key)+'</span><textarea data-week-field="'+key+'" rows="3">'+esc(c[key]||"")+'</textarea></label>').join("")+
      '<label class="field"><span>Additional source text</span><textarea data-week-field="raw" rows="5">'+esc(c.raw||"")+'</textarea></label>'+
      '<label class="teacher-library-check"><input id="teacherLibraryWeekConfirmed" type="checkbox"'+(week?.teacher_confirmed?' checked':'')+'> I verified this week against the uploaded scheme</label>'+
      '<p class="help-text">Source page: '+esc(week?.source_page||"not provided")+'. Week content cannot generate plans until verified.</p></div>';
  }
  function attachTableEvents(){
    byId("content").querySelectorAll("[data-lesson-edit]").forEach(b=>b.onclick=()=>editPlan(b.dataset.lessonEdit));
    byId("content").querySelectorAll("[data-lesson-pdf]").forEach(b=>b.onclick=()=>exportPlan(b.dataset.lessonPdf));
    byId("content").querySelectorAll("[data-lesson-submit]").forEach(b=>b.onclick=()=>submitPlan(b.dataset.lessonSubmit));
    byId("content").querySelectorAll("[data-lesson-review]").forEach(b=>b.onclick=()=>reviewPlan(b.dataset.lessonReview));
  }
  async function render(){
    byId("content").innerHTML='<div class="page-head"><h3>Teacher Library</h3></div>'+loading("Loading curriculum and planning records");
    try{
      await reload();
      byId("content").innerHTML=renderSelectors()+(roleReviewer()?renderReviewerSections():renderTeacherSections());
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
        byId("teacherLibrarySettingsSave").onclick=async()=>{
          try{await action("configure",{enabled:byId("teacherLibraryEnabled").checked});await render();info("Teacher Library setting saved.","success");}
          catch(e){fail(e);}
        };return;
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
        state.days=new Set(DAYS.slice(0,state.count));byId("teacherLibraryDayGrid").innerHTML=daysHtml();wireDayChecks();
      };
      wireDayChecks();
      byId("teacherLibraryTemplate").onchange=e=>state.template=e.currentTarget.value;
      byId("teacherLibraryUpload").onclick=uploadScheme;
      byId("teacherLibraryTemplateUpload").onclick=uploadTemplate;
      byId("teacherLibrarySaveWeek").onclick=saveWeek;
      byId("teacherLibraryGenerate").onclick=generatePlans;
      byId("teacherLibraryDownloadScheme").onclick=async()=>{
        if(!state.scheme)return;
        try{const data=await fetchAttachment("scheme",state.scheme),scheme=selectedSchemes().find(s=>s.id===state.scheme);await downloadBlob((safeName(scheme?.filename||"scheme").replace(/\.pdf$/i,""))+".pdf",data);}
        catch(e){fail(e);}
      };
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
    // Version-pinned browser worker; curriculum PDF bytes remain in the browser.
    pdfjs.GlobalWorkerOptions.workerSrc="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
    const loadingTask=pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),useSystemFonts:true});
    const doc=await loadingTask.promise,pages=[];
    if(doc.numPages>500)throw new Error("Scheme PDF exceeds the maximum of 500 pages");
    for(let i=1;i<=doc.numPages;i++){
      const page=await doc.getPage(i),content=await page.getTextContent();
      let previousY=null,text="";
      for(const item of content.items||[]){
        const y=Number(item.transform?.[5]||0);
        if(previousY!==null&&Math.abs(previousY-y)>8)text+="\n";
        else if(text&&!text.endsWith("\n"))text+=" ";
        text+=String(item.str||"");
        previousY=y;
      }
      pages.push(text);
    }
    await doc.destroy();
    return textWeekParser(pages);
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
      let parsed=[];
      try{parsed=await extractWeeks(file);}
      catch(e){info("PDF saved. Automatic extraction was unavailable: "+String(e.message||e)+". Enter and confirm each week manually.","warning");}
      if(parsed.length){
        const max=Number(state.context.settings?.max_generation_weeks||14);
        parsed=parsed.filter(w=>w.week_number>=1&&w.week_number<=max);
        if(parsed.length)await action("weeks_save",{scheme_id:state.scheme,weeks:parsed});
        info("Scheme uploaded and "+parsed.length+" weeks extracted. Verify each week before generating.","success");
      }else if(byId("teacherLibraryAlert")?.dataset.kind!=="warning")
        info("Scheme uploaded. No machine-readable weekly text was found; enter curriculum weeks manually.","warning");
      await render();
      info(parsed.length?"PDF uploaded; review and confirm the extracted weeks.":"PDF uploaded; create and confirm weekly content manually.","success");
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
      await rawUpload("template",file,{title});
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
      state.selectedWeek=number;await render();
      info(verified?"Week "+number+" verified and saved.":"Week "+number+" saved as unconfirmed.","success");
    }catch(e){fail(e);}
  }
  async function generatePlans(){
    if(!state.scheme)return info("Upload and choose a scheme first.","error");
    const from=Number(byId("teacherLibraryFrom")?.value),to=Number(byId("teacherLibraryTo")?.value);
    if(!Number.isInteger(from)||!Number.isInteger(to)||from<1||to<from||to>20)
      return info("Provide a valid week range.","error");
    if(!state.days.size||state.days.size!==Number(byId("teacherLibraryDayCount")?.value))
      return info("The checked teaching weekdays must equal the selected number of teaching days.","error");
    const weeks=selectedWeeks(),missing=[];
    const all=[];
    const term=currentTerm();
    for(let i=from;i<=to;i++){
      const week=weeks.find(w=>w.week_number===i);
      if(!week?.teacher_confirmed){missing.push(i);continue;}
      for(const slot of scheduleWeek(i,[...state.days],term,state.timetable,state.subject)){
        all.push({
          scheme_id:state.scheme,...slot,
          lesson_content:planFromWeek(week),template_id:state.template||null
        });
      }
    }
    if(missing.length)return info("Confirm the uploaded curriculum for week(s): "+missing.join(", ")+".","error");
    if(!all.length)return info("There are no scheduled teaching days within the selected term.","error");
    const button=byId("teacherLibraryGenerate");button.disabled=true;
    try{
      for(let start=0;start<all.length;start+=70)await action("plans_batch",{plans:all.slice(start,start+70)});
      await render();info(all.length+" curriculum-linked lesson session draft(s) saved. Edit each draft before submission.","success");
    }catch(e){fail(e);}
    finally{button.disabled=false;}
  }
  function selectedPlan(id){return arr(state.context?.plans).find(p=>p.id===id);}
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
    const body='<p class="help-text">'+esc(plan.lesson_date)+" • Week "+Number(plan.week_number)+" • "+esc(plan.status)+
      (plan.review_notes?'<br>Reviewer comments: '+esc(plan.review_notes):"")+'</p>'+
      '<div class="teacher-library-lesson-fields">'+KEYS.map(([key])=>field(key,plan.lesson_content?.[key]||"")).join("")+'</div>'+
      '<p class="form-message" id="teacherLibraryModalMessage" role="alert" hidden></p>';
    openDialog("Lesson plan",""+body,editable?
      '<button id="teacherLibraryCancelEdit" class="button ghost">Cancel</button><button id="teacherLibrarySavePlan" class="button primary">Save changes</button>':
      '<button id="teacherLibraryCancelEdit" class="button ghost">Close</button>');
    byId("teacherLibraryCancelEdit").onclick=closeDialog;
    if(!editable){byId("modalBody").querySelectorAll("textarea").forEach(n=>n.disabled=true);return;}
    byId("teacherLibrarySavePlan").onclick=async()=>{
      const content={...plan.lesson_content};
      byId("modalBody").querySelectorAll("[data-plan-field]").forEach(node=>content[node.dataset.planField]=norm(node.value));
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
      const template=plan.template_id||state.template;
      const templateBlob=template?await fetchAttachment("template",template):null;
      const blob=await window.EdusentiaTeachingPDF.build({
        plan,schoolName:window.EdusentiaShell?.state?.boot?.tenant?.name||window.EdusentiaShell?.state?.boot?.tenant?.school_name||"Edusentia School",
        teacherName:assignment.teacher_name||"",
        className:assignment.class_name||"",subjectName:assignment.subject_name||"",
        yearName:year?.name||"",termName:term?.name||"",templateBlob
      });
      await downloadBlob("Lesson-"+safeName(assignment.class_name||"Class")+"-"+safeName(assignment.subject_name||"Subject")+"-W"+plan.week_number+"-"+plan.lesson_date+".pdf",blob);
      await action("export_log",{id}).catch(()=>{});
      info("Lesson-plan PDF prepared for download.","success");
    }catch(e){fail(e);}
  }
  window.EdusentiaTeachingLibrary=Object.freeze({textWeekParser,planFromWeek,scheduleWeek});
  registerView({
    id:"teacher_library",label:"Teacher Library",icon:"▤",
    subtitle:"Schemes of learning, weekly lesson-plan generator and approvals",
    roles:["system_admin","principal","class_teacher","subject_teacher"],render
  });
})();
