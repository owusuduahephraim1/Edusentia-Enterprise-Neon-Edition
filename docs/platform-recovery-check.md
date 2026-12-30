# Platform recovery checks for database releases

Developers verify infrastructure recovery using the protected platform environment. School administrators do not need to log in, initiate exports, share credentials or change restrictions. Preserve suspended accounts, licence state, database connection restrictions and school backup policies throughout. School exports remain a separate, optional recovery layer.

## Before a database change

Use the protected owner workflow on main. The existing edusentia-platform-recovery environment supplies EDUSENTIA_RECOVERY_PLATFORM_URL and EDUSENTIA_RECOVERY_NEON_API_KEY. Pin RECOVERY_PROJECT_ID and RECOVERY_BRANCH_ID as environment variables to the approved Neon production project and branch. Use a least-privilege platform connection with read access to the registry and database catalogue. The snapshot lookup uses the Neon API with GET only. Never paste credentials or tenant lists into logs or tickets.

Run Platform recovery inventory manually or call its workflow from an owner-dispatched release on main. When using a reusable workflow, require the job to succeed **and** its checked output to equal the string true. Fail the calling release if the output is missing. A skipped job is never verification. Keep code-only releases independent when they do not change stored data.

The check validates the master identity, registered school count, unique database names, database presence and template connection lock. It reads no school tables. An unknown or incomplete inventory is inconclusive. The proposed release policy accepts a snapshot on that branch with a data timestamp after the latest registration or activation, at most one hour old, and at least 24 hours left if an expiry is reported. These are release defaults, not a service guarantee. A missing recovery point requires the platform operator to obtain an approved fresh Neon snapshot and rerun the check. The workflow never purchases storage or creates snapshots.

## Limits and rollback

A provider inventory is evidence of an available recovery point, not proof of successful restore. Independently verify that all affected databases and schemas exist in the recovery copy when the migration requires it. Rehearse data recovery on a restricted isolated target and reconcile writes since the snapshot before switching. Preserve separate encrypted object-storage backups for files and signatures. Never overwrite an entire production branch to recover one school.

Keep the approved tenant allowlist, deployment review and Worker rollback checks. This workflow cannot authorise a migration, enable CASS or change payment settings. Do not run the global installer for a scoped academic change. Maintain the prior portal and Worker versions for code rollback. The existing export freshness report remains advisory and now has no 150-school cap.

## Daily monitoring

The owner-scheduled job at 06:23 UTC checks registered databases, the template lock and an unexpired main branch snapshot from the previous 24 hours. Review failed or waiting runs in GitHub Actions. Environment approval rules still apply. Monitoring never creates a snapshot or grants deployment clearance. The owner-dispatched release check still requires a snapshot no more than one hour old with 24 hours of remaining retention. A restore drill and object storage checks remain separate.
