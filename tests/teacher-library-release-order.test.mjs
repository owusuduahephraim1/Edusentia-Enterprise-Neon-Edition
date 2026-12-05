import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const prod=fs.readFileSync(".github/workflows/deploy-worker.yml","utf8");
const pages=fs.readFileSync(".github/workflows/deploy-pages.yml","utf8");
const ci=fs.readFileSync(".github/workflows/teacher-planning-library-ci.yml","utf8");
const find=s=>prod.indexOf(s);
test("production migration and verification must precede Worker secrets and deployment",()=>{
  const backupPreflight=find("node scripts/verify-teacher-production-backup-readiness.mjs");
  const master=find("bash database/install-master.sh");
  const template=find("bash database/tenant-template/install.sh");
  const tenants=find("bash scripts/update-isolated-operational-tenants.sh");
  const guard=find("node scripts/verify-teacher-production-readiness.mjs");
  const verifiedSecrets=find("node ../scripts/verify-worker-secret-bindings.mjs");
  const deploy=find("npx wrangler deploy --experimental-provision=false --experimental-auto-create=false 2>&1");
  assert.ok(verifiedSecrets>0&&verifiedSecrets<backupPreflight&&backupPreflight<master);
  assert.ok(master>0&&template>master&&tenants>template&&guard>tenants);
  assert.ok(deploy>guard);
  assert.doesNotMatch(prod,/npx wrangler secret put/);
  assert.doesNotMatch(prod,/alter role edusentia_worker_login login password/i);
  assert.doesNotMatch(prod,/alter role edusentia_provisioner_login login password/i);
  assert.equal((prod.match(/npx wrangler deploy --experimental-provision=false --experimental-auto-create=false 2>&1/g)||[]).length,1);
  assert.match(prod,/--experimental-provision=false --experimental-auto-create=false/);
  assert.doesNotMatch(prod,/Create initial Worker deployment|wrangler r2 bucket create/);
  assert.match(prod,/Ensure private R2 bucket and verify existing production Cloudflare Worker/);
});
test("production verification refuses unpublished worker route and tenant schema",()=>{
  assert.match(pages,/verify-teacher-production-readiness\.mjs/);
  assert.match(pages,/api\/teaching-library\/context/);
  assert.match(pages,/\[ "\$code" != 401 \]/);
  assert.match(pages,/NEON_PRODUCTION_MASTER_URL:/);
  assert.match(pages,/workflow_run:/);
  assert.match(pages,/github\.event\.workflow_run\.conclusion == 'success'/);
  assert.match(pages,/Backend-changing push: Pages will deploy after the Worker workflow succeeds/);
});
test("CI always verifies real synthetic PostgreSQL migrations and local R2",()=>{
  assert.match(ci,/teacher-library-postgres-integration:/);
  assert.match(ci,/postgres:17-alpine/);
  assert.match(ci,/teacher-library-postgres-rpc-test\.sql/);
  assert.match(ci,/teacher-library-free-local-smoke\.mjs/);
});

test("Pages never publishes backend-affecting merge before the Worker, even with pipefail",()=>{
  assert.match(pages,/changed_files="\$\(git diff --name-only/);
  assert.match(pages,/grep -Eq '[^']*worker\//);
  assert.match(pages,/<<< "\$changed_files"/);
  assert.doesNotMatch(pages,/if git diff --name-only "\$base" "\$GITHUB_SHA" \|/);
  assert.match(pages,/Backend-changing push: Pages will deploy after the Worker workflow succeeds/);
});
