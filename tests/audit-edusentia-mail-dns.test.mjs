import test from "node:test";
import assert from "node:assert/strict";
import {MAIL_DOMAIN,checkBusinessEmailRecords,toSummary} from "../scripts/audit-edusentia-mail-dns.mjs";
function fake(mx=[],txt=[],dmarc=[]){
  return {async resolveMx(name){assert.equal(name,MAIL_DOMAIN);return mx;},
    async resolveTxt(name){return name.startsWith("_dmarc.")?dmarc:txt;}};
}
test("No MX remains blocked with no made-up business mailbox",async()=>{
  const result=await checkBusinessEmailRecords(fake());
  assert.equal(result.has_mx,false);
  assert.equal(result.mailbox_delivery_verified,false);
  assert.equal(result.readiness,"NOT_VERIFIED");
  assert.match(toSummary(result),/No root MX records/);
});
test("DNS health alone never asserts that info mailbox works",async()=>{
  const result=await checkBusinessEmailRecords(fake(
    [{exchange:"mx.example.test",priority:10}],
    [["v=spf1 include:example.test ~all"]],
    [["v=DMARC1; p=none"]]));
  assert.equal(result.has_mx,true);
  assert.equal(result.spf_record_count,1);
  assert.equal(result.has_dmarc,true);
  assert.equal(result.dkim_verified,false);
  assert.equal(result.mailbox_delivery_verified,false);
  assert.match(toSummary(result),/NOT VERIFIED/);
});
