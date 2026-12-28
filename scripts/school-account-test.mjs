import fs from "node:fs";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
const ts=createRequire(process.cwd()+"/worker/package.json")("typescript");
const src=fs.readFileSync("worker/src/routes.ts","utf8");
const part=src.slice(src.indexOf('  if(p==="/api/security/my-password"'),src.indexOf('  if(p==="/api/security/personal-mfa"'));
assert.ok(part.includes('neon_identity_reset_password'));
assert.ok(part.includes('s.revoked_at is null')&&part.includes('u.password_hash='));
const js=ts.transpile(part.replace('await import("./crypto")','cryptoMock'),{target:ts.ScriptTarget.ES2022});
let calls=0;
const invoke=new Function("ctx","request","sql","tenantTx",`return (async()=>{
 const p="/api/security/my-password",method="POST",requestId="test",env={};
 const verifyPassword=async v=>v==="old-value",readJson=async r=>r,canonicalAppRole=v=>v;
 const error=(code,msg,status)=>status,json=()=>new Response(),clearCookie=()=>"expired";
 const cryptoMock={passwordHash:async()=>({hash:"hash",salt:"salt",algorithm:"test"})};
 ${js}
})()`);
const ctx={role:"principal",userId:"a",tenantId:"t",assuranceLevel:1};
const account={role:"principal",user_id:"a",tenant_id:"t",status:"active"};
const body={current:"old-value",next:"new-value"};
const tx=async(sql,c,build)=>{calls++;assert.equal(build(()=>({})).length,2);return [[],[{id:1}]]};
for(const [patch,status] of [[{current:"bad"},403],[{next:"short"},422],[{next:"old-value"},422],[{userId:"b"},422]])
 assert.equal(await invoke(ctx,{...body,...patch},async()=>[account],tx),status);
for(const patch of [{user_id:"b"},{tenant_id:"z"},{status:"inactive"},{disabled_at:"today"},{mfa_required:true},{role:"student"}])
 assert.equal(await invoke(ctx,body,async()=>[{...account,...patch}],tx),403);
assert.equal(calls,0);
for(const role of ["student","class_teacher","accountant","system_admin","principal"]){
 const response=await invoke({...ctx,role,assuranceLevel:2},body,async()=>[{...account,role}],tx);
 assert.equal(response.headers.get("set-cookie"),"expired");
}
assert.equal(calls,5);
console.log("PASS scoped school password validation, role checks, session revocation response");

