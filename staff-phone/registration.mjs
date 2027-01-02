// Run after the last role overlay, against the exact source used for the live fingerprint.
import fs from 'node:fs';
import assert from 'node:assert/strict';
const path='worker/src/smart-push-enrollment.ts';
const source=fs.readFileSync(path,'utf8');
const old='if(!family&&request.method==="POST"&&(!teacherOnly(ctx)||!(ctx.assuranceLevel>=1)))return error("forbidden","Teacher sign-in required",403,requestId);';
assert.equal(source.split(old).length,2,'Unexpected device registration policy');
assert.ok(source.includes('if(!staff&&!teacherOnly(ctx)&&!(active&&family))'));
const policy=`if(staff && (request.method==="POST" || request.method==="PUT") && !(ctx.assuranceLevel>=2))
    return error("mfa_required","Verify MFA to save staff phone alerts",403,requestId);
  if(!staff&&!family&&request.method==="POST"&&(!teacherOnly(ctx)||!(ctx.assuranceLevel>=1)))
    return error("forbidden","Teacher sign-in required",403,requestId);`;
fs.writeFileSync(path,source.replace(old,()=>policy));
