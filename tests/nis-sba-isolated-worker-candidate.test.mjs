import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import {stripTypeScriptTypes} from "node:module";

const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const worker=read("worker/src/sba-scores.ts");
const workflow=read(".github/workflows/nis-sba-isolated-worker-candidate.yml");
const offline=workflow.split("\n  audit-serving-worker-readonly:")[0];
const db=read("database/pilots/nis-000001-five-component-approved-scopes-workflow-20261211.sql");

function handle(){
  const trace={payloads:[],queries:[]};
  const js=stripTypeScriptTypes(worker.replace(/^import .*?;\s*$/gm,"")
    .replace("export async function handleSbaScores(","async function handleSbaScores("),
  {mode:"transform"});
  const ctx=vm.createContext({
    Request,Response,URL,JSON,String,Number,Boolean,Map,Set,Array,Uint8Array,TextDecoder,Error,
    error:(code,message,status)=>new Response(JSON.stringify({error:{code,message}}),{status}),
    json:(value)=>new Response(JSON.stringify(value),{status:200}),
    tenantTx:async (_sql,identity,run)=>{
      assert.equal(identity.role,"system_admin");
      const txn=(strings,...params)=>{
        const statement=strings.join("?");
        trace.queries.push(statement);
        assert.match(statement,/select public\.sba_standardize_nis_approved_scopes\(/);
        trace.payloads.push(JSON.parse(params[0]));
        return true;
      };
      run(txn);
      return [[{result:{changes_applied:false,scopes:[]}}]];
    }
  });
  const fn=vm.runInContext(js+"\nhandleSbaScores",ctx,{timeout:2500});
  const send=(payload,role="system_admin",assuranceLevel=2)=>fn(
    new Request("https://api.edusentia.com/api/sba/standardize",{
      method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify(payload)
    }),
    ()=>true,{role,assuranceLevel},"synthetic-request"
  );
  return {send,trace};
}

test("NIS-only function requires school identity and blocks scored report conversions",()=>{
  assert.match(db,/current_database\(\)<>'edusentia_nis_000001'/);
  assert.match(db,/t\.code='NIS-000001'/);
  assert.match(db,/v_saved_results>0 THEN 'blocked_saved_results'/);
  assert.match(db,/v_locked_reports>0 THEN 'blocked_locked_reports'/);
  assert.match(db,/PERFORM public\.require_sensitive_access\(\)/);
  assert.match(db,/REVOKE ALL ON public\.sba_five_component_rollout_audit/);
  assert.doesNotMatch(db,/\b(?:UPDATE|DELETE FROM)\s+public\.(?:assessment_score_entries|subject_results|student_reports)\b/i);
});

test("Isolated source is one SBA file plus original payment code; no release bypass",()=>{
  assert.match(workflow,/ref: 1a8601922e5f58e7a23ae60ae9bd8895d695c65b/);
  assert.match(workflow,/ref: d45e8f4b0d6e153cd41e9d85f630d2fe6325df76/);
  const copy=workflow.split("\n").filter(x=>x.trim().startsWith("cp source/worker/"));
  assert.deepEqual(copy.map(x=>x.trim()),[
    "cp source/worker/src/sba-scores.ts candidate/worker/src/sba-scores.ts"
  ]);
  assert.match(workflow,/cmp "source\/\$file" "payment-source\/\$file"/);
  assert.match(workflow,/cmp candidate\/worker\/src\/routes\.ts payment-source\/worker\/src\/routes\.ts/);
  assert.match(workflow,/grep -R -Fq 'student_public_aliases' candidate\/worker\/src/);
  assert.match(workflow,/npx wrangler deploy --dry-run/);
  assert.doesNotMatch(offline,/npx wrangler versions deploy|npx wrangler secret put|npx wrangler versions upload|CLOUDFLARE_API_TOKEN|PAYSTACK_LIVE_PILOT_SECRET_KEY/);
  assert.match(workflow,/audit-serving-worker-readonly:/);
  assert.match(workflow,/if: github.event_name == 'push' && github.ref == 'refs\/heads\/main'/);
  assert.doesNotMatch(workflow,/npx --yes wrangler@4\.151\.3 versions deploy|npx --yes wrangler@4\.151\.3 versions upload/);
});

test("Runtime denies scope changes to all non-admin roles, even with MFA",async()=>{
  const {send,trace}=handle();
  for(const role of ["subject_teacher","class_teacher","principal","student"]){
    const response=await send({action:"apply"},role,2);
    assert.equal(response.status,403,role);
  }
  assert.equal(trace.queries.length,0);
});

test("Runtime requires MFA, exact confirmation, bounded nonempty school scope",async()=>{
  const {send,trace}=handle();
  const selected_scopes=[{class_id:"00000000-0000-4000-8000-000000000084",
    subject_id:"00000000-0000-4000-8000-000000000091"}];
  const valid={action:"apply",selected_scopes,
    expected_fingerprint:"a".repeat(32),policy_note:"School approved Term 1 five-component Computing policy",
    confirm:"APPROVE FIVE-COMPONENT SBA"};
  assert.equal((await send(valid,"system_admin",1)).status,403);
  assert.equal((await send({...valid,confirm:"incorrect"})).status,422);
  assert.equal((await send({...valid,selected_scopes:[]})).status,422);
  assert.equal((await send({...valid,expected_fingerprint:"old"})).status,422);
  assert.equal(trace.queries.length,0);
  const allowed=await send(valid);
  assert.equal(allowed.status,200);
  assert.equal(trace.queries.length,1);
  assert.equal(trace.payloads[0].confirm,valid.confirm);
  assert.equal(trace.payloads[0].selected_scopes.length,1);
});

test("Administrator preview is read-only in Worker and forwarded to exact SQL gate",async()=>{
  const {send,trace}=handle();
  const r=await send({action:"preview"},"system_admin",1);
  assert.equal(r.status,200);
  assert.equal(trace.queries.length,1);
  assert.equal(trace.payloads[0].action,"preview");
});

test("Main-only read-only audit confirms masked protected bindings independently",()=>{
  const audit=workflow.split("\n  audit-serving-worker-readonly:")[1];
  assert.ok(audit,"Main-only serving audit job must exist");
  assert.match(audit,/github\.event_name == 'push' && github\.ref == 'refs\/heads\/main'/);
  assert.match(audit,/workers\/scripts\/edusentia-enterprise-neon-api\/secrets/);
  assert.match(audit,/method:'GET'/);
  assert.match(audit,/const verifiedSecretNames=secretBody\.result\.map/);
  assert.match(audit,/validateServingPaymentBindings\(body\.result\.bindings,Date\.now\(\),verifiedSecretNames\)/);
  assert.doesNotMatch(audit,/validateServingPaymentBindings\(body\.result\.bindings\)/);
  assert.doesNotMatch(audit,/wrangler versions upload|wrangler versions deploy|wrangler secret put|api\.paystack\.co/);
  assert.doesNotMatch(audit,/console\.log\([^\n]*secretBody|JSON\.stringify\(secretBody\)/);
});
