import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import fs from "node:fs";

const read=file=>fs.readFileSync(new URL("../"+file,import.meta.url),"utf8");
const records={
  settings:{enabled:true,max_generation_weeks:14},
  actor_id:"test-teacher",
  academic_years:[],terms:[],assignments:[],
  schemes:[],weeks:[],plans:[],templates:[],resources:[],events:[]
};
function makeView(role,enabled,options={}){
  const nodes=new Map();let view,certifiedCalls=0;
  const writeRequests=[];
  function byId(id){
    if(!nodes.has(id)){
      const node={
        value:"",innerHTML:"",textContent:"",dataset:{},hidden:false,checked:false,
        disabled:false,addEventListener:()=>{},querySelectorAll:()=>[]
      };
      nodes.set(id,node);
      if(id==="teacherLibraryWeekEditor"&&options.simulateEditorInputs){
        const fields=new Map();
        let html="";
        Object.defineProperty(node,"innerHTML",{
          get:()=>html,
          set(value){
            html=value;
            fields.clear();
            const pattern=/<textarea data-week-field="([^"]+)" rows="\d+">([\s\S]*?)<\/textarea>/g;
            for(const match of value.matchAll(pattern)){
              fields.set(match[1],{dataset:{weekField:match[1]},value:match[2]});
            }
            byId("teacherLibraryWeekConfirmed").checked=
              /id="teacherLibraryWeekConfirmed" type="checkbox" checked/.test(value);
          }
        });
        node.querySelectorAll=selector=>selector==="[data-week-field]"?
          Array.from(fields.values()):[];
        node.querySelector=selector=>fields.get(
          selector.match(/^\[data-week-field="([^"]+)"\]$/)?.[1]);
      }
    }
    return nodes.get(id);
  }
  const context={...records,...options.context,settings:{...records.settings,...options.context?.settings,enabled}};
  const P={
    registerView:entry=>{view=entry;},
    byId,role:()=>role,
    api:()=>({request:async(path,options={})=>{
      if(options.method==="POST")writeRequests.push({path,...options});
      if(path.startsWith("/api/teaching-library/delete/"))
        return {ok:true,result:{deleted:true}};
      return {ok:true,result:context};
    }}),
    esc:v=>String(v??"").replace(/&/g,"&amp;").replace(/</g,"&lt;"),
    loading:()=>'<p>Loading</p>',
    empty:label=>'<p>'+label+'</p>',
    pageError:err=>'<p>'+String(err)+'</p>',
    friendly:err=>String(err),
    downloadBlob:async()=>{},
    safeName:v=>String(v||"unnamed"),
    certified:async(_op,params)=>{
      certifiedCalls++;
      return {entries:options.timetables?.[params.target_class_id]||[]};
    }
  };
  const window={EdusentiaParity:P,EdusentiaConfirm:options.confirm|| (async()=>true)};
  vm.runInNewContext(read("frontend/teacher-planning-library.js"),{window,console,Date,Map,Set,
    URLSearchParams,Error,Number,String,Object,Array,Promise});
  return {view,nodes,byId,context,writeRequests,certifiedCalls:()=>certifiedCalls};
}

test("Disabled teacher sees only school-leadership approval notice, not active upload controls",async()=>{
  const app=makeView("class_teacher",false);
  await app.view.render();
  const html=app.byId("content").innerHTML;
  assert.match(html,/awaiting school approval/i);
  assert.match(html,/Principal or System Administrator/);
  assert.doesNotMatch(html,/id="teacherLibraryUpload"/);
  assert.doesNotMatch(html,/id="teacherLibraryGenerate"/);
  assert.doesNotMatch(html,/id="teacherResourceUpload"/);
});

test("Teacher Library fails closed if school leadership has not set an explicit opt-in",async()=>{
  for(const enabled of [undefined,null,false]){
    const app=makeView("subject_teacher",enabled);
    await app.view.render();
    const html=app.byId("content").innerHTML;
    assert.match(html,/awaiting school approval/i);
    assert.doesNotMatch(html,/id="teacherLibraryGenerate"/);
    assert.doesNotMatch(html,/id="teacherResourceUpload"/);
  }
});

