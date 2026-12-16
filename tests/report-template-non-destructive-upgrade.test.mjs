import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const settings=read("frontend/parity-enterprise-workspaces.js");
const renderer=read("frontend/official-report-card-template.js");
const reference="ea2f872c368fdec4322d67cbc3a773945ebaa6663ab12e9753eecea903bd02ec";

test("the protected Nipe Basic PDF is verified in situ, not removed",()=>{
  assert.match(settings,/data-template-verify/);
  assert.match(settings,/Verify A4 match/);
  assert.match(settings,/data-template-verify-result/);
  assert.match(settings,/crypto\.subtle\.digest\("SHA-256",bytes\)/);
  assert(settings.includes(reference));
  assert.match(settings,/api\(\)\.downloadFile\(item\.storage_path\)/);
  assert.match(settings,/Download a backup/);
  assert.match(settings,/Replace uploaded design/);
  assert.match(settings,/permanent removal/);
});

test("A4 verification is read-only and restricted to the correct tenant and range",()=>{
  const a=settings.indexOf('byId("content").querySelectorAll("[data-template-verify]")');
  const b=settings.indexOf('byId("content").querySelectorAll("[data-template-download]")',a);
  assert(a>0&&b>a);
  const verify=settings.slice(a,b);
  assert.match(verify,/key!=="basic_1_6"/);
  assert.match(verify,/nipe international school/);
  assert.match(verify,/item\.mime_type!=="application\/pdf"/);
  assert.match(verify,/crypto\.subtle\.digest/);
  assert.doesNotMatch(verify,/uploadFile|remove_report_card_template|save_report_card_template|deleteFile|removeFile|\.mutate\(/);
  assert.match(verify,/button\.disabled=false/);
});

test("school administrators confirm deletion of the specific uploaded version",()=>{
  const handler=settings.slice(settings.indexOf('byId("content").querySelectorAll("[data-template-remove]")'));
  assert.match(handler,/EdusentiaConfirm/);
  assert.match(handler,/path:item.storage_path,version:item.version/);
  assert.match(handler,/api\/reports\/template\/remove/);
  assert.doesNotMatch(handler.slice(0,1000),/nipe international school/i);
  assert.doesNotMatch(renderer,/remove_report_card_template|save_report_card_template|uploadFile/);
});
test("metadata integrity mismatch is not silently treated as an approved new template",()=>{
  assert.match(settings,/stored&&stored!==digest/);
  assert.match(settings,/digest===ownerNipeA4Sha/);
  assert.match(settings,/this protected PDF differs from its recorded upload checksum/);
  assert.match(renderer,/hash!==OWNER_NIPE_BASIC_A4_SHA/);
});
