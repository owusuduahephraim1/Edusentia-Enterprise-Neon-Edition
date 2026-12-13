// Read-only owner-protected SBA tenant preflight URL derivation.
// A master-only owner/provisioner credential must never be reused for school DBs.
// No SQL writes, grants, billing operations, output of credentials or broad role changes.
import {fileURLToPath} from "node:url";

const NEON_HOST=/^ep-[a-z0-9-]+(?:\.c-[0-9]+)?\.[a-z0-9-]+\.aws\.neon\.tech$/;
const CODE=/^([A-Z][A-Z0-9]{1,15})-([0-9]{6})$/;

export function verifiedSchoolDatabase(tenantCode,databaseName){
  const match=CODE.exec(String(tenantCode||""));
  if(!match)throw Error("SBA_TENANT_REGISTRY_CODE_UNEXPECTED");
  const expected="edusentia_"+match[1].toLowerCase()+"_"+match[2];
  if(String(databaseName||"")!==expected)
    throw Error("SBA_TENANT_DATABASE_REGISTRY_IDENTITY_MISMATCH");
  return expected;
}

export function readonlySchoolConnection(raw,tenantCode,databaseName){
  const db=verifiedSchoolDatabase(tenantCode,databaseName);
  if(typeof raw!=="string"||!raw.trim())
    throw Error("SBA_PROTECTED_TENANT_RUNTIME_CREDENTIAL_MISSING");
  let u;
  try{u=new URL(raw);}catch{throw Error("SBA_TENANT_RUNTIME_URL_INVALID");}
  if(!["postgres:","postgresql:"].includes(u.protocol)||
      !NEON_HOST.test(u.hostname)|| (u.port&&u.port!=="5432") ||
      decodeURIComponent(u.username)!=="edusentia_runtime"||
      !u.password||
      !/^\/edusentia(?:_[a-z0-9_]+)?$/.test(u.pathname)||
      (u.searchParams.has("sslmode") &&
       !["require","verify-ca","verify-full"].includes(u.searchParams.get("sslmode"))))
    throw Error("SBA_EXPECTED_NEON_TENANT_RUNTIME_ROLE_AND_TLS_REQUIRED");
  u.hostname=u.hostname.replace(/-pooler(?=(?:\.c-[0-9]+)?\.)/,"");
  u.pathname="/"+db;
  u.hash="";
  if(!u.searchParams.has("sslmode"))u.searchParams.set("sslmode","require");
  return u.toString();
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  try{
    const url=readonlySchoolConnection(
      process.env.SBA_TENANT_READ_DATABASE_URL,
      process.env.SBA_TENANT_CODE,
      process.env.SBA_TENANT_DATABASE);
    // This goes into a shell variable and must be masked immediately in CI.
    process.stdout.write(url);
  }catch(err){
    // Never print raw Neon connection URL, username/password or hostname.
    process.stderr.write("::error::"+String(err.message)+"\n");
    process.exitCode=1;
  }
}
