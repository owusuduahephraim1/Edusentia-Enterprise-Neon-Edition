// Owner-protected release: derive the edusentia control DB from the existing
// Neon credential, as the established deploy-worker workflow already does.
// Never print the provided connection string or an error containing its secrets.
import {fileURLToPath} from "node:url";

function refuse(reason) { throw Error("REPORT_APPROVAL_DATABASE_URL_"+reason); }

export function normalizeControlDatabaseUrl(connectionString) {
  if (typeof connectionString!=="string" || !connectionString.trim())
    refuse("MISSING");

  let u;
  try { u=new URL(connectionString.trim()); }
  catch { refuse("MALFORMED"); }

  if (!["postgres:","postgresql:"].includes(u.protocol))
    refuse("INVALID_SCHEME");
  if (!u.hostname || !u.username || !u.password)
    refuse("MISSING_ENDPOINT_OR_CREDENTIAL");
  if (u.hostname.includes("-pooler."))
    refuse("DIRECT_NEON_ENDPOINT_REQUIRED");
  if (u.hash) refuse("UNEXPECTED_URL_FRAGMENT");

  // Repository NEON_DATABASE_URL / DATABASE_URL may point to the default Neon
  // database rather than the edusentia control database. The known, reviewed
  // production workflows change only URL.pathname, preserving host, user,
  // password, SSL options, endpoint identity and provider configuration.
  u.pathname="/edusentia";
  return u.toString();
}

if (process.argv[1] && fileURLToPath(import.meta.url)===process.argv[1]) {
  try {
    process.stdout.write(normalizeControlDatabaseUrl(process.env.BOOTSTRAP_DATABASE_URL));
  } catch (e) {
    // Do not echo a source URL, PostgreSQL credentials or full provider errors.
    const error=String(e?.message||"");
    console.error("::error::"+(error.startsWith("REPORT_APPROVAL_DATABASE_URL_")
      ? error : "REPORT_APPROVAL_DATABASE_URL_REJECTED"));
    process.exitCode=1;
  }
}
