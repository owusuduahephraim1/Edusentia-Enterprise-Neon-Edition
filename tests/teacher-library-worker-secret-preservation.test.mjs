import test from "node:test";
import assert from "node:assert/strict";
import {
  checkWorkerSecretBindings,
  REQUIRED_PRODUCTION_SECRETS
} from "../scripts/verify-worker-secret-bindings.mjs";
const fixture=()=>({
  success:true,
  result:{bindings:REQUIRED_PRODUCTION_SECRETS.map(name=>({name,type:"secret_text"}))}
});
test("production worker binding gate accepts complete preexisting secret metadata",()=>{
  const result=checkWorkerSecretBindings(fixture());
  assert.equal(result.verified,REQUIRED_PRODUCTION_SECRETS.length);
});
test("secret gate denies missing or downgraded Worker bindings",()=>{
  for(const required of REQUIRED_PRODUCTION_SECRETS){
    const missing=fixture();
    missing.result.bindings=missing.result.bindings.filter(b=>b.name!==required);
    assert.throws(()=>checkWorkerSecretBindings(missing),new RegExp(required));
    const downgraded=fixture();
    downgraded.result.bindings.find(b=>b.name===required).type="plain_text";
    assert.throws(()=>checkWorkerSecretBindings(downgraded));
  }
});
test("secret verifier refuses partial/broken provider settings rather than assuming readiness",()=>{
  for(const settings of [null,{},{"success":false},{"success":true}, {success:true,result:{bindings:{}}}]){
    assert.throws(()=>checkWorkerSecretBindings(settings));
  }
});
test("binding verifier ignores external values and never returns raw provider payloads",()=>{
  const item=fixture();
  item.result.bindings[0].text="SECRET_DO_NOT_PRINT";
  const result=checkWorkerSecretBindings(item);
  assert.doesNotMatch(JSON.stringify(result),/SECRET_DO_NOT_PRINT/);
});
