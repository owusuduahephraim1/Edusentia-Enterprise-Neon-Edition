// One-off Paystack TEST-mode transaction initialization *diagnostic*.
// Creates at most two UNPAID provider-only checkout links; never renders or
// shares the links, never charges, verifies as paid or changes any Neon data.
// Must run only under the protected teacher-library-staging GitHub environment.
import {randomUUID} from "node:crypto";
import {neon} from "@neondatabase/serverless";

const url=String(process.env.TEACHER_STAGING_ADMIN_NEON_URL||"");
let u;
try{u=new URL(url);}catch{throw Error("Protected QA read-only auditor URL is missing");}
if(!["postgres:","postgresql:"].includes(u.protocol)||
 u.hostname!=="ep-dark-band-bebb71rp.c-9.us-east-2.aws.neon.tech"||
 u.pathname!=="/edusentia"||u.username!=="edusentia_qa_auditor"||
 !u.password||u.hostname.includes("-pooler.")||
 !["require","verify-full"].includes(u.searchParams.get("sslmode")))
 throw Error("Refusing Paystack diagnostic without isolated QA auditor");
const key=String(process.env.PAYSTACK_QA_TEST_SECRET_KEY||"");
if(!/^sk_test_[A-Za-z0-9_-]{8,}$/.test(key))
 throw Error("Only protected Paystack Test Mode credentials are allowed");
const sql=neon(url);
const [scope]=await sql`select
 current_user db_role,current_database() db_name,
 (select count(*)::int from platform.tenant_control where
  tenant_code='QA_EDUSENTIA_BILLING' and
  tenant_id='10000000-0000-4000-8000-000000000001'::uuid and
  license_status='pending_activation' and requires_paid_activation) qa_school,
 (select count(*)::int from platform.tenant_control where tenant_code<>'QA_EDUSENTIA_BILLING') real_schools,
 (select count(*)::int from platform.plan_authorizations) authorizations,
 (select count(*)::int from platform.billing_orders where status
  not in ('initiating','pending_payment','failed')) paid_orders`;
if(scope.db_role!=="edusentia_qa_auditor"||scope.db_name!=="edusentia"||
 Number(scope.qa_school)!==1||[scope.real_schools,scope.authorizations,
 scope.paid_orders].some(x=>Number(x)!==0))
 throw Error("QA finance or tenant isolation guard failed; diagnostic refused");

const category=m=>{
  const x=String(m||"").toLowerCase();
  for(const type of ["email","reference","amount","merchant","currency",
    "callback","business","account","duplicate","authorization","validation"]){
    if(x.includes(type))return type;
  }
  return "other";
};

async function diagnostic(email,tag){
 const ref="EDSQA-DIAG-"+randomUUID();
 const body={
  email,amount:100,currency:"GHS",reference:ref,
  callback_url:"https://edusentia-library-staging.pages.dev/payment-return.html",
  metadata:{edusentia_order_id:randomUUID(),edusentia_tenant_id:"10000000-0000-4000-8000-000000000001",license_period_type:"academic_term",plan_code:"starter",qa_diagnostic_only:true,not_an_edusentia_order:true}
 };
 const response=await fetch("https://api.paystack.co/transaction/initialize",{
  method:"POST",redirect:"error",signal:AbortSignal.timeout(20000),
  headers:{
   Authorization:"Bearer "+key,
   Accept:"application/json",
   "Content-Type":"application/json"
  },
  body:JSON.stringify(body)
 });
 const payload=await response.json().catch(()=>({}));
 const initialized=response.ok&&payload?.status===true;
 let validHost=false;
 if(initialized){
  try{
   const target=new URL(String(payload?.data?.authorization_url||""));
   validHost=target.protocol==="https:"&&target.hostname==="checkout.paystack.com";
  }catch{}
 }
 const result={tag,http:response.status,initialized:!!initialized,
   validCheckoutHost:validHost,
   reason:initialized?"none":category(payload?.message)};
 // Never expose a generated reference, email, customer, checkout URL, token,
 // provider response text, metadata or other account-specific details.
 console.log("Paystack TEST initialize diagnostic: "+JSON.stringify(result));
 return result;
}
const synthetic=await diagnostic("edusentia-test+qa-admin@example.com","exact_staging_payment_contact");
if(!synthetic.initialized){
 await diagnostic("edusentia-test+"+randomUUID().slice(0,8)+"@example.com",
   "unique_staging_style_email");
}
console.log("QA diagnostic completed. No payment was made; none of these provider-only links was published. No Edusentia order, licence or payment was altered.");
