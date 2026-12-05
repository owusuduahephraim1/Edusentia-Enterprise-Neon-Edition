import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const html=fs.readFileSync("frontend/applicant-status.html","utf8");
const script=fs.readFileSync("frontend/applicant-onboarding.js","utf8");
const app=fs.readFileSync("frontend/app.js","utf8");
const css=fs.readFileSync("frontend/applicant-status.css","utf8");
const backend=fs.readFileSync("worker/src/applicant-onboarding.ts","utf8");

function makeHarness(record){
  const ids=[
    "applicantStatusForm","applicantStatusLogin","applicantStatusDetails",
    "applicantStatusSchool","applicantStatusLabel","applicantStatusReference",
    "applicantStatusNote","applicantSchoolSignIn","applicantLogout",
    "applicantResendForm","applicantResendPanel","applicantPublicLinks","applicantPlanPreview",
    "applicantStatusSupport","applicantMessage","applicantLoginPassword",
    "applicantLoginEmail","applicantLoginReference",
    "applicantResendEmail"
  ];
  const nodes={};
  const element=(id)=>{
    const classes=new Set(["applicantStatusDetails","applicantPlanPreview","applicantSchoolSignIn"].includes(id)?["hidden"]:[]);
    const a={
      id,textContent:"",href:"",dataset:{},handlers:{},attributes:{},value:"",
      classList:{
        add(name){classes.add(name);},
        remove(name){classes.delete(name);},
        contains(name){return classes.has(name);},
        toggle(name,force){const on=force===undefined?!classes.has(name):Boolean(force);if(on)classes.add(name);else classes.delete(name);return on;}
      },
      addEventListener(event,handler){this.handlers[event]=handler;},
      setAttribute(name,val){this.attributes[name]=val;},
      removeAttribute(name){delete this.attributes[name];if(name==="href")this.href="";},
      querySelector(selector){
        if(id==="applicantStatusDetails" && selector==='[data-step="review"]')return nodes.review;
        if(id==="applicantStatusDetails" && selector==='[data-step="activation"]')return nodes.activation;
        return null;
      }
    };
    return a;
  };
  for(const id of ids)nodes[id]=element(id);
  nodes.review=element("review");nodes.activation=element("activation");
  const context={
    window:{EDS_MASTER_CONFIG:{apiBaseUrl:"https://api.edusentia.com"}},
    document:{getElementById(id){return nodes[id]||null;}},
    history:{replaceState(){}},
    location:{search:"",pathname:"/applicant-status.html"},
    URLSearchParams,
    fetch:async(path)=>({
      ok:true,
      json:async()=>path.includes("/api/public/applicant/logout")?{ok:true}:{ok:true,session:record}
    })
  };
  vm.runInNewContext(script,context,{filename:"applicant-onboarding.js",timeout:2500});
  return {nodes,context,settle:()=>new Promise(resolve=>setImmediate(resolve))};
}
const example={registrationId:"11111111-2222-4333-8444-555555555555",schoolName:"Synthetic School QA",status:"pending",tenantCode:null,readyToSignIn:false};
test("pending verified applicant only sees application review and non-purchasable plans",async()=>{
  const x=makeHarness({...example});
  await x.settle();
  const n=x.nodes;
  assert.equal(n.applicantStatusDetails.dataset.phase,"pending");
  assert.equal(n.applicantStatusLogin.classList.contains("hidden"),true);
  assert.equal(n.applicantPublicLinks.classList.contains("hidden"),true);
  assert.equal(n.applicantResendPanel.classList.contains("hidden"),true);
  assert.equal(n.applicantPlanPreview.classList.contains("hidden"),false);
  assert.equal(n.applicantSchoolSignIn.classList.contains("hidden"),true);
  assert.equal(n.review.dataset.state,"current");
  assert.equal(n.activation.dataset.state,"locked");
  assert.match(n.applicantStatusNote.textContent,/payment are not available until approval/);
  assert.match(n.applicantStatusSupport.textContent,/Payment is never required before school approval/);
  assert.ok(n.applicantLogout.handlers.click);
});

