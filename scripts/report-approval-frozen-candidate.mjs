// Build only the reviewed report-policy route on the last approved billing/email/reset Worker.
// No Cloudflare access, payment, migration, or live deployment occurs here.
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {execFileSync} from "node:child_process";
import {buildEmailCandidate} from "./platform-email-build-live-candidate.mjs";

const ROUTE="worker/src/routes.ts";
const LAST_OWNER_APPROVED_RESET_COMMIT="3e6b3c70adabe622271ee72fe9bdb8eb24b5c0bb";
const PROTECTED_MODULES=[
  "worker/src/index.ts","worker/src/platform-routes.ts",
  "worker/src/platform-email-notifications.ts","worker/src/school-password-reset.ts",
  "worker/src/subscription-billing.ts","worker/src/types.ts","worker/wrangler.jsonc"
];
const START='  if(method==="POST"&&p==="/api/settings/report-publication"){';
const NEXT='  if(method==="POST"&&p==="/api/settings/school"){';
function deny(id){throw Error("REPORT_APPROVAL_FROZEN_"+id);}
export function approvedRouteOverlay(sourceRoute,frozenRoute){
  const pos=sourceRoute.indexOf(START),end=sourceRoute.indexOf(NEXT,pos+START.length);
  if(pos<0||end<0||sourceRoute.indexOf(START,pos+1)!==-1||sourceRoute.indexOf(NEXT,end+1)!==-1)
    deny("UNIQUE_POLICY_ROUTE_MISSING");
  const addition=sourceRoute.slice(pos,end);
  if(sourceRoute.slice(0,pos)+sourceRoute.slice(end)!==frozenRoute)
    deny("UNREVIEWED_ROUTE_SOURCE_DIFF");
  for(const guard of [
    'requireRole(ctx,["system_admin"])',
    'ctx.assuranceLevel<2',
    'approvalMode!=="optional"&&approvalMode!=="mandatory"',
    "settings=jsonb_set(",
    "where id=${ctx.tenantId}::uuid",
    "audit.record_auth_event(",
    "report.publication_policy.updated"
  ]) if(!addition.includes(guard))deny("MISSING_POLICY_GUARD");
  if(/PAYSTACK|handleSchoolBilling|DROP TABLE|DELETE FROM|TRUNCATE/i.test(addition))
    deny("UNEXPECTED_BILLING_OR_DATA_MUTATION");
  return frozenRoute.slice(0,frozenRoute.indexOf(NEXT))+addition+
    frozenRoute.slice(frozenRoute.indexOf(NEXT));
}
export function buildReportApprovalCandidate({sourceDir="source",candidateDir="candidate"}={}){
  const source=path.resolve(sourceDir),candidate=path.resolve(candidateDir);
  buildEmailCandidate({sourceDir:source,candidateDir:candidate});
  const existing=fs.readFileSync(path.join(candidate,ROUTE),"utf8");
  const reviewed=fs.readFileSync(path.join(source,ROUTE),"utf8");
  const merged=approvedRouteOverlay(reviewed,existing);
  // Prove the reviewed route and EVERY non-route Worker module are identical
  // to the last genuinely successful owner-protected production source, not
  // merely to a mutable main branch or an earlier checkout-off candidate.
  for(const file of PROTECTED_MODULES){
    const expected=execFileSync("git",["show",LAST_OWNER_APPROVED_RESET_COMMIT+":"+file],{
      cwd:source,encoding:"utf8",stdio:["ignore","pipe","pipe"]
    });
    const actual=fs.readFileSync(path.join(source,file),"utf8");
    if(actual!==expected)deny("LAST_APPROVED_WORKER_MODULE_DRIFT");
  }
  const approvedRoute=execFileSync("git",["show",LAST_OWNER_APPROVED_RESET_COMMIT+":"+ROUTE],{
    cwd:source,encoding:"utf8",stdio:["ignore","pipe","pipe"]
  });
  if(existing!==approvedRoute)deny("LAST_APPROVED_PRODUCTION_ROUTE_DRIFT");
  fs.writeFileSync(path.join(candidate,ROUTE),merged);
  const config=JSON.parse(fs.readFileSync(path.join(candidate,"worker/wrangler.jsonc"),"utf8"));
  if(config.vars?.BILLING_CHECKOUT_ENABLED!=="false"||
     config.vars?.PAYSTACK_MODE!=="disabled"||
     config.vars?.PLATFORM_EMAIL_NOTIFICATIONS_ENABLED!=="false")
    deny("UNSAFE_FROZEN_BUILD_FLAGS");
  return {ok:true,changedOnly:ROUTE,productionDeployed:false,paymentInitiated:false};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  try{
    const result=buildReportApprovalCandidate({
      sourceDir:process.argv[2]||"source",candidateDir:process.argv[3]||"candidate"
    });
    console.log("REPORT_APPROVAL_FROZEN_CANDIDATE_READY_NO_DEPLOY",result);
  }catch(e){
    console.error("::error::"+String(e?.message||"BUILD_REJECTED").slice(0,160));
    process.exitCode=1;
  }
}
