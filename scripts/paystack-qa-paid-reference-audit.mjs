// Owner-requested, strictly READ-ONLY Paystack Test Mode reconciliation.
// No mutation, provider POST, checkout, live account, order approval or tokens in logs.
import {neon} from "@neondatabase/serverless";
const HOST="ep-dark-band-bebb71rp.c-9.us-east-2.aws.neon.tech";
const TENANT="10000000-0000-4000-8000-000000000001";
const CODE="QA_EDUSENTIA_BILLING";
const dbUrl=String(process.env.TEACHER_STAGING_ADMIN_NEON_URL||"");
const key=String(process.env.PAYSTACK_QA_TEST_SECRET_KEY||"");
let u;
try{u=new URL(dbUrl);}catch{throw Error("Protected QA auditor URL missing");}
if(!["postgres:","postgresql:"].includes(u.protocol)||
 u.hostname!==HOST||u.username!=="edusentia_qa_auditor"||
 u.pathname!=="/edusentia"||!u.password||
 u.hostname.includes("-pooler.")||
 !["require","verify-full"].includes(u.searchParams.get("sslmode")))
 throw Error("Refusing payment reconciliation outside isolated read-only QA master");
if(!/^sk_test_[A-Za-z0-9_-]{8,}$/.test(key))
 throw Error("This reconciliation accepts only the protected Paystack TEST secret");
const sql=neon(dbUrl);
const [scope]=await sql`select current_database() database_name,current_user role_name,
 (select count(*)::int from platform.tenant_control where tenant_code=${CODE}
  and tenant_id=${TENANT}::uuid and license_status='pending_activation'
  and requires_paid_activation) qa_tenant,
 (select count(*)::int from platform.tenant_control where tenant_code<>${CODE}) other_tenants,
 (select count(*)::int from platform.plan_authorizations) authorizations`;
if(scope.database_name!=="edusentia"||scope.role_name!=="edusentia_qa_auditor"||
 Number(scope.qa_tenant)!==1||Number(scope.other_tenants)!==0||
 Number(scope.authorizations)!==0)
 throw Error("QA isolation or paid-licence prerequisite changed; refusing provider query");
const orders=await sql`select reference,status,amount_minor,currency,plan_code,period_type,
 verified_at,provider_transaction_id,created_at
 from platform.billing_orders where tenant_id=${TENANT}::uuid
 order by created_at desc limit 10`;
if(!orders.length||orders.length>6||orders.some(o=>!/^(EDS-[0-9a-f-]{36})$/i.test(o.reference)||
 o.currency!=="GHS"||o.plan_code!=="starter"||
 o.period_type!=="academic_term"||Number(o.amount_minor)!==100))
 throw Error("Unexpected QA order population or amounts; refusing provider verification");
const results=[];
const request=async route=>{
 const response=await fetch("https://api.paystack.co"+route,{
   method:"GET",headers:{Authorization:"Bearer "+key,Accept:"application/json"},
   redirect:"error",signal:AbortSignal.timeout(20000)
 });
 const payload=await response.json().catch(()=>null);
 return {http:response.status,valid:response.ok&&payload?.status===true,data:payload?.data};
};
for(const order of orders){
 const response=await request("/transaction/verify/"+encodeURIComponent(order.reference));
 const item=response.data||{};
 const found=response.valid&&typeof item==="object"&&item!==null;
 const sameReference=found&&item.reference===order.reference;
 const domainTest=found&&item.domain==="test";
 const matches=found&&sameReference&&domainTest&&
 Number(item.amount)===Number(order.amount_minor)&&
 String(item.currency||"").toUpperCase()==="GHS";
 // Do not log provider messages, customer emails, authorization details,
 // metadata, transaction ids or contact information.
 results.push({
  orderReference:order.reference,localStatus:order.status,
  providerHttp:response.http,providerFound:found,
  providerStatus:found?String(item.status||"unknown").slice(0,28):"not_verified",
  exactTestReferenceAndAmountMatch:!!matches
 });
}
// Search the latest TEST transactions without displaying any customer data.
// A payment completed separately in Paystack is not automatically an Edusentia
// checkout. Only an exact QA reference or matching synthetic tenant metadata
// can be associated with this isolated school.
let recentMatched=0,recentSuccessful=0,recentExternal=0;
let dashboardTestReferenceCount=0,dashboardSuccessful=false,dashboardGhsOne=false;
const screenshotRefPrefix="EDSQA-257ed1660a7b44";
const recent=await request("/transaction?perPage=100");
if(recent.valid&&Array.isArray(recent.data)){
 const references=new Set(orders.map(x=>x.reference));
 for(const item of recent.data){
  if(!item||typeof item!=="object")continue;
  const ref=String(item.reference||"");
  if(ref.startsWith(screenshotRefPrefix)){
    dashboardTestReferenceCount++;
    dashboardSuccessful ||= item.domain==="test"&&item.status==="success";
    dashboardGhsOne ||= item.domain==="test"&&
      Number(item.amount)===100&&String(item.currency).toUpperCase()==="GHS";
  }
  const matched=references.has(ref)||
    (item.metadata&&item.metadata.edusentia_tenant_id===TENANT&&
     /^EDS-[0-9a-f-]{36}$/i.test(ref));
  if(matched){
    recentMatched++;
    if(item.domain==="test"&&item.status==="success")recentSuccessful++;
    if(!references.has(ref))recentExternal++;
  }
 }
}
console.log("Recent Paystack TEST Edusentia-linked transactions (counts only): "+
 JSON.stringify({matched:recentMatched,successful:recentSuccessful,
  taggedWithoutLocalOrder:recentExternal,apiReadSucceeded:recent.valid}));
console.log("Screenshot TEST transaction match (no PII): "+
  JSON.stringify({prefix:screenshotRefPrefix,found:dashboardTestReferenceCount,
    success:dashboardSuccessful,exactGHS1:dashboardGhsOne,
    associatedWithEdusentia:orders.some(o=>o.reference.startsWith(screenshotRefPrefix))}));
console.log("READ-ONLY synthetic QA Paystack verification results:");
for(const result of results)console.log(JSON.stringify(result));
console.log("No order, webhook, licence, payment or permission was modified.");
if(process.env.GITHUB_STEP_SUMMARY){
 const {appendFileSync}=await import("node:fs");
 const safe=results.map(x=>
   "| `"+x.orderReference+"` | "+x.localStatus+" | "+x.providerHttp+
   " | "+x.providerStatus+" | "+(x.exactTestReferenceAndAmountMatch?"yes":"no")+" |"
 );
 appendFileSync(process.env.GITHUB_STEP_SUMMARY,
  "## QA Paystack order reconciliation (read-only)\n\n"+
  "| Edusentia reference | Local status | Provider HTTP | Provider status | Exact TEST/GHS amount match |\n"+
  "|---|---|---|---|---|\n"+safe.join("\n")+"\n\n"+
  "No licence, order, payment or database writes; no provider POST. "+
  "Only an authenticated school verification path may update a confirmed payment.\n");
}
