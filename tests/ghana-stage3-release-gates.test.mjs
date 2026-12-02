import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  GHANA_STAGE3_VERIFIER,verifyGhanaProductionReadiness
} from "../scripts/verify-ghana-production-readiness.mjs";

const prod=fs.readFileSync(".github/workflows/deploy-worker.yml","utf8");
const installer=fs.readFileSync("database/reference-compat/install-operational-parity.sh","utf8");
const master="postgresql://edusentia_runtime:synthetic-ci-only@ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech/edusentia";
const dbs=["edusentia_nis_000001","edusentia_wwm_000003"];

function mock(failDb=""){
  const visits=[];
  const run=(url,sql,isFile=false)=>{
    const name=url.pathname.slice(1);
    visits.push({name,sql,isFile});
    if(sql.includes("current_database()"))return "1";
    if(sql.includes("from platform.tenant_control"))
      return "NIS-000001|"+dbs[0]+"\nWWM-000003|"+dbs[1];
    if(isFile&&sql===GHANA_STAGE3_VERIFIER){
      if(name===failDb)throw Error("Synthetic missing Stage 3 permission");
      return "Read-only Stage 3 checks passed";
    }
    throw Error("Unexpected SQL from Ghana Stage 3 verifier");
  };
  return {run,visits};
}

test("Ghana Stage 3 production verifier checks every approved isolated school",()=>{
  const q=mock();
  const r=verifyGhanaProductionReadiness({bootstrapUrl:master,run:q.run});
  assert.equal(r.checked,2);
  assert.deepEqual(q.visits.filter(x=>x.isFile).map(x=>x.name),dbs);
  assert.ok(q.visits.filter(x=>x.isFile).every(x=>x.sql===GHANA_STAGE3_VERIFIER));
  assert.match(GHANA_STAGE3_VERIFIER,/stage3-after-readonly\.sql$/);
});

test("Stage 3 verifier fails closed if any active school lacks the migration or ACL",()=>{
  const q=mock(dbs[1]);
  assert.throws(()=>verifyGhanaProductionReadiness({bootstrapUrl:master,run:q.run}),
    /Synthetic missing Stage 3 permission/);
  assert.throws(()=>verifyGhanaProductionReadiness({bootstrapUrl:"",run:q.run}));
});

test("production migration gates run in the correct order, with no extra Worker deploy",()=>{
  const backup=prod.indexOf("node scripts/verify-teacher-production-backup-readiness.mjs");
  const install=prod.indexOf("bash scripts/update-isolated-operational-tenants.sh");
  const teacher=prod.indexOf("node scripts/verify-teacher-production-readiness.mjs");
  const ghana=prod.indexOf("node scripts/verify-ghana-production-readiness.mjs");
  const deploy=prod.indexOf("npx wrangler deploy --experimental-provision=false --experimental-auto-create=false");
  assert.ok(backup>=0&&backup<install&&install<teacher&&teacher<ghana&&ghana<deploy);
  assert.match(prod,/scripts\/verify-ghana-production-readiness\.mjs/);
  assert.doesNotMatch(prod,/npx wrangler secret put/);
});

test("installer blocks schools before 0095 and verifies 0096 before Worker exposure",()=>{
  const before=installer.indexOf('verify-ghana-stage3-before-readonly.sql');
  const m95=installer.indexOf('reconcile_once_recorded "0095_ghana_candidate_local_history"');
  const m96=installer.indexOf('reconcile_once_recorded "0096_ghana_cass_evidence_register"');
  const after=installer.indexOf('verify-ghana-stage3-after-readonly.sql');
  const teacher=installer.indexOf('verify-teacher-library-readonly.sql');
  assert.ok(before>0&&before<m95&&m95<m96&&m96<after&&after<teacher);
  assert.match(installer,/GHANA_STAGE3_DATABASE.*select current_database/);
  assert.match(installer,/if \[ "\$GHANA_STAGE3_DATABASE" = "edusentia_tenant_template" \]; then/);
  assert.match(installer,/psql "\$TARGET_DATABASE_URL" -X -v ON_ERROR_STOP=1/);
  assert.match(installer,/app\.tenants/);
  assert.doesNotMatch(installer,/EDUSENTIA_SKIP_GHANA|GHANA_SKIP_PREFLIGHT/);
});


