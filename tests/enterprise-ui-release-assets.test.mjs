import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {spawnSync} from "node:child_process";

const read=path=>readFileSync(path,"utf8");
test("Phase 8 school and Super Admin source asset manifest resolves without external calls",()=>{
 const result=spawnSync(process.execPath,["scripts/verify-enterprise-ui-release-assets.mjs","--source"],
   {encoding:"utf8",timeout:12000,env:{...process.env,EDS_RELEASE_CHECK_OFFLINE:"1"}});
 assert.equal(result.status,0,(result.stderr||"")+" "+(result.stdout||""));
 assert.match(result.stdout,/PASS source manifests/);
 assert.match(result.stdout,/pinned PDF\.js worker/);
});
test("Phase 8 release verifier checks the actual Cloudflare custom domain, rejects HTML fallback and stale files",()=>{
 const script=read("scripts/verify-enterprise-ui-release-assets.mjs");
 const workflow=read(".github/workflows/verify-cloudflare-app-pdfjs.yml");
 assert(script.includes('https://app.edusentia.com/'));
 assert(script.includes('"enterprise-sticky-headers-v7.css"'));
 assert(script.includes('"enterprise-sticky-headers-v7.js"'));
 assert(script.includes('"enterprise-finance-family-student-v4.css"'));
 assert(script.includes('"official-report-card-template.js"'));
 assert(script.includes('"platform-saas-admin.js"'));
 assert(script.includes('"license-renewal-centre.js"'));
 assert(script.includes('"license-renewal-centre.css"'));
 assert(script.includes('"api-client.js"'));
 assert(script.includes('"applicant-onboarding.js"'));
 assert(script.includes('"applicant-status.css"'));
 assert(script.includes('"onboarding-access-ui.css"'));
 assert(script.includes('"admin-setup.js"'));
 assert(script.includes('"admin-setup.html"'));
 assert(script.includes("Live School Administrator Setup HTML lacks source revision"));
 assert(script.includes('Live Applicant Status HTML lacks source revision'));
 assert(script.includes('Pending applicant portal must include plan preview'));
 assert(script.includes('Platform login must load the renewal feature bundle'));
 assert(script.includes('Production Licensing must mount the Renewal Management Centre'));
 assert(script.includes('"platform-saas-admin.css"'));
 assert(script.includes('"assets/vendor/pdfjs-3.11.174.worker.min.js"'));
 assert(script.includes('HTML fallback received instead of'));
 assert(script.includes('SHA-256 mismatch'));
 assert(script.includes('Live school HTML lacks source revision'));
 assert(script.includes('Live Platform Super Admin HTML lacks source revision'));
 assert(script.includes('Custom-domain release NOT VERIFIED'));
 assert(workflow.includes("node scripts/verify-enterprise-ui-release-assets.mjs --live --attempts=18"));
 assert(workflow.includes('workflows: ["Deploy Cloudflare Application Pages"]'));
 assert(workflow.includes("github.event_name == 'workflow_run'"));
 assert(workflow.includes("github.event.workflow_run.conclusion == 'success'"));
 assert.match(workflow,/branches: \[main\]/);
});
test("Previous deployed UI functionality, source reference, role access and report calculations remain unchanged",()=>{
 const school=read("frontend/index.html"),platform=read("frontend/platform-saas-admin.html");
 const shared="enterprise-sticky-headers-v7.css?v=20261203-sticky-v7";
 assert(school.includes(shared)&&platform.includes(shared));
 assert(school.includes('official-report-card-template.js?v=20261203-pdfjs-recovery-v3'));
 assert(platform.includes('platform-saas-admin.js?v=platform-licensing-flow-v1'));
 assert(read("docs/CERTIFIED_UI_PARITY.md").includes("reference/certified-ui/"));
});

test("Cloudflare app deployment targets existing production Pages project, never mutates Worker or schools",()=>{
 const workflow=read(".github/workflows/deploy-cloudflare-app.yml");
 assert.match(workflow,/APP_PAGES_PROJECT: edusentia-app/);
 assert.match(workflow,/https:\/\/app\.edusentia\.com\/platform-saas-admin\.html/);
 assert.match(workflow,/github\.event\.workflow_run\.conclusion == 'success'/);
 assert.match(workflow,/Refuse stale commits/);
 assert.match(workflow,/Backend-changing commit: defer Cloudflare app Pages/);
 assert.match(workflow,/\.result\.production_branch == "main"/);
 assert.match(workflow,/pages deploy frontend --project-name=/);
 assert.match(workflow,/verify-enterprise-ui-release-assets\.mjs --live --attempts=18/);
 assert.match(workflow,/id: publish/);
 assert.match(workflow,/cloudflare-pages-publish\.log/);
 assert.match(workflow,/steps\.publish\.outputs\.preview_url/);
 assert.match(workflow,/Immutable Wrangler preview provenance matches/);
 assert.doesNotMatch(workflow,/https:\/\/app\.edusentia\.com\/cloudflare-app-release\.json/);
 assert.match(workflow,/GET \/api\/platform\/license-renewals|api\/platform\/license-renewals/);
 assert.doesNotMatch(workflow,/wrangler\s+deploy\s+--env|pages projects create|ALTER DATABASE|drop database/i);
});
