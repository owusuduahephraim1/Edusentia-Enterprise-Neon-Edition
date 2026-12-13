// Owner-protected release: reuse the established production Neon normalizer.
// The protected secret may point to Neon's PgBouncer endpoint. PostgreSQL DDL
// needs the direct sibling. Validate hostname, role, TLS and target, then
// independently attest the physical production branch before tenant access.
// Never expose credentials in failure messages, logs or stored artifacts.
import {fileURLToPath} from "node:url";
import {productionNeonDatabaseUrl} from "./sba-universal-neon-target.mjs";

function refuse(reason){throw Error("REPORT_APPROVAL_DATABASE_URL_"+reason);}

export function normalizeControlDatabaseUrl(connectionString){
  if(typeof connectionString!=="string"||!connectionString.trim())refuse("MISSING");
  try{
    // Explicitly reject URL fragments instead of silently dropping them.
    if(new URL(connectionString.trim()).hash)refuse("UNEXPECTED_URL_FRAGMENT");
    return productionNeonDatabaseUrl(connectionString,"edusentia");
  }catch{
    // The authoritative helper rejects other projects, malformed URLs, bad
    // TLS options, wrong roles and non-credentialed URLs. Never echo its input.
    refuse("INVALID_PRODUCTION_NEON_CREDENTIAL");
  }
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  try{
    process.stdout.write(normalizeControlDatabaseUrl(process.env.BOOTSTRAP_DATABASE_URL));
  }catch(e){
    const raw=String(e?.message||"");
    console.error("::error::"+(raw.startsWith("REPORT_APPROVAL_DATABASE_URL_")
      ?raw:"REPORT_APPROVAL_DATABASE_URL_REJECTED"));
    process.exitCode=1;
  }
}
