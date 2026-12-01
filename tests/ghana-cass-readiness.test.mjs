import test from "node:test";
import assert from "node:assert/strict";
import {auditWassce2027,WAEC_WASSCE_SC_2027} from "../worker/src/ghana-cass-readiness.mjs";
const valid=()=>{
  const periods=[1,2,3].flatMap(form=>[1,2].map(sem=>({id:`F${form}S${sem}`,form})));
  return {examYear:2027,schoolRecognized:true,completedFullThreeYearProgramme:true,
    biodataReviewed:true,previousWassceAttemptsReviewed:true,calendarReviewed:true,
    subjectCombinationReviewed:true,previousWassceSchoolYears:[],transfer:{applicable:false},
    periods,subjects:Array.from({length:7},(_,i)=>({
      code:"S"+i,category:i<4?"core":"elective",
      periodRecords:periods.map(p=>({periodId:p.id,status:"complete",evidenceReviewed:true,waecPortalConfirmed:true,source:"current_school"}))
    }))};
};
test("WAEC 2027 rules remain cohort-specific and never certify eligibility",()=>{
  assert.equal(WAEC_WASSCE_SC_2027.cohortYear,2027);
  const r=auditWassce2027(valid());
  assert.equal(r.status,"local_evidence_checklist_complete");
  assert.equal(r.officialEligibility,"not_determined");
  assert.equal(r.issues.length,0);
  assert.match(r.notice,/cannot verify WAEC uploads/);
});
test("unsupported cohorts fail closed instead of inheriting 2027 requirements",()=>{
  const r=auditWassce2027({...valid(),examYear:2028});
  assert.equal(r.status,"unsupported_cohort");
  assert.equal(r.officialEligibility,"not_determined");
});
test("missing or incomplete assessments remain missing rather than being scored zero",()=>{
  const v=valid();
  v.subjects[0].periodRecords.shift();
  v.subjects[1].periodRecords[0].status="incomplete";
  const r=auditWassce2027(v);
  assert.equal(r.status,"needs_school_review");
  assert.ok(r.issues.some(x=>x.code==="cass_missing"));
  assert.ok(r.issues.some(x=>x.code==="cass_incomplete"));
});
test("transfer needs authorisation and previous-school records",()=>{
  const v=valid();
  v.transfer={applicable:true,authorisationVerified:false,previousSchoolCassVerified:false};
  const r=auditWassce2027(v);
  assert.ok(r.issues.some(x=>x.code==="transfer_authorisation_missing"));
  assert.ok(r.issues.some(x=>x.code==="transfer_cass_missing"));
});
test("unconfirmed portal upload and local evidence must be separately reviewed",()=>{
  const v=valid();
  v.subjects[0].periodRecords[1].waecPortalConfirmed=false;
  v.subjects[0].periodRecords[2].evidenceReviewed=false;
  const r=auditWassce2027(v);
  assert.ok(r.issues.some(x=>x.code==="cass_portal_unconfirmed"));
  assert.ok(r.issues.some(x=>x.code==="cass_evidence_unverified"));
});
test("2027 four-core and three-or-four electives, distinct subjects, and calendar are checked",()=>{
  const v=valid();
  v.subjects[0].code=v.subjects[1].code;
  v.subjects[4].category="core";
  v.periods=v.periods.filter(p=>p.form!==2);
  const r=auditWassce2027(v);
  for(const c of ["subject_invalid_or_duplicate","subject_combination_review","calendar_form_missing"])
    assert.ok(r.issues.some(x=>x.code===c),c);
});
test("prior 2024–2026 WASSCE-SC attempts are flagged for official review",()=>{
  const v=valid();v.previousWassceSchoolYears=[2025];
  assert.ok(auditWassce2027(v).issues.some(x=>x.code==="prior_wassce_school_attempt"));
});

test("missing prior attempt review, calendar review or subject authority blocks local completion",()=>{
  const v=valid();
  delete v.previousWassceAttemptsReviewed;
  v.calendarReviewed=false;
  v.subjectCombinationReviewed=false;
  const issues=auditWassce2027(v).issues.map(x=>x.code);
  for(const code of ["previous_attempts_unverified","calendar_not_reviewed","subject_combination_unverified"])
    assert.ok(issues.includes(code),code);
});
test("every subject-period record needs a documented current or previous-school provenance",()=>{
  const v=valid();delete v.subjects[2].periodRecords[0].source;
  const r=auditWassce2027(v);
  assert.equal(r.status,"needs_school_review");
  assert.ok(r.issues.some(x=>x.code==="cass_source_unknown"));
});
