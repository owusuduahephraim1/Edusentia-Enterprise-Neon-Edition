import type { SessionContext } from "./types";
import type { Sql } from "./db";
import { tenantTx } from "./db";
import { error, json } from "./http";

const ROLES=new Set(["system_admin","principal","class_teacher","subject_teacher"]);
const ACTIONS=new Map([
  ["/api/sba/context","context"],
  ["/api/sba/roster","roster"],
  ["/api/sba/preview-scope","preview_scope"],
  ["/api/sba/save","save"],
  ["/api/sba/submit","submit"],
  ["/api/sba/review","review"],
  ["/api/sba/configure","configure"],
  ["/api/sba/standardize","standardize"],
  ["/api/sba/school-standardize","school_standardize"],
  ["/api/sba/import/validate","import_validate"],
  ["/api/sba/import/commit","import_commit"]
]);
const ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Reject oversized chunked and dishonest uploads before JSON parsing.
 * The SBA CSV import accepts at most 96 KiB of JSON and cannot buffer an
 * arbitrarily large untrusted request body in the Worker. */
async function parseBoundedBody(request:Request,maximum:number):Promise<unknown>{
  if(!String(request.headers.get("content-type")||"").toLowerCase().includes("application/json"))
    throw new Error("invalid_content_type");
  if(!request.body)throw new Error("invalid_payload");
  const reader=request.body.getReader();
  const chunks:Uint8Array[]=[];
  let count=0;
  try{
    while(true){
      const part=await reader.read();
      if(part.done)break;
      const bytes=part.value;
      if(!bytes?.byteLength)continue;
      count+=bytes.byteLength;
      if(count>maximum){
        await reader.cancel("SBA request size exceeded").catch(()=>{});
        throw new Error("payload_too_large");
      }
      chunks.push(bytes);
    }
  }finally{reader.releaseLock();}
  const result=new Uint8Array(count);
  let offset=0;
  for(const chunk of chunks){result.set(chunk,offset);offset+=chunk.byteLength;}
  try{return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(result));}
  catch{throw new Error("invalid_payload");}
}