test("Enabled teacher sees the actual scheme, weekly, resource and report workspace",async()=>{
  const app=makeView("class_teacher",true);
  await app.view.render();
  const html=app.byId("content").innerHTML;
  for(const section of ["Overview","Schemes of Learning","Lesson Plan Generator","Weekly Plans",
    "Teaching Resources","Reports &amp; Activity"])assert.ok(html.includes(section),section);
  for(const element of ["teacherLibraryUpload","teacherLibrarySaveWeek","teacherLibraryGenerate",
    "teacherLibraryTemplateUpload","teacherResourceUpload","teacherLibraryExportCSV"])
    assert.ok(html.includes('id="'+element+'"'),element);
  assert.doesNotMatch(html,/id="teacherLibrarySettingsSave"/);
  assert.doesNotMatch(html,/id="teacherLibrarySaveAI"/);
});

test("Teachers see permanent-delete controls only for owned files; principals may remove school layouts",async()=>{
  const files={
    resources:[
      {id:"owner-res",owner_profile_id:"test-teacher",title:"My resource",category:"worksheet"},
      {id:"shared-res",owner_profile_id:"another-teacher",title:"Another resource",category:"worksheet",is_shared:true},
      {id:"archived-res",owner_profile_id:"test-teacher",title:"Previously archived",category:"worksheet",archived_at:"2026-11-29T00:00:00Z"}
    ],
    templates:[
      {id:"personal-layout",owner_profile_id:"test-teacher",title:"Personal template"},
      {id:"school-layout",owner_profile_id:null,title:"School template"}
    ]
  };
  const teacher=makeView("class_teacher",true,{context:files});
  await teacher.view.render();
  const html=teacher.byId("content").innerHTML;
  assert.match(html,/data-resource-delete="owner-res"/);
  assert.doesNotMatch(html,/data-resource-delete="shared-res"/);
  assert.match(html,/data-template-delete="personal-layout"/);
  assert.doesNotMatch(html,/data-template-delete="school-layout"/);
  assert.match(html,/data-template-removal-request="school-layout"/);
  assert.match(html,/id="teacherLibraryShowArchived"/);
  const principal=makeView("principal",true,{context:files});
  await principal.view.render();
  const principalHtml=principal.byId("content").innerHTML;
  assert.match(principalHtml,/data-template-delete="school-layout"/);
  assert.doesNotMatch(principalHtml,/data-template-removal-request="school-layout"/);
  assert.match(principalHtml,/data-resource-delete="shared-res"/);
  const requested=makeView("class_teacher",true,{context:{...files,
    template_removal_requests:[{template_id:"school-layout",requester_profile_id:"test-teacher"}]}});
  await requested.view.render();
  assert.match(requested.byId("content").innerHTML,/data-template-removal-cancel="school-layout"/);
  const reviewer=makeView("principal",true,{context:{...files,
    template_removal_requests:[{template_id:"school-layout",requester_profile_id:"test-teacher"}]}});
  await reviewer.view.render();
  assert.match(reviewer.byId("content").innerHTML,/1 teacher has requested removal/);
});
test("School template removal requests require teacher confirmation and never invoke permanent deletion",async()=>{
  let approved=false;
  const template={id:"school-template",owner_profile_id:null,title:"LESSON PLAN.jpeg"};
  const app=makeView("class_teacher",true,{confirm:async()=>approved,
    context:{templates:[template]}});
  const button={dataset:{templateRemovalRequest:"school-template"},disabled:false};
  app.byId("content").querySelectorAll=selector=>
    selector==="[data-template-removal-request]"?[button]:[];
  await app.view.render();
  await button.onclick();
  assert.equal(app.writeRequests.length,0,"Declined requests must not change the database");
  approved=true;
  await button.onclick();
  assert.equal(app.writeRequests.length,1);
  assert.equal(app.writeRequests[0].path,"/api/teaching-library/template-removal/request");
  assert.equal(app.writeRequests[0].body.id,"school-template");
  assert.ok(!app.writeRequests.some(r=>r.path.includes("/delete/")),
    "School template removal requests must not delete files");
});
test("Permanent deletion requires explicit affirmative confirmation and sends only the item id",async()=>{
  let approved=false;
  const app=makeView("class_teacher",true,{
    confirm:async()=>approved,context:{resources:[
      {id:"owned-test",owner_profile_id:"test-teacher",title:"Computer Parts",
        category:"worksheet",is_shared:true}
    ]}
  });
  const button={dataset:{resourceDelete:"owned-test"},disabled:false};
  app.byId("content").querySelectorAll=selector=>
    selector==="[data-resource-delete]"?[button]:[];
  await app.view.render();
  await button.onclick();
  assert.equal(app.writeRequests.length,0,"Cancellation must not call the delete endpoint");
  approved=true;
  await button.onclick();
  assert.equal(app.writeRequests.length,1);
  assert.equal(app.writeRequests[0].path,"/api/teaching-library/delete/resource");
  assert.equal(app.writeRequests[0].body.id,"owned-test");
  assert.equal(Object.keys(app.writeRequests[0].body).length,1);
  assert.equal(button.disabled,false);
});
test("Forged deletion click is denied locally for a shared item owned by another teacher",async()=>{
  const app=makeView("class_teacher",true,{confirm:async()=>true,
    context:{resources:[{id:"unowned",owner_profile_id:"other-user",
      title:"Other user's shared file",category:"worksheet",is_shared:true}]}
  });
  const button={dataset:{resourceDelete:"unowned"},disabled:false};
  app.byId("content").querySelectorAll=selector=>
    selector==="[data-resource-delete]"?[button]:[];
  await app.view.render();
  await button.onclick();
  assert.equal(app.writeRequests.length,0);
  assert.match(app.byId("teacherLibraryAlert").textContent,/Only the uploader/);
});

