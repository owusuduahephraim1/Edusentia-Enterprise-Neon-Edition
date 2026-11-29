// Stage the original certified PDF.js 3.11.174 browser assets.
// The Supabase reference repository contains a local worker with SHA-256 below.
// Fetch only during an explicit build, never when teachers open a scheme PDF.
// Reject altered or unavailable CDN bytes; never silently publish a broken worker.
import fs from "node:fs";
import path from "node:path";
import {createHash} from "node:crypto";

const vendor=path.resolve("reference/certified-ui/assets/vendor");
const target=path.resolve("frontend/assets/vendor");
const mainFile="pdfjs-3.11.174.min.js";
const workerFile="pdfjs-3.11.174.worker.min.js";
const approvedWorkerHash="feabdf309770ed24bba31a5467836cdc8cf639c705af27d52b585b041bb8527b";
const remoteWorker="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
const sha256=bytes=>createHash("sha256").update(bytes).digest("hex");

fs.mkdirSync(target,{recursive:true});
const main=path.join(vendor,mainFile);
if(!fs.existsSync(main)||!fs.statSync(main).size)
  throw new Error("Certified PDF.js 3.11.174 browser library is missing.");
fs.copyFileSync(main,path.join(target,mainFile));

// Unit tests stage only the already-present main library and never need internet.
// Release builds request the local worker explicitly using --with-worker.
if(process.argv.includes("--with-worker")){
  const output=path.join(target,workerFile);
  const candidate=path.join(vendor,workerFile);
  const validFile=file=>fs.existsSync(file)&&fs.statSync(file).size>500000&&
    sha256(fs.readFileSync(file))===approvedWorkerHash;
  let bytes;
  if(validFile(candidate))bytes=fs.readFileSync(candidate);
  else if(validFile(output))bytes=fs.readFileSync(output);
  else {
    const response=await fetch(remoteWorker,{signal:AbortSignal.timeout(25000),redirect:"error"});
    if(!response.ok||response.status!==200)throw Error("Pinned PDF.js worker download failed: "+response.status);
    const reported=Number(response.headers.get("content-length")||0);
    if(reported>2000000)throw Error("Unexpected PDF.js worker length.");
    bytes=Buffer.from(await response.arrayBuffer());
  }
  if(bytes.length<500000||bytes.length>2000000||sha256(bytes)!==approvedWorkerHash)
    throw Error("PDF.js worker integrity mismatch. Refusing release; original Supabase baseline hash was not matched.");
  fs.writeFileSync(output,bytes,{mode:0o644});
  console.log("Verified and staged local PDF.js 3.11.174 worker ("+bytes.length+" bytes).");
}
