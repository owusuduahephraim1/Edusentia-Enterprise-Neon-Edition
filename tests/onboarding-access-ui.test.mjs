import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const applicantHtml=fs.readFileSync("frontend/applicant-status.html","utf8");
const adminHtml=fs.readFileSync("frontend/admin-setup.html","utf8");
const sharedCss=fs.readFileSync("frontend/onboarding-access-ui.css","utf8");
const applicantJs=fs.readFileSync("frontend/applicant-onboarding.js","utf8");

test("Both access pages use centered, scoped, responsive cards without huge illustration panels",()=>{
 for(const html of [applicantHtml,adminHtml]){
  assert.match(html,/<body class="pa-page eds-access-page">/);
  assert.match(html,/onboarding-access-ui[.]css[?]v=/);
  assert.doesNotMatch(html,/class="pa-auth-scene"/);
  assert.match(html,/class="pa-auth-panel"/);
  assert.match(html,/class="pa-brand"/);
 }
 assert.match(sharedCss,/\.eds-access-page \.pa-auth-view/);
 assert.match(sharedCss,/justify-content:center/);
 assert.match(sharedCss,/max-width:690px/);
 assert.match(sharedCss,/@media\(max-width:700px\)/);
 assert.match(sharedCss,/@media\(max-width:390px\)/);
 assert.match(sharedCss,/@media\(prefers-reduced-motion:reduce\)/);
});
test("Registration resend is a native accessible modal, not expanded form",()=>{
 assert.doesNotMatch(applicantHtml,/<details id="applicantResendPanel"/);
 assert.match(applicantHtml,/<button id="applicantResendTrigger"[^>]+aria-haspopup="dialog"[^>]+aria-controls="applicantResendDialog"/);
 assert.match(applicantHtml,/<dialog id="applicantResendDialog"[^>]+aria-labelledby="applicantResendTitle"/);
 for(const id of ["applicantResendForm","applicantResendEmail","applicantResendReference",
  "applicantResendTurnstile","applicantResendMessage","applicantResendClose",
  "applicantResendCancel"])assert(applicantHtml.includes('id="'+id+'"'),id);
 assert.match(sharedCss,/\.eds-resend-dialog::backdrop/);
 assert.match(applicantJs,/renderResendTurnstile/);
 assert.match(applicantJs,/typeof resendDialog\.showModal==="function"/);
 assert.match(applicantJs,/resendDialog\?\.addEventListener\("close"/);
 assert.match(applicantJs,/resetResend\(\)/);
});
test("Secure password setup retains all one-time credentials and Turnstile fields",()=>{
 for(const id of ["setupForm","setupPassword","setupConfirm","setupDetails","setupSuccess",
  "setupTenant","setupEmail","setupTurnstile","setupMessage"])assert(adminHtml.includes('id="'+id+'"'),id);
 assert.match(adminHtml,/minlength="12" aria-describedby="setupPasswordHelp"/);
 assert.match(adminHtml,/admin-setup[.]js/);
 const source=fs.readFileSync("frontend/admin-setup.js","utf8");
 assert.match(source,/\/api\/public\/admin-setup\/inspect/);
 assert.match(source,/\/api\/public\/admin-setup\/complete/);
 assert.match(source,/turnstileToken/);
});
function modalHarness(){
 const ids=["applicantStatusForm","applicantStatusLogin","applicantStatusDetails",
  "applicantStatusSchool","applicantStatusLabel","applicantStatusReference",
  "applicantStatusNote","applicantSchoolSignIn","applicantLogout","applicantResendForm",
  "applicantResendPanel","applicantPublicLinks","applicantPlanPreview",
  "applicantStatusSupport","applicantMessage","applicantLoginPassword",
  "applicantLoginEmail","applicantLoginReference","applicantResendEmail",
  "applicantResendReference","applicantResendTurnstile","applicantTurnstile",
  "applicantResendDialog","applicantResendTrigger","applicantResendClose",
  "applicantResendCancel","applicantResendMessage"];
 const nodes={},requests=[],rendered=[],resetIds=[];
 function element(id){
  const classes=new Set();
  const el={
   id,value:"",textContent:"",dataset:{},handlers:{},open:false,focusCount:0,
   classList:{add:x=>classes.add(x),remove:x=>classes.delete(x),contains:x=>classes.has(x)},
   addEventListener(type,callback){this.handlers[type]=callback;},
   focus(){this.focusCount++;},
   setAttribute(name){if(name==="open")this.open=true;},
   removeAttribute(name){if(name==="open")this.open=false;},
   showModal(){this.open=true;},
   close(){this.open=false;this.handlers.close?.();},
   querySelector(selector){
    if(selector==='button[type="submit"]')return {disabled:false};
    return null;
   }
  };return el;
 }
 for(const id of ids)nodes[id]=element(id);
 nodes.applicantLoginEmail.value="admin@synthetic.example";
 nodes.applicantResendEmail.value="";
 const win={
  EDS_MASTER_CONFIG:{apiBaseUrl:"https://test.invalid",turnstileSiteKey:"test-site-key"},
  turnstile:{
   render(selector,settings){rendered.push({selector,settings});return rendered.length;},
   reset(id){resetIds.push(id);}
  }
 };
 const context={
  window:win,document:{getElementById:id=>nodes[id]||null},
  location:{search:"",pathname:"/applicant-status.html"},
  URLSearchParams,history:{replaceState(){}},
  fetch:async(url,options)=>{
   requests.push({url,options});
   if(url.includes("/applicant/session"))return {ok:true,json:async()=>({session:null})};
   if(url.includes("/applicant/resend"))return {ok:true,json:async()=>({accepted:true,message:"If a matching application exists, a link will be sent."})};
   throw Error("unexpected URL");
  }
 };
 vm.runInNewContext(applicantJs,context,{timeout:2500});
 return {nodes,requests,rendered,resetIds,win,
  settle:()=>new Promise(resolve=>setImmediate(resolve))};
}
test("Resend modal lazily creates its own Turnstile without leaking tokens",async()=>{
 const h=modalHarness();
 await h.settle();
 h.win.onApplicantTurnstileLoad();
 assert.equal(h.rendered.length,1,"Login challenge renders, hidden resend modal does not");
 assert.equal(h.rendered[0].selector,"#applicantTurnstile");
 h.nodes.applicantResendTrigger.handlers.click();
 assert.equal(h.nodes.applicantResendDialog.open,true);
 assert.equal(h.nodes.applicantResendEmail.value,"admin@synthetic.example");
 assert.equal(h.nodes.applicantResendEmail.focusCount,1);
 assert.equal(h.rendered.length,2);
 assert.equal(h.rendered[1].selector,"#applicantResendTurnstile");
 assert.equal(h.rendered[1].settings.action,"applicant_resend");
 const handler=h.nodes.applicantResendForm.handlers.submit;
 await handler({preventDefault(){},currentTarget:h.nodes.applicantResendForm});
 assert.match(h.nodes.applicantResendMessage.textContent,/human verification/i);
 assert.equal(h.requests.filter(x=>x.url.includes("/applicant/resend")).length,0);
 h.rendered[1].settings.callback("synthetic-resend-challenge-token");
 await handler({preventDefault(){},currentTarget:h.nodes.applicantResendForm});
 const sends=h.requests.filter(x=>x.url.includes("/applicant/resend"));
 assert.equal(sends.length,1);
 const payload=JSON.parse(sends[0].options.body);
 assert.equal(payload.email,"admin@synthetic.example");
 assert.equal(payload.turnstileToken,"synthetic-resend-challenge-token");
 assert.equal(h.nodes.applicantResendMessage.dataset.kind,"success");
 assert.equal(h.nodes.applicantMessage.textContent,"","Modal feedback must not overwrite main sign-in");
 h.nodes.applicantResendClose.handlers.click();
 assert.equal(h.nodes.applicantResendDialog.open,false);
 assert.equal(h.nodes.applicantResendTrigger.focusCount,1);
 assert(h.resetIds.includes(2),"Resend Turnstile must reset when dialog closes");
});
test("Resend dialog can be dismissed without API calls",async()=>{
 const h=modalHarness();await h.settle();h.win.onApplicantTurnstileLoad();
 h.nodes.applicantResendTrigger.handlers.click();
 h.nodes.applicantResendDialog.handlers.click({target:h.nodes.applicantResendDialog});
 assert.equal(h.nodes.applicantResendDialog.open,false);
 assert.equal(h.requests.filter(x=>x.url.includes("/applicant/resend")).length,0);
});
