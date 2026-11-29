import test from "node:test";
import assert from "node:assert/strict";
import fsModule from "node:fs";
import {STAGING_PAGES_BRANCH,STAGING_PAGES_PROJECT,STAGING_PAGES_URL,verifyStagingPagesProject}
  from "../scripts/verify-teacher-staging-pages.mjs";
const stub=()=>({
  success:true,
  result:{name:STAGING_PAGES_PROJECT,production_branch:STAGING_PAGES_BRANCH,
    subdomain:"edusentia-library-staging.pages.dev"}
});
test("Pages staging gate accepts the existing exact dedicated staging project",()=>{
  const r=verifyStagingPagesProject(stub());
  assert.equal(r.url,STAGING_PAGES_URL);
  assert.equal(r.branch,"teacher-library-staging");
});
test("Pages staging refuses production and arbitrary preview target identities",()=>{
  for(const mutate of [
    s=>s.result.name="edusentia-app",
    s=>s.result.name="other-project",
    s=>s.result.production_branch="main",
    s=>s.result.production_branch="production",
    s=>s.result.subdomain="edusentia-app.pages.dev",
    s=>s.success=false,
    s=>delete s.result
  ]){
    const x=stub();mutate(x);
    assert.throws(()=>verifyStagingPagesProject(x));
  }
});

test("staging workflow verifies Pages/R2 and synthetic-only Neon before any remote deployment",()=>{
  const fs=fsModule;
  const workflow=fs.readFileSync(".github/workflows/teacher-library-staging.yml","utf8");
  const safety=workflow.indexOf("node scripts/verify-teacher-staging-data.mjs");
  const r2=workflow.indexOf("wrangler r2 bucket info edusentia-teacher-library-staging");
  const project=workflow.indexOf("node scripts/verify-teacher-staging-pages.mjs");
  const worker=workflow.indexOf("wrangler deploy --env staging --secrets-file");
  const pages=workflow.indexOf("wrangler pages deploy frontend");
  assert.ok(safety>0&&r2>safety&&project>r2&&worker>project&&pages>worker);
  assert.match(workflow,/--project-name edusentia-library-staging --branch teacher-library-staging/);
  assert.doesNotMatch(workflow,/wrangler pages project create|wrangler r2 bucket create/);
  assert.match(workflow,/cmp frontend\/config\.js/);
});
