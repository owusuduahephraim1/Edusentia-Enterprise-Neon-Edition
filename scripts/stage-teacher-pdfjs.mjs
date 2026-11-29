import fs from "node:fs";
import path from "node:path";
const sources=path.resolve("reference/certified-ui/assets/vendor");
const target=path.resolve("frontend/assets/vendor");
fs.mkdirSync(target,{recursive:true});
for(const filename of ["pdfjs-3.11.174.min.js","pdfjs-3.11.174.worker.min.js"]){
  const from=path.join(sources,filename),to=path.join(target,filename);
  if(!fs.existsSync(from)||!fs.statSync(from).size)
    throw new Error("Certified PDF.js asset missing: "+filename);
  fs.copyFileSync(from,to);
}
