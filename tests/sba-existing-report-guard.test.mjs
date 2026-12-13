import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(p,'utf8');
const foundation=read('database/reference-compat/0100_sba_scores_entry_foundation.sql');
const migration=read('database/reference-compat/0107_sba_existing_report_write_guard.sql');
const installer=read('database/reference-compat/install-operational-parity.sh');
const workflow=read('.github/workflows/sba-existing-report-0107-owner-release.yml');
const guard=/PERFORM set_config\('app\.report_write','on',true\)/;
const subjectInsert='IF v_result IS NULL THEN\n      INSERT INTO public.subject_results';
for(const [label,sql] of [['foundation',foundation],['0107 release',migration]]){
  test(label+' protects child INSERT before new subject creation',()=>{
    const position=sql.indexOf(subjectInsert),marker=sql.search(guard);
    assert.ok(marker>=0&&position>marker, label+' must set the protected write flag BEFORE the subject INSERT');
    assert.ok(sql.includes('SBA_REPORT_WRITE_GUARD_BEFORE_SUBJECT_INSERT_V1'));
    assert.equal([...sql.matchAll(new RegExp(guard,'g'))].length,1,'single write-guard opening is required');
  });
}
test('future school tenant installer includes 0107 after report number release',()=>{
  const earlier=installer.indexOf('0106_report_number_monotonic_sequence');
  const later=installer.indexOf('0107_sba_existing_report_write_guard');
  assert.ok(earlier>0&&later>earlier);
});
test('owner-only no-charge release and protected production environment',()=>{
  assert.match(workflow,/github\.actor == 'owusuduahephraim1'/);
  assert.match(workflow,/environment:\s*\n\s*name: paystack-live-verification/);
  assert.match(workflow,/AUTHORIZE_SBA_EXISTING_REPORT_0107_RELEASE/);
  assert.match(workflow,/workflow_dispatch:/);
  assert.doesNotMatch(workflow,/wrangler deploy|PAYSTACK_SECRET_KEY|cloudflare\/workers\/scripts\/deploy/);
});
test('schema migration changes only stored function and migration registry',()=>{
  assert.match(migration,/CREATE OR REPLACE FUNCTION public\.sba_workspace/);
  assert.match(migration,/GRANT EXECUTE ON FUNCTION public\.sba_workspace/);
  assert.match(migration,/0107_sba_existing_report_write_guard/);
  const start=migration.indexOf('CREATE OR REPLACE FUNCTION public.sba_workspace');
  const terminator='\n$sba$;';
  const end=migration.indexOf(terminator,start);
  assert.ok(start>0&&end>start,'the release must define one complete SBA function');
  const topLevelSql=migration.slice(0,start)+migration.slice(end+terminator.length);
  assert.doesNotMatch(topLevelSql,/UPDATE public\.(students|enrollments|student_reports|subject_results|assessment_score_entries)|DELETE FROM public\.(students|enrollments|student_reports|subject_results|assessment_score_entries)/i);
});
