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
function makeView(role,enabled){
  const nodes=new Map();let view;
  function byId(id){
    if(!nodes.has(id))nodes.set(id,{
      value:"",innerHTML:"",textContent:"",dataset:{},hidden:false,checked:false,
      disabled:false,addEventListener:()=>{},querySelectorAll:()=>[]
    });
    return nodes.get(id);
  }
  const context={...records,settings:{...records.settings,enabled}};
  const P={
    registerView:entry=>{view=entry;},
    byId,role:()=>role,
    api:()=>({request:async()=>({ok:true,result:context})}),
    esc:v=>String(v??"").replace(/&/g,"&amp;").replace(/</g,"&lt;"),
    loading:()=>'<p>Loading</p>',
    empty:label=>'<p>'+label+'</p>',
    pageError:err=>'<p>'+String(err)+'</p>',
    friendly:err=>String(err),
    downloadBlob:async()=>{},
    safeName:v=>String(v||"unnamed"),
    certified:async()=>({entries:[]})
  };
  const window={EdusentiaParity:P};
  vm.runInNewContext(read("frontend/teacher-planning-library.js"),{window,console,Date,Map,Set,
    URLSearchParams,Error,Number,String,Object,Array,Promise});
  return {view,nodes,byId,context};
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
  for(const migration of ["0089_teacher_planning_library","0090_teacher_planning_library_api","0091_teacher_library_resources_ai_archive"])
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
