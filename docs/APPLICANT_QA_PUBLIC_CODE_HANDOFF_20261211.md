# Applicant self-service: synthetic QA approval and provisioning preparation

## Current verified state, December 11, 2026 UTC

Applicant identity is accepted: the owner received the real QA verification email, created a password, signed in, and protected read-only workflow [#8](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/48900638116) returned `VERIFIED_SIGNED_IN`.

Read-only direct Neon inspection of **project** `damp-bird-25634962`, **branch** `br-cool-sun-be6i7z3v`, **database** `edusentia` confirmed:

- exactly one verified pending pilot registration and one active synthetic QA tenant;
- one MFA-required active Platform Super Administrator and one active Starter plan;
- certified QA `edusentia_tenant_template` database, owned by `edusentia_provisioner` and locked against ordinary connections;
- zero non-QA tenant-control codes;
- migrations `0025h` and `0025j` installed but additive `0025n_automatic_public_school_codes` **not installed**.

The approved Basic/JHS and SHS provisioning path depends on `platform.tenant_control.public_school_code` at tenant creation. Provisioning without the reviewed `0025n` migration would fail (or omit required permanent public school aliases). This prerequisite is separate from the accepted applicant login.

## Protected nonproduction-only schema workflow

[Applicant QA Public School Code Readiness and Controlled Install](../.github/workflows/applicant-qa-public-codes.yml) is manual and owner-only. It uses the existing `qa-template-maintenance` GitHub environment and its private `QA_TENANT_TEMPLATE_OWNER_URL`. This secret must be the **direct QA edusentia_owner** Neon connection, never production, copied to no logs or code.

### Required one-time protected credential for QA-only schema maintenance

**Run #9 failed before database access.** The GitHub Actions log on 2026-12-12 showed that `QA_TENANT_TEMPLATE_OWNER_URL` was empty in the protected `qa-template-maintenance` environment. The exact owner approval phrase was correct; the database schema remains unchanged.

- Go to [GitHub environment settings](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/settings/environments), select **qa-template-maintenance**, then **Environment secrets** > **Add environment secret**.
- Set **Name** to `QA_TENANT_TEMPLATE_OWNER_URL`. **Value** must be the *full private direct PostgreSQL connection string* copied inside the Neon console, project **damp-bird-25634962 (Edusentia-Paystack-Synthetic-QA)**, branch **qa-main**, database **edusentia**, role **edusentia_owner**, with TLS `sslmode=require`. A production URL, QA auditor URL, pooler URL, password alone, fake placeholder or public GitHub variable will be rejected.
- Keep that URL secret. Do not paste it into this chat, screenshots, issues, workflow input, logs, repository source or documentation. Do not overwrite the unrelated **teacher-library-staging** secrets.
- Save the environment secret and start a **new** manual action on `main`. Do not rerun failed run #9, whose workflow revision has already been superseded. After the final QA maintenance actions succeed, the owner may remove the short-lived secret again if it is not needed for further maintenance.

The revised workflow now fails immediately with an explicit **Missing QA owner database connection** annotation if the protected secret is unset; it never prints the secret value. It does not loosen Neon branch/role verification or enable production changes.

1. Select `main` and **`CHECK_QA_PUBLIC_CODE_READINESS`**. Approve `qa-template-maintenance` if GitHub requests it. This step is read-only and must report `QA_SCHEMA_INSTALL_REQUIRED` (or `QA_SCHEMA_INSTALLED` if it was already safely installed).
2. With successful scope and data-preservation checks, select **`INSTALL_QA_PUBLIC_CODES`** and enter exactly **`I_APPROVE_QA_ONLY_PUBLIC_CODE_MIGRATION`** in the approval input. This applies only the existing reviewed additive `0025n` SQL to the isolated synthetic QA **master**, never a school database.
3. Require `QA_PUBLIC_CODES_READY`. The script verifies all required trigger/column/migration markers, checks exact QA project/branch/database/role, and rechecks hashed fingerprints of existing registrations, verified applicant identities and tenant control rows. An unexpected partial schema or changed row fingerprints fails closed. The script never creates an applicant, school or licence.

**Never dispatch the old full registration/email workflow to install schema.** No new Resend delivery or QA password recreation is needed.

After the additive schema reports `QA_PUBLIC_CODES_READY`, the same workflow offers **`REHEARSE_QA_APPROVAL_ROLLBACK`** with exact separate confirmation **`I_APPROVE_QA_ONLY_TRANSACTION_ROLLBACK`**. This tests the existing master SQL approval RPCs against two *temporary* Basic/JHS and Senior High verified synthetic applicants, confirms new-school public aliases and unpaid `pending_activation` restrictions, and verifies a third denial. All SQL changes are made within one explicit transaction ending in `ROLLBACK`; unchanged registration, account and tenant fingerprints are independently checked afterward. This is **database-layer rehearsal only**, not authenticated MFA HTTP acceptance, actual isolated tenant provisioning, or paid activation.

The schema maintenance check is not sufficient to certify school provisioning or paid activation. Follow-on tests must separately:

- attest a dedicated QA provisioner role/connection against the same **independent synthetic** branch and locked tenant template, without reusing a production secret;
- use two **additional synthetic registrations** for `basic_jhs` and `senior_high`; do not auto-approve or erase the already accepted pilot pending registration;
- enforce actual MFA/AAL2 Platform Super Administrator approval and denial, one-time verified applicant scrypt hash transfer, school MFA, tenant database release/role isolation, zero active licence before verified payment, and all-role business/R2 denial;
- preserve the existing QA billing tenant and all production Nipe school data;
- leave public production registration, Paystack LIVE collection and licence activation disabled until the commercial and compliance gates pass.

The independent complete disaster recovery enhancement remains owner-deferred; existing legally required backups, storage safety, privacy and continuity protections are still mandatory.
