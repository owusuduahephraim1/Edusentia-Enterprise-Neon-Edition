# Senior High student access

All registered senior_high schools use the shared Parent/Guardian layout with separate student permissions. The first release targets the empty school template because the registry has no existing SHS school. Recheck the registry before release. Never apply template.sql to an occupied database.

## Setup
1. Confirm registered school type, approved ownership, current year, active class enrolment, subject choices and a unique admission number.
2. Sign in as school system administrator with MFA. In Student Portal choose a class and select one or more unlinked students. Create accounts. Give each student only their own temporary password privately. Leave the page after distribution. Check Users and Access for incomplete operations and resets.
3. Use the school code, admission number and temporary password. Replace the password at first sign-in. Suspension, loss of active enrolment or graduation blocks further access.
4. Teachers publish material for their assigned classes and subjects. Feedback requires a recipient. Withdraw removes the item from student view. Posts remain in the database after withdrawal. Include them in database backups.
5. Only published, accessible reports are available. A school grade is advisory for admission. Private statements are read-only and subject to plan access. Public students have no individual billing.

## Release and recovery
Use isolated Neon only for acceptance.sql with synthetic data. Run the portal migration once before acceptance and confirm the fixture rolls back. Test both SHS demos on mobile and desktop and verify no student option on Basic/JHS. Verify no peer disclosure, publication holds, reset and graduation.
Snapshot first. Install template.sql transactionally in the empty template under the controlled provisioner lock, close connections again and verify. Use SHS student protected release on main, then verify Cloudflare Application Pages and the regenerated public demo. No additional secrets. Check first real onboarding with a school-authorised test learner before wider distribution.
On failure restore the prior verified Pages deployment and Worker version through protected release controls. Pause registrations during recovery. Recover the empty template separately from the pre-release snapshot. Never roll back unrelated live school data.

Developed by Nana K IT Solutions Consult.
