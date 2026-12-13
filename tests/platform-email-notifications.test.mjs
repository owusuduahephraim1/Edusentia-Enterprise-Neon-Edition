import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {stripTypeScriptTypes} from "node:module";
const src=fs.readFileSync("worker/src/platform-email-notifications.ts","utf8");
const stripped=stripTypeScriptTypes(src,{mode:"transform"})
 .replace(/^import .*?;$/gm,"").replace(/^export /gm,"");
const jobId="11111111-2222-4333-8444-555555555555";
function subject(provider){
 const ctx={console:{log:()=>{}},AbortSignal,crypto,
   fetch:provider||(async()=>({status:200})),Number,JSON,String,Boolean,Error};
 return vm.runInNewContext(stripped+"\n({renderSystemEmail,dispatchPlatformEmails,enabled})",ctx);
}
const root={PLATFORM_EMAIL_NOTIFICATIONS_ENABLED:"true",
 RESEND_API_KEY:"synthetic-re-not-live",EMAIL_FROM:"Edusentia <notify@edusentia.com>"};
const base={id:jobId,event_type:"payment_verified",
 recipient_role:"school_admin",recipient_email:"admin@school.example",
 school_name:"Synthetic School",
 payload:{amountMinor:200,currency:"GHS",plan:"starter",
  period:"academic_term",referenceHint:"aabbccdd"}};
