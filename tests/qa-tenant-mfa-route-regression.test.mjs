import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {stripTypeScriptTypes} from "node:module";

const source=fs.readFileSync("worker/src/tenant-db.ts","utf8");
const script=stripTypeScriptTypes(source,{mode:"transform"})
  .replace(/^import .*?;$/gm,"")
  .replace(/^export /gm,"");
const {validRoutedTenantCode,routedToken,tokenTenantCode}=vm.runInNewContext(
  script+"\n({validRoutedTenantCode,routedToken,tokenTenantCode})",
  {String,URL,Error},{filename:"qa-token-routing-regression.cjs"}
);

test("Only the precise synthetic QA school code is allowed alongside established school-code grammar",()=>{
  for(const code of ["QA_EDUSENTIA_BILLING","NIP-123456","ABC-000001"]){
    assert.equal(validRoutedTenantCode(code),true,code);
    const token=routedToken(code,"synthetic-opaque");
    assert.equal(tokenTenantCode(token),code);
  }
});

test("One synthetic QA MFA challenge can be routed back to the same approved tenant",()=>{
  const token=routedToken("qa_edusentia_billing","opaque-mfa-test");
  assert.equal(token,"QA_EDUSENTIA_BILLING.opaque-mfa-test");
  assert.equal(tokenTenantCode(token),"QA_EDUSENTIA_BILLING");
  assert.equal(tokenTenantCode(routedToken("NIP-123456","opaque-session")),"NIP-123456");
});

test("Unapproved QA variations and malformed production codes stay forbidden",()=>{
  for(const value of ["QA_EDUSENTIA_BILLING_2","QA_EDUSENTIA_BILLING_EXTRA",
    "QA_REAL_SCHOOL","qa_edusentia_billing.foo","QA_EDUSENTIA_BILLING/OTHER",
    "QA_EDUSENTIA_BILLING.","A-000001","ABCD-123456","NIP-12345",
    "NIP-123456-OTHER","", "QA_EDUSENTIA_BILLING\nX"]){
    assert.equal(validRoutedTenantCode(value),false,value);
    assert.throws(()=>routedToken(value,"opaque"),/Invalid tenant code/);
    // Token parsing deliberately splits at the FIRST dot. A malformed code
    // beginning with the valid QA prefix plus a dot has that valid prefix;
    // it still cannot authenticate without the exact DB-backed token hash.
    const tokenCode=tokenTenantCode(value+".opaque");
    assert.equal(tokenCode,value.toUpperCase().startsWith("QA_EDUSENTIA_BILLING.")?
      "QA_EDUSENTIA_BILLING":"");
  }
});

test("QA routing does not change standard tenant database-name and authorization checks",()=>{
  assert.match(source,/if\(!\/\^\[A-Z\]\{3\}-\\d\{6\}\$\/\.test\(code\)\)/);
  const auth=fs.readFileSync("worker/src/auth.ts","utf8");
  assert.match(auth,/routeForCode\(env,tenantCode\)/);
  assert.match(auth,/status='active' and database_state='isolated_ready'/);
  assert.match(auth,/tenantDb\(env,String\(route\.database_name\)\)/);
  assert.match(auth,/return \{mfaRequired:true,mode,challengeToken/);
});
