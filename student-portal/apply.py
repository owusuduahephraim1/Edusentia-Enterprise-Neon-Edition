"""Attach only to the reconstructed, protected school Worker."""
from pathlib import Path
root=Path('worker/src')
def change(name, before, after):
    file=root/(name+'.ts')
    source=file.read_text()
    if source.count(before)!=1:
        raise RuntimeError('Student overlay mismatch '+name+' '+before[:65])
    file.write_text(source.replace(before,after))

change('auth','async function routeForCode(','''
async function studentActive(env:Env,sql:any,tenant:string,user:string){
  const [school]=await db(env)`select tenant_id from platform.tenant_control where tenant_id=${tenant}::uuid and institution_type='senior_high' and status='active' and database_state='isolated_ready'`;
  if(!school)return false;
  const [link]=await sql`select app.shs_login(${tenant}::uuid,${user}::uuid,null) is not null ok`;
  return link?.ok===true;
}
async function routeForCode(''')
change('auth','const route=await routeForLogin(env,email,tenantCode),sql=tenantDb(env,String(route.database_name));','''const admission=!email.includes("@");
  let identifier=email;
  if(admission){
    const invalid=()=>Object.assign(new Error("The account or password is incorrect"),{code:"invalid_credentials",status:401});
    if(!tenantCode||email.length>96)throw invalid();
    const [school]=await db(env)`select tenant_id,database_name from platform.tenant_control where (tenant_code=${tenantCode} or public_school_code=${tenantCode}) and institution_type='senior_high' and status='active' and database_state='isolated_ready'`;
    if(!school)throw invalid();
    const [link]=await tenantDb(env,String(school.database_name))`select app.shs_login(${school.tenant_id}::uuid,null,${email}) address`;
    if(!link?.address)throw invalid();
    identifier=String(link.address);
  }
  const route=await routeForLogin(env,identifier,tenantCode),sql=tenantDb(env,String(route.database_name));''')
change('auth','authn.lookup_login(${email},${String(route.tenant_code)})','authn.lookup_login(${identifier},${String(route.tenant_code)})')
change('auth','  if(!row.mfa_required){','''  if((admission&&row.role!=="student")||(row.role==="student"&&(!tenantCode||!await studentActive(env,sql,row.tenant_id,row.user_id))))
    throw Object.assign(new Error("The account or password is incorrect"),{code:"invalid_credentials",status:401});
  if(!row.mfa_required){''')
change('auth','  return {sessionId:session.session_id,','''  if(role==="student"&&!await studentActive(env,sql,session.tenant_id,session.user_id))return null;
  return {sessionId:session.session_id,''')
change('routes','  const sector=await financeSector(master,ctx,p);','''  const student=ctx.role==="student";
  if(student && !(method==="GET"&&p==="/api/bootstrap"||
    method==="POST"&&(p==="/api/shs/student"||p==="/api/security/my-password"||allowOwnRequiredPasswordChange)))
    return error("forbidden","Student access is read-only",403,requestId);
  const sector=await financeSector(master,ctx,student?"/api/bootstrap":p);
  if(student&&p==="/api/bootstrap"){
    const [schools]=await tenantTx<any[]>(sql,ctx,txn=>[txn`select id,name,code,institution_type,settings->>'display_school_code' public_school_code from app.tenants where id=${ctx.tenantId}::uuid and institution_type='senior_high'`]);
    if(!schools[0])return error("forbidden","Student access unavailable",403,requestId);
    return json({tenant:{...schools[0],verified_ownership:sector},permissions:{},metrics:{},profile:{role:"student",full_name:ctx.displayName,must_change_password:passwordChangeRequired},capabilities:{role:"student"},license:{plan:{feature_flags:{}}},terms:[],academic_years:[],classes:[],subjects:[]});
  }
  const accessRequest=legacyIdentity&&String(identityBody?.payload?.role||"").trim()==="student";
  if(accessRequest||p==="/api/shs/student"){
    const [institution]=await master`select institution_type from platform.tenant_control where tenant_id=${ctx.tenantId}::uuid and database_name=${ctx.databaseName} and status='active'`;
    if(institution?.institution_type!=="senior_high")return error("forbidden","Senior High schools only",403,requestId);
    if(accessRequest){
      if(ctx.role!=="system_admin"||ctx.assuranceLevel<2||legacyIdentity?.[1]!=="directory-user-management")
        return error("forbidden","Use the protected student directory",403,requestId);
      if(identityBody.action==="create")identityBody.payload.must_change_password=true;
    }
    if(method==="POST"&&p==="/api/shs/student"){
      requireRole(ctx,["student","system_admin","class_teacher","subject_teacher","principal"]);
      if(ctx.role==="system_admin"&&ctx.assuranceLevel<2)return error("forbidden","MFA required",403,requestId);
      const input=await readJson<Record<string,unknown>>(request);
      if(!input||JSON.stringify(input).length>6000)return error("invalid_request","Invalid request",422,requestId);
      const [rows]=await tenantTx<any[]>(sql,ctx,txn=>[txn`select app.shs_portal(${JSON.stringify(input)}::jsonb) result`]);
      return json(rows[0].result);
    }
  }''')
