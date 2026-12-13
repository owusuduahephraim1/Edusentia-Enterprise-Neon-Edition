import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const workflow=readFileSync(new URL("../.github/workflows/report-approval-production-release.yml",import.meta.url),"utf8");

test("protected school app frontend release occurs only after owner-protected Worker release",()=>{
  const start=workflow.indexOf("\n  cloudflare-app-release:");
  assert.ok(start>0,"Cloudflare app release job must be defined");
  const job=workflow.slice(start);
  for(const required of [
    "needs: owner-release",
    "needs.owner-release.result == 'success'",
    "github.event_name == 'workflow_dispatch'",
    "github.actor == 'owusuduahephraim1'",
    "github.triggering_actor == github.actor",
    "github.ref == 'refs/heads/main'",
    "AUTHORIZE_OPTIONAL_REPORT_APPROVAL_RELEASE",
    "name: edusentia-app-production",
    "APP_PAGES_PROJECT: edusentia-app",
    "pages deploy frontend",
    "--project-name=\"$APP_PAGES_PROJECT\" --branch=main",
    "verify-enterprise-ui-release-assets.mjs --live",
    "frontend/cloudflare-app-release.json",
    "x.commit_sha!==process.env.GITHUB_SHA"
  ]) assert.ok(job.includes(required),"Protected app release must include "+required);
});

test("GitHub Pages and Cloudflare app release both depend on successful protected Worker",()=>{
  for(const jobName of ["pages-release:","cloudflare-app-release:"]){
    const start=workflow.indexOf("\n  "+jobName);
    assert.ok(start>0,jobName+" missing");
    const remainder=workflow.slice(start+1);
    const next=remainder.slice(2).search(/\n  [a-z][a-z0-9-]*:/);
    const job=next<0?remainder:remainder.slice(0,next+2);
    assert.ok(job.includes("needs: owner-release"),jobName+" must depend on owner Worker release");
  }
});

test("manual dispatch cannot report successful synthetic acceptance on wrong owner or confirmation",()=>{
  assert.ok(workflow.includes("Require the exact owner and explicit confirmation for ANY manual dispatch"));
  assert.ok(workflow.includes('test "$GITHUB_TRIGGERING_ACTOR" = "$GITHUB_ACTOR"'));
  assert.ok(workflow.includes('test "$APPROVAL" = AUTHORIZE_OPTIONAL_REPORT_APPROVAL_RELEASE'));
});
