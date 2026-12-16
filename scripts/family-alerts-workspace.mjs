// Apply only after the deployed family Worker has been built for fingerprint comparison.
import fs from 'node:fs';
import assert from 'node:assert/strict';
function edit(name,pairs){
 const path='candidate/worker/src/'+name+'.ts';
 let code=fs.readFileSync(path,'utf8');
 for(const [before,after] of pairs){
  assert.equal(code.split(before).length,2,'Unexpected '+name+' source: '+before);
  code=code.replace(before,()=>after);
 }
 fs.writeFileSync(path,code);
}
edit('identity-admin',[
 ['async function resetPassword(', 'export async function resetPassword(']
]);
const account=`
    if(family&&["security","password"].includes(op)){
      const [row]=await sql\`select * from authn.lookup_login(\${ctx.email},\${ctx.tenantCode})\`;
      const current=String(body.current||"");
      if(!row||row.user_id!==ctx.userId||row.tenant_id!==ctx.tenantId||row.role!=="parent_guardian"||
        row.disabled_at||row.status!=="active"||!current||current.length>128||
        !(await verifyPassword(current,row.password_salt,row.password_hash)))
        return error("denied","Confirm your current password",403,requestId);
      if(op==="password"){
        const next=String(body.next||"");
        if(next===current||next.length<8||next.length>128)return error("invalid_password","Choose a new password of 8 to 128 characters",422,requestId);
        const result=await resetPassword(sql,ctx,ctx.userId,next,false);
        await sql\`update authn.sessions set revoked_at=now() where tenant_id=\${ctx.tenantId}::uuid and user_id=\${ctx.userId}::uuid and revoked_at is null\`;
        return json(result);
      }
      if(typeof body.enabled!=="boolean"||(!body.enabled&&ctx.assuranceLevel<2))return error("denied","Verified session needed to disable your authenticator",403,requestId);
    }
    if(family&&["workspace","read","security"].includes(op)){
      const safe={id:body.id,enabled:body.enabled};
      const [data]=await tenantTx<any[]>(sql,ctx,tx=>[tx\`select public.guardian_workspace(\${op},\${JSON.stringify(safe)}::jsonb) result\`]);
      return json((data[0] as any).result);
    }
    if(family&&!["inbox","settings"].includes(op))return error("forbidden","Guardian action unavailable",403,requestId);
`;
edit("smart-push-enrollment",[
 ['const PREFIX=', 'import {verifyPassword} from "./crypto";\nimport {resetPassword} from "./identity-admin";\nconst PREFIX='],
 ['||!(ctx.assuranceLevel>=2)||!["parent_guardian","system_admin"].includes(ctx.role)','||!(family ? ctx.assuranceLevel>=1 : ctx.role==="system_admin" && ctx.assuranceLevel>=2)'],
 ['const op=String(body.op||"");','const op=String(body.op||"");'+account],
 ['if(!(ctx.assuranceLevel>=2))return error("mfa_required","Verify MFA before enrollment",403,requestId);','if(!(ctx.assuranceLevel>=1))return error("forbidden","Sign in first",403,requestId);'],
 ['if(request.method==="POST"&&!(ctx.assuranceLevel>=2))','if(!family&&request.method==="POST"&&!(ctx.assuranceLevel>=2))']
]);
edit("identity-admin",[
 ['if(role!=="parent_guardian")overrides.staff_record_id=recordId;else overrides.staff_record_id=null;',`if(role!=="parent_guardian")overrides.staff_record_id=recordId;
  else{
    overrides.staff_record_id=null;
    overrides.mfa_required=false;
    if(action==="update"&&targetId&&record.profileId===targetId){
      const [member]=await sql\`select mfa_required from app.tenant_memberships where tenant_id=\${ctx.tenantId}::uuid and user_id=\${targetId}::uuid and role='parent_guardian'\`;
      if(!member)fail("Missing guardian membership","directory_link_mismatch",409);
      overrides.mfa_required=member.mfa_required===true;
    }
  }`]
]);