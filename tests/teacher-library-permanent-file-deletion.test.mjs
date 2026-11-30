import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read=path=>fs.readFileSync(new URL("../"+path,import.meta.url),"utf8");
const sql=read("database/reference-compat/0092_teacher_library_permanent_file_deletion.sql");
const worker=read("worker/src/teaching-library.ts");
const ui=read("frontend/teacher-planning-library.js");

test("Permanent delete is a new guarded tenant migration, not a direct table permission",()=>{
  const installer=read("database/reference-compat/install-operational-parity.sh");
  const verifier=read("database/reference-compat/verify-teacher-library-readonly.sql");
  for(const s of [installer,verifier])
    assert.match(s,/0092_teacher_library_permanent_file_deletion/);
  assert.match(sql,/SECURITY DEFINER/);
  assert.match(sql,/SET search_path TO 'public','app','auth','pg_catalog'/);
  assert.match(sql,/app\.current_tenant_id\(\)/);
  assert.match(sql,/auth\.uid\(\)/);
  assert.match(sql,/FROM app\.tenants t WHERE t\.id=v_tenant/);
  assert.match(sql,/public\.license_write_allowed\(\)/);
  assert.match(sql,/v_reviewer OR r\.owner_profile_id=v_actor/);
  assert.match(sql,/v_reviewer OR \(t\.owner_profile_id IS NOT NULL AND/);
  assert.match(sql,/RAISE EXCEPTION 'This layout is used by saved lesson plans/);
  assert.match(sql,/v_key IS DISTINCT FROM \(p_payload->>'expected_key'\)/);
  assert.match(sql,/DELETE FROM public\.teaching_resources r/);
  assert.match(sql,/DELETE FROM public\.teaching_templates t/);
  assert.match(sql,/INSERT INTO public\.teaching_library_deletion_audit/);
  assert.match(sql,/REVOKE ALL ON FUNCTION public\.teaching_library_file_delete\(text,jsonb\) FROM PUBLIC/);
  assert.match(sql,/GRANT EXECUTE ON FUNCTION public\.teaching_library_file_delete\(text,jsonb\)/);
  assert.match(verifier,/teaching_library_deletion_audit/);
  assert.match(verifier,/public\.teaching_library_file_delete\(text,jsonb\)/);
  assert.doesNotMatch(sql,/GRANT SELECT ON TABLE public\.teaching_resources/);
});
test("Worker deletes only the server-authorized tenant R2 key and verifies it is gone first",()=>{
  const block=worker.slice(worker.indexOf("  const deletion=path.match("),
    worker.indexOf("  const mode=path.match("));
  assert.ok(block.length>500);
  assert.match(block,/method==="POST"&&deletion/);
  assert.match(block,/checkId\(id\)/);
  assert.match(block,/callDelete\(sql,ctx,"authorize",\{kind,id\}\)/);
  assert.match(block,/const key=String\(approved\.key\|\|""\)/);
  assert.match(block,/ctx\.tenantId\+"\/teaching-library\/"/);
  assert.match(block,/if\(!key\.startsWith\(scope\)\)/);
  assert.doesNotMatch(block,/payload\.key|payload\.file_key|payload\.image_key/);
  const remove=block.indexOf("await env.OBJECTS.delete(key)");
  const head=block.indexOf("await env.OBJECTS.head(key)");
  const finalize=block.indexOf('callDelete(sql,ctx,"finalize"');
  assert.ok(remove>0&&head>remove&&finalize>head,
    "Delete R2 bytes and verify absence before finalizing DB metadata");
  assert.match(block,/no database record was removed/);
  assert.match(block,/metadata_delete_failed/);
  assert.match(block,/Retry Delete permanently/);
});
test("Template and resource UI require explicit deletion consent, preserve Archive and expose archived items",()=>{
  assert.match(ui,/data-template-delete/);
  assert.match(ui,/data-resource-delete/);
  assert.match(ui,/data-resource-archive/);
  assert.match(ui,/id="teacherLibraryShowArchived"/);
  assert.match(ui,/typeof window\.EdusentiaConfirm!=="function"/);
  assert.match(ui,/DELETE PERMANENTLY/);
  assert.match(ui,/\/api\/teaching-library\/delete\/"\+kind/);
  assert.match(ui,/if\(!response\?\.result\?\.deleted\)/);
  assert.match(ui,/if\(kind==="template"&&state\.template===id\)state\.template=""/);
  assert.match(ui,/state\.showArchivedResources\?/);
});
test("Audit stores only a deletion record, never a copy of school attachment bytes or R2 key",()=>{
  const table=sql.slice(sql.indexOf("CREATE TABLE IF NOT EXISTS public.teaching_library_deletion_audit("),
    sql.indexOf("CREATE INDEX IF NOT EXISTS teaching_library_deletion_audit_tenant_idx"));
  assert.match(table,/tenant_id uuid NOT NULL/);
  assert.match(table,/actor_profile_id uuid NOT NULL/);
  assert.doesNotMatch(table,/file_key|image_key|content|filename|checksum/);
});
