/**
 * Owner-protected Paystack TEST reconciliation for 4 historical ambiguous QA
 * orders. Strictly GET Paystack and SELECT isolated Neon. Never initializes
 * payment, sends webhook, modifies the ledger, or prints private references.
 */
import {pathToFileURL} from "node:url";
const REPO="owusuduahephraim1/Edusentia-Enterprise-Neon-Edition";
const HOST="ep-dark-band-bebb71rp.c-9.us-east-2.aws.neon.tech";
const QA_TENANT="QA_EDUSENTIA_BILLING";
const QA_ID="10000000-0000-4000-8000-000000000001";
const REF=/^EDS-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export class TestReconciliationRefusal extends Error{
 constructor(code){super(code);this.code=code;this.name="TestReconciliationRefusal";}
}
const refuse=code=>{throw new TestReconciliationRefusal(code);};
export function assertTestReconciliationScope(env={}){
 if(env.GITHUB_REPOSITORY!==REPO||
    env.GITHUB_REF!=="refs/heads/main"||
    env.GITHUB_EVENT_NAME!=="workflow_dispatch"||
    env.EDUSENTIA_LAUNCH_QA_ACTION!=="AUDIT_BOTH_READ_ONLY")
  refuse("QA_TEST_AUDIT_NOT_OWNER_AUTHORIZED");
 if(!/^sk_test_[A-Za-z0-9_-]{8,}$/.test(String(env.PAYSTACK_QA_TEST_SECRET_KEY||"")))
  refuse("QA_TEST_KEY_INVALID_OR_MISSING");
 let url;
 try{url=new URL(env.TEACHER_STAGING_ADMIN_NEON_URL||"");}
 catch{refuse("QA_AUDITOR_DB_URL_MISSING");}
 if(!["postgres:","postgresql:"].includes(url.protocol)||
    url.hostname!==HOST||url.username!=="edusentia_qa_auditor"||
    url.pathname!=="/edusentia"||!url.password||
    !["require","verify-full"].includes(url.searchParams.get("sslmode"))||
    url.hostname.includes("-pooler"))
  refuse("QA_DATABASE_NOT_ISOLATED_READ_ONLY_AUDITOR");
}
export function assertUncertainQaOrders(orders){
 if(!Array.isArray(orders)||orders.length!==4)
  refuse("QA_UNCERTAIN_ORDER_COUNT_CHANGED");
 const unique=new Set();
 for(const order of orders){
  if(!REF.test(String(order?.reference||""))||
     unique.has(order.reference)||
     order.status!=="initiating"||
     Number(order.amount_minor)!==100||
     order.currency!=="GHS"||
     (order.provider_transaction_id!=null&&order.provider_transaction_id!=="")||
     Boolean(order.checkout_url)||
     order.verified_at!=null)
    refuse("QA_UNCERTAIN_ORDER_BOUNDARY_CHANGED");
  unique.add(order.reference);
 }
 return true;
}
export function classifyPaystackTestVerify(response,payload,reference){
 if([400,404].includes(response?.status)&&payload?.status===false &&
    /^transaction (?:reference )?not found[.]?$/i.test(String(payload.message||"").trim()))
   return "not_found";
 if(response?.status!==200||!response?.ok||payload?.status!==true||
    !payload.data||typeof payload.data!=="object")
   refuse("QA_PROVIDER_VERIFY_READ_FAILED");
 const v=payload.data;
 if(v.reference!==reference||
    v.domain!=="test"||
    !Number.isSafeInteger(v.amount)||v.amount!==100||
    String(v.currency).toUpperCase()!=="GHS")
   refuse("QA_PROVIDER_REFERENCE_DOMAIN_OR_AMOUNT_MISMATCH");
 const status=String(v.status||"");
 return ["success","pending","failed","abandoned","reversed"].includes(status)?
   status:"unknown";
}
export async function auditTestLedgerReadOnly({env=process.env,fetcher=fetch,db}={}){
 assertTestReconciliationScope(env);
 let client=db;
 if(!client){
  const {neon}=await import("@neondatabase/serverless");
  client=neon(env.TEACHER_STAGING_ADMIN_NEON_URL);
 }
 const scope=await client.query(
  "select current_database() as db,current_user as role,"+
  " (select count(*)::int from platform.tenant_control) as tenants,"+
  " (select count(*)::int from platform.tenant_control where tenant_code=$1 and tenant_id=$2::uuid) as qa_tenants",
  [QA_TENANT,QA_ID]);
 if(scope.length!==1||scope[0].db!=="edusentia"||
    scope[0].role!=="edusentia_qa_auditor"||
    Number(scope[0].tenants)!==1||Number(scope[0].qa_tenants)!==1)
    refuse("QA_DATABASE_SCOPE_NOT_VERIFIED");
 const orders=await client.query(
  "select reference,status,amount_minor,currency,provider_transaction_id,checkout_url,verified_at"+
  " from platform.billing_orders where status='initiating' order by created_at asc");
 assertUncertainQaOrders(orders);
 const counts={not_found:0,success:0,pending:0,failed:0,abandoned:0,reversed:0,unknown:0};
 for(const order of orders){
  let response;
  try{
   response=await fetcher("https://api.paystack.co/transaction/verify/"+
    encodeURIComponent(order.reference),{
      method:"GET",redirect:"error",signal:AbortSignal.timeout(20000),
      headers:{Authorization:"Bearer "+env.PAYSTACK_QA_TEST_SECRET_KEY,Accept:"application/json"}
    });
  }catch{refuse("QA_PROVIDER_VERIFY_TRANSPORT_FAILED");}
  let payload;
  try{payload=await response.json();}catch{refuse("QA_PROVIDER_RESPONSE_UNREADABLE");}
  const result=classifyPaystackTestVerify(response,payload,order.reference);
  counts[result]++;
 }
 const again=await client.query("select count(*)::int as uncertain from platform.billing_orders where status='initiating'");
 if(Number(again[0]?.uncertain)!==4)refuse("QA_ORDERS_CHANGED_DURING_AUDIT");
 return Object.freeze({
   outcome:"QA_TEST_REFERENCES_READ_ONLY_VERIFIED",inspected:4,providerStatuses:counts,
   providerSuccessNeedsManualSignedWebhookAndMfaReview:counts.success>0,
   unresolvedOriginalOrdersRemainUntouched:true,databaseChangesPerformed:false,
   providerGetRequests:4,livePaymentRequests:0,newChargesCreated:0,
   fullCommercialReleaseApproved:false
 });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 auditTestLedgerReadOnly().then(r=>process.stdout.write(JSON.stringify(r)+"\n"))
 .catch(e=>{
   process.stderr.write((e instanceof TestReconciliationRefusal?e.code:"QA_TEST_AUDIT_FAILED")+"\n");
   process.exitCode=1;
 });
}
