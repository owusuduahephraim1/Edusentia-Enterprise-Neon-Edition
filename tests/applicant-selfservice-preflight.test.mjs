import test from "node:test";
import assert from "node:assert/strict";
import {inspectBindings,assertContext,PINNED_SERVING_VERSION} from "../scripts/applicant-selfservice-owner-preflight.mjs";
const secretNames=["DATABASE_URL","PROVISIONER_DATABASE_URL","SESSION_PEPPER","TURNSTILE_SECRET",
  "RESEND_API_KEY","EMAIL_FROM"];
const secrets=()=>secretNames.map(name=>({name,type:"secret_text"}));
const bindings=()=>[
  ...secrets(),
  {name:"SCHOOL_ACCESS_GATE_ENABLED",type:"plain_text",text:"false"},
  {name:"BILLING_CHECKOUT_ENABLED",type:"plain_text",text:"false"},
  {name:"APPLICANT_SETUP_URL",type:"plain_text",text:"https://app.edusentia.com/applicant-setup.html"},
  {name:"APP_ORIGIN",type:"plain_text",text:"https://owusuduahephraim1.github.io"},
  {name:"ADDITIONAL_APP_ORIGINS",type:"plain_text",text:"https://app.edusentia.com,https://edusentia-app.pages.dev"},
  {name:"PAYSTACK_MODE",type:"plain_text",text:"disabled"},
  {name:"PAYSTACK_LIVE_APPROVED",type:"plain_text",text:"false"},
  {name:"PAYSTACK_WEBHOOK_SIGNING_MODE",type:"plain_text",text:"disabled"},
  {name:"OBJECTS",type:"r2_bucket",bucket_name:"edusentia-enterprise-neon"}
];
test("preflight checks only exact serving Worker, approved domain, protected mail keys and paid gate",()=>{
  assert.equal(PINNED_SERVING_VERSION,"2f127bd8-90e9-431a-a857-2030fdbd902d");
  const flags=inspectBindings(bindings(),secrets());
  assert.equal(flags.verifiedSenderPair,true);
  assert.equal(flags.applicantLoginDisabled,true);
  assert.equal(flags.schoolAccessGateDisabled,true);
  assert.equal(flags.canonicalApplicantSetup,true);
});
test("any missing provider key, unsafe sender type or binding mutation blocks go-live",()=>{
  for(const index of [0,1,2,3,4,5]){
    const s=secrets().filter((_,i)=>i!==index);
    assert.throws(()=>inspectBindings(bindings(),s));
  }
  for(const [name,text] of [
    ["SCHOOL_ACCESS_GATE_ENABLED","true"],
    ["BILLING_CHECKOUT_ENABLED","true"],
    ["APPLICANT_SETUP_URL","https://evil.example/claim"],
    ["PAYSTACK_MODE",""]
  ]){
    const b=bindings().map(x=>x.name===name?{...x,text}:x);
    assert.throws(()=>inspectBindings(b,secrets()));
  }
  assert.throws(()=>inspectBindings([...bindings(),bindings()[0]],secrets()));
  assert.throws(()=>inspectBindings(bindings().map(x=>x.name==="EMAIL_FROM"?{...x,type:"plain_text"}:x),secrets()));
});
test("read-only audit is owner, branch, workflow and explicit intent locked",()=>{
  const env={
    GITHUB_REPOSITORY:"owusuduahephraim1/Edusentia-Enterprise-Neon-Edition",
    GITHUB_REF:"refs/heads/main",
    GITHUB_ACTOR:"owusuduahephraim1",
    GITHUB_EVENT_NAME:"workflow_dispatch",
    APPLICANT_RELEASE_READ_ONLY:"READ_ONLY_APPLICANT_PREFLIGHT",
    CLOUDFLARE_ACCOUNT_ID:"a".repeat(32),
    CLOUDFLARE_API_TOKEN:"test-token-only-placeholder",
    RUNNER_TEMP:"/tmp"
  };
  assert.doesNotThrow(()=>assertContext(env));
  for(const field of ["GITHUB_REF","GITHUB_ACTOR","GITHUB_EVENT_NAME",
    "APPLICANT_RELEASE_READ_ONLY","CLOUDFLARE_API_TOKEN"]){
    assert.throws(()=>assertContext({...env,[field]:"invalid"}));
  }
});
