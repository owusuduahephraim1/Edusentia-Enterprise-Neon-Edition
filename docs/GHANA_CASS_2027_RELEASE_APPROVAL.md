# Ghana CASS 2027: School Approval and Controlled Release Checklist

**Project:** Edusentia Enterprise Neon Edition  
**Feature:** Internal WASSCE-SC 2027 school evidence register  
**Status:** RELEASE HOLD until all applicable sign-offs are recorded. This is **not** a WAEC integration, portal acceptance, official CASS mark, or eligibility service.

This document is a blank, owner-controlled approval record. It must **not** be auto-completed or represented as signed. It applies to each selected school separately, whether government or private.

## 1. School, purpose and governance

- [ ] School identity, official institution name, tenant code, operating levels and administrative ownership are confirmed.
- [ ] A responsible school data controller and Data Protection Officer/supervisor or authorised contact are identified.
- [ ] The school has documented the permitted processing purpose for its learner-linked CASS reference and correction records.
- [ ] The legal basis and any applicable education/examination legal requirements are reviewed with the school’s authorised adviser.
- [ ] Required notices to learners, parents/guardians and staff, and access/correction request procedures, are agreed.
- [ ] The school's Data Protection Commission registration/compliance obligations are reviewed. A checked box is **not** regulator certification.
- [ ] School management authorises a controlled, school-only pilot and records its decision reference.

Policy reference: __________________________  
Approval decision reference: __________________________  
Data controller representative: __________________________  
Date: __________________________

## 2. Records, retention and disposal

- [ ] Data inventory covers student UUIDs, academic references, school transfer codes, internal document labels, note text, actor identifiers, timestamps, versions and previous/next JSON audit snapshots.
- [ ] The school approves clear data minimisation instructions. **Do not record** health details, raw scores, passwords, WAEC credentials, guardian contacts, sensitive personal attributes or unnecessary free text in this register.
- [ ] A retention schedule is approved for both current CASS evidence and the append-only correction/audit snapshots. Document trigger dates, legal holds and any school/exam exceptions.
- [ ] An accountable procedure exists for legally authorised subject access, correction, blocking and end-of-retention disposal. The immutable audit ledger is **not** automatically deleted by disabling the feature.
- [ ] Backup and disaster-recovery copies are included in the approved retention, access and eventual disposal analysis.
- [ ] Security and processor access are limited to the specific school; the relevant data processing and breach notification arrangements are recorded.

Retention/policy version: __________________________  
Approved retention period and legal basis: __________________________  
Disposal/subject-request owner: __________________________  
Privacy approval: __________________________  
Date: __________________________

**Legal references:** Ghana Data Protection Act, 2012 (Act 843), including sections 19, 22, 24 and 28. Official Data Protection Commission guidance: https://dpc.gov.gh/compliance/ and https://dpc.gov.gh/self-assessment-compliance-tool/

## 3. Independent role and MFA staging pilot

All tests must be performed in an authorised staging or deliberately isolated pilot environment, using separate accounts for each role. Never share school passwords or MFA codes in the PR or ChatGPT.

- [ ] A System Administrator with a verified MFA session can save the Ghana Standards profile with a privacy policy reference and management approval reference.
- [ ] The pilot is **disabled by default**. With no valid activation, neither the frontend nor the Worker nor either protected SQL CASS API permits evidence access.
- [ ] A distinct Principal with verified MFA can see the evidence but cannot create or edit the Administrator’s record.
- [ ] Administrator creates local evidence and submits it, and Principal independently reviews or returns it with an audit reason.
- [ ] Principal cannot prepare evidence. Administrator cannot approve their own submitted record.
- [ ] A stale revision and concurrent update cannot silently overwrite school history. Explicit refresh is available.
- [ ] Archived learner history, previous-school provenance, and SHS-only enablement are reviewed.
- [ ] Class/subject teachers, guardians and other nonleadership users cannot read/write the register.
- [ ] Raw marks, personal identifiers and WAEC credentials are never exported by the new historical assessment index.
- [ ] Every view and correction stays inside the intended school. A mismatched or multiple-tenant database is denied.
- [ ] School-entered portal claims always remain **unverified**, and no feature declares WAEC-approved CASS submission or examination eligibility.

Pilot administrator: __________________________  
Pilot Principal: __________________________  
Pilot environment: __________________________  
Pilot date / outcome: __________________________

## 4. Release controls and activation

- [ ] Current encrypted full-school backups and successful restoration tests are checked again within the required time window. WWM's onboarding-only exception must be independently rechecked and fails if operational records appear.
- [ ] Every active isolated school has passed read-only Stage 3 **preflight**, migration 0095/0096 on an approved target, and read-only **postflight**.
- [ ] Production Worker quality, PostgreSQL 17, Chromium CASS and Teacher Library/A4 PDF workflows are green on the exact release commit.
- [ ] Changes to the production Worker, Cloudflare Pages and Android six-hour automatic updates are reviewed for unrelated regressions.
- [ ] The rollback owner and escalation channel are identified. The additive audit tables are **not** dropped or truncated as a casual rollback.
- [ ] A responsible release owner explicitly authorises merging GitHub PR #86 into `main`, acknowledging that it triggers production deployment.
- [ ] Only **after** production checks and school sign-off, an MFA-authenticated School System Administrator can opt in **that school** from Ghana School Standards with both verified internal references.
- [ ] The live Worker is health-checked, anonymous CASS endpoints are denied, role-specific data is verified without exposing student records in logs, and the initial school pilot is monitored.

Release owner / explicit authorization: __________________________  
Release commit SHA: __________________________  
Date: __________________________  
Rollback owner: __________________________

## 5. Go / no-go

**GO** only after each mandatory applicable item is verified and signed by the relevant school and release owners.  
**NO-GO** if any approval, live MFA test, privacy/retention decision, recovery test or production security check is missing.

This document is a readiness workflow, not a claim of GES, NaCCA, WAEC, NaSIA or Data Protection Commission approval.
