import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  verifyQaOwnerUrl,certifyQaInventory,QA_HOST,QA_PROJECT,QA_BRANCH
} from "../scripts/qa-tenant-template-preflight.mjs";

const SAMPLE="postgresql://edusentia_owner:synthetic-secret@"+
  QA_HOST+"/edusentia?sslmode=require&channel_binding=require";
const valid={
  db:"edusentia",session_role:"edusentia_owner",active_role:"edusentia_owner",
  owner_can_create_db:true,master_schema:"0025",nipe_rows:0,
  qa_synthetic_db:1,provisioner_login_ok:true,
  template_name:null,template_owner:null,template_connections:null
};

test("strict QA-only direct Neon owner connection accepted with secret unprinted",()=>{
  const checked=verifyQaOwnerUrl(SAMPLE);
  assert.equal(checked.hostname,QA_HOST);
  assert.equal(checked.username,"edusentia_owner");
  assert.equal(checked.password,"synthetic-secret");
  assert.equal(checked.database,"edusentia");
  assert.equal(checked.sslmode,"require");
});

test("reject production, copied data, pooled, wrong database, wrong role and unsecured connections",()=>{
  const bad=[
    SAMPLE.replace(QA_HOST,"ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech"),
    SAMPLE.replace(QA_HOST,"ep-shy-meadow-b5e4d9e4.c-7.us-east-2.aws.neon.tech"),
    SAMPLE.replace(QA_HOST,QA_HOST.replace(".c-9.","-pooler.c-9.")),
    SAMPLE.replace(QA_HOST,"ep-unrelated-abc.c-9.us-east-2.aws.neon.tech"),
    SAMPLE.replace("/edusentia?","/edusentia_qa_000001?"),
    SAMPLE.replace("edusentia_owner:","edusentia_provisioner_login:"),
    SAMPLE.replace("edusentia_owner:","edusentia_worker_login:"),
    SAMPLE.replace("sslmode=require","sslmode=disable"),
    SAMPLE.replace("synthetic-secret",""),
    SAMPLE+"#fragment",
    "not-a-neon-connection",
    ""
  ];
  for(const candidate of bad){
    assert.throws(()=>verifyQaOwnerUrl(candidate),e=>
      !String(e.message).includes("synthetic-secret")&&
      !String(e.message).includes("postgresql://"));
  }
});

test("pre-install requires no existing template and the exact QA master",()=>{
  const result=certifyQaInventory(valid);
  assert.equal(result.status,"QA_INSTALL_PREREQUISITES_PASSED");
  assert.equal(result.project,QA_PROJECT);
  assert.equal(result.branch,QA_BRANCH);
  assert.doesNotMatch(JSON.stringify(result),/synthetic-secret/);
});

test("pre-install refuses reinstallation over an existing template",()=>{
  assert.throws(()=>certifyQaInventory({...valid,template_name:"edusentia_tenant_template"}),
    /already exists/);
});

test("post-install demands locked provisioner-owned template",()=>{
  const complete={...valid,template_name:"edusentia_tenant_template",
    template_owner:"edusentia_provisioner",template_connections:false};
  assert.equal(certifyQaInventory(complete,{after:true}).status,"QA_TEMPLATE_LOCKED");
  for(const changed of [
    {...complete,template_owner:"edusentia_runtime"},
    {...complete,template_connections:true},
    {...complete,template_name:null}
  ])assert.throws(()=>certifyQaInventory(changed,{after:true}),/not been certified/);
});

test("reject Nipe collision, unsafe owner and missing master release",()=>{
  for(const changed of [
    {...valid,nipe_rows:1},
    {...valid,session_role:"edusentia_runtime"},
    {...valid,owner_can_create_db:false},
    {...valid,master_schema:"0019"},
    {...valid,qa_synthetic_db:0},
    {...valid,provisioner_login_ok:false}
  ])assert.throws(()=>certifyQaInventory(changed),/gate failed/);
});

test("wrapper does not mutate databases before all QA safety gates",()=>{
  const wrapper=fs.readFileSync("scripts/install-certified-qa-tenant-template.sh","utf8");
  const gate=wrapper.indexOf("node scripts/qa-tenant-template-preflight.mjs --pre");
  const install=wrapper.indexOf("bash database/tenant-template/install.sh");
  const after=wrapper.indexOf("node scripts/qa-tenant-template-preflight.mjs --post");
  assert.ok(gate>0&&install>gate&&after>install);
  assert.match(wrapper,/QA_TENANT_TEMPLATE_INSTALL_APPROVED/);
  assert.match(wrapper,/QA_ONLY_INSTALL_EDUSENTIA_TENANT_TEMPLATE/);
  assert.doesNotMatch(wrapper,/edusentia-enterprise-neon-api[^-\s]/);
});

test("production access and commercial flags unchanged",()=>{
  const cfg=JSON.parse(fs.readFileSync("worker/wrangler.jsonc","utf8"));
  assert.equal(cfg.vars.BILLING_CHECKOUT_ENABLED,"false");
  assert.equal(cfg.vars.PAYSTACK_MODE,"disabled");
  assert.notEqual(cfg.vars.SCHOOL_APPLICANT_LOGIN_ENABLED,"true");
  assert.equal(cfg.env.staging.vars.BILLING_CHECKOUT_ENABLED,"false");
  assert.notEqual(cfg.env.staging.vars.SCHOOL_APPLICANT_LOGIN_ENABLED,"true");
});
