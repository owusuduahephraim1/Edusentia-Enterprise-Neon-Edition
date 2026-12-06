# QA-only certified tenant-template setup, 2026-12-06

## Scope and decision

**Status: PREPARATION ONLY. No template database has yet been created.** The separate Cloudflare staging Worker's \`PROVISIONER_DATABASE_URL\` is absent. QA Neon project \`damp-bird-25634962\`, branch \`qa-main\` (\`br-cool-sun-be6i7z3v\`), has databases \`edusentia\` and \`edusentia_qa_000001\`, but is missing the clean \`edusentia_tenant_template\`.

The user-supplied Supabase core reference, \`Edusentia-Enterprise-supabase repository.zip\`, implements tenant provisioning through separate Supabase project management/API calls. Neon uses a **different architecture**: a new isolated PostgreSQL database created from a certified, initially empty tenant-template database. Keep those editions separate; no copying Supabase projects, tenant contents, production Nipe data or credentials.

Read-only QA Neon metadata confirmed:

- QA direct host: \`ep-dark-band-bebb71rp.c-9.us-east-2.aws.neon.tech\`.
- DB \`edusentia\` master release schema is \`0025\`, and no Nipe tenant code exists.
- QA role \`edusentia_owner\` is a privileged owner login with database creation permissions. **Use only for the short-lived template maintenance workflow; never store in the Cloudflare staging Worker.**
- QA role \`edusentia_provisioner_login\` is a separate CREATE DATABASE login with no superuser, CREATEROLE or BYPASSRLS privileges. This is the later staging-only provisioning secret identity, **not** the installer owner.
- QA database \`edusentia_qa_000001\` has tenant release schema \`0020\` and compatible app schema \`0048\`, but it already contains one synthetic tenant. **It must not be cloned directly as a blank template.**

## Why the guard is necessary

The existing \`database/tenant-template/install.sh\` is the certified full migration installer and checks runtime \`0020\`, reference compatibility \`0048\`, license plans, RPCs, tenant access and other operational contracts before locking ownership/connections. However, by itself it accepts an externally supplied \`BOOTSTRAP_DATABASE_URL\` and does **not** hard-code the isolated QA project's host. Do not run it directly with a production or legacy parity connection.

The added \`scripts/qa-tenant-template-preflight.mjs\` requires:
- exact QA direct compute host, DB \`edusentia\`, owner login \`edusentia_owner\`, password and TLS; prohibits pooler, production and copied-data hosts
- explicit \`EDUSENTIA_QA_PROJECT=damp-bird-25634962\` and \`EDUSENTIA_QA_BRANCH=br-cool-sun-be6i7z3v\` controls
- read-only verified current role, master schema \`0025\`, no Nipe tenant record, existing synthetic QA control database, correct provisioning role
- template absent **before** installation
- expected template owned by \`edusentia_provisioner\` and \`datallowconn=false\` **after** installation

The wrapper \`scripts/install-certified-qa-tenant-template.sh\` refuses to run unless all preflight checks pass and the operator has explicitly selected the fixed approval string. On installation failure, do **not** retry automatically. Confirm the template is locked and investigate partially applied migrations through a separate QA-only review. The wrapper does not delete existing databases.

## One-time GitHub Actions procedure (no local Edusentia folder required)

1. Have the QA project owner open Neon **Edusentia-Paystack-Synthetic-QA** -> Connect to your branch. Select \`qa-main\`, database \`edusentia\`, role \`edusentia_owner\`, direct/non-pooled connection with \`sslmode=require\`; ensure displayed host is the QA direct endpoint noted above. Keep the **complete** URL/password private.
2. In GitHub repository settings, create an **Environment** named \`qa-template-maintenance\`. Limit deployments to \`main\` and, where available, configure a required reviewer. Under that environment's **Secrets**, add one temporary secret named \`QA_TENANT_TEMPLATE_OWNER_URL\` containing the complete QA-only owner connection. Do **not** place this privileged URL in Worker runtime variables, repository source, GitHub issues, chat, or unprotected logs.
3. After this PR is approved and merged, open GitHub **Actions -> QA certified tenant-template maintenance (manual only) -> Run workflow**. Select branch \`main\`; action \`preflight\`; leave approval blank. Confirm output \`QA_INSTALL_PREREQUISITES_PASSED\`. This is a read-only action.
4. Review preflight evidence; for a separately authorized **QA-only** database installation, run the same workflow with action \`install\` and approval \`QA_ONLY_INSTALL_EDUSENTIA_TENANT_TEMPLATE\`. This creates and migrates the QA template only, runs the existing installer certification and locks the resulting template. Run once, not automatically; do not enable production applicant registration.
5. Confirm \`QA_TEMPLATE_LOCKED\`, release identities \`0020\` and \`0048\`, and the complete certification checks from the installer. Independently confirm in QA Neon that \`edusentia_tenant_template\` exists, owner is \`edusentia_provisioner\` and \`datallowconn=false\`. If installation fails, **stop**, audit the partial QA-only state, and do not perform another run without review.
6. **Delete the temporary privileged GitHub environment secret** \`QA_TENANT_TEMPLATE_OWNER_URL\` once QA certification is recorded. Retain only sanitised evidence (project/branch, role names, schema versions, Boolean gate results), never a DSN/password.
7. Only then select **the same QA Neon project and branch** with role \`edusentia_provisioner_login\`, database \`edusentia\`, direct connection, and add a protected \`PROVISIONER_DATABASE_URL\` Secret to the **staging** Worker \`edusentia-enterprise-neon-api-staging\`, after checking the entitlement to create isolated synthetic databases. A new staging version will be deployed, followed by health/negative-isolation checks.
8. Full applicant registration and licence activation remain blocked until the separate email-delivery/outbox issue #130 is resolved and the controlled staged synthetic school lifecycle passes. Paystack Live and production public registration remain disabled.

## Safety checks

- The workflow is **manual only**, scoped to the default \`main\` branch and a QA maintenance environment. There is **no automatic scheduled database mutation**.
- The workflow uses no production database secrets and has no production Worker API calls.
- Do not use \`edusentia_qa_000001\` as a template because it contains a tenant identity.
- Do not run the original ungated installer directly from a copied command.
- Avoid screenshots showing database URLs, passwords, authenticated download links or tokens.
