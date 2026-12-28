// Apply after reconstructing the attested production Worker. No changes to sign-in or MFA policy.
import fs from "node:fs";
import assert from "node:assert/strict";
const path="worker/src/routes.ts";
const src=fs.readFileSync(path,"utf8");
const anchor='  if(p==="/api/security/personal-mfa"&&(method==="GET"||method==="POST")){';
assert.equal(src.split(anchor).length,2);
assert(src.indexOf(anchor)>src.indexOf('if(passwordChangeRequired'));
assert(src.includes("verifyPassword")&&src.includes("canonicalAppRole"));
const route=`
  if(p==="/api/security/my-password"&&method==="POST"){
    if(!(ctx.assuranceLevel>=1)||ctx.role==="platform_super_admin"||ctx.role==="parent_guardian")
      return error("forbidden","School staff or student session required",403,requestId);
    const body=await readJson<Record<string,unknown>>(request);
    const current=typeof body?.current==="string"?body.current:"";
    const next=typeof body?.next==="string"?body.next:"";
    if(!current||current.length>128||next===current||next.length<8||next.length>128||
       Object.keys(body).some(k=>k!=="current"&&k!=="next"))
      return error("invalid_password","Enter your current password and a different password of 8 to 128 characters.",422,requestId);
    const [account]=await sql\`select * from authn.lookup_login(\${ctx.email},\${ctx.tenantCode})\`;
    if(!account||account.disabled_at||account.status!=="active"||account.user_id!==ctx.userId||
       account.tenant_id!==ctx.tenantId||canonicalAppRole(account.role)!==ctx.role||
       (account.mfa_required&&ctx.assuranceLevel<2)||
       !(await verifyPassword(current,account.password_salt,account.password_hash)))
      return error("denied","Confirm your current password",403,requestId);
    const {passwordHash}=await import("./crypto");
    const credential=await passwordHash(next);
    // Serialize changes for this account, recheck the credential and session after waiting.
    // Both the audited self-reset and revocation must commit or roll back together.
    const [,changes]=await tenantTx<any[]>(sql,ctx,tx=>[
      tx\`select pg_advisory_xact_lock(hashtextextended(\${ctx.userId}::text,0))\`,
      tx\`with changed as materialized (
        select public.neon_identity_reset_password(
          \${ctx.userId}::uuid,\${ctx.tenantId}::uuid,\${ctx.userId}::uuid,
          \${credential.hash},\${credential.salt},\${credential.algorithm},false
        ) as ok where exists (
          select 1 from authn.lookup_login(\${ctx.email},\${ctx.tenantCode}) u
          join authn.sessions s on s.user_id=u.user_id and s.tenant_id=u.tenant_id
          where s.id=\${ctx.sessionId}::uuid and s.revoked_at is null and s.expires_at>now()
            and u.tenant_id=\${ctx.tenantId}::uuid and u.user_id=\${ctx.userId}::uuid
            and u.disabled_at is null and u.status='active' and u.role=\${account.role}
            and u.password_hash=\${account.password_hash}
            and (not u.mfa_required or s.assurance_level>=2)
        )
      )
      update authn.sessions set revoked_at=now()
      where tenant_id=\${ctx.tenantId}::uuid and user_id=\${ctx.userId}::uuid
        and revoked_at is null and (select ok from changed) is true returning id\`
    ]);
    if(!changes.length)return error("denied","Sign in again to change your password",403,requestId);
    const response=json({ok:true,password_reset:true});
    response.headers.append("set-cookie",clearCookie(env));
    return response;
  }
`;
fs.writeFileSync(path,src.replace(anchor,()=>route+anchor));

