import fs from "node:fs";
import assert from "node:assert/strict";
const root="candidate/worker/src/";
function edit(name,pairs){
 const path=root+name+".ts";
 let code=fs.readFileSync(path,"utf8");
 for(const [from,to] of pairs){
   assert.equal(code.split(from).length,2,name+" source drift: "+from);
   code=code.replace(from,()=>to);
 }
 fs.writeFileSync(path,code);
}
// The login and authenticate handlers still enforce both personal choices
// and mandatory privileged roles. Never change a session's assurance level.
const auth=fs.readFileSync(root+"auth.ts","utf8");
assert(auth.includes('["system_admin","platform_super_admin"].includes(canonicalAppRole(role))'));
assert(auth.includes("context.mfa_required&&Number(session.assurance_level)<2"));
const anchor='  if(method==="GET"&&p==="/api/security/mfa/factors"){';
const choice=`
  if(p==="/api/security/personal-mfa"&&(method==="GET"||method==="POST")){
    if(!["principal","class_teacher","subject_teacher"].includes(ctx.role)||!(ctx.assuranceLevel>=1))
      return error("forbidden","Staff account required",403,requestId);
    if(method==="GET"){
      const [members]=await tenantTx<any[]>(sql,ctx,tx=>[tx\`select mfa_required from app.tenant_memberships
        where tenant_id=\${ctx.tenantId}::uuid and user_id=\${ctx.userId}::uuid and status='active'\`]);
      if(members.length!==1)return error("forbidden","Active membership required",403,requestId);
      return json({enabled:members[0].mfa_required===true});
    }
    const body=await readJson<Record<string,unknown>>(request);
    const current=typeof body.current==="string"?body.current:"";
    if(typeof body.enabled!=="boolean"||(!body.enabled&&ctx.assuranceLevel<2)||!current||current.length>128)
      return error("forbidden","Confirm the change with your current sign-in details",403,requestId);
    const [account]=await sql\`select * from authn.lookup_login(\${ctx.email},\${ctx.tenantCode})\`;
    if(!account||account.disabled_at||account.status!=="active"||account.user_id!==ctx.userId||
       account.tenant_id!==ctx.tenantId||canonicalAppRole(account.role)!==ctx.role||
       !(await verifyPassword(current,account.password_salt,account.password_hash)))
      return error("forbidden","Confirm your current password",403,requestId);
    const [updated]=await tenantTx<any[]>(sql,ctx,tx=>[tx\`select public.staff_mfa_choice(\${body.enabled}::boolean) result\`]);
    return json(updated[0].result);
  }
`;
edit("routes",[
 ['import { db, tenantTx } from "./db";','import { db, tenantTx, canonicalAppRole } from "./db";'],
 ['import { sha256Hex } from "./crypto";','import { sha256Hex, verifyPassword } from "./crypto";'],
 [anchor,choice+anchor],
 ['if(ctx.assuranceLevel<2)return error("mfa_required","A verified MFA session is required to remove Senior High academic records"',
  'if(!(ctx.assuranceLevel>=(ctx.role==="principal"?1:2)))return error("mfa_required","A verified MFA session is required to remove Senior High academic records"']
]);
edit("ghana-standards",["inspect individual academic history","examination evidence"].map((phrase,i)=>{
 const check='if(ctx.assuranceLevel<2)\n      return error("mfa_required","Verified MFA is required '+(i?"for ":"to ")+phrase+'"';
 return [check,check.replace("ctx.assuranceLevel<2",'!(ctx.assuranceLevel>=(ctx.role==="principal"?1:2))')];
}));
edit("smart-push-enrollment",[
 ['if(!family&&request.method==="POST"&&!(ctx.assuranceLevel>=2))return error("mfa_required","Verify MFA to enable background reminders",403,requestId);',
  'if(!family&&request.method==="POST"&&(!teacherOnly(ctx)||!(ctx.assuranceLevel>=1)))return error("forbidden","Teacher sign-in required",403,requestId);']
]);
console.log("PASS: personal sign-in controls wired, existing administrative login checks retained");