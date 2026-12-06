import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {stripTypeScriptTypes} from "node:module";

const src=fs.readFileSync("worker/src/applicant-onboarding.ts","utf8");
const js=stripTypeScriptTypes(src,{mode:"transform"})
  .replace(/^import .*?;$/gm,"")
  .replace(/^export /gm,"");
const linkFor=vm.runInNewContext(js+"\nlinkFor",{
  URL, String, Error, Object, Date, Number, Boolean, JSON, encodeURIComponent
},{filename:"applicant-setup-link-policy.test.cjs"});
const cfg=JSON.parse(fs.readFileSync("worker/wrangler.jsonc","utf8"));
const token="a1".repeat(32);

test("verification email points to the actual canonical production school application, not legacy GitHub Pages",()=>{
  const url=new URL(linkFor(cfg.vars,token));
  assert.equal(url.origin,"https://app.edusentia.com");
  assert.equal(url.pathname,"/applicant-setup.html");
  assert.equal(url.searchParams.get("token"),token);
  assert.notEqual(url.origin,new URL(cfg.vars.APP_ORIGIN).origin);
  assert.equal(cfg.vars.SCHOOL_ACCESS_GATE_ENABLED,"false");
  assert.equal(cfg.vars.PAYSTACK_MODE,"disabled");
  assert.equal(cfg.vars.BILLING_CHECKOUT_ENABLED,"false");
  assert.notEqual(cfg.vars.SCHOOL_APPLICANT_LOGIN_ENABLED,"true");
});

test("verification email points to the isolated staging Pages app when staging runs applicant tests",()=>{
  const url=new URL(linkFor(cfg.env.staging.vars,token));
  assert.equal(url.origin,"https://edusentia-library-staging.pages.dev");
  assert.equal(url.pathname,"/applicant-setup.html");
  assert.equal(url.searchParams.get("token"),token);
  assert.equal(cfg.env.staging.vars.PAYSTACK_MODE,"disabled");
  assert.equal(cfg.env.staging.vars.BILLING_CHECKOUT_ENABLED,"false");
  assert.equal(cfg.env.staging.vars.SCHOOL_ACCESS_GATE_ENABLED,"true");
});

test("reject missing, untrusted, malformed or non-HTTPS applicant link configuration",()=>{
  const invalid=[
    "",
    "http://app.edusentia.com/applicant-setup.html",
    "https://malicious.example/applicant-setup.html",
    "https://app.edusentia.com.evil.example/applicant-setup.html",
    "https://app.edusentia.com/applicant-status.html",
    "https://app.edusentia.com/applicant-setup.html?redirect=https://evil.example",
    "https://app.edusentia.com/applicant-setup.html#token",
    "https://someone:secret@app.edusentia.com/applicant-setup.html",
    "javascript:alert(1)",
    "//app.edusentia.com/applicant-setup.html"
  ];
  for(const setting of invalid){
    assert.throws(()=>linkFor({...cfg.vars,APPLICANT_SETUP_URL:setting},token),
      e=>e.code==="applicant_configuration_error" && e.status===503,setting);
  }
});

test("reject valid HTTPS host unless explicitly allowed by the backend CORS origin configuration",()=>{
  const cfgCopy={...cfg.vars,ADDITIONAL_APP_ORIGINS:"",APPLICANT_SETUP_URL:"https://app.edusentia.com/applicant-setup.html"};
  assert.throws(()=>linkFor(cfgCopy,token),
    e=>e.code==="applicant_configuration_error" && e.status===503);
});

test("secure verification tokens are encoded in query parameters, never the host or path",()=>{
  const unusual="a+b&c?#/=";
  const url=new URL(linkFor(cfg.vars,unusual));
  assert.equal(url.searchParams.get("token"),unusual);
  assert.equal(url.hostname,"app.edusentia.com");
  assert.equal(url.pathname,"/applicant-setup.html");
});

test("invalid verification URL fails before a pending registration or applicant account is inserted",()=>{
  const registration=src.slice(src.indexOf('if(method==="POST"&&path==="/api/public/school-registration")'),src.indexOf('if(method==="POST"&&path==="/api/public/applicant/resend")'));
  const preflight=registration.indexOf("linkFor(env,token);");
  const write=registration.indexOf("await sql.transaction([");
  assert.ok(preflight>0&&write>preflight,"Invalid setup configuration must reject before SQL writes.");
});

test("cannot silently reactivate production applicant registration as part of canonical URL fix",()=>{
  const s=fs.readFileSync("worker/src/applicant-onboarding.ts","utf8");
  assert.match(s,/SCHOOL_APPLICANT_LOGIN_ENABLED==="true"/);
  assert.match(s,/SCHOOL_ACCESS_GATE_ENABLED!=="true"/);
  assert.match(s,/!env\.RESEND_API_KEY\|\|!env\.EMAIL_FROM/);
  assert.match(s,/now\(\)\+interval '30 minutes'/);
  assert.match(s,/verification_delivery_id/);
  assert.match(s,/!applicantOutboxEnabled\(env\)/);
  assert.match(s,/applicantOutboxInstalled\(sql\)/);
  assert.match(s,/verified_at is null and password_hash is null/);
  assert.match(s,/const url=linkFor\(env,token\)/);
});
