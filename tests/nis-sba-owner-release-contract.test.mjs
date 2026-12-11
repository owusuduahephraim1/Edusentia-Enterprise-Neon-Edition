import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
const flow=read(".github/workflows/nis-sba-owner-protected-worker-release.yml");
const agent=read("scripts/nis-sba-owner-version-attestation.mjs");
const [review,rest]=flow.split("\n  production:");
test("Production never runs on push or PR, only owner manual main with exact phrase",()=>{
  assert.match(flow,/workflow_dispatch:/);
  assert.doesNotMatch(flow,/push:\s*\n/);
  assert.match(rest,/github\.event_name == 'workflow_dispatch'/);
  assert.match(rest,/github\.ref == 'refs\/heads\/main'/);
  assert.match(rest,/github\.actor == 'owusuduahephraim1'/);
  assert.match(rest,/inputs\.confirmation == 'AUTHORIZE_NIS_SBA_CODE_ONLY_RELEASE'/);
  assert.match(rest,/environment:\s*\n\s+name: paystack-live-verification/);
  assert.match(rest,/ORIGINAL_VERSION: e11d9d60-fee8-45c3-901c-7b82bcf1a943/);
  assert.match(flow,/group: cloudflare-worker-production/);
  assert.match(flow,/cancel-in-progress: false/);
  assert.doesNotMatch(review,/CLOUDFLARE_API_TOKEN:|PAYSTACK_LIVE_PILOT_WEBHOOK_SECRET:/);
});
test("Pinned effective payment source, exact four-file Worker allowlist and no aliases",()=>{
  assert.match(rest,/ref: 1a8601922e5f58e7a23ae60ae9bd8895d695c65b/);
  assert.match(rest,/ref: d45e8f4b0d6e153cd41e9d85f630d2fe6325df76/);
  assert.match(rest,/cmp "source\/\$file" "payment-source\/\$file"/);
  assert.match(rest,/cmp candidate\/worker\/src\/routes\.ts payment-source\/worker\/src\/routes\.ts/);
  assert.match(rest,/cp source\/worker\/src\/sba-scores\.ts candidate\/worker\/src\/sba-scores\.ts/);
  assert.match(rest,/git -C source hash-object worker\/src\/sba-scores\.ts/);
  assert.match(rest,/f8428ceaf24658cb13b94c1f152410e446c1fc25/);
  assert.match(rest,/git -C candidate diff --name-only -- worker/);
  assert.match(rest,/grep -R -Fq student_public_aliases candidate\/worker\/src/);
  assert.match(rest,/test ! -f "candidate\/database\/reference-compat\/\$name\.sql"/);
  assert.doesNotMatch(rest,/student-alias.*approved=true|STUDENT_ALIAS_PRODUCTION_RELEASE_APPROVED/);
});
test("Live worker upload checks active pinned version, billing secrets and identical bindings",()=>{
  assert.match(rest,/nis-sba-owner-version-attestation\.mjs prepare/);
  assert.match(rest,/--strict --keep-vars --experimental-provision=false --experimental-auto-create=false/);
  assert.match(rest,/versions upload/);
  assert.match(rest,/versions list --json/);
  assert.match(rest,/cmp "\$RUNNER_TEMP\/nis-sba-serving-before-upload.json" "\$RUNNER_TEMP\/nis-sba-serving-now.json"/);
  assert.match(rest,/nis-sba-owner-version-attestation\.mjs verify/);
  assert.match(agent,/GET/);
  assert.match(agent,/const PIN="e11d9d60-fee8-45c3-901c-7b82bcf1a943"/);
  assert.match(agent,/b\.type==="plain_text"/);
  const policy=read("scripts/nis-sba-payment-state-policy.mjs");
  assert.match(policy,/PAYSTACK_SECRET_KEY/);
  assert.match(policy,/PAYSTACK_WEBHOOK_SECRET/);
  assert.match(policy,/LICENSE_RENEWAL_DATABASE_URL/);
  assert.match(agent,/listSecretNames\(\)/);
  assert.match(agent,/workers\/scripts\/.*\/secrets/);
  assert.match(agent,/validateServingPaymentBindings\(actual\.bindings,Date\.now\(\),verifiedSecretNames\)/);
  assert.match(agent,/validateServingPaymentBindings\(uploaded\.bindings,Date\.now\(\),confirmedSecrets\)/);
  assert.match(agent,/JSON\.stringify\(confirmedSecrets\)!==JSON\.stringify\(baselineSecrets\)/);
  assert.match(agent,/assertServingDeployment\(data,PIN\)/);
  assert.match(rest,/assertServingDeployment\(x,process.env.EXPECTED\)/);
  assert.doesNotMatch(agent,/console\.log\([^)]*b\.text|console\.log\([^)]*process\.env\.CLOUDFLARE_API_TOKEN/);
});
test("100% promotion is after verified 0% upload, has rollback and no-charge serving probes",()=>{
  const upload=rest.indexOf("versions upload"),verify=rest.indexOf("mjs verify"),
    deploy=rest.indexOf('versions deploy "$newId@100%"');
  assert(upload>0&&verify>upload&&deploy>verify);
  assert.match(rest,/versions deploy "\$ORIGINAL_VERSION@100%"/);
  assert.match(rest,/trap rollback ERR/);
  assert.match(rest,/nis-sba-payment-probe\.mjs before/);
  assert.match(rest,/nis-sba-payment-probe\.mjs after/);
  const probe=read("scripts/nis-sba-payment-probe.mjs");
  assert.match(probe,/await verifyAnonymousSbaAccess\(\);\s*if\(action==="before"\)/);
  assert.match(probe,/method\.status!==405/);
  assert.match(probe,/response\.status!==503/);
  assert.match(probe,/JSON\.stringify\(prior\)!==JSON\.stringify\(snapshot\)/);
  assert.doesNotMatch(rest,/charge\.success|api\.paystack\.co|wrangler secret put|INSERT INTO public\.assessment_score_entries/);
});

