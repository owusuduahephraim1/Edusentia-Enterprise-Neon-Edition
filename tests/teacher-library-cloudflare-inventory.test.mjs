import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const source=fs.readFileSync(".github/workflows/teacher-library-cloudflare-inventory.yml","utf8");
test("Cloudflare inventory is manual or narrowly same-repository PR scoped and read-only",()=>{
  assert.match(source,/workflow_dispatch:/);
  assert.match(source,/pull_request:/);
  assert.match(source,/github\.event_name == 'pull_request'/);
  assert.match(source,/github\.event\.pull_request\.head\.repo\.full_name == github\.repository/);
  assert.match(source,/github\.head_ref == 'feature\/teacher-planning-library-20261128'/);
  assert.match(source,/'\.github\/workflows\/teacher-library-cloudflare-inventory\.yml'/);
  assert.doesNotMatch(source,/TEACHER_STAGING_INVENTORY_PR_ENABLED/);
  assert.match(source,/environment: teacher-library-staging/);
  assert.match(source,/confirm_read_only == true/);
  assert.match(source,/secrets\.TEACHER_STAGING_CF_API_TOKEN/);
  assert.match(source,/secrets\.TEACHER_STAGING_CF_ACCOUNT_ID/);
  assert.doesNotMatch(source,/pull_request_target:/);
});
test("inventory only reads exact isolated staging resources and never deploys or provisions",()=>{
  assert.match(source,/wrangler r2 bucket info edusentia-teacher-library-staging --json/);
  assert.match(source,/pages\/projects\/edusentia-library-staging/);
  assert.match(source,/workers\/scripts\/edusentia-enterprise-neon-api-staging\/settings/);
  assert.match(source,/verify-teacher-staging-pages\.mjs/);
  assert.doesNotMatch(source,/npx wrangler deploy|npx wrangler pages deploy|wrangler r2 bucket create|pages project create|wrangler secret put/);
  assert.doesNotMatch(source,/https:\/\/api\.edusentia\.com/);
  assert.match(source,/Resources found\. This does not prove synthetic-only Neon/);
});
