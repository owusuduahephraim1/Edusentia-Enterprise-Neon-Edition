// Normalize a protected GitHub Neon connection URL without assuming the
// compute endpoint's ephemeral hostname or source database name.
// Physical Neon branch identity is independently verified by psql before
// any SQL mutation, not inferred from a hostname or GitHub secret name.
export const PRODUCTION_BRANCH_ID="br-billowing-sun-b5jctvmk";
export const REQUIRED_ROLE="edusentia_runtime";
const DATABASES=new Set(["edusentia","edusentia_nis_000001","edusentia_tenant_template"]);
const NEON_HOST=/^ep-[a-z0-9-]+(?:\.c-[0-9]+)?\.[a-z0-9-]+\.aws\.neon\.tech$/;

export function productionNeonDatabaseUrl(raw,db){
  if(typeof raw!=="string"||!raw.trim()||!DATABASES.has(db))
    throw Error("Reviewed Neon secret or target database is unavailable");
  let uri;
  try{uri=new URL(raw);}catch{
    throw Error("Protected Neon database URL is malformed; no credentials logged");
  }
  if(!["postgres:","postgresql:"].includes(uri.protocol)||
    !NEON_HOST.test(uri.hostname)||uri.port&&uri.port!=="5432"||
    decodeURIComponent(uri.username)!==REQUIRED_ROLE||
    !uri.password||!/^\/[a-zA-Z0-9_]+$/.test(uri.pathname)){
    throw Error("Protected Neon URL must be a credentialed runtime connection to a Neon endpoint; verify the production repository secret");
  }
  if(uri.searchParams.has("sslmode")&&
     !["require","verify-ca","verify-full"].includes(uri.searchParams.get("sslmode")))
    throw Error("Protected Neon URL has an unsafe TLS mode");
  // Convert Neon PgBouncer -pooler endpoint to its direct connection sibling.
  // Schema migrations need a direct endpoint; branch_id readback is mandatory.
  uri.hostname=uri.hostname.replace(/-pooler(?=(?:\.c-[0-9]+)?\.)/,"");
  uri.pathname="/"+db;
  uri.hash="";
  if(!uri.searchParams.has("sslmode"))uri.searchParams.set("sslmode","require");
  return uri.toString();
}
export function assertProductionNeonIdentity(result,db){
  if(!DATABASES.has(db)||result!==
    [PRODUCTION_BRANCH_ID,"primary",db,REQUIRED_ROLE].join("|"))
    throw Error("Protected Neon session is not the reviewed production main branch, primary compute, database and runtime role");
}
if(process.argv[1]&&import.meta.url===new URL("file://"+process.argv[1]).href){
  try{process.stdout.write(productionNeonDatabaseUrl(process.env.BOOTSTRAP_DATABASE_URL,process.argv[2]));}
  catch(error){process.stderr.write("ERROR: "+error.message+"\n");process.exitCode=1;}
}
