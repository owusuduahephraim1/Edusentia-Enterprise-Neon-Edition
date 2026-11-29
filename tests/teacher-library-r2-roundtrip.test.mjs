import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const source=fs.readFileSync(".github/workflows/teacher-library-r2-roundtrip.yml","utf8");

test("remote R2 QA requires same-repository owner PR or confirmed manual dispatch",()=>{
  assert.match(source,/environment: teacher-library-staging/);
  assert.match(source,/github\.event\.pull_request\.head\.repo\.full_name == github\.repository/);
  assert.match(source,/github\.head_ref == 'feature\/teacher-planning-library-20261128'/);
  assert.match(source,/github\.repository_owner == 'owusuduahephraim1'/);
  assert.match(source,/confirm_synthetic_staging_write_delete == true/);
  assert.match(source,/vars\.TEACHER_STAGING_R2_PR_ENABLED == 'true'/);
  assert.match(source,/secrets\.TEACHER_STAGING_CF_API_TOKEN/);
  assert.match(source,/secrets\.TEACHER_STAGING_CF_ACCOUNT_ID/);
  assert.doesNotMatch(source,/pull_request_target:/);
  assert.doesNotMatch(source,/secrets\.CLOUDFLARE_API_TOKEN/);
});

test("remote R2 smoke uses only staging bucket, checks exact byte match and deletes test object",()=>{
  assert.match(source,/OBJECT="edusentia-teacher-library-staging\/qa\/teacher-library\/ci-roundtrip-/);
  assert.match(source,/wrangler r2 bucket info edusentia-teacher-library-staging --json/);
  assert.match(source,/wrangler r2 object put "\$OBJECT"/);
  assert.match(source,/wrangler r2 object get "\$OBJECT"/);
  assert.match(source,/cmp "\$INPUT_FILE" "\$OUTPUT_FILE"/);
  assert.match(source,/wrangler r2 object delete "\$OBJECT" --remote --force/);
  assert.match(source,/trap cleanup EXIT/);
  assert.match(source,/Deleted staging object remains retrievable/);
  assert.doesNotMatch(source,/wrangler r2 bucket create|wrangler deploy|wrangler pages deploy|wrangler secret put/);
  assert.doesNotMatch(source,/https:\/\/api\.edusentia\.com/);
});
