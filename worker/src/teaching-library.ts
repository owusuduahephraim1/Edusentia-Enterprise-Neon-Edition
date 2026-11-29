import type { Env, SessionContext } from "./types";
import type { Sql } from "./db";
import { tenantTx } from "./db";
import { error, json, readJson } from "./http";

const ROLES = new Set(["system_admin","principal","class_teacher","subject_teacher"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ACTIONS = new Set(["configure","weeks_save","plans_batch","plan_save","submit","review","export_log"]);
type Result = Record<string,any>;

async function call(sql:Sql,ctx:SessionContext,action:string,payload:Record<string,unknown>={}):Promise<Result>{
  const [rows] = await tenantTx<any[]>(sql,ctx,txn=>[
    txn`select public.teaching_library_action(${action},${JSON.stringify(payload)}::jsonb) result`
  ]);
  return ((rows[0] as any)?.result||{}) as Result;
}
function checkId(value:string){return UUID.test(value);}
function safeFilename(value:string){
  return String(value||"").trim().replace(/[\r\n\t/\\\x00-\x1f]/g,"_").slice(0,160);
}
function fileType(request:Request){
  return String(request.headers.get("content-type")||"").split(";")[0].trim().toLowerCase();
}
function validBytes(bytes:Uint8Array,kind:string,mime:string){
  if(kind==="scheme")return mime==="application/pdf" && bytes.length>8 &&
    bytes[0]===37&&bytes[1]===80&&bytes[2]===68&&bytes[3]===70&&bytes[4]===45;
  if(mime==="image/png")return bytes.length>8&&[137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v);
  if(mime==="image/jpeg")return bytes.length>3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
  return false;
}
async function sha256Hex(bytes:ArrayBuffer){
  const raw=new Uint8Array(await crypto.subtle.digest("SHA-256",bytes));
  return [...raw].map(v=>v.toString(16).padStart(2,"0")).join("");
}
/** Routes are reached only after Worker-managed tenant authentication and password-change gates. */
export async function handleTeachingLibrary(
  request:Request,env:Env,sql:Sql,ctx:SessionContext,requestId:string
):Promise<Response|null>{
  const url=new URL(request.url), path=url.pathname,method=request.method.toUpperCase();
  if(!path.startsWith("/api/teaching-library/"))return null;
  if(!ROLES.has(ctx.role))return error("forbidden","Teacher Library is not available for your role",403,requestId);

  if(method==="GET"&&path==="/api/teaching-library/context"){
    return json({ok:true,result:await call(sql,ctx,"context")});
  }

  const operation=path.match(/^\/api\/teaching-library\/action\/([a-z_]+)$/);
  if(method==="POST"&&operation){
    const action=operation[1];
    if(!ACTIONS.has(action))return error("invalid_operation","Unsupported lesson-planning action",404,requestId);
    const payload=await readJson<Record<string,unknown>>(request);
    if(!payload||typeof payload!=="object"||Array.isArray(payload))
      return error("validation_error","A JSON object is required",422,requestId);
    return json({ok:true,result:await call(sql,ctx,action,payload)});
  }

  const mode=path.match(/^\/api\/teaching-library\/upload\/(scheme|template)$/);
  if(method==="POST"&&mode){
    const kind=mode[1],mime=fileType(request);
    const maximum=kind==="scheme"?10*1024*1024:5*1024*1024;
    const filename=safeFilename(url.searchParams.get("filename")||"");
    const announcedSize=Number(request.headers.get("content-length")||"0");
    if(!filename||filename.length>160)return error("validation_error","An attachment filename is required",422,requestId);
    if(announcedSize>maximum)return error("file_too_large","The attachment is too large",413,requestId);
    if((kind==="scheme"&&mime!=="application/pdf") ||
       (kind==="template"&&!["image/jpeg","image/png"].includes(mime)))
      return error("invalid_content_type","Upload a PDF scheme or a JPG/PNG template",415,requestId);

    const data:Record<string,unknown>={};
    if(kind==="scheme"){
      for(const field of ["academic_year_id","term_id","class_id","subject_id"]){
        const id=String(url.searchParams.get(field)||"");
        if(!checkId(id))return error("validation_error","A valid year, term, class and subject are required",422,requestId);
        data[field]=id;
      }
      await call(sql,ctx,"can_upload",data);
    }else{
      data.title=String(url.searchParams.get("title")||filename).trim().slice(0,120);
      data.is_default=url.searchParams.get("is_default")==="true";
      await call(sql,ctx,"can_upload_template",{});
    }
    const buffer=await request.arrayBuffer();
    const bytes=new Uint8Array(buffer);
    if(!bytes.length||bytes.length>maximum)return error("file_too_large","Invalid file size",413,requestId);
    if(!validBytes(bytes,kind,mime))return error("invalid_file","Attachment signature does not match the file type",422,requestId);

    const key="tenants/"+ctx.tenantId+"/teaching-library/"+(kind==="scheme"?"schemes":"templates")+
      "/"+ctx.userId+"/"+crypto.randomUUID()+(mime==="application/pdf"?".pdf":mime==="image/png"?".png":".jpg");
    const checksum=await sha256Hex(buffer);
    await env.OBJECTS.put(key,buffer,{httpMetadata:{contentType:mime}});
    try{
      const registered=await call(sql,ctx,kind==="scheme"?"register_scheme":"register_template",{
        ...data,filename,file_key:key,file_size:bytes.byteLength,checksum,
        image_key:key,mime_type:mime
      });
      return json({ok:true,id:registered.id,checksum},201);
    }catch(e){
      await env.OBJECTS.delete(key).catch(()=>{});
      throw e;
    }
  }

  if(method==="GET"&&path==="/api/teaching-library/file"){
    const kind=String(url.searchParams.get("kind")||"");
    const id=String(url.searchParams.get("id")||"");
    if(!["scheme","template"].includes(kind)||!checkId(id))
      return error("validation_error","Choose an authorized attachment",422,requestId);
    const descriptor=await call(sql,ctx,"file",{kind,id});
    const key=String(descriptor.key||"");
    const expected="tenants/"+ctx.tenantId+"/teaching-library/"+(kind==="scheme"?"schemes/":"templates/");
    if(!key.startsWith(expected))
      return error("forbidden","Attachment belongs to a different school",403,requestId);
    const object=await env.OBJECTS.get(key);
    if(!object)return error("not_found","The attachment is not available",404,requestId);
    const mime=String(descriptor.mime_type||"application/octet-stream");
    const filename=safeFilename(String(descriptor.filename||"attachment"))||"attachment";
    const headers=new Headers({
      "content-type":mime,"cache-control":"private, no-store",
      "x-content-type-options":"nosniff",
      "content-disposition":"attachment; filename*=UTF-8''"+encodeURIComponent(filename)
    });
    return new Response(object.body,{headers});
  }
  return error("not_found","Teacher Library endpoint not found",404,requestId);
}
