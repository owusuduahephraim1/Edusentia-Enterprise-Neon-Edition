# SHS workflow assessment

Run the isolated workflow on the QA branch. No Neon URL, school credentials, billing, real signature or live WAEC connection is required. The lifecycle job starts its own PostgreSQL cluster, initializes two synthetic schools and installs operational compatibility. School actions use the restricted Worker role with synthetic request contexts. Setup and verification use the local database owner. The browser uses simulated responses, separately from PostgreSQL.

The SQL scenario assigns Core Mathematics and Physics, saves a Monday timetable entry and records five marks per subject at 80 percent. It checks one shared report, leadership review, publication, promotion and transcript issuance. The signature path is fictional. The transcript PDF regression suite uses separate fixtures. The graduation and unsigned transcript scenarios run inside a savepoint and are rolled back before publication.

## Release considerations

The AUTO and CHECK diagnostics record existing behaviour. A green run does not imply full programme support. Review these observations before releasing.

- Enrolling in a programme leaves class enrolment, teacher assignment, timetable and SBA setup separate.
- The class roster includes a second learner without the Physics programme. Require per-learner elective choice before treating a mixed class as one assessment group.
- Term 3 publication and promotion create the next class enrolment. Verify next-year programme placement separately.
- Student graduation and programme completion are independent statuses.
- CASS checks cover local records and review controls. They do not determine WAEC eligibility or submit records.

Run controlled upgrade checks on a populated synthetic school before any rollout. Review existing records, ambiguous choices and repeat years before backfilling. Avoid automatic enrolment into electives or silent overwrites of published academic history.
