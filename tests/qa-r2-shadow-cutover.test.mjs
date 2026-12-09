import test from "node:test";
import assert from "node:assert/strict";
import {qaRemoteKey,assertQaRuntime,SHA,STAGING_BUCKET,QA_BRANCH,LOCAL_POSTGRES} from "../scripts/qa-r2-shadow-cutover.mjs";
test("only unique synthetic QA candidate object keys can be addressed",()=>{
  assert.equal(qaRemoteKey("qa/recovery-candidates/qa-123456/"),
    STAGING_BUCKET+"/qa/recovery-candidates/qa-123456/school-branding/synthetic-cas-marker.bin");
  for(const x of ["tenants/private/","qa/recovery-candidates/../",
    "qa/recovery-candidates/id/","qa/recovery-candidates/a\n/","qa/recovery-candidates/id/../"])
    assert.throws(()=>qaRemoteKey(x));
});
test("hash identity and cloud access are deliberately unavailable in unapproved execution",()=>{
  assert.equal(SHA(Buffer.from("QA")),SHA(Buffer.from("QA")));
  assert.notEqual(SHA(Buffer.from("QA")),SHA(Buffer.from("Qb")));
  const good={BACKUP_RECOVERY_QA_ENABLED:"true",BACKUP_VERIFY_STAGING_PR_ENABLED:"true",
    GITHUB_EVENT_NAME:"pull_request",GITHUB_HEAD_REF:QA_BRANCH,GITHUB_RUN_ID:"12345",
    GITHUB_RUN_ATTEMPT:"1",TEST_DATABASE_URL:LOCAL_POSTGRES,
    CLOUDFLARE_API_TOKEN:"synthetic-token-not-real-abc1234",
    CLOUDFLARE_ACCOUNT_ID:"a".repeat(32),RUNNER_TEMP:"/tmp/qa-runner"};
  assert.doesNotThrow(()=>assertQaRuntime(good));
  for(const [key,value] of Object.entries({BACKUP_RECOVERY_QA_ENABLED:"false",
    GITHUB_HEAD_REF:"main",TEST_DATABASE_URL:"postgresql://prod",
    CLOUDFLARE_ACCOUNT_ID:"foo"}))
    assert.throws(()=>assertQaRuntime({...good,[key]:value}));
});
