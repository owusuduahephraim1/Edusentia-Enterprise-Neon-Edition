# SHS workflow assessment

Run the isolated workflow on the QA branch. No Neon URL, school credentials, billing, real signature or live WAEC connection is required. The lifecycle job starts its own PostgreSQL cluster, initializes two synthetic schools and installs operational compatibility. School actions use the restricted Worker role with synthetic request contexts. Setup and verification use the local database owner. The responsive browser suite uses simulated responses. The acceptance suite connects Chromium and the actual Worker to both private databases through a PostgreSQL socket adapter. A fixture directory supplies routing and a test double handles Turnstile. Passwords, MFA and cookie sessions use the application code.

The SQL scenario assigns Core Mathematics and Physics, saves a Monday timetable entry and records five marks per subject at 80 percent. It checks one shared report, leadership review, publication, promotion and transcript issuance. The signature path is fictional. The transcript PDF regression suite uses separate fixtures. The graduation and unsigned transcript scenarios run inside a savepoint and are rolled back before publication.

## Regression scope

- Basic/JHS keeps five academic tabs. Only registered SHS schools add SHS Programmes even if the sticky header removes the page title.
- Programme placement creates or reuses a class enrolment. Core and required subjects are included. Programme subject filtering is scoped to the class and year. Lessons and teacher assignments save together.
- The Physics roster must exclude the learner without a matching placement. A separate class and year in the same school must retain normal subject access.
- Promotion must create the next programme placement. Graduation completes the active programme. Report snapshots retain programme details.
- Mobile and desktop simulations cover draft, submission, independent review, return and revision with synthetic API responses. The separate database job checks CASS role, history and revision controls. The review screen lists assigned SHS learners only. These records cannot determine WAEC eligibility or submit records to WAEC.

## Before production

Inspect existing school assignments before rollout. Run the migration against a backup copy of each existing database and verify the registered type, archive and published history. Keep existing published records intact. Run the deployment checks separately before releasing.
