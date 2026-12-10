import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

test("Teacher Library Chromium acceptance runs on supported Ubuntu image",()=>{
  const workflow=readFileSync(new URL("../.github/workflows/teacher-planning-library-ci.yml",import.meta.url),"utf8");
  const start=workflow.indexOf("  teacher-library-checks:");
  const install=workflow.indexOf("      - name: Install pinned Chromium browser test runtime",start);
  const remaining=workflow.slice(start);
  const nextJob=remaining.match(/\n  [a-zA-Z0-9_-]+:\s*\n/);
  const job=remaining.slice(0,nextJob?.index ?? undefined);
  assert(start>=0&&install>start,"Teacher Library job and browser installation must exist");
  assert.match(job,/runs-on: ubuntu-24\.04/);
  assert.doesNotMatch(job,/runs-on: ubuntu-latest/);
  assert.match(job,/npm install --no-save --ignore-scripts playwright@1\.65\.1/);
  assert.match(job,/npx playwright install --with-deps chromium/);
});
