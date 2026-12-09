# Edusentia Enterprise Neon Edition
## Official school-operations release controls, 7 December 2026

**Decision: NO-GO for real-school student onboarding.** The present 12/20 checklist and staging success do not certify the production disaster-recovery and payment operations. Draft [PR #141](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/pull/141) remains unmerged. The Neon Edition itself is the source of truth. No legacy Supabase reference was used.

### Engineering verified in this consolidated pass
1. **Recovery provenance code:** draft importer now persists the authenticated original encrypted ZIP SHA-256 and byte length in the restore-job row and verifies both after the atomic replay transaction. Negative and staging R2 tests [passed](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/47806486275), with all 5 ephemeral QA objects deleted. No production routing changed.
2. **Actual Neon SQL replay, second isolated database:** in QA project `damp-bird-25634962`, branch `br-sweet-glitter-bego4og5`, newly created `edusentia_backup_restore_provenance_qa` from the current Neon template. Installed privileged QA-only migration 0093, then revoked temporary schema CREATE and verified the Worker runtime cannot EXECUTE it. One transaction completed **54 operational tables / 2 synthetic rows**, retaining the supplied test archive SHA and byte length (14,226) in the *committed* job row. It reported `r2_restored=false` and `cutover_authorized=false`. The fresh target is now consumed. **This direct SQL test does not authenticate or import its encrypted ZIP, so it does not replace protected source-matched R2+Neon acceptance.**
3. **Multi-school capacity:** [read-only CI](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/47808256567) passed a 5-minute/96-stage bound. At the production default of one tenant stage per tick, 10 schools require **80 hours in an optimistic zero-retry model**, over the 72-hour target. With a separately authorized staging-only two-stage batch, the model yields 40 hours, but real Cron/memory/CPU evidence is not yet available. A 20% planning reserve in the one-stage model supports at most seven schools; this is an advisory calculation, not certified SLA.
4. **Production commercial count-only audit:** read-only master `edusentia` in production Neon project `calm-grass-25059501`, branch `main`: one active school, zero billing orders, zero billing events, zero enabled subscription prices, zero enabled add-on prices, one pre-existing authorization, and billing migration markers through `0025m`. Live Paystack and self-service paid operations remain disabled by source configuration.
5. **Nipe offsite access:** read-only owner connection to `edusentia_nis_000001` returned `SQLSTATE 42501` at database CONNECT. No alternate role probing, grants, unsafe credential exposure, or live school restore was performed.

### Eight independent GO/NO-GO decisions
| Control | Status | Exact required proof |
| --- | --- | --- |
| 1. Same-source recovery and cutover | BLOCKED | One more fresh encrypted-ZIP-to-Neon/R2 rehearsal after the persisted-SHA code change, followed by a real versioned cutover/rollback test |
| 2. Actual Worker CPU and memory | BLOCKED | Read actual full-size staging Worker invocations and isolate memory/CPU/errors, not limits or synthetic host CLI timing |
| 3. Production R2 namespace routing | BLOCKED | Versioned, tenant-bound object keys across every direct Worker R2 reader/writer; CAS pointer generation, stale-generation rejection and verified rollback without deleting originals |
| 4. Ten protected privacy/audit tables | BLOCKED | Authorized retention disposition, separate tamper-evident immutable escrow, identity-bound replay/reconciliation; local synthetic receipts do not certify cloud retention |
| 5. Multi-school 72-hour objective | BLOCKED | Run real staging two-tenant+ verification under R2 latency, CPU/memory, retries and interruptions; demonstrate 72-hour completion with a reserve |
| 6. Nipe independent offsite backup | BLOCKED | Owner-authorized scoped Nipe access and encrypted offsite backup, then isolate, rehydrate and verify without live writes |
| 7. Owner-approved production release | BLOCKED | Exact-commit independent review, signed change window, rollback owner, protected PR merge and post-release smoke |
| 8. Real two-stage scheduler | BLOCKED | Deployed QA Cron/queue, resume/lease/retry and measured per-stage telemetry; current staging Cron is disabled |

### Commercial activation, separate from the eight disaster gates
The existing Paystack **TEST** activation was demonstrated, but the **LIVE** merchant, pricing, checkout, webhook settlement/refund and applicant registration/sign-in activation are not certified. Before enabling real-money transactions: approve price catalogue and legal terms, owner-set live merchant keys and endpoint, prove HMAC webhook authenticity and idempotency, settlements/reversal behavior, licence activation/expiry, error recovery, and no student access before paid approval. Preserve `PAYSTACK_MODE=disabled` and `BILLING_CHECKOUT_ENABLED=false` until the protected release.

### Release boundary
No automatic flag or all-green unit test may override independent recovery, capacity, payment or owner approval. The QA recovery databases are single use and must not be reset in place; create a new isolated one for future end-to-end testing. Do not merge/deploy production Worker or enable live school onboarding based on synthetic successes.