test("all Ghana school levels receive the official NaCCA 2026 regulatory reference",()=>{
  const worker=fs.readFileSync("worker/src/ghana-standards.ts","utf8");
  assert.match(worker,/nacca-regulations-2026/);
  assert.match(worker,/Regulations 2026 \(L\.I\. 2524\)/);
  assert.match(worker,/nacca\.gov\.gh\/ghanas-education-regulatory-bodies-national-council-for-curriculum-and-assessment-regulations-2026-l-i-2524/);
  assert.match(worker,/id:"nacca-regulations-2026"[^\n]+levels:\["KG","PRIMARY","JHS","SHS"\]/);
});


test("release postflight refuses missing school CASS policy and management activation guards",()=>{
  const post=fs.readFileSync("database/reference-compat/verify-ghana-stage3-after-readonly.sql","utf8");
  assert.match(post,/School CASS evidence pilot is not activated/);
  assert.match(post,/pg_get_functiondef\(to_regprocedure\(item\)\)/);
  assert.match(post,/policyReference/);
  assert.match(post,/approvalReference/);
  assert.match(post,/cassPilot/);
  assert.match(post,/begin transaction read only/);
});


test("Ghana authenticated staging can only deploy with a clean QA database and explicit opt-in",()=>{
  const w=fs.readFileSync(".github/workflows/teacher-library-staging.yml","utf8");
  const config=fs.readFileSync("scripts/verify-teacher-staging-config.mjs","utf8");
  const guard=fs.readFileSync("scripts/verify-teacher-staging-data.mjs","utf8");
  const seed=fs.readFileSync("tests/fixtures/ghana-stage3-staging-qa-learner.sql","utf8");
  const app=fs.readFileSync("scripts/ghana-stage3-staging-authenticated-smoke.mjs","utf8");
  assert.match(w,/vars\.GHANA_STAGE3_STAGING_PR_ENABLED == 'true'/);
  assert.match(w,/feature\/ghana-wassce-2027-evidence-audit/);
  assert.match(w,/GHANA_STAGE3_QA_WRITE_CONFIRMATION/);
  const check=w.indexOf("node scripts/verify-teacher-staging-data.mjs");
  const seeded=w.indexOf("-f tests/fixtures/ghana-stage3-staging-qa-learner.sql");
  const deployed=w.indexOf("npx wrangler deploy --env staging --secrets-file");
  const livePilot=w.indexOf("run: node scripts/ghana-stage3-staging-authenticated-smoke.mjs");
  assert.ok(check>0&&seeded>check&&deployed>seeded&&livePilot>deployed);
  assert.match(w,/verify-ghana-stage3-after-readonly\.sql/);
  assert.match(seed,/current_database\(\) !~ '\^edusentia_qa_/);
  assert.match(seed,/exists\(select 1 from public\.students\)/);
  assert.match(seed,/exists\(select 1 from app\.students\)/);
  assert.match(seed,/p\.mfa_required/);
  assert.match(seed,/authn\.users/);
  assert.match(seed,/insert into public\.students/);
  assert.match(app,/QA_CODE/);
  assert.match(app,/enableWrites!=="yes-qa-only"/);
  assert.match(app,/\/api\/auth\/mfa\/complete/);
  assert.match(app,/\/api\/ghana\/cass-evidence/);
  assert.match(app,/waec_portal_verified/);
  assert.match(config,/FORBIDDEN_HOSTS/);
  assert.match(guard,/Inherited staging database was not provably empty/);
  assert.doesNotMatch(w,/^\s+on:\s+push:/m);
});
