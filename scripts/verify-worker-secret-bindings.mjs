// Validate existing production Worker secret *names* only, never secret values.
// Do not deploy, create Worker secrets, change live PostgreSQL passwords or log bindings.
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";

export const REQUIRED_PRODUCTION_SECRETS=Object.freeze([
  "DATABASE_URL",
  "PROVISIONER_DATABASE_URL",
  "SESSION_PEPPER",
  "BOOTSTRAP_ADMIN_SECRET",
  "TURNSTILE_SECRET",
  "BACKUP_ENCRYPTION_KEY",
  "BACKUP_SIGNING_SECRET"
]);
export function checkWorkerSecretBindings(settings){
  if(settings?.success!==true || !Array.isArray(settings?.result?.bindings))
    throw Error("Could not verify existing production Worker bindings");
  const bindings=settings.result.bindings;
  const names=new Set(bindings.filter(b=>b?.type==="secret_text" && typeof b.name==="string").map(b=>b.name));
  const missing=REQUIRED_PRODUCTION_SECRETS.filter(x=>!names.has(x));
  if(missing.length)throw Error("Missing existing production Worker secrets: "+missing.join(", ")+
    ". Halt deployment and use an independently reviewed credential-bootstrap procedure.");
  if(bindings.some(b=>REQUIRED_PRODUCTION_SECRETS.includes(b?.name)&&b?.type!=="secret_text"))
    throw Error("A required production secret is configured as an unsafe non-secret binding");
  return {verified:REQUIRED_PRODUCTION_SECRETS.length};
}
if(process.argv[1] && fileURLToPath(import.meta.url)===process.argv[1]){
  const path=process.argv[2];
  if(!path)throw Error("Worker settings JSON filepath is required");
  try{
    const result=checkWorkerSecretBindings(JSON.parse(readFileSync(path,"utf8")));
    console.log("Existing production Worker secret names verified: "+result.verified+" (no values inspected)");
  }catch(error){
    // The caller's file may contain sensitive settings; never print its content.
    console.error(String(error.message||error));
    process.exitCode=1;
  }
}
