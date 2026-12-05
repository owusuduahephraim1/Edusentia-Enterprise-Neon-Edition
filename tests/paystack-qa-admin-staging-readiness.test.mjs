import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {assertAdminStagingState,checkQaAdminStaging,MASTER_SQL,TENANT_SQL}
  from "../scripts/paystack-qa-admin-staging-identity-check.mjs";

const master="1|1|0|0";
const tenant="1|1|1|1|0|0|0|1|1";
const auditorUrl="postgresql://edusentia_qa_auditor:synthetic-only-test@ep-dark-band-bebb71rp.c-9.us-east-2.aws.neon.tech/edusentia?sslmode=require";

test("QA staging auditor allows exactly one MFA Administrator and no teacher or pupils before paid activation",()=>{
  assert.deepEqual(assertAdminStagingState(master,tenant),{
    ok:true,adminCount:1,teacherCount:0,pupilCount:0,unexpectedOrderCount:0,licence:"pending_activation"
  });
  assert.match(MASTER_SQL,/license_status='pending_activation'/);
  assert.match(MASTER_SQL,/requires_paid_activation=true/);
  assert.match(MASTER_SQL,/tenant_id<>'10000000-0000-4000-8000-000000000001'/);
  assert.match(MASTER_SQL,/status not in \('initiating','pending_payment','failed'\)/);
  assert.match(MASTER_SQL,/verified_at is not null/);
  assert.match(MASTER_SQL,/amount_minor<>100/);
  assert.match(MASTER_SQL,/billing_orders\)>6/);
  assert.match(TENANT_SQL,/role='system_admin'/);
  assert.match(TENANT_SQL,/mfa_required=true/);
  assert.match(TENANT_SQL,/public\.students/);
});
test("QA auditor refuses unexpected users, missing MFA, premature Teacher or payment orders",()=>{
  for(const unexpected of ["0|1|0|0","1|0|0|0","1|1|1|0","1|1|0|1","1|1|0|0|1"]){
    assert.throws(()=>assertAdminStagingState(unexpected,tenant));
  }
  for(const unexpected of ["1|2|1|1|0|0|0|1|1","1|1|0|1|0|0|0|1|1",
    "1|1|1|1|1|0|0|1|1","1|1|1|1|0|1|0|1|1","1|1|1|1|0|0|0|0|1"]){
    assert.throws(()=>assertAdminStagingState(master,unexpected));
  }
});
test("Only the exact isolated QA auditor connection may query master and tenant",()=>{
  const seen=[];
  const result=checkQaAdminStaging({auditorUrl,run:(url,sql)=>{
    const u=new URL(url);seen.push({database:u.pathname,sql});
    return u.pathname==="/edusentia"?master:tenant;
  }});
  assert.equal(result.ok,true);
  assert.deepEqual(seen.map(x=>x.database),["/edusentia","/edusentia_qa_000001"]);
  for(const value of [
    auditorUrl.replace("edusentia_qa_auditor","edusentia_owner"),
    auditorUrl.replace("bebb71rp","not-qa"),
    auditorUrl.replace("/edusentia?","/edusentia_qa_000001?"),
    auditorUrl.replace("sslmode=require","sslmode=disable"),
    ""
  ])assert.throws(()=>checkQaAdminStaging({auditorUrl:value,run:()=>{throw Error("should never reach database")}}));
});
test("QA staging release never requires pre-provisioned Teacher credentials",()=>{
  const readiness=readFileSync("scripts/paystack-staging-readiness.mjs","utf8");
  const job=readFileSync(".github/workflows/paystack-staging-api-bootstrap.yml","utf8");
  const cfg=JSON.parse(readFileSync("worker/wrangler.jsonc","utf8"));
  const required=readiness.slice(readiness.indexOf("const requiredSecrets=["),readiness.indexOf("const deferredTeacherSecrets"));
  assert.doesNotMatch(required,/TEACHER_STAGING_QA_TEACHER_(EMAIL|PASSWORD)/);
  assert.match(readiness,/TEACHER_STAGING_SESSION_PEPPER/);
  assert.match(job,/paystack-qa-admin-staging-identity-check\.mjs/);
  assert.equal(cfg.vars.SCHOOL_ACCESS_GATE_ENABLED,"false");
  assert.equal(cfg.env.staging.vars.SCHOOL_ACCESS_GATE_ENABLED,"true");
  assert.equal(cfg.env.staging.vars.BILLING_CHECKOUT_ENABLED,"false");
  assert.equal(cfg.env.staging.vars.PAYSTACK_MODE,"disabled");
});