test("Principal report accounts for returned plans as well as approved plans and audits",async()=>{
  const statuses=["draft","submitted","changes_requested","approved","archived"];
  const plans=statuses.map((status,i)=>({
    id:"plan-"+i,academic_year_id:"year",term_id:"term",class_id:"basic3",
    subject_id:"computing",lesson_date:"2026-09-11",session_index:i+1,
    lesson_content:{topic:"Computer parts"},status
  }));
  const app=makeView("principal",true,{context:{
    academic_years:[{id:"year",name:"2026/2027",is_active:true}],
    terms:[{id:"term",name:"Term 1",academic_year_id:"year",is_active:true}],
    assignments:[{class_id:"basic3",class_name:"Basic 3",
      subject_id:"computing",subject_name:"Computing (ICT)"}],
    plans,events:[{id:"event-1",lesson_plan_id:"plan-3",event_type:"approved",
      note:"Approved for teaching",created_at:"2026-11-30T11:23:55Z"}]
  }});
  await app.view.render();
  const html=app.byId("content").innerHTML;
  assert.match(html,/Returned for changes/);
  assert.match(html,/Teacher revision required/);
  assert.ok(html.includes("<th>Returned for changes</th>"));
  assert.match(html,/Approved for teaching/);
  assert.match(html,/Computer parts/);
  assert.ok(html.includes("Basic 3"));
  // All five documented statuses must participate in the report, not four.
  const src=read("frontend/teacher-planning-library.js");
  assert.match(src,/\["draft","submitted","changes_requested","approved","archived"\]\.map\(s=>/);
});

test("Class filter keeps the chosen assigned class and updates its subject filter",async()=>{
  const app=makeView("class_teacher",true,{context:{
    academic_years:[{id:"yr-1",name:"2026/2027",is_active:true}],
    terms:[{id:"term-1",name:"Term 1",academic_year_id:"yr-1",is_active:true}],
    assignments:[
      {class_id:"basic3",class_name:"Basic 3",subject_id:"mathematics",subject_name:"Mathematics"},
      {class_id:"basic4",class_name:"Basic 4",subject_id:"science",subject_name:"Science"},
      {class_id:"basic4",class_name:"Basic 4",subject_id:"computing",subject_name:"Computing"}
    ]
  },timetables:{
    basic3:[{day_of_week:"Monday",subject_id:"mathematics"}],
    basic4:[{day_of_week:"Wednesday",subject_id:"science"},{day_of_week:"Friday",subject_id:"computing"}]
  }});
  await app.view.render();
  assert.equal(app.certifiedCalls(),1);
  const select=app.byId("teacherLibraryClass");
  select.value="basic4";
  await select.onchange();
  const updated=app.byId("content").innerHTML;
  assert.match(updated,/<option value="basic4" selected>Basic 4<\/option>/);
  assert.match(updated,/<option value="science" selected>Science<\/option>/);
  assert.doesNotMatch(updated,/value="mathematics"[^>]*>Mathematics<\/option>/);
  assert.equal(app.certifiedCalls(),2);

  await app.view.render();
  assert.equal(app.certifiedCalls(),2,"unrelated rerender must not replace chosen teaching days");
  const subject=app.byId("teacherLibrarySubject");
  subject.value="computing";
  await subject.onchange();
  assert.match(app.byId("content").innerHTML,/<option value="basic4" selected>Basic 4<\/option>/);
  assert.match(app.byId("content").innerHTML,/<option value="computing" selected>Computing<\/option>/);
  assert.equal(app.certifiedCalls(),3,"subject change must load its own assigned timetable");
});

test("Changing teaching-day count preserves teacher choices and respects timetable days",()=>{
  const ui=read("frontend/teacher-planning-library.js");
  const view=makeView("class_teacher",true);
  const vmWindow={EdusentiaParity:{registerView:()=>{}}};
  vm.runInNewContext(ui,{window:vmWindow,console,Date,Map,Set,URLSearchParams,Error,Number,String,Object,Array,Promise});
  const pick=vmWindow.EdusentiaTeachingLibrary.selectedTeachingDays;
  const schedule=[
    {day_of_week:"Wednesday",subject_id:"science"},
    {day_of_week:"Friday",subject_id:"science"}
  ];
  assert.deepEqual(Array.from(pick(2,new Set(["Wednesday","Friday"]),schedule)),["Wednesday","Friday"]);
  assert.deepEqual(Array.from(pick(3,new Set(["Wednesday","Friday"]),schedule)),["Wednesday","Friday","Monday"]);
  assert.deepEqual(Array.from(pick(1,new Set(["Monday","Friday"]),schedule)),["Monday"]);
  assert.equal(view.certifiedCalls(),0);
});

test("Lesson generator defaults to the uploaded scheme's actual first and last numbered weeks",async()=>{
  const app=makeView("class_teacher",true,{context:{
    academic_years:[{id:"2026",name:"2026/2027",is_active:true}],
    terms:[{id:"term1",name:"Term 1",academic_year_id:"2026",is_active:true}],
    assignments:[{class_id:"basic4",class_name:"Basic 4",subject_id:"science",subject_name:"Science"}],
    schemes:[{id:"scheme4",academic_year_id:"2026",term_id:"term1",class_id:"basic4",subject_id:"science",filename:"class4-science.pdf"}],
    weeks:[
      {scheme_id:"scheme4",week_number:4,teacher_confirmed:true,curriculum:{topic:"Plants"}},
      {scheme_id:"scheme4",week_number:6,teacher_confirmed:true,curriculum:{topic:"Animals"}}
    ]
  }});
  await app.view.render();
  const html=app.byId("content").innerHTML;
  assert.match(html,/id="teacherLibraryFrom"[^>]*value="4"/);
  assert.match(html,/id="teacherLibraryTo"[^>]*value="6"/);
  assert.match(html,/id="teacherLibraryNewWeek"[^>]*value="4"/);
});

test("Basic 3 Computing opens with four editable suggested fields without auto-saving or auto-verifying",async()=>{
  const app=makeView("class_teacher",true,{simulateEditorInputs:true,context:{
    academic_years:[{id:"2026",name:"2026/2027",is_active:true}],
    terms:[{id:"term1",name:"Term 1",academic_year_id:"2026",is_active:true}],
    assignments:[{class_id:"basic3",class_name:"Basic 3",subject_id:"computing",subject_name:"Computing (ICT)"}],
    schemes:[{id:"scheme",academic_year_id:"2026",term_id:"term1",class_id:"basic3",subject_id:"computing",filename:"computing.pdf"}],
    weeks:[{scheme_id:"scheme",week_number:1,teacher_confirmed:false,source_page:1,curriculum:{
      strand:"Introduction to computing",
      sub_strand:"Generation of computers and parts of a computer and other gadgets",
      topic:"Generation of computers and parts of a computer and other gadgets",
      indicators:"B3.5.2.1.1",raw:"The original PDF scheme text"
    }}]
  }});
  await app.view.render();
  const editor=app.byId("teacherLibraryWeekEditor");
  const value=field=>editor.querySelector('[data-week-field="'+field+'"]').value;
  assert.match(value("objectives"),/identify at least four major computer parts/);
  assert.match(value("resources"),/monitor, keyboard, mouse/);
  assert.match(value("activities"),/match pictures of devices/);
  assert.match(value("assessment"),/labelling exercise/);
  assert.equal(value("raw"),"The original PDF scheme text");
  assert.equal(value("indicators"),"B3.5.2.1.1");
  assert.equal(app.byId("teacherLibraryWeekConfirmed").checked,false);
  assert.equal(app.writeRequests.length,0);
  assert.match(editor.innerHTML,/prepared locally from the scheme topic/);
});

test("Teacher edits survive switching weeks and filling blanks does not replace edited text",async()=>{
  const app=makeView("class_teacher",true,{simulateEditorInputs:true,context:{
    academic_years:[{id:"2026",name:"2026/2027",is_active:true}],
    terms:[{id:"term1",name:"Term 1",academic_year_id:"2026",is_active:true}],
    assignments:[{class_id:"basic3",class_name:"Basic 3",subject_id:"computing",subject_name:"Computing (ICT)"}],
    schemes:[{id:"scheme",academic_year_id:"2026",term_id:"term1",class_id:"basic3",subject_id:"computing",filename:"computing.pdf"}],
    weeks:[
      {scheme_id:"scheme",week_number:1,teacher_confirmed:false,curriculum:{topic:"Computer parts and gadgets",indicators:"B3.5.2.1.1"}},
      {scheme_id:"scheme",week_number:2,teacher_confirmed:false,curriculum:{topic:"Introduction to MS-Windows Interface"}}
    ]
  }});
  await app.view.render();
  const editor=app.byId("teacherLibraryWeekEditor");
  const node=key=>editor.querySelector('[data-week-field="'+key+'"]');
  const originalTopic=node("topic").value;
  node("objectives").value="Teacher-customized lesson objective";
  node("objectives").oninput();
  app.byId("teacherLibraryWeek").value="2";
  app.byId("teacherLibraryWeek").onchange();
  assert.match(node("resources").value,/Windows interface|Windows desktop|Windows/);
  app.byId("teacherLibraryWeek").value="1";
  app.byId("teacherLibraryWeek").onchange();
  assert.equal(node("objectives").value,"Teacher-customized lesson objective");
  node("resources").value="";
  node("resources").oninput();
  await app.byId("teacherLibraryFillSuggestions").onclick();
  assert.equal(node("objectives").value,"Teacher-customized lesson objective");
  assert.ok(node("resources").value.length>30);
  assert.equal(node("topic").value,originalTopic);
  assert.equal(app.writeRequests.length,0);
});
test("Alternative suggestion generation asks before replacing teacher changes and clears verification",async()=>{
  let approve=false;
  const app=makeView("class_teacher",true,{simulateEditorInputs:true,
    confirm:async()=>approve,context:{
      academic_years:[{id:"2026",name:"2026/2027",is_active:true}],
      terms:[{id:"term1",name:"Term 1",academic_year_id:"2026",is_active:true}],
      assignments:[{class_id:"basic3",class_name:"Basic 3",subject_id:"computing",subject_name:"Computing (ICT)"}],
      schemes:[{id:"scheme",academic_year_id:"2026",term_id:"term1",class_id:"basic3",subject_id:"computing"}],
      weeks:[{scheme_id:"scheme",week_number:1,teacher_confirmed:true,curriculum:{
        strand:"Introduction to computing",topic:"Computer parts and gadgets",
        indicators:"B3.5.2.1.1",objectives:"Saved teacher objective"
      }}]
    }});
  await app.view.render();
  const editor=app.byId("teacherLibraryWeekEditor");
  const node=key=>editor.querySelector('[data-week-field="'+key+'"]');
  assert.equal(node("objectives").value,"Saved teacher objective");
  assert.equal(node("resources").value,"","Confirmed empty fields must not auto-fill");
  assert.equal(app.byId("teacherLibraryWeekConfirmed").checked,true);
  await app.byId("teacherLibraryRegenerateSuggestions").onclick();
  assert.equal(node("objectives").value,"Saved teacher objective","Declining confirmation protects edits");
  approve=true;
  await app.byId("teacherLibraryRegenerateSuggestions").onclick();
  assert.notEqual(node("objectives").value,"Saved teacher objective");
  assert.equal(node("strand").value,"Introduction to computing");
  assert.equal(node("indicators").value,"B3.5.2.1.1");
  assert.equal(app.byId("teacherLibraryWeekConfirmed").checked,false);
  assert.equal(app.writeRequests.length,0,"Suggestions are not persisted until Save is clicked");
});
test("School leadership sees review and secure opt-in controls without teacher-only scheme-upload actions",async()=>{
  const app=makeView("principal",false);
  await app.view.render();
  const html=app.byId("content").innerHTML;
  assert.match(html,/Submitted lessons awaiting review/);
  assert.match(html,/Submission &amp; Review|Submission & Review/);
  assert.match(html,/id="teacherLibrarySettingsSave"/);
  assert.match(html,/id="teacherLibrarySaveAI"/);
  assert.match(html,/id="teacherLibraryAiEnabled"/);
  assert.doesNotMatch(html,/id="teacherLibraryUpload"/);
});

test("Neon migrations fail closed for unknown tenant and default to leadership disabled",()=>{
  const a=read("database/reference-compat/0090_teacher_planning_library_api.sql");
  const b=read("database/reference-compat/0091_teacher_library_resources_ai_archive.sql");
  for(const sql of [a,b]){
    assert.match(sql,/FROM app\.tenants t WHERE t\.id=v_tenant/);
    assert.match(sql,/Session tenant does not match this school database/);
    assert.match(sql,/SELECT s\.enabled FROM public\.teaching_library_settings/);
    assert.match(sql,/WHERE s\.tenant_id=v_tenant\),false\)/);
  }
  assert.match(a,/'enabled',coalesce\(\(SELECT s\.enabled[\s\S]*?\),false\)/);
  assert.match(read("database/reference-compat/0089_teacher_planning_library.sql"),/enabled boolean NOT NULL DEFAULT false/);
});