export async function handleSbaScores(request:Request,sql:Sql,ctx:SessionContext,requestId:string):Promise<Response|null>{
  const url=new URL(request.url),action=ACTIONS.get(url.pathname);
  if(!action)return null;
  const expectedMethod=(action==="context"||action==="roster"||action==="preview_scope")?"GET":"POST";
  if(request.method!==expectedMethod)return error("method_not_allowed","Use "+expectedMethod+" for this operation",405,requestId);
  if(!ROLES.has(ctx.role))return error("forbidden","SBA Scores Entry is limited to academic school staff",403,requestId);
  if((action==="configure"||action==="review")&&!["system_admin","principal"].includes(ctx.role))
    return error("forbidden","School leadership is required",403,requestId);
  if((action==="standardize"||action==="school_standardize")&&ctx.role!=="system_admin")
    return error("forbidden","Only a verified School System Administrator may standardize SBA assessment scopes in their own school",403,requestId);
  if(action==="configure"&&(ctx.role!=="system_admin"||ctx.assuranceLevel<2))
    return error("mfa_required","School System Administrator MFA is required to configure SBA Entry",403,requestId);
  if((action==="save"||action==="submit")&&!["class_teacher","subject_teacher"].includes(ctx.role))
    return error("forbidden","An assigned teacher must enter or submit scores",403,requestId);

  let payload:Record<string,unknown>={};
  if(action==="roster"||action==="preview_scope"){
    payload={
      term_id:url.searchParams.get("term_id"),
      class_id:url.searchParams.get("class_id"),
      subject_id:url.searchParams.get("subject_id")
    };
  }else if(request.method==="POST"){
    const length=Number(request.headers.get("content-length")||0);
    const maxBytes=action==="import_validate"?98304:16384;
    if(length>maxBytes)return error("payload_too_large","SBA request exceeds its size limit",413,requestId);
    let parsed:unknown;
    try{parsed=await parseBoundedBody(request,maxBytes);}
    catch(cause:any){
      const code=String(cause?.message||"invalid_payload");
      if(code==="payload_too_large")
        return error("payload_too_large","SBA request exceeds its size limit",413,requestId);
      return error("invalid_payload","Provide a valid JSON SBA request",422,requestId);
    }
    if(!parsed||typeof parsed!=="object"||Array.isArray(parsed))
      return error("invalid_payload","A JSON object is required",422,requestId);
    payload=parsed as Record<string,unknown>;
  }
  if(["save","submit","review","roster","preview_scope"].includes(action)||(action==="configure"&&payload.enabled===true)){
    for(const key of ["class_id","subject_id","term_id"]){
      if(!ID.test(String(payload[key]||"")))return error("invalid_scope","Select valid class, subject and term IDs",422,requestId);
    }
  }
  if(action==="preview_scope"&&ctx.role!=="system_admin")
    return error("forbidden","Only the School System Administrator may preview activation",403,requestId);
  if(action==="configure"&&payload.enabled===true&&!ID.test(String(payload.expected_scheme_id||"")))
    return error("invalid_scheme","Select the reviewed and approved assessment scheme",422,requestId);
  if(action==="configure"&&payload.enabled===true&&!/^[0-9a-f]{32}$/.test(String(payload.expected_signature||"")))
    return error("invalid_scheme","Review the exact current component weights before enabling",422,requestId);
  if(action==="standardize"||action==="school_standardize"){
    if(payload.action!=="preview"&&payload.action!=="apply")
      return error("invalid_action","Choose an SBA standardization preview or apply",422,requestId);
    if(action==="school_standardize"&&!ID.test(String(payload.term_id||"")))
      return error("invalid_term","Select an existing school academic term before reviewing all classes",422,requestId);
    if(payload.action==="apply"&&ctx.assuranceLevel<2)
      return error("mfa_required","Verified School System Administrator MFA is required to approve new assessment schemes",403,requestId);
    if(payload.action==="apply"){
      if(!Array.isArray(payload.selected_scopes)||payload.selected_scopes.length<1||payload.selected_scopes.length>50)
        return error("invalid_scopes","Select one to fifty individually reviewed class-subject scopes",422,requestId);
      if(typeof payload.expected_fingerprint!=="string"||!/^[0-9a-f]{32}$/.test(payload.expected_fingerprint))
        return error("stale_review","Refresh the reviewed assessment schemes before applying",422,requestId);
      if(typeof payload.policy_note!=="string"||payload.policy_note.trim().length<30||
         payload.policy_note.length>600||payload.confirm!=="APPROVE FIVE-COMPONENT SBA")
        return error("approval_required","Record the school-approved policy and confirm the exact five-component configuration",422,requestId);
    }
    const [standard]=await tenantTx<any[]>(sql,ctx,txn=>[
      action==="school_standardize"
        ? txn`select public.sba_standardize_school_scopes(${JSON.stringify(payload)}::jsonb) result`
        : txn`select public.sba_standardize_nis_approved_scopes(${JSON.stringify(payload)}::jsonb) result`
    ]);
    return json({ok:true,result:(standard[0] as any)?.result||{}});
  }
  if(action==="save"){
    if(!ID.test(String(payload.enrollment_id||""))||!ID.test(String(payload.request_id||"")))
      return error("invalid_scope","Choose a learner and unique request identifier",422,requestId);
    const items=payload.components;
    if(!Array.isArray(items)||items.length<1||items.length>20)
      return error("invalid_components","Provide one to twenty component updates",422,requestId);
    const seen=new Set<string>();
    for(const item of items){
      const id=String(item?.component_id||"");
      if(!ID.test(id)||seen.has(id))return error("invalid_components","Component identifiers must be valid and unique",422,requestId);
      seen.add(id);
      if(typeof item?.raw_score!=="number"||!Number.isFinite(item.raw_score)||item.raw_score<0||
        Math.abs(item.raw_score*100-Math.round(item.raw_score*100))>1e-6)
        return error("invalid_score","Use a non-negative mark with no more than two decimal places",422,requestId);
    }
    if(typeof payload.expected_version!=="number"||!Number.isInteger(payload.expected_version)||payload.expected_version<0)
      return error("version_required","Refresh and provide the report version before saving",422,requestId);
  }
  const importAction=action.startsWith("import_");
  if(importAction&&!["class_teacher","subject_teacher"].includes(ctx.role))
    return error("forbidden","Only assigned teachers may import marks",403,requestId);
  const dbAction=importAction?action.slice("import_".length):action;
  const [rows]=await tenantTx<any[]>(sql,ctx,txn=>[
    importAction
      ?txn`select public.sba_import(${dbAction},${JSON.stringify(payload)}::jsonb) result`
      :txn`select public.sba_workspace(${dbAction},${JSON.stringify(payload)}::jsonb) result`
  ]);
  return json({ok:true,result:(rows[0] as any)?.result||{}});
}
