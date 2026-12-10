import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const workflow=readFileSync(new URL("../.github/workflows/nipe-billing-only-worker-candidate.yml",import.meta.url),"utf8");
const pilot=readFileSync(new URL("../worker/src/subscription-billing.ts",import.meta.url),"utf8");
const cfg=JSON.parse(readFileSync(new URL("../worker/wrangler.jsonc",import.meta.url),"utf8"));

test("isolated Worker candidate is tied to the last real successful production Worker commit",()=>{
  assert.match(workflow,/ref: 1a8601922e5f58e7a23ae60ae9bd8895d695c65b/);
  assert.match(workflow,/test "\$\(git -C candidate rev-parse HEAD\)" = 1a8601922e5f58e7a23ae60ae9bd8895d695c65b/);
  assert.match(workflow,/git -C source rev-parse HEAD/);
  assert.match(workflow,/\$GITHUB_SHA/);
  assert.match(workflow,/git -C candidate diff --name-only -- worker/);
  assert.match(workflow,/if \[ "\$changed" != "\$expected" \]/);
});
test("only explicit reviewed payment code and types enter candidate; no alias code",()=>{
  const copies=workflow.split("\n").map(x=>x.trim())
    .filter(x=>x.startsWith("cp source/worker/"));
  assert.deepEqual(copies,[
    "cp source/worker/src/subscription-billing.ts candidate/worker/src/subscription-billing.ts",
    "cp source/worker/src/types.ts candidate/worker/src/types.ts",
    "cp source/worker/wrangler.jsonc candidate/worker/wrangler.jsonc"
  ]);
  assert.match(workflow,/test ! -f candidate\/database\/reference-compat\/0102_/);
  assert.match(workflow,/test ! -f candidate\/database\/reference-compat\/0103_/);
  assert.match(workflow,/test ! -f candidate\/database\/reference-compat\/0104_/);
  assert.match(workflow,/grep -R -Fq 'student_public_aliases' candidate\/worker\/src/);
  assert.match(workflow,/grep -R -Fq 'student_public_alias_sequences' candidate\/worker\/src/);
});
test("CI cannot write Cloudflare, access production secrets or initialize Paystack",()=>{
  assert.match(workflow,/permissions:\s+contents: read/);
  assert.match(workflow,/npx wrangler deploy --dry-run/);
  assert.doesNotMatch(workflow,/CLOUDFLARE_API_TOKEN:|NEON_DATABASE_URL:|PAYSTACK_SECRET_KEY:|wrangler secret put|curl .*api\.paystack\.co/);
  assert.match(workflow,/source and regression unit tests/);
  assert.match(workflow,/Bundle the isolated production candidate without uploading or deploying/);
});
test("both repo source and copied candidate remain fail-closed until a separately controlled activation",()=>{
  for(const [name,expected] of Object.entries({
    BILLING_CHECKOUT_ENABLED:"false",
    PAYSTACK_MODE:"disabled",
    PAYSTACK_LIVE_APPROVED:"false",
    PAYSTACK_WEBHOOK_SIGNING_MODE:"disabled",
    PAYSTACK_LIVE_PILOT_SCOPE:"disabled",
    PAYSTACK_LIVE_PILOT_EXPIRES_AT:""
  }))assert.equal(cfg.vars[name],expected,name);
  assert.match(pilot,/env\.PAYSTACK_LIVE_PILOT_SCOPE==="nis-enterprise-term-ghs2-v1"/);
  assert.match(pilot,/planCode!=="enterprise"\|\|periodType!=="academic_term"/);
  assert.match(pilot,/amount!==200\|\|currency!=="GHS"/);
});
