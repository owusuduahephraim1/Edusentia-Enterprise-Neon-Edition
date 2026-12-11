import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const flow=read(".github/workflows/sba-universal-owner-production-release.yml");
const schema=read("scripts/sba-universal-owner-schema-release.sh");
const attestation=read("scripts/sba-universal-owner-version-attestation.mjs");

test("Only repo owner may manually activate protected universal SBA release",()=>{
  assert.match(flow,/workflow_dispatch:/);
  assert.match(flow,/github\.event_name == 'workflow_dispatch'/);
  assert.match(flow,/github\.ref == 'refs\/heads\/main'/);
  assert.match(flow,/github\.actor == 'owusuduahephraim1'/);
  assert.match(flow,/github\.repository == 'owusuduahephraim1\/Edusentia-Enterprise-Neon-Edition'/);
  assert.match(flow,/inputs\.confirmation == 'AUTHORIZE_UNIVERSAL_FIVE_COLUMN_SBA_RELEASE'/);
  assert.match(flow,/name: paystack-live-verification/);
  assert.match(flow,/group: cloudflare-worker-production/);
  assert.doesNotMatch(flow,/\n  push:/);
});
test("Universal SBA source and serving Worker version are explicitly pinned",()=>{
  const sha="58a00548c5144a51ec7d781d0202f3c011b35258";
  const blob="f43d6e007a3ae8f13412b2cf673d2de3d09fab24";
  const pin="220b35c3-8db9-4cfa-8be0-00b8d825d41e";
  assert.ok(flow.includes(sha));
  assert.ok(flow.includes(blob));
  assert.match(flow,/ref: 1a8601922e5f58e7a23ae60ae9bd8895d695c65b/);
  assert.match(flow,/ref: d45e8f4b0d6e153cd41e9d85f630d2fe6325df76/);
  assert.ok(flow.includes(pin));
  assert.ok(attestation.includes(pin));
  assert.doesNotMatch(attestation,/student_public_aliases/);
});
test("School migration is additive and identity-gated, marks are hash-checked",()=>{
  const productionBranch="br-billowing-sun-b5jctvmk";
  assert.ok(schema.includes(productionBranch));
  assert.ok(flow.includes(productionBranch));
  assert.match(schema,/attest_production_branch/);
  assert.match(flow,/sba-universal-neon-target\.mjs/);
  assert.match(schema,/edusentia_nis_000001/);
  assert.match(schema,/NIS-000001/);
  assert.match(schema,/edusentia_tenant_template/);
  assert.match(schema,/datallowconn::text/);
  assert.match(schema,/status='active'/);
  assert.match(schema,/database_state='isolated_ready'/);
  assert.match(schema,/BEFORE="\$\(fingerprint\)"/);
  assert.match(schema,/AFTER="\$\(fingerprint\)"/);
  assert.match(schema,/test "\$BEFORE" = "\$AFTER"/);
  assert.match(schema,/TRAP|trap cleanup EXIT/i);
  assert.match(schema,/alter database edusentia_tenant_template with allow_connections false/);
  assert.match(schema,/0105_universal_five_component_sba.sql/);
  assert.doesNotMatch(schema,/update\s+public\.(?:students|enrollments|student_reports|subject_results|assessment_score_entries)|delete\s+from\s+public\.(?:students|student_reports|subject_results|assessment_score_entries)/i);
});
test("Worker remains pinned to current payment, requires signed probes and rollback",()=>{
  for(const needle of [
    "payment-source/$file", "cmp candidate/worker/src/routes.ts",
    "source/scripts/nis-sba-payment-probe.mjs before",
    "source/scripts/nis-sba-payment-probe.mjs after",
    "sba-universal-owner-version-attestation.mjs prepare",
    "sba-universal-owner-version-attestation.mjs verify",
    "versions upload","versions deploy","rollback",
    "school-standardize", "status", "CLOUDFLARE_API_TOKEN"
  ]) assert.ok(flow.includes(needle),needle);
  assert.match(flow,/if \[ "\$status" != 401 \] && \[ "\$status" != 403 \]/);
  assert.doesNotMatch(flow,/PAYSTACK_MODE=live|BILLING_CHECKOUT_ENABLED=true|PAYSTACK_LIVE_APPROVED=true/);
});

test("Review-only Pages overlay runs after Worker, never before payment and tenant gates",()=>{
  assert.match(flow,/publish-approved-sba-frontend:/);
  assert.match(flow,/needs: \[release-qa, production\]/);
  assert.match(flow,/name: github-pages/);
  assert.match(flow,/pages: write/);
  assert.match(flow,/id-token: write/);
  assert.match(flow,/for file in sba-scores\.js index\.html service-worker\.js/);
  assert.match(flow,/ref: 58a00548c5144a51ec7d781d0202f3c011b35258/);
  assert.match(flow,/has_function_privilege\('edusentia_worker_runtime','public\.sba_standardize_school_scopes\(jsonb\)','execute'\)/);
  assert.match(flow,/sba_feature_sha:feature/);
  assert.match(flow,/sha256sum source\/frontend\/sba-scores\.js/);
  assert.match(flow,/sha256sum source\/frontend\/index\.html/);
  assert.match(flow,/sha256sum source\/frontend\/service-worker\.js/);
  assert.match(flow,/actions\/deploy-pages@v4/);
  assert.match(flow,/PASS: Reviewed five-column SBA UI published/);
});
