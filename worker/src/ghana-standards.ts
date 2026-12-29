import type { SessionContext } from "./types";
import type { Sql } from "./db";
import { tenantTx } from "./db";
import { error, json, readJson } from "./http";

const LEVELS=["NURSERY","KG","PRIMARY","JHS","SHS"] as const;
const OWNERSHIP=["unconfigured","government","private"] as const;
const EVIDENCE_STATES=["not_started","in_progress","review_needed","documented"] as const;
const FRAMEWORKS:Record<string,string>={NURSERY:"school_early_childhood",KG:"standards_based",PRIMARY:"standards_based",JHS:"common_core",SHS:"secondary"};
const EVIDENCE_KEYS=["nasia_licensing","school_governance","safeguarding","curriculum_planning",
  "assessment_quality","inspection_readiness","staff_licensing_cpd","learner_data_protection",
  "school_improvement","waec_candidate_readiness","school_finance_controls"];
export const OFFICIAL_REFERENCES=Object.freeze([
  {id:"nasia-preschool",label:"NaSIA preschool, crèche and nursery registration guidance",url:"https://www.nasia.gov.gh/faq/",levels:["NURSERY"]},
  {id:"sbc",label:"NaCCA KG and Primary Standards-Based Curriculum",url:"https://nacca.gov.gh/learning-areas-subjects/new-standards-based-curriculum-2019/",levels:["KG","PRIMARY"]},
  {id:"ccp",label:"NaCCA JHS Common Core Programme",url:"https://nacca.gov.gh/common-core-programme-ccp/",levels:["JHS"]},
  {id:"shs",label:"NaCCA Secondary Education Curriculum",url:"https://nacca.gov.gh/secondary-education-curriculum/",levels:["SHS"]},
  {id:"combinations",label:"NaCCA SHS Subject Combination Guidelines",url:"https://nacca.gov.gh/subject-combination-guidelines-secondary-education/",levels:["SHS"]},
  {id:"cass",label:"WAEC 2026 Continuous Assessment Notice",url:"https://waecgh.org/2026/09/04/important-notice-2/",levels:["SHS"]},
  {id:"nacca-regulations-2026",label:"NaCCA Education Regulatory Bodies Regulations 2026 (L.I. 2524)",url:"https://nacca.gov.gh/ghanas-education-regulatory-bodies-national-council-for-curriculum-and-assessment-regulations-2026-l-i-2524/",levels:["KG","PRIMARY","JHS","SHS"]},
  {id:"nasia",label:"NaSIA School Licensing and Inspection",url:"https://www.nasia.gov.gh/school-licensing/",levels:["KG","PRIMARY","JHS","SHS"]},
  {id:"ntc",label:"National Teaching Council and CPD",url:"https://ntc.gov.gh/mandate/",levels:["KG","PRIMARY","JHS","SHS"]},
  {id:"data",label:"Ghana Data Protection Commission Compliance Guidance",url:"https://dpc.gov.gh/compliance/",levels:["NURSERY","KG","PRIMARY","JHS","SHS"]}
]);
const DEFAULT_PROFILE=Object.freeze({
  schemaVersion:1,revision:0,ownership:"unconfigured",levels:[],
  school:{region:"",district:"",circuit:"",gesCode:"",emisCode:"",nasiaReference:"",waecCentreCode:""},
  curriculumBindings:[],assessmentPolicies:[],evidence:[],
  cassPilot:{enabled:false,policyReference:"",approvalReference:""},
  updatedAt:null,updatedBy:null
});
const obj=(x:unknown):Record<string,any>=>x&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,any>:{};
const str=(x:unknown,n=120)=>String(x??"").trim().slice(0,n);
const bad=(s:string)=>{throw Object.assign(new Error(s),{code:"validation_error",status:422});};
const field=(x:unknown,options:readonly string[],name:string)=>{
  const value=str(x,80);
  if(!options.includes(value))bad("Unsupported "+name);
  return value;
};
function link(x:unknown) {
  const raw=str(x,500);if(!raw)return "";
  try {
    const u=new URL(raw);
    if(u.protocol!=="https:"||u.username||u.password)bad("References must be HTTPS URLs");
    return u.toString();
  } catch { return bad("References must be valid HTTPS URLs"); }
}
function shortDate(x:unknown){
  const d=str(x,10);if(d&&!/^\d{4}-\d{2}-\d{2}$/.test(d))bad("Dates must use YYYY-MM-DD");
  return d;
}
function normalize(input:unknown,revision:number,userId:string){
  const p=obj(input),school=obj(p.school);
  const ownership=field(p.ownership||"unconfigured",OWNERSHIP,"school ownership");
  if(!Array.isArray(p.levels)||p.levels.length>LEVELS.length)bad("Select supported school levels");
  const levels=[...new Set(p.levels.map((v:unknown)=>field(v,LEVELS,"education level")))];
  if(ownership!=="unconfigured"&&!levels.length)bad("Select at least one education level");
  const b=Array.isArray(p.curriculumBindings)?p.curriculumBindings:[];
  const a=Array.isArray(p.assessmentPolicies)?p.assessmentPolicies:[];
  const e=Array.isArray(p.evidence)?p.evidence:[];
  // Activation is school-specific, explicitly opt-in, and never a claim
  // of statutory approval. No learner evidence is accepted by default.
  const pilot=obj(p.cassPilot);
  const cassPilot={
    enabled:pilot.enabled===true,
    policyReference:str(pilot.policyReference,120),
    approvalReference:str(pilot.approvalReference,120)
  };
  if(cassPilot.enabled&&(
      ownership==="unconfigured"||!levels.includes("SHS")
      ||cassPilot.policyReference.length<12||cassPilot.approvalReference.length<12))
    bad("SHS evidence activation requires a school privacy/retention policy and recorded approval reference (12 characters each)");
  if(b.length>100||a.length>32||e.length>EVIDENCE_KEYS.length)bad("Too many standards records");
  const curriculumBindings=b.map((v:any)=>{
    const r=obj(v),level=field(r.level,LEVELS,"curriculum level");
    if(!levels.includes(level))bad("Curriculum level must be enabled");
    const subjectCode=str(r.subjectCode,60),sourceUrl=link(r.sourceUrl);
    if(!subjectCode||!sourceUrl)bad("Subject and official reference link are required");
    return {level,subjectCode,sourceUrl,framework:FRAMEWORKS[level],
      edition:str(r.edition,70),reviewed:Boolean(r.reviewed),note:str(r.note,240)};
  });
  const assessmentPolicies=a.map((v:any)=>{
    const r=obj(v),level=field(r.level,LEVELS,"assessment level");
    if(!levels.includes(level))bad("Assessment level must be enabled");
    const label=str(r.label,100),academicYear=str(r.academicYear,40);
    if(!label||!academicYear)bad("Assessment label and academic year are required");
    const state=field(r.state||"draft",["draft","internally_reviewed"],"review status");
    const sourceUrl=link(r.sourceUrl);
    if(!sourceUrl)bad("Provide the source for each assessment policy");
    if(!Array.isArray(r.components)||r.components.length<1||r.components.length>12)bad("Add 1 to 12 assessment components");
    const components=r.components.map((c:any)=>{
      const x=obj(c),name=str(x.name,70),weight=Number(x.weight);
      if(!name||!Number.isFinite(weight)||weight<=0||weight>100)bad("Invalid assessment weight");
      return {name,weight:Math.round(weight*100)/100};
    });
    if(Math.abs(components.reduce((sum:number,c:any)=>sum+c.weight,0)-100)>0.001)
      bad("Assessment component weights must total 100%");
    return {level,label,academicYear,state,sourceUrl,components,note:str(r.note,250)};
  });
  const seen=new Set<string>();
  const evidence=e.map((v:any)=>{
    const r=obj(v),key=field(r.key,EVIDENCE_KEYS,"inspection item");
    if(seen.has(key))bad("Duplicate inspection evidence item");
    seen.add(key);
    return {key,status:field(r.status||"not_started",EVIDENCE_STATES,"evidence status"),
      note:str(r.note,400),referenceUrl:link(r.referenceUrl),
      dueOn:shortDate(r.dueOn),reviewedOn:shortDate(r.reviewedOn)};
  });
  return {schemaVersion:1,revision:revision+1,ownership,levels,
    school:{region:str(school.region,90),district:str(school.district,110),
      circuit:str(school.circuit,110),gesCode:str(school.gesCode,70),
      emisCode:str(school.emisCode,70),nasiaReference:str(school.nasiaReference,90),
      waecCentreCode:str(school.waecCentreCode,75)},
    curriculumBindings,assessmentPolicies,evidence,cassPilot,
    updatedAt:new Date().toISOString(),updatedBy:userId};
}
const original=(p:unknown)=>{
  const value=obj(p);return value.schemaVersion===1?value:DEFAULT_PROFILE;
};
async function registeredType(sql:Sql,ctx:SessionContext){
  const [rows]=await tenantTx<any[]>(sql,ctx,txn=>[
    txn`select institution_type from app.tenants where id=${ctx.tenantId}::uuid`
  ]);
  return rows?.[0]?.institution_type;
}
async function read(sql:Sql,ctx:SessionContext){
  const [rows]=await tenantTx<any[]>(sql,ctx,txn=>[
    (txn as any).query("select coalesce(settings->'ghana_standards','{}'::jsonb) as profile from app.tenants where id=$1::uuid",[ctx.tenantId])
  ]);
  return original(rows?.[0]?.profile);
}
export async function handleGhanaStandards(
  request:Request,sql:Sql,ctx:SessionContext,requestId:string
):Promise<Response|null>{
  const path=new URL(request.url).pathname;
  if(!path.startsWith("/api/ghana/"))return null;
  if(request.method==="GET"&&path==="/api/ghana/curriculum"){
    if(!["system_admin","principal","class_teacher","subject_teacher"].includes(ctx.role))
      return error("forbidden","Only teachers and school leadership can read curriculum references",403,requestId);
    const profile:any=await read(sql,ctx);
    return json({ok:true,bindings:profile.curriculumBindings||[],references:OFFICIAL_REFERENCES,
      notice:"School review of a reference is not government curriculum approval."});
  }
  if(!["system_admin","principal"].includes(ctx.role))
    return error("forbidden","Ghana standards workspace is restricted to school leadership",403,requestId);
  if(request.method==="GET"&&path==="/api/ghana/profile"){
    const profile=await read(sql,ctx);
    return json({ok:true,profile,references:OFFICIAL_REFERENCES,
      evidenceKeys:EVIDENCE_KEYS,notice:"School readiness only, not regulatory approval or a live WAEC/NaSIA integration."});
  }
  if(request.method==="GET"&&path==="/api/ghana/readiness"){
    // The certified school schema lives under public.* and has RLS-protected
    // pupils/teachers; a restricted aggregate RPC avoids exposing their rows.
    const [rows]=await tenantTx<any[]>(sql,ctx,txn=>[
      txn`select public.ghana_operational_readiness_counts() as result`
    ]);
    const p:any=await read(sql,ctx);
    return json({ok:true,metrics:rows?.[0]?.result||{},configured:{
      hasSchoolProfile:p.ownership!=="unconfigured"&&p.levels?.length>0,
      curriculumBindings:p.curriculumBindings?.length||0,
      assessmentPolicies:p.assessmentPolicies?.length||0,
      evidenceDocumented:(p.evidence||[]).filter((x:any)=>x.status==="documented").length,
      evidenceTotal:EVIDENCE_KEYS.length
    },notice:"Counts reflect active nondeleted certified school records. Internal readiness only; not official certification."});
  }
  if(request.method==="GET"&&path==="/api/ghana/academic-alignment"){
    // Only current certified school academics; no individual student, staff,
    // parent or score records are exposed to the readiness workspace.
    const [rows]=await tenantTx<any[]>(sql,ctx,txn=>[
      txn`select public.ghana_live_academic_alignment() result`
    ]);
    const result=rows?.[0]?.result||{};
    const subjects=Array.isArray(result.subjects)?result.subjects:[];
    const schemes=Array.isArray(result.schemes)?result.schemes:[];
    return json({ok:true,subjects,schemes,subjectsTruncated:subjects.length===200,
      schemesTruncated:schemes.length===100,
      notice:"Internal school comparison of certified academic records, not official curriculum approval."});
  }
  if(request.method==="GET"&&path==="/api/ghana/candidate-local-index"){
    // Sensitive individual learner record: leadership + MFA + school-scoped SQL.
    // Returns local term/report evidence, NOT WAEC-confirmed CASS or eligibility.
    if(ctx.assuranceLevel<2)
      return error("mfa_required","Verified MFA is required to inspect individual academic history",403,requestId);
    const candidateId=new URL(request.url).searchParams.get("student_id")||"";
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(candidateId))
      return error("validation_error","A valid student record identifier is required",422,requestId);
    // The audit event commits in the same transaction as the protected read.
    const [rows]=await tenantTx<any[]>(sql,ctx,txn=>[
      txn`select public.ghana_candidate_local_assessment_index(${candidateId}::uuid) result`,
      (txn as any).query("select audit.record_auth_event($1::uuid,$2::uuid,$3,$4::jsonb)",
        [ctx.tenantId,ctx.userId,"ghana.candidate_history.viewed",JSON.stringify({studentId:candidateId})])
    ]);
    return json({ok:true,index:rows?.[0]?.result||null,
      notice:"Internal school records only; no proof of WAEC CASS upload or examination eligibility."});
  }
  if((request.method==="GET"||request.method==="POST")&&path==="/api/ghana/cass-evidence"){
    // Strictly school-local, MFA-protected internal records. Never a WAEC interface.
    if(ctx.assuranceLevel<2)
      return error("mfa_required","Verified MFA is required for examination evidence",403,requestId);
    if(await registeredType(sql,ctx)!=="senior_high")
      return error("forbidden","The CASS register requires a Senior High school",403,requestId);
    const currentSchool:any=await read(sql,ctx);
    if(currentSchool.cassPilot?.enabled!==true||
       String(currentSchool.cassPilot.policyReference||"").trim().length<12||
       String(currentSchool.cassPilot.approvalReference||"").trim().length<12)
      return error("cass_not_activated","The school has not activated the 2027 evidence register with an approved privacy and retention policy",403,requestId);
    if(request.method==="GET"){
      const params=new URL(request.url).searchParams;
      const studentId=params.get("student_id")||"";
      const year=params.get("exam_year")||"2027";
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(studentId)
        ||year!=="2027")
        return error("validation_error","Select an existing learner and supported 2027 cohort",422,requestId);
      const [rows]=await tenantTx<any[]>(sql,ctx,txn=>[
        txn`select public.ghana_cass_evidence_list(${studentId}::uuid,2027::integer) result`,
        (txn as any).query("select audit.record_auth_event($1::uuid,$2::uuid,$3,$4::jsonb)",
          [ctx.tenantId,ctx.userId,"ghana.cass_evidence.viewed",JSON.stringify({studentId,examYear:2027})])
      ]);
      return json({ok:true,result:rows?.[0]?.result||null,
        notice:"School-entered evidence only. Not WAEC CASS submission, approval, or eligibility."});
    }
    if(Number(request.headers.get("content-length")||0)>16000)
      return error("validation_error","Evidence request is too large",413,requestId);
    const body=await readJson<Record<string,unknown>>(request);
    if(JSON.stringify(body||{}).length>16000)
      return error("validation_error","Evidence request is too large",413,requestId);
    const action=String(body?.action||"");
    if(!["create","revise","submit","review","return"].includes(action))
      return error("validation_error","Unknown examination evidence action",422,requestId);
    const payload=body?.payload;
    if(!payload||typeof payload!=="object"||Array.isArray(payload))
      return error("validation_error","Evidence payload must be an object",422,requestId);
    const [rows]=await tenantTx<any[]>(sql,ctx,txn=>[
      txn`select public.ghana_cass_evidence_action(${action},${JSON.stringify(payload)}::jsonb) result`
    ]);
    return json({ok:true,result:rows?.[0]?.result||null,
      notice:"Recorded locally with a school audit event, not submitted to WAEC."});
  }
  if(request.method==="GET"&&path==="/api/ghana/exam-readiness"){
    // This is term-report completeness, NOT WAEC candidate eligibility or CASS certification.
    const [rows]=await tenantTx<any[]>(sql,ctx,txn=>[
      (txn as any).query("select c.id class_id,c.name class_name,t.id term_id,t.name term_name,"+
        "(select count(*)::int from academics.enrollments e where e.tenant_id=$1::uuid "+
        "and e.class_id=c.id and e.academic_year_id=t.academic_year_id and e.status='active') enrolled,"+
        "(select count(*)::int from academics.student_reports r where r.tenant_id=$1::uuid "+
        "and r.class_id=c.id and r.term_id=t.id and r.status='published') published "+
        "from academics.classes c join academics.terms t "+
        "on t.tenant_id=c.tenant_id and t.is_active=true "+
        "where c.tenant_id=$1::uuid and c.active=true "+
        "order by c.level_order nulls last,c.name,t.sequence limit 200",[ctx.tenantId])
    ]);
    return json({ok:true,rows,truncated:rows.length===200,
      notice:"Read-only school term report completeness. Not WAEC submission, CASS verification, or BECE/WASSCE eligibility."});
  }
  if(request.method==="POST"&&path==="/api/ghana/profile"){
    if(ctx.role!=="system_admin")
      return error("forbidden","Only the School System Administrator can change Ghana school settings",403,requestId);
    if(ctx.assuranceLevel<2)
      return error("mfa_required","Verified MFA is required for Ghana school settings",403,requestId);
    if(Number(request.headers.get("content-length")||0)>60000)
      return error("validation_error","Configuration is too large",413,requestId);
    const data=await readJson<Record<string,unknown>>(request);
    const revision=Number(data?.revision);
    if(!Number.isInteger(revision)||revision<0||revision>100000)
      return error("validation_error","A valid configuration revision is required",422,requestId);
    const profile=normalize(data?.profile,revision,ctx.userId);
    const type=await registeredType(sql,ctx);
    if(!["basic_jhs","senior_high"].includes(type)||profile.levels.some(level=>(level==="SHS")!==(type==="senior_high")))
      return error("validation_error","Choose levels matching the registered school type",422,requestId);
    const [updated]=await tenantTx<any[]>(sql,ctx,txn=>[
      (txn as any).query("update app.tenants set settings=jsonb_set(coalesce(settings,'{}'::jsonb),"+
        "'{ghana_standards}',$1::jsonb,true),updated_at=now() where id=$2::uuid "+
        "and coalesce((settings->'ghana_standards'->>'revision')::int,0)=$3::int "+
        "returning settings->'ghana_standards' as profile",
        [JSON.stringify(profile),ctx.tenantId,revision])
    ]);
    if(!updated?.length)
      return error("conflict","School settings changed in another session. Refresh and retry.",409,requestId);
    await tenantTx<any[]>(sql,ctx,txn=>[
      (txn as any).query("select audit.record_auth_event($1::uuid,$2::uuid,$3,$4::jsonb)",
        [ctx.tenantId,ctx.userId,"ghana.standards.updated",JSON.stringify({
          revision:profile.revision,ownership:profile.ownership,levels:profile.levels,
          cassPilotEnabled:profile.cassPilot.enabled})])
    ]);
    return json({ok:true,profile:updated[0].profile});
  }
  return error("not_found","Unknown Ghana standards endpoint",404,requestId);
}
