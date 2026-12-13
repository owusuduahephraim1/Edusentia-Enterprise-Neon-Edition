import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import {readFileSync} from "node:fs";
import {webcrypto} from "node:crypto";

const source=readFileSync(new URL("../frontend/official-report-card-template.js",import.meta.url),"utf8");
const targetHash="ea2f872c368fdec4322d67cbc3a773945ebaa6663ab12e9753eecea903bd02ec";

function harness({name="Nipe International School",className="Basic 3",row=null,bytes="not the owner master"}={}){
  let canonicalCalls=0,downloads=0,templateReads=0,mutations=0;
  const scope={
    URL,Blob,Uint8Array,ArrayBuffer,TextEncoder,crypto:webcrypto,
    window:{
      pdfjsLib:{GlobalWorkerOptions:{},getDocument(){throw Error("Unexpected legacy PDF parsing in branch-selection test");}},
      EdusentiaCanonicalA4:{
        async generate(){canonicalCalls++;return new Blob(["CANONICAL"],{type:"application/pdf"});}
      }
    },
    document:{baseURI:"https://app.edusentia.com/index.html"}
  };
  vm.runInNewContext(source,scope,{timeout:1000});
  const editor={student:{class_name:className},report:{status:"draft"},subjects:[]};
  const deps={
    school:{name,code:name.includes("Nipe")?"NIS-000001":"ALT-000002"},
    certified:async(fn)=>{
      if(fn==="list_report_card_templates"){templateReads++;return row?[row]:[];}
      return [];
    },
    api:{async downloadFile(){
      downloads++;
      if(row?.checksum&&row.checksum!==targetHash)throw Error("LEGACY_DESIGN_DOWNLOADER_REACHED");
      return new Blob([bytes],{type:"application/pdf"});
    }}
  };
  return {generate:()=>scope.window.EdusentiaReportTemplate.generate(editor,deps),
    stats:()=>({canonicalCalls,downloads,templateReads,mutations})};
}
function entry(checksum){return {range_key:"basic_1_6",storage_path:"tenants/00000000-0000-4000-8000-000000000111/report-card-templates/basic_1_6/approved.pdf",mime_type:"application/pdf",active:true,checksum};}

test("different approved checksum preserves legacy PDF path rather than activating the new design",async()=>{
  const h=harness({row:entry("0".repeat(64))});
  await assert.rejects(h.generate(),/LEGACY_DESIGN_DOWNLOADER_REACHED/);
  assert.equal(h.stats().canonicalCalls,0);
  assert.equal(h.stats().downloads,1);
  assert.equal(h.stats().templateReads,2);
});

test("missing legacy metadata checksum also preserves prior Nipe rendering",async()=>{
  const h=harness({row:entry("")});
  await assert.rejects(h.generate(),/LEGACY_DESIGN_DOWNLOADER_REACHED/);
  assert.equal(h.stats().canonicalCalls,0);
});

test("claimed owner master checksum still verifies real bytes and fails closed on tampering",async()=>{
  const h=harness({row:entry(targetHash),bytes:"wrong content"});
  await assert.rejects(h.generate(),/stored Nipe PDF does not match the newly approved A4 reference/);
  assert.equal(h.stats().canonicalCalls,0);
  assert.equal(h.stats().downloads,1);
});

test("other tenant Basic 3 uses its own canonical master without fetching Nipe private artwork",async()=>{
  const h=harness({name:"Synthetic School Beta",row:entry("0".repeat(64))});
  const output=await h.generate();
  assert.equal(output.type,"application/pdf");
  assert.deepEqual(h.stats(),{canonicalCalls:1,downloads:0,templateReads:0,mutations:0});
});

test("Basic 7–9 Nipe routes to canonical class-level layout without private Basic 1–6 art",async()=>{
  const h=harness({className:"Basic 7",row:entry("0".repeat(64))});
  await h.generate();
  assert.equal(h.stats().canonicalCalls,1);
  assert.equal(h.stats().downloads,0);
});
