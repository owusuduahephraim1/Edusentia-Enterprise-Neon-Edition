# Apply reviewed changes to a build directory. Refuse missing or ambiguous anchors.
from pathlib import Path
import shutil

def edit(name, old, new):
    file=Path('worker/src')/(name+'.ts')
    source=file.read_text()
    if source.count(old)!=1:
        raise RuntimeError('Worker source mismatch: '+name+' '+old.strip()[:68])
    file.write_text(source.replace(old,new))

shutil.copyfile(Path(__file__).with_name('public-finance.ts'),'worker/src/public-finance.ts')

edit('routes',r'''import type { Env, SessionContext } from "./types";
''',r'''import type { Env, SessionContext } from "./types";
import { financeSector, isStudentBilling } from "./public-finance";
''')

edit('routes',r'''  if(method==="POST"&&legacyIdentity){
''',r'''  // Registration is verified outside school settings. Keep subscription billing separate.
  const sector=await financeSector(master,ctx,p);
  if(sector==="government" && isStudentBilling(p))
    return error("public_school","Student fees and financial holds are unavailable at public schools",403,requestId);
  if(p==="/api/public-funds"&&method==="POST"){
    requireRole(ctx,["accountant","accounts_office","system_admin","principal"]);
    if(sector!=="government"||ctx.assuranceLevel<2)return error("forbidden","Verified public school and MFA required",403,requestId);
    const input=await readJson<any>(request);
    if(!input||typeof input!=="object"||Array.isArray(input)||JSON.stringify(input).length>2500)
      return error("validation_error","Check the fund record",422,requestId);
    const [rows]=await tenantTx<any[]>(sql,ctx,txn=>[txn`select app.public_finance(${JSON.stringify(input)}::jsonb) result`]);
    return json({ok:true,result:rows[0].result});
  }
  if(method==="POST"&&legacyIdentity){
''')

edit('routes',r'''  const ghanaResponse=await handleGhanaStandards(request,sql,ctx,requestId);
''',r'''  Object.assign(ctx,{verifiedOwnership:sector});
  const ghanaResponse=await handleGhanaStandards(request,sql,ctx,requestId);
''')

edit('routes',r'''    const result=await invokeCertifiedRpc(sql,ctx,operation,body?.args??{});
''',r'''    const result:any=await invokeCertifiedRpc(sql,ctx,operation,body?.args??{});
    if(sector==="government"&&/^get_my_student_portal(_v2)?$/.test(operation)&&result){
      delete result.fee_statement;delete result.financial_hold;
    }
''')

edit('routes',r'''    const tenantPayload=tenantRow?{...tenantRow,settings:{...(tenantRow.settings||{}),logo_url:canonicalLogo}}:null;
''',r'''    const tenantPayload=tenantRow?{...tenantRow,verified_ownership:sector,settings:{...(tenantRow.settings||{}),logo_url:canonicalLogo}}:null;
''')

edit('platform-routes',r'''    if(school.length<2||name.length<2||!/^\S+@\S+\.\S+$/.test(email)||!allowed.has(institutionType))return error("invalid_registration","Enter valid school and contact details",422,requestId);
''',r'''    if(!["government","private"].includes(b.ownership))return error("invalid_ownership","Select public or private ownership",422,requestId);
    if(school.length<2||name.length<2||!/^\S+@\S+\.\S+$/.test(email)||!allowed.has(institutionType))return error("invalid_registration","Enter valid school and contact details",422,requestId);
''')

edit('platform-routes',r'''      const rows=await sql`insert into platform.school_registrations(school_name,contact_name,contact_email,contact_phone,country,requested_plan_code,institution_type,status) values(${school},${name},${email},${phone},${country},'starter',${institutionType},'pending') returning id,status,created_at,requested_plan_code,institution_type`;
''',r'''      const rows=await sql`insert into platform.school_registrations(school_name,contact_name,contact_email,contact_phone,country,requested_plan_code,institution_type,requested_ownership,status) values(${school},${name},${email},${phone},${country},'starter',${institutionType},${b.ownership},'pending') returning id,status,created_at,requested_plan_code,institution_type`;
''')

edit('platform-routes',r'''    const rows=await sql`select platform.approve_registration(${id}::uuid,${ctx.userId}::uuid) result`;
''',r'''    const review=await readJson<any>(request);
    const [,rows]=await sql.transaction(tx=>[
      tx`select platform.review_ownership(${id}::uuid,${ctx.userId}::uuid,${String(review?.ownership||"")},${String(review?.reference||"")})`,
      tx`select platform.approve_registration(${id}::uuid,${ctx.userId}::uuid) result`
    ]);
''')

edit('provisioning',r'''           r.contact_name
''',r'''           r.contact_name,r.requested_ownership,r.verified_ownership,r.ownership_verified_by,r.ownership_verified_at
''')

edit('provisioning',r'''  const configurePublicStudentCode=async(tenantSql:any)=>{
''',r'''  if(t.requested_ownership && t.requested_ownership!==t.verified_ownership)
    throw Object.assign(Error("Ownership verification is incomplete"),{status:409});
  const configurePublicStudentCode=async(tenantSql:any)=>{
''')

edit('provisioning',r'''  const configurePublicStudentCode=async(tenantSql:any)=>{
''',r'''  const configurePublicStudentCode=async(tenantSql:any)=>{
    if(t.verified_ownership)await tenantSql`select app.assign_verified_sector(${tenantId}::uuid,${t.verified_ownership},${t.ownership_verified_by}::uuid,${t.ownership_verified_at}::timestamptz)`;
''')

edit('applicant-onboarding',r'''    if(school.length<2||contact.length<2||!validEmail(email)||
''',r'''    if(!["government","private"].includes(b.ownership))return error("invalid_ownership","Select public or private ownership",422,requestId);
    if(school.length<2||contact.length<2||!validEmail(email)||
''')

edit('applicant-onboarding',r'''          (id,school_name,contact_name,contact_email,contact_phone,country,requested_plan_code,institution_type,status)
          values(${id}::uuid,${school},${contact},${email},${phone},${country},'starter',${institutionType},'pending')`,
''',r'''          (id,school_name,contact_name,contact_email,contact_phone,country,requested_plan_code,institution_type,requested_ownership,status)
          values(${id}::uuid,${school},${contact},${email},${phone},${country},'starter',${institutionType},${b.ownership},'pending')`,
''')

edit('ghana-standards',r'''  request:Request,sql:Sql,ctx:SessionContext,requestId:string
''',r'''  request:Request,sql:Sql,ctx:SessionContext & {verifiedOwnership?:string|null},requestId:string
''')

edit('ghana-standards',r'''    const profile=normalize(data?.profile,revision,ctx.userId);
''',r'''    const profile=normalize(data?.profile,revision,ctx.userId);
    if(ctx.verifiedOwnership&&profile.ownership!==ctx.verifiedOwnership)return error("ownership_locked","Use verified school ownership",422,requestId);
''')
