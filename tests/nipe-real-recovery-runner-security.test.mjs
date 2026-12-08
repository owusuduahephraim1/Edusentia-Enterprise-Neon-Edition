import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const workflow=readFileSync(".github/workflows/nipe-real-isolated-recovery.yml","utf8");
const r2=readFileSync("scripts/nipe-real-isolated-r2-restore.mjs","utf8");

test("no permanent public-repo self-hosted recovery runner or unreviewed PR execution",()=>{
 assert.match(workflow,/runs-on: ubuntu-24\.04/);
 assert.doesNotMatch(workflow,/runs-on:\s*\[self-hosted/);
 assert.match(workflow,/github\.ref == 'refs\/heads\/main'/);
 assert.match(workflow,/github\.event_name == 'workflow_dispatch'/);
 assert.match(workflow,/name: nipe-production-recovery/);
 assert.match(workflow,/permissions:\s*\n\s+contents: read/);
 assert.doesNotMatch(workflow,/\n  push:|\n  pull_request:|\n  schedule:/);
});
test("authorization for GitHub processing of private school data is explicit",()=>{
 assert.match(workflow,/NIS_PRIVATE_DATA_PROCESSING_APPROVED:/);
 assert.match(workflow,/test "\$NIS_PRIVATE_DATA_PROCESSING_APPROVED" = "true"/);
 assert.match(workflow,/secrets.NIS_PRODUCTION_SOURCE_URL/);
});
test("isolated private R2 copies preserve production database object keys",()=>{
 assert.match(r2,/return sourceKey;/);
 assert.match(r2,/const outPrefix=prefix;/);
 assert.match(r2,/target\.prefixHasObjects\("tenants\/"\+env\.NIS_RECOVERY_TENANT_ID\+"\/"\)/);
 assert.doesNotMatch(r2,/return "isolated-recovery\/"\+runId/);
});
