import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import crypto from "node:crypto";
const main="pdfjs-3.11.174.min.js",worker="pdfjs-3.11.174.worker.min.js";
const certified="reference/certified-ui/assets/vendor/",deployed="frontend/assets/vendor/";
const source=path=>fs.readFileSync(path,"utf8");
const sha=path=>crypto.createHash("sha256").update(fs.readFileSync(path)).digest("hex");

test("Cloudflare Pages application source includes actual certified PDF.js and worker assets",()=>{
  assert(fs.statSync(deployed+main).size>300000,
    "The Cloudflare Pages Git source needs the PDF.js library, not only the GitHub Pages build workspace.");
  assert(fs.statSync(deployed+worker).size>500000,
    "The Cloudflare Pages Git source needs the verified same-origin PDF.js worker.");
  assert.equal(sha(deployed+main),sha(certified+main),
    "Distributed PDF.js must match the preserved certified Supabase build byte-for-byte.");
  assert.equal(sha(deployed+worker),
    "feabdf309770ed24bba31a5467836cdc8cf639c705af27d52b585b041bb8527b",
    "Distributed PDF.js worker must match the certified and pinned build.");
});
test("The real app.edusentia.com PDF.js request is covered by the checked-in app assets",()=>{
  const html=source("frontend/index.html"),sw=source("frontend/service-worker.js"),
    config=source("frontend/config.js"),report=source("frontend/official-report-card-template.js");
  assert(config.includes('hostname==="app.edusentia.com"'));
  assert(html.includes('<script src="assets/vendor/pdfjs-3.11.174.min.js?v=20261203-pdfjs-recovery-v3"></script>'));
  assert(sw.includes('"./assets/vendor/pdfjs-3.11.174.worker.min.js"'));
  assert(sw.includes('"./assets/vendor/pdfjs-3.11.174.min.js?v=20261203-pdfjs-recovery-v3"'));
  assert(report.includes('assets/vendor/pdfjs-3.11.174.worker.min.js'));
  assert(report.includes('const pdfjs=await ensurePdfRenderer()'));
  const mainIndex=html.indexOf("pdfjs-3.11.174.min.js?v=20261203-pdfjs-recovery-v3"),
    reportIndex=html.indexOf("official-report-card-template.js?v=20261203-pdfjs-recovery-v3");
  assert(mainIndex>=0&&reportIndex>mainIndex,"Certified vendor must load before report renderer.");
});
test("Cloudflare app custom-domain gate verifies both vendor binary checksums and never accepts HTML SPA fallbacks",()=>{
  const workflow=source(".github/workflows/verify-cloudflare-app-pdfjs.yml");
  assert(workflow.includes("https://app.edusentia.com"));
  assert(workflow.includes("sha256sum"));
  assert(workflow.includes("frontend/assets/vendor/pdfjs-3.11.174.min.js"));
  assert(workflow.includes("frontend/assets/vendor/pdfjs-3.11.174.worker.min.js"));
  assert(workflow.includes('20261203-pdfjs-recovery-v3'));
});
