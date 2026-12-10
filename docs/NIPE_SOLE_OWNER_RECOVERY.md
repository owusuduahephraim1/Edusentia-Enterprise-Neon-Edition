# Nipe sole-owner recovery procedure

Proposed governance change for Issue #180. Adoption applies only to `nipe-production-recovery`. This procedure supersedes the independent-review instruction in draft PR #155 only after the owner adopts it and the actual restore executor enforces the controls below.

## Owner approval

Use the existing GitHub account `owusuduahephraim1` as the required environment reviewer. Permit the owner to review their own run. Keep administrator bypass disabled and restrict deployments to branch `main` with no tags. Record this as sole-owner authorization. It provides one human approval and makes no claim of separation of duties. Review the release commit and environment protections before dispatch. Protect access to the owner account with MFA.

Only an explicit owner workflow dispatch from main may consume recovery credentials. A push or pull request runs credential-free contracts only. Keep the readiness run distinct from execution. Before each physical restore, the owner verifies the run ID, exact commit, source identity, destination identity and archive scope in the Actions UI, then approves that run. Do not approve an older queued deployment after changing review protections.

## Acceptance for the physical executor

The executor must recheck provider-reported identities immediately before data movement, enforce a dedicated read-only Nipe source and a separate isolated destination, verify an empty destination, and restrict storage writes to the designated recovery bucket and run prefix. Reject production targets and concurrent restores to the same destination. Verify complete PostgreSQL export coverage including forced-RLS tables, authenticated decryption, isolated import, R2 file counts and SHA-256 readback. Verify session invalidation and finance, audit and application continuity. Compare actual recovery time and recovery point against approved targets. A missing check or failed cleanup leaves the run uncertified.

Record sanitized evidence tied to the commit, run, backup and isolated target. A completed readiness check or manual approval alone cannot certify recovery. Production Worker promotion and Paystack activation retain their own gates.
