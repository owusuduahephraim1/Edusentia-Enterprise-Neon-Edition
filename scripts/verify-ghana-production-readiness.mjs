// Ghana Stage 3 production release gate. READ-ONLY; no student data returned.
// Reuses the certified production master and isolated-school identity checks.
// Refuses deployment if any active school lacks the 0095/0096 ledger,
// security-definer RPC grants, RLS, or immutable audit trigger.
import {fileURLToPath} from "node:url";
import {verifyProductionReadiness} from "./verify-teacher-production-readiness.mjs";

export const GHANA_STAGE3_VERIFIER="database/reference-compat/verify-ghana-stage3-after-readonly.sql";

export function verifyGhanaProductionReadiness({bootstrapUrl,run}={}){
  return verifyProductionReadiness({
    bootstrapUrl,run,sqlFile:GHANA_STAGE3_VERIFIER
  });
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  const result=verifyGhanaProductionReadiness({
    bootstrapUrl:process.env.NEON_PRODUCTION_MASTER_URL||process.env.BOOTSTRAP_DATABASE_URL
  });
  console.log("Ghana Stage 3 read-only migration, ACL, tenant and audit checks passed for "+
    result.checked+" isolated schools.");
}
