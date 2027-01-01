import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

// The registration page is exercised offline; no real Turnstile, email,
// registration API, Neon database or production mutation is performed.
const source=fs.readFileSync("frontend/register.js","utf8");
function harness(response){
  const message={textContent:"",dataset:{}};
  const panel={hidden:true,innerHTML:""};
  const submitButton={disabled:false};
  const form={
    handlers:{},resets:0,classList:{remove(){}},
    addEventListener(type,fn){this.handlers[type]=fn;},
    querySelector(sel){return sel==='button[type="submit"]'?submitButton:null;},
    reset(){this.resets++;}
  };
  const nodes={registrationForm:form,registrationMessage:message,
    registrationAlertActions:panel};
  const fields={schoolName:"Synthetic Academy",institutionType:"basic_jhs",ownership:"private",
    contactName:"Synthetic Applicant",contactEmail:"applicant@example.test",
    contactPhone:"",country:"Ghana"};
  let fetchCalls=0,turnstileResets=0,widget;
  const win={
    EDS_MASTER_CONFIG:{apiBaseUrl:"https://qa.invalid"},
    turnstile:{
      render(_selector,options){widget=options;return 1;},
      reset(){turnstileResets++;}
    }
  };
  const context={
    window:win,document:{getElementById(id){return nodes[id]??null;}},
    FormData:class{get(key){return fields[key]??null;}},
    encodeURIComponent,fetch:async()=>{
      fetchCalls++;
      if(response instanceof Error)throw response;
      return {ok:response.ok,json:async()=>response.body??{}};
    }
  };
  vm.runInNewContext(source,context,{filename:"register.js",timeout:2500});
  win.onRegistrationTurnstileLoad();
  widget.callback("synthetic-turnstile-token");
  return {
    message,panel,form,submitButton,fields,
    submit:()=>form.handlers.submit({preventDefault(){},currentTarget:form}),
    fetchCalls:()=>fetchCalls,turnstileResets:()=>turnstileResets
  };
}

test("a verification provider failure gives a recovery link instead of suggesting duplicate registration",async()=>{
  const h=harness({ok:false,body:{error:{code:"applicant_email_unavailable",
    message:"Verification email delivery is temporarily unavailable"}}});
  await h.submit();
  assert.equal(h.fetchCalls(),1);
  assert.equal(h.message.dataset.kind,"error");
  assert.match(h.message.textContent,/could not confirm verification email delivery/i);
  assert.match(h.message.textContent,/may already be recorded/i);
  assert.match(h.message.textContent,/90 seconds/i);
  assert.equal(h.panel.hidden,false);
  assert.match(h.panel.innerHTML,/href="\.\/applicant-status\.html"/);
  assert.match(h.panel.innerHTML,/Application status and resend/);
  assert.equal(h.panel.innerHTML.includes(h.fields.contactEmail),false);
  assert.equal(h.submitButton.disabled,false);
  assert.equal(h.form.resets,0);
  assert.equal(h.turnstileResets(),1);
});

test("an already-open registration points to the existing verification resend option",async()=>{
  const h=harness({ok:false,body:{error:{code:"registration_already_open",
    message:"A registration is already open for this contact email"}}});
  await h.submit();
  assert.equal(h.panel.hidden,false);
  assert.match(h.panel.innerHTML,/request a new link/i);
  assert.equal(h.message.dataset.kind,"error");
});

test("unknown network outcome warns registration could be persisted",async()=>{
  const h=harness(new TypeError("Failed to fetch"));
  await h.submit();
  assert.equal(h.panel.hidden,false);
  assert.match(h.message.textContent,/may already be recorded/);
  assert.equal(h.submitButton.disabled,false);
});

test("field validation errors do not falsely claim an application exists",async()=>{
  const h=harness({ok:false,body:{error:{code:"invalid_registration",
    message:"Enter valid school and contact details"}}});
  await h.submit();
  assert.equal(h.panel.hidden,true);
  assert.match(h.message.textContent,/valid school and contact/);
  assert.doesNotMatch(h.message.textContent,/may already be recorded/);
});

test("successful verified registration keeps its normal email setup notice",async()=>{
  const h=harness({ok:true,body:{ok:true,emailVerificationRequired:true,
    registration:{id:"11111111-1111-4111-8111-111111111111"}}});
  await h.submit();
  assert.equal(h.panel.hidden,false);
  assert.match(h.panel.innerHTML,/applicant-status\.html/);
  assert.equal(h.form.hidden,true);
  assert.equal(h.form.resets,1);
  assert.equal(h.message.dataset.kind,"success");
  assert.match(h.message.textContent,/Check your email for a secure verification link/);
});

test("recovery code never enables paid onboarding and uses fixed markup only",()=>{
  const cfg=JSON.parse(fs.readFileSync("worker/wrangler.jsonc","utf8"));
  assert.notEqual(cfg.vars.SCHOOL_APPLICANT_LOGIN_ENABLED,"true");
  assert.equal(cfg.vars.SCHOOL_ACCESS_GATE_ENABLED,"false");
  assert.equal(cfg.vars.BILLING_CHECKOUT_ENABLED,"false");
  assert.equal(cfg.vars.PAYSTACK_MODE,"disabled");
  assert.equal(cfg.vars.PAYSTACK_LIVE_APPROVED,"false");
  assert.match(source,/fixed trusted markup, never applicant input/);
  assert.doesNotMatch(source,/\/api\/billing\/checkout|\/api\/license\/activate/);
});