import {assertServingDeployment} from "../scripts/nis-sba-serving-deployment.mjs";
test("Serving proof uses deployment time and requires an unambiguous 100% rollout",()=>{
  const old={created_on:"2026-12-10T00:00:00Z",versions:[{version_id:"old",percentage:100}]};
  const live={created_on:"2026-12-11T08:49:14Z",versions:[{version_id:"live",percentage:100}]};
  for(const history of [[old,live],{deployments:[live,old]}]){
    assert.doesNotThrow(()=>assertServingDeployment(history,"live"));
    assert.throws(()=>assertServingDeployment(history,"old"));
  }
  for(const history of [[],[live,live],[live,{...old,created_on:null}],
      [{...live,versions:[...old.versions,...live.versions]}],
      [{...live,versions:[{version_id:"live",percentage:50}]}]])
    assert.throws(()=>assertServingDeployment(history,"live"));
});

import {verifyAnonymousSbaAccess} from "../scripts/nis-sba-access-probe.mjs";
test("Anonymous SBA release probes exercise origin rejection and session rejection",async()=>{
  const seen=[];
  await verifyAnonymousSbaAccess(async(url,request)=>{
    assert.equal(url,"https://api.edusentia.com/api/sba/standardize");
    assert.equal(request.method,"POST");
    assert.equal(request.credentials,"omit");
    assert.deepEqual(JSON.parse(request.body),{action:"preview"});
    const headers=new Headers(request.headers);
    assert.equal(headers.has("authorization")||headers.has("cookie"),false);
    const origin=headers.get("origin");
    seen.push(origin);
    return Response.json({error:{code:origin?"unauthenticated":"origin_denied"}},{status:origin?401:403});
  });
  assert.deepEqual(seen,[null,"https://app.edusentia.com"]);
});
test("Unexpected status, wrong denial reason and non-JSON all block promotion",async()=>{
  for(const [status,body] of [[200,"{}"],[401,'{"error":{"code":"other"}}'],[403,"blocked"]]){
    await assert.rejects(verifyAnonymousSbaAccess(async(_url,request)=>request.headers.Origin?
      new Response(body,{status}):Response.json({error:{code:"origin_denied"}},{status:403})));
  }
  await assert.rejects(verifyAnonymousSbaAccess(async()=>Response.json({error:{code:"unauthenticated"}},{status:401})));
});
