// Local school evidence audit for the explicit WAEC 2027 WASSCE-SC notice.
// This module has no database, network, portal or learner-identity access.
export const WAEC_WASSCE_SC_2027=Object.freeze({
  "exam": "WASSCE-SC",
  "cohortYear": 2027,
  "minimumSubjects": 7,
  "maximumSubjects": 8,
  "coreSubjects": 4,
  "minimumElectives": 3,
  "maximumElectives": 4,
  "reference": "https://waecgh.org/2026/09/04/important-notice-2/",
  "transcriptPortal": "https://stpshs.waecgh.org/index.html"
});
export function auditWassce2027(input){
  const o=x=>x&&typeof x==="object"&&!Array.isArray(x)?x:{};
  const source=o(input);
  const issues=[];
  const add=(code,detail)=>issues.push({code,detail});
  if(source.examYear!==2027) return {exam:"WASSCE-SC",cohortYear:2027,status:"unsupported_cohort",officialEligibility:"not_determined",issues:[{code:"cohort_not_verified",detail:"This evidence checklist applies only to the WAEC 2027 school-candidate notice. Confirm later-year rules directly with WAEC."}]};
  if(source.schoolRecognized!==true)add("school_recognition_unverified","School recognition must be verified from an authoritative record.");
  if(source.completedFullThreeYearProgramme!==true)add("three_year_programme_unverified","Document the full Form 1 through Form 3 programme for the applicable cohort.");
  if(source.biodataReviewed!==true)add("candidate_biodata_unverified","School leadership must review candidate biodata before official submission.");
  if(source.previousWassceAttemptsReviewed!==true)add("previous_attempts_unverified","School leadership must explicitly review prior WASSCE-SC attempts; an empty attempt list alone is insufficient.");
  if(source.calendarReviewed!==true)add("calendar_not_reviewed","Confirm the documented school term or semester calendar for Forms 1 to 3.");
  if(source.subjectCombinationReviewed!==true)add("subject_combination_unverified","Confirm the exact current WAEC-approved subject combination, not only the core/elective count.");
  const prior=Array.isArray(source.previousWassceSchoolYears)?source.previousWassceSchoolYears:[];
  if(prior.some(y=>[2024,2025,2026].includes(y)))add("prior_wassce_school_attempt","A school-candidate WASSCE attempt in 2024–2026 requires WAEC review under the 2027 notice.");
  const transfer=o(source.transfer);
  if(transfer.applicable===true){
    if(transfer.authorisationVerified!==true)add("transfer_authorisation_missing","Transfer authorisation or supporting transfer document not verified.");
    if(transfer.previousSchoolCassVerified!==true)add("transfer_cass_missing","Previous-school CASS record continuity not verified.");
  }else if(transfer.applicable!==false){
    add("transfer_status_unknown","Confirm whether the learner transferred during Form 1–3.");
  }
  const periods=Array.isArray(source.periods)?source.periods:[];
  const periodIds=new Set();
  if(periods.length<3||periods.length>18)add("calendar_incomplete","Supply the school's verified term/semester identifiers for all three SHS forms.");
  for(const p of periods){
    if(!p||typeof p.id!=="string"||!/^[A-Za-z0-9_-]{1,32}$/.test(p.id)||![1,2,3].includes(p.form)||periodIds.has(p.id)){
      add("calendar_invalid","Each unique term/semester needs a valid identifier and Form 1, 2 or 3.");
      continue;
    }
    periodIds.add(p.id);
  }
  for(const f of [1,2,3])if(!periods.some(p=>p?.form===f))add("calendar_form_missing","The school calendar does not include Form "+f+".");
  const subjects=Array.isArray(source.subjects)?source.subjects:[];
  const seen=new Set();let cores=0,electives=0;
  if(subjects.length<7||subjects.length>8)add("subject_count_review","The WAEC September 2026 notice specifies 7–8 CASS subjects for the 2027 cohort.");
  for(const s of subjects){
    const code=String(s?.code||"").trim().toUpperCase();
    if(!/^[A-Z0-9_-]{1,40}$/.test(code)||seen.has(code)){
      add("subject_invalid_or_duplicate","Each subject requires a distinct validated code.");
      continue;
    }
    seen.add(code);
    if(s.category==="core")cores++;
    else if(s.category==="elective")electives++;
    else add("subject_category_unknown",code+": categorize as core or elective using the reviewed subject combination.");
    const entries=Array.isArray(s.periodRecords)?s.periodRecords:[];
    const byPeriod=new Map();
    for(const r of entries){
      if(!r||typeof r.periodId!=="string"||!periodIds.has(r.periodId)||byPeriod.has(r.periodId)){
        add("assessment_period_invalid",code+": duplicated or unknown assessment period.");
        continue;
      }
      byPeriod.set(r.periodId,r);
    }
    for(const id of periodIds){
      const r=byPeriod.get(id);
      if(!r){add("cass_missing",code+": no CASS record for "+id);continue;}
      if(r.status!=="complete")add("cass_incomplete",code+": unresolved score or incomplete assessment for "+id);
      if(!["current_school","previous_school"].includes(r.source))add("cass_source_unknown",code+": identify the authorised source school for "+id+".");
      if(r.evidenceReviewed!==true)add("cass_evidence_unverified",code+": local evidence for "+id+" requires review.");
      if(r.waecPortalConfirmed!==true)add("cass_portal_unconfirmed",code+": official CASS portal entry for "+id+" has not been independently confirmed.");
      if(r.source==="previous_school"&&transfer.applicable!==true)
        add("unexpected_transfer_source",code+": a previous-school record requires reviewed transfer documentation.");
    }
  }
  if(cores!==4||electives<3||electives>4)add("subject_combination_review","The 2027 notice calls for four core and three or four elective CASS subjects.");
  if(!subjects.length)add("no_subject_records","No subject CASS evidence has been provided.");
  return {
    exam:"WASSCE-SC",cohortYear:2027,
    status:issues.length?"needs_school_review":"local_evidence_checklist_complete",
    officialEligibility:"not_determined",
    issues,
    counts:{subjects:subjects.length,coreSubjects:cores,electiveSubjects:electives,expectedPeriods:periodIds.size},
    notice:"Internal evidence checklist only. It cannot verify WAEC uploads or establish examination eligibility."
  };
}
