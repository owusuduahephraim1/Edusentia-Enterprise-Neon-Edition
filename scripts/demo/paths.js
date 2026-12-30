if(senior){
 const programmes=['General Science','General Arts'].map((name,i)=>({id:'p'+i,name,code:i?'ART':'SCI',award_type:'WASSCE',duration_years:3,active:true}));
 const levels=programmes.flatMap(p=>[1,2,3].map(n=>({id:p.id+n,programme_id:p.id,name:'SHS '+n,code:'SHS'+n,level_order:n,active:true})));
 const mappings=programmes.flatMap((p,i)=>config.subjects.filter((s,j)=>j<4||(!i?j<7:j>=7)).map((s,j)=>({
  id:p.id+s.id,programme_id:p.id,subject_id:s.id,subject_category:j<4?'core':'elective',required:j<4
 })));
 const base={programmes,levels,mappings,assigned:{},lessons:[],records:[]};
 for(const [i,s] of rows.entries()){
   if(i>=24)break;
   base.assigned[s.id]={programme_id:'p0',level_id:'p01',class_id:'class',subjects:Object.fromEntries(mappings.filter(m=>m.programme_id==='p0').map(m=>[m.subject_id,m.subject_category]))};
   base.records.push({id:'mark'+i,student_id:s.id,revision:1,form_level:1,period_code:'T1',subject_code:'ENG',evidence_kind:'local_assessment',evidence_status:'present',review_state:i%2?'school_reviewed':'submitted',reference_label:'DEMO-ENG-'+(i+1)});
 }
 const d=db.paths||(db.paths=base);
 const check=(yes,message='Unavailable for this workspace.')=>{if(!yes)throw Error(message)};
 const find=(list,id)=>list.find(x=>x.id===id);
 const plan=s=>{
  const a=d.assigned[s.id];if(!a)return;
  s.shs_plan={programme:find(d.programmes,a.programme_id).name,level:find(d.levels,a.level_id).name,subjects:a.subjects};
  return {...a,enrollment_id:s.id,programme_enrollment_id:'pe'+s.id,year_id:'year',programme_name:s.shs_plan.programme,level_name:s.shs_plan.level};
 };
 rows.forEach(plan);
 const teachers=[{id:'owner',profile_id:'owner',name:people[3]},{id:'classTeacher',profile_id:'classTeacher',name:people[2]}];
 EdusentiaApi.shsPaths=async()=>{
  check(idx<2);
  const plans=rows.map(plan).filter(Boolean);
  return structuredClone({...d,students:rows.map(s=>({...s,status:'active'})),classes:config.classes,subjects:config.subjects,years:config.academic_years,teachers,links,plans,
   placements:plans.map(p=>({id:p.enrollment_id,student_id:p.enrollment_id,year_id:p.year_id,class_id:p.class_id})),
   enrollments:plans.map(p=>({id:p.programme_enrollment_id,student_id:p.enrollment_id,academic_year_id:p.year_id,programme_id:p.programme_id,level_id:p.level_id,status:'active'}))});
 };
 const tables={programme:d.programmes,level:d.levels,mapping:d.mappings};
 EdusentiaApi.shsAcademicInsert=async(kind,p)=>{
  check(idx===0&&Object.hasOwn(tables,kind));
  const list=tables[kind];
  check(!list.some(r=>r.programme_id===p.programme_id&&(kind==='mapping'?r.subject_id===p.subject_id&&r.level_id==p.level_id:r.code===p.code)),'Already in the register.');
  list.push({...p,id:crypto.randomUUID(),active:true});commit();
 };
 EdusentiaApi.shsAcademicRemove=async(kind,id)=>{
  check(idx===0&&Object.hasOwn(tables,kind));
  const list=tables[kind],x=find(list,id);
  check(x&&![...d.mappings,...d.levels,...Object.values(d.assigned)].some(y=>y.programme_id===id||y.level_id===id||kind==='mapping'&&y.programme_id===x.programme_id&&y.subjects?.[x.subject_id]),'Remove linked assignments first.');
  list.splice(list.indexOf(x),1);commit();
 };
 EdusentiaApi.shsAction=async(kind,p)=>{
  check(idx===0&&p.academic_year_id==='year'&&p.class_id==='class');
  if(kind==='place'){
   const s=find(rows,p.student_id);
   check(s&&find(d.levels,p.level_id)?.programme_id===p.programme_id);
   const pool=d.mappings.filter(m=>m.programme_id===p.programme_id&&(!m.level_id||m.level_id===p.level_id));
   const subjects=Object.fromEntries(pool.filter(m=>m.required||m.subject_category==='core'||p.choices.includes(m.subject_id)).map(m=>[m.subject_id,m.subject_category]));
   check(Object.keys(subjects).length,'Select subjects first.');
   d.assigned[s.id]={programme_id:p.programme_id,level_id:p.level_id,class_id:p.class_id,subjects};plan(s);editor(s);
  }else{
   check(kind==='schedule'&&p.period_start<p.period_end,'Check lesson times.');
   const day=['Monday','Tuesday','Wednesday','Thursday','Friday'].indexOf(p.day_of_week)+1;
   const teacher=find(teachers,p.teacher_id);
   check(teacher&&day&&links.find(x=>x.subject_id===p.subject_id)?.teacher_id===teacher.profile_id,'Select the assigned teacher.');
   check(!family()[0].timetable.some(x=>x.day===day&&x.start<p.period_end&&x.end>p.period_start),'This period overlaps another lesson.');
   d.lessons.push({day,subject:find(config.subjects,p.subject_id).name,teacher:teacher.name,start:p.period_start,end:p.period_end});
  }
  commit();
 };
 EdusentiaApi.ghanaCassEvidence=async id=>{check(idx<2);return {result:{records:d.records.filter(x=>x.student_id===id)}}};
 EdusentiaApi.ghanaCassEvidenceAction=async(op,p)=>{
  check(idx===0?['create','revise','submit'].includes(op):idx===1&&['review','return'].includes(op));
  if(op==='create')d.records.unshift({...p.data,id:crypto.randomUUID(),student_id:p.student_id,revision:1,review_state:'draft'});
  else{
   const r=find(d.records,p.id);
   check(r&&r.revision===p.expected_revision&&(idx===0?['draft','returned'].includes(r.review_state):r.review_state==='submitted'||op==='return'&&r.review_state==='school_reviewed'));
   Object.assign(r,p.data,{review_state:{submit:'submitted',revise:'draft',review:'school_reviewed',return:'returned'}[op],revision:r.revision+1});
  }
  commit();
 };
}
