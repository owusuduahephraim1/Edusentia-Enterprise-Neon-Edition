import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const load=p=>readFileSync(p,"utf8");

test("source-only student alias merge cannot automatically mutate production tenants",()=>{
  const workflow=load(".github/workflows/deploy-worker.yml");
  const gate=workflow.indexOf("  student_alias_activation_gate:");
  const deploy=workflow.indexOf("\n  deploy:");
  assert(gate>0&&deploy>gate,"An explicit release gate must precede the production deploy job");
  assert.match(workflow,/STUDENT_ALIAS_PRODUCTION_RELEASE_APPROVED: \$\{\{ vars\.STUDENT_ALIAS_PRODUCTION_RELEASE_APPROVED \}\}/);
  assert.match(workflow,/test "\$STUDENT_ALIAS_PRODUCTION_RELEASE_APPROVED" != true/);
  assert.match(workflow,/echo 'ready=false' >> "\$GITHUB_OUTPUT"/);
  assert.match(workflow,/Student alias production activation is not certified/);
  assert.match(workflow,/exit 1/,"A blocked Worker workflow must fail so Cloudflare Pages workflow_run cannot publish unmatched frontend assets");
  assert.match(workflow,/needs: student_alias_activation_gate/);
  assert.match(workflow,/if: needs\.student_alias_activation_gate\.outputs\.ready == 'true'/);
  assert.match(workflow,/Production Worker, template, tenant migrations and R2 writes are skipped/);
});

test("permanent admissions and the independently verified compact mobile header coexist",()=>{
  const school=load("frontend/index.html");
  const offline=load("frontend/service-worker.js");
  const verify=load("scripts/verify-enterprise-ui-release-assets.mjs");
  const css=load("frontend/enterprise-sticky-headers-v8.css");
  const student="20261210-short-alias-v1";
  const mobile="20261210-mobile-compact-v1";
  for(const body of [school,offline]){
    assert(body.includes(student),"New student admission assets must remain versioned");
    assert(body.includes(mobile),"Previously approved mobile banner CSS must not be reverted");
  }
  assert(verify.includes(mobile),"Real Cloudflare Pages release checker must assert the mobile CSS version");
  assert(verify.includes(student),"Real Cloudflare Pages release checker must assert the student assets");
  assert.match(css, /flex-direction:row;/,"Compact blue mobile header must remain row-oriented");
  assert.match(offline, /const CACHE = "edusentia-neon-v58-short-student-aliases-v1";/);
});