function sqlMock(jobs=[base]){
 const calls=[];
 const sql=async(strings,...params)=>{
  calls.push({query:strings.join("?"),params});
  if(strings.join("?").includes("claim_system_email_jobs"))return jobs;
  if(strings.join("?").includes("finish_system_email_job"))return [{finished:true}];
  throw Error("SQL_UNEXPECTED");
 };
 return {sql,calls};
}
test("Professional school verification, approval, denial, payment and activation templates",()=>{
 const {renderSystemEmail}=subject();
 const cases=[
  ["registration_verified","platform_admin","New verified school application"],
  ["registration_verified","school_admin","application is verified"],
  ["registration_approved","school_admin","application approved"],
  ["registration_denied","school_admin","registration decision"],
  ["payment_verified","platform_admin","payment requiring review"],
  ["payment_verified","school_admin","payment is verified"],
  ["license_activated","school_admin","licence activated"]
 ];
 for(const [event_type,recipient_role,part] of cases){
  const message=renderSystemEmail({...base,event_type,recipient_role,
   recipient_email:recipient_role==="platform_admin"?
    "info@edusentia.com":base.recipient_email});
  assert.match(message.subject,new RegExp(part,"i"));
  assert.match(message.text,/Synthetic School/);
  assert.match(message.text,/info@edusentia\.com/);
  assert.doesNotMatch(message.text,/password|one.time code: [A-Z0-9]+/i);
 }
 const payment=renderSystemEmail(base);
 assert.match(payment.text,/GH₵2\.00/);
 assert.match(payment.text,/Reference ending: aabbccdd/);
 assert.match(payment.text,/Platform Super Administrator/);
});
test("Admin notifications cannot be redirected to an unapproved or forged email",()=>{
 const {renderSystemEmail}=subject();
 assert.throws(()=>renderSystemEmail({...base,recipient_role:"platform_admin"}),
  /INVALID_EMAIL_NOTIFICATION_RECIPIENT/);
 assert.throws(()=>renderSystemEmail({...base,recipient_email:"a\nb@example.com"}),
  /INVALID_EMAIL_NOTIFICATION_RECIPIENT/);
 assert.throws(()=>renderSystemEmail({...base,event_type:"license_activated",
  recipient_role:"platform_admin",recipient_email:"info@edusentia.com"}),
  /NOTIFICATION_RECIPIENT_ROLE_MISMATCH/);
});
test("No mail is sent without explicit independent platform opt-in",async()=>{
 const s=sqlMock();
 const {dispatchPlatformEmails}=subject(async()=>{throw Error("PROVIDER_MUST_NOT_BE_CALLED");});
 for(const v of ["false","",undefined]){
  const result=await dispatchPlatformEmails({...root,PLATFORM_EMAIL_NOTIFICATIONS_ENABLED:v},
   {sql:s.sql});
  assert.equal(result.disabled,true);
 }
 assert.equal(s.calls.length,0);
});
test("Successful provider acceptance stores one job completion; no payment/licence writes",async()=>{
 const s=sqlMock(),messages=[];
 const {dispatchPlatformEmails}=subject(async(url,options)=>{
  messages.push({url,options});
  return {status:200};
 });
 const result=await dispatchPlatformEmails(root,{sql:s.sql,workerId:jobId});
 assert.equal(result.accepted,1);
 assert.equal(result.failed,0);
 assert.equal(messages.length,1);
 assert.equal(messages[0].url,"https://api.resend.com/emails");
 assert.equal(messages[0].options.method,"POST");
 assert.equal(messages[0].options.redirect,"manual",
   "Cloudflare runtime compatibility predates redirect:error support");
 assert.equal(messages[0].options.headers["idempotency-key"],
  "edusentia-platform-email-"+jobId);
 const data=JSON.parse(messages[0].options.body);
 assert.deepEqual(Array.from(data.to),["admin@school.example"]);
 assert.equal(data.reply_to,"info@edusentia.com");
 assert.match(data.subject,/payment/i);
 assert.match(s.calls[0].query,/claim_system_email_jobs/);
 assert.match(s.calls[1].query,/finish_system_email_job/);
 assert(s.calls.every(x=>!/\bbilling_orders\b|\btenant_control\b|registration_applicant_accounts/.test(x.query)));
});
test("Ambiguous HTTP timeout keeps stable idempotency key and returns for retry",async()=>{
 const s=sqlMock(),{dispatchPlatformEmails}=subject(async()=>{throw Error("timeout with secret");});
 const r=await dispatchPlatformEmails(root,{sql:s.sql,workerId:jobId});
 assert.equal(r.failed,1);
 assert.equal(r.accepted,0);
 assert.equal(s.calls[1].params[3],"provider_transport_uncertain");
 assert(!JSON.stringify(s.calls).includes("timeout with secret"));
});
test("Provider rejection is recorded with only an HTTP code, not recipient or payload",async()=>{
 const s=sqlMock(),{dispatchPlatformEmails}=subject(async()=>({status:429}));
 const r=await dispatchPlatformEmails(root,{sql:s.sql,workerId:jobId});
 assert.equal(r.failed,1);
 assert.equal(s.calls[1].params[3],"provider_http_429");
});
test("Resend redirect is rejected without following or marking a queued email sent",async()=>{
 const s=sqlMock(),calls=[];
 const {dispatchPlatformEmails}=subject(async(url,options)=>{
   calls.push({url,options});
   assert.equal(options.redirect,"manual");
   return {status:307,headers:{location:"https://untrusted.example.invalid"}};
 });
 const r=await dispatchPlatformEmails(root,{sql:s.sql,workerId:jobId});
 assert.equal(r.accepted,0);
 assert.equal(r.failed,1);
 assert.equal(calls.length,1);
 assert.equal(s.calls[1].params[3],"provider_http_307");
});
test("Unexpected notification event does not email an arbitrary recipient",async()=>{
 const j={...base,event_type:"arbitrary_event"},s=sqlMock([j]);
 let sent=false;
 const {dispatchPlatformEmails}=subject(async()=>{sent=true;return {status:200};});
 const r=await dispatchPlatformEmails(root,{sql:s.sql,workerId:jobId});
 assert.equal(sent,false);
 assert.equal(r.failed,1);
});
test("Checked-in production config never enables mail or live billing accidentally",()=>{
 const cfg=JSON.parse(fs.readFileSync("worker/wrangler.jsonc","utf8"));
 assert.notEqual(cfg.vars.PLATFORM_EMAIL_NOTIFICATIONS_ENABLED,"true");
 assert.equal(cfg.vars.BILLING_CHECKOUT_ENABLED,"false");
 assert.equal(cfg.vars.PAYSTACK_MODE,"disabled");
});
