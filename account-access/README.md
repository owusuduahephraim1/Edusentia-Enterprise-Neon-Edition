# School account deletion and Credentials

The directory owns the Credentials action. Older extensions skip the native directory. Cached launcher clicks are routed through the same current administrator check. The API still requires membership, MFA and school permissions.

The deletion function used actor_id as both an input and a column. The correction qualifies the two historical event filters and removes sealed push registrations in the same transaction. Existing audit retention, self-delete, last administrator and Accounts Office restrictions stay in place. An eligible login is removed separately from the staff record. A history restriction offers to open the editor with Active account cleared. Saving the change is a separate decision. Sign-in names reserved by the school login system remain reserved.

Run the verify job against disposable PostgreSQL and Chromium. Never run fixture.sql, reproduce.sql or check.sql against a school. Only install.sql is applied by the protected job. The job uses the existing Neon secret, checks the database identity, tests the migration with rollback, then commits and verifies each installation. A mismatch stops the job. Verify the template is locked and the final inventory matches the initial one.

For recovery, revert the frontend commit and use the previous function definition preserved in fixture.sql (only the neon_identity_delete_auth_user definition) through a reviewed protected migration. Preserve all school data and remove the account_access_delete_v1 marker only when reverting the function. No real account needs to be deleted during deployment.