test("approved, provisioned applicant is directed to same-credential school login and MFA",async()=>{
  const x=makeHarness({...example,status:"active",tenantCode:"QA-000002",readyToSignIn:true});
  await x.settle();
  const n=x.nodes;
  assert.equal(n.applicantStatusDetails.dataset.phase,"active");
  assert.equal(n.review.dataset.state,"complete");
  assert.equal(n.activation.dataset.state,"current");
  assert.equal(n.applicantSchoolSignIn.classList.contains("hidden"),false);
  assert.match(n.applicantSchoolSignIn.href,/school=QA-000002/);
  assert.match(n.applicantStatusNote.textContent,/self-created password/);
  assert.match(n.applicantStatusNote.textContent,/MFA/);
  assert.match(n.applicantStatusNote.textContent,/No academic access is granted before activation/);
});

test("approved but unprovisioned school still cannot sign in or purchase",async()=>{
  const x=makeHarness({...example,status:"provisioning",readyToSignIn:false});
  await x.settle();
  assert.equal(x.nodes.applicantStatusDetails.dataset.phase,"provisioning");
  assert.equal(x.nodes.review.dataset.state,"complete");
  assert.equal(x.nodes.activation.dataset.state,"locked");
  assert.equal(x.nodes.applicantSchoolSignIn.classList.contains("hidden"),true);
  assert.match(x.nodes.applicantStatusNote.textContent,/provisioning must complete/);
});

test("rejected, denied and cancelled applications cannot see plans or school sign-in",async()=>{
  for(const status of ["denied","rejected","cancelled"]){
    const x=makeHarness({...example,status});
    await x.settle();
    assert.equal(x.nodes.applicantStatusDetails.dataset.phase,"closed");
    assert.equal(x.nodes.applicantPlanPreview.classList.contains("hidden"),true);
    assert.equal(x.nodes.applicantSchoolSignIn.classList.contains("hidden"),true);
    assert.equal(x.nodes.review.dataset.state,"locked");
    assert.equal(x.nodes.activation.dataset.state,"locked");
    assert.match(x.nodes.applicantStatusSupport.textContent,/discuss this decision/);
  }
});

test("applicant sign-out closes status portal and restores public registration links",async()=>{
  const x=makeHarness({...example});
  await x.settle();
  await x.nodes.applicantLogout.handlers.click();
  assert.equal(x.nodes.applicantStatusDetails.classList.contains("hidden"),true);
  assert.equal(x.nodes.applicantStatusLogin.classList.contains("hidden"),false);
  assert.equal(x.nodes.applicantPublicLinks.classList.contains("hidden"),false);
  assert.equal(x.nodes.applicantResendPanel.classList.contains("hidden"),false);
});

test("status portal is informational only and cannot initiate payment or academic operations",()=>{
  for(const fragment of [
    'id="applicantPlanPreview"',
    'id="applicantStatusDetails"',
    'id="applicantLogout"',
    'id="applicantSchoolSignIn"',
    'applicant-status.css?v=onboarding-four-stage-v1'
  ])assert.ok(html.includes(fragment),fragment);
  for(const plan of ["Starter","Professional","Enterprise School"])assert.ok(html.includes(plan));
  assert.doesNotMatch(html,/\<button[^>]*\b(pay|checkout|purchase)\b/i);
  assert.doesNotMatch(script,/\/api\/billing\/checkout|\/api\/license\/activate/);
  assert.match(html,/Checkout is unavailable until approval and provisioning/);
  assert.match(css,/@media\(max-width:680px\)/);
});

test("applicant sessions never turn into tenant sessions and restricted school nav is server-enforced",()=>{
  assert.match(backend,/Never use these cookies or\s*\n\/\/ credentials as a tenant session/);
  assert.match(backend,/applicantOnly:true/);
  assert.match(app,/state\.access\?\.mode==="restricted"/);
  assert.match(app,/eds-nav-locked/);
  assert.match(app,/Other navigation items are intentionally unavailable/);
  const policy=fs.readFileSync("worker/src/school-access.ts","utf8");
  assert.match(policy,/if\(!approved\)/);
  assert.match(policy,/if\(role!=="system_admin"\)return false/);
  assert.match(policy,/if\(!access\.approved\)return false/);
  assert.match(policy,/if\(timestamp>=expires\)/);
  const conf=JSON.parse(fs.readFileSync("worker/wrangler.jsonc","utf8"));
  assert.equal(conf.vars.SCHOOL_ACCESS_GATE_ENABLED,"false");
  assert.equal(conf.vars.BILLING_CHECKOUT_ENABLED,"false");
  assert.equal(conf.vars.PAYSTACK_LIVE_APPROVED,"false");
});
