import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read=file=>fs.readFileSync(new URL("../"+file,import.meta.url),"utf8");

test("Teacher Library loads a same-origin PDF.js worker, not an external runtime CDN",()=>{
  const ui=read("frontend/teacher-planning-library.js");
  assert.match(ui,/pdfjs\.GlobalWorkerOptions\.workerSrc=new URL\("assets\/vendor\/pdfjs-3\.11\.174\.worker\.min\.js",document\.baseURI\)\.href/);
  assert.doesNotMatch(ui,/https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/pdf\.js/);
  const sw=read("frontend/service-worker.js");
  assert.match(sw,/edusentia-neon-v57-student-directory-full-height-v1/);
  assert.ok(sw.includes('"./assets/vendor/pdfjs-3.11.174.worker.min.js"'));
});

test("PDF.js build worker has a hash pin from the preserved Supabase reference",()=>{
  const staging=read("scripts/stage-teacher-pdfjs.mjs");
  assert.match(staging,/feabdf309770ed24bba31a5467836cdc8cf639c705af27d52b585b041bb8527b/);
  assert.match(staging,/sha256\(bytes\)!==approvedWorkerHash/);
  assert.match(staging,/process\.argv\.includes\("--with-worker"\)/);
  assert.match(staging,/PDF\.js worker integrity mismatch/);
  for(const workflow of [
    ".github/workflows/deploy-pages.yml",
    ".github/workflows/teacher-library-staging.yml",
    ".github/workflows/teacher-planning-library-ci.yml"
  ]){
    assert.match(read(workflow),/node scripts\/stage-teacher-pdfjs\.mjs --with-worker/);
  }
});
