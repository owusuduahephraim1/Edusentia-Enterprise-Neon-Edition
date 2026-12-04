import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const read=(path)=>readFileSync(path,"utf8");
const bootstrap=read("scripts/paystack-qa-identity-provision.mjs");
const workflow=read(".github/workflows/paystack-qa-identities-bootstrap.yml");
const identity=read("worker/src/identity-admin.ts");
const routes=read("worker/src/routes.ts");
const roleForm=read("frontend/tenant-user-access-linkage-v4.js");
const tracker=read("docs/EDUSENTIA_SUBSCRIPTION_RELEASE_TRACKER.md");

test("Synthetic QA bootstrap provisions only the MFA-required School Administrator",()=>{
  assert.match(bootstrap,/PAYSTACK_QA_ADMIN_PASSWORD/);
  assert.match(bootstrap,/qa\.admin@example\.test/);
  assert.match(bootstrap,/\${TENANT_ID}::uuid,\${ADMIN_ID}::uuid,'system_admin','active',true/);
  assert.match(bootstrap,/Number\(result\.users\)!==1/);
  assert.match(bootstrap,/Number\(result\.teacher_records\)!==0/);
  assert.match(bootstrap,/Number\(result\.assignments\)!==0/);
  assert.doesNotMatch(bootstrap,/TEACHER_ID|TEACHER_RECORD_ID|qa\.teacher@example\.test/);
  assert.doesNotMatch(bootstrap,/insert into public\.teachers/i);
  assert.doesNotMatch(bootstrap,/insert into public\.class_subjects/i);
  assert.doesNotMatch(bootstrap,/insert into public\.user_class_access/i);
});

test("Protected bootstrap never requires or exposes a Teacher password",()=>{
  assert.match(workflow,/PAYSTACK_QA_ADMIN_PASSWORD/);
  assert.doesNotMatch(workflow,/secrets\.PAYSTACK_QA_TEACHER_PASSWORD/);
  assert.match(workflow,/only/i);
  assert.match(bootstrap,/Teacher bootstrap secret is prohibited/);
});

test("Real Teacher creation remains MFA-restricted and licence-aware",()=>{
  assert.match(identity,/if\(ctx\.role!=="system_admin"\)/);
  assert.match(identity,/if\(ctx\.assuranceLevel<2\)/);
  assert.match(identity,/await ensureWritable\(sql,ctx\)/);
  assert.match(identity,/if\(action==="create"\)return createIdentity\(env,sql,ctx,payload\)/);
  assert.match(identity,/public\.neon_identity_create_auth_user/);
  assert.match(identity,/public\.admin_apply_user_bundle/);
  assert.match(routes,/admin-user-management\|directory-user-management/);
  assert.match(roleForm,/selectedRole === "class_teacher" \|\| selectedRole === "subject_teacher"/);
});

test("Admin-created Teacher acceptance explicitly occurs only after paid licence activation",()=>{
  assert.match(tracker,/after a valid authorized paid licence has been redeemed/i);
  assert.match(tracker,/School User Management/);
  assert.match(tracker,/NOT yet operational|not yet operational/);
  assert.match(tracker,/Teacher credentials must originate/);
});
