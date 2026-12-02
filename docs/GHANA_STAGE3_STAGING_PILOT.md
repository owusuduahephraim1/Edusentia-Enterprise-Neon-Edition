# Ghana Stage 3: Optional QA Staging Instructions (Not Required for Release)

**Decision recorded, 2 December 2026:** The project owner does **not** want to create a new Neon branch or provision another staging environment. **No new branch or staging deployment is required as a prerequisite to reviewing PR #86 or preparing a default-off production release.** Do not ask the owner to perform the former "Branches > New branch > Schema only" procedure.

## Completed verification that can be reused

- Worker Quality Gate, real PostgreSQL 17 CASS integration and synthetic Chromium role/UI tests passed on the prior release candidate.
- Both cloned school databases (NIS and WWM) passed preflight, additive migration replay and read-only postflight within the **existing private** Neon validation branch. The controlled Administrator/Principal SQL test was rollback-only, with zero remaining synthetic test rows.
- The School System Administrator must explicitly opt in to CASS after documenting the school's privacy and retention policy and internal management approval.
- Both protected SQL RPCs and the Worker require school activation and MFA. The default is **off**. The new feature does not certify WAEC CASS submission or examination eligibility.
- Production still requires a current, verified backup/recovery gate and school migration security checks at the exact release commit and moment.

## What the project owner has declined

**Do not create another Neon branch or require the separate Cloudflare staging deployment** for the current release path. The optional QA automation remains gated off. It is not evidence of a completed deployed pilot, and its infrastructure must not be pointed at any cloned-data branch or real school database.

This decision does not waive security, privacy or release authorization. A real independent Administrator/Principal MFA acceptance test is still required **before any live school's CASS register is activated**, not as justification for falsely claiming it has already passed. It may be carried out as a tightly supervised, authorized production acceptance check with CASS remaining disabled for other schools, provided the school/controller approves the pilot and all backups, permissions and safeguards pass. Do not populate real learner evidence solely to test a system feature. Use an approved test school/account and controlled data where feasible.

## Minimal completion path without additional infrastructure

1. Keep PR #86 draft until a responsible owner reviews the change, its CI results, and the signed production release record.
2. Confirm the production migration and Worker release pipeline still enforces current verified school backups, single-school database boundaries, role grants, append-only audit events, and the new default-off CASS activation guard.
3. Obtain explicit authorization to merge and deploy the **dormant/default-off** feature. Merging to main invokes the live production workflow. Approval to discuss this plan is not authorization to merge.
4. Complete a read-only production health/authorization smoke following deployment, without accessing learner details in CI logs. Ensure both schools' CASS pilots remain **disabled**.
5. Before a school enables the CASS pilot, record its data protection and retention decisions, obtain the school's internal authorization, and complete the supervised real MFA Administrator/Principal acceptance check. Do not represent the school as GES, NaCCA, WAEC, NaSIA or Data Protection Commission certified by virtue of internal checklist completion.

The prior synthetic-only QA workflow and automated tests can remain in the repository as an **optional future route**. Never turn on `GHANA_STAGE3_STAGING_PR_ENABLED` to work around missing independent clean staging infrastructure.

See [GHANA_CASS_2027_RELEASE_APPROVAL.md](GHANA_CASS_2027_RELEASE_APPROVAL.md) for the release and separately controlled school activation sign-offs.