test("Production tenant-template updater installs the certified operational migrations and relocks",()=>{
  const template=read("scripts/update-parity-tenant-template.sh");
  const init=read("database/tenant-template/install.sh");
  const deploy=read(".github/workflows/deploy-worker.yml");
  const installer=read("database/reference-compat/install-operational-parity.sh");
  assert.match(template,/trap 'cleanup_schema_grant; relock' EXIT/);
  assert.match(template,/TARGET_DATABASE_URL="\$TEMPLATE_URL" bash database\/reference-compat\/install-operational-parity\.sh/);
  assert.match(template,/datallowconn/);
  assert.match(init,/TARGET_DATABASE_URL="\$TEMPLATE_URL" bash database\/reference-compat\/install-operational-parity\.sh/);
  assert.match(deploy,/bash database\/tenant-template\/install\.sh/);
  assert.match(deploy,/bash scripts\/update-isolated-operational-tenants\.sh/);
  for(const migration of ["0089_teacher_planning_library","0090_teacher_planning_library_api","0091_teacher_library_resources_ai_archive","0092_teacher_library_permanent_file_deletion","0093_teacher_template_removal_requests"])
    assert.ok(installer.includes(migration),migration);
  assert.match(installer,/verify-teacher-library-readonly\.sql/);
});

test("Class and subject teachers see Teacher Planning Library immediately after My Subjects",()=>{
  const shell=read("frontend/app.js");
  assert.match(shell,/\["class_teacher","subject_teacher"\]\.includes\(role\(\)\)/);
  assert.match(shell,/const index=order\.indexOf\("my_subjects"\)/);
  assert.match(shell,/\.\.\.order\.slice\(0,index\+1\),"teacher_library",\.\.\.order\.slice\(index\+1\)/);
  assert.match(shell,/\["system_admin","principal"\]\.includes\(role\(\)\)/);
  assert.match(read("frontend/teacher-planning-library.js"),/id:"teacher_library".*label:"Teacher Library"/);
});
