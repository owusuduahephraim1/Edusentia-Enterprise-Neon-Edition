// Read-only preflight for an ALREADY provisioned dedicated Cloudflare Pages project.
// Never create/rename production Pages, never infer project identity from CLI output.
import fs from "node:fs";
import {fileURLToPath} from "node:url";
export const STAGING_PAGES_PROJECT="edusentia-library-staging";
export const STAGING_PAGES_BRANCH="teacher-library-staging";
export const STAGING_PAGES_URL="https://edusentia-library-staging.pages.dev";

export function verifyStagingPagesProject(response){
  if(response?.success!==true||!response?.result||typeof response.result!=="object")
    throw Error("Cloudflare Pages project metadata is unavailable; staging deployment blocked");
  const p=response.result;
  if(p.name!==STAGING_PAGES_PROJECT||p.production_branch!==STAGING_PAGES_BRANCH)
    throw Error("Refusing Cloudflare Pages project that is not the approved dedicated staging project/branch");
  if(p.subdomain && p.subdomain!==STAGING_PAGES_PROJECT+".pages.dev" &&
     p.subdomain!==STAGING_PAGES_PROJECT)
    throw Error("Staging Pages subdomain mismatch; refusing to deploy");
  return {name:p.name,branch:p.production_branch,url:STAGING_PAGES_URL};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  if(!process.argv[2])throw Error("Read-only Pages project JSON file is required");
  const data=JSON.parse(fs.readFileSync(process.argv[2],"utf8"));
  const r=verifyStagingPagesProject(data);
  console.log("Existing dedicated staging Pages verified: "+r.name+" branch "+r.branch);
}
