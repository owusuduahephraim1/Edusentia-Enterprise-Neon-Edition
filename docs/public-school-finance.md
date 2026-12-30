# Public school finance rollout

Scope is limited to registrations following the protected release. A verified sector originates from a reviewed application. Existing records stay unclassified and retain existing operations. Neither a school settings change nor a fee preference selects the financial model. Never migrate a legacy school by assuming ownership from its name.

## Registration and approval

1. The applicant chooses Government / public or Private separately from Basic/JHS or Senior High School. Verify the applicant email and set up the password as usual.
2. The platform administrator checks official ownership evidence. Record its reference and choose the same sector. Resolve discrepancies before approval. Licence approval and MFA remain mandatory. The ownership review and registration approval run in one database transaction.
3. Provisioning assigns the verified sector to the new isolated database. Repeating the same assignment is safe. A contradictory assignment fails. Previous public school code allocation is unchanged.

## Accounts office

Use the financial year matching the source document. Enter an amount in GHS, the fund, the purpose and a unique source reference. The grant, donation and approved collection registers record money already received. No online collection is initiated here. For approved collections and PTA summaries, retain the written authority and record its reference. PTA summaries are external aggregate statements, never school cash, student debt or an instruction to collect dues. Do not enter learner names or phone numbers. There is no PTA collection login or payment link.

The principal or system administrator checks supporting evidence independently and approves or returns a record with a note. Returned records remain visible. Correct and resubmit under the source reference. Approved entries are immutable. For an erroneous approved record, contact the authorised finance administrator before entering further entries. There is no automated reversal. Reconciliation captures the corresponding statement reference. Reviewers cannot approve their own records.

The spendable amount for each fund is the lower of remaining approved cash and remaining budget for the selected year. Budgets are additive allocations. No opening balance carries forward automatically. This is a register, not a bank transfer or payroll service. The fee and payroll APIs remain separate from school subscription billing.

Statements support filtered Excel, CSV and print to PDF. Header totals cover the full financial year. Exports contain sensitive financial metadata and should be retained by authorised staff only.

## Release and recovery

Use the isolated public finance workflow for the MFA matrix, browser and PostgreSQL tests. The production Worker must use the protected build with the existing academic and commercial overlays. Do not publish the generic Worker. Check the current serving fingerprint, preserved bindings, protected webhooks and unauthenticated denial. Apply database/public-finance/master.sql as the registration schema owner and tenant.sql only to the verified empty new-school template under a temporary connection window, then immediately relock it. Do not run on existing school databases. Publish the matching applicant and platform screens after the backend.

Use a full Neon database recovery point for the public ledger, including app.verified_sector and app.public_funds. The existing portable core school backup excludes these tables. The isolated suite exercises full PostgreSQL dump and recovery with row fingerprints. Restore only onto an isolated target, verify ownership, approvals, reconciliation, pending records and current writes before any cutover. Preserve the master registration record independently. Do not roll back to an unrestricted fee Worker while any public schools are active. Pause new onboarding and keep public billing disabled until a corrected version is validated. Never restore a whole project from a single school export.
