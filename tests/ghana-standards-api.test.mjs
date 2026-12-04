import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const api=fs.readFileSync("worker/src/ghana-standards.ts","utf8");
const routes=fs.readFileSync("worker/src/routes.ts","utf8");
test("Ghana school APIs are authenticated and confined to the isolated tenant",()=>{
  assert.match(routes,/const ctx=await authed\(request,env\),sql=tenantDb\(env,ctx.databaseName\)/);
  assert.match(routes,/if\(passwordChangeRequired&&!allowOwnRequiredPasswordChange&&!\(method==="GET"&&p==="\/api\/bootstrap"\)\)/);
  assert.ok(routes.indexOf("restrictedRouteAllowed(method,p,ctx.role,access)")<routes.indexOf("handleGhanaStandards(request,sql,ctx,requestId)"));
  assert.match(routes,/handleGhanaStandards\(request,sql,ctx,requestId\)/);
  assert.match(api,/where id=\$1::uuid/);
  assert.match(api,/and coalesce\(\(settings->'ghana_standards'->>'revision'\)::int,0\)=\$3::int/);
  assert.match(api,/audit\.record_auth_event/);
});
test("Ghana school profile edits are limited to school administrators with MFA",()=>{
  assert.match(api,/if\(!\["system_admin","principal"\]\.includes\(ctx.role\)\)/);
  assert.match(api,/if\(ctx.role!=="system_admin"\)/);
  assert.match(api,/if\(ctx.assuranceLevel<2\)/);
  assert.match(api,/Number\.isInteger\(revision\)/);
});
test("Ghana curriculum and inspection references never claim statutory certification",()=>{
  assert.match(api,/nacca\.gov\.gh\/common-core-programme-ccp/);
  assert.match(api,/waecgh\.org\/2026\/09\/04\/important-notice-2/);
  assert.match(api,/nasia\.gov\.gh\/school-licensing/);
  assert.match(api,/ntc\.gov\.gh\/mandate/);
  assert.match(api,/not regulatory approval/);
  assert.match(api,/reviewed:Boolean\(r.reviewed\)/);
});
test("Ghana policies require source evidence and exactly 100 percent weighting",()=>{
  assert.match(api,/if\(!sourceUrl\)bad\("Provide the source for each assessment policy"\)/);
  assert.match(api,/Math\.abs\(components\.reduce/);
  assert.match(api,/must total 100%/);
  assert.match(api,/const LEVELS=\["NURSERY","KG","PRIMARY","JHS","SHS"\]/);
  assert.match(api,/const OWNERSHIP=\["unconfigured","government","private"\]/);
  assert.match(api,/EVIDENCE_STATES=\["not_started","in_progress","review_needed","documented"\]/);
  assert.doesNotMatch(api,/30\s*%.*70\s*%/);
});
