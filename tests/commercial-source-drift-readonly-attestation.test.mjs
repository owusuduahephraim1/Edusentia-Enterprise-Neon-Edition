import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {attest} from "../scripts/commercial-source-drift-readonly-attestation.mjs";

const source=readFileSync(new URL("../scripts/commercial-source-drift-readonly-attestation.mjs",import.meta.url),"utf8");
const builder=readFileSync(new URL("../scripts/platform-email-build-live-candidate.mjs",import.meta.url),"utf8");
const shallow=execFileSync("git",["rev-parse","--is-shallow-repository"],{encoding:"utf8"}).trim()==="true";
// Generic CI checks out a shallow tree and cannot see the pinned commercial
// commit. Historical attestations are mandatory in the separate checkout@v4
// job with fetch-depth:0; never treat missing history as source equivalence.
const historyTest=shallow?test.skip:test;

historyTest("the frozen baseline remains the exact existing owner-approved source",()=>{
  const r=attest(".");
  assert.equal(r.kind,"READ_ONLY_COMMERCIAL_SOURCE_ATTESTATION");
  assert.equal(r.pinnedCommercialCommit,"326208096b4e1c64b5bfd5cba79688e89216cc7c");
  assert.equal(r.sourceMatchesFrozenBaseline,false,
    "A source change that resolves this mismatch requires explicit new owner provenance review");
  assert.equal(r.disposition,"OWNER_PROTECTED_LIVE_SOURCE_REATTESTATION_REQUIRED");
  assert.equal(r.canDeploy,false);
  assert.equal(r.canChangeBilling,false);
  assert.equal(r.canChangeApplicant,false);
  assert.equal(r.cloudflareAccess,false);
  assert.equal(r.livePaymentAttempted,false);
  assert.equal(r.productionDataModified,false);
});

historyTest("identify only the real drift: newer billing source, unchanged applicant module",()=>{
  const r=attest(".");
  assert.deepEqual(r.files.map(x=>x.file),
    ["worker/src/subscription-billing.ts","worker/src/applicant-onboarding.ts"]);
  assert.deepEqual(r.files.map(x=>x.exactMatch),[false,true]);
  for(const f of r.files){
    assert.match(f.approvedBaselineSha256,/^[0-9a-f]{64}$/);
    assert.match(f.candidateSha256,/^[0-9a-f]{64}$/);
  }
  assert.notEqual(r.files[0].approvedBaselineSha256,r.files[0].candidateSha256);
  assert.equal(r.files[1].approvedBaselineSha256,r.files[1].candidateSha256);
});

test("this diagnostic never rewrites or overrides the commercial fail-closed gate",()=>{
  assert.match(builder,/if\(original!==updated\)fail\("PAYMENT_OR_APPLICANT_SOURCE_CHANGED"\)/);
  assert.match(source,/WORKTREE_PROTECTED_MODULE_MODIFIED/);
  assert.match(source,/SOURCE_IDENTICAL_ONLY_NOT_RELEASE_APPROVAL/);
  assert.match(source,/canDeploy:false/);
  assert.doesNotMatch(source,/\bwriteFileSync\b|\bfetch\(|\bhttps\.request\(|\bwrangler\b|\bPOST\b|process\.env\./);
});

historyTest("compare hash evidence, never emit billing code, source diff, or secrets",()=>{
  const data=JSON.stringify(attest("."));
  assert(!data.includes("sk_live_"));
  assert(!data.includes("BEGIN PRIVATE KEY"));
  assert(!data.includes("session_pepper"));
  assert(!data.includes("commercial_payment_token"));
});
