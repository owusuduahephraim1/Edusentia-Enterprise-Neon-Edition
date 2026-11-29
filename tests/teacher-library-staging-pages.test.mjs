import test from "node:test";
import assert from "node:assert/strict";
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
